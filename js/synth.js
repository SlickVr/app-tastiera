// Suono di riserva generato dal dispositivo (tablet o PC), usato quando l'accompagnamento
// non va alla tastiera o quando si suona sui tasti a schermo. Volutamente semplice.

export class Synth {
  constructor() {
    this.ctx = null;
    this.voices = new Map();
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  noteOn(pitch, vel = 90) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.noteOff(pitch);
    const t = ctx.currentTime;
    const f = 440 * 2 ** ((pitch - 69) / 12);
    const level = 0.25 + (vel / 127) * 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.008);
    g.gain.setTargetAtTime(level * 0.35, t + 0.01, 0.35);
    g.connect(this.master);
    const oscs = [['triangle', f, 1], ['sine', f * 2, 0.35], ['sine', f * 3, 0.12]].map(([type, freq, amp]) => {
      const o = ctx.createOscillator();
      const a = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      a.gain.value = amp;
      o.connect(a).connect(g);
      o.start(t);
      return o;
    });
    this.voices.set(pitch, { g, oscs });
  }

  noteOff(pitch) {
    const v = this.voices.get(pitch);
    if (!v || !this.ctx) return;
    const t = this.ctx.currentTime;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setValueAtTime(v.g.gain.value, t);
    v.g.gain.setTargetAtTime(0, t, 0.07);
    for (const o of v.oscs) o.stop(t + 0.6);
    this.voices.delete(pitch);
  }

  allOff() {
    for (const p of [...this.voices.keys()]) this.noteOff(p);
  }
}
