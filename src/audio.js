/* Kinetone — sound engine.
   Everything is synthesised live: 26 voices, a scale mapper,
   a delay + reverb send, and a MediaRecorder tap for loop export. */

const SCALES = [
  { id: 'pent', name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  { id: 'major', name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  { id: 'dorian', name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'insen', name: 'In sen (Japanese)', steps: [0, 1, 5, 7, 10] },
  { id: 'whole', name: 'Whole tone', steps: [0, 2, 4, 6, 8, 10] },
  { id: 'chrom', name: 'Chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
];

const VOICES = [
  ['Anchor', 'kick'], ['Bloom', 'pluck'], ['Crackle', 'hat'], ['Drop', 'bell'],
  ['Echo', 'sweep'], ['Flare', 'chord'], ['Glass', 'glass'], ['Halo', 'pad'],
  ['Impulse', 'blip'], ['Jolt', 'zap'], ['Knock', 'rim'], ['Lift', 'marimba'],
  ['Morse', 'click'], ['Nova', 'snare'], ['Orbit', 'shimmer'], ['Pluck', 'harp'],
  ['Quartz', 'glass'], ['Rush', 'sweep'], ['Spark', 'hat'], ['Tilt', 'tom'],
  ['Ultraviolet', 'sub'], ['Vapor', 'pad'], ['Wave', 'stab'], ['X-ray', 'blip'],
  ['Yield', 'chime'], ['Zap', 'crash']
];

class SoundEngine {
  constructor() {
    this.context = null;
    this.enabled = true;
    this.visualizerMuted = false;
    this.volume = 0.72;
    this.space = 0.30;
    this.scale = SCALES[0];
    this.bpm = 96;
    this.recorder = null;
    this.chunks = [];
  }

  get ready() { return !!this.context; }

  ensure() {
    if (!this.context) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.context = new AC();
      this.buildGraph();
    }
    if (this.context.state === 'suspended' || this.context.state === 'interrupted') {
      this.context.resume().catch(() => {});
    }
    return true;
  }

  /* Same graph, any context — this is what lets us bounce a loop offline
     on browsers with no MediaRecorder (Safari / WebKit). */
  buildGraph() {
      const ac = this.context;

      this.master = ac.createGain();
      this.master.gain.value = this.enabled ? this.masterLevel() : 0.0001;

      this.comp = ac.createDynamicsCompressor();
      this.comp.threshold.value = -16;
      this.comp.knee.value = 20;
      this.comp.ratio.value = 5;
      this.comp.attack.value = 0.004;
      this.comp.release.value = 0.2;

      this.master.connect(this.comp);
      this.outputGate = ac.createGain();
      this.outputGate.gain.value = this.visualizerMuted ? 0 : 1;
      this.comp.connect(this.outputGate);
      this.outputGate.connect(ac.destination);

      if (ac.createMediaStreamDestination) {
        this.tap = ac.createMediaStreamDestination();
        this.comp.connect(this.tap);
      }

      // shared voice bus
      this.bus = ac.createGain();
      this.bus.gain.value = 1;
      this.bus.connect(this.master);

      // fx send: parallel delay + convolution reverb
      this.send = ac.createGain();
      this.send.gain.value = this.space * 0.85;
      this.bus.connect(this.send);

      this.delay = ac.createDelay(1.5);
      this.delay.delayTime.value = this.delayTime();
      this.feedback = ac.createGain();
      this.feedback.gain.value = 0.34;
      this.delayTone = ac.createBiquadFilter();
      this.delayTone.type = 'lowpass';
      this.delayTone.frequency.value = 2600;
      this.delayWet = ac.createGain();
      this.delayWet.gain.value = 0.5;
      this.send.connect(this.delay);
      this.delay.connect(this.delayTone);
      this.delayTone.connect(this.feedback);
      this.feedback.connect(this.delay);
      this.delay.connect(this.delayWet);
      this.delayWet.connect(this.master);

      this.verb = ac.createConvolver();
      this.verb.buffer = this.impulse(2.4, 2.6);
      this.verbWet = ac.createGain();
      this.verbWet.gain.value = 0.85;
      this.send.connect(this.verb);
      this.verb.connect(this.verbWet);
      this.verbWet.connect(this.master);

      this.noiseBuffer = this.noise(2);
  }

  initOffline(context) {
    this.context = context;
    this.offlineMode = true;
    this.buildGraph();
    return this;
  }

  get state() { return this.context ? this.context.state : 'none'; }

  /* iOS only starts an AudioContext inside a real gesture, and suspends it on
     calls, Siri, or backgrounding — call this from every first-touch path. */
  unlock() {
    if (!this.ensure()) return false;
    const ac = this.context;
    if (ac.state !== 'running') ac.resume().catch(() => {});
    if (!this.unlocked) {
      try {
        const buffer = ac.createBuffer(1, 1, ac.sampleRate);
        const source = ac.createBufferSource();
        source.buffer = buffer;
        source.connect(ac.destination);
        source.start(0);
        this.unlocked = true;
      } catch (error) { /* ignore */ }
    }
    return true;
  }

  setVisualizerMuted(muted) {
    this.visualizerMuted = muted;
    if (this.outputGate) {
      const now = this.context.currentTime;
      this.outputGate.gain.cancelScheduledValues(now);
      this.outputGate.gain.setValueAtTime(muted ? 0 : 1, now);
    }
  }

  masterLevel() { return Math.pow(this.volume, 1.4) * 0.72; }
  delayTime() { return Math.min(1.4, (60 / this.bpm) * 0.75); }

  noise(seconds) {
    const ac = this.context;
    const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.12 + white * 0.88;
      data[i] = last;
    }
    return buffer;
  }

  impulse(seconds, decay) {
    const ac = this.context;
    const length = Math.floor(ac.sampleRate * seconds);
    const buffer = ac.createBuffer(2, length, ac.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (1 - t * 0.2);
      }
    }
    return buffer;
  }

  setVolume(value) {
    this.volume = value;
    if (this.master && this.enabled) {
      this.master.gain.setTargetAtTime(this.masterLevel(), this.context.currentTime, 0.03);
    }
  }

  setSpace(value) {
    this.space = value;
    if (this.send) this.send.gain.setTargetAtTime(value * 0.85, this.context.currentTime, 0.05);
  }

  setBpm(bpm) {
    this.bpm = bpm;
    if (this.delay) this.delay.delayTime.setTargetAtTime(this.delayTime(), this.context.currentTime, 0.08);
  }

  setScale(id) {
    this.scale = SCALES.find(s => s.id === id) || SCALES[0];
  }

  frequency(index) {
    const steps = this.scale.steps;
    const octave = Math.min(3, Math.floor(index / steps.length));
    const semitone = steps[index % steps.length] + octave * 12;
    return 130.81 * Math.pow(2, semitone / 12);
  }

  output(pan) {
    const gain = this.context.createGain();
    if (this.context.createStereoPanner) {
      const panner = this.context.createStereoPanner();
      panner.pan.value = Math.max(-0.8, Math.min(0.8, pan || 0));
      gain.connect(panner);
      panner.connect(this.bus);
    } else {
      gain.connect(this.bus);
    }
    return gain;
  }

  env(node, now, peak, attack, decay) {
    const g = node.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0.0001, now);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + attack);
    g.exponentialRampToValueAtTime(0.0001, now + attack + decay);
  }

  tone(type, freq, out, now, duration, peak, attack = 0.006) {
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    this.env(gain, now, peak, attack, duration);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + attack + duration + 0.05);
    return { osc, gain };
  }

  hiss(out, now, duration, peak, type, cutoff, q = 1.2) {
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = 0.8 + Math.random() * 0.5;
    filter.type = type;
    filter.frequency.setValueAtTime(cutoff, now);
    filter.Q.value = q;
    this.env(gain, now, peak, 0.003, duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    source.start(now, Math.random() * 0.5);
    source.stop(now + duration + 0.06);
    return { source, filter, gain };
  }

  filterFor(type, cutoff, q) {
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = cutoff;
    filter.Q.value = q;
    return filter;
  }

  /* ---------------- voices ---------------- */

  kick(now, out, f) {
    const { osc } = this.tone('sine', 160, out, now, 0.42, 0.95, 0.004);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.13);
    this.hiss(out, now, 0.03, 0.16, 'lowpass', 220);
  }

  snare(now, out) {
    this.hiss(out, now, 0.17, 0.34, 'bandpass', 1900, 0.8);
    const { osc } = this.tone('triangle', 190, out, now, 0.11, 0.24);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.1);
  }

  hat(now, out, f, index) {
    const open = index % 2 === 0;
    this.hiss(out, now, open ? 0.16 : 0.045, 0.22, 'highpass', 7200, 1.6);
  }

  crash(now, out) {
    const { filter } = this.hiss(out, now, 1.15, 0.2, 'highpass', 4200, 0.7);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 1.1);
  }

  rim(now, out) {
    this.tone('square', 1750, out, now, 0.035, 0.16);
    this.hiss(out, now, 0.03, 0.14, 'bandpass', 3200, 3);
  }

  tom(now, out, f) {
    const pitch = Math.max(70, f * 0.55);
    const { osc } = this.tone('sine', pitch * 1.7, out, now, 0.32, 0.6);
    osc.frequency.exponentialRampToValueAtTime(pitch, now + 0.18);
    this.hiss(out, now, 0.05, 0.07, 'lowpass', 900);
  }

  click(now, out, f) {
    const { osc } = this.tone('square', f * 3, out, now, 0.05, 0.15);
    osc.frequency.exponentialRampToValueAtTime(Math.max(90, f * 0.6), now + 0.05);
  }

  blip(now, out, f) {
    const { osc } = this.tone('sine', f * 1.5, out, now, 0.14, 0.3);
    osc.frequency.exponentialRampToValueAtTime(f * 3.2, now + 0.12);
  }

  zap(now, out, f) {
    const { osc } = this.tone('sawtooth', f * 4, out, now, 0.18, 0.22);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, f * 0.4), now + 0.17);
    this.hiss(out, now, 0.07, 0.1, 'highpass', 3600);
  }

  pluck(now, out, f) {
    const filter = this.filterFor('lowpass', 4600, 7);
    filter.frequency.setValueAtTime(4600, now);
    filter.frequency.exponentialRampToValueAtTime(480, now + 0.42);
    filter.connect(out);
    const a = this.tone('triangle', f * 2, filter, now, 0.42, 0.36);
    const b = this.tone('square', f * 2.01, filter, now, 0.24, 0.1);
    a.osc.detune.value = -5;
    b.osc.detune.value = 7;
  }

  harp(now, out, f) {
    [1, 2, 3].forEach((ratio, i) => {
      const part = this.tone('sine', f * ratio, out, now, 0.55 - i * 0.13, [0.3, 0.12, 0.05][i], 0.004);
      part.osc.detune.value = i * 4;
    });
  }

  bell(now, out, f) {
    [1, 2.01, 3.98].forEach((ratio, i) => {
      const part = this.tone('sine', f * 1.35 * ratio, out, now, 0.8 - i * 0.12, [0.28, 0.13, 0.05][i]);
      part.osc.detune.value = i * 3;
    });
  }

  chime(now, out, f) {
    [1, 2.76, 5.4].forEach((ratio, i) => {
      this.tone('sine', f * 2 * ratio, out, now, 1.1 - i * 0.25, [0.2, 0.09, 0.04][i], 0.004);
    });
  }

  glass(now, out, f) {
    const filter = this.filterFor('highpass', 400, 0.7);
    filter.connect(out);
    [1, 1.5, 2.5].forEach((ratio, i) => {
      const part = this.tone('triangle', f * 2 * ratio, filter, now, 0.9 - i * 0.2, [0.16, 0.09, 0.05][i], 0.02);
      part.osc.detune.value = [-6, 5, 9][i];
    });
  }

  marimba(now, out, f) {
    const a = this.tone('sine', f * 2, out, now, 0.3, 0.34, 0.003);
    this.tone('sine', f * 8, out, now, 0.08, 0.07, 0.002);
    a.osc.detune.value = -3;
  }

  chord(now, out, f) {
    [1, 1.25, 1.5].forEach((ratio, i) => {
      const part = this.tone(i === 1 ? 'triangle' : 'sine', f * ratio, out, now, 0.72, 0.14, 0.01);
      part.osc.detune.value = [-4, 3, 6][i];
    });
  }

  stab(now, out, f) {
    const filter = this.filterFor('lowpass', 3200, 9);
    filter.frequency.setValueAtTime(3600, now);
    filter.frequency.exponentialRampToValueAtTime(700, now + 0.24);
    filter.connect(out);
    [1, 1.2, 1.5].forEach((ratio, i) => {
      const part = this.tone('sawtooth', f * ratio, filter, now, 0.26, 0.13, 0.005);
      part.osc.detune.value = [-8, 6, 12][i];
    });
  }

  pad(now, out, f) {
    const filter = this.filterFor('lowpass', 1500, 2);
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.linearRampToValueAtTime(2100, now + 0.5);
    filter.connect(out);
    [1, 1.5, 2].forEach((ratio, i) => {
      const part = this.tone('sawtooth', f * ratio, filter, now, 1.15, 0.1, 0.14);
      part.osc.detune.value = [-9, 7, 4][i];
    });
  }

  sub(now, out, f) {
    const filter = this.filterFor('lowpass', 520, 4);
    filter.connect(out);
    const base = Math.max(45, f * 0.5);
    this.tone('sawtooth', base, filter, now, 0.5, 0.22);
    this.tone('sine', base * 0.5, out, now, 0.6, 0.4, 0.01);
  }

  sweep(now, out, f) {
    const filter = this.filterFor('bandpass', 280, 8);
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(4400, now + 0.3);
    filter.connect(out);
    const { osc } = this.tone('sawtooth', f * 0.5, filter, now, 0.34, 0.24);
    osc.frequency.exponentialRampToValueAtTime(f * 2.2, now + 0.3);
  }

  shimmer(now, out, f) {
    for (let i = 0; i < 5; i++) {
      const part = this.tone('sine', f * (2 + i * 0.5), out, now + i * 0.035, 0.9 - i * 0.1, 0.075, 0.02);
      part.osc.detune.value = (Math.random() - 0.5) * 24;
    }
  }

  metronome(accent) {
    if (!this.enabled || !this.ensure()) return;
    const now = this.context.currentTime;
    const gain = this.context.createGain();
    gain.connect(this.master);
    this.tone('sine', accent ? 1700 : 1180, gain, now, 0.035, accent ? 0.16 : 0.09, 0.002);
  }

  play(index, pan = 0, velocity = 1, when = null) {
    if (!this.enabled) return;
    if (!this.offlineMode && !this.ensure()) return;
    const now = (when === null ? this.context.currentTime : when) + 0.001;
    const out = this.output(pan);
    out.gain.value = velocity;
    const f = this.frequency(index);
    const kind = VOICES[index % VOICES.length][1];
    const fn = this[kind];
    if (typeof fn === 'function') fn.call(this, now, out, f, index);
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.ensure();
    if (this.master) {
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
      this.master.gain.linearRampToValueAtTime(this.enabled ? this.masterLevel() : 0.0001, now + 0.09);
    }
    return this.enabled;
  }

  /* ---------------- loop export ---------------- */

  get canExport() {
    return typeof window.MediaRecorder !== 'undefined' &&
      !!(this.context && this.tap) &&
      ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
        .some(t => window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(t));
  }

  startExport() {
    if (!this.ensure() || !this.tap || typeof window.MediaRecorder === 'undefined') return null;
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const mime = candidates.find(t => window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(t));
    if (!mime) return null;
    this.chunks = [];
    try {
      this.recorder = new window.MediaRecorder(this.tap.stream, { mimeType: mime });
    } catch (error) {
      this.recorder = null;
      return null;
    }
    this.recorder.ondataavailable = event => { if (event.data && event.data.size) this.chunks.push(event.data); };
    this.recorder.start();
    return mime;
  }

  stopExport() {
    return new Promise(resolve => {
      if (!this.recorder || this.recorder.state === 'inactive') { resolve(null); return; }
      const recorder = this.recorder;
      recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: recorder.mimeType || 'audio/webm' });
        this.chunks = [];
        this.recorder = null;
        resolve({ blob, ext: (recorder.mimeType || '').includes('mp4') ? 'm4a' : 'webm' });
      };
      recorder.stop();
    });
  }
}

/* ---------------- universal offline bounce ---------------- */

function encodeWav(buffer) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const bytes = 44 + frames * channels * 2;
  const view = new DataView(new ArrayBuffer(bytes));
  const text = (offset, value) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, bytes - 8, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, frames * channels * 2, true);

  const data = [];
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/* Renders one loop pass with an OfflineAudioContext and returns a WAV blob.
   Works in every browser that has Web Audio — no MediaRecorder required. */
async function renderLoopToWav({ events, loopMs, bpm, scaleId, volume, space, sampleRate = 44100 }) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC || !events || !events.length) return null;
  const seconds = loopMs / 1000 + 1.4; // leave room for the reverb tail
  const context = new OAC(2, Math.ceil(seconds * sampleRate), sampleRate);
  const engine = new SoundEngine();
  engine.enabled = true;
  engine.volume = volume;
  engine.space = space;
  engine.bpm = bpm;
  engine.setScale(scaleId);
  engine.initOffline(context);
  events.forEach(event => {
    const pan = (Number.isFinite(event.nx) ? event.nx : 0.5) * 2 - 1;
    engine.play(event.index, pan, 0.9, Math.max(0, event.t / 1000));
  });
  const buffer = await context.startRendering();
  return encodeWav(buffer);
}
