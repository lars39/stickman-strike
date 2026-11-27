// Player progress: the "Ink" currency and which guns are owned. Saved in this browser.
// (When online play arrives this moves to the server so it can't be edited locally.)
export const CURRENCY = { name: 'Ink', icon: '✒' };

// Guns everyone owns from the start: one of each essential role.
export const STARTER_GUNS = ['pistol', 'rifle', 'smg', 'shotgun'];

export const PRICES = {
  revolver: 200, burst: 300, dmr: 350, autoshotgun: 400, sniper: 450,
  lmg: 500, grenade: 600, minigun: 750, rocket: 800, railgun: 1000,
};

export const REWARDS = {
  win: 150, perKill: 5,
  difficulty: { easy: 0.75, normal: 1, hard: 1.5, insane: 2 },
};

const KEY = 'ss_profile';

class ProfileStore {
  constructor() {
    this.data = { ink: 0, owned: [...STARTER_GUNS], wins: 0 };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved) this.data = { ...this.data, ...saved };
    } catch { /* storage unavailable: progress lasts this session only */ }
    for (const g of STARTER_GUNS) if (!this.data.owned.includes(g)) this.data.owned.push(g);
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
  }

  get ink() { return this.data.ink; }
  owns(id) { return this.data.owned.includes(id); }
  price(id) { return PRICES[id] ?? 0; }

  buy(id) {
    if (this.owns(id)) return true;
    const p = this.price(id);
    if (this.data.ink < p) return false;
    this.data.ink -= p;
    this.data.owned.push(id);
    this.save();
    return true;
  }

  /** Ink for a finished match. Only wins pay. */
  rewardFor({ won, kills, difficulty }) {
    if (!won) return 0;
    const mult = REWARDS.difficulty[difficulty] ?? 1;
    return Math.round((REWARDS.win + kills * REWARDS.perKill) * mult);
  }

  add(amount) {
    this.data.ink += amount;
    if (amount > 0) this.data.wins++;
    this.save();
  }
}

export const Profile = new ProfileStore();
