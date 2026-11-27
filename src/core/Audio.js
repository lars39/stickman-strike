// Tiny synthesized sound effects (no audio files needed).
class Sfx {
  constructor() {
    this.ctx = null;
    this.volume = 0.5;
    this.noiseBuf = null;
  }

  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 1;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return this.ctx;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  resume() { this.ensure()?.resume?.(); }

  noise(dur, freq, q, gain, type = 'lowpass', when = 0) {
    const ctx = this.ensure();
    if (!ctx || this.volume <= 0) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  tone(freq, dur, gain, type = 'sine', slide = 0, when = 0) {
    const ctx = this.ensure();
    if (!ctx || this.volume <= 0) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  /** dist: distance from the listener (0 = it's you). */
  shot(kind, dist = 0) {
    const v = Math.max(0.05, 1 - dist / 70);
    switch (kind) {
      case 'pistol': this.noise(0.12, 2500, 1, 0.5 * v); this.tone(180, 0.08, 0.2 * v, 'square', 0.5); break;
      case 'heavy': this.noise(0.3, 1400, 1, 0.8 * v); this.tone(90, 0.2, 0.4 * v, 'sawtooth', 0.4); break;
      case 'smg': this.noise(0.07, 3200, 1.2, 0.35 * v); break;
      case 'rifle': this.noise(0.12, 2000, 1, 0.5 * v); this.tone(120, 0.06, 0.2 * v, 'square', 0.5); break;
      case 'shotgun': this.noise(0.35, 1100, 0.8, 0.9 * v); this.tone(70, 0.25, 0.4 * v, 'sawtooth', 0.4); break;
      case 'sniper': this.noise(0.5, 1800, 0.7, 0.9 * v); this.tone(60, 0.4, 0.5 * v, 'sawtooth', 0.3); break;
      case 'launcher': this.noise(0.3, 600, 1, 0.6 * v); this.tone(200, 0.3, 0.2 * v, 'triangle', 0.3); break;
      case 'rail': this.tone(1400, 0.35, 0.25 * v, 'sawtooth', 0.15); this.noise(0.2, 5000, 2, 0.3 * v, 'highpass'); break;
      default: this.noise(0.1, 2000, 1, 0.4 * v);
    }
  }

  explosion(dist = 0) {
    const v = Math.max(0.08, 1 - dist / 90);
    this.noise(0.9, 500, 0.7, 1.0 * v);
    this.tone(60, 0.7, 0.6 * v, 'sine', 0.3);
  }

  hitmarker(head) { this.tone(head ? 1500 : 1000, 0.06, 0.15, 'square'); }
  hurt() { this.tone(220, 0.15, 0.25, 'sawtooth', 0.6); }
  kill() { this.tone(880, 0.1, 0.2, 'triangle'); this.tone(1320, 0.15, 0.2, 'triangle', 1, 0.08); }
  reload() { this.noise(0.05, 4000, 4, 0.2, 'bandpass'); this.noise(0.05, 3000, 4, 0.2, 'bandpass', 0.25); }
  pickup() { this.tone(660, 0.08, 0.2, 'triangle'); this.tone(990, 0.1, 0.2, 'triangle', 1, 0.07); }
  click() { this.tone(700, 0.04, 0.12, 'square'); }
  bounce() { this.tone(300, 0.05, 0.1, 'triangle'); }
}

export const Audio = new Sfx();
