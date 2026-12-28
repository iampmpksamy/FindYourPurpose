// ─────────────────────────────────────────────────────────────────────────────
// client/audio/Soundscape.js
// Music and nature, made live in the browser: no audio files.
//
// The music is improvised on two Carnatic scales over a tambura-like drone:
// Mohanam by day, Hindolam by night. It follows where the player is.
// ─────────────────────────────────────────────────────────────────────────────

import { getSetting, onSettingChange } from '../settings.js';

const SA = 130.81; // tonic, C3
const MOHANAM  = [0, 2, 4, 7, 9];   // bright, open
const HINDOLAM = [0, 3, 5, 8, 10];  // deep, still
const BEAT = 0.78; // seconds

const hz = (semitones) => SA * 2 ** (semitones / 12);

export class Soundscape {
  constructor() {
    this._ctx = null;
    this._step = 0;
    this._note = 7;      // position on the scale, walks up and down
    this._place = { night: 0, village: 0, forest: 0, water: 0, height: 0 };
    onSettingChange((key) => { if (key === 'music' || key === 'sound') this._applyVolumes(); });
  }

  /** Browsers only allow sound after a click or key press; call this from one */
  start() {
    if (this._ctx) { this._ctx.resume(); return; }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const ctx = this._ctx = new Context();

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.connect(ctx.destination);
    this._music  = this._gain(0, limiter);
    this._duck   = this._gain(1, this._music); // lowered while someone speaks
    this._nature = this._gain(0, limiter);

    // Room
    this._reverb = ctx.createConvolver();
    this._reverb.buffer = this._impulse(3.6);
    this._reverb.connect(this._gain(0.55, this._duck));

    this._buildNoise();
    this._buildDrone();
    this._applyVolumes();

    this._nextBeat = ctx.currentTime + 1;
    this._timer = setInterval(() => this._schedule(), 120);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ctx.suspend(); else ctx.resume();
    });
  }

  /** @param {{night, village, forest, water, height}} place  each 0–1, called every frame */
  update(place) { this._place = place; }

  setSpeaking(on) {
    this._duck?.gain.setTargetAtTime(on ? 0.4 : 1, this._ctx.currentTime, on ? 0.15 : 0.8);
  }

  footstep(running) {
    if (!this._ctx || this._ctx.state !== 'running') return;
    const now = this._ctx.currentTime;
    const { village, height } = this._place;
    const stone = Math.max(village, height);
    this._burst(now, { type: 'bandpass', frequency: 420 + stone * 900 + Math.random() * 160, q: 0.9, volume: (running ? 0.16 : 0.1), length: 0.09 });
  }

  // ── Setup ───────────────────────────────────────────────────────────────────

  _gain(value, target) {
    const g = this._ctx.createGain();
    g.gain.value = value;
    if (target) g.connect(target);
    return g;
  }

  _applyVolumes() {
    if (!this._ctx) return;
    const now = this._ctx.currentTime;
    this._music.gain.setTargetAtTime(getSetting('music') ** 1.6 * 2.4, now, 0.4);
    this._nature.gain.setTargetAtTime(getSetting('sound') ** 1.6 * 3.5, now, 0.4);
  }

  _impulse(seconds) {
    const { sampleRate } = this._ctx;
    const buffer = this._ctx.createBuffer(2, sampleRate * seconds, sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
    }
    return buffer;
  }

  _buildNoise() {
    const ctx = this._ctx;
    this._noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = this._noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const bed = (type, frequency, q) => {
      const source = ctx.createBufferSource();
      source.buffer = this._noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      Object.assign(filter, { type });
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = this._gain(0, this._nature);
      source.connect(filter).connect(gain);
      source.start(0, Math.random() * 3);
      return { filter, gain };
    };
    this._wind  = bed('lowpass', 380, 0.4);
    this._leaves = bed('bandpass', 2600, 0.5);
    this._water = bed('bandpass', 700, 0.7);
  }

  _buildDrone() {
    const ctx = this._ctx;
    this._drone = this._gain(0.05, this._duck);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    filter.connect(this._drone);
    filter.connect(this._gain(0.5, this._reverb));
    for (const [semitone, level] of [[-12, 1], [0, 0.55], [-12.04, 0.7], [12.03, 0.16]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = hz(semitone);
      osc.connect(this._gain(level * 0.35, filter));
      osc.start();
    }
    const sway = ctx.createOscillator(); // the slow shimmer of a tambura
    sway.frequency.value = 0.11;
    const depth = this._gain(190, null);
    sway.connect(depth);
    depth.connect(filter.frequency);
    sway.start();
  }

  // ── Music ───────────────────────────────────────────────────────────────────

  _schedule() {
    const ctx = this._ctx;
    if (ctx.state !== 'running') return;
    if (this._nextBeat < ctx.currentTime) this._nextBeat = ctx.currentTime + 0.1; // after a pause
    while (this._nextBeat < ctx.currentTime + 0.5) {
      this._beat(this._nextBeat, this._step++);
      this._nextBeat += BEAT / 2;
    }
    this._natureTick();
  }

  _scale() { return this._place.night > 0.5 ? HINDOLAM : MOHANAM; }

  _pitch(index, scale = this._scale()) {
    const octave = Math.floor(index / 5);
    return hz(scale[index - octave * 5] + octave * 12);
  }

  /** Called on every half beat */
  _beat(when, step) {
    const { village, night, height } = this._place;
    const bar = step % 32;

    // Slow chords, one every two bars
    if (bar % 16 === 0) {
      const root = [0, 3, 1, 4][Math.floor(step / 16) % 4];
      for (const k of [0, 2, 4]) this._pad(when, this._pitch(root + k), BEAT * 8.5);
    }
    if (bar === 0) this._pluck(when, hz(-12), 0.3, 5);

    // Melody: a walk along the scale, with rests that leave room to think
    const busy = 0.3 + village * 0.22 - night * 0.08;
    const strong = step % 4 === 0;
    if (Math.random() < busy * (strong ? 1.5 : 0.75) && bar < 28) {
      this._note += [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)];
      this._note = Math.max(4, Math.min(12 + Math.round(height * 3), this._note));
      const at = when + Math.random() * 0.02;
      this._pluck(at, this._pitch(this._note), strong ? 0.26 : 0.17, 2.6);
      if (Math.random() < 0.16) this._pluck(at + BEAT / 4, this._pitch(this._note + 1), 0.11, 2);
    }

    // A soft hand drum in the village, an eight-count: thom . ta ki . ta thom .
    if (village > 0.05) {
      const stroke = 'T.tk.tT.'[step % 8];
      if (stroke === 'T') this._drum(when, 88, 0.5 * village, 0.32);
      if (stroke === 't') this._drum(when, 230, 0.17 * village, 0.12);
      if (stroke === 'k') this._drum(when, 300, 0.11 * village, 0.08);
    }
  }

  /** A plucked string, somewhere between a veena and a harp */
  _pluck(when, frequency, volume, length) {
    const ctx = this._ctx;
    const out = this._gain(0, this._duck);
    out.connect(this._gain(0.7, this._reverb));
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(volume, when + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0005, when + length);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(9000, frequency * 9), when);
    filter.frequency.exponentialRampToValueAtTime(frequency * 1.6, when + length * 0.5);
    filter.connect(out);
    for (const [type, ratio, level] of [['triangle', 1, 0.8], ['sawtooth', 1.002, 0.16], ['sine', 2, 0.22]]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency * ratio * 1.012, when); // settles into pitch, like a finger on a fret
      osc.frequency.exponentialRampToValueAtTime(frequency * ratio, when + 0.07);
      osc.connect(this._gain(level, filter));
      osc.start(when);
      osc.stop(when + length);
    }
  }

  _pad(when, frequency, length) {
    const ctx = this._ctx;
    const out = this._gain(0, this._reverb);
    out.connect(this._gain(0.5, this._duck));
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(0.055, when + length * 0.4);
    out.gain.linearRampToValueAtTime(0, when + length);
    for (const detune of [-5, 5]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = frequency;
      osc.detune.value = detune;
      osc.connect(out);
      osc.start(when);
      osc.stop(when + length);
    }
  }

  _drum(when, frequency, volume, length) {
    const osc = this._ctx.createOscillator();
    const out = this._gain(0, this._duck);
    out.connect(this._gain(0.25, this._reverb));
    osc.frequency.setValueAtTime(frequency * 1.5, when);
    osc.frequency.exponentialRampToValueAtTime(frequency, when + 0.05);
    out.gain.setValueAtTime(volume, when);
    out.gain.exponentialRampToValueAtTime(0.0005, when + length);
    osc.connect(out);
    osc.start(when);
    osc.stop(when + length);
  }

  // ── Nature ──────────────────────────────────────────────────────────────────

  _burst(when, { type, frequency, q, volume, length }) {
    const source = this._ctx.createBufferSource();
    source.buffer = this._noise;
    const filter = this._ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const out = this._gain(0, this._nature);
    out.gain.setValueAtTime(volume, when);
    out.gain.exponentialRampToValueAtTime(0.0005, when + length);
    source.connect(filter).connect(out);
    source.start(when, Math.random() * 3, length + 0.02);
  }

  _natureTick() {
    const now = this._ctx.currentTime;
    const { night, forest, water, height } = this._place;
    const gust = 0.6 + 0.4 * Math.sin(now * 0.23) * Math.sin(now * 0.081 + 1);
    this._wind.gain.gain.setTargetAtTime((0.05 + height * 0.16) * gust, now, 0.6);
    this._wind.filter.frequency.setTargetAtTime(300 + gust * 260 + height * 300, now, 0.8);
    this._leaves.gain.gain.setTargetAtTime(0.004 + forest * 0.022 * gust, now, 0.6);
    this._water.gain.gain.setTargetAtTime(water * 0.05 * (0.7 + 0.3 * Math.sin(now * 1.1)), now, 0.4);

    // Called about eight times a second
    if (night < 0.5 && Math.random() < 0.012 + forest * 0.02) this._bird(now + 0.05);
    if (night > 0.4 && Math.random() < 0.09) this._cricket(now + 0.05);
  }

  _chirp(when, from, to, volume, length, pan) {
    const osc = this._ctx.createOscillator();
    const out = this._gain(0, null);
    const side = this._ctx.createStereoPanner();
    side.pan.value = pan;
    out.connect(side).connect(this._nature);
    osc.frequency.setValueAtTime(from, when);
    osc.frequency.exponentialRampToValueAtTime(to, when + length);
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(volume, when + length * 0.25);
    out.gain.linearRampToValueAtTime(0, when + length);
    osc.connect(out);
    osc.start(when);
    osc.stop(when + length);
  }

  _bird(when) {
    const base = 2100 + Math.random() * 1700, pan = Math.random() * 1.6 - 0.8;
    const count = 2 + Math.floor(Math.random() * 5), rise = Math.random() < 0.5 ? 1.25 : 0.8;
    for (let i = 0; i < count; i++) this._chirp(when + i * 0.13, base * (1 + (i % 2) * 0.12), base * rise, 0.022, 0.09, pan);
  }

  _cricket(when) {
    const base = 4100 + Math.random() * 500, pan = Math.random() * 1.8 - 0.9;
    for (let i = 0; i < 4; i++) this._chirp(when + i * 0.045, base, base * 0.99, 0.009, 0.03, pan);
  }
}
