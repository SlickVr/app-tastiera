// Disegno su canvas: note che scendono e tastiera di 61 tasti.
import { KEY_LOW, KEY_HIGH } from './song.js';

const NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
export const noteName = (p) => NAMES[p % 12];
export const isBlack = (p) => [1, 3, 6, 8, 10].includes(p % 12);

const COLORS = {
  bg: '#12141a',
  lane: 'rgba(255,255,255,0.05)',
  laneC: 'rgba(255,255,255,0.10)',
  right: '#4f9dff',
  left: '#ff9f43',
  acc: 'rgba(150,155,175,0.35)',
  hit: '#36d17f',
  missed: '#ff5c7a',
  ok: '#36d17f',
  wrong: '#ff5c7a',
  free: '#8fb8ff',
  autoKey: '#c3c8d8',
};

const LOOKAHEAD = 3.2; // secondi di brano visibili sopra la tastiera

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.keys = new Map();
    this.resize();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let whites = 0;
    for (let p = KEY_LOW; p <= KEY_HIGH; p++) if (!isBlack(p)) whites++;
    const ww = this.w / whites;
    this.kbH = Math.min(this.h * 0.26, ww * 6);
    this.kbY = this.h - this.kbH;
    const bw = ww * 0.62;
    let wi = 0;
    this.keys.clear();
    for (let p = KEY_LOW; p <= KEY_HIGH; p++) {
      if (isBlack(p)) {
        this.keys.set(p, { x: wi * ww - bw / 2, w: bw, black: true });
      } else {
        this.keys.set(p, { x: wi * ww, w: ww, black: false });
        wi++;
      }
    }
    this.ww = ww;
  }

  // Tasto sotto il punto (x, y) in pixel CSS, o null.
  hitTest(x, y) {
    if (y < this.kbY) return null;
    const blackH = this.kbH * 0.62;
    if (y < this.kbY + blackH) {
      for (const [p, k] of this.keys) if (k.black && x >= k.x && x <= k.x + k.w) return p;
    }
    for (const [p, k] of this.keys) if (!k.black && x >= k.x && x < k.x + k.w) return p;
    return null;
  }

  draw({ time, notes, held, expected, autoActive, names, listening }) {
    const { ctx, w, kbY } = this;
    const pps = kbY / LOOKAHEAD;

    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, this.h);

    // Corsie: una linea per ogni Do, più marcata, e fra i tasti bianchi.
    for (const [p, k] of this.keys) {
      if (k.black) continue;
      ctx.fillStyle = p % 12 === 0 ? COLORS.laneC : COLORS.lane;
      ctx.fillRect(Math.round(k.x), 0, 1, kbY);
    }

    // Note.
    ctx.font = `600 ${Math.max(10, Math.min(14, this.ww * 0.42))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const n of notes) {
      if (n.end < time - 0.2) continue;
      if (n.start > time + LOOKAHEAD) break;
      const k = this.keys.get(n.pitch);
      if (!k) continue;
      const yBot = kbY - (n.start - time) * pps;
      const yTop = kbY - (n.end - time) * pps;
      const x = k.x + 1.5, nw = k.w - 3;
      const shown = n.practice || (listening && n.role !== 'acc'); // in ascolto si vedono entrambe le mani
      let color;
      if (!shown) color = COLORS.acc;
      else if (n.state === 'hit') color = COLORS.hit;
      else if (n.state === 'missed') color = COLORS.missed;
      else color = COLORS[n.role] || COLORS.right;
      ctx.globalAlpha = n.practice && (n.state === 'missed' || n.state === 'skipped') ? 0.45 : 1;
      ctx.fillStyle = color;
      roundRect(ctx, x, yTop, nw, Math.max(4, yBot - yTop), Math.min(6, nw / 3));
      ctx.fill();
      if (names && shown && yBot - yTop > 22 && nw > 14 && yBot > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillText(noteName(n.pitch).replace('#', '♯'), x + nw / 2, Math.min(yBot, kbY) - 4);
      }
    }
    ctx.globalAlpha = 1;

    // Linea di attacco sopra la tastiera.
    const grad = ctx.createLinearGradient(0, kbY - 10, 0, kbY);
    grad.addColorStop(0, 'rgba(79,157,255,0)');
    grad.addColorStop(1, 'rgba(79,157,255,0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, kbY - 10, w, 10);

    this.drawKeyboard({ held, expected, autoActive, names });
  }

  drawKeyboard({ held, expected, autoActive, names }) {
    const { ctx, kbY, kbH } = this;
    const blackH = kbH * 0.62;
    const fillFor = (p, base) => {
      if (held.has(p)) return COLORS[held.get(p)];
      if (expected.has(p)) return blend(base, COLORS[expected.get(p)] || COLORS.right, 0.7);
      if (autoActive.has(p)) return blend(base, COLORS.autoKey, base === '#ffffff' ? 0.6 : 0.5);
      return base;
    };

    for (const [p, k] of this.keys) {
      if (k.black) continue;
      ctx.fillStyle = fillFor(p, '#ffffff');
      roundRect(ctx, k.x + 0.5, kbY, k.w - 1, kbH, [0, 0, 4, 4]);
      ctx.fill();
      ctx.strokeStyle = '#2a2d36';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (names && p % 12 === 0) {
        ctx.fillStyle = '#6b7080';
        ctx.font = `600 ${Math.max(9, Math.min(13, k.w * 0.38))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('Do', k.x + k.w / 2, kbY + kbH - 6);
      }
      if (p === 60) { // Do centrale
        ctx.fillStyle = '#4f9dff';
        ctx.beginPath();
        ctx.arc(k.x + k.w / 2, kbY + kbH - (names ? 26 : 10), Math.max(2.5, k.w * 0.1), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const [p, k] of this.keys) {
      if (!k.black) continue;
      ctx.fillStyle = fillFor(p, '#1b1d24');
      roundRect(ctx, k.x, kbY, k.w, blackH, [0, 0, 3, 3]);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, kbY, this.w, 3);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function blend(a, b, t) {
  const pa = parse(a), pb = parse(b);
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function parse(c) {
  if (c.startsWith('#')) return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  return c.match(/\d+/g).slice(0, 3).map(Number);
}
