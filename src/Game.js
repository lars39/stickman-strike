import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Match, otherTeam } from './sim/Match.js';
import { GROUPS } from './sim/Physics.js';
import { MapBuilder } from './render/MapBuilder.js';
import { StickmanView, TEAM_COLORS } from './render/StickmanView.js';
import { Effects } from './render/Effects.js';
import { LocalPlayerController } from './controllers/LocalPlayerController.js';
import { BotController } from './controllers/BotController.js';
import { MAP_BY_ID } from './data/maps.js';
import { WEAPONS } from './data/weapons.js';
import { Audio } from './core/Audio.js';

const TICK = 1 / 60;

export class Game {
  constructor(renderer, input, hud, settings) {
    this.renderer = renderer;
    this.input = input;
    this.hud = hud;
    this.settings = settings;
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 900);
    this.scene = null;
    this.match = null;
    this.views = new Map();
    this.ragdolls = [];
    this.acc = 0;
    this.time = 0;
    this.paused = false;
    this.onEnd = null;
  }

  /** Offline match against bots. */
  start(config) {
    this.dispose();
    this.net = null;
    const map = MAP_BY_ID[config.mapId];
    this.config = config;
    const ffa = config.mode === 'ffa';
    const team = config.team === 'random' ? (Math.random() < 0.5 ? 'blue' : 'red') : config.team;
    const match = new Match(map, {
      seed: (Math.random() * 1e9) | 0, mode: ffa ? 'ffa' : 'team',
      allies: config.allies, enemies: config.enemies,
      scoreLimit: config.scoreLimit, timeLimit: config.timeLimit,
      playerName: config.playerName || 'You',
    });
    this.buildWorld(match, map);
    this.playerCtrl = new LocalPlayerController(this.input, this.camera, this.settings);
    const player = match.addRoster(
      team,
      { primary: config.primary, secondary: config.secondary },
      () => this.playerCtrl,
      (c) => new BotController(c, config.difficulty),
    );
    this.modeLabel = ffa ? 'Free-for-all' : '';
    this.attach(player);
    match.start();
    this.playerCtrl.syncTo(player);
    for (const c of match.characters) c.prevFeet = c.feet;
  }

  /**
   * Online match. The server runs the real match; this builds a local mirror used for
   * rendering, camera collision and predicting the player's own movement.
   * `net` is a NetSession that feeds snapshots and events into the mirror.
   */
  startOnline(startMsg, net, modeLabel) {
    this.dispose();
    const map = MAP_BY_ID[startMsg.mapId];
    this.config = { difficulty: 'online', mapId: startMsg.mapId };
    const match = new Match(map, {
      seed: startMsg.seed, mode: startMsg.mode === 'ffa' ? 'ffa' : 'team', isClient: true,
      scoreLimit: startMsg.scoreLimit, timeLimit: startMsg.timeLimit,
    });
    this.buildWorld(match, map);
    this.playerCtrl = new LocalPlayerController(this.input, this.camera, this.settings);
    for (const r of startMsg.roster) {
      const c = match.addCharacter({ id: r.id, name: r.name, team: r.team, isBot: r.isBot, primary: r.primary, secondary: r.secondary }, null);
      c.alive = false;
    }
    match.controllers.clear();
    const player = match.characters.find((c) => c.id === startMsg.you);
    this.modeLabel = modeLabel;
    this.net = net;
    this.attach(player);
    net.attach(this, match, player);
  }

  buildWorld(match, map) {
    this.scene = new THREE.Scene();
    this.scene.add(this.camera);
    this.match = match;
    this.mapBuilder = new MapBuilder(this.scene, match.physics, map);
    this.mapBuilder.build();
    this.renderer.shadowMap.enabled = this.settings.shadows !== false;
    match.prepare();
  }

  attach(player) {
    const match = this.match;
    this.player = player;
    this.playerTeam = player.team;
    this.effects = new Effects(this.scene);
    for (const c of match.characters) {
      const v = new StickmanView(this.colorOf(c));
      v.setGun(c.weapon.id);
      this.scene.add(v.root);
      if (c.team === player.team && c !== player) v.root.add(this.allyMarker());
      this.views.set(c.id, v);
    }
    match.on((type, d) => this.onEvent(type, d));
    this.hud.show(this);
    this.paused = false;
    this.acc = 0;
  }

  /** Blue for you and your team; red for enemies. In free-for-all everyone else is red. */
  colorOf(c) {
    if (this.match?.mode === 'ffa') return c === this.player ? TEAM_COLORS.blue : TEAM_COLORS.red;
    return TEAM_COLORS[c.team] ?? TEAM_COLORS.none;
  }

  allyMarker() {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 4), new THREE.MeshBasicMaterial({ color: this.colorOf(this.player), depthTest: false, transparent: true, opacity: 0.85 }));
    m.rotation.x = Math.PI;
    m.position.y = 2.15;
    m.renderOrder = 10;
    m.name = 'allyMarker';
    return m;
  }

  onEvent(type, d) {
    const me = this.player;
    const listenerPos = me.alive ? me.feet : this.camera.position;
    const distTo = (p) => Math.hypot(p.x - listenerPos.x, p.y - listenerPos.y, p.z - listenerPos.z);
    switch (type) {
      case 'shot': {
        d.char.lastShotT = this.time;
        const v = this.views.get(d.char.id);
        const def = WEAPONS[d.weaponId];
        const muzzle = v.muzzleWorld(new THREE.Vector3());
        v.recoil = Math.min(1, v.recoil + def.recoil * 8);
        this.effects.muzzleFlash(muzzle, d.weaponId === 'shotgun' || d.weaponId === 'autoshotgun' ? 0.2 : 0.12);
        for (const e of d.ends) {
          if (!e) continue;
          const end = new THREE.Vector3(e.x, e.y, e.z);
          if (def.beam) this.effects.beam(muzzle, end, def.beam);
          else if (Math.random() < (def.pellets ? 0.5 : 0.8)) this.effects.tracer(muzzle, end);
          if (e.hit === 'map') {
            this.effects.sparks(end, e.normal, 0xffe0a0, 3);
            this.effects.decal(e, e.normal);
          }
        }
        Audio.shot(def.sound, d.char === me ? 0 : distTo(d.origin));
        if (d.char === me) {
          this.playerCtrl.addRecoil(def.recoil * (this.playerCtrl.ads ? 0.5 : 1));
          this.hud.onShot();
        }
        break;
      }
      case 'hit': {
        const v = this.views.get(d.target.id);
        v?.hitFlash();
        if (d.point) this.effects.inkSplat(new THREE.Vector3(d.point.x, d.point.y, d.point.z), this.colorOf(d.target));
        if (d.attacker === me && d.target !== me) { this.hud.hitmarker(d.head); Audio.hitmarker(d.head); }
        if (d.target === me) {
          this.hud.damaged(d.attacker, d.amount);
          this.playerCtrl.shake = Math.min(1, this.playerCtrl.shake + d.amount / 60);
          Audio.hurt();
        }
        break;
      }
      case 'kill': {
        this.spawnRagdoll(d.victim, d);
        this.views.get(d.victim.id)?.setVisible(false);
        this.hud.killfeed(d.killer, d.victim, d.info);
        if (d.killer === me) { Audio.kill(); this.hud.killNotice(d.victim, d.info.head); }
        if (d.victim === me) this.hud.youDied(d.killer, d.info);
        break;
      }
      case 'spawn': {
        const v = this.views.get(d.char.id);
        if (v) { v.setVisible(true); v.setGun(d.char.weapon.id); }
        d.char.prevFeet = d.char.feet;
        if (d.char === me) { this.playerCtrl.syncTo(me); this.hud.respawned(); }
        break;
      }
      case 'explosion':
        this.effects.explosion(new THREE.Vector3(d.pos.x, d.pos.y, d.pos.z), d.radius);
        Audio.explosion(distTo(d.pos));
        if (distTo(d.pos) < 15) this.playerCtrl.shake = Math.min(1.5, this.playerCtrl.shake + 1 - distTo(d.pos) / 15);
        break;
      case 'reload': if (d.char === me) Audio.reload(); break;
      case 'pickup': if (d.char === me) { Audio.pickup(); this.hud.toast(d.pickup.kind === 'health' ? '+50 Health' : `Picked up ${WEAPONS[d.pickup.weaponId].name}`); } break;
      case 'bounce': if (distTo(d.p.pos) < 25) Audio.bounce(); break;
      case 'matchOver':
        this.hud.matchOver(this, d);
        this.input.releaseLock();
        this.onEnd?.(d);
        break;
    }
  }

  spawnRagdoll(c, d) {
    const world = this.match.physics.world;
    const p = d.pos;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + 0.9, p.z).setRotation({ x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) })
        .setLinearDamping(0.4).setAngularDamping(0.8),
    );
    world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.25).setCollisionGroups(GROUPS.debris).setFriction(0.9).setDensity(1), body);
    const dir = d.info?.dir || { x: 0, y: 0, z: 0 };
    const force = d.info?.splash ? 9 : 4;
    body.setLinvel({ x: dir.x * force + c.vx * 0.5, y: 2 + (d.info?.splash ? 5 : 0), z: dir.z * force + c.vz * 0.5 }, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 2, z: (Math.random() - 0.5) * 6 }, true);
    const v = new StickmanView(this.colorOf(c));
    v.setGun(null);
    v.ragdollPose(Math.random() - 0.5);
    v.model.position.y = -0.9;
    this.scene.add(v.root);
    this.ragdolls.push({ body, view: v, t: 5 });
  }

  update(dt) {
    if (!this.match) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const m = this.match;
    const me = this.player;
    if (this.net) {
      this.playerCtrl.enabled = !this.paused;
      this.playerCtrl.look();
      this.net.step(dt);
    } else if (!this.paused && !m.over) {
      this.playerCtrl.enabled = true;
      this.playerCtrl.look();
      this.acc += dt;
      let steps = 0;
      while (this.acc >= TICK && steps < 6) {
        for (const c of m.characters) c.prevFeet = c.feet;
        m.tick(TICK);
        this.acc -= TICK;
        steps++;
      }
      if (steps === 6) this.acc = 0;
    } else {
      this.input.consumeMouse();
    }
    const alpha = this.net ? this.net.alpha : this.acc / TICK;

    // characters
    for (const c of m.characters) {
      const v = this.views.get(c.id);
      if (!c.alive) continue;
      const cur = c.feet, prev = c.prevFeet || cur;
      c.renderFeet = { x: prev.x + (cur.x - prev.x) * alpha, y: prev.y + (cur.y - prev.y) * alpha, z: prev.z + (cur.z - prev.z) * alpha };
      v.root.position.set(c.renderFeet.x, c.renderFeet.y, c.renderFeet.z);
      const yaw = c === me ? this.playerCtrl.lookYaw : c.yaw;
      v.root.rotation.y = yaw;
      v.setGun(c.weapon.id);
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const fwd = -(c.vx * sin + c.vz * cos) / 6.4;
      const strafe = (c.vx * cos - c.vz * sin) / 6.4;
      v.animate(dt, {
        speed: c.lastSpeed, forward: fwd, strafe, grounded: c.grounded,
        pitch: c === me ? this.playerCtrl.lookPitch : c.pitch,
        reloading: c.weapon.reloading, sprint: c.sprinting, firing: c.cmd.fire,
      });
      const marker = v.root.getObjectByName('allyMarker');
      if (marker) marker.visible = this.camera.position.distanceTo(v.root.position) > 5;
      // spawn protection shimmer
      v.bodyMat.opacity = c.protectT > 0 ? 0.55 + Math.sin(this.time * 20) * 0.2 : 1;
      v.bodyMat.transparent = c.protectT > 0;
    }

    // ragdolls
    for (const r of this.ragdolls) {
      r.t -= dt;
      const t = r.body.translation(), q = r.body.rotation();
      r.view.root.position.set(t.x, t.y, t.z);
      r.view.root.quaternion.set(q.x, q.y, q.z, q.w);
      if (r.t < 1) r.view.root.scale.setScalar(Math.max(0.01, r.t));
      if (r.t <= 0) { r.view.dispose(); m.physics.world.removeRigidBody(r.body); }
    }
    this.ragdolls = this.ragdolls.filter((r) => r.t > 0);

    // camera
    let scoped = false;
    if (me.alive) {
      ({ scoped } = this.playerCtrl.updateCamera(me, m, dt));
      this.views.get(me.id).setVisible(!scoped);
    } else {
      // death cam: orbit slowly over the ragdoll / killer
      const focus = this.ragdolls.length ? this.ragdolls[this.ragdolls.length - 1].view.root.position : this.camera.position;
      const a = this.time * 0.3;
      this.camera.position.lerp(new THREE.Vector3(focus.x + Math.cos(a) * 6, focus.y + 4, focus.z + Math.sin(a) * 6), Math.min(1, dt * 2));
      this.camera.lookAt(focus);
    }

    this.effects.syncProjectiles(m.combat.projectiles);
    this.effects.syncPickups(m.pickups, this.time);
    this.effects.update(dt);
    this.mapBuilder.update(dt, this.time, this.camera);
    this.hud.update(this, dt, scoped);
    this.renderer.render(this.scene, this.camera);
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    if (!this.match) return;
    this.net?.detach?.();
    this.net = null;
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    for (const r of this.ragdolls) r.view.dispose();
    this.ragdolls = [];
    this.effects?.dispose();
    this.mapBuilder?.dispose();
    this.match.dispose();
    this.match = null;
    this.scene = null;
  }
}

export { otherTeam };
