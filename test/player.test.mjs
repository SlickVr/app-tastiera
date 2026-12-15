// Test del motore di esercizio e del parser MIDI, senza browser: node test/player.test.mjs
import assert from 'node:assert/strict';
import { Player, LEAD_IN } from '../js/player.js';
import { buildBuiltin, defaultRoles, songFromMidi, KEY_LOW, KEY_HIGH } from '../js/song.js';
import { parseMidi } from '../js/midifile.js';

const log = [];
const mk = () => new Player({
  autoOn: (p) => log.push(['on', p]),
  autoOff: (p) => log.push(['off', p]),
  onEnd: (s) => log.push(['end', s]),
});
const run = (pl, secs) => { for (let t = 0; t < secs; t += 1 / 60) pl.update(1 / 60); };

// 1. Modalità attesa: il brano si ferma sulla prima nota e riparte solo con quella giusta.
{
  const song = buildBuiltin('builtin:scala');
  const pl = mk();
  pl.hands = 'right';
  pl.load(song, defaultRoles(song));
  pl.play();
  run(pl, 4);
  assert.equal(pl.waiting, true, 'deve essere in attesa');
  assert.ok(Math.abs(pl.time - 0) < 1e-9, `fermo alla prima nota, non a ${pl.time}`);
  assert.equal(pl.noteOn(61), 'wrong');
  assert.equal(pl.noteOn(60), 'ok');
  run(pl, 0.1);
  assert.ok(pl.time > 0, 'riparte dopo la nota giusta');
  // la mano sinistra (non esercitata) viene suonata in automatico
  assert.ok(log.some(([k, p]) => k === 'on' && p === 48), 'accompagnamento mano sinistra');
  // suono tutto il resto
  for (let guard = 0; guard < 200 && !pl.ended; guard++) {
    const g = pl.groups[pl.gi];
    if (g && pl.waiting) for (const n of g.notes) pl.noteOn(n.pitch);
    run(pl, 0.2);
  }
  assert.equal(pl.ended, true, 'il brano termina');
  const end = log.find(([k]) => k === 'end')[1];
  assert.equal(end.hits, end.total);
  assert.equal(end.accuracy, 100);
  assert.equal(end.wrong, 1);
  console.log('ok  attesa', end);
}

// 2. Accordi: servono tutte le note del gruppo.
{
  const song = buildBuiltin('builtin:accordi');
  const pl = mk();
  pl.hands = 'right';
  pl.load(song, defaultRoles(song));
  pl.play();
  run(pl, 3);
  assert.equal(pl.groups[pl.gi].notes.length, 3);
  pl.noteOn(60); pl.noteOn(64);
  run(pl, 0.3);
  assert.equal(pl.waiting, true, 'ancora in attesa con due note su tre');
  pl.noteOn(67);
  run(pl, 0.3);
  assert.ok(pl.time > 0.2, 'accordo completo: riparte');
  console.log('ok  accordi');
}

// 3. Scorrimento: note a tempo = giuste, note non suonate = mancate.
{
  const song = buildBuiltin('builtin:scala');
  const pl = mk();
  pl.hands = 'both';
  pl.mode = 'flow';
  pl.load(song, defaultRoles(song));
  pl.play();
  run(pl, 2 - 0.05); // 50 ms prima della prima nota
  assert.equal(pl.noteOn(60), 'ok');
  assert.equal(pl.noteOn(48), 'ok');
  run(pl, 1.5);
  assert.ok(pl.misses >= 2, `le note non suonate risultano mancate (${pl.misses})`);
  console.log('ok  scorrimento', pl.stats());
}

// 4. Velocità al 50%: dopo 1 s reale il brano è avanzato di 0,5 s.
{
  const song = buildBuiltin('builtin:ode');
  const pl = mk();
  pl.mode = 'flow';
  pl.load(song, defaultRoles(song));
  pl.setSpeed(0.5);
  pl.play();
  run(pl, 1);
  assert.ok(Math.abs(pl.time - (LEAD_IN + 0.5)) < 0.02, `tempo ${pl.time}`);
  console.log('ok  velocità');
}

// 5. Parser MIDI: file con due tracce, cambio di tempo, running status, note fuori estensione.
{
  const vlq = (n) => { const out = [n & 0x7f]; while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80); return out; };
  const trk = (events) => { const body = events.flat(); return [0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body]; };
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 0x01, 0xe0]; // formato 1, 2 tracce, 480 tick
  const name = (s) => [0, 0xff, 0x03, s.length, ...[...s].map((c) => c.charCodeAt(0))];
  const t1 = trk([
    name('Destra'),
    [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20],          // 120 bpm
    [0, 0x90, 72, 100], [...vlq(480), 72, 0],     // running status, note-off via velocity 0
    [0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40],          // 60 bpm da qui
    [0, 0x90, 100, 90], [...vlq(480), 0x80, 100, 0], // nota 100 > Do6: va spostata di ottava
    [0, 0xff, 0x2f, 0],
  ]);
  const t2 = trk([name('Sinistra'), [0, 0x90, 48, 80], [...vlq(960), 0x80, 48, 0], [0, 0xff, 0x2f, 0]]);
  const buf = new Uint8Array([...header, ...t1, ...t2]).buffer;
  const midi = parseMidi(buf);
  assert.equal(midi.tracks.length, 2);
  assert.equal(midi.tracks[0].name, 'Destra');
  assert.equal(midi.tickToSec(480), 0.5);
  assert.equal(midi.tickToSec(960), 1.5);
  const song = songFromMidi(midi, 'prova', 'x');
  assert.deepEqual(defaultRoles(song), ['right', 'left']);
  const hi = song.parts[0].notes[1];
  assert.equal(hi.pitch, 88);
  assert.ok(hi.pitch >= KEY_LOW && hi.pitch <= KEY_HIGH);
  assert.equal(song.folded, 1);
  assert.equal(hi.start, 0.5);
  assert.equal(hi.end, 1.5);
  assert.equal(song.parts[1].notes[0].end, 1.5);
  console.log('ok  parser MIDI');
}

console.log('Tutti i test superati');
