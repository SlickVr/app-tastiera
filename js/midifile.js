// Parser minimale di file MIDI standard (SMF formato 0 e 1).
// Restituisce le note di ogni traccia in tick, più una funzione tickToSec
// che tiene conto di tutti i cambi di tempo.

export function parseMidi(buffer) {
  const d = new DataView(buffer);
  let p = 0;
  const u8 = () => d.getUint8(p++);
  const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
  const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
  const vlq = () => { let v = 0, b; do { b = u8(); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
  const text = (len) => new TextDecoder('latin1').decode(new Uint8Array(buffer, p, len)).trim();

  if (d.byteLength < 14 || str(4) !== 'MThd') throw new Error('Non è un file MIDI valido');
  const hlen = u32();
  const format = u16();
  const ntrks = u16();
  const division = u16();
  p = 8 + hlen;
  if (division & 0x8000) throw new Error('File MIDI con tempo SMPTE: non supportato');

  const tempos = [];
  const tracks = [];

  for (let t = 0; t < ntrks && p + 8 <= d.byteLength; t++) {
    const id = str(4);
    const len = u32();
    const end = Math.min(p + len, d.byteLength);
    if (id !== 'MTrk') { p = end; continue; }

    let tick = 0, status = 0, name = '';
    const open = new Map(); // ch*128+pitch -> [{tick, vel}]
    const notes = [];
    const close = (ch, pitch, endTick) => {
      const stack = open.get(ch * 128 + pitch);
      if (!stack || !stack.length) return;
      const on = stack.shift();
      if (endTick > on.tick) notes.push({ ch, pitch, startTick: on.tick, endTick, vel: on.vel });
    };

    while (p < end) {
      tick += vlq();
      let b = u8();
      if (b === 0xff) {
        const type = u8();
        const l = vlq();
        if (type === 0x51 && l === 3) {
          tempos.push({ tick, us: (d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2) });
        } else if (type === 0x03 && !name) {
          name = text(l);
        }
        p += l;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) { p += vlq(); continue; }
      if (b < 0x80) {
        if (!status) continue; // dato senza status: file corrotto, salto il byte
        b = status; p--;       // running status
      } else {
        status = b;
      }
      const hi = b & 0xf0, ch = b & 0x0f;
      if (hi === 0xc0 || hi === 0xd0) { u8(); continue; }
      const a = u8(), v = u8();
      if (hi === 0x90 && v > 0) {
        const k = ch * 128 + a;
        if (!open.has(k)) open.set(k, []);
        open.get(k).push({ tick, vel: v });
      } else if (hi === 0x80 || hi === 0x90) {
        close(ch, a, tick);
      }
    }
    // Note rimaste aperte: le chiudo a fine traccia.
    for (const [k, stack] of open) while (stack.length) close(Math.floor(k / 128), k % 128, tick);
    tracks.push({ name, notes });
    p = end;
  }

  // Mappa del tempo: segmenti a tempo costante.
  tempos.sort((a, b) => a.tick - b.tick);
  const segs = [{ tick: 0, sec: 0, us: 500000 }];
  for (const t of tempos) {
    const last = segs[segs.length - 1];
    if (t.tick === last.tick) { last.us = t.us; continue; }
    segs.push({ tick: t.tick, sec: last.sec + ((t.tick - last.tick) * last.us) / 1e6 / division, us: t.us });
  }
  const tickToSec = (tick) => {
    let lo = 0, hi = segs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (segs[mid].tick <= tick) lo = mid; else hi = mid - 1; }
    const s = segs[lo];
    return s.sec + ((tick - s.tick) * s.us) / 1e6 / division;
  };

  return { format, division, tracks, tickToSec };
}
