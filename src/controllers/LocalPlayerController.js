import * as THREE from 'three';
import { emptyCommand } from '../sim/Character.js';
import { GROUPS } from '../sim/Physics.js';

// Turns keyboard/mouse into a command each tick and drives the third-person camera.
export class LocalPlayerController {
  constructor(input, camera, settings) {
    this.input = input;
    this.camera = camera;
    this.settings = settings;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.ads = false;
    this.camPos = new THREE.Vector3();
    this.camDist = 2.8;
    this.initialized = false;
    this.lastSlot = 0;
    this.shake = 0;
    this.recoilKick = 0;
  }

  syncTo(char) {
    this.lookYaw = char.yaw;
    this.lookPitch = 0;
    this.initialized = true;
  }

  /** Called every render frame for smooth mouse look. */
  look() {
    const { dx, dy } = this.input.consumeMouse();
    const sens = 0.0022 * (this.settings.sensitivity ?? 1) / (this.ads ? this.zoom : 1);
    this.lookYaw -= dx * sens;
    this.lookPitch -= dy * sens * (this.settings.invertY ? -1 : 1);
    this.lookPitch = Math.max(-1.35, Math.min(1.35, this.lookPitch));
  }

  addRecoil(amount) {
    this.lookPitch = Math.min(1.35, this.lookPitch + amount);
    this.lookYaw += (Math.random() - 0.5) * amount * 0.6;
    this.recoilKick = Math.min(0.3, this.recoilKick + amount * 2);
  }

  getCommand(char, match) {
    const i = this.input;
    if (!this.initialized) this.syncTo(char);
    const cmd = emptyCommand();
    if (this.enabled === false) {
      cmd.yaw = this.lookYaw; cmd.pitch = this.lookPitch;
      return cmd;
    }
    cmd.moveZ = (i.down('KeyW') || i.down('ArrowUp') ? 1 : 0) - (i.down('KeyS') || i.down('ArrowDown') ? 1 : 0);
    cmd.moveX = (i.down('KeyD') || i.down('ArrowRight') ? 1 : 0) - (i.down('KeyA') || i.down('ArrowLeft') ? 1 : 0);
    cmd.jump = i.down('Space');
    cmd.sprint = i.down('ShiftLeft') || i.down('ShiftRight');
    cmd.fire = i.mouse.left;
    cmd.ads = i.mouse.right;
    cmd.reload = i.down('KeyR');
    cmd.use = i.down('KeyE');
    if (i.consumePressed('Digit1')) cmd.slot = 0;
    if (i.consumePressed('Digit2')) cmd.slot = 1;
    if (i.consumePressed('KeyQ')) cmd.slot = 1 - char.slot;
    const wheel = i.consumeWheel();
    if (wheel !== 0) cmd.slot = 1 - char.slot;
    this.ads = cmd.ads && !char.weapon.reloading;
    this.zoom = this.ads ? char.weapon.def.zoom : 1;

    // aim correction: shoot from the eye toward what the crosshair is on
    const dir = new THREE.Vector3(-Math.sin(this.lookYaw) * Math.cos(this.lookPitch), Math.sin(this.lookPitch), -Math.cos(this.lookYaw) * Math.cos(this.lookPitch));
    const start = this.camPos.clone().addScaledVector(dir, this.camDist + 0.3);
    const hit = match.physics.ray(start, dir, 400, GROUPS.bullet, char.collider);
    const target = hit ? new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z) : start.clone().addScaledVector(dir, 400);
    const e = char.eye();
    const to = target.sub(new THREE.Vector3(e.x, e.y, e.z));
    if (to.length() > 1.5) {
      to.normalize();
      cmd.yaw = Math.atan2(-to.x, -to.z);
      cmd.pitch = Math.asin(Math.max(-1, Math.min(1, to.y)));
    } else {
      cmd.yaw = this.lookYaw;
      cmd.pitch = this.lookPitch;
    }
    return cmd;
  }

  /** Positions the camera behind the player's shoulder (or in first person when scoped). */
  updateCamera(char, match, dt, alpha = 1) {
    const cam = this.camera;
    const f = char.renderFeet || char.feet;
    const scoped = this.ads && char.weapon.def.scope;
    const pivot = new THREE.Vector3(f.x, f.y + 1.62, f.z);
    const yaw = this.lookYaw, pitch = this.lookPitch;
    const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    let dist = scoped ? 0 : this.ads ? 1.5 : 2.8;
    const side = scoped ? 0 : this.ads ? 0.45 : 0.6;
    const shoulder = pivot.clone().addScaledVector(right, side).add(new THREE.Vector3(0, scoped ? 0 : 0.12, 0));
    // keep the shoulder point out of walls
    const sideHit = match.physics.ray(pivot, right, side + 0.2, GROUPS.mapOnly);
    if (sideHit) shoulder.copy(pivot).addScaledVector(right, Math.max(0, sideHit.dist - 0.2));
    if (dist > 0) {
      const back = dir.clone().negate();
      const hit = match.physics.ray(shoulder, back, dist + 0.25, GROUPS.mapOnly);
      if (hit) dist = Math.max(0.3, hit.dist - 0.25);
    }
    this.camDist = dist;
    this.camPos.copy(shoulder).addScaledVector(dir, -dist);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 3);
      this.camPos.x += (Math.random() - 0.5) * this.shake * 0.3;
      this.camPos.y += (Math.random() - 0.5) * this.shake * 0.3;
    }
    cam.position.copy(this.camPos);
    cam.lookAt(this.camPos.clone().add(dir));
    const baseFov = this.settings.fov ?? 75;
    const targetFov = this.ads ? baseFov / (char.weapon.def.zoom || 1) : baseFov + (char.sprinting ? 6 : 0);
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 14);
    cam.updateProjectionMatrix();
    return { scoped };
  }
}
