// Collegamento alla tastiera via Web MIDI API.
// Input: note suonate (qualsiasi canale). Output: accompagnamento sul canale 2,
// così non interferisce con la voce principale della tastiera (canale 1).

const ACC_CH = 1; // indice 0-based: canale MIDI 2

export class MidiIO {
  constructor() {
    this.access = null;
    this.status = 'init';
    this.inputs = [];
    this.output = null;
    this.programSent = false;
    this.onNoteOn = () => {};
    this.onNoteOff = () => {};
    this.onChange = () => {};
  }

  async init() {
    if (!('requestMIDIAccess' in navigator)) {
      this.status = window.isSecureContext ? 'unsupported' : 'insecure';
      this.onChange();
      return;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.status = 'ready';
      this.access.onstatechange = () => this.bind();
      this.bind();
    } catch (e) {
      this.status = 'denied';
      this.onChange();
    }
  }

  bind() {
    this.inputs = [...this.access.inputs.values()].filter((i) => i.state === 'connected');
    for (const input of this.inputs) input.onmidimessage = (e) => this.handle(e.data);
    const outputs = [...this.access.outputs.values()].filter((o) => o.state === 'connected');
    const names = new Set(this.inputs.map((i) => i.name));
    const out = outputs.find((o) => names.has(o.name)) || outputs[0] || null;
    if (out !== this.output) this.programSent = false;
    this.output = out;
    this.onChange();
  }

  handle(d) {
    const type = d[0] & 0xf0;
    if (type === 0x90 && d[2] > 0) this.onNoteOn(d[1], d[2]);
    else if (type === 0x80 || type === 0x90) this.onNoteOff(d[1]);
    // Clock (0xF8) e active sensing (0xFE), che la PSR invia di continuo, sono ignorati.
  }

  hasInput() { return this.inputs.length > 0; }
  hasOutput() { return !!this.output; }

  noteOn(pitch, vel = 90) {
    if (!this.output) return;
    if (!this.programSent) {
      this.output.send([0xc0 | ACC_CH, 0]); // voce 1: pianoforte
      this.programSent = true;
    }
    this.output.send([0x90 | ACC_CH, pitch, vel]);
  }

  noteOff(pitch) {
    if (this.output) this.output.send([0x80 | ACC_CH, pitch, 0]);
  }

  allOff() {
    if (this.output) this.output.send([0xb0 | ACC_CH, 123, 0]);
  }

  label() {
    switch (this.status) {
      case 'init': return 'Ricerca tastiera…';
      case 'unsupported': return 'MIDI non supportato: usa Chrome';
      case 'insecure': return 'MIDI richiede HTTPS o localhost';
      case 'denied': return 'Permesso MIDI negato';
      default:
        return this.inputs.length ? this.inputs.map((i) => i.name).join(', ') : 'Nessuna tastiera collegata';
    }
  }
}
