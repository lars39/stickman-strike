// Online multiplayer test: starts the real game server, connects several browser
// players and checks matchmaking, every mode, movement sync, shooting and leaving.
// Usage: npm run build && node tests/online.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = require('playwright')); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'tests', 'screenshots');
const PORT = 8123;
const URL = `http://localhost:${PORT}/`;
const server = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
const serverLog = [];
server.stdout.on('data', (d) => serverLog.push(String(d)));
server.stderr.on('data', (d) => serverLog.push(String(d)));
await new Promise((r) => setTimeout(r, 1500));

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
let fails = 0;
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 560, height: 315 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(URL);
  await page.waitForFunction(() => window.__stickman, null, { timeout: 60000 });
  await page.evaluate((n) => { const s = window.__stickman; s.menu.setup.playerName = n; s.input.lockFailed = true; }, name);
  page.name = name;
  return page;
}
const inGame = (p) => p.waitForFunction(() => !!window.__stickman.game.net && window.__stickman.game.player?.alive, null, { timeout: 20000 });
const state = (p) => p.evaluate(() => {
  const g = window.__stickman.game, m = g.match;
  return {
    me: g.player.id, team: g.player.team, mode: m.mode, n: m.characters.length, hp: g.player.health,
    pos: m.characters.map((c) => (c.alive ? [c.id, +c.feet.x.toFixed(2), +c.feet.z.toFixed(2)] : [c.id, null])),
    teams: m.characters.map((c) => c.team), score: m.score, kills: m.characters.map((c) => c.kills), over: m.over,
  };
});

// ---------------------------------------------------------------- solos
const A = await player('Alice');
const B = await player('Bob');
await A.click('[data-go=online]');
await A.click('.modeCard[data-mode=solo]');
await A.click('#onFind');
await A.waitForSelector('.lobby');
await A.screenshot({ path: path.join(out, 'online-1-lobby.png') });
await B.click('[data-go=online]');
await B.click('.modeCard[data-mode=solo]');
await B.click('#onFind');
await Promise.all([inGame(A), inGame(B)]);
let sa = await state(A), sb = await state(B);
ok(sa.n === 2 && sb.n === 2, 'solos: 1v1 match started for both players');
ok(sa.team !== sb.team, `solos: opposite teams (${sa.team} vs ${sb.team})`);

// Alice walks forward; Bob should see her where she is
await A.keyboard.down('KeyW');
await sleep(1500);
await A.keyboard.up('KeyW');
await sleep(800);
sa = await state(A); sb = await state(B);
const aliceOnA = sa.pos.find((p) => p[0] === sa.me), aliceOnB = sb.pos.find((p) => p[0] === sa.me);
const drift = Math.hypot(aliceOnA[1] - aliceOnB[1], aliceOnA[2] - aliceOnB[2]);
ok(drift < 0.6, `solos: Bob sees Alice where she is (difference ${drift.toFixed(2)} m)`);

// Alice fires; Bob's client should show her shots (tracers) coming from the server
await B.evaluate(() => { window.__shotsSeen = 0; window.__stickman.game.match.on((t, d) => { if (t === 'shot' && d.char.id !== window.__stickman.game.player.id) window.__shotsSeen++; }); });
await A.mouse.move(280, 160);
await A.mouse.down();
await sleep(1500);
await A.mouse.up();
await sleep(500);
const seen = await B.evaluate(() => window.__shotsSeen);
ok(seen >= 5, `solos: Bob sees Alice's shots (${seen} shots)`);
// Bob quits: a bot should take his place and Alice keeps playing
await B.evaluate(() => document.getElementById('btnQuit').click());
await sleep(1500);
sa = await state(A);
ok(sa.n === 2 && !sa.over, 'solos: after Bob leaves, the match continues (bot takes over)');
await A.evaluate(() => document.getElementById('btnQuit').click());

// ---------------------------------------------------------------- duos (4 players)
const C = await player('Cara');
const D = await player('Dev');
const quad = [A, B, C, D];
for (const p of quad) {
  await p.evaluate(() => window.__stickman.menu.screen('online'));
  await p.click('.modeCard[data-mode=duo]');
  await p.click('#onFind');
}
await Promise.all(quad.map(inGame));
const sd = await Promise.all(quad.map(state));
ok(sd.every((s) => s.n === 4), 'duos: 2v2 match with all four players');
const blue = sd.filter((s) => s.team === 'blue').length;
ok(blue === 2, `duos: two players per team (blue ${blue}, red ${4 - blue})`);
await sleep(1500);
await C.screenshot({ path: path.join(out, 'online-4-duos.png') });
for (const p of quad) await p.evaluate(() => document.getElementById('btnQuit').click());

// ---------------------------------------------------------------- trios via private room + bots
await A.evaluate(() => window.__stickman.menu.screen('online'));
await A.click('.modeCard[data-mode=trio]');
await A.click('#onCreate');
await A.waitForSelector('.lobby .code b');
const code = await A.textContent('.lobby .code b');
await B.evaluate(() => window.__stickman.menu.screen('online'));
await B.fill('#onCode', code.toLowerCase());
await B.click('#onJoin');
await B.waitForFunction(() => document.querySelectorAll('.lobby li:not(.empty)').length === 2);
ok(true, `trios: Bob joined Alice's private room ${code}`);
await A.screenshot({ path: path.join(out, 'online-5-private-room.png') });
await A.click('#onStartNow');
await Promise.all([inGame(A), inGame(B)]);
const st = await state(A);
ok(st.n === 6, `trios: 3v3 with 4 bots filling (players ${st.n})`);
for (const p of [A, B]) await p.evaluate(() => document.getElementById('btnQuit').click());

// ---------------------------------------------------------------- free-for-all
for (const p of [A, B, C]) {
  await p.evaluate(() => window.__stickman.menu.screen('online'));
  await p.click('.modeCard[data-mode=ffa]');
  await p.click('#onFind');
}
await sleep(800);
await A.click('#onStartNow');
await Promise.all([A, B, C].map(inGame));
// Alice hunts: aim at the nearest enemy she can actually see and fire
const hunt = () => A.evaluate(() => {
  const g = window.__stickman.game, me = g.player, m = g.match;
  if (!me.alive) return false;
  const e = me.eye();
  let best = null, bd = 1e9;
  for (const c of m.characters) {
    if (c === me || !c.alive) continue;
    const t = c.chest();
    const d = { x: t.x - e.x, y: t.y - e.y, z: t.z - e.z };
    const len = Math.hypot(d.x, d.y, d.z);
    const hit = m.physics.ray(e, { x: d.x / len, y: d.y / len, z: d.z / len }, len, 0x00080001);
    if (hit && hit.dist < len - 0.6) continue; // wall in the way
    if (len < bd) { bd = len; best = { d, len }; }
  }
  if (!best) return false;
  g.playerCtrl.lookYaw = Math.atan2(-best.d.x, -best.d.z);
  g.playerCtrl.lookPitch = Math.atan2(best.d.y, Math.hypot(best.d.x, best.d.z));
  return true;
});
let dealt = 0;
for (let i = 0; i < 80 && dealt === 0; i++) {
  const vis = await hunt();
  if (vis) await A.mouse.down(); else await A.mouse.up();
  await sleep(200);
  dealt = await A.evaluate(() => window.__stickman.game.player.damageDealt);
}
await A.mouse.up();
ok(dealt > 0, `ffa: Alice's shots damage enemies, confirmed by the server (${Math.round(dealt)} damage)`);
await sleep(3000);
const sf = await Promise.all([A, B, C].map(state));
ok(sf.every((s) => s.mode === 'ffa' && s.n === 6), 'ffa: 3 players + 3 bots, everyone for themselves');
ok(new Set(sf[0].teams).size === 6, 'ffa: every stickman is on their own side');
const colors = await A.evaluate(() => { const g = window.__stickman.game; return g.match.characters.map((c) => g.colorOf(c).toString(16)); });
ok(colors.filter((c) => c === '2f7bff').length === 1, `ffa: you are blue and everyone else is red (${colors.join(',')})`);
const sameScore = JSON.stringify(sf[0].kills) === JSON.stringify(sf[1].kills);
ok(sameScore, `ffa: both players see the same kills ${JSON.stringify(sf[0].kills)} / ${JSON.stringify(sf[1].kills)}`);
await A.screenshot({ path: path.join(out, 'online-6-ffa.png') });

ok(errors.length === 0, `no page errors ${errors.slice(0, 5).join(' | ')}`);
const health = await (await fetch(`${URL}health`)).json();
ok(health.ok, `server healthy (${health.rooms} rooms, ${health.players} connected)`);
await browser.close();
server.kill();
if (fails) { console.log(serverLog.join('').slice(-3000)); process.exit(1); }
console.log('ALL ONLINE TESTS PASSED');
