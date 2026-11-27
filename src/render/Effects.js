import * as THREE from 'three';
import { Assets } from './Assets.js';

// Short-lived visuals: tracers, flashes, sparks, explosions, projectiles and pickups.
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.projMeshes = new Map();
    this.pickupMeshes = new Map();
    this.sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    this.flashGeo = new THREE.SphereGeometry(1, 8, 6);
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, depthWrite: false });
    this.decalGeo = new THREE.CircleGeometry(0.07, 8);
    this.decalMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.decals = [];
    this.lightPool = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffc070, 0, 8, 2);
      scene.add(l);
      this.lightPool.push({ light: l, t: 0 });
    }
  }

  flashLight(pos, color, intensity, dur) {
    const slot = this.lightPool.reduce((a, b) => (a.t < b.t ? a : b));
    slot.light.position.copy(pos);
    slot.light.color.setHex(color);
    slot.light.intensity = intensity;
    slot.light.distance = intensity > 40 ? 18 : 8;
    slot.t = dur;
    slot.max = dur;
    slot.base = intensity;
  }

  tracer(from, to, color = 0xfff0b0, width = 1, life = 0.06) {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, linewidth: width });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.items.push({ obj: line, life, max: life, kind: 'fade' });
  }

  beam(from, to, color) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(0.04, 0.04, len, 6, 1, true);
    geo.translate(0, len / 2, 0);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(from);
    m.lookAt(to);
    this.scene.add(m);
    this.items.push({ obj: m, life: 0.35, max: 0.35, kind: 'beam' });
  }

  muzzleFlash(pos, size = 0.12) {
    const m = new THREE.Mesh(this.flashGeo, this.flashMat.clone());
    m.position.copy(pos);
    m.scale.setScalar(size);
    this.scene.add(m);
    this.items.push({ obj: m, life: 0.05, max: 0.05, kind: 'flash' });
    this.flashLight(pos, 0xffc070, 6, 0.05);
  }

  sparks(pos, normal, color = 0xffd080, n = 6) {
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.sparkGeo, mat);
      m.position.copy(pos);
      const v = new THREE.Vector3(normal?.x || 0, normal?.y || 1, normal?.z || 0).multiplyScalar(2 + Math.random() * 2)
        .add(new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4));
      this.scene.add(m);
      this.items.push({ obj: m, life: 0.35, max: 0.35, kind: 'particle', v, g: 12 });
    }
  }

  decal(pos, normal) {
    const m = new THREE.Mesh(this.decalGeo, this.decalMat);
    m.position.set(pos.x + normal.x * 0.01, pos.y + normal.y * 0.01, pos.z + normal.z * 0.01);
    m.lookAt(pos.x + normal.x, pos.y + normal.y, pos.z + normal.z);
    this.scene.add(m);
    this.decals.push(m);
    if (this.decals.length > 120) this.scene.remove(this.decals.shift());
  }

  inkSplat(pos, color) {
    this.sparks(pos, { x: 0, y: 1, z: 0 }, color, 8);
  }

  explosion(pos, radius) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, depthWrite: false });
    const m = new THREE.Mesh(this.flashGeo, mat);
    m.position.copy(pos);
    this.scene.add(m);
    this.items.push({ obj: m, life: 0.45, max: 0.45, kind: 'boom', r: radius });
    const smokeMat = new THREE.MeshStandardMaterial({ color: 0x444444, transparent: true, opacity: 0.6, depthWrite: false });
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Mesh(this.flashGeo, smokeMat.clone());
      s.position.copy(pos);
      s.scale.setScalar(0.5);
      const v = new THREE.Vector3((Math.random() - 0.5) * 4, 1 + Math.random() * 2, (Math.random() - 0.5) * 4);
      this.scene.add(s);
      this.items.push({ obj: s, life: 1.2, max: 1.2, kind: 'smoke', v });
    }
    this.sparks(pos, { x: 0, y: 1, z: 0 }, 0xffb050, 16);
    this.flashLight(pos, 0xff8030, 80, 0.3);
  }

  // projectiles follow sim state
  syncProjectiles(list) {
    const live = new Set();
    for (const p of list) {
      live.add(p.id);
      let m = this.projMeshes.get(p.id);
      if (!m) {
        if (p.weaponId === 'rocket') {
          m = new THREE.Group();
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x5a6b3a }));
          body.rotation.x = Math.PI / 2;
          const glow = new THREE.Mesh(this.flashGeo, new THREE.MeshBasicMaterial({ color: 0xffa040 }));
          glow.scale.setScalar(0.12);
          glow.position.z = 0.3;
          m.add(body, glow);
        } else {
          m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3d4a2a, emissive: 0x334400 }));
        }
        this.scene.add(m);
        this.projMeshes.set(p.id, m);
      }
      m.position.set(p.pos.x, p.pos.y, p.pos.z);
      const v = p.vel;
      m.lookAt(p.pos.x + v.x, p.pos.y + v.y, p.pos.z + v.z);
      m.rotateY(Math.PI);
      if (p.weaponId === 'rocket' && Math.random() < 0.6) {
        const s = new THREE.Mesh(this.flashGeo, new THREE.MeshBasicMaterial({ color: 0xbbbbbb, transparent: true, opacity: 0.5, depthWrite: false }));
        s.position.copy(m.position);
        s.scale.setScalar(0.12);
        this.scene.add(s);
        this.items.push({ obj: s, life: 0.6, max: 0.6, kind: 'smoke', v: new THREE.Vector3(0, 0.3, 0) });
      }
    }
    for (const [id, m] of this.projMeshes) {
      if (!live.has(id)) { this.scene.remove(m); this.projMeshes.delete(id); }
    }
  }

  syncPickups(pickups, t) {
    for (const p of pickups) {
      let entry = this.pickupMeshes.get(p.id);
      if (!entry || entry.weaponId !== p.weaponId || entry.kind !== p.kind) {
        if (entry) this.scene.remove(entry.group);
        const g = new THREE.Group();
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.12, 20), new THREE.MeshStandardMaterial({ color: 0x333a44 }));
        pad.position.y = 0.06;
        const ringColor = p.kind === 'health' ? 0x3dff7a : 0xffd23d;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.04, 8, 32), new THREE.MeshBasicMaterial({ color: ringColor }));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.13;
        g.add(pad, ring);
        let item;
        if (p.kind === 'health') {
          item = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x22aa44, emissiveIntensity: 0.6 });
          const a = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.16), mat);
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), mat);
          item.add(a, b);
        } else {
          item = Assets.cloneGun(p.weaponId);
          item.scale.setScalar(1.1);
        }
        item.position.y = 0.9;
        g.add(item);
        g.position.set(p.pos.x, p.pos.y, p.pos.z);
        this.scene.add(g);
        entry = { group: g, item, weaponId: p.weaponId, kind: p.kind };
        this.pickupMeshes.set(p.id, entry);
      }
      entry.item.visible = p.active;
      entry.item.rotation.y = t * 1.5;
      entry.item.position.y = 0.9 + Math.sin(t * 2 + p.id) * 0.1;
    }
  }

  update(dt) {
    for (const s of this.lightPool) {
      if (s.t > 0) { s.t -= dt; s.light.intensity = Math.max(0, (s.t / s.max) * s.base); }
      else s.light.intensity = 0;
    }
    for (const it of this.items) {
      it.life -= dt;
      const k = Math.max(0, it.life / it.max);
      const o = it.obj;
      switch (it.kind) {
        case 'fade': o.material.opacity = k * 0.85; break;
        case 'beam': o.material.opacity = k; o.scale.x = o.scale.y = 1 + (1 - k) * 3; break;
        case 'flash': break;
        case 'particle':
          it.v.y -= it.g * dt;
          o.position.addScaledVector(it.v, dt);
          o.scale.setScalar(k + 0.2);
          break;
        case 'boom': o.scale.setScalar(it.r * (1 - k * k) * 0.9 + 0.3); o.material.opacity = k; break;
        case 'smoke': o.position.addScaledVector(it.v, dt); o.scale.setScalar(0.5 + (1 - k) * 1.5); o.material.opacity = k * 0.5; break;
      }
      if (it.life <= 0) {
        this.scene.remove(o);
        if (it.kind === 'fade' || it.kind === 'beam') { o.geometry.dispose(); o.material.dispose(); }
        else if (o.material && o.material !== this.flashMat && it.kind !== 'particle') o.material.dispose?.();
      }
    }
    this.items = this.items.filter((i) => i.life > 0);
  }

  dispose() {
    for (const it of this.items) this.scene.remove(it.obj);
    for (const m of this.projMeshes.values()) this.scene.remove(m);
    for (const e of this.pickupMeshes.values()) this.scene.remove(e.group);
    for (const d of this.decals) this.scene.remove(d);
    for (const s of this.lightPool) this.scene.remove(s.light);
  }
}
