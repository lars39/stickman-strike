// Shared between the game server and the browser client.
export const PROTOCOL_VERSION = 1;
export const TICK_RATE = 60;
export const SNAPSHOT_RATE = 20; // snapshots per second
export const INTERP_DELAY = 0.1; // seconds remote players are shown in the past

export const MODES = {
  solo: { name: 'Solos', desc: '1 vs 1', teamSize: 1, teams: 2, scoreLimit: 10, timeLimit: 300 },
  duo: { name: 'Duos', desc: '2 vs 2', teamSize: 2, teams: 2, scoreLimit: 15, timeLimit: 420 },
  trio: { name: 'Trios', desc: '3 vs 3', teamSize: 3, teams: 2, scoreLimit: 20, timeLimit: 480 },
  ffa: { name: 'Free-for-all', desc: 'Up to 8, everyone for themselves', maxPlayers: 8, minPlayers: 2, scoreLimit: 15, timeLimit: 420 },
};

export const capacity = (mode) => (MODES[mode].maxPlayers ?? MODES[mode].teamSize * MODES[mode].teams);

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

// --- commands (client -> server) --------------------------------------------
export function packCmd(c) {
  return [r2(c.moveX), r2(c.moveZ), r3(c.yaw), r3(c.pitch),
    (c.jump ? 1 : 0) | (c.sprint ? 2 : 0) | (c.fire ? 4 : 0) | (c.ads ? 8 : 0) | (c.reload ? 16 : 0) | (c.use ? 32 : 0), c.slot];
}
export function unpackCmd(a) {
  const f = a[4] | 0;
  const num = (v, lim) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
  return {
    moveX: num(a[0], 1), moveZ: num(a[1], 1), yaw: num(a[2], 1e4), pitch: num(a[3], 1.5),
    jump: !!(f & 1), sprint: !!(f & 2), fire: !!(f & 4), ads: !!(f & 8), reload: !!(f & 16), use: !!(f & 32),
    slot: a[5] === 0 || a[5] === 1 ? a[5] : -1,
  };
}

// --- characters (server -> client) ------------------------------------------
export function packChar(c) {
  const f = c.feet;
  const flags = (c.alive ? 1 : 0) | (c.grounded ? 2 : 0) | (c.sprinting ? 4 : 0) | (c.cmd.fire ? 8 : 0)
    | (c.weapon.reloading ? 16 : 0) | (c.protectT > 0 ? 32 : 0) | (c.cmd.ads ? 64 : 0);
  return [c.id, r2(f.x), r2(f.y), r2(f.z), r3(c.yaw), r3(c.pitch), r2(c.vx), r2(c.vz), flags,
    Math.max(0, Math.ceil(c.health)), c.slot, c.weapons[0].id, c.weapons[1].id, r2(c.lastSpeed), r2(c.velY)];
}
export function unpackChar(a) {
  return {
    id: a[0], x: a[1], y: a[2], z: a[3], yaw: a[4], pitch: a[5], vx: a[6], vz: a[7],
    alive: !!(a[8] & 1), grounded: !!(a[8] & 2), sprint: !!(a[8] & 4), fire: !!(a[8] & 8),
    reloading: !!(a[8] & 16), protect: !!(a[8] & 32), ads: !!(a[8] & 64),
    hp: a[9], slot: a[10], w0: a[11], w1: a[12], speed: a[13], velY: a[14],
  };
}

// --- events: replace character objects with ids -----------------------------
const charId = (c) => (c ? c.id : null);
export function packEvent(type, d) {
  switch (type) {
    case 'shot': return { t: type, c: d.char.id, w: d.weaponId, o: d.origin, e: d.ends.map((e) => e && { x: r2(e.x), y: r2(e.y), z: r2(e.z), h: e.hit, n: e.normal && { x: r2(e.normal.x), y: r2(e.normal.y), z: r2(e.normal.z) } }) };
    case 'hit': return { t: type, tg: d.target.id, a: charId(d.attacker), am: Math.round(d.amount), hd: !!d.head, p: d.point && { x: r2(d.point.x), y: r2(d.point.y), z: r2(d.point.z) } };
    case 'kill': return { t: type, v: d.victim.id, k: charId(d.killer), pos: d.pos, yaw: d.yaw, i: { weaponId: d.info.weaponId, head: !!d.info.head, fell: !!d.info.fell, hazard: !!d.info.hazard, splash: !!d.info.splash, dir: d.info.dir } };
    case 'spawn': return { t: type, c: d.char.id, pos: d.char.feet, yaw: d.char.yaw };
    case 'explosion': return { t: type, pos: d.pos, r: d.radius, w: d.weaponId };
    case 'pickup': return { t: type, c: d.char.id, id: d.pickup.id };
    case 'reload': return { t: type, c: d.char.id };
    case 'matchOver': return { t: type, winner: d.winner, score: d.score };
    default: return null;
  }
}
