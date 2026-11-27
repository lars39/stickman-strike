import { WEAPONS } from '../data/weapons.js';
import { TEAM_COLORS } from '../render/StickmanView.js';

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class HUD {
  constructor() {
    this.root = $('hud');
    this.root.innerHTML = `
      <div id="scopeOverlay"><div class="scopeRing"></div></div>
      <div id="vignette"></div>
      <div id="crosshair"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b class="dot"></b></div>
      <div id="hitmarker"></div>
      <div id="scorebar">
        <div class="team blue"><span id="sBlue">0</span></div>
        <div class="mid"><div id="timer">10:00</div><div id="goal">First to 30</div></div>
        <div class="team red"><span id="sRed">0</span></div>
      </div>
      <canvas id="minimap" width="180" height="180"></canvas>
      <div id="killfeed"></div>
      <div id="bottomLeft">
        <div id="teamTag"></div>
        <div class="hpWrap"><div id="hpBar"></div><span id="hpText">100</span></div>
      </div>
      <div id="bottomRight">
        <div id="weaponName"></div>
        <div id="ammo"><span id="ammoMag">30</span><span id="ammoRes">/ 180</span></div>
        <div id="slots"></div>
        <div id="reloadBar"><div></div></div>
      </div>
      <div id="prompt"></div>
      <div id="toast"></div>
      <div id="killNotice"></div>
      <div id="deathScreen"><h2 id="deathTitle">Eliminated</h2><p id="deathBy"></p><p id="respawnIn"></p></div>
      <div id="scoreboard"></div>
      <div id="pauseMenu" class="overlay">
        <div class="panel small">
          <h2>Paused</h2>
          <button id="btnResume" class="big">Resume</button>
          <button id="btnQuit">Quit to menu</button>
          <p class="hint">Click the game to capture the mouse. Esc to pause.</p>
        </div>
      </div>
      <div id="matchOver" class="overlay"><div class="panel"><h1 id="moTitle"></h1><p id="moScore"></p><p id="moReward"></p><div id="moTable"></div>
        <div class="row"><button id="btnAgain" class="big">Play again</button><button id="btnMenu">Main menu</button></div></div></div>
      <div id="clickToPlay">Click to play</div>
    `;
    this.mm = $('minimap').getContext('2d');
    this.hitT = 0;
    this.toastT = 0;
    this.killT = 0;
    this.dmgT = 0;
    this.shotSpread = 0;
    this.feed = [];
    this.root.style.display = 'none';
  }

  col(c) { return hex(this.game.colorOf(c)); }

  show(game) {
    this.game = game;
    this.root.style.display = 'block';
    $('matchOver').style.display = 'none';
    $('pauseMenu').style.display = 'none';
    $('deathScreen').style.display = 'none';
    $('killfeed').innerHTML = '';
    this.feed = [];
    const ffa = game.match.mode === 'ffa';
    const team = game.player.team;
    $('teamTag').textContent = ffa ? 'FREE-FOR-ALL' : `${team.toUpperCase()} TEAM`;
    $('teamTag').style.background = this.col(game.player);
    $('goal').textContent = `${game.modeLabel ? `${game.modeLabel} · ` : ''}First to ${game.match.scoreLimit}`;
    $('scorebar').classList.toggle('ffa', ffa);
  }

  hide() { this.root.style.display = 'none'; }

  onShot() { this.shotSpread = Math.min(1, this.shotSpread + 0.35); }

  hitmarker(head) {
    this.hitT = 0.18;
    $('hitmarker').className = head ? 'show head' : 'show';
  }

  damaged(attacker, amount) {
    this.dmgT = Math.min(1, this.dmgT + amount / 50);
  }

  toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.style.opacity = 1;
    this.toastT = 1.8;
  }

  killNotice(victim, head) {
    const k = $('killNotice');
    k.innerHTML = `${head ? '<b>HEADSHOT</b> ' : ''}Eliminated <span style="color:${this.col(victim)}">${esc(victim.name)}</span>`;
    k.style.opacity = 1;
    this.killT = 1.6;
  }

  killfeed(killer, victim, info) {
    const how = info.fell ? 'fell' : info.hazard ? 'melted' : killer ? (WEAPONS[info.weaponId]?.name || '') : 'died';
    const el = document.createElement('div');
    el.className = 'kf';
    const k = killer ? `<span style="color:${this.col(killer)}">${esc(killer.name)}</span> ` : '';
    el.innerHTML = `${k}<em>[${esc(how)}${info.head ? ' ✶' : ''}]</em> <span style="color:${this.col(victim)}">${esc(victim.name)}</span>`;
    $('killfeed').prepend(el);
    this.feed.push({ el, t: 5 });
    while ($('killfeed').children.length > 6) $('killfeed').lastChild.remove();
  }

  youDied(killer, info) {
    $('deathScreen').style.display = 'block';
    $('deathBy').innerHTML = killer
      ? `by <span style="color:${this.col(killer)}">${esc(killer.name)}</span> with ${esc(WEAPONS[info.weaponId]?.name || '???')}${info.head ? ' (headshot)' : ''}`
      : info.fell ? 'You fell off the map' : info.hazard ? 'You took a lava bath' : 'Oops';
  }

  respawned() { $('deathScreen').style.display = 'none'; }

  showPause(v) { $('pauseMenu').style.display = v ? 'flex' : 'none'; }

  matchOver(game, d) {
    const won = d.winner === game.player.team;
    const ffa = game.match.mode === 'ffa';
    const winnerChar = game.match.characters.find((c) => c.team === d.winner);
    $('moTitle').textContent = d.winner === 'draw' ? 'Draw!' : won ? 'Victory!' : 'Defeat';
    $('moTitle').style.color = d.winner === 'draw' ? '#fff' : ffa ? (won ? hex(TEAM_COLORS.blue) : hex(TEAM_COLORS.red)) : hex(TEAM_COLORS[d.winner]);
    $('moScore').innerHTML = ffa
      ? (winnerChar ? `${esc(winnerChar.name)} wins with ${d.score[d.winner] || 0} kills` : '')
      : `<span class="blueT">Blue ${d.score.blue}</span> — <span class="redT">Red ${d.score.red}</span>`;
    $('moTable').innerHTML = this.tableHTML(game);
    $('moReward').innerHTML = '';
    $('matchOver').style.display = 'flex';
  }

  showReward(amount, total, name, icon) {
    $('moReward').innerHTML = amount > 0
      ? `<span class="reward">+${amount} ${name}</span> <small>${icon} ${total} total</small>`
      : `<small>No ${name} this time. Win a match to earn some.</small>`;
  }

  tableHTML(game) {
    const rows = [...game.match.characters].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const team = (t) => rows.filter((c) => c.team === t).map((c) => `<tr class="${c === game.player ? 'me' : ''}"><td style="color:${this.col(c)}">${esc(c.name)}</td><td>${c.kills}</td><td>${c.deaths}</td><td>${Math.round(c.damageDealt)}</td></tr>`).join('');
    const head = '<tr><th>Name</th><th>K</th><th>D</th><th>Dmg</th></tr>';
    if (game.match.mode === 'ffa') return `<div class="tables one"><table>${head}${rows.map((c) => `<tr class="${c === game.player ? 'me' : ''}"><td style="color:${this.col(c)}">${esc(c.name)}</td><td>${c.kills}</td><td>${c.deaths}</td><td>${Math.round(c.damageDealt)}</td></tr>`).join('')}</table></div>`;
    return `<div class="tables"><table class="blueT">${head}${team('blue')}</table><table class="redT">${head}${team('red')}</table></div>`;
  }

  update(game, dt, scoped) {
    const m = game.match;
    const me = game.player;
    const w = me.weapon;
    const d = w.def;

    // score & timer
    if (m.mode === 'ffa') {
      const mine = m.score[me.team] || 0;
      const best = Math.max(0, ...m.characters.filter((c) => c !== me).map((c) => m.score[c.team] || 0));
      $('sBlue').textContent = mine;
      $('sRed').textContent = best;
    } else {
      $('sBlue').textContent = m.score.blue;
      $('sRed').textContent = m.score.red;
    }
    const left = Math.max(0, m.timeLimit - m.time);
    $('timer').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;

    // health
    const hp = Math.max(0, Math.ceil(me.health));
    $('hpBar').style.width = `${hp}%`;
    $('hpBar').style.background = hp > 60 ? '#3dff7a' : hp > 30 ? '#ffd23d' : '#ff4d4d';
    $('hpText').textContent = hp;

    // weapon
    $('weaponName').textContent = d.name;
    $('ammoMag').textContent = w.ammo;
    $('ammoMag').className = w.ammo <= Math.ceil(d.mag * 0.25) ? 'low' : '';
    $('ammoRes').textContent = `/ ${w.reserve}`;
    $('slots').innerHTML = me.weapons.map((x, i) => `<span class="${i === me.slot ? 'on' : ''}">${i + 1} ${esc(x.def.name)}</span>`).join('');
    const rb = $('reloadBar');
    if (w.reloading) { rb.style.display = 'block'; rb.firstElementChild.style.width = `${(1 - w.reloadT / d.reload) * 100}%`; }
    else if (d.chargeTime && w.charge > 0) { rb.style.display = 'block'; rb.firstElementChild.style.width = `${(w.charge / d.chargeTime) * 100}%`; }
    else if (d.spinUp && w.spin > 0 && w.spin < d.spinUp) { rb.style.display = 'block'; rb.firstElementChild.style.width = `${(w.spin / d.spinUp) * 100}%`; }
    else rb.style.display = 'none';

    // crosshair spread
    this.shotSpread = Math.max(0, this.shotSpread - dt * 4);
    const spread = m.combat.spreadFor(me, w, me.cmd);
    const gap = 4 + spread * 900 / (game.camera.fov / 75) + this.shotSpread * 10;
    const ch = $('crosshair');
    ch.style.setProperty('--gap', `${Math.min(60, gap)}px`);
    ch.style.display = scoped || !me.alive ? 'none' : 'block';
    $('scopeOverlay').style.display = scoped ? 'block' : 'none';

    // hitmarker / vignette / toasts
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) $('hitmarker').className = ''; }
    this.dmgT = Math.max(0, this.dmgT - dt * 1.2);
    const lowHp = me.alive && me.health < 35 ? 0.35 : 0;
    $('vignette').style.opacity = Math.max(this.dmgT, lowHp);
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('toast').style.opacity = 0; }
    if (this.killT > 0) { this.killT -= dt; if (this.killT <= 0) $('killNotice').style.opacity = 0; }
    for (const f of this.feed) { f.t -= dt; if (f.t <= 0) f.el.remove(); }
    this.feed = this.feed.filter((f) => f.t > 0);

    // respawn timer
    if (!me.alive) $('respawnIn').textContent = `Respawning in ${Math.max(0, me.respawnT).toFixed(1)}s`;

    // pickup prompt
    let prompt = '';
    if (me.alive) {
      const f = me.feet;
      for (const p of m.pickups) {
        if (!p.active || p.kind !== 'weapon') continue;
        if (Math.hypot(f.x - p.pos.x, f.z - p.pos.z) < 1.5) {
          const def = WEAPONS[p.weaponId];
          const slot = def.slot === 'primary' ? 0 : 1;
          if (me.weapons[slot].id !== p.weaponId) prompt = `Hold <b>E</b> to swap for <b>${esc(def.name)}</b>`;
        }
      }
    }
    $('prompt').innerHTML = prompt;
    $('prompt').style.display = prompt ? 'block' : 'none';

    // scoreboard
    const sb = $('scoreboard');
    const showSb = game.input.down('Tab') && !m.over;
    sb.style.display = showSb ? 'block' : 'none';
    if (showSb) sb.innerHTML = this.tableHTML(game);

    $('clickToPlay').style.display = !game.input.locked && !game.input.lockFailed && !game.paused && !m.over ? 'block' : 'none';

    this.drawMinimap(game);
  }

  drawMinimap(game) {
    const ctx = this.mm;
    const m = game.match;
    const me = game.player;
    const W = 180, R = 90;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R - 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(10,14,22,0.55)';
    ctx.fillRect(0, 0, W, W);
    const scale = 1.6;
    const f = me.alive ? me.feet : { x: game.camera.position.x, z: game.camera.position.z };
    const yaw = game.playerCtrl.lookYaw;
    ctx.translate(R, R);
    ctx.rotate(yaw);
    const dot = (x, z, color, r) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc((x - f.x) * scale, (z - f.z) * scale, r, 0, Math.PI * 2); ctx.fill();
    };
    for (const p of m.pickups) if (p.active) dot(p.pos.x, p.pos.z, p.kind === 'health' ? '#3dff7a' : '#ffd23d', 2.5);
    for (const c of m.characters) {
      if (!c.alive || c === me) continue;
      const ally = c.team === me.team && m.mode !== 'ffa';
      const loud = game.time - (c.lastShotT ?? -99) < 1.5;
      if (ally || loud) { const p = c.feet; dot(p.x, p.z, this.col(c), 4); }
    }
    ctx.restore();
    // player arrow
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(R, R - 7); ctx.lineTo(R - 5, R + 5); ctx.lineTo(R + 5, R + 5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(R, R, R - 2, 0, Math.PI * 2); ctx.stroke();
  }
}
