import { GROUPS } from './Physics.js';
import { HEAD_Y, CAPSULE_R, CAPSULE_HH } from './Character.js';

// Weapon firing, projectiles and damage. Emits events on match.bus for the renderer/HUD.
export class Combat {
  constructor(match) {
    this.match = match;
    this.projectiles = [];
    this.nextProjId = 1;
  }

  /** Runs weapon logic for one character for one tick. */
  updateWeapon(c, cmd, dt) {
    const w = c.weapon;
    const d = w.def;
    w.cooldown = Math.max(0, w.cooldown - dt);

    // weapon switch
    if (cmd.slot >= 0 && cmd.slot !== c.slot && c.weapons[cmd.slot]) {
      w.reloadT = 0; w.burstLeft = 0; w.spin = 0; w.charge = 0;
      c.slot = cmd.slot;
      c.weapon.cooldown = Math.max(c.weapon.cooldown, 0.35);
      this.match.emit('switch', { char: c });
      return;
    }

    // reloading
    if (w.reloadT > 0) {
      w.reloadT -= dt;
      if (w.reloadT <= 0) {
        const need = d.mag - w.ammo;
        const take = Math.min(need, w.reserve);
        w.ammo += take;
        w.reserve -= take;
        w.reloadT = 0;
        this.match.emit('reloaded', { char: c });
      }
      return;
    }
    const wantReload = (cmd.reload && w.ammo < d.mag) || (w.ammo === 0 && w.burstLeft === 0);
    if (wantReload && w.reserve > 0) {
      w.reloadT = d.reload;
      w.burstLeft = 0;
      w.charge = 0;
      this.match.emit('reload', { char: c });
      return;
    }

    // minigun spin up
    if (d.spinUp) w.spin = cmd.fire ? Math.min(d.spinUp, w.spin + dt) : Math.max(0, w.spin - dt * 2);

    // burst continuation
    if (w.burstLeft > 0) {
      w.burstT -= dt;
      if (w.burstT <= 0 && w.ammo > 0) {
        this.fire(c, w, cmd);
        w.burstLeft--;
        w.burstT = d.burstDelay;
      }
      if (w.ammo === 0) w.burstLeft = 0;
      w.triggerHeld = cmd.fire;
      return;
    }

    const triggerPulled = cmd.fire && (d.auto || !w.triggerHeld);
    // railgun charges while trigger held, fires on charge complete
    if (d.chargeTime) {
      if (cmd.fire && w.cooldown <= 0 && w.ammo > 0) {
        w.charge += dt;
        if (w.charge >= d.chargeTime) {
          w.charge = 0;
          this.fire(c, w, cmd);
          w.cooldown = 1 / d.fireRate;
        }
      } else w.charge = Math.max(0, w.charge - dt * 2);
      w.triggerHeld = cmd.fire;
      return;
    }
    if (triggerPulled && w.cooldown <= 0 && w.ammo > 0 && (!d.spinUp || w.spin >= d.spinUp)) {
      this.fire(c, w, cmd);
      w.cooldown = 1 / d.fireRate;
      if (d.burst) {
        w.burstLeft = d.burst - 1;
        w.burstT = d.burstDelay;
      }
    }
    w.triggerHeld = cmd.fire;
  }

  spreadFor(c, w, cmd) {
    const d = w.def;
    let s = d.spread;
    if (cmd.ads) s = d.adsSpread ?? s * 0.45;
    if (c.lastSpeed > 1) s *= 1.35;
    if (!c.grounded) s *= 1.8;
    return s;
  }

  fire(c, w, cmd) {
    const m = this.match;
    const d = w.def;
    w.ammo--;
    c.protectT = 0;
    const eye = c.eye();
    const base = c.aimDir();
    const spread = this.spreadFor(c, w, cmd);
    const pellets = d.pellets || 1;

    if (d.type === 'projectile') {
      const dir = jitter(base, spread, m.rand);
      const start = { x: eye.x + dir.x * 0.8, y: eye.y + dir.y * 0.8 - 0.15, z: eye.z + dir.z * 0.8 };
      const p = {
        id: this.nextProjId++, owner: c, weaponId: w.id, def: d,
        pos: start, vel: { x: dir.x * d.projSpeed, y: dir.y * d.projSpeed, z: dir.z * d.projSpeed },
        life: d.range / d.projSpeed + 2, fuse: d.fuse || 99,
      };
      if (!m.isClient) this.projectiles.push(p);
      m.emit('shot', { char: c, weaponId: w.id, origin: eye, ends: [], projectile: p });
      return;
    }

    const ends = [];
    for (let i = 0; i < pellets; i++) {
      const dir = jitter(base, spread, m.rand);
      const rewound = m.lagComp && !c.isBot ? m.lagComp(c) : null;
      ends.push(rewound ? this.hitscanRewound(c, eye, dir, d, w.id, rewound) : this.hitscan(c, eye, dir, d, w.id));
    }
    m.emit('shot', { char: c, weaponId: w.id, origin: eye, ends });
  }

  hitscan(c, origin, dir, d, weaponId) {
    const phys = this.match.physics;
    let o = { ...origin };
    let remaining = d.range;
    let pierce = d.pierce || 0;
    let exclude = c.collider;
    let end = null;
    const hitChars = new Set();
    for (let guard = 0; guard < 6; guard++) {
      const hit = phys.ray(o, dir, remaining, GROUPS.bullet, exclude);
      if (!hit) {
        end = { x: o.x + dir.x * remaining, y: o.y + dir.y * remaining, z: o.z + dir.z * remaining, hit: null };
        break;
      }
      const target = hit.owner;
      if (target && target.alive && !hitChars.has(target)) {
        hitChars.add(target);
        const head = hit.point.y - target.feet.y > HEAD_Y;
        const travelled = d.range - remaining + hit.dist;
        const falloff = travelled > d.range * 0.6 ? 1 - 0.5 * ((travelled - d.range * 0.6) / (d.range * 0.4)) : 1;
        const dmg = d.damage * (head ? d.headMult : 1) * falloff;
        this.damage(target, dmg, c, { head, weaponId, dir, point: hit.point });
        if (pierce > 0) {
          pierce--;
          remaining -= hit.dist + 0.05;
          o = { x: hit.point.x + dir.x * 0.05, y: hit.point.y + dir.y * 0.05, z: hit.point.z + dir.z * 0.05 };
          exclude = target.collider;
          continue;
        }
        end = { ...hit.point, hit: 'char', normal: hit.normal };
        break;
      }
      end = { ...hit.point, hit: 'map', normal: hit.normal };
      break;
    }
    return end;
  }

  /**
   * Lag-compensated hitscan (online): characters are tested where the shooter saw them,
   * using their positions from a moment ago, with an exact ray-vs-capsule test.
   * @param {Map<Character, {x,y,z}>} past  feet positions to test against
   */
  hitscanRewound(c, origin, dir, d, weaponId, past) {
    const phys = this.match.physics;
    const wall = phys.ray(origin, dir, d.range, GROUPS.mapOnly);
    const limit = wall ? wall.dist : d.range;
    const hits = [];
    for (const [target, f] of past) {
      if (target === c || !target.alive) continue;
      const t = rayCapsule(origin, dir, f, CAPSULE_R, CAPSULE_HH);
      if (t !== null && t < limit) hits.push({ target, t });
    }
    hits.sort((a, b) => a.t - b.t);
    let pierce = d.pierce || 0;
    for (const h of hits) {
      const point = { x: origin.x + dir.x * h.t, y: origin.y + dir.y * h.t, z: origin.z + dir.z * h.t };
      const head = point.y - past.get(h.target).y > HEAD_Y;
      const falloff = h.t > d.range * 0.6 ? 1 - 0.5 * ((h.t - d.range * 0.6) / (d.range * 0.4)) : 1;
      this.damage(h.target, d.damage * (head ? d.headMult : 1) * falloff, c, { head, weaponId, dir, point });
      if (pierce-- <= 0) return { ...point, hit: 'char' };
    }
    if (wall) return { ...wall.point, hit: 'map', normal: wall.normal };
    return { x: origin.x + dir.x * d.range, y: origin.y + dir.y * d.range, z: origin.z + dir.z * d.range, hit: null };
  }

  damage(target, amount, attacker, info = {}) {
    const m = this.match;
    if (!target.alive || m.over || m.isClient) return;
    if (target.protectT > 0) return;
    if (attacker && attacker !== target && attacker.team === target.team && !m.friendlyFire) return;
    if (attacker === target) amount *= info.selfMult ?? 1;
    target.health -= amount;
    if (attacker && attacker !== target) {
      target.lastHitBy = attacker;
      attacker.damageDealt += amount;
    }
    m.emit('hit', { target, attacker, amount, ...info });
    if (target.health <= 0) m.onKill(target, attacker === target ? target.lastHitBy || target : attacker, info);
  }

  updateProjectiles(dt) {
    const m = this.match;
    const phys = m.physics;
    for (const p of this.projectiles) {
      p.life -= dt;
      p.fuse -= dt;
      if (p.life <= 0 || p.fuse <= 0) { this.explode(p, p.pos); continue; }
      p.vel.y -= (p.def.gravity || 0) * dt;
      const v = p.vel;
      const sp = Math.hypot(v.x, v.y, v.z);
      const step = sp * dt;
      const dir = { x: v.x / sp, y: v.y / sp, z: v.z / sp };
      const hit = phys.ray(p.pos, dir, step, GROUPS.bullet, p.owner.collider);
      if (hit) {
        if (p.def.bounce && !(hit.owner && hit.owner.alive)) {
          // reflect
          const n = hit.normal;
          const dot = v.x * n.x + v.y * n.y + v.z * n.z;
          v.x = (v.x - 2 * dot * n.x) * 0.55;
          v.y = (v.y - 2 * dot * n.y) * 0.45;
          v.z = (v.z - 2 * dot * n.z) * 0.55;
          p.pos = { x: hit.point.x + n.x * 0.05, y: hit.point.y + n.y * 0.05, z: hit.point.z + n.z * 0.05 };
          m.emit('bounce', { p });
          continue;
        }
        this.explode(p, { x: hit.point.x - dir.x * 0.1, y: hit.point.y - dir.y * 0.1, z: hit.point.z - dir.z * 0.1 });
        continue;
      }
      p.pos = { x: p.pos.x + v.x * dt, y: p.pos.y + v.y * dt, z: p.pos.z + v.z * dt };
      if (p.pos.y < m.killY - 5) p.dead = true;
    }
    this.projectiles = this.projectiles.filter((p) => !p.dead);
  }

  explode(p, pos) {
    p.dead = true;
    const m = this.match;
    const d = p.def;
    m.emit('explosion', { pos, radius: d.splash, weaponId: p.weaponId });
    for (const c of m.characters) {
      if (!c.alive) continue;
      const ch = c.chest();
      const dx = ch.x - pos.x, dy = ch.y - pos.y, dz = ch.z - pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > d.splash) continue;
      // line of sight against the map only
      if (dist > 0.3) {
        const dir = { x: -dx / dist, y: -dy / dist, z: -dz / dist };
        const block = m.physics.ray(ch, dir, dist - 0.2, GROUPS.mapOnly);
        if (block) continue;
      }
      const k = 1 - dist / d.splash;
      const dmg = d.damage * (0.35 + 0.65 * k);
      const push = 14 * k / Math.max(dist, 0.5);
      c.kx += dx * push; c.kz += dz * push;
      c.velY = Math.max(c.velY, 7 * k);
      c.grounded = false;
      this.damage(c, dmg, p.owner, { weaponId: p.weaponId, splash: true, selfMult: d.selfDamage ?? 1, dir: { x: dx / (dist || 1), y: 0.3, z: dz / (dist || 1) } });
    }
  }
}

function jitter(dir, spread, rand) {
  if (spread <= 0) return dir;
  // random point in a cone
  const a = rand() * Math.PI * 2;
  const r = Math.sqrt(rand()) * spread;
  // build basis
  const up = Math.abs(dir.y) > 0.95 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  let rx = up.y * dir.z - up.z * dir.y, ry = up.z * dir.x - up.x * dir.z, rz = up.x * dir.y - up.y * dir.x;
  const rl = Math.hypot(rx, ry, rz); rx /= rl; ry /= rl; rz /= rl;
  const ux = dir.y * rz - dir.z * ry, uy = dir.z * rx - dir.x * rz, uz = dir.x * ry - dir.y * rx;
  const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
  const x = dir.x + rx * ca + ux * sa, y = dir.y + ry * ca + uy * sa, z = dir.z + rz * ca + uz * sa;
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
}

/** Distance along a ray to a vertical capsule standing on `feet`, or null. */
export function rayCapsule(o, d, feet, r, hh) {
  const y0 = feet.y + r, y1 = feet.y + r + 2 * hh; // segment ends (sphere centers)
  let best = null;
  // infinite vertical cylinder
  const ox = o.x - feet.x, oz = o.z - feet.z;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-9) {
    const b = 2 * (ox * d.x + oz * d.z), cc = ox * ox + oz * oz - r * r;
    const disc = b * b - 4 * a * cc;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      const y = o.y + d.y * t;
      if (t >= 0 && y >= y0 && y <= y1) best = t;
    }
  }
  // end spheres
  for (const cy of [y0, y1]) {
    const px = o.x - feet.x, py = o.y - cy, pz = o.z - feet.z;
    const b = px * d.x + py * d.y + pz * d.z;
    const cc = px * px + py * py + pz * pz - r * r;
    const disc = b * b - cc;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && (best === null || t < best)) best = t;
  }
  return best;
}
