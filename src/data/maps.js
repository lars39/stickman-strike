// Map definitions. Each map is data plus a build(b) function that calls the builder
// (see render/MapBuilder.js). Coordinates: Y is up, boxes are (x, yBottom, z, w, h, d).
// Blue spawns toward +Z, red spawns toward -Z. Spawns only need x/z; the game drops
// them onto whatever surface is below.

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const line = (n, x0, z0, x1, z1) =>
  Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
  });

const mirror = (pts) => pts.map(([x, z]) => [-x, -z]);
const spawnsFrom = (blue) => ({ blue, red: mirror(blue) });

export const MAPS = [
  // ------------------------------------------------------------------ 1
  {
    id: 'warehouse', name: 'Warehouse 9', desc: 'Crate mazes, shelving and a central catwalk.',
    size: [80, 80], theme: { sky: 0x9fb4c7, fog: [0x9fb4c7, 40, 140], ground: 0x6b6f75, wall: 0x8a6f52, sun: 1.6, amb: 0.9 },
    walls: 8,
    spawns: spawnsFrom(line(6, -20, 34, 20, 34)),
    pickups: [[0, 0], [-28, 0], [28, 0], [0, 20], [0, -20], [-20, -20], [20, 20]],
    build(b) {
      const r = rng(9);
      // shelving rows
      for (const x of [-30, -18, 18, 30]) {
        for (const z of [-14, 14]) b.box(x, 0, z, 3, 5, 14, 0x5a4a3a);
      }
      // central catwalk with ramps
      b.box(0, 3, 0, 20, 0.4, 5, 0x55595e);
      for (const x of [-7, 7]) for (const z of [-1.8, 1.8]) b.box(x, 0, z, 0.5, 3, 0.5, 0x3a3d42);
      b.ramp(-14, 0, 5, 8, 3.4, Math.PI / 2, 0x55595e);
      b.ramp(14, 0, 5, 8, 3.4, -Math.PI / 2, 0x55595e);
      // crates
      for (let i = 0; i < 46; i++) {
        const x = (r() - 0.5) * 66, z = (r() - 0.5) * 50;
        if (Math.abs(x) < 16 && Math.abs(z) < 5) continue;
        const s = 1.4 + r() * 1.2;
        b.box(x, 0, z, s, s, s, r() > 0.5 ? 0xb8864b : 0x9c6f3c, { rotY: r() * 0.6 });
        if (r() > 0.7) b.box(x, s, z, s * 0.8, s * 0.8, s * 0.8, 0xc59559, { rotY: r() });
      }
      // ceiling beams (visual)
      for (let z = -36; z <= 36; z += 9) b.box(0, 9, z, 80, 0.6, 0.6, 0x45484d, { collide: false, noShadow: true });
    },
  },
  // ------------------------------------------------------------------ 2
  {
    id: 'desert', name: 'Dune Ruins', desc: 'Sun-baked ruins around a central mesa.',
    size: [100, 100], theme: { sky: 0xf2c98f, fog: [0xf2c98f, 50, 190], ground: 0xd9b37a, wall: 0xc4975e, sun: 2.4, amb: 1.0 },
    walls: 6,
    spawns: spawnsFrom(line(6, -24, 42, 24, 42)),
    pickups: [[0, 0], [-30, 10], [30, -10], [-20, -25], [20, 25], [0, 30], [0, -30]],
    build(b) {
      const r = rng(21);
      // mesa
      b.box(0, 0, 0, 16, 4, 16, 0xc08a52);
      b.box(0, 4, 0, 9, 2, 9, 0xb57f49);
      b.ramp(0, 11.5, 5, 7, 4, 0, 0xc08a52);
      b.ramp(0, -11.5, 5, 7, 4, Math.PI, 0xc08a52);
      // pillars
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2, rad = 24 + (i % 2) * 6;
        const h = 3 + r() * 6;
        b.cyl(Math.cos(a) * rad, 0, Math.sin(a) * rad, 0.9, h, 0xd8b07a);
        if (r() > 0.6) b.box(Math.cos(a) * rad, h, Math.sin(a) * rad, 2.2, 0.6, 2.2, 0xd8b07a);
      }
      // broken walls
      for (let i = 0; i < 16; i++) {
        const x = (r() - 0.5) * 80, z = (r() - 0.5) * 70;
        if (Math.hypot(x, z) < 12) continue;
        b.box(x, 0, z, 6 + r() * 6, 1.5 + r() * 3, 1, 0xc9a06a, { rotY: r() * Math.PI });
      }
      // rocks
      for (let i = 0; i < 14; i++) {
        const x = (r() - 0.5) * 85, z = (r() - 0.5) * 85;
        if (Math.hypot(x, z) < 12 || Math.abs(z) > 38) continue;
        b.rock(x, z, 1 + r() * 1.8, 0xb08a5e);
      }
    },
  },
  // ------------------------------------------------------------------ 3
  {
    id: 'frost', name: 'Frostbite Outpost', desc: 'Snowy cabins, pine trees and ice blocks.',
    size: [90, 90], theme: { sky: 0xcfe4f5, fog: [0xdbe9f5, 30, 120], ground: 0xf4f7fb, wall: 0x9fb6c8, sun: 1.7, amb: 1.2, snow: true },
    walls: 5,
    spawns: spawnsFrom(line(6, -22, 38, 22, 38)),
    pickups: [[0, 0], [-25, 0], [25, 0], [-12, 18], [12, -18], [0, 26], [0, -26]],
    build(b) {
      const r = rng(33);
      const cabin = (cx, cz, rot) => {
        // walls with a doorway; rot 0 => door faces +z
        const w = 8, d = 6, h = 3.2, t = 0.4, c = 0x7a5536;
        const pts = rot ? [[0, -d / 2, w, t], [-w / 2, 0, t, d], [w / 2, 0, t, d]] : [[0, d / 2, w, t], [-w / 2, 0, t, d], [w / 2, 0, t, d]];
        for (const [ox, oz, ww, dd] of pts) b.box(cx + ox, 0, cz + oz, ww, h, dd, c);
        const dz = rot ? d / 2 : -d / 2;
        b.box(cx - 2.6, 0, cz + dz, 2.8, h, t, c);
        b.box(cx + 2.6, 0, cz + dz, 2.8, h, t, c);
        b.box(cx, 2.3, cz + dz, 2.4, 0.9, t, c);
        b.box(cx, h, cz, w + 0.6, 0.4, d + 0.6, 0xeef3f8);
      };
      cabin(-14, -6, 0); cabin(14, 6, 1); cabin(-22, 20, 1); cabin(22, -20, 0);
      // watchtower
      for (const [x, z] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) b.box(x, 0, z, 0.5, 5, 0.5, 0x6b4a30);
      b.box(0, 5, 0, 5, 0.4, 5, 0x7a5536);
      b.ramp(0, 7.0, 2.4, 9, 5.4, 0, 0x7a5536);
      // ice blocks
      for (let i = 0; i < 14; i++) {
        const x = (r() - 0.5) * 70, z = (r() - 0.5) * 60;
        if (Math.hypot(x, z) < 8) continue;
        b.box(x, 0, z, 2 + r() * 2, 1.2 + r() * 1.5, 2 + r() * 2, 0xa8d8f0, { rotY: r(), rough: 0.1 });
      }
      for (let i = 0; i < 34; i++) {
        const x = (r() - 0.5) * 84, z = (r() - 0.5) * 84;
        if (Math.hypot(x, z) < 10 || Math.abs(z) > 34 && Math.abs(x) < 28) continue;
        b.tree(x, z, 0.8 + r() * 0.6, 0x2f5d3a, true);
      }
    },
  },
  // ------------------------------------------------------------------ 4
  {
    id: 'neon', name: 'Neon District', desc: 'Night streets between glowing towers.',
    size: [90, 90], theme: { sky: 0x0b0820, fog: [0x140c2c, 25, 110], ground: 0x24222c, wall: 0x2a2440, sun: 0.5, amb: 0.55, night: true },
    walls: 10,
    spawns: spawnsFrom(line(6, -20, 38, 20, 38)),
    pickups: [[0, 0], [-15, 0], [15, 0], [0, 15], [0, -15], [-30, 30], [30, -30]],
    build(b) {
      const r = rng(44);
      const neon = [0xff2bd6, 0x22f0ff, 0xfff04a, 0x7cff4a, 0xff6a2b];
      for (const bx of [-30, -15, 15, 30]) {
        for (const bz of [-22, -4, 14]) {
          if (r() < 0.18) continue;
          const w = 8 + r() * 3, d = 8 + r() * 3, h = 8 + r() * 16;
          b.box(bx, 0, bz, w, h, d, 0x2d2a3a);
          const c = neon[Math.floor(r() * neon.length)];
          for (let y = 2; y < h; y += 3 + r() * 2) b.box(bx, y, bz, w + 0.1, 0.25, d + 0.1, c, { collide: false, emissive: c, noShadow: true });
        }
      }
      // street props
      for (let i = 0; i < 20; i++) {
        const x = (r() - 0.5) * 70, z = (r() - 0.5) * 60;
        b.box(x, 0, z, 1.6, 1.1, 3, 0x3a3f55, { rotY: Math.round(r()) * Math.PI / 2 });
      }
      for (const [x, z] of [[-7, -30], [7, 30], [-7, 10], [7, -10], [0, 0]]) {
        b.cyl(x, 0, z, 0.15, 5, 0x555566);
        b.box(x, 5, z, 0.6, 0.3, 0.6, 0xfff7c0, { collide: false, emissive: 0xfff7c0, light: 0xfff2b0 });
      }
      // stage in the middle
      b.box(0, 0, 0, 8, 1, 6, 0x3b2b55);
      b.box(0, 1, 0, 8.2, 0.1, 6.2, 0xff2bd6, { collide: false, emissive: 0xff2bd6 });
    },
  },
  // ------------------------------------------------------------------ 5
  {
    id: 'jungle', name: 'Jungle Temple', desc: 'A stepped temple hidden in thick jungle.',
    size: [100, 100], theme: { sky: 0x9cd4a0, fog: [0x7fb88a, 25, 120], ground: 0x3f6b32, wall: 0x6f7d5c, sun: 1.8, amb: 1.0 },
    walls: 6,
    spawns: spawnsFrom(line(6, -24, 42, 24, 42)),
    pickups: [[0, 0], [-30, 0], [30, 0], [0, 25], [0, -25], [-20, 30], [20, -30]],
    build(b) {
      const r = rng(55);
      // stepped pyramid
      const steps = [[22, 2], [17, 2], [12, 2], [7, 2]];
      let y = 0;
      for (const [s, h] of steps) { b.box(0, y, 0, s, h, s, 0x8b8b6b); y += h; }
      b.box(0, y, 0, 4, 3, 4, 0x6e6e52);
      b.ramp(0, 10.5, 4, 14, 8, 0, 0x9a9a7a);
      b.ramp(0, -10.5, 4, 14, 8, Math.PI, 0x9a9a7a);
      // ruins & stones
      for (let i = 0; i < 18; i++) {
        const x = (r() - 0.5) * 80, z = (r() - 0.5) * 80;
        if (Math.hypot(x, z) < 16) continue;
        b.box(x, 0, z, 1 + r() * 4, 1 + r() * 2.5, 1 + r() * 2, 0x7d806a, { rotY: r() * Math.PI });
      }
      for (let i = 0; i < 60; i++) {
        const x = (r() - 0.5) * 92, z = (r() - 0.5) * 92;
        if (Math.hypot(x, z) < 15 || (Math.abs(z) > 38 && Math.abs(x) < 30)) continue;
        b.tree(x, z, 0.9 + r() * 0.8, r() > 0.5 ? 0x2e7d32 : 0x3b8f3f, false);
      }
    },
  },
  // ------------------------------------------------------------------ 6
  {
    id: 'foundry', name: 'Lava Foundry', desc: 'Bridges over molten lava. Do not fall in.',
    size: [90, 90], theme: { sky: 0x2a1a14, fog: [0x2a1510, 25, 110], ground: 0x3a3532, wall: 0x2e2a28, sun: 0.9, amb: 0.6, night: true },
    walls: 10, noGround: true,
    hazards: [{ x: 0, z: 0, w: 90, d: 14, maxY: 0.1, dps: 60 }, { x: 0, z: 0, w: 14, d: 90, maxY: 0.1, dps: 60 }],
    spawns: spawnsFrom(line(6, -24, 36, 24, 36)),
    pickups: [[0, 0], [-25, 25], [25, -25], [-25, -25], [25, 25], [0, 20], [0, -20]],
    build(b) {
      const r = rng(66);
      // four ground quadrants with a lava cross between them
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 26, -1, sz * 26, 38, 1, 38, 0x3a3532);
      b.box(0, -1.2, 0, 90, 0.6, 90, 0xff5a10, { emissive: 0xff4a00, rough: 0.9, noShadow: true, lava: true });
      // bridges
      b.box(0, -0.1, 24, 16, 0.3, 4, 0x55504a); b.box(0, -0.1, -24, 16, 0.3, 4, 0x55504a);
      b.box(24, -0.1, 0, 4, 0.3, 16, 0x55504a); b.box(-24, -0.1, 0, 4, 0.3, 16, 0x55504a);
      // central platform
      b.box(0, -1, 0, 8, 1.2, 8, 0x4a4440);
      b.box(0, -0.1, 7, 3, 0.3, 6, 0x55504a); b.box(0, -0.1, -7, 3, 0.3, 6, 0x55504a);
      // furnaces / machines
      for (let i = 0; i < 20; i++) {
        const sx = r() > 0.5 ? 1 : -1, sz = r() > 0.5 ? 1 : -1;
        const x = sx * (10 + r() * 30), z = sz * (10 + r() * 22);
        b.box(x, 0, z, 2 + r() * 3, 2 + r() * 4, 2 + r() * 3, 0x4d4743);
      }
      for (const [x, z] of [[-20, -20], [20, 20], [-20, 20], [20, -20]]) {
        b.cyl(x, 0, z, 2, 7, 0x5a3a2a);
        b.cyl(x, 7, z, 2.2, 0.4, 0xff7a20, { collide: false, emissive: 0xff5a00, light: 0xff6a20 });
      }
    },
  },
  // ------------------------------------------------------------------ 7
  {
    id: 'rooftops', name: 'Skyline Rooftops', desc: 'Fight across rooftops high above the city.',
    size: [90, 90], theme: { sky: 0xffb38a, fog: [0xffc29e, 60, 220], ground: 0x55575c, wall: 0x777a80, sun: 2.0, amb: 1.0, dusk: true },
    walls: 0, noGround: true, killY: -12,
    spawns: spawnsFrom(line(5, -12, 34, 12, 34)),
    pickups: [[0, 0], [-20, 10], [20, -10], [0, 33], [0, -33], [20, 7], [-20, -7]],
    build(b) {
      const r = rng(77);
      const half = (m) => {
        const P = (x, z) => [m * x, m * z];
        const rot = (a) => (m > 0 ? a : a + Math.PI);
        const roof = (x, z, w, d, top) => {
          const [X, Z] = P(x, z);
          b.box(X, -40 + top, Z, w, 40, d, 0x8d8f96);
          for (let i = 0; i < 3; i++) {
            const px = X + (r() - 0.5) * (w - 5), pz = Z + (r() - 0.5) * (d - 5);
            b.box(px, top, pz, 1.5 + r() * 1.5, 1 + r() * 1.2, 1.5 + r() * 1.5, r() > 0.5 ? 0x5f6168 : 0xa0a3aa);
          }
        };
        const ramp = (x, z, w, len, h, a, y0) => { const [X, Z] = P(x, z); b.ramp(X, Z, w, len, h, rot(a), 0x9a7b55, { y0 }); };
        roof(0, 34, 34, 12, 0);       // spawn roof  x-17..17 z28..40
        roof(-20, 12, 16, 16, 1.5);   // roof A      x-28..-12 z4..20
        roof(20, 7, 14, 14, -1);      // roof E      x13..27 z0..14
        ramp(-15, 24, 4, 8, 1.5, 0, 0);       // spawn -> A
        ramp(15.5, 21, 3, 14, 1, Math.PI, -1);  // E -> spawn (rising toward spawn)
        ramp(-9.5, 5.5, 3, 5, 1.5, Math.PI / 2, 1.5); // A -> center
        ramp(10, 3.5, 3, 6, 4, -Math.PI / 2, -1);     // E -> center
      };
      half(1); half(-1);
      b.box(0, -37, 0, 14, 40, 14, 0x8d8f96); // center roof, top at 3
      b.box(0, 3, 0, 3, 1.2, 1, 0x5f6168);
      // city far below (visual)
      b.box(0, -42, 0, 400, 1, 400, 0x3a3c42, { collide: false, noShadow: true });
      for (let i = 0; i < 60; i++) {
        const a = r() * Math.PI * 2, d = 60 + r() * 120, h = 20 + r() * 60;
        b.box(Math.cos(a) * d, -42, Math.sin(a) * d, 10 + r() * 10, h, 10 + r() * 10, 0x6d7078, { collide: false, noShadow: true });
      }
    },
  },
  // ------------------------------------------------------------------ 8
  {
    id: 'orbital', name: 'Orbital Station', desc: 'Low gravity platforms floating in space.',
    size: [90, 90], theme: { sky: 0x02030a, fog: [0x02030a, 80, 260], ground: 0x8892a6, wall: 0x5b6478, sun: 1.6, amb: 0.7, stars: true, night: true },
    walls: 0, noGround: true, killY: -30, gravity: -9,
    spawns: spawnsFrom(line(5, -10, 34, 10, 34)),
    pickups: [[0, 0], [-18, 0], [18, 0], [-18, 16], [18, -16], [18, 16], [-18, -16]],
    build(b) {
      const r = rng(88);
      const pad = (x, top, z, w, d) => {
        b.box(x, top - 1, z, w, 1, d, 0x8892a6);
        b.box(x, top, z, w - 0.6, 0.04, d - 0.6, 0x1aa6ff, { collide: false, emissive: 0x1aa6ff, noShadow: true });
      };
      const half = (m) => {
        const rot = (a) => (m > 0 ? a : a + Math.PI);
        pad(0, 0, 34 * m, 26, 10);          // spawn pad
        pad(-18 * m, 1, 16 * m, 10, 10);
        pad(18 * m, 1, 16 * m, 10, 10);
        pad(-18 * m, 3, 0, 8, 8);           // side pad
        b.ramp(-13 * m, 25 * m, 3, 8, 1, rot(0), 0x6b748a, { y0: 0 });
        b.ramp(13 * m, 25 * m, 3, 8, 1, rot(0), 0x6b748a, { y0: 0 });
        b.ramp(-18 * m, 7.5 * m, 3, 7, 2, rot(0), 0x6b748a, { y0: 1 });
        b.ramp(18 * m, 7.5 * m, 3, 7, 2, rot(0), 0x6b748a, { y0: 1 });
        b.ramp(-10.5 * m, 0, 3, 7, 1, rot(-Math.PI / 2), 0x6b748a, { y0: 2 });
        for (const x of [-6, 6]) b.box(x, 0, 34 * m, 2.2, 1.4, 1.2, 0xc8cfdc);
        b.box(-18 * m, 1, 16 * m, 1.4, 1.4, 1.4, 0xc8cfdc);
        b.box(18 * m, 1, 16 * m, 1.4, 1.4, 1.4, 0xc8cfdc);
        b.box(-3 * m, 2, 3 * m, 2.2, 1.4, 1.2, 0xc8cfdc);
      };
      half(1); half(-1);
      pad(0, 2, 0, 14, 14);
      // asteroids and a planet (visual)
      for (let i = 0; i < 30; i++) {
        const a = r() * Math.PI * 2, d = 70 + r() * 90;
        b.rock(Math.cos(a) * d, Math.sin(a) * d, 2 + r() * 6, 0x6d6a66, { y: -20 + r() * 50, collide: false });
      }
      b.planet(-120, 40, -180, 60, 0x4a7bd8);
    },
  },
  // ------------------------------------------------------------------ 9
  {
    id: 'canyon', name: 'Red Canyon', desc: 'A long canyon with sniper ledges and a rope bridge.',
    size: [44, 130], theme: { sky: 0xe7a77a, fog: [0xe7a77a, 50, 200], ground: 0xa65a3a, wall: 0x8c4a2e, sun: 2.2, amb: 1.0 },
    walls: 14,
    spawns: spawnsFrom(line(5, -12, 58, 12, 58)),
    pickups: [[0, 0], [-12, 25], [12, -25], [0, 45], [0, -45], [14, 10], [-14, -10]],
    build(b) {
      const r = rng(99);
      // side ledges
      for (const s of [-1, 1]) {
        b.box(s * 17, 0, 31 * s, 10, 5, 28, 0x9a5236);
        b.ramp(s * 17, 10 * s, 5, 14, 5, s > 0 ? Math.PI : 0, 0x9a5236);
      }
      // rope bridge on high ground across the middle
      b.box(-15, 0, 0, 14, 6, 6, 0x8c4a2e); b.box(15, 0, 0, 14, 6, 6, 0x8c4a2e);
      b.box(0, 5.7, 0, 16, 0.3, 2.4, 0x8a6a42);
      b.ramp(-15, 7, 4, 8, 6, 0, 0x8c4a2e); b.ramp(15, -7, 4, 8, 6, Math.PI, 0x8c4a2e);
      // boulders
      for (let i = 0; i < 30; i++) {
        const x = (r() - 0.5) * 36, z = (r() - 0.5) * 110;
        if (Math.abs(z) < 5 || Math.abs(z) > 55) continue;
        b.rock(x, z, 0.8 + r() * 1.8, 0xb0653f);
      }
      for (let i = 0; i < 8; i++) b.cyl((r() - 0.5) * 30, 0, (r() - 0.5) * 90, 0.6 + r(), 2 + r() * 5, 0x9a5236);
    },
  },
  // ------------------------------------------------------------------ 10
  {
    id: 'colosseum', name: 'Grand Colosseum', desc: 'A round arena of pillars around a raised center.',
    size: [80, 80], theme: { sky: 0xaed6ff, fog: [0xaed6ff, 60, 200], ground: 0xd9c9a3, wall: 0xcfc2a0, sun: 2.2, amb: 1.0 },
    walls: 0, round: 38,
    spawns: spawnsFrom(line(5, -12, 30, 12, 30)),
    pickups: [[0, 0], [-20, 0], [20, 0], [0, 18], [0, -18], [14, 14], [-14, -14]],
    build(b) {
      const segs = 48;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        b.box(Math.cos(a) * 38, 0, Math.sin(a) * 38, 5.2, 9, 2, 0xcfc2a0, { rotY: -a + Math.PI / 2 });
        if (i % 2 === 0) b.box(Math.cos(a) * 40, 9, Math.sin(a) * 40, 6, 3, 5, 0xbfb290, { rotY: -a + Math.PI / 2, collide: false });
      }
      for (const [rad, n] of [[14, 10], [26, 16]]) {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + rad;
          b.cyl(Math.cos(a) * rad, 0, Math.sin(a) * rad, 1, 6, 0xe6dcc0);
          b.box(Math.cos(a) * rad, 6, Math.sin(a) * rad, 2.6, 0.6, 2.6, 0xe6dcc0);
        }
      }
      b.cyl(0, 0, 0, 7, 1.5, 0xbfb290);
      b.cyl(0, 1.5, 0, 4, 1.2, 0xb0a382);
      b.ramp(0, 8.5, 3, 3, 1.5, 0, 0xbfb290);
      b.ramp(0, -8.5, 3, 3, 1.5, Math.PI, 0xbfb290);
      for (const a of [0.5, 2.1, 3.7, 5.3]) b.box(Math.cos(a) * 20, 0, Math.sin(a) * 20, 4, 1.4, 1, 0xbfa47a, { rotY: a });
    },
  },
  // ------------------------------------------------------------------ 11
  {
    id: 'docks', name: 'Shipping Docks', desc: 'Stacked containers, cranes and narrow lanes.',
    size: [90, 90], theme: { sky: 0x8fb0c9, fog: [0x8fb0c9, 40, 160], ground: 0x5d6166, wall: 0x47505a, sun: 1.8, amb: 1.0 },
    walls: 4,
    spawns: spawnsFrom(line(6, -24, 38, 24, 38)),
    pickups: [[0, 0], [-25, 0], [25, 0], [0, 22], [0, -22], [-35, -30], [35, 30]],
    build(b) {
      const r = rng(111);
      const cols = [0xc0392b, 0x2980b9, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085, 0xd35400];
      for (let gx = -3; gx <= 3; gx++) {
        for (let gz = -3; gz <= 3; gz++) {
          if (r() < 0.35 || (gx === 0 && gz === 0)) continue;
          const x = gx * 11 + (r() - 0.5) * 2, z = gz * 9 + (r() - 0.5) * 2;
          if (Math.abs(z) > 32) continue;
          const rot = r() > 0.5 ? 0 : Math.PI / 2;
          const stack = 1 + Math.floor(r() * 2.2);
          for (let s = 0; s < stack; s++) b.box(x, s * 2.6, z, 2.5, 2.6, 6, cols[Math.floor(r() * cols.length)], { rotY: rot + (r() - 0.5) * 0.1, ribbed: true });
        }
      }
      // crane
      for (const [x, z] of [[-6, -4], [6, -4], [-6, 4], [6, 4]]) b.box(x, 0, z, 0.8, 14, 0.8, 0xf1c40f);
      b.box(0, 14, 0, 14, 1, 9, 0xf1c40f);
      b.box(10, 15, 0, 30, 0.8, 1.2, 0xf1c40f, { collide: false });
      b.box(0, 0, 0, 3, 1, 3, 0x7f8c8d);
    },
  },
  // ------------------------------------------------------------------ 12
  {
    id: 'toybox', name: 'Toy Box', desc: 'You are tiny. The building blocks are not.',
    size: [80, 80], theme: { sky: 0xffe6f2, fog: [0xffe6f2, 50, 170], ground: 0x7ec8e3, wall: 0xffd166, sun: 1.9, amb: 1.2 },
    walls: 7,
    spawns: spawnsFrom(line(6, -20, 32, 20, 32)),
    pickups: [[0, 0], [-22, 0], [22, 0], [0, 16], [0, -16], [-14, -24], [14, 24]],
    build(b) {
      const r = rng(123);
      const cols = [0xef476f, 0xffd166, 0x06d6a0, 0x118ab2, 0x9b5de5, 0xf15bb5];
      for (let i = 0; i < 40; i++) {
        const x = (r() - 0.5) * 66, z = (r() - 0.5) * 50;
        if (Math.hypot(x, z) < 7) continue;
        const s = 2 + Math.floor(r() * 3);
        const c = cols[Math.floor(r() * cols.length)];
        b.box(x, 0, z, s, s, s, c, { rotY: Math.round(r() * 4) * Math.PI / 8, studs: true });
        if (r() > 0.6) b.box(x, s, z, s * 0.7, s * 0.7, s * 0.7, cols[Math.floor(r() * cols.length)], { studs: true });
      }
      // giant ball, pencils & a ramp
      b.ball(-26, 22, 4, 0xef476f);
      b.ball(26, -22, 3, 0x06d6a0);
      b.cyl(0, 0, 0, 5, 1.5, 0xffd166);
      b.ramp(0, 6.5, 3, 3, 1.5, 0, 0xf15bb5);
      b.ramp(0, -6.5, 3, 3, 1.5, Math.PI, 0xf15bb5);
      b.box(-18, 0, 0, 1.2, 1.2, 18, 0xffb703, { rotY: 0.3 });
      b.box(18, 0, 0, 1.2, 1.2, 18, 0x219ebc, { rotY: -0.3 });
    },
  },
];

export const MAP_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m]));
