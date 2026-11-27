// All weapon definitions. Pure data, so a server can share it later.
// damage: per bullet/pellet. fireRate: shots per second. spread: radians (hip fire).
// type: 'hitscan' | 'projectile'. Projectiles explode with `splash` radius.

export const WEAPONS = {
  pistol: {
    name: 'P9 Sidearm', slot: 'secondary', damage: 22, fireRate: 5, auto: false,
    mag: 12, reserve: 72, reload: 1.2, spread: 0.012, range: 80, recoil: 0.012,
    zoom: 1.2, headMult: 2, sound: 'pistol', desc: 'Reliable backup with a quick reload.',
  },
  revolver: {
    name: 'Thunder .44', slot: 'secondary', damage: 55, fireRate: 1.6, auto: false,
    mag: 6, reserve: 36, reload: 2.2, spread: 0.006, range: 110, recoil: 0.05,
    zoom: 1.3, headMult: 2.2, sound: 'heavy', desc: 'Huge kick, huge damage.',
  },
  smg: {
    name: 'Viper SMG', slot: 'primary', damage: 14, fireRate: 14, auto: true,
    mag: 32, reserve: 192, reload: 1.6, spread: 0.035, range: 55, recoil: 0.008,
    zoom: 1.2, headMult: 1.6, sound: 'smg', speedMult: 1.08, desc: 'Sprays fast and keeps you mobile.',
  },
  rifle: {
    name: 'AR-7 Falcon', slot: 'primary', damage: 20, fireRate: 9.5, auto: true,
    mag: 30, reserve: 180, reload: 2.0, spread: 0.018, range: 120, recoil: 0.01,
    zoom: 1.5, headMult: 1.8, sound: 'rifle', desc: 'All-round automatic rifle.',
  },
  burst: {
    name: 'Tri-Burst', slot: 'primary', damage: 25, fireRate: 3, auto: false, burst: 3, burstDelay: 0.07,
    mag: 27, reserve: 162, reload: 2.1, spread: 0.01, range: 130, recoil: 0.012,
    zoom: 1.6, headMult: 1.9, sound: 'rifle', desc: 'Three-round bursts, very accurate.',
  },
  shotgun: {
    name: 'Breacher', slot: 'primary', damage: 12, pellets: 10, fireRate: 1.1, auto: false,
    mag: 6, reserve: 36, reload: 2.6, spread: 0.09, range: 35, recoil: 0.06,
    zoom: 1.1, headMult: 1.4, sound: 'shotgun', desc: 'Pump-action. Deletes at close range.',
  },
  autoshotgun: {
    name: 'Hailstorm', slot: 'primary', damage: 8, pellets: 8, fireRate: 3.5, auto: true,
    mag: 12, reserve: 60, reload: 2.8, spread: 0.11, range: 28, recoil: 0.04,
    zoom: 1.1, headMult: 1.3, sound: 'shotgun', desc: 'Full-auto drum shotgun.',
  },
  sniper: {
    name: 'Longshot', slot: 'primary', damage: 95, fireRate: 0.75, auto: false,
    mag: 5, reserve: 25, reload: 3.0, spread: 0.06, adsSpread: 0.0005, range: 400, recoil: 0.09,
    zoom: 4.5, scope: true, headMult: 2.5, pierce: 1, sound: 'sniper', speedMult: 0.9,
    desc: 'Bolt-action. Aim with right-click for pinpoint shots.',
  },
  dmr: {
    name: 'Marksman', slot: 'primary', damage: 40, fireRate: 3, auto: false,
    mag: 12, reserve: 72, reload: 2.4, spread: 0.02, adsSpread: 0.002, range: 250, recoil: 0.025,
    zoom: 3, scope: true, headMult: 2, sound: 'heavy', desc: 'Semi-auto with a mid-range scope.',
  },
  lmg: {
    name: 'Juggernaut LMG', slot: 'primary', damage: 18, fireRate: 11, auto: true,
    mag: 100, reserve: 200, reload: 4.5, spread: 0.04, range: 120, recoil: 0.009,
    zoom: 1.4, headMult: 1.6, sound: 'rifle', speedMult: 0.85, desc: 'A hundred rounds before you stop.',
  },
  minigun: {
    name: 'Buzzsaw', slot: 'primary', damage: 11, fireRate: 26, auto: true, spinUp: 0.6,
    mag: 200, reserve: 200, reload: 5, spread: 0.06, range: 90, recoil: 0.004,
    zoom: 1.1, headMult: 1.4, sound: 'smg', speedMult: 0.75, desc: 'Spins up, then shreds.',
  },
  rocket: {
    name: 'Boomstick RL', slot: 'primary', type: 'projectile', damage: 110, splash: 4.5,
    projSpeed: 32, gravity: 0, fireRate: 0.8, auto: false, mag: 1, reserve: 8, reload: 2.4,
    spread: 0.004, range: 300, recoil: 0.07, zoom: 1.3, headMult: 1, sound: 'launcher',
    selfDamage: 0.5, desc: 'Rockets with a big splash. Mind your feet.',
  },
  grenade: {
    name: 'Bouncer GL', slot: 'primary', type: 'projectile', damage: 85, splash: 4,
    projSpeed: 22, gravity: 14, bounce: true, fuse: 1.6, fireRate: 1.4, auto: false,
    mag: 6, reserve: 24, reload: 3, spread: 0.01, range: 200, recoil: 0.05, zoom: 1.2,
    headMult: 1, sound: 'launcher', selfDamage: 0.5, desc: 'Bouncing grenades around corners.',
  },
  railgun: {
    name: 'Pulse Rail', slot: 'primary', damage: 75, fireRate: 0.9, auto: false, chargeTime: 0.35,
    mag: 4, reserve: 20, reload: 2.6, spread: 0.002, range: 500, recoil: 0.06, zoom: 2.5,
    scope: true, headMult: 1.8, pierce: 3, sound: 'rail', beam: 0x55e6ff,
    desc: 'Charged beam that pierces through several enemies.',
  },
};

export const WEAPON_IDS = Object.keys(WEAPONS);
export const PRIMARY_IDS = WEAPON_IDS.filter((id) => WEAPONS[id].slot === 'primary');
export const SECONDARY_IDS = WEAPON_IDS.filter((id) => WEAPONS[id].slot === 'secondary');
