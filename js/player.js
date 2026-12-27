import { handForPitch } from './song.js';

// Motore di esercizio: avanza il tempo del brano, gestisce la modalità attesa e
// quella a scorrimento, valuta le note suonate e fa suonare le parti non esercitate.

const GROUP_EPS = 0.04; // note entro 40 ms = stesso accordo
const FLOW_WIN = 0.2;   // tolleranza (secondi reali) per una nota "a tempo"
const EARLY = 0.35;     // in attesa: si può suonare l'accordo con questo anticipo (secondi reali)
export const LEAD_IN = -2; // il brano parte 2 s prima della prima nota, per vederla arrivare

export class Player {
  constructor({ autoOn, autoOff, onEnd }) {
    this.cb = { autoOn, autoOff, onEnd };
    this.song = null;
    this.roles = [];
    this.mode = 'wait';
    this.hands = 'both';
    this.speed = 1;
    this.time = LEAD_IN;
    this.playing = false;
    this.notes = [];
    this.practice = [];
    this.auto = [];
    this.groups = [];
    this.active = [];
    this.duration = 0;
    this.resetStats();
  }

  load(song, roles) {
    this.song = song;
    this.roles = roles;
    this.time = LEAD_IN;
    this.build();
  }

  setRoles(roles) { this.roles = roles; this.build(); }
  setHands(hands) { this.hands = hands; this.build(); }
  setMode(mode) {
    // In modalità ascolto tutte le note diventano accompagnamento: serve ricostruire.
    if (mode === 'listen' || this.mode === 'listen') { this.mode = mode; this.build(); }
    else { this.mode = mode; this.seek(this.time); }
  }
  setSpeed(speed) { this.speed = speed; }

  build() {
    if (!this.song) return;
    const listening = this.mode === 'listen';
    const practiced = this.hands === 'both' ? ['right', 'left'] : [this.hands];
    const notes = [];
    this.song.parts.forEach((part, i) => {
      const role = this.roles[i] || 'acc';
      if (role === 'off') return;
      for (const n of part.notes) {
        const r = role === 'split' ? handForPitch(n.pitch) : role;
        notes.push({ ...n, role: r, practice: !listening && practiced.includes(r), state: 'pending' });
      }
    });
    notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    this.notes = notes;
    this.practice = notes.filter((n) => n.practice);
    this.auto = notes.filter((n) => !n.practice);
    this.groups = [];
    for (const n of this.practice) {
      const last = this.groups[this.groups.length - 1];
      if (last && n.start - last.time <= GROUP_EPS) last.notes.push(n);
      else this.groups.push({ time: n.start, notes: [n] });
    }
    this.duration = notes.reduce((m, n) => Math.max(m, n.end), 0);
    this.seek(this.time);
  }

  resetStats() { this.hits = 0; this.misses = 0; this.wrong = 0; this.total = 0; }

  seek(t) {
    this.stopAuto();
    this.time = t;
    const eps = 1e-6;
    for (const n of this.practice) n.state = n.start < t - eps ? 'skipped' : 'pending';
    const firstAt = (arr, get) => { const i = arr.findIndex((x) => get(x) >= t - eps); return i < 0 ? arr.length : i; };
    this.gi = firstAt(this.groups, (g) => g.time);
    this.ai = firstAt(this.auto, (n) => n.start);
    this.fi = firstAt(this.practice, (n) => n.start);
    this.waiting = false;
    this.ended = false;
    this.resetStats();
    this.total = this.practice.length - this.fi;
  }

  play() {
    if (this.ended || this.time >= this.duration) this.seek(LEAD_IN);
    this.playing = true;
  }

  pause() { this.playing = false; this.stopAuto(); }

  stopAuto() {
    for (const n of this.active) this.cb.autoOff(n.pitch);
    this.active = [];
  }

  update(dt) {
    if (!this.playing) return;
    let next = this.time + dt * this.speed;

    if (this.mode === 'wait') {
      const g = this.groups[this.gi];
      if (g && next >= g.time) { next = Math.max(this.time, g.time); this.waiting = true; }
      else this.waiting = false;
    } else {
      const limit = next - FLOW_WIN * this.speed;
      while (this.fi < this.practice.length && this.practice[this.fi].start < limit) {
        const n = this.practice[this.fi++];
        if (n.state === 'pending') { n.state = 'missed'; this.misses++; }
      }
    }
    this.time = next;

    // Prima spengo le note finite, poi accendo le nuove (evita di tagliare una nota ribattuta).
    this.active = this.active.filter((n) => {
      if (n.end <= this.time) { this.cb.autoOff(n.pitch); return false; }
      return true;
    });
    while (this.ai < this.auto.length && this.auto[this.ai].start <= this.time) {
      const n = this.auto[this.ai++];
      if (n.end > this.time) { this.cb.autoOn(n.pitch, n.vel); this.active.push(n); }
    }

    if (this.time >= this.duration + 0.5 && this.gi >= this.groups.length) {
      this.playing = false;
      this.ended = true;
      this.stopAuto();
      this.cb.onEnd(this.stats());
    }
  }

  // Valuta una nota suonata. Restituisce 'ok', 'wrong' o 'free' (non valutata).
  noteOn(pitch) {
    if (!this.playing || this.mode === 'listen') return 'free'; // in ascolto si può suonare sopra senza errori
    if (this.mode === 'wait') {
      const g = this.groups[this.gi];
      if (!g) return 'free';
      if (!this.waiting && (g.time - this.time) / this.speed > EARLY) return 'free';
      const match = g.notes.filter((n) => n.pitch === pitch);
      if (!match.length) { this.wrong++; return 'wrong'; }
      for (const n of match) if (n.state !== 'hit') { n.state = 'hit'; this.hits++; }
      if (g.notes.every((n) => n.state === 'hit')) { this.gi++; this.waiting = false; }
      return 'ok';
    }
    const win = FLOW_WIN * this.speed;
    let best = null, bestDist = Infinity;
    for (let i = this.fi; i < this.practice.length; i++) {
      const n = this.practice[i];
      if (n.start - this.time > win) break;
      if (n.pitch === pitch && n.state === 'pending') {
        const dist = Math.abs(n.start - this.time);
        if (dist < bestDist) { bestDist = dist; best = n; }
      }
    }
    if (best && bestDist <= win) { best.state = 'hit'; this.hits++; return 'ok'; }
    this.wrong++;
    return 'wrong';
  }

  // Note da suonare adesso: Map pitch -> ruolo (per colorare i tasti).
  expected() {
    const m = new Map();
    if (this.mode === 'listen') {
      // In ascolto: le note che stanno suonando, con il colore della loro mano.
      for (const n of this.active) m.set(n.pitch, n.role);
    } else if (this.mode === 'wait') {
      const g = this.groups[this.gi];
      if (g && (g.time - this.time) / this.speed <= 0.6) {
        for (const n of g.notes) if (n.state !== 'hit') m.set(n.pitch, n.role);
      }
    } else {
      for (const n of this.practice) {
        if (n.start > this.time) break;
        if (n.end > this.time && n.state !== 'missed') m.set(n.pitch, n.role);
      }
    }
    return m;
  }

  activeAuto() { return new Set(this.active.map((n) => n.pitch)); }

  stats() {
    return {
      hits: this.hits,
      misses: this.misses,
      wrong: this.wrong,
      total: this.total,
      accuracy: this.total ? Math.round((100 * this.hits) / this.total) : 0,
    };
  }
}
