# Stickman Strike

A 3D team shooter with stickmen. Three.js renders it, Rapier runs the physics, the
stickman and all gun models are built in Blender (`blender/build_assets.py`), and
Playwright tests it (`tests/smoke.mjs`).

You are a white stickman in the menus. In a match you are Blue or Red (or random) and
the enemy bots wear the other color. 12 maps, 14 guns, bot teammates and enemies with
4 difficulty levels. Online play is not built yet (see "Adding online play").

## Run it
    npm install
    npm run dev            # play at http://localhost:5173
    npm run build          # multi-file build in dist/
    npm run build:single   # one self-contained HTML file in dist-single/
    npm test               # Playwright: menu + every map + 60 s bot fight per map
    npm run assets         # rebuild the Blender models (needs Blender on PATH)

## Controls
WASD move · mouse aim · left click shoot · right click aim/scope · Space jump ·
Shift sprint · R reload · 1/2/Q/wheel switch gun · E pick up gun · Tab scores · Esc pause

## Layout
- `src/data/` weapons and maps (pure data)
- `src/sim/` the game rules: physics, characters, combat, match (no rendering)
- `src/controllers/` who drives a character: local player or bot
- `src/render/` Three.js: models, map builder, effects
- `src/ui/` menu and HUD
- `blender/` asset script; output lands in `src/assets/models/`

## Online play
`npm run build && npm start` runs the game server (default port 8080; set `PORT`).
Open the server's address in a browser, then go to Play online. The modes are Solos (1v1),
Duos (2v2), Trios (3v3) and Free-for-all (up to 8 players). You can use Find match or
create a private room and share its 5-letter code. Start now fills any empty spots
with bots, and a bot also takes over for anyone who leaves mid-match.

- `server/index.js` serves `dist/` and runs every match at 60 ticks/s, sending 20 snapshots/s
  over WebSockets at `/ws`. The server is authoritative: clients only send inputs.
- `src/net/NetClient.js` predicts your own movement and shots right away and corrects
  toward the server. Other players are shown 100 ms in the past, interpolated between snapshots.
- Shots are lag-compensated: the server checks hits against where targets were on the shooter's screen.
- In Free-for-all you are blue and everyone else is red.
- `render.yaml` deploys it as a free Render web service.
- Ink and owned guns are still stored in the browser, so a player could edit them.

Deploy on Render: push this folder to a GitHub repo, then in Render go to New → Blueprint
and pick the repo. The free plan sleeps when idle, so the first visit after a quiet spell
takes about a minute to wake up.
