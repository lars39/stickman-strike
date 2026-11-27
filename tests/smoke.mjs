// Playwright smoke test: loads the built game, checks the menu, then plays a short
// bot-filled match on every map and saves screenshots to tests/screenshots/.
// Usage: npm run build && node tests/smoke.mjs [mapId ...]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = require('playwright')); }
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'tests', 'screenshots');
mkdirSync(out, { recursive: true });

const server = await createServer({ root, server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const url = 'http://localhost:5199/';

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

await page.goto(url);
await page.waitForFunction(() => window.__stickman, null, { timeout: 60000 });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, '00-menu.png') });
await page.click('[data-go=play]');
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(out, '01-setup.png') });
await page.click('.screen.active [data-go=home]');
await page.click('[data-go=armory]');
await page.click('[data-gun=minigun]');
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, '02-armory.png') });
await page.click('.screen.active [data-go=home]');

const maps = process.argv.slice(2).length ? process.argv.slice(2) : await page.evaluate(() => [...document.querySelectorAll('.mapCard')].map((b) => b.dataset.map));
const results = [];
let i = 3;
for (const mapId of maps) {
  const team = i % 2 ? 'blue' : 'red';
  await page.evaluate(({ mapId, team }) => {
    window.__stickman.startMatch({ mapId, team, primary: 'rifle', secondary: 'pistol', allies: 3, enemies: 4, difficulty: 'normal', scoreLimit: 50, timeLimit: 600 });
  }, { mapId, team });
  // let bots fight; fake some player input so the player moves & shoots too
  await page.evaluate(() => { const s = window.__stickman; s.input.lockFailed = true; s.input.enabled = true; });
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForTimeout(5000);
  // face the action for the screenshot
  await page.evaluate(() => {
    const g = window.__stickman.game; const me = g.player; const pc = g.playerCtrl;
    const foes = g.match.characters.filter((c) => c.alive && c.team !== me.team);
    if (foes.length && me.alive) { const f = foes[0].feet, p = me.feet; pc.lookYaw = Math.atan2(-(f.x - p.x), -(f.z - p.z)); }
    pc.lookPitch = -0.08;
  });
  await page.waitForTimeout(150);
  const stats = await page.evaluate(() => {
    const g = window.__stickman.game, m = g.match;
    const alive = m.characters.filter((c) => c.alive).length;
    const shots = m.characters.reduce((a, c) => a + c.damageDealt, 0);
    const p = g.player.feet;
    return {
      time: +m.time.toFixed(1), score: m.score, alive, total: m.characters.length,
      damage: Math.round(shots), nav: m.navPoints.length, spawns: [m.spawns.blue.length, m.spawns.red.length],
      pickups: m.pickups.length, player: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)],
      deaths: m.characters.reduce((a, c) => a + c.deaths, 0),
    };
  });
  // fast-forward 60 s of pure simulation (no rendering) to check bots actually fight
  Object.assign(stats, await page.evaluate(() => {
    const g = window.__stickman.game, m = g.match;
    for (let k = 0; k < 3600 && !m.over; k++) m.tick(1 / 60);
    return { ffKills: m.score.blue + m.score.red, ffDeaths: m.characters.reduce((a, c) => a + c.deaths, 0) };
  }));
  results.push({ mapId, ...stats });
  await page.screenshot({ path: path.join(out, `${String(i).padStart(2, '0')}-${mapId}.png`) });
  i++;
}
// a scoped / ADS view and a scoreboard on the last map
await page.evaluate(() => {
  const g = window.__stickman.game;
  const c = g.player;
  c.weapons[0] = new (c.weapons[0].constructor)('sniper');
  c.slot = 0;
});
await page.mouse.down({ button: 'right' });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(out, `${i++}-scoped.png`) });
await page.mouse.up({ button: 'right' });
await page.keyboard.down('Tab');
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(out, `${i++}-scoreboard.png`) });
await page.keyboard.up('Tab');

console.table(results);
await browser.close();
await server.close();
if (errors.length) {
  console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 30).join('\n'));
  process.exit(1);
}
const bad = results.filter((r) => r.spawns[0] === 0 || r.spawns[1] === 0 || r.alive === 0);
if (bad.length) { console.log('BAD MAPS', bad); process.exit(1); }
console.log('OK');
