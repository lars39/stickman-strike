// Stickman Strike game server.
// Serves the built game (dist/) and runs authoritative matches over WebSockets at /ws.
// Start with: npm run build && npm start   (PORT env var, default 8080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as THREE from 'three';
import { initPhysics } from '../src/sim/Physics.js';
import { Match } from '../src/sim/Match.js';
import { emptyCommand } from '../src/sim/Character.js';
import { MapBuilder } from '../src/render/MapBuilder.js';
import { BotController } from '../src/controllers/BotController.js';
import { MAPS, MAP_BY_ID } from '../src/data/maps.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  PROTOCOL_VERSION, TICK_RATE, INTERP_DELAY, SNAPSHOT_RATE, MODES, capacity, unpackCmd, packChar, packEvent,
} from '../src/net/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 8080;
const log = (...a) => console.log(new Date().toISOString(), ...a);

await initPhysics();

// ---------------------------------------------------------------- static files
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const httpServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: clients.size }));
    return;
  }
  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST)) { res.writeHead(403); res.end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Build the client first: npm run build'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---------------------------------------------------------------- players & rooms
const clients = new Set();
const rooms = new Map(); // code -> Room
let nextClientId = 1;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  let c;
  do { c = Array.from({ length: 5 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join(''); } while (rooms.has(c));
  return c;
}

/** Feeds a remote player's commands into the match, one per tick. */
class NetController {
  constructor() { this.queue = []; this.last = emptyCommand(); this.ack = 0; }
  push(seq, cmd) {
    if (seq <= this.ack) return;
    this.queue.push({ seq, cmd });
    if (this.queue.length > 12) this.queue.splice(0, this.queue.length - 4); // way behind: catch up
  }
  getCommand() {
    const next = this.queue.shift();
    if (next) { this.last = next.cmd; this.ack = next.seq; return next.cmd; }
    return { ...this.last, slot: -1 }; // no input arrived this tick: keep doing the same thing
  }
}

class Room {
  constructor(mode, isPrivate, mapId) {
    this.code = newCode();
    this.mode = mode;
    this.private = isPrivate;
    this.mapId = MAP_BY_ID[mapId] ? mapId : MAPS[Math.floor(Math.random() * MAPS.length)].id;
    this.players = []; // clients in this room
    this.state = 'lobby';
    this.created = Date.now();
    this.events = [];
    rooms.set(this.code, this);
    log('room', this.code, mode, isPrivate ? 'private' : 'public', this.mapId);
  }

  get cap() { return capacity(this.mode); }

  add(client) {
    if (this.players.length >= this.cap || this.state !== 'lobby') return false;
    this.players.push(client);
    client.room = this;
    this.broadcastLobby();
    if (this.players.length === this.cap) setTimeout(() => this.start(false), 1200);
    return true;
  }

  remove(client) {
    this.players = this.players.filter((p) => p !== client);
    client.room = null;
    if (this.state === 'playing' && client.charId != null) {
      // a bot takes over for the player who left
      const c = this.match.characters[client.charId];
      if (c) this.match.controllers.set(c.id, new BotController(c, 'normal'));
    }
    if (this.players.length === 0) this.close();
    else if (this.state === 'lobby') this.broadcastLobby();
  }

  lobbyInfo() {
    return {
      code: this.code, mode: this.mode, private: this.private, mapId: this.mapId, cap: this.cap,
      players: this.players.map((p, i) => ({ name: p.name, host: i === 0 })),
    };
  }

  broadcastLobby() {
    for (const p of this.players) send(p, { t: 'lobby', room: this.lobbyInfo(), you: p.id });
  }

  start(fillWithBots) {
    if (this.state !== 'lobby') return;
    if (!fillWithBots && this.players.length < this.cap) return;
    this.state = 'playing';
    const mode = MODES[this.mode];
    const ffa = this.mode === 'ffa';
    const map = MAP_BY_ID[this.mapId];
    const seed = (Math.random() * 1e9) | 0;
    const m = new Match(map, { seed, mode: ffa ? 'ffa' : 'team', scoreLimit: mode.scoreLimit, timeLimit: mode.timeLimit });
    new MapBuilder(new THREE.Scene(), m.physics, map).build();
    m.prepare();
    this.match = m;

    // humans first, alternating teams; then bots fill the empty slots
    const roster = [];
    const add = (info, ctrl) => {
      const c = m.addCharacter(info, ctrl);
      roster.push({ id: c.id, name: c.name, team: c.team, isBot: c.isBot, primary: info.primary, secondary: info.secondary });
      return c;
    };
    this.players.forEach((p, i) => {
      p.ctrl = new NetController();
      const c = add({ name: p.name, team: i % 2 ? 'red' : 'blue', isBot: false, ...p.loadout }, p.ctrl);
      p.charId = c.id;
    });
    const total = ffa ? Math.max(this.players.length, 6) : this.cap;
    const botNames = ['Sticky', 'Noodle', 'Twiggy', 'Pixel', 'Bolt', 'Rusty', 'Doodle', 'Chalk'];
    const prim = Object.keys(WEAPONS).filter((k) => WEAPONS[k].slot === 'primary');
    for (let i = this.players.length; i < total; i++) {
      const c = add({
        name: `${botNames[i % botNames.length]} (bot)`, team: i % 2 ? 'red' : 'blue', isBot: true,
        primary: prim[Math.floor(m.rand() * prim.length)], secondary: 'pistol',
      }, null);
      m.controllers.set(c.id, new BotController(c, 'normal'));
    }
    m.on((type, d) => {
      const e = packEvent(type, d);
      if (e) this.events.push(e);
      if (type === 'matchOver') this.onOver();
    });
    // lag compensation: remember where everyone was for the last second
    this.history = [];
    const byChar = new Map(this.players.map((p) => [p.charId, p]));
    m.lagComp = (shooter) => {
      const p = byChar.get(shooter.id);
      if (!p || !this.history.length) return null;
      const back = Math.min(0.35, INTERP_DELAY + (p.rtt || 0) / 2000);
      const want = m.time - back;
      let snap = this.history[0];
      for (const h of this.history) if (Math.abs(h.time - want) < Math.abs(snap.time - want)) snap = h;
      const past = new Map();
      for (const c of m.characters) if (c.alive && snap.pos.has(c)) past.set(c, snap.pos.get(c));
      return past;
    };
    m.start();
    for (const p of this.players) {
      send(p, { t: 'start', you: p.charId, mode: this.mode, mapId: this.mapId, seed, scoreLimit: mode.scoreLimit, timeLimit: mode.timeLimit, roster, code: this.code });
    }
    log('start', this.code, this.mode, this.mapId, `${this.players.length} humans, ${total - this.players.length} bots`);

    const dt = 1 / TICK_RATE;
    let last = performance.now();
    let acc = 0;
    let ticks = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      acc += Math.min(0.25, (now - last) / 1000);
      last = now;
      while (acc >= dt) {
        acc -= dt;
        if (this.state === 'playing' || this.state === 'over') {
          if (!m.over) {
            m.tick(dt);
            const pos = new Map();
            for (const c of m.characters) if (c.alive) pos.set(c, c.feet);
            this.history.push({ time: m.time, pos });
            if (this.history.length > TICK_RATE) this.history.shift();
          }
          ticks++;
          if (ticks % Math.round(TICK_RATE / SNAPSHOT_RATE) === 0) this.snapshot();
        }
      }
    }, 1000 / TICK_RATE / 2);
  }

  snapshot() {
    const m = this.match;
    const base = {
      t: 'snap', tm: Math.round(m.time * 1000) / 1000,
      ch: m.characters.map(packChar),
      pr: m.combat.projectiles.map((p) => [p.id, p.weaponId, ...[p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z].map((v) => Math.round(v * 100) / 100)]),
      pk: m.pickups.map((p) => [p.id, p.active ? 1 : 0, p.kind, p.weaponId]),
      sc: m.score,
      ev: this.events,
    };
    this.events = [];
    for (const p of this.players) {
      const c = m.characters[p.charId];
      const msg = { ...base, ack: p.ctrl.ack, am: c.weapons.map((w) => [w.ammo, w.reserve]) };
      send(p, msg);
    }
  }

  onOver() {
    this.state = 'over';
    setTimeout(() => {
      this.snapshot();
      for (const p of this.players) { send(p, { t: 'ended' }); p.room = null; p.charId = null; }
      this.players = [];
      this.close();
    }, 6000);
  }

  close() {
    clearInterval(this.timer);
    if (this.match) this.match.dispose();
    this.match = null;
    rooms.delete(this.code);
    log('room closed', this.code);
  }
}

function send(client, msg) {
  if (client.ws.readyState === 1) client.ws.send(JSON.stringify(msg));
}

const cleanName = (n) => String(n || 'Player').replace(/[^\w .\-]/g, '').trim().slice(0, 14) || 'Player';
const cleanLoadout = (l = {}) => ({
  primary: WEAPONS[l.primary]?.slot === 'primary' ? l.primary : 'rifle',
  secondary: WEAPONS[l.secondary]?.slot === 'secondary' ? l.secondary : 'pistol',
});

// ---------------------------------------------------------------- websocket
const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 16 * 1024 });
wss.on('connection', (ws) => {
  const client = { id: nextClientId++, ws, name: 'Player', loadout: cleanLoadout(), room: null, inputs: 0, inputWindow: Date.now() };
  clients.add(client);
  send(client, { t: 'welcome', id: client.id, v: PROTOCOL_VERSION, modes: MODES });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.t) {
      case 'hello':
        client.name = cleanName(msg.name);
        client.loadout = cleanLoadout(msg.loadout);
        break;
      case 'queue': {
        if (!MODES[msg.mode] || client.room) return;
        let room = [...rooms.values()].find((r) => !r.private && r.state === 'lobby' && r.mode === msg.mode && r.players.length < r.cap);
        if (!room) room = new Room(msg.mode, false, null);
        room.add(client);
        break;
      }
      case 'create': {
        if (!MODES[msg.mode] || client.room) return;
        new Room(msg.mode, true, msg.mapId).add(client);
        break;
      }
      case 'join': {
        const room = rooms.get(String(msg.code || '').toUpperCase().trim());
        if (!room) return send(client, { t: 'error', msg: 'No room with that code.' });
        if (room.state !== 'lobby') return send(client, { t: 'error', msg: 'That match already started.' });
        if (client.room) client.room.remove(client);
        if (!room.add(client)) send(client, { t: 'error', msg: 'That room is full.' });
        break;
      }
      case 'start':
        if (client.room && client.room.state === 'lobby') client.room.start(true);
        break;
      case 'leave':
        if (client.room) client.room.remove(client);
        send(client, { t: 'left' });
        break;
      case 'in': {
        // rate limit: at most ~90 inputs per second
        const now = Date.now();
        if (now - client.inputWindow > 1000) { client.inputWindow = now; client.inputs = 0; }
        if (++client.inputs > 90) return;
        if (client.ctrl && Number.isInteger(msg.s) && Array.isArray(msg.c)) client.ctrl.push(msg.s, unpackCmd(msg.c));
        break;
      }
      case 'ping':
        client.rtt = Math.max(0, Math.min(400, Number(msg.rtt) || 0));
        send(client, { t: 'pong', ts: msg.ts });
        break;
    }
  });
  ws.on('close', () => {
    if (client.room) client.room.remove(client);
    clients.delete(client);
  });
});

httpServer.listen(PORT, () => log(`Stickman Strike server on http://localhost:${PORT}  (WebSocket /ws)`));
