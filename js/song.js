// Modello di brano e brani inclusi.
//
// Un brano è { id, title, parts: [{ name, channel, drums, role?, notes: [{pitch,start,end,vel}] }],
//              duration, folded }
// I tempi sono in secondi. I ruoli possibili di una parte sono:
//   'right' (mano destra), 'left' (mano sinistra), 'acc' (accompagnamento), 'off' (esclusa).

// Estensione della Yamaha PSR-E383: 61 tasti, da Do1 (MIDI 36) a Do6 (MIDI 96).
export const KEY_LOW = 36;
export const KEY_HIGH = 96;

export const ROLE_LABELS = {
  right: 'Mano destra',
  left: 'Mano sinistra',
  split: 'Dividi a Do centrale',
  acc: 'Accompagnamento',
  off: 'Esclusa',
};

// Ruolo 'split': una parte con entrambe le mani viene divisa al Do centrale (Do4, MIDI 60):
// sotto alla mano sinistra, da lì in su alla destra. Approssimato ma utile per i brani semplici.
export const SPLIT_POINT = 60;
export const handForPitch = (pitch) => (pitch < SPLIT_POINT ? 'left' : 'right');

// Una parte "sembra a due mani" se ha una quota consistente di note sia sotto sia sopra il
// Do centrale e note suonate insieme (accordi o mani sovrapposte).
function looksTwoHanded(part) {
  const ns = part.notes;
  if (ns.length < 8) return false;
  const low = ns.filter((n) => n.pitch < SPLIT_POINT).length / ns.length;
  if (low < 0.15 || low > 0.85) return false;
  let overlaps = 0;
  for (let i = 1; i < ns.length; i++) if (ns[i].start < ns[i - 1].end - 0.02) overlaps++;
  return overlaps / ns.length > 0.1;
}

// Porta nell'estensione della tastiera le note che ne escono, di ottava in ottava;
// fa partire il brano dalla prima nota e calcola la durata.
function finalize(song) {
  let folded = 0;
  let first = Infinity;
  for (const part of song.parts) for (const n of part.notes) first = Math.min(first, n.start);
  if (!isFinite(first)) first = 0;
  let duration = 0;
  for (const part of song.parts) {
    for (const n of part.notes) {
      if (!part.drums) {
        const orig = n.pitch;
        while (n.pitch < KEY_LOW) n.pitch += 12;
        while (n.pitch > KEY_HIGH) n.pitch -= 12;
        if (n.pitch !== orig) folded++;
      }
      n.start -= first;
      n.end -= first;
      duration = Math.max(duration, n.end);
    }
    part.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  }
  song.duration = duration;
  song.folded = folded;
  return song;
}

export function songFromMidi(midi, title, id) {
  const parts = [];
  midi.tracks.forEach((track, ti) => {
    const byCh = new Map();
    for (const n of track.notes) {
      if (!byCh.has(n.ch)) byCh.set(n.ch, []);
      byCh.get(n.ch).push(n);
    }
    for (const [ch, ns] of byCh) {
      parts.push({
        name: (track.name || `Traccia ${ti + 1}`) + (byCh.size > 1 ? ` · canale ${ch + 1}` : ''),
        channel: ch,
        drums: ch === 9,
        notes: ns.map((n) => ({
          pitch: n.pitch,
          start: midi.tickToSec(n.startTick),
          end: midi.tickToSec(n.endTick),
          vel: n.vel,
        })),
      });
    }
  });
  if (!parts.some((p) => !p.drums && p.notes.length)) throw new Error('Il file non contiene note suonabili');
  return finalize({ id, title, parts });
}

// Ruoli di partenza: le due parti con più note diventano mano destra (la più acuta)
// e mano sinistra; le altre accompagnamento; la batteria esclusa.
export function defaultRoles(song) {
  if (song.parts.every((p) => p.role)) return song.parts.map((p) => p.role);
  const roles = song.parts.map((p) => (p.drums ? 'off' : 'acc'));
  const candidates = song.parts
    .map((p, i) => ({ i, count: p.notes.length, avg: p.notes.reduce((s, n) => s + n.pitch, 0) / (p.notes.length || 1) }))
    .filter((c) => !song.parts[c.i].drums && c.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 2);
  if (candidates.length === 1) {
    const i = candidates[0].i;
    roles[i] = looksTwoHanded(song.parts[i]) ? 'split' : 'right';
  }
  if (candidates.length === 2) {
    const [hiPart, loPart] = candidates[0].avg >= candidates[1].avg ? candidates : [candidates[1], candidates[0]];
    roles[hiPart.i] = 'right';
    roles[loPart.i] = 'left';
  }
  return roles;
}

// ---- Brani inclusi (tutti di pubblico dominio) ------------------------------------

// Sequenza di [nota MIDI | null per la pausa, durata in battiti] -> note in secondi.
function seq(bpm, items) {
  const spb = 60 / bpm;
  const notes = [];
  let beat = 0;
  for (const [pitch, beats] of items) {
    // Durata al 92%: un leggero stacco fa vedere separate le note ripetute.
    if (pitch !== null) notes.push({ pitch, start: beat * spb, end: (beat + beats * 0.92) * spb, vel: 90 });
    beat += beats;
  }
  return notes;
}

const q = (...pitches) => pitches.map((p) => [p, 1]);
const C3 = 48, G2 = 43, F2 = 41;
const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69, B4 = 71, C5 = 72, G3 = 55;

function odeToJoy() {
  const bpm = 100;
  const A = [...q(E4, E4, F4, G4, G4, F4, E4, D4, C4, C4, D4, E4), [E4, 1.5], [D4, 0.5], [D4, 2]];
  const A2 = [...q(E4, E4, F4, G4, G4, F4, E4, D4, C4, C4, D4, E4), [D4, 1.5], [C4, 0.5], [C4, 2]];
  const B = [
    ...q(D4, D4, E4, C4),
    [D4, 1], [E4, 0.5], [F4, 0.5], [E4, 1], [C4, 1],
    [D4, 1], [E4, 0.5], [F4, 0.5], [E4, 1], [D4, 1],
    [C4, 1], [D4, 1], [G3, 2],
  ];
  const lhA = [[C3, 4], [G2, 4], [C3, 4], [G2, 4]];
  const lhA2 = [[C3, 4], [G2, 4], [C3, 4], [G2, 2], [C3, 2]];
  const lhB = [[G2, 4], [C3, 4], [G2, 4], [C3, 2], [G2, 2]];
  return [
    { name: 'Melodia', role: 'right', notes: seq(bpm, [...A, ...A2, ...B, ...A2]) },
    { name: 'Basso', role: 'left', notes: seq(bpm, [...lhA, ...lhA2, ...lhB, ...lhA2]) },
  ];
}

function fraMartino() {
  const bpm = 110;
  const rh = [
    ...q(C4, D4, E4, C4), ...q(C4, D4, E4, C4),
    ...q(E4, F4), [G4, 2], ...q(E4, F4), [G4, 2],
    [G4, 0.5], [A4, 0.5], [G4, 0.5], [F4, 0.5], [E4, 1], [C4, 1],
    [G4, 0.5], [A4, 0.5], [G4, 0.5], [F4, 0.5], [E4, 1], [C4, 1],
    ...q(C4, G3), [C4, 2], ...q(C4, G3), [C4, 2],
  ];
  const lh = [];
  for (let i = 0; i < 8; i++) lh.push([C3, 2], [G2, 2]);
  return [
    { name: 'Melodia', role: 'right', notes: seq(bpm, rh) },
    { name: 'Basso', role: 'left', notes: seq(bpm, lh) },
  ];
}

function scalaDo() {
  const bpm = 80;
  const up = [C4, D4, E4, F4, G4, A4, B4, C5];
  const rh = [...q(...up), ...q(...up.slice(0, -1).reverse().slice(0, -1)), [C4, 2]];
  const lh = rh.map(([p, b]) => [p - 12, b]);
  return [
    { name: 'Mano destra', role: 'right', notes: seq(bpm, rh) },
    { name: 'Mano sinistra', role: 'left', notes: seq(bpm, lh) },
  ];
}

function accordiBase() {
  // Do - Fa - Sol - Do, accordi a mano destra e fondamentale a sinistra.
  const bpm = 70;
  const B3 = 59;
  const chords = [[C4, E4, G4], [C4, F4, A4], [B3, D4, G4], [C4, E4, G4]];
  const bass = [C3, F2, G2, C3];
  const rh = [], lh = [];
  chords.forEach((ch, i) => {
    for (let r = 0; r < 2; r++) {
      const start = (i * 4 + r * 2) * (60 / bpm);
      const end = start + 2 * (60 / bpm) * 0.92;
      for (const p of ch) rh.push({ pitch: p, start, end, vel: 85 });
    }
    const start = i * 4 * (60 / bpm);
    lh.push({ pitch: bass[i], start, end: start + 4 * (60 / bpm) * 0.95, vel: 85 });
  });
  return [
    { name: 'Accordi', role: 'right', notes: rh },
    { name: 'Basso', role: 'left', notes: lh },
  ];
}

export const BUILTIN_SONGS = [
  { id: 'builtin:scala', title: 'Esercizio · Scala di Do', build: scalaDo },
  { id: 'builtin:accordi', title: 'Esercizio · Accordi Do-Fa-Sol', build: accordiBase },
  { id: 'builtin:fra-martino', title: 'Fra Martino (tradizionale)', build: fraMartino },
  { id: 'builtin:ode', title: 'Inno alla gioia (Beethoven)', build: odeToJoy },
];

export function buildBuiltin(id) {
  const def = BUILTIN_SONGS.find((s) => s.id === id);
  if (!def) return null;
  const parts = def.build().map((p) => ({ channel: 0, drums: false, ...p }));
  return finalize({ id: def.id, title: def.title, parts });
}
