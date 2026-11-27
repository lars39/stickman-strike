import { Physics, GROUPS } from './Physics.js';
import { Character } from './Character.js';
import { Combat } from './Combat.js';
import { WEAPONS, PRIMARY_IDS, SECONDARY_IDS } from '../data/weapons.js';

export const otherTeam = (t) => (t === 'blue' ? 'red' : 'blue');

const BOT_NAMES = [
  'Sticky', 'Noodle', 'Twiggy', 'Pixel', 'Bolt', 'Rusty', 'Scribble', 'Doodle', 'Chalk', 'Graphite',
  'Matchstick', 'Pencil', 'Wiry', 'Splinter', 'Static', 'Glitch', 'Echo', 'Nova', 'Zippy', 'Comet',
];

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The authoritative game state for one match. It knows nothing about rendering or input:
 * every character is driven by a controller that returns a command each tick. Today the
 * controllers are the local player and bots; online play would add a network controller
 * and run this same class on a server.
 */
export class Match {
  constructor(map, opts) {
    this.map = map;
    this.opts = opts;
    this.rand = mulberry(opts.seed ?? 1234);
    this.gravity = map.gravity ?? -20;
    this.jumpSpeed = map.gravity ? 6.2 : 7.6;
    this.killY = map.killY ?? -20;
    this.physics = new Physics(this.gravity);
    this.combat = new Combat(this);
    this.characters = [];
    this.controllers = new Map();
    this.listeners = [];
    this.score = { blue: 0, red: 0 };
    this.scoreLimit = opts.scoreLimit ?? 30;
    this.timeLimit = opts.timeLimit ?? 600;
    this.time = 0;
    this.over = false;
    this.winner = null;
    this.friendlyFire = false;
    this.pickups = [];
    this.navPoints = [];
    this.spawns = { blue: [], red: [] };
    this.tickCount = 0;
    this.mode = opts.mode || 'team'; // 'team' | 'ffa'
    this.isClient = !!opts.isClient; // client mirror: predicts own moves, never applies damage
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data) { for (const fn of this.listeners) fn(type, data); }

  /** Call after the map colliders have been created. */
  prepare() {
    this.physics.world.step(); // build the query structures
    const drop = ([x, z]) => {
      const hit = this.physics.ray({ x, y: 60, z }, { x: 0, y: -1, z: 0 }, 120, GROUPS.mapOnly);
      return hit && hit.normal.y > 0.6 ? { x, y: hit.point.y, z } : null;
    };
    for (const team of ['blue', 'red']) this.spawns[team] = this.map.spawns[team].map(drop).filter(Boolean);

    for (const [i, pt] of this.map.pickups.entries()) {
      const p = drop(pt);
      if (!p) continue;
      this.pickups.push({ id: i, pos: p, kind: i % 3 === 2 ? 'health' : 'weapon', weaponId: this.randomWeapon(), active: true, t: 0 });
    }

    // navigation points for bots: a grid of walkable spots
    const [sx, sz] = this.map.size;
    for (let x = -sx / 2 + 3; x <= sx / 2 - 3; x += 4.5) {
      for (let z = -sz / 2 + 3; z <= sz / 2 - 3; z += 4.5) {
        const p = drop([x, z]);
        if (!p || this.inHazard(p)) continue;
        const head = this.physics.ray({ x, y: p.y + 0.2, z }, { x: 0, y: 1, z: 0 }, 2, GROUPS.mapOnly);
        if (head) continue;
        this.navPoints.push(p);
      }
    }
  }

  randomWeapon() {
    const all = [...PRIMARY_IDS, ...SECONDARY_IDS.slice(1)];
    return all[Math.floor(this.rand() * all.length)];
  }

  inHazard(p) {
    for (const h of this.map.hazards || []) {
      if (Math.abs(p.x - h.x) < h.w / 2 && Math.abs(p.z - h.z) < h.d / 2 && p.y < (h.maxY ?? 0.1)) return h;
    }
    return null;
  }

  addCharacter(info, controller) {
    const id = info.id ?? this.characters.length;
    const c = new Character(this, { ...info, id });
    if (this.mode === 'ffa') c.team = `ffa${id}`;
    this.characters.push(c);
    this.controllers.set(c.id, controller);
    return c;
  }

  /** Builds the standard roster: the player, allied bots and enemy bots. */
  addRoster(playerTeam, playerLoadout, makePlayerController, makeBotController) {
    const enemy = otherTeam(playerTeam);
    const names = [...BOT_NAMES].sort(() => this.rand() - 0.5);
    const player = this.addCharacter({ name: this.opts.playerName || 'You', team: playerTeam, isBot: false, ...playerLoadout }, null);
    this.controllers.set(player.id, makePlayerController(player));
    const botLoadout = () => ({
      primary: PRIMARY_IDS[Math.floor(this.rand() * PRIMARY_IDS.length)],
      secondary: SECONDARY_IDS[Math.floor(this.rand() * SECONDARY_IDS.length)],
    });
    for (let i = 0; i < (this.mode === 'ffa' ? 0 : this.opts.allies); i++) {
      const c = this.addCharacter({ name: names.pop() || `Bot${i}`, team: playerTeam, isBot: true, ...botLoadout() }, null);
      this.controllers.set(c.id, makeBotController(c));
    }
    for (let i = 0; i < this.opts.enemies; i++) {
      const c = this.addCharacter({ name: names.pop() || `Bot${i + 10}`, team: enemy, isBot: true, ...botLoadout() }, null);
      this.controllers.set(c.id, makeBotController(c));
    }
    return player;
  }

  start() {
    for (const c of this.characters) this.respawn(c);
    this.physics.step();
  }

  pickSpawn(team) {
    const pts = this.spawns[team]?.length ? this.spawns[team] : this.navPoints;
    const enemies = this.characters.filter((c) => c.alive && c.team !== team);
    let best = pts[0], bestScore = -Infinity;
    for (const p of pts) {
      let near = Infinity;
      for (const e of enemies) {
        const f = e.feet;
        near = Math.min(near, Math.hypot(f.x - p.x, f.z - p.z));
      }
      const crowd = this.characters.filter((c) => c.alive && Math.hypot(c.feet.x - p.x, c.feet.z - p.z) < 1.2).length;
      const score = Math.min(near, 60) - crowd * 30 + this.rand() * 6;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  respawn(c) {
    const p = this.pickSpawn(c.team);
    const yaw = c.team === 'blue' ? 0 : c.team === 'red' ? Math.PI : this.rand() * Math.PI * 2; // face the enemy side
    c.spawnAt(p, yaw);
    this.emit('spawn', { char: c });
  }

  onKill(victim, killer, info) {
    if (!victim.alive) return;
    const pos = victim.feet;
    victim.deaths++;
    const enemyKill = killer && killer !== victim && killer.team !== victim.team;
    if (enemyKill) {
      killer.kills++;
      this.score[killer.team] = (this.score[killer.team] || 0) + 1;
    }
    this.emit('kill', { victim, killer: enemyKill ? killer : null, info, pos, yaw: victim.yaw });
    victim.kill();
    victim.respawnT = 3;
    if (enemyKill && this.score[killer.team] >= this.scoreLimit) this.finish(killer.team);
  }

  finish(winner) {
    if (this.over) return;
    this.over = true;
    this.winner = winner;
    this.emit('matchOver', { winner, score: { ...this.score } });
  }

  tick(dt) {
    if (this.over) return;
    this.tickCount++;
    this.time += dt;
    if (this.time >= this.timeLimit) {
      const s = this.score;
      this.finish(s.blue === s.red ? 'draw' : s.blue > s.red ? 'blue' : 'red');
      return;
    }
    for (const c of this.characters) {
      if (!c.alive) {
        c.respawnT -= dt;
        if (c.respawnT <= 0) this.respawn(c);
        continue;
      }
      const ctrl = this.controllers.get(c.id);
      const cmd = ctrl ? ctrl.getCommand(c, this, dt) : c.cmd;
      c.cmd = cmd;
      c.move(cmd, dt);
      this.combat.updateWeapon(c, cmd, dt);
      if (c.protectT > 0) c.protectT -= dt;

      const f = c.feet;
      const hz = this.inHazard(f);
      if (hz) {
        c.hazardT += dt;
        if (c.hazardT > 0.25) { this.combat.damage(c, hz.dps * c.hazardT, null, { hazard: true }); c.hazardT = 0; }
      }
      if (c.alive && f.y < this.killY) this.combat.damage(c, 999, null, { fell: true });
      if (c.alive) this.updatePickups(c, cmd);
    }
    this.combat.updateProjectiles(dt);
    for (const p of this.pickups) {
      if (!p.active) {
        p.t -= dt;
        if (p.t <= 0) {
          p.active = true;
          if (p.kind === 'weapon') p.weaponId = this.randomWeapon();
          this.emit('pickupSpawn', { pickup: p });
        }
      }
    }
    this.physics.step();
  }

  updatePickups(c, cmd) {
    const f = c.feet;
    for (const p of this.pickups) {
      if (!p.active) continue;
      if (Math.hypot(f.x - p.pos.x, f.z - p.pos.z) > 1.5 || Math.abs(f.y - p.pos.y) > 2) continue;
      if (p.kind === 'health') {
        if (c.health >= 100) continue;
        c.health = Math.min(100, c.health + 50);
      } else {
        const def = WEAPONS[p.weaponId];
        const slot = def.slot === 'primary' ? 0 : 1;
        if (c.weapons[slot].id === p.weaponId) {
          if (c.weapons[slot].reserve >= def.reserve) continue;
          c.weapons[slot].reserve = def.reserve; // ammo refill
        } else {
          if (!cmd.use) continue;
          const old = c.weapons[slot].id;
          c.weapons[slot] = new (c.weapons[slot].constructor)(p.weaponId);
          c.slot = slot;
          c.loadoutSwap = old;
        }
      }
      p.active = false;
      p.t = 12;
      this.emit('pickup', { char: c, pickup: p });
    }
  }

  dispose() {
    this.physics.dispose();
  }
}
