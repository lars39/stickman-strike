import { emptyCommand } from '../sim/Character.js';
import { GROUPS } from '../sim/Physics.js';
import { WEAPONS } from '../data/weapons.js';

export const DIFFICULTY = {
  easy: { reaction: 0.7, aimError: 0.09, turn: 3.0, burstPause: 0.6, sight: 45 },
  normal: { reaction: 0.42, aimError: 0.05, turn: 5.0, burstPause: 0.35, sight: 70 },
  hard: { reaction: 0.25, aimError: 0.028, turn: 8.0, burstPause: 0.2, sight: 100 },
  insane: { reaction: 0.12, aimError: 0.014, turn: 12.0, burstPause: 0.08, sight: 140 },
};

const PREFERRED_RANGE = {
  shotgun: 6, autoshotgun: 6, smg: 12, pistol: 14, revolver: 18, minigun: 15, rifle: 22, burst: 24,
  lmg: 22, grenade: 18, rocket: 22, dmr: 35, sniper: 45, railgun: 40,
};

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// AI that produces the same commands a human would. Swap this for a network
// controller and the rest of the game does not change.
export class BotController {
  constructor(char, difficulty = 'normal') {
    this.d = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.target = null;
    this.seenT = 0;
    this.lastSeenPos = null;
    this.goal = null;
    this.thinkT = Math.random() * 0.3;
    this.strafe = Math.random() > 0.5 ? 1 : -1;
    this.strafeT = 0;
    this.stuckT = 0;
    this.lastPos = null;
    this.yaw = char.yaw;
    this.pitch = 0;
    this.noise = Math.random() * 100;
    this.fireHold = 0;
    this.pauseT = 0;
    this.jumpT = 0;
    this.avoid = 0;
  }

  visible(char, other, match) {
    const e = char.eye();
    const t = other.chest();
    const dx = t.x - e.x, dy = t.y - e.y, dz = t.z - e.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > this.d.sight) return false;
    const hit = match.physics.ray(e, { x: dx / dist, y: dy / dist, z: dz / dist }, dist, GROUPS.bullet, char.collider);
    return !!hit && hit.owner === other;
  }

  pickGoal(char, match) {
    const pts = match.navPoints;
    if (char.health < 50) {
      const hp = match.pickups.filter((p) => p.active && p.kind === 'health');
      if (hp.length) return nearest(char.feet, hp).pos;
    }
    if (this.lastSeenPos && match.rand() < 0.6) return this.lastSeenPos;
    // head toward the enemy half most of the time
    const enemies = match.characters.filter((c) => c.alive && c.team !== char.team);
    if (enemies.length && match.rand() < 0.5) {
      const e = enemies[Math.floor(match.rand() * enemies.length)].feet;
      return { x: e.x + (match.rand() - 0.5) * 10, y: e.y, z: e.z + (match.rand() - 0.5) * 10 };
    }
    if (match.rand() < 0.25) {
      const wp = match.pickups.filter((p) => p.active && p.kind === 'weapon');
      if (wp.length) return wp[Math.floor(match.rand() * wp.length)].pos;
    }
    return pts.length ? pts[Math.floor(match.rand() * pts.length)] : { x: 0, y: 0, z: 0 };
  }

  getCommand(char, match, dt) {
    const cmd = emptyCommand();
    const f = char.feet;
    const w = char.weapon;
    this.thinkT -= dt;

    // --- perception
    if (this.thinkT <= 0) {
      this.thinkT = 0.2 + match.rand() * 0.15;
      let best = null, bestD = Infinity;
      for (const o of match.characters) {
        if (!o.alive || o.team === char.team) continue;
        const of = o.feet;
        const dist = Math.hypot(of.x - f.x, of.y - f.y, of.z - f.z);
        if (dist < bestD && this.visible(char, o, match)) { best = o; bestD = dist; }
      }
      if (best !== this.target) {
        this.target = best;
        this.seenT = 0;
      }
      if (best) this.lastSeenPos = { ...best.feet };
    }
    if (this.target && !this.target.alive) this.target = null;

    let wantYaw = this.yaw, wantPitch = 0;
    let moveDir = null; // world-space yaw to move toward
    const prefer = PREFERRED_RANGE[w.id] || 20;

    if (this.target) {
      this.seenT += dt;
      const t = this.target.chest();
      const e = char.eye();
      // lead moving targets a little
      const lead = WEAPONS[w.id].type === 'projectile' ? 0.25 : 0.05;
      const tx = t.x + (this.target.vx || 0) * lead, tz = t.z + (this.target.vz || 0) * lead;
      const dx = tx - e.x, dy = t.y - e.y - 0.05, dz = tz - e.z;
      const hd = Math.hypot(dx, dz);
      const n = this.noise + match.time;
      const err = this.d.aimError * (1 + Math.max(0, 1.5 - this.seenT));
      wantYaw = Math.atan2(-dx, -dz) + Math.sin(n * 1.7) * err;
      wantPitch = Math.atan2(dy, hd) + Math.cos(n * 2.3) * err * 0.6;
      const yawErr = Math.abs(wrap(wantYaw - this.yaw));
      // fire control
      if (this.seenT > this.d.reaction && yawErr < 0.12 && hd < WEAPONS[w.id].range) {
        if (this.pauseT > 0) this.pauseT -= dt;
        else {
          cmd.fire = WEAPONS[w.id].auto || WEAPONS[w.id].chargeTime ? true : (Math.floor(match.time * WEAPONS[w.id].fireRate * 2) % 2 === 0);
          this.fireHold += dt;
          if (WEAPONS[w.id].auto && this.fireHold > 0.6 + match.rand() * 0.6) { this.fireHold = 0; this.pauseT = this.d.burstPause; }
        }
      }
      cmd.ads = !!WEAPONS[w.id].scope && hd > 15;
      // movement while fighting: keep distance + strafe
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = 0.6 + match.rand() * 1.4; }
      const fwd = hd > prefer * 1.3 ? 1 : hd < prefer * 0.6 ? -1 : 0;
      cmd.moveZ = fwd;
      cmd.moveX = this.strafe * (cmd.ads ? 0.4 : 1);
      if (match.rand() < 0.004) cmd.jump = true;
      this.goal = null;
    } else {
      if (!this.goal || dist2(f, this.goal) < 4) this.goal = this.pickGoal(char, match);
      const gx = this.goal.x - f.x, gz = this.goal.z - f.z;
      moveDir = Math.atan2(-gx, -gz);
      // obstacle & ledge avoidance: probe ahead and turn to the clearest direction
      moveDir = this.steer(char, match, moveDir);
      wantYaw = moveDir;
      wantPitch = 0;
      cmd.moveZ = 1;
      cmd.sprint = true;
      if (w.ammo < w.def.mag * 0.4 && w.reserve > 0) cmd.reload = true;
    }

    // stuck detection
    this.stuckT += dt;
    if (this.stuckT > 1.0) {
      if (this.lastPos && dist2(f, this.lastPos) < 0.4 && (cmd.moveZ || cmd.moveX)) {
        cmd.jump = true;
        this.goal = this.pickGoal(char, match);
        this.avoid = (match.rand() - 0.5) * 3;
      }
      this.lastPos = { ...f };
      this.stuckT = 0;
    }

    // switch to secondary if out of ammo
    if (w.ammo === 0 && w.reserve === 0) cmd.slot = 1 - char.slot;
    else if (char.slot === 1 && char.weapons[0].ammo + char.weapons[0].reserve > 0 && !this.target) cmd.slot = 0;

    // pick up weapons sometimes
    cmd.use = match.rand() < 0.3;

    // smooth turning
    const turn = this.d.turn * dt;
    this.yaw += Math.max(-turn, Math.min(turn, wrap(wantYaw - this.yaw)));
    this.yaw = wrap(this.yaw);
    this.pitch += Math.max(-turn, Math.min(turn, wantPitch - this.pitch));
    cmd.yaw = this.yaw;
    cmd.pitch = this.pitch;

    // when moving toward a goal, translate the world move direction into local input
    if (moveDir !== null) {
      const rel = wrap(moveDir - this.yaw);
      cmd.moveZ = Math.cos(rel);
      cmd.moveX = -Math.sin(rel);
    } else if (this.target) {
      // don't strafe off ledges while fighting
      const sideYaw = this.yaw - (Math.PI / 2) * Math.sign(cmd.moveX || 1);
      if (!this.groundAhead(char, match, sideYaw, 1.6)) { cmd.moveX = -cmd.moveX; this.strafe = -this.strafe; }
      const fwdYaw = cmd.moveZ < 0 ? this.yaw + Math.PI : this.yaw;
      if (cmd.moveZ && !this.groundAhead(char, match, fwdYaw, 1.6)) cmd.moveZ = 0;
    }
    return cmd;
  }

  groundAhead(char, match, yaw, dist) {
    const f = char.feet;
    const p = { x: f.x - Math.sin(yaw) * dist, y: f.y + 0.6, z: f.z - Math.cos(yaw) * dist };
    const hit = match.physics.ray(p, { x: 0, y: -1, z: 0 }, 3.5, GROUPS.mapOnly);
    if (!hit) return false;
    return !match.inHazard(hit.point);
  }

  steer(char, match, yaw) {
    const f = char.feet;
    const origin = { x: f.x, y: f.y + 0.9, z: f.z };
    const blocked = (a) => {
      const d = { x: -Math.sin(a), y: 0, z: -Math.cos(a) };
      const hit = match.physics.ray(origin, d, 2.2, GROUPS.mapOnly);
      if (hit && hit.normal.y < 0.5) return true;
      return !this.groundAhead(char, match, a, 1.6);
    };
    yaw += this.avoid;
    this.avoid *= 0.95;
    if (!blocked(yaw)) return yaw;
    for (const off of [0.5, -0.5, 1.0, -1.0, 1.5, -1.5, 2.2, -2.2]) {
      if (!blocked(yaw + off)) return yaw + off;
    }
    return yaw + Math.PI;
  }
}

function dist2(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
function nearest(p, list) {
  let best = list[0], bd = Infinity;
  for (const it of list) { const d = dist2(p, it.pos); if (d < bd) { bd = d; best = it; } }
  return best;
}
