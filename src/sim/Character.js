import RAPIER from '@dimforge/rapier3d-compat';
import { WEAPONS } from '../data/weapons.js';
import { GROUPS } from './Physics.js';

export const CAPSULE_R = 0.32;
export const CAPSULE_HH = 0.55; // half height of the cylinder part
export const EYE = 1.6; // eye height above feet
export const HEAD_Y = 1.47; // hits above this (from feet) count as headshots
const CENTER = CAPSULE_HH + CAPSULE_R; // capsule center above feet

export function emptyCommand() {
  return { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, fire: false, ads: false, reload: false, slot: -1, use: false };
}

export class WeaponState {
  constructor(id) {
    this.id = id;
    this.def = WEAPONS[id];
    this.ammo = this.def.mag;
    this.reserve = this.def.reserve;
    this.cooldown = 0;
    this.reloadT = 0;
    this.burstLeft = 0;
    this.burstT = 0;
    this.spin = 0;
    this.charge = 0;
    this.triggerHeld = false;
  }
  get reloading() { return this.reloadT > 0; }
}

// Simulation-side character. Only changes through commands, so the same code can run
// on a server later (a network controller would just deliver remote commands).
export class Character {
  constructor(match, { id, name, team, isBot, primary, secondary }) {
    this.match = match;
    this.id = id;
    this.name = name;
    this.team = team;
    this.isBot = isBot;
    this.loadout = { primary, secondary };
    this.alive = false;
    this.health = 100;
    this.kills = 0;
    this.deaths = 0;
    this.damageDealt = 0;
    this.respawnT = 0;
    this.protectT = 0;
    this.velY = 0;
    this.vx = 0;
    this.vz = 0;
    this.kx = 0; this.kz = 0; // knockback
    this.grounded = false;
    this.yaw = 0;
    this.pitch = 0;
    this.cmd = emptyCommand();
    this.lastSpeed = 0;
    this.lastHitBy = null;
    this.hazardT = 0;

    const phys = match.physics;
    this.body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -100, 0));
    this.collider = phys.world.createCollider(
      RAPIER.ColliderDesc.capsule(CAPSULE_HH, CAPSULE_R).setCollisionGroups(GROUPS.char),
      this.body,
    );
    phys.owners.set(this.collider.handle, this);
    this.controller = phys.world.createCharacterController(0.03);
    this.controller.enableAutostep(0.45, 0.25, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((60 * Math.PI) / 180);
    this.controller.setSlideEnabled(true);
    this.giveLoadout();
  }

  giveLoadout() {
    this.weapons = [new WeaponState(this.loadout.primary), new WeaponState(this.loadout.secondary)];
    this.slot = 0;
  }

  get weapon() { return this.weapons[this.slot]; }

  get feet() {
    const t = this.body.translation();
    return { x: t.x, y: t.y - CENTER, z: t.z };
  }

  eye() {
    const f = this.feet;
    return { x: f.x, y: f.y + EYE, z: f.z };
  }

  chest() {
    const f = this.feet;
    return { x: f.x, y: f.y + 1.2, z: f.z };
  }

  aimDir() {
    const cp = Math.cos(this.pitch);
    return { x: -Math.sin(this.yaw) * cp, y: Math.sin(this.pitch), z: -Math.cos(this.yaw) * cp };
  }

  spawnAt(p, yaw) {
    this.body.setTranslation({ x: p.x, y: p.y + CENTER + 0.05, z: p.z }, true);
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + CENTER + 0.05, z: p.z });
    this.alive = true;
    this.health = 100;
    this.velY = 0; this.vx = 0; this.vz = 0; this.kx = 0; this.kz = 0;
    this.yaw = yaw;
    this.pitch = 0;
    this.protectT = 2;
    this.lastHitBy = null;
    this.giveLoadout();
  }

  kill() {
    this.alive = false;
    this.body.setTranslation({ x: 0, y: -200 - this.id * 3, z: 0 }, false);
    this.body.setNextKinematicTranslation({ x: 0, y: -200 - this.id * 3, z: 0 });
  }

  /** Movement for one fixed tick. */
  move(cmd, dt) {
    const m = this.match;
    this.yaw = cmd.yaw;
    this.pitch = Math.max(-1.45, Math.min(1.45, cmd.pitch));
    const w = this.weapon;
    const speedMult = w.def.speedMult || 1;
    const sprinting = cmd.sprint && cmd.moveZ > 0.1 && !cmd.fire && !cmd.ads;
    let speed = (sprinting ? 9.2 : 6.4) * speedMult * (cmd.ads ? 0.6 : 1);

    // wish direction in world space (forward = -Z rotated by yaw)
    let ix = cmd.moveX, iz = cmd.moveZ;
    const len = Math.hypot(ix, iz);
    if (len > 1) { ix /= len; iz /= len; }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wx = ix * cos - iz * sin;
    const wz = -ix * sin - iz * cos;
    const accel = this.grounded ? 14 : 4;
    this.vx += (wx * speed - this.vx) * Math.min(1, accel * dt);
    this.vz += (wz * speed - this.vz) * Math.min(1, accel * dt);

    if (cmd.jump && this.grounded) {
      this.velY = m.jumpSpeed;
      this.grounded = false;
    }
    this.velY += m.gravity * dt;
    if (this.velY < -40) this.velY = -40;

    this.kx *= Math.pow(0.02, dt);
    this.kz *= Math.pow(0.02, dt);

    const desired = { x: (this.vx + this.kx) * dt, y: this.velY * dt, z: (this.vz + this.kz) * dt };
    this.controller.computeColliderMovement(this.collider, desired, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, GROUPS.move);
    const mv = this.controller.computedMovement();
    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.velY < 0) this.velY = -1;
    if (this.velY > 0 && mv.y < desired.y * 0.5) this.velY = 0; // bonked head
    this.lastSpeed = Math.hypot(mv.x, mv.z) / dt;
    this.sprinting = sprinting;
  }
}
