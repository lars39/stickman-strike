import { packCmd, unpackChar, INTERP_DELAY, TICK_RATE } from './protocol.js';
import { WeaponState, CAPSULE_HH, CAPSULE_R } from '../sim/Character.js';

const TICK = 1 / TICK_RATE;
const CENTER = CAPSULE_HH + CAPSULE_R;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** WebSocket connection to the game server. */
export class NetClient {
  constructor() {
    this.ws = null;
    this.handlers = new Set();
    this.ping = 0;
  }

  static urlFrom(server) {
    let s = String(server || '').trim().replace(/\/+$/, '');
    if (!s) s = location.origin;
    if (!/^(https?|wss?):\/\//.test(s)) s = `${location.protocol === 'https:' ? 'https' : 'http'}://${s}`;
    return `${s.replace(/^http/, 'ws')}/ws`;
  }

  connect(server) {
    this.close();
    return new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(NetClient.urlFrom(server)); } catch (e) { reject(e); return; }
      this.ws = ws;
      const timer = setTimeout(() => { reject(new Error('timeout')); ws.close(); }, 8000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
        this.pingTimer = setInterval(() => this.send({ t: 'ping', ts: performance.now(), rtt: Math.round(this.ping) }), 2000);
      };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('connect failed')); };
      ws.onclose = () => { clearInterval(this.pingTimer); this.emit({ t: 'disconnected' }); };
      ws.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg.t === 'pong') { this.ping = performance.now() - msg.ts; return; }
        this.emit(msg);
      };
    });
  }

  get connected() { return this.ws?.readyState === 1; }
  on(fn) { this.handlers.add(fn); return () => this.handlers.delete(fn); }
  emit(msg) { for (const h of [...this.handlers]) h(msg); }
  send(obj) { if (this.connected) this.ws.send(JSON.stringify(obj)); }

  close() {
    if (this.ws) { this.ws.onclose = null; this.ws.close(); }
    clearInterval(this.pingTimer);
    this.ws = null;
  }
}

/**
 * Runs the client side of one online match:
 *  - predicts the local player's movement and shooting immediately,
 *  - corrects toward the server's position when they disagree,
 *  - shows everyone else slightly in the past, smoothly interpolated between snapshots,
 *  - turns server events into the same events the offline game uses.
 */
export class NetSession {
  constructor(client) {
    this.client = client;
    this.alpha = 0;
  }

  attach(game, match, me) {
    this.game = game;
    this.match = match;
    this.me = me;
    this.seq = 0;
    this.hist = new Map();
    this.acc = 0;
    this.snaps = [];
    this.offset = null;
    this.projectiles = [];
    this.slotMismatch = 0;
    this.off = this.client.on((msg) => { if (msg.t === 'snap') this.onSnapshot(msg); });
  }

  detach() { this.off?.(); }

  serverNow() { return performance.now() / 1000 - (this.offset ?? 0); }

  onSnapshot(msg) {
    const m = this.match;
    const now = performance.now() / 1000;
    const est = now - msg.tm;
    // keep the lowest-latency estimate, drifting slowly so clock changes are followed
    if (this.offset === null) this.offset = est;
    else this.offset = est < this.offset ? est : this.offset + (est - this.offset) * 0.02;

    for (const e of msg.ev) this.applyEvent(e);

    const states = new Map();
    for (const a of msg.ch) states.set(a[0], unpackChar(a));
    this.snaps.push({ tm: msg.tm, states });
    while (this.snaps.length > 40) this.snaps.shift();

    m.score = msg.sc;
    m.time = msg.tm;
    for (const [id, active, kind, w] of msg.pk) {
      const p = m.pickups.find((x) => x.id === id);
      if (p) { p.active = !!active; p.kind = kind; p.weaponId = w; }
    }
    const recv = now;
    this.projectiles = msg.pr.map(([id, w, x, y, z, vx, vy, vz]) => ({ id, weaponId: w, x, y, z, vx, vy, vz, recv }));

    // characters: remote ones are interpolated in step(); here we fix up our own
    for (const s of states.values()) {
      const c = m.characters[s.id];
      if (!c) continue;
      c.health = s.hp;
      for (const i of [0, 1]) {
        const id = i === 0 ? s.w0 : s.w1;
        if (c.weapons[i].id !== id) c.weapons[i] = new WeaponState(id);
      }
      if (c !== this.me) continue;
      if (s.alive && !c.alive) this.respawnLocal(c, s);
      if (!c.alive) continue;
      // ammo from the server unless we are mid-action
      if (msg.am && !c.cmd.fire && !c.weapon.reloading) {
        msg.am.forEach(([ammo, reserve], i) => { c.weapons[i].ammo = ammo; c.weapons[i].reserve = reserve; });
      }
      if (s.slot !== c.slot) { if (++this.slotMismatch > 3) { c.slot = s.slot; this.slotMismatch = 0; } } else this.slotMismatch = 0;
      // reconcile predicted position
      const predicted = this.hist.get(msg.ack);
      if (predicted) {
        const ex = s.x - predicted.x, ey = s.y - predicted.y, ez = s.z - predicted.z;
        const err = Math.hypot(ex, ey, ez);
        if (err > 2.5) this.snapTo(c, s);
        else if (err > 0.03) {
          const t = c.body.translation();
          c.body.setTranslation({ x: t.x + ex, y: t.y + ey, z: t.z + ez }, true);
          for (const [k, v] of this.hist) if (k > msg.ack) { v.x += ex; v.y += ey; v.z += ez; }
          if (Math.abs(ey) > 0.3) c.velY = s.velY;
        }
      }
      for (const k of this.hist.keys()) if (k <= msg.ack) this.hist.delete(k);
    }
  }

  snapTo(c, s) {
    c.body.setTranslation({ x: s.x, y: s.y + CENTER, z: s.z }, true);
    c.velY = s.velY;
    this.hist.clear();
    c.prevFeet = c.feet;
  }

  respawnLocal(c, s) {
    c.alive = true;
    c.health = 100;
    c.giveLoadout();
    c.velY = 0; c.vx = 0; c.vz = 0; c.kx = 0; c.kz = 0;
    c.yaw = s.yaw;
    c.protectT = 2;
    this.snapTo(c, s);
  }

  applyEvent(e) {
    const m = this.match;
    const ch = (id) => (id == null ? null : m.characters[id] || null);
    switch (e.t) {
      case 'shot':
        if (e.c === this.me.id) return; // already shown when we fired
        m.emit('shot', { char: ch(e.c), weaponId: e.w, origin: e.o, ends: e.e.map((x) => x && { ...x, hit: x.h, normal: x.n }) });
        break;
      case 'hit': {
        const target = ch(e.tg), attacker = ch(e.a);
        if (attacker && attacker !== target) attacker.damageDealt += e.am;
        m.emit('hit', { target, attacker, amount: e.am, head: e.hd, point: e.p });
        break;
      }
      case 'kill': {
        const victim = ch(e.v), killer = ch(e.k);
        victim.deaths++;
        if (killer) killer.kills++;
        m.emit('kill', { victim, killer, info: e.i, pos: e.pos, yaw: e.yaw });
        victim.kill();
        victim.respawnT = 3;
        if (victim === this.me) this.hist.clear();
        break;
      }
      case 'spawn': {
        const c = ch(e.c);
        if (c === this.me) {
          this.respawnLocal(c, { x: e.pos.x, y: e.pos.y, z: e.pos.z, yaw: e.yaw, velY: 0 });
        } else {
          c.alive = true;
          c.body.setTranslation({ x: e.pos.x, y: e.pos.y + CENTER, z: e.pos.z }, true);
          c.giveLoadout();
        }
        m.emit('spawn', { char: c });
        break;
      }
      case 'explosion':
        m.emit('explosion', { pos: e.pos, radius: e.r, weaponId: e.w });
        break;
      case 'pickup': {
        const p = m.pickups.find((x) => x.id === e.id);
        if (p) m.emit('pickup', { char: ch(e.c), pickup: { ...p } });
        break;
      }
      case 'matchOver':
        m.over = true;
        m.winner = e.winner;
        m.score = e.score;
        m.emit('matchOver', { winner: e.winner, score: e.score });
        break;
    }
  }

  /** One local prediction tick for our own character. */
  tick() {
    const m = this.match, me = this.me, game = this.game;
    if (me.alive && !m.over) {
      me.prevFeet = me.feet;
      const cmd = game.playerCtrl.getCommand(me, m);
      this.seq++;
      this.client.send({ t: 'in', s: this.seq, c: packCmd(cmd) });
      me.cmd = cmd;
      me.move(cmd, TICK);
      m.combat.updateWeapon(me, cmd, TICK);
      if (me.protectT > 0) me.protectT -= TICK;
      m.physics.step();
      const f = me.feet;
      this.hist.set(this.seq, { x: f.x, y: f.y, z: f.z });
      if (this.hist.size > 240) this.hist.delete(this.hist.keys().next().value);
    } else {
      m.physics.step(); // ragdolls
    }
  }

  step(dt) {
    this.acc += dt;
    let n = 0;
    while (this.acc >= TICK && n < 6) { this.tick(); this.acc -= TICK; n++; }
    if (n === 6) this.acc = 0;
    this.alpha = this.acc / TICK;
    this.interpolateRemotes();
    // projectiles: extrapolate from the last snapshot
    const now = performance.now() / 1000;
    this.match.combat.projectiles = this.projectiles.map((p) => {
      const t = now - p.recv;
      return { id: p.id, weaponId: p.weaponId, pos: { x: p.x + p.vx * t, y: p.y + p.vy * t, z: p.z + p.vz * t }, vel: { x: p.vx, y: p.vy, z: p.vz } };
    });
  }

  interpolateRemotes() {
    const snaps = this.snaps;
    if (!snaps.length) return;
    const rt = this.serverNow() - INTERP_DELAY;
    let a = snaps[0], b = snaps[snaps.length - 1];
    for (let i = 0; i < snaps.length - 1; i++) {
      if (snaps[i].tm <= rt && snaps[i + 1].tm >= rt) { a = snaps[i]; b = snaps[i + 1]; break; }
    }
    if (rt > b.tm) a = b; // ran out of data: hold the latest
    const k = b.tm > a.tm ? Math.min(1, Math.max(0, (rt - a.tm) / (b.tm - a.tm))) : 1;
    for (const c of this.match.characters) {
      if (c === this.me || !c.alive) continue;
      const sa = a.states.get(c.id), sb = b.states.get(c.id);
      if (!sa || !sb || !sb.alive || !sa.alive) continue;
      const x = sa.x + (sb.x - sa.x) * k, y = sa.y + (sb.y - sa.y) * k, z = sa.z + (sb.z - sa.z) * k;
      c.body.setTranslation({ x, y: y + CENTER, z }, true);
      c.prevFeet = { x, y, z };
      c.yaw = sa.yaw + wrap(sb.yaw - sa.yaw) * k;
      c.pitch = sa.pitch + (sb.pitch - sa.pitch) * k;
      c.vx = sb.vx; c.vz = sb.vz;
      c.grounded = sb.grounded;
      c.sprinting = sb.sprint;
      c.lastSpeed = sb.speed;
      c.slot = sb.slot;
      c.cmd = { ...c.cmd, fire: sb.fire, ads: sb.ads };
      c.weapon.reloadT = sb.reloading ? 1 : 0;
      c.protectT = sb.protect ? 1 : 0;
    }
  }
}
