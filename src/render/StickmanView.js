import * as THREE from 'three';
import { Assets } from './Assets.js';

export const TEAM_COLORS = { blue: 0x2f7bff, red: 0xff3b3b, none: 0xf2f2f2 };

// Visual stickman: the Blender-built jointed model, animated procedurally.
export class StickmanView {
  constructor(color = TEAM_COLORS.none) {
    this.root = new THREE.Group();
    this.model = Assets.cloneStickman();
    this.root.add(this.model);
    this.bodyMat = this.model.userData.bodyMat;
    this.setColor(color);
    const j = (n) => this.model.getObjectByName(`j_${n}`);
    this.j = {
      hips: j('hips'), spine: j('spine'), neck: j('neck'), head: j('head'),
      shL: j('shoulder_L'), shR: j('shoulder_R'), elL: j('elbow_L'), elR: j('elbow_R'),
      handL: j('hand_L'), handR: j('hand_R'),
      hipL: j('hip_L'), hipR: j('hip_R'), knL: j('knee_L'), knR: j('knee_R'), ftL: j('foot_L'), ftR: j('foot_R'),
    };
    this.hipsY = this.j.hips.position.y;
    this.phase = 0;
    this.gun = null;
    this.gunId = null;
    this.recoil = 0;
    this.flash = 0;
    this.pose = 'idle';
  }

  setColor(hex) {
    this.color = hex;
    this.bodyMat.color.setHex(hex);
  }

  setGun(id) {
    if (this.gunId === id) return;
    if (this.gun) this.j.handR.remove(this.gun);
    this.gunId = id;
    if (!id) { this.gun = null; return; }
    this.gun = Assets.cloneGun(id);
    this.gun.rotation.x = -Math.PI / 2;
    this.gun.position.set(0, -0.03, 0);
    this.j.handR.add(this.gun);
  }

  muzzleWorld(out = new THREE.Vector3()) {
    const m = this.gun?.userData.muzzle;
    if (m) return m.getWorldPosition(out);
    return this.j.handR.getWorldPosition(out);
  }

  hitFlash() {
    this.flash = 0.12;
  }

  setVisible(v) {
    this.root.visible = v;
  }

  /**
   * @param {object} s  {speed, forward, strafe, grounded, pitch, firing, reloading, sprint}
   */
  animate(dt, s) {
    const j = this.j;
    const speed = s.speed || 0;
    const moving = speed > 0.3;
    this.phase += dt * (moving ? 2.0 + speed * 0.9 : 0);
    const amp = Math.min(1, speed / 6.5) * (s.sprint ? 1.1 : 0.75);
    const sw = Math.sin(this.phase);
    const dir = s.forward < -0.1 ? -1 : 1;

    // legs
    if (!s.grounded) {
      j.hipL.rotation.x = 0.7; j.knL.rotation.x = -1.1;
      j.hipR.rotation.x = 0.2; j.knR.rotation.x = -0.6;
    } else {
      j.hipL.rotation.x = sw * amp * dir;
      j.hipR.rotation.x = -sw * amp * dir;
      j.knL.rotation.x = -Math.max(0, -sw) * amp * 1.4 - 0.05;
      j.knR.rotation.x = -Math.max(0, sw) * amp * 1.4 - 0.05;
    }
    j.hipL.rotation.z = -s.strafe * 0.15 * amp;
    j.hipR.rotation.z = -s.strafe * 0.15 * amp;
    j.hips.position.y = this.hipsY - (moving && s.grounded ? Math.abs(Math.cos(this.phase)) * 0.05 * amp : 0);

    // upper body
    const pitch = s.pitch || 0;
    this.recoil = Math.max(0, this.recoil - dt * 6);
    j.spine.rotation.x = -pitch * 0.25 + (s.sprint ? -0.15 : 0);
    j.spine.rotation.y = 0.25; // bladed stance, gun on the right
    j.neck.rotation.y = -0.25;
    j.head.rotation.x = -pitch * 0.5;

    if (this.gunId) {
      const aim = Math.PI / 2 + pitch * 0.75 - this.recoil * 0.4;
      const reload = s.reloading ? Math.sin(performance.now() * 0.012) * 0.15 - 0.5 : 0;
      j.shR.rotation.set(aim + reload, -0.25, 0);
      j.elR.rotation.set(0.15 + this.recoil * 0.3, 0, 0);
      j.shL.rotation.set(aim + 0.1 + reload, 0.25, 0.6);
      j.elL.rotation.set(0.35, 0, 0);
      j.handR.rotation.set(-0.15 + pitch * 0.25, 0, 0);
      if (s.sprint && !s.firing) {
        j.shR.rotation.x = 0.9; j.shL.rotation.x = 0.9;
      }
    } else {
      // relaxed arms (menus)
      j.shR.rotation.set(-sw * amp * 0.8, 0, 0.12);
      j.shL.rotation.set(sw * amp * 0.8, 0, -0.12);
      j.elR.rotation.set(0.25, 0, 0);
      j.elL.rotation.set(0.25, 0, 0);
    }

    // hit flash
    if (this.flash > 0) {
      this.flash -= dt;
      this.bodyMat.emissive.setHex(0xffffff);
      this.bodyMat.emissiveIntensity = Math.max(0, this.flash * 6);
    } else {
      this.bodyMat.emissiveIntensity = 0;
    }
  }

  /** Limp pose used by ragdoll bodies. */
  ragdollPose(seed = 0) {
    const j = this.j;
    j.shR.rotation.set(2.2 + seed, 0, 0.6);
    j.shL.rotation.set(2.0 - seed, 0, -0.8);
    j.elR.rotation.set(0.8, 0, 0);
    j.elL.rotation.set(0.5, 0, 0);
    j.hipL.rotation.set(0.4 + seed * 0.3, 0, -0.2);
    j.hipR.rotation.set(-0.2, 0, 0.25);
    j.knL.rotation.set(-0.6, 0, 0);
    j.knR.rotation.set(-0.3, 0, 0);
    j.head.rotation.set(0.4, 0, 0);
    j.spine.rotation.set(0, 0, 0);
  }

  dispose() {
    this.root.removeFromParent();
    this.bodyMat.dispose();
  }
}
