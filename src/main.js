import * as THREE from 'three';
import './styles.css';
import { initPhysics } from './sim/Physics.js';
import { Assets } from './render/Assets.js';
import { Input } from './core/Input.js';
import { Audio } from './core/Audio.js';
import { Menu } from './ui/Menu.js';
import { HUD } from './ui/HUD.js';
import { Game } from './Game.js';
import { Profile, CURRENCY } from './core/Profile.js';
import { NetClient, NetSession } from './net/NetClient.js';
import { MODES } from './net/protocol.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const loading = document.getElementById('loading');
await Promise.all([initPhysics(), Assets.load()]);
loading.remove();

const input = new Input(canvas);
const hud = new HUD();
let mode = 'menu';
let lastSetup = null;

const menu = new Menu(renderer, (setup) => startMatch(setup));
Audio.setVolume(menu.settings.volume);
const game = new Game(renderer, input, hud, menu.settings);

game.onEnd = (d) => {
  const won = d.winner === game.player.team;
  const reward = Profile.rewardFor({ won, kills: game.player.kills, difficulty: game.net ? 'hard' : lastSetup?.difficulty });
  if (reward > 0) Profile.add(reward);
  hud.showReward(reward, Profile.ink, CURRENCY.name, CURRENCY.icon);
};

function startMatch(setup) {
  lastSetup = setup;
  menu.hide();
  game.settings = menu.settings;
  game.start(setup);
  mode = 'game';
  input.enabled = true;
  input.clearPressed();
  input.requestLock();
}

function toMenu(screen = 'home') {
  const wasOnline = !!game.net;
  game.dispose();
  hud.hide();
  input.enabled = false;
  input.releaseLock();
  mode = 'menu';
  menu.show(wasOnline && screen === 'home' ? 'online' : screen);
  if (wasOnline) menu.setOnlineStatus(net.connected ? 'Connected. Pick a mode and find a match.' : '', 'ok');
}

// ---------------------------------------------------------------- online
const net = new NetClient();
let inRoom = false;
let lastOnlineMode = 'solo';
async function ensureConnected() {
  if (!net.connected) {
    menu.setOnlineStatus('Connecting to the server…');
    try {
      await net.connect(menu.settings.server);
    } catch {
      menu.setOnlineStatus('Could not reach the game server. Check the server address, or open the game from the server\'s own link.', 'err');
      return false;
    }
  }
  const s = menu.setup;
  net.send({ t: 'hello', name: s.playerName, loadout: { primary: s.primary, secondary: s.secondary } });
  return true;
}
menu.onOnline = {
  async find(m) { if (await ensureConnected()) { net.send({ t: 'queue', mode: m }); menu.setOnlineStatus(`Looking for a ${MODES[m].name} match…`); } },
  async create(m, mapId) { if (await ensureConnected()) net.send({ t: 'create', mode: m, mapId }); },
  async join(code) {
    if (!code || code.trim().length < 4) { menu.setOnlineStatus('Type the 5-letter room code first.', 'err'); return; }
    if (await ensureConnected()) net.send({ t: 'join', code });
  },
  start() { net.send({ t: 'start' }); },
  leave() { if (inRoom) net.send({ t: 'leave' }); inRoom = false; menu.showLobby(null); },
};
net.on((msg) => {
  switch (msg.t) {
    case 'lobby':
      inRoom = true;
      menu.showLobby(msg.room, msg.you);
      menu.setOnlineStatus(msg.room.private ? 'Share the room code with your friends.' : 'Waiting for players…', 'ok');
      break;
    case 'left': inRoom = false; menu.showLobby(null); menu.setOnlineStatus('Left the room.'); break;
    case 'error': menu.setOnlineStatus(msg.msg, 'err'); break;
    case 'start': {
      inRoom = false;
      lastOnlineMode = msg.mode;
      menu.showLobby(null);
      menu.hide();
      game.settings = menu.settings;
      game.startOnline(msg, new NetSession(net), MODES[msg.mode].name);
      mode = 'game';
      input.enabled = true;
      input.clearPressed();
      input.requestLock();
      break;
    }
    case 'disconnected':
      inRoom = false;
      if (mode === 'game' && game.net) {
        hud.toast('Lost connection to the server');
        setTimeout(() => { if (game.net) toMenu('online'); }, 1500);
      } else {
        menu.showLobby(null);
        menu.setOnlineStatus('Disconnected from the server.', 'err');
      }
      break;
  }
});

function setPaused(p) {
  game.paused = p;
  hud.showPause(p);
  if (p) input.releaseLock();
}

input.onLock = (locked) => {
  if (mode === 'game' && !locked && !game.match?.over && !input.lockFailed) setPaused(true);
};
window.addEventListener('keydown', (e) => {
  if (mode !== 'game') return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (game.match?.over) return;
    if (input.lockFailed || e.code === 'KeyP' || !input.locked) setPaused(!game.paused);
  }
});
document.getElementById('btnResume').addEventListener('click', () => { setPaused(false); input.requestLock(); });
document.getElementById('btnQuit').addEventListener('click', () => { setPaused(false); if (game.net) net.send({ t: 'leave' }); toMenu(); });
document.getElementById('btnAgain').addEventListener('click', () => {
  if (game.net) { net.send({ t: 'leave' }); toMenu('online'); menu.onOnline.find(lastOnlineMode); } else startMatch(lastSetup);
});
document.getElementById('btnMenu').addEventListener('click', () => { if (game.net) net.send({ t: 'leave' }); toMenu('home'); });
canvas.addEventListener('click', () => { if (mode === 'game' && game.paused) { setPaused(false); input.requestLock(); } });

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  menu.resize(innerWidth, innerHeight);
  game.resize(innerWidth, innerHeight);
});

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (mode === 'menu') menu.update(dt);
  else game.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// handy for automated tests and debugging
window.__stickman = { game, menu, startMatch, toMenu, input, Profile, net };
