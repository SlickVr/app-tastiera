import { parseMidi } from './midifile.js';
import { BUILTIN_SONGS, buildBuiltin, songFromMidi, defaultRoles, ROLE_LABELS } from './song.js';
import { Player, LEAD_IN } from './player.js';
import { Renderer, noteName } from './renderer.js';
import { MidiIO } from './midi-io.js';
import { Synth } from './synth.js';
import * as store from './storage.js';
import { buildBackup, parseBackup, backupFileName } from './backup.js';

const $ = (id) => document.getElementById(id);

// ---- Impostazioni persistenti ---------------------------------------------------
const SETTINGS_KEY = 'tastiera.settings';
const settings = Object.assign(
  { mode: 'wait', hands: 'both', speed: 100, output: 'auto', names: true, lastSong: 'builtin:scala' },
  JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'),
);
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const rolesKey = (id) => `tastiera.roles.${id}`;

// ---- Componenti --------------------------------------------------------------------
const synth = new Synth();
const midi = new MidiIO();
const renderer = new Renderer($('canvas'));
const held = new Map(); // nota -> 'ok' | 'wrong' | 'free'

const outputMode = () => {
  const auto = midi.hasOutput() ? 'midi' : 'synth';
  if (settings.output === 'auto') return auto;
  // In ascolto il brano deve sentirsi anche con l'accompagnamento spento o la tastiera scollegata.
  if (player.mode === 'listen' && settings.output !== 'synth') return auto;
  return settings.output;
};

const player = new Player({
  autoOn: (p, vel) => {
    const m = outputMode();
    if (m === 'midi') midi.noteOn(p, vel);
    else if (m === 'synth') synth.noteOn(p, vel);
  },
  autoOff: (p) => { midi.noteOff(p); synth.noteOff(p); },
  onEnd: showResults,
});
player.mode = settings.mode;
player.hands = settings.hands;
player.speed = settings.speed / 100;

let song = null;
let roles = [];

// ---- Input dell'utente -------------------------------------------------------------
function userNoteOn(pitch, vel, fromDevice) {
  held.set(pitch, player.noteOn(pitch));
  // La tastiera fisica suona da sé; i tasti a schermo e la tastiera del PC no.
  if (!fromDevice) synth.noteOn(pitch, vel);
}
function userNoteOff(pitch, fromDevice) {
  held.delete(pitch);
  if (!fromDevice) synth.noteOff(pitch);
}

midi.onNoteOn = (p, v) => userNoteOn(p, v, true);
midi.onNoteOff = (p) => userNoteOff(p, true);
midi.onChange = updateMidiStatus;

// Tasti a schermo (touch e mouse, multi-tocco).
const pointers = new Map();
const canvas = $('canvas');
const pitchAt = (e) => { const r = canvas.getBoundingClientRect(); return renderer.hitTest(e.clientX - r.left, e.clientY - r.top); };
canvas.addEventListener('pointerdown', (e) => {
  const p = pitchAt(e);
  if (p == null) return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, p);
  userNoteOn(p, 90, false);
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const p = pitchAt(e);
  const old = pointers.get(e.pointerId);
  if (p === old) return;
  userNoteOff(old, false);
  if (p == null) { pointers.delete(e.pointerId); return; }
  pointers.set(e.pointerId, p);
  userNoteOn(p, 90, false);
});
const endPointer = (e) => {
  if (!pointers.has(e.pointerId)) return;
  userNoteOff(pointers.get(e.pointerId), false);
  pointers.delete(e.pointerId);
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// Tastiera del computer, per provare senza strumento: A W S E D F T G Y H U J K = Do4…Do5,
// Z / X spostano di un'ottava.
const PC_KEYS = 'awsedftgyhujk';
let pcOctave = 0;
const pcDown = new Map();
window.addEventListener('keydown', (e) => {
  if (e.target.closest('dialog, select, input')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { pcOctave = Math.max(-2, pcOctave - 1); return; }
  if (k === 'x') { pcOctave = Math.min(2, pcOctave + 1); return; }
  const i = PC_KEYS.indexOf(k);
  if (i < 0 || pcDown.has(k)) return;
  const p = 60 + i + 12 * pcOctave;
  pcDown.set(k, p);
  userNoteOn(p, 90, false);
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (!pcDown.has(k)) return;
  userNoteOff(pcDown.get(k), false);
  pcDown.delete(k);
});

// ---- Brani -------------------------------------------------------------------------
async function refreshSongList(selectId) {
  const sel = $('songSelect');
  const user = await store.listSongs().catch(() => []);
  sel.innerHTML = '';
  const addGroup = (label, items) => {
    if (!items.length) return;
    const g = document.createElement('optgroup');
    g.label = label;
    for (const s of items) g.append(new Option(s.title, s.id));
    sel.append(g);
  };
  addGroup('Brani inclusi', BUILTIN_SONGS);
  addGroup('I tuoi brani', user);
  sel.value = selectId;
  if (sel.value !== selectId) sel.value = BUILTIN_SONGS[0].id;
}

async function loadSong(id) {
  try {
    if (id.startsWith('builtin:')) {
      song = buildBuiltin(id);
    } else {
      const rec = await store.getSong(id);
      if (!rec) throw new Error('Brano non trovato');
      song = songFromMidi(parseMidi(rec.data), rec.title, id);
    }
  } catch (err) {
    flash(`Impossibile aprire il brano: ${err.message}`);
    if (id !== BUILTIN_SONGS[0].id) return loadSong(BUILTIN_SONGS[0].id);
    return;
  }
  const saved = JSON.parse(localStorage.getItem(rolesKey(id)) || 'null');
  roles = saved && saved.length === song.parts.length ? saved : defaultRoles(song);
  settings.lastSong = id;
  saveSettings();
  $('songSelect').value = id;
  player.pause();
  player.load(song, roles);
  updatePlayButton();
  renderParts();
  if (song.folded) flash(`${song.folded} note fuori dall'estensione della tastiera sono state spostate di ottava`);
}

$('songSelect').addEventListener('change', (e) => loadSong(e.target.value));
$('btnLoad').addEventListener('click', () => $('addSong').showModal());
$('btnPickFile').addEventListener('click', () => { $('addSong').close(); $('fileInput').click(); });
$('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = await file.arrayBuffer();
    const title = file.name.replace(/\.(mid|midi)$/i, '');
    songFromMidi(parseMidi(data), title, 'check'); // verifica prima di salvare
    const id = `user:${Date.now()}`;
    await store.putSong({ id, title, data, added: Date.now() });
    persistence = await store.requestPersistence();
    await refreshSongList(id);
    await loadSong(id);
  } catch (err) {
    flash(`File non valido: ${err.message}`);
  }
});

// ---- Schermo intero ------------------------------------------------------------
// Il manifest chiede già "fullscreen" all'app installata; questo copre anche l'apertura da
// una scheda di Chrome. Il browser lo concede solo in risposta a un tocco dell'utente.
const isTouch = matchMedia('(pointer: coarse)').matches;
const inFullscreen = () => !!document.fullscreenElement || matchMedia('(display-mode: fullscreen)').matches;
async function enterFullscreen() {
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Su Android il blocco dell'orientamento funziona solo a schermo intero.
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape').catch(() => {});
  } catch { /* rifiutato dal browser: si resta come si è */ }
}
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else enterFullscreen();
}
const paintFullscreen = () => {
  const on = !!document.fullscreenElement;
  $('btnFullscreen').title = on ? 'Esci dallo schermo intero' : 'Schermo intero';
  $('btnFullscreen').setAttribute('aria-label', $('btnFullscreen').title);
  $('btnFullscreen').classList.toggle('on', on);
};
$('btnFullscreen').addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', paintFullscreen);
if (!document.documentElement.requestFullscreen) $('btnFullscreen').hidden = true;

// ---- Comandi ---------------------------------------------------------------------
function togglePlay() {
  if (isTouch && !player.playing && !inFullscreen()) enterFullscreen();
  synth.ensure(); // l'audio va sbloccato da un gesto dell'utente
  if (player.playing) { player.pause(); releaseWakeLock(); }
  else { player.play(); requestWakeLock(); }
  updatePlayButton();
}
function updatePlayButton() {
  $('btnPlay').textContent = player.playing ? '❚❚' : '▶';
  $('btnPlay').setAttribute('aria-label', player.playing ? 'Pausa' : 'Avvia');
}
$('btnPlay').addEventListener('click', togglePlay);
$('btnRestart').addEventListener('click', () => { player.seek(LEAD_IN); });

function setupSeg(id, key, apply) {
  const seg = $(id);
  const paint = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === settings[key]));
  seg.addEventListener('click', (e) => {
    const v = e.target.dataset && e.target.dataset.v;
    if (!v) return;
    settings[key] = v;
    saveSettings();
    paint();
    apply(v);
  });
  paint();
}
// In ascolto suonano sempre entrambe le mani: la scelta della mano non ha effetto.
const paintHands = () => $('handSeg').querySelectorAll('button').forEach((b) => { b.disabled = player.mode === 'listen'; });
setupSeg('modeSeg', 'mode', (v) => { player.setMode(v); paintHands(); });
paintHands();
setupSeg('handSeg', 'hands', (v) => player.setHands(v));

const speed = $('speed');
speed.value = settings.speed;
const paintSpeed = () => { $('speedOut').textContent = `${speed.value}%`; };
speed.addEventListener('input', () => {
  settings.speed = Number(speed.value);
  player.setSpeed(settings.speed / 100);
  paintSpeed();
  saveSettings();
});
paintSpeed();

const progress = $('progress');
let dragging = false;
progress.addEventListener('pointerdown', () => { dragging = true; });
progress.addEventListener('input', () => {
  player.seek(LEAD_IN + (Number(progress.value) / 1000) * (player.duration - LEAD_IN));
});
progress.addEventListener('change', () => { dragging = false; });

// ---- Impostazioni ----------------------------------------------------------------
$('btnSettings').addEventListener('click', () => {
  renderParts();
  libraryMsg('');
  renderLibrary();
  $('settings').showModal();
});
$('outputSelect').value = settings.output;
$('outputSelect').addEventListener('change', (e) => {
  player.stopAuto();
  midi.allOff();
  synth.allOff();
  settings.output = e.target.value;
  saveSettings();
});
$('namesCheck').checked = settings.names;
$('namesCheck').addEventListener('change', (e) => { settings.names = e.target.checked; saveSettings(); });
$('btnMidiRetry').addEventListener('click', () => midi.init());

function renderParts() {
  const list = $('partsList');
  list.innerHTML = '';
  if (!song) return;
  song.parts.forEach((part, i) => {
    const row = document.createElement('div');
    row.className = 'part';
    const label = document.createElement('span');
    label.textContent = part.name;
    const small = document.createElement('small');
    small.textContent = ` · ${part.notes.length} note${part.drums ? ' · batteria' : ''}`;
    label.append(small);
    const sel = document.createElement('select');
    for (const [v, text] of Object.entries(ROLE_LABELS)) sel.append(new Option(text, v));
    sel.value = roles[i];
    sel.addEventListener('change', () => {
      roles[i] = sel.value;
      localStorage.setItem(rolesKey(song.id), JSON.stringify(roles));
      player.setRoles(roles);
    });
    row.append(label, sel);
    list.append(row);
  });
  $('btnDeleteSong').hidden = !song.id.startsWith('user:');
}

$('btnDeleteSong').addEventListener('click', async () => {
  if (!song || !confirm(`Eliminare "${song.title}" da questo dispositivo?`)) return;
  await store.deleteSong(song.id);
  localStorage.removeItem(rolesKey(song.id));
  $('settings').close();
  await refreshSongList(BUILTIN_SONGS[0].id);
  await loadSong(BUILTIN_SONGS[0].id);
});

// ---- Backup dei brani ----------------------------------------------------------
let persistence = null; // true / false / null (non supportata)

async function renderLibrary() {
  const songs = await store.listSongs().catch(() => []);
  const count = songs.length === 1 ? '1 brano caricato' : `${songs.length} brani caricati`;
  const safe = {
    true: 'Memoria protetta: Chrome non cancella i brani per liberare spazio.',
    false: 'Memoria non protetta: Chrome potrebbe cancellare i brani se il dispositivo resta senza spazio. Tieni un backup.',
    null: 'Questo browser non garantisce la conservazione dei brani. Tieni un backup.',
  }[String(persistence)];
  $('libraryInfo').textContent = `${count} su questo dispositivo. ${safe}`;
  $('btnExport').disabled = songs.length === 0;
}

function libraryMsg(text, isError = false) {
  const el = $('libraryMsg');
  el.textContent = text;
  el.classList.toggle('error', isError);
  el.hidden = !text;
}

$('btnExport').addEventListener('click', async () => {
  try {
    const songs = await store.getAllSongs();
    if (!songs.length) return libraryMsg('Non ci sono brani da esportare.');
    const roles = {};
    for (const s of songs) {
      const r = localStorage.getItem(rolesKey(s.id));
      if (r) roles[s.id] = JSON.parse(r);
    }
    const blob = new Blob([JSON.stringify(buildBackup(songs, roles))], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFileName();
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    libraryMsg(`Backup di ${songs.length} ${songs.length === 1 ? 'brano' : 'brani'} salvato in Download come ${a.download}.`);
  } catch (err) {
    libraryMsg(`Esportazione non riuscita: ${err.message}`, true);
  }
});

$('btnImport').addEventListener('click', () => $('importInput').click());
$('importInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const incoming = parseBackup(await file.text());
    const existing = new Set((await store.listSongs()).map((s) => s.id));
    let added = 0, skipped = 0, invalid = 0;
    for (const s of incoming) {
      if (existing.has(s.id)) { skipped++; continue; }
      try { songFromMidi(parseMidi(s.data), s.title, s.id); } catch { invalid++; continue; }
      await store.putSong({ id: s.id, title: s.title, added: s.added, data: s.data });
      if (s.roles) localStorage.setItem(rolesKey(s.id), JSON.stringify(s.roles));
      added++;
    }
    persistence = await store.requestPersistence();
    await refreshSongList(song ? song.id : BUILTIN_SONGS[0].id);
    await renderLibrary();
    const parts = [added === 0 ? 'Nessun brano nuovo' : added === 1 ? 'Importato 1 brano' : `Importati ${added} brani`];
    if (skipped) parts.push(skipped === 1 ? '1 era già presente' : `${skipped} erano già presenti`);
    if (invalid) parts.push(invalid === 1 ? '1 non leggibile' : `${invalid} non leggibili`);
    libraryMsg(`${parts.join(', ')}.`);
  } catch (err) {
    libraryMsg(`Importazione non riuscita: ${err.message}.`, true);
  }
});

function updateMidiStatus() {
  const el = $('midiStatus');
  el.textContent = midi.label();
  el.classList.toggle('on', midi.hasInput());
  const help = {
    denied: 'Consenti i dispositivi MIDI nelle impostazioni del sito (lucchetto accanto all\'indirizzo), poi premi Riprova.',
    unsupported: 'Apri l\'app con Chrome: questo browser non gestisce il MIDI.',
    insecure: 'Apri l\'app dall\'indirizzo HTTPS (o da localhost): su HTTP il MIDI è bloccato.',
  }[midi.status] || 'Collega la tastiera con il cavo USB alla presa USB TO HOST e accendila.';
  $('midiDetail').textContent = midi.hasInput()
    ? `Collegata: ${midi.label()}${midi.hasOutput() ? ' (riceve anche l\'accompagnamento sul canale 2)' : ''}`
    : `${midi.label()}. ${help}`;
}

// ---- Risultati e messaggi --------------------------------------------------------
function showResults(s) {
  releaseWakeLock();
  updatePlayButton();
  if (player.mode === 'listen') return; // in ascolto non c'è un punteggio da mostrare
  $('resultsBody').innerHTML = `
    <div class="result-big">${s.accuracy}%</div>
    <div class="result-row">
      <span>Note giuste <b>${s.hits}</b> / ${s.total}</span>
      ${settings.mode === 'flow' ? `<span>Mancate <b>${s.misses}</b></span>` : ''}
      <span>Tasti sbagliati <b>${s.wrong}</b></span>
    </div>`;
  $('results').showModal();
}
$('results').addEventListener('close', () => {
  if ($('results').returnValue === 'again') { player.seek(LEAD_IN); togglePlay(); }
});

let flashTimer = 0;
let flashText = '';
function flash(text) {
  flashText = text;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flashText = ''; }, 4500);
}

// Lo schermo del tablet non deve spegnersi mentre si suona.
let wakeLock = null;
async function requestWakeLock() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* non disponibile */ }
}
function releaseWakeLock() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && player.playing) { player.pause(); updatePlayButton(); }
});

// ---- Ciclo di disegno --------------------------------------------------------------
let last = performance.now();
let lastUi = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  player.update(dt);
  renderer.draw({
    time: player.time,
    notes: player.notes,
    held,
    expected: player.expected(),
    autoActive: player.activeAuto(),
    names: settings.names,
    listening: player.mode === 'listen',
  });
  if (now - lastUi > 100) { lastUi = now; updateUi(); }
  requestAnimationFrame(frame);
}

function updateUi() {
  if (!dragging && player.duration > 0) {
    progress.value = Math.round(((player.time - LEAD_IN) / (player.duration - LEAD_IN)) * 1000);
  }
  $('score').hidden = player.mode === 'listen';
  $('score').innerHTML = `<span class="ok">✓ ${player.hits}</span>&nbsp;&nbsp;<span class="ko">✗ ${player.wrong + player.misses}</span>`;
  let text = flashText;
  if (!text && player.playing && player.mode === 'wait' && player.waiting) {
    const names = [...player.expected().keys()].sort((a, b) => a - b).map(noteName);
    text = names.length ? `Suona: ${names.join(' · ')}` : '';
  }
  if (!text && !player.playing && player.time <= LEAD_IN) text = 'Premi ▶ per iniziare';
  const banner = $('banner');
  banner.hidden = !text;
  if (banner.textContent !== text) banner.textContent = text;
}

new ResizeObserver(() => renderer.resize()).observe($('stage'));

// ---- Avvio ---------------------------------------------------------------------------
(async function start() {
  await refreshSongList(settings.lastSong);
  await loadSong($('songSelect').value);
  updateMidiStatus();
  midi.init();
  store.requestPersistence().then((p) => { persistence = p; });
  requestAnimationFrame(frame);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
