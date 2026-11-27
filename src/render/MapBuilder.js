import * as THREE from 'three';
import { quatY } from '../sim/Physics.js';

// Builds a map's visuals (Three.js) and static colliders (Rapier) from map data.
export class MapBuilder {
  constructor(scene, physics, map) {
    this.scene = scene;
    this.physics = physics;
    this.map = map;
    this.group = new THREE.Group();
    this.group.name = 'map';
    scene.add(this.group);
    this.mats = new Map();
    this.lights = 0;
    this.animated = [];
    this.geo = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 20),
      cone: new THREE.ConeGeometry(1, 1, 10),
      sphere: new THREE.SphereGeometry(1, 24, 16),
      rock: new THREE.IcosahedronGeometry(1, 1),
      stud: new THREE.CylinderGeometry(0.22, 0.22, 0.18, 12),
    };
  }

  mat(color, opts = {}) {
    const key = `${color}|${opts.emissive ?? ''}|${opts.rough ?? ''}`;
    if (!this.mats.has(key)) {
      const m = new THREE.MeshStandardMaterial({
        color,
        roughness: opts.rough ?? 0.8,
        metalness: 0.05,
        emissive: opts.emissive ?? 0x000000,
        emissiveIntensity: opts.emissive ? 1.4 : 0,
        flatShading: !!opts.flat,
      });
      this.mats.set(key, m);
    }
    return this.mats.get(key);
  }

  mesh(geo, mat, opts = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = !opts.noShadow;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  // --- builder API used by map definitions -------------------------------
  box(x, y, z, w, h, d, color, opts = {}) {
    const m = this.mesh(this.geo.box, this.mat(color, opts), opts);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    if (opts.rotY) m.rotation.y = opts.rotY;
    if (opts.collide !== false) {
      this.physics.addBox(x, y + h / 2, z, w / 2, h / 2, d / 2, opts.rotY ? quatY(opts.rotY) : null);
    }
    if (opts.light && this.lights < 6) {
      this.lights++;
      const l = new THREE.PointLight(opts.light, 30, 22, 1.6);
      l.position.set(x, y - 0.5, z);
      this.group.add(l);
    }
    if (opts.studs) {
      const sm = this.mat(color, opts);
      const n = Math.max(1, Math.floor(w / 1.1));
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const s = new THREE.Mesh(this.geo.stud, sm);
          s.position.set(((i + 0.5) / n - 0.5) * w * 0.8, 0.5 + 0.09 / h, ((j + 0.5) / n - 0.5) * d * 0.8);
          s.scale.set(1 / w, 1 / h, 1 / d);
          m.add(s);
        }
      }
    }
    if (opts.lava) this.animated.push({ type: 'lava', mat: m.material });
    return m;
  }

  /** Ramp rising `h` over `len`, ascending toward direction (sin rotY, 0, -cos rotY). */
  ramp(x, z, w, len, h, rotY, color, opts = {}) {
    const y0 = opts.y0 ?? 0;
    const t = 0.3;
    const a = Math.atan2(h, len);
    const L = Math.hypot(len, h);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(a, -rotY, 0, 'YXZ'));
    const n = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const c = new THREE.Vector3(x, y0 + h / 2, z).addScaledVector(n, -t / 2);
    const m = this.mesh(this.geo.box, this.mat(color, opts), opts);
    m.scale.set(w, t, L + 0.1);
    m.position.copy(c);
    m.quaternion.copy(q);
    this.physics.addBox(c.x, c.y, c.z, w / 2, t / 2, L / 2 + 0.05, { x: q.x, y: q.y, z: q.z, w: q.w });
    return m;
  }

  cyl(x, y, z, r, h, color, opts = {}) {
    const m = this.mesh(this.geo.cyl, this.mat(color, opts), opts);
    m.scale.set(r, h, r);
    m.position.set(x, y + h / 2, z);
    if (opts.collide !== false) this.physics.addCylinder(x, y + h / 2, z, r, h / 2);
    if (opts.light && this.lights < 6) {
      this.lights++;
      const l = new THREE.PointLight(opts.light, 40, 26, 1.6);
      l.position.set(x, y + 1.5, z);
      this.group.add(l);
    }
    return m;
  }

  tree(x, z, s, color, snowy) {
    this.cyl(x, 0, z, 0.25 * s, 2.2 * s, 0x6b4a2f);
    const leaf = this.mat(color, { flat: true });
    for (let i = 0; i < 3; i++) {
      const c = this.mesh(this.geo.cone, leaf);
      const r = (1.8 - i * 0.45) * s;
      c.scale.set(r, 2 * s, r);
      c.position.set(x, (2 + i * 1.1) * s, z);
    }
    if (snowy) {
      const c = this.mesh(this.geo.cone, this.mat(0xffffff, { flat: true }));
      c.scale.set(0.5 * s, 0.8 * s, 0.5 * s);
      c.position.set(x, 4.7 * s, z);
    }
    // foliage blocks bullets a bit: a ball collider in the canopy
    this.physics.addBall(x, 3 * s, z, 1.1 * s);
  }

  rock(x, z, r, color, opts = {}) {
    const m = this.mesh(this.geo.rock, this.mat(color, { flat: true }), opts);
    const y = opts.y ?? r * 0.35;
    m.scale.set(r, r * 0.8, r * 1.1);
    m.rotation.set(x * 0.3, z * 0.7, 0);
    m.position.set(x, y, z);
    if (opts.collide !== false) this.physics.addBall(x, y, z, r * 0.85);
  }

  ball(x, z, r, color) {
    const m = this.mesh(this.geo.sphere, this.mat(color, { rough: 0.35 }));
    m.scale.setScalar(r);
    m.position.set(x, r, z);
    this.physics.addBall(x, r, z, r);
  }

  planet(x, y, z, r, color) {
    const m = new THREE.Mesh(this.geo.sphere, new THREE.MeshStandardMaterial({ color, roughness: 1, emissive: color, emissiveIntensity: 0.15 }));
    m.scale.setScalar(r);
    m.position.set(x, y, z);
    this.group.add(m);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 1.3, r * 1.8, 64), new THREE.MeshBasicMaterial({ color: 0xc9b89a, side: THREE.DoubleSide, transparent: true, opacity: 0.55 }));
    ring.position.copy(m.position);
    ring.rotation.set(1.2, 0.3, 0);
    this.group.add(ring);
  }

  // --- whole map ------------------------------------------------------------
  build() {
    const { map, scene } = this;
    const th = map.theme;
    const [sx, sz] = map.size;

    scene.background = new THREE.Color(th.sky);
    scene.fog = new THREE.Fog(th.fog[0], th.fog[1], th.fog[2]);
    this.addSky(th);

    const hemi = new THREE.HemisphereLight(th.night ? 0x8888ff : 0xffffff, th.ground, th.amb * (th.night ? 1.8 : 1));
    this.group.add(hemi);
    const sun = new THREE.DirectionalLight(th.dusk ? 0xffc08a : 0xffffff, th.sun);
    sun.position.set(30, 60, 20);
    sun.castShadow = true;
    const ext = Math.max(sx, sz) * 0.6;
    Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 200 });
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.group.add(sun);
    this.group.add(sun.target);

    if (!map.noGround) {
      const g = this.box(0, -1, 0, sx + 40, 1, sz + 40, th.ground, { noShadow: true });
      if (typeof document !== 'undefined') { // the game server builds maps without a DOM
        g.material = new THREE.MeshStandardMaterial({ color: th.ground, roughness: 0.95, map: gridTexture(th.ground) });
        g.material.map.repeat.set((sx + 40) / 4, (sz + 40) / 4);
      }
    }
    if (map.walls > 0) {
      const h = map.walls, t = 1.5;
      this.box(0, 0, -sz / 2 - t / 2, sx + t * 2, h, t, th.wall);
      this.box(0, 0, sz / 2 + t / 2, sx + t * 2, h, t, th.wall);
      this.box(-sx / 2 - t / 2, 0, 0, t, h, sz, th.wall);
      this.box(sx / 2 + t / 2, 0, 0, t, h, sz, th.wall);
    }
    if (!map.killY) {
      // invisible boundary so nobody leaves the map
      const H = 60;
      for (const [x, z, w, d] of [[0, -sz / 2 - 1, sx + 4, 1], [0, sz / 2 + 1, sx + 4, 1], [-sx / 2 - 1, 0, 1, sz + 4], [sx / 2 + 1, 0, 1, sz + 4]]) {
        this.physics.addBox(x, H / 2 - 2, z, w / 2, H / 2, d / 2);
      }
    }
    map.build(this);
    if (th.snow && typeof document !== 'undefined') this.addSnow(sx, sz);
  }

  addSky(th) {
    const geo = new THREE.SphereGeometry(400, 32, 16);
    const top = new THREE.Color(th.sky).multiplyScalar(th.night ? 0.4 : 0.75);
    const bottom = new THREE.Color(th.fog[0]);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: top }, bottom: { value: bottom } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y*1.5+0.2,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, h),1.0); }',
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -1;
    sky.userData.followCamera = true;
    this.group.add(sky);
    this.sky = sky;
    if (th.stars || th.night) {
      const n = th.stars ? 2500 : 700;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3().randomDirection();
        if (!th.stars) v.y = Math.abs(v.y);
        v.multiplyScalar(380);
        pos.set([v.x, v.y, v.z], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, fog: false }));
      sky.add(stars);
    }
  }

  addSnow(sx, sz) {
    const n = 1500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * sx, Math.random() * 25, (Math.random() - 0.5) * sz], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12 }));
    this.group.add(p);
    this.animated.push({ type: 'snow', points: p });
  }

  update(dt, t, camera) {
    if (this.sky && camera) this.sky.position.copy(camera.position);
    for (const a of this.animated) {
      if (a.type === 'lava') a.mat.emissiveIntensity = 1.2 + Math.sin(t * 2) * 0.3;
      if (a.type === 'snow') {
        const arr = a.points.geometry.attributes.position.array;
        for (let i = 1; i < arr.length; i += 3) {
          arr[i] -= dt * 1.5;
          arr[i - 1] += Math.sin(t + i) * dt * 0.3;
          if (arr[i] < 0) arr[i] = 25;
        }
        a.points.geometry.attributes.position.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry && !Object.values(this.geo).includes(o.geometry)) o.geometry.dispose();
    });
    Object.values(this.geo).forEach((g) => g.dispose());
    this.mats.forEach((m) => { m.map?.dispose(); m.dispose(); });
  }
}

function gridTexture(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const base = new THREE.Color(color);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, 128, 128);
  const dark = base.clone().multiplyScalar(0.85);
  ctx.strokeStyle = `#${dark.getHexString()}`;
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 128, 128);
  for (let i = 0; i < 40; i++) {
    const v = base.clone().multiplyScalar(0.92 + Math.random() * 0.12);
    ctx.fillStyle = `#${v.getHexString()}`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 6, 6);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
