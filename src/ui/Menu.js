import * as THREE from 'three';
import { MAPS } from '../data/maps.js';
import { WEAPONS, PRIMARY_IDS, SECONDARY_IDS } from '../data/weapons.js';
import { StickmanView, TEAM_COLORS } from '../render/StickmanView.js';
import { Audio } from '../core/Audio.js';
import { Profile, CURRENCY, REWARDS } from '../core/Profile.js';
import { MODES } from '../net/protocol.js';
import { MAP_BY_ID } from '../data/maps.js';
const escH = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const onGameServer = () => /^https?:$/.test(location.protocol) && !/claude\.ai|claudeusercontent|localhost:5173/.test(location.host);

const wallet = () => `<div class="wallet" title="Earn ${CURRENCY.name} by winning matches"><span>${CURRENCY.icon}</span><b>${Profile.ink}</b> ${CURRENCY.name}</div>`;
const lockTag = (id) => (Profile.owns(id) ? '' : ` (locked · ${Profile.price(id)} ${CURRENCY.name})`);

const $ = (id) => document.getElementById(id);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

export const DEFAULT_SETUP = {
  mode: 'team', onlineMode: 'solo',
  mapId: 'warehouse', team: 'random', primary: 'rifle', secondary: 'pistol',
  allies: 3, enemies: 4, difficulty: 'normal', scoreLimit: 30, timeLimit: 600, playerName: 'You',
};
export const DEFAULT_SETTINGS = { sensitivity: 1, volume: 0.5, fov: 75, shadows: true, invertY: false };

// Main menu with a 3D preview of the white stickman.
export class Menu {
  constructor(renderer, onPlay) {
    this.renderer = renderer;
    this.onPlay = onPlay;
    this.setup = store.get('ss_setup', DEFAULT_SETUP);
    this.settings = store.get('ss_settings', DEFAULT_SETTINGS);
    if (!Profile.owns(this.setup.primary)) this.setup.primary = 'rifle';
    if (!Profile.owns(this.setup.secondary)) this.setup.secondary = 'pistol';
    this.root = $('menu');
    this.buildScene();
    this.render();
    this.screen('home');
  }

  buildScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x10141f);
    this.camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 100);
    this.camera.position.set(0, 1.5, 5.2);
    this.camera.lookAt(0, 1.0, 0);
    this.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x202030, 1.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 5, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7aa8ff, 1.5);
    rim.position.set(-4, 3, -3);
    this.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 0.15, 48), new THREE.MeshStandardMaterial({ color: 0x232a3a, roughness: 0.5 }));
    floor.position.y = -0.075;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.02, 8, 64), new THREE.MeshBasicMaterial({ color: 0x5aa0ff }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.01;
    this.scene.add(ring);
    this.ring = ring;
    this.stickman = new StickmanView(TEAM_COLORS.none);
    this.stickman.setGun(this.setup.primary);
    this.scene.add(this.stickman.root);
    this.spin = 0.4;
  }

  previewGun(id) {
    this.stickman.setGun(id);
  }

  setTeamPreview(team) {
    // white in menus; a soft glow on the ring hints at the chosen side
    this.ring.material.color.setHex(team === 'random' ? 0xbbbbbb : TEAM_COLORS[team]);
  }

  render() {
    const s = this.setup;
    this.root.innerHTML = `
      <div class="screen" data-screen="home">
        <div class="title"><h1>STICKMAN<span>STRIKE</span></h1><p>3D team shooter · ${MAPS.length} maps · ${Object.keys(WEAPONS).length} guns</p></div>
        ${wallet()}
        <div class="homeButtons">
          <button class="big" data-go="online">Play online</button>
          <button data-go="play">Play vs bots</button>
          <button data-go="armory">Gun shop</button>
          <button data-go="settings">Settings</button>
          <button data-go="help">How to play</button>
        </div>
        <p class="online">Online multiplayer: coming soon. Bots fill in for now.</p>
      </div>

      <div class="screen" data-screen="play">
        <div class="panel wide">
          <h2>Match setup</h2>
          <div class="section"><h3>Map</h3><div class="mapGrid">
            ${MAPS.map((m) => `<button class="mapCard ${m.id === s.mapId ? 'sel' : ''}" data-map="${m.id}" style="--c1:${hex(m.theme.sky)};--c2:${hex(m.theme.ground)}">
              <b>${m.name}</b><small>${m.desc}</small>${m.gravity ? '<i>Low gravity</i>' : ''}${m.killY ? '<i>Falls are fatal</i>' : ''}${m.hazards ? '<i>Lava</i>' : ''}</button>`).join('')}
          </div></div>
          <div class="cols">
            <div class="section"><h3>Mode</h3><div class="seg" data-key="mode"><button data-v="team">Team battle</button><button data-v="ffa">Free-for-all</button></div>
              <p class="hint">Free-for-all: you are blue, every other stickman is red. Teammates are ignored.</p>
            </div>
            <div class="section"><h3>Team</h3><div class="seg" data-key="team">
              <button data-v="blue" class="blueBtn">Blue</button><button data-v="red" class="redBtn">Red</button><button data-v="random">Random</button></div>
              <p class="hint">You are white in the menu. In a match you wear your team color and the enemy wears the other one.</p>
            </div>
            <div class="section"><h3>Loadout</h3>
              <label>Primary <select data-key="primary">${PRIMARY_IDS.map((id) => `<option value="${id}" ${Profile.owns(id) ? '' : 'disabled'}>${WEAPONS[id].name}${lockTag(id)}</option>`).join('')}</select></label>
              <label>Secondary <select data-key="secondary">${SECONDARY_IDS.map((id) => `<option value="${id}" ${Profile.owns(id) ? '' : 'disabled'}>${WEAPONS[id].name}${lockTag(id)}</option>`).join('')}</select></label>
            </div>
            <div class="section"><h3>Bots</h3>
              <label>Teammates <input type="range" min="0" max="7" data-key="allies"><output></output></label>
              <label>Enemies <input type="range" min="1" max="8" data-key="enemies"><output></output></label>
              <div class="seg" data-key="difficulty"><button data-v="easy">Easy</button><button data-v="normal">Normal</button><button data-v="hard">Hard</button><button data-v="insane">Insane</button></div>
            </div>
            <div class="section"><h3>Rules</h3>
              <label>Kills to win <select data-key="scoreLimit" data-num>${[10, 20, 30, 50, 100].map((n) => `<option value="${n}">${n}</option>`).join('')}</select></label>
              <label>Time limit <select data-key="timeLimit" data-num>${[180, 300, 600, 900, 1200].map((n) => `<option value="${n}">${n / 60} min</option>`).join('')}</select></label>
              <label>Name <input type="text" maxlength="14" data-key="playerName"></label>
            </div>
          </div>
          <div class="row"><button data-go="home">Back</button><button class="big" id="btnStart">Start match</button></div>
        </div>
      </div>

      <div class="screen" data-screen="armory">
        <div class="panel side">
          <div class="shopHead"><h2>Gun shop</h2>${wallet()}</div>
          <p class="hint">Win matches to earn ${CURRENCY.name}: ${REWARDS.win} per win plus ${REWARDS.perKill} per kill, doubled on Insane.</p>
          <div class="gunList">${Object.entries(WEAPONS).map(([id, w]) => `<button class="gunItem ${Profile.owns(id) ? '' : 'locked'}" data-gun="${id}"><b>${w.name}</b><small>${Profile.owns(id) ? w.slot : `🔒 ${Profile.price(id)}`}</small></button>`).join('')}</div>
          <div id="gunStats"></div>
          <div class="row"><button data-go="home">Back</button><button id="btnEquip">Equip</button></div>
        </div>
      </div>

      <div class="screen" data-screen="online">
        <div class="panel online">
          <div class="shopHead"><h2>Play online</h2>${wallet()}</div>
          <div class="section"><h3>Mode</h3><div class="modeGrid">
            ${Object.entries(MODES).map(([id, m]) => `<button class="modeCard" data-mode="${id}"><b>${m.name}</b><small>${m.desc}</small></button>`).join('')}
          </div></div>
          <div id="onControls">
            <div class="row left">
              <button class="big" id="onFind">Find match</button>
              <button id="onCreate">Create private room</button>
            </div>
            <div class="row left joinRow">
              <input id="onCode" type="text" maxlength="5" placeholder="ROOM CODE" autocomplete="off">
              <button id="onJoin">Join friend's room</button>
            </div>
            <details class="serverBox" ${onGameServer() ? '' : 'open'}><summary>Server</summary>
              <label>Server address <input id="onServer" type="text" placeholder="your-game.onrender.com"></label>
              <p class="hint">${onGameServer() ? 'You are on the game server, so this can stay as it is.' : 'Online play works when you open the game from its server address. This copy of the game cannot connect on its own.'}</p>
            </details>
          </div>
          <div id="onStatus" class="status"></div>
          <div id="onLobby"></div>
          <p class="hint">Your loadout and name come from Match setup. Online wins pay ${CURRENCY.name} like Hard bots (×1.5).</p>
          <div class="row"><button data-go="home" id="onBack">Back</button></div>
        </div>
      </div>

      <div class="screen" data-screen="settings">
        <div class="panel small">
          <h2>Settings</h2>
          <label>Mouse sensitivity <input type="range" min="0.2" max="3" step="0.05" data-set="sensitivity"><output></output></label>
          <label>Volume <input type="range" min="0" max="1" step="0.05" data-set="volume"><output></output></label>
          <label>Field of view <input type="range" min="60" max="100" step="1" data-set="fov"><output></output></label>
          <label class="check"><input type="checkbox" data-set="shadows"> Shadows</label>
          <label class="check"><input type="checkbox" data-set="invertY"> Invert mouse Y</label>
          <div class="row"><button data-go="home">Back</button></div>
        </div>
      </div>

      <div class="screen" data-screen="help">
        <div class="panel small">
          <h2>How to play</h2>
          <table class="keys">
            <tr><td>WASD</td><td>Move</td></tr><tr><td>Mouse</td><td>Aim</td></tr>
            <tr><td>Left click</td><td>Shoot</td></tr><tr><td>Right click</td><td>Aim down sights / scope</td></tr>
            <tr><td>Space</td><td>Jump</td></tr><tr><td>Shift</td><td>Sprint</td></tr>
            <tr><td>R</td><td>Reload</td></tr><tr><td>1 / 2 / Q / wheel</td><td>Switch weapon</td></tr>
            <tr><td>E</td><td>Pick up weapon</td></tr><tr><td>Tab</td><td>Scoreboard</td></tr><tr><td>Esc</td><td>Pause</td></tr>
          </table>
          <p class="hint">Win a match to earn ${CURRENCY.name} (${REWARDS.win} plus ${REWARDS.perKill} per kill, more on harder bots) and spend it in the Gun shop. You start with the pistol, assault rifle, SMG and shotgun.</p>
          <p class="hint">Gold rings hold weapons (they change every respawn), green rings heal. Headshots do extra damage. First team to the kill limit wins.</p>
          <div class="row"><button data-go="home">Back</button></div>
        </div>
      </div>
    `;
    this.bind();
  }

  bind() {
    const r = this.root;
    r.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { Audio.resume(); Audio.click(); this.screen(b.dataset.go); }));
    r.querySelectorAll('.mapCard').forEach((b) => b.addEventListener('click', () => {
      this.setup.mapId = b.dataset.map;
      r.querySelectorAll('.mapCard').forEach((x) => x.classList.toggle('sel', x === b));
      Audio.click(); this.save();
    }));
    r.querySelectorAll('.seg').forEach((seg) => {
      const key = seg.dataset.key;
      const sync = () => seg.querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x.dataset.v === this.setup[key]));
      seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        this.setup[key] = b.dataset.v; sync(); Audio.click(); this.save();
        if (key === 'team') this.setTeamPreview(b.dataset.v);
      }));
      sync();
    });
    r.querySelectorAll('[data-key]').forEach((el) => {
      if (el.classList.contains('seg')) return;
      const key = el.dataset.key;
      el.value = this.setup[key];
      const out = el.nextElementSibling?.tagName === 'OUTPUT' ? el.nextElementSibling : null;
      if (out) out.textContent = el.value;
      el.addEventListener('input', () => {
        this.setup[key] = el.type === 'range' || el.dataset.num !== undefined ? Number(el.value) : el.value;
        if (out) out.textContent = el.value;
        if (key === 'primary') this.previewGun(el.value);
        if (key === 'secondary') this.previewGun(el.value);
        this.save();
      });
    });
    r.querySelectorAll('[data-set]').forEach((el) => {
      const key = el.dataset.set;
      const out = el.nextElementSibling?.tagName === 'OUTPUT' ? el.nextElementSibling : null;
      if (el.type === 'checkbox') el.checked = !!this.settings[key];
      else el.value = this.settings[key];
      if (out) out.textContent = el.value;
      el.addEventListener('input', () => {
        this.settings[key] = el.type === 'checkbox' ? el.checked : Number(el.value);
        if (out) out.textContent = el.value;
        if (key === 'volume') Audio.setVolume(this.settings.volume);
        this.save();
      });
    });
    r.querySelectorAll('.gunItem').forEach((b) => b.addEventListener('click', () => this.showGun(b.dataset.gun)));
    $('btnEquip').addEventListener('click', () => {
      const id = this.armoryGun;
      if (!id) return;
      if (!Profile.owns(id)) {
        if (!Profile.buy(id)) { Audio.click(); return; }
      }
      this.setup[WEAPONS[id].slot] = id;
      this.save();
      Audio.pickup();
      this.render();
      this.screen('armory');
      this.showGun(id);
    });
    $('btnStart').addEventListener('click', () => { Audio.resume(); this.onPlay({ ...this.setup }); });
    // online
    const sv = $('onServer');
    sv.value = this.settings.server || (onGameServer() ? location.origin : '');
    sv.addEventListener('change', () => { this.settings.server = sv.value.trim(); this.save(); });
    const syncModes = () => r.querySelectorAll('.modeCard').forEach((b) => b.classList.toggle('sel', b.dataset.mode === this.setup.onlineMode));
    r.querySelectorAll('.modeCard').forEach((b) => b.addEventListener('click', () => { this.setup.onlineMode = b.dataset.mode; syncModes(); Audio.click(); this.save(); }));
    syncModes();
    const call = (fn, ...a) => { Audio.resume(); Audio.click(); this.settings.server = sv.value.trim(); this.save(); this.onOnline?.[fn]?.(...a); };
    $('onFind').addEventListener('click', () => call('find', this.setup.onlineMode));
    $('onCreate').addEventListener('click', () => call('create', this.setup.onlineMode, this.setup.mapId));
    $('onJoin').addEventListener('click', () => call('join', $('onCode').value));
    $('onBack').addEventListener('click', () => this.onOnline?.leave?.());
    this.setTeamPreview(this.setup.team);
  }

  showGun(id) {
    this.armoryGun = id;
    const w = WEAPONS[id];
    this.previewGun(id);
    this.root.querySelectorAll('.gunItem').forEach((x) => x.classList.toggle('sel', x.dataset.gun === id));
    const dps = (w.damage * (w.pellets || 1) * w.fireRate * (w.burst ? w.burst : 1));
    const bar = (label, v, max) => `<div class="stat"><span>${label}</span><div class="bar"><i style="width:${Math.min(100, (v / max) * 100)}%"></i></div></div>`;
    $('gunStats').innerHTML = `<h3>${w.name}</h3><p>${w.desc}</p>
      ${bar('Damage', w.damage * (w.pellets || 1), 120)}
      ${bar('Fire rate', w.fireRate, 26)}
      ${bar('DPS', dps, 300)}
      ${bar('Range', w.range, 400)}
      ${bar('Accuracy', 1 - Math.min(1, w.spread * 8), 1)}
      ${bar('Magazine', w.mag, 100)}
      <p class="hint">${w.slot === 'primary' ? 'Primary' : 'Secondary'} · ${w.auto ? 'Automatic' : w.burst ? 'Burst' : 'Semi-auto'}${w.splash ? ' · Explosive' : ''}${w.pierce ? ` · Pierces ${w.pierce}` : ''}${w.scope ? ' · Scoped' : ''}
      · ${Profile.owns(id) ? (this.setup.primary === id || this.setup.secondary === id ? 'Equipped' : 'Owned') : `Locked: ${Profile.price(id)} ${CURRENCY.name}`}</p>`;
    const btn = $('btnEquip');
    btn.disabled = false;
    btn.classList.toggle('big', !Profile.owns(id) && Profile.ink >= Profile.price(id));
    if (!Profile.owns(id)) {
      const short = Profile.price(id) - Profile.ink;
      btn.textContent = short > 0 ? `Need ${short} more ${CURRENCY.name}` : `Buy for ${Profile.price(id)} ${CURRENCY.name}`;
      btn.disabled = short > 0;
    } else btn.textContent = this.setup.primary === id || this.setup.secondary === id ? 'Equipped' : `Equip as ${w.slot}`;
  }

  save() {
    store.set('ss_setup', this.setup);
    store.set('ss_settings', this.settings);
  }

  screen(name) {
    this.current = name;
    this.root.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.dataset.screen === name));
    if (name === 'armory') this.showGun(this.armoryGun || this.setup.primary);
    if (name === 'home' || name === 'play') this.previewGun(this.setup.primary);
    // move the preview stickman so it isn't hidden behind panels
    const x = name === 'home' ? 1.3 : name === 'armory' ? 1.0 : name === 'play' || name === 'online' ? 0 : 1.4;
    this.targetX = x;
    this.root.dataset.screen = name;
  }

  show(screen = 'home') { this.root.style.display = 'block'; this.render(); this.screen(screen); }

  setOnlineStatus(text, kind = '') {
    const el = $('onStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `status ${kind}`;
  }

  /** room = null when not in a room. */
  showLobby(room, youId) {
    const el = $('onLobby');
    if (!el) return;
    $('onControls').style.display = room ? 'none' : 'block';
    if (!room) { el.innerHTML = ''; return; }
    const m = MODES[room.mode];
    const slots = Array.from({ length: room.cap }, (_, i) => room.players[i]);
    el.innerHTML = `<div class="lobby">
      <div class="lobbyHead"><b>${m.name}</b> · ${escH(MAP_BY_ID[room.mapId]?.name || '')}
        ${room.private ? `<span class="code">Room code <b>${room.code}</b></span>` : '<span class="code">Public match</span>'}</div>
      <ul>${slots.map((p) => `<li class="${p ? '' : 'empty'}">${p ? `${escH(p.name)}${p.host ? ' <small>host</small>' : ''}` : 'Waiting for player…'}</li>`).join('')}</ul>
      <p class="hint">${room.players.length}/${room.cap} players. The match starts when it fills up, or start now and bots take the empty spots.</p>
      <div class="row left"><button class="big" id="onStartNow">Start now</button><button id="onLeave">Leave</button></div>
    </div>`;
    $('onStartNow').addEventListener('click', () => { Audio.click(); this.onOnline?.start?.(); });
    $('onLeave').addEventListener('click', () => { Audio.click(); this.onOnline?.leave?.(); });
  }
  hide() { this.root.style.display = 'none'; }

  update(dt) {
    this.stickman.root.rotation.y += dt * this.spin;
    this.stickman.root.position.x += ((this.targetX ?? 0) - this.stickman.root.position.x) * Math.min(1, dt * 5);
    this.ring.position.x = this.stickman.root.position.x;
    this.ring.parent.children.forEach((c) => { if (c.geometry?.type === 'CylinderGeometry') c.position.x = this.stickman.root.position.x; });
    this.stickman.animate(dt, { speed: 0, grounded: true, pitch: Math.sin(performance.now() * 0.001) * 0.1, strafe: 0, forward: 0 });
    this.renderer.render(this.scene, this.camera);
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
