(() => {
  'use strict';

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d', { alpha: false });
  const root = document.documentElement;
  const intro = document.getElementById('intro');
  const readout = document.getElementById('noteReadout');
  const flashLabel = document.getElementById('flashLabel');
  const paletteName = document.getElementById('paletteName');
  const keyboard = document.getElementById('keyboard');
  const soundButton = document.getElementById('soundButton');
  const soundLabel = document.getElementById('soundLabel');
  const modal = document.getElementById('aboutModal');

  const palettes = [
    { name: 'VOLT', bg: '#090a0d', fg: '#f3f0e8', accent: '#ff594d', secondary: '#54e3bd', third: '#786cff', line: 'rgba(243,240,232,.20)', soft: 'rgba(243,240,232,.58)', panel: 'rgba(9,10,13,.78)' },
    { name: 'COBALT', bg: '#1026c8', fg: '#fff9e8', accent: '#ffcf31', secondary: '#ff6f91', third: '#7cf1d6', line: 'rgba(255,249,232,.24)', soft: 'rgba(255,249,232,.65)', panel: 'rgba(16,38,200,.80)' },
    { name: 'PAPER', bg: '#eee9dc', fg: '#171717', accent: '#ff4e24', secondary: '#2259e5', third: '#10a57b', line: 'rgba(23,23,23,.22)', soft: 'rgba(23,23,23,.58)', panel: 'rgba(238,233,220,.82)' },
    { name: 'NIGHTLIFE', bg: '#200c3b', fg: '#fff2fb', accent: '#fe3db7', secondary: '#72f1b8', third: '#ffa62b', line: 'rgba(255,242,251,.22)', soft: 'rgba(255,242,251,.6)', panel: 'rgba(32,12,59,.80)' }
  ];

  const voiceNames = [
    'Anchor', 'Bloom', 'Crackle', 'Drop', 'Echo', 'Flare', 'Glass',
    'Halo', 'Impulse', 'Jolt', 'Knock', 'Lift', 'Morse', 'Nova',
    'Orbit', 'Pluck', 'Quartz', 'Rush', 'Spark', 'Tilt', 'Ultraviolet',
    'Vapor', 'Wave', 'X-ray', 'Yield', 'Zap'
  ];

  const qwertyRows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  const shapes = [];
  const activeTimers = new Map();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paletteIndex = 0;
  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let hasPlayed = false;
  let pointerDown = false;
  let lastPointer = { x: 0, y: 0, time: 0 };
  let animationFrame = 0;

  class SoundEngine {
    constructor() {
      this.context = null;
      this.master = null;
      this.noiseBuffer = null;
      this.enabled = true;
    }

    ensure() {
      if (!this.context) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return false;
        this.context = new AudioContext();
        const compressor = this.context.createDynamicsCompressor();
        compressor.threshold.value = -18;
        compressor.knee.value = 18;
        compressor.ratio.value = 5;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.18;
        this.master = this.context.createGain();
        this.master.gain.value = this.enabled ? 0.44 : 0;
        this.master.connect(compressor);
        compressor.connect(this.context.destination);
        this.noiseBuffer = this.makeNoise();
      }
      if (this.context.state === 'suspended') this.context.resume();
      return true;
    }

    makeNoise() {
      const buffer = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        last = last * 0.12 + white * 0.88;
        data[i] = last;
      }
      return buffer;
    }

    output(pan = 0) {
      const gain = this.context.createGain();
      if (this.context.createStereoPanner) {
        const panner = this.context.createStereoPanner();
        panner.pan.value = Math.max(-0.75, Math.min(0.75, pan));
        gain.connect(panner);
        panner.connect(this.master);
      } else {
        gain.connect(this.master);
      }
      return gain;
    }

    envelope(node, now, peak, attack, decay) {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(0.0001, now);
      node.gain.exponentialRampToValueAtTime(peak, now + attack);
      node.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);
    }

    play(index, pan = 0) {
      if (!this.enabled || !this.ensure()) return;
      const ac = this.context;
      const now = ac.currentTime;
      const destination = this.output(pan);
      const scale = [130.81, 146.83, 164.81, 196, 220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];
      const frequency = scale[index % scale.length] * (index > 12 ? 1 : 0.5);
      const type = index % 8;

      if (type === 0) this.kick(now, destination, 65 + index * 2);
      if (type === 1) this.pluck(now, destination, frequency);
      if (type === 2) this.noiseHit(now, destination, 900 + index * 130, 0.11 + (index % 3) * 0.04);
      if (type === 3) this.bell(now, destination, frequency * 1.35);
      if (type === 4) this.sweep(now, destination, frequency);
      if (type === 5) this.chord(now, destination, frequency);
      if (type === 6) this.click(now, destination, frequency * 2.4);
      if (type === 7) this.bass(now, destination, frequency * 0.7);
    }

    oscillator(type, frequency, destination, now, duration, peak = 0.25) {
      const osc = this.context.createOscillator();
      const gain = this.context.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, now);
      this.envelope(gain, now, peak, 0.008, duration);
      osc.connect(gain);
      gain.connect(destination);
      osc.start(now);
      osc.stop(now + duration + 0.05);
      return { osc, gain };
    }

    kick(now, out, pitch) {
      const { osc, gain } = this.oscillator('sine', pitch * 2.5, out, now, 0.42, 0.8);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.55, now + 0.13);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      this.noiseHit(now, out, 110, 0.035, 0.10);
    }

    pluck(now, out, frequency) {
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 7;
      filter.frequency.setValueAtTime(4600, now);
      filter.frequency.exponentialRampToValueAtTime(480, now + 0.42);
      filter.connect(out);
      const a = this.oscillator('triangle', frequency * 2, filter, now, 0.42, 0.34);
      const b = this.oscillator('square', frequency * 2.01, filter, now, 0.25, 0.10);
      a.osc.detune.value = -5;
      b.osc.detune.value = 7;
    }

    noiseHit(now, out, cutoff, duration, peak = 0.28) {
      const source = this.context.createBufferSource();
      const filter = this.context.createBiquadFilter();
      const gain = this.context.createGain();
      source.buffer = this.noiseBuffer;
      filter.type = cutoff < 400 ? 'lowpass' : 'highpass';
      filter.frequency.value = cutoff;
      filter.Q.value = 1.4;
      this.envelope(gain, now, peak, 0.003, duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      source.start(now);
      source.stop(now + duration + 0.04);
    }

    bell(now, out, frequency) {
      [1, 2.01, 3.98].forEach((ratio, i) => {
        const part = this.oscillator('sine', frequency * ratio, out, now, 0.78 - i * 0.12, [0.28, 0.13, 0.05][i]);
        part.osc.detune.value = i * 3;
      });
    }

    sweep(now, out, frequency) {
      const filter = this.context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 8;
      filter.frequency.setValueAtTime(280, now);
      filter.frequency.exponentialRampToValueAtTime(4200, now + 0.3);
      filter.connect(out);
      const { osc } = this.oscillator('sawtooth', frequency * 0.5, filter, now, 0.32, 0.23);
      osc.frequency.exponentialRampToValueAtTime(frequency * 2.2, now + 0.3);
    }

    chord(now, out, frequency) {
      [1, 1.25, 1.5].forEach((ratio, i) => {
        const tone = this.oscillator(i === 1 ? 'triangle' : 'sine', frequency * ratio, out, now, 0.7, 0.13);
        tone.osc.detune.value = [-4, 3, 6][i];
      });
    }

    click(now, out, frequency) {
      const { osc } = this.oscillator('square', frequency, out, now, 0.075, 0.18);
      osc.frequency.exponentialRampToValueAtTime(Math.max(80, frequency * 0.25), now + 0.07);
      this.noiseHit(now, out, 4800, 0.04, 0.08);
    }

    bass(now, out, frequency) {
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      filter.Q.value = 4;
      filter.connect(out);
      const one = this.oscillator('sawtooth', Math.max(45, frequency), filter, now, 0.5, 0.22);
      const two = this.oscillator('sine', Math.max(45, frequency) * 0.5, out, now, 0.55, 0.32);
      one.osc.detune.value = -7;
      two.osc.detune.value = 4;
    }

    toggle() {
      this.enabled = !this.enabled;
      if (this.enabled) this.ensure();
      if (this.master && this.context) {
        const now = this.context.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setValueAtTime(this.master.gain.value || 0.0001, now);
        this.master.gain.linearRampToValueAtTime(this.enabled ? 0.44 : 0.0001, now + 0.08);
      }
      return this.enabled;
    }
  }

  const sound = new SoundEngine();

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function buildKeyboard() {
    qwertyRows.forEach((row, rowIndex) => {
      const rowEl = keyboard.querySelector(`[data-row="${rowIndex + 1}"]`);
      [...row].forEach(letter => {
        const button = document.createElement('button');
        button.className = 'keycap';
        button.type = 'button';
        button.dataset.key = letter;
        button.textContent = letter;
        button.setAttribute('aria-label', `Play ${letter}: ${voiceNames[letter.charCodeAt(0) - 65]}`);
        button.addEventListener('pointerdown', event => {
          event.preventDefault();
          const rect = button.getBoundingClientRect();
          trigger(letter, rect.left + rect.width / 2, rect.top);
        });
        rowEl.appendChild(button);
      });
    });
  }

  function setPalette(index, announce = true) {
    paletteIndex = (index + palettes.length) % palettes.length;
    const palette = palettes[paletteIndex];
    Object.entries(palette).forEach(([key, value]) => {
      if (key !== 'name' && key !== 'third') root.style.setProperty(`--${key}`, value);
    });
    paletteName.textContent = String(paletteIndex + 1).padStart(2, '0');
    document.querySelector('meta[name="theme-color"]').setAttribute('content', palette.bg);
    document.querySelectorAll('.keycap').forEach((key, i) => {
      const colors = [palette.accent, palette.secondary, palette.third];
      key.style.setProperty('--key-color', colors[i % colors.length]);
    });
    if (announce) {
      shapes.push({ kind: 10, birth: performance.now(), duration: 780, x: width / 2, y: height / 2, size: Math.max(width, height), color: palette.accent, letter: '' });
      updateReadout('PALETTE', `${String(paletteIndex + 1).padStart(2, '0')} / ${palette.name}`);
    }
  }

  function seeded(seed) {
    const x = Math.sin(seed * 999.91) * 43758.5453;
    return x - Math.floor(x);
  }

  function makeShape(index, letter, x, y) {
    const palette = palettes[paletteIndex];
    const colors = [palette.accent, palette.secondary, palette.third, palette.fg];
    const seed = performance.now() * 0.001 + index * 7.31;
    const particleCount = reduceMotion ? 0 : 5 + (index % 7);
    return {
      kind: index % 10,
      birth: performance.now(),
      duration: reduceMotion ? 320 : 720 + (index % 5) * 150,
      x: Number.isFinite(x) ? x : width * (0.2 + seeded(seed) * 0.62),
      y: Number.isFinite(y) ? y : height * (0.2 + seeded(seed + 2) * 0.53),
      size: Math.min(width, height) * (0.16 + seeded(seed + 4) * 0.22),
      rotation: (seeded(seed + 6) - 0.5) * 1.8,
      color: colors[index % colors.length],
      secondary: colors[(index + 1) % colors.length],
      index,
      letter,
      particles: Array.from({ length: particleCount }, (_, i) => {
        const angle = (Math.PI * 2 * i / Math.max(1, particleCount)) + seeded(seed + i) * 0.6;
        const speed = 45 + seeded(seed + i * 2) * 145;
        return { angle, speed, size: 2 + seeded(seed + i * 3) * 7 };
      })
    };
  }

  function trigger(letter, x, y) {
    const upper = String(letter).toUpperCase();
    if (!/^[A-Z]$/.test(upper)) return;
    const index = upper.charCodeAt(0) - 65;
    if (!hasPlayed) {
      hasPlayed = true;
      intro.classList.add('is-gone');
    }

    const px = Number.isFinite(x) ? x : width * (0.24 + seeded(performance.now() + index) * 0.52);
    const py = Number.isFinite(y) ? y : height * (0.22 + seeded(performance.now() * .8 + index) * 0.49);
    sound.play(index, (px / width) * 2 - 1);
    shapes.push(makeShape(index, upper, px, py));
    if (shapes.length > 28) shapes.splice(0, shapes.length - 28);

    updateReadout(`KEY ${String(index + 1).padStart(2, '0')}`, `${upper} / ${voiceNames[index]}`);
    flashLabel.textContent = upper;
    flashLabel.classList.remove('hit');
    void flashLabel.offsetWidth;
    flashLabel.classList.add('hit');

    const key = document.querySelector(`.keycap[data-key="${upper}"]`);
    if (key) {
      key.classList.add('is-active');
      clearTimeout(activeTimers.get(upper));
      activeTimers.set(upper, setTimeout(() => key.classList.remove('is-active'), 180));
    }
  }

  function updateReadout(top, bottom) {
    readout.querySelector('span').textContent = top;
    readout.querySelector('strong').textContent = bottom;
    readout.classList.remove('is-hit');
    void readout.offsetWidth;
    readout.classList.add('is-hit');
  }

  function clearStage(announce = true) {
    shapes.length = 0;
    if (announce) updateReadout('SYSTEM', 'Cleared');
  }

  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function drawBackground() {
    const p = palettes[paletteIndex];
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.strokeStyle = p.line;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.23;
    const grid = Math.max(48, Math.min(74, width / 18));
    for (let x = grid; x < width; x += grid) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = grid; y < height; y += grid) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles(shape, p, fade) {
    if (!shape.particles) return;
    ctx.save();
    ctx.fillStyle = shape.secondary;
    ctx.globalAlpha = fade * 0.74;
    shape.particles.forEach(particle => {
      const distance = easeOut(p) * particle.speed;
      const x = shape.x + Math.cos(particle.angle) * distance;
      const y = shape.y + Math.sin(particle.angle) * distance;
      const size = particle.size * (1 - p * .65);
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
    });
    ctx.restore();
  }

  function polygonPath(sides, radius) {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const angle = -Math.PI / 2 + (Math.PI * 2 * i / sides);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  function drawShape(shape, now) {
    const raw = Math.max(0, Math.min(1, (now - shape.birth) / shape.duration));
    const p = easeOut(raw);
    const fade = raw < .7 ? 1 : (1 - raw) / .3;
    const s = shape.size;

    ctx.save();
    ctx.translate(shape.x, shape.y);
    ctx.rotate(shape.rotation || 0);
    ctx.globalAlpha = Math.max(0, fade) * 0.94;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    switch (shape.kind) {
      case 0: {
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * .018);
        for (let i = 0; i < 4; i++) {
          const r = s * (.10 + p * (0.48 + i * .19));
          ctx.globalAlpha = fade * (1 - i * .14);
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = shape.secondary;
        ctx.globalAlpha = fade;
        ctx.fillRect(-4, -4, 8, 8);
        break;
      }
      case 1: {
        const w = s * 2.3 * easeInOut(Math.min(1, raw * 1.6));
        ctx.fillStyle = shape.color;
        ctx.fillRect(-w / 2, -s * .1, w, s * .2);
        ctx.strokeStyle = shape.secondary;
        ctx.lineWidth = 2;
        ctx.strokeRect(-s * .48, -s * .48, s * .96, s * .96);
        break;
      }
      case 2: {
        const rays = 14;
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * .024 * (1 - raw * .5));
        for (let i = 0; i < rays; i++) {
          const a = Math.PI * 2 * i / rays;
          const inner = s * (.05 + p * .19);
          const outer = s * (.16 + p * (.35 + (i % 3) * .13));
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
          ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
          ctx.stroke();
        }
        break;
      }
      case 3: {
        ctx.fillStyle = shape.color;
        for (let i = -3; i <= 3; i++) {
          const offset = i * s * .16;
          const slide = (1 - p) * (i % 2 ? s : -s);
          ctx.globalAlpha = fade * (0.45 + Math.abs(i) * .08);
          ctx.fillRect(offset + slide, -s * .42, s * .1, s * (.84 - Math.abs(i) * .07));
        }
        break;
      }
      case 4: {
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(5, s * .08);
        ctx.setLineDash([s * .18, s * .06]);
        ctx.lineDashOffset = -p * s;
        ctx.beginPath();
        ctx.arc(0, 0, s * (.25 + p * .36), -Math.PI * .25, Math.PI * 1.42);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = shape.secondary;
        ctx.rotate(p * Math.PI);
        ctx.fillRect(s * .18, -s * .035, s * .42, s * .07);
        break;
      }
      case 5: {
        ctx.scale(.4 + p * .72, .4 + p * .72);
        polygonPath(3 + (shape.index % 5), s * .54);
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * .025);
        ctx.stroke();
        ctx.scale(.58, .58);
        ctx.rotate(-p * Math.PI);
        polygonPath(3 + ((shape.index + 2) % 5), s * .54);
        ctx.fillStyle = shape.secondary;
        ctx.fill();
        break;
      }
      case 6: {
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * .018);
        ctx.beginPath();
        const total = 42;
        for (let i = 0; i <= total; i++) {
          const x = (i / total - .5) * s * 2.2;
          const envelope = Math.sin(Math.PI * i / total);
          const y = Math.sin(i * .75 + p * 8) * s * .32 * envelope * (1 - raw * .35);
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
        break;
      }
      case 7: {
        ctx.fillStyle = shape.color;
        ctx.fillRect(-s * p, -s * .075, s * 2 * p, s * .15);
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = shape.secondary;
        ctx.fillRect(-s * p, -s * .045, s * 2 * p, s * .09);
        ctx.strokeStyle = palettes[paletteIndex].fg;
        ctx.lineWidth = 1;
        ctx.strokeRect(-s * .62, -s * .62, s * 1.24, s * 1.24);
        break;
      }
      case 8: {
        const count = 18;
        for (let i = 0; i < count; i++) {
          const angle = Math.PI * 2 * i / count + p * .9;
          const radius = s * (.10 + p * (.28 + (i % 4) * .08));
          const dot = Math.max(3, s * (.045 - raw * .018));
          ctx.fillStyle = i % 3 ? shape.color : shape.secondary;
          ctx.beginPath();
          ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, dot, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 9: {
        ctx.font = `800 ${Math.max(90, s * 1.65)}px Manrope, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * .014);
        ctx.strokeText(shape.letter, 0, s * .08);
        ctx.globalAlpha = fade * .18;
        ctx.fillStyle = shape.secondary;
        ctx.fillText(shape.letter, s * .06 * (1 - p), -s * .04 * (1 - p));
        break;
      }
      case 10: {
        ctx.rotate(-.22);
        const span = shape.size * 2.2;
        ctx.fillStyle = shape.color;
        ctx.globalAlpha = fade * .12;
        ctx.fillRect(-span, -span * .08, span * 2 * p, span * .16);
        break;
      }
    }
    ctx.restore();
    drawParticles(shape, raw, Math.max(0, fade));
    return raw < 1;
  }

  function animate(now) {
    drawBackground();
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (!drawShape(shapes[i], now)) shapes.splice(i, 1);
    }
    animationFrame = requestAnimationFrame(animate);
  }

  function pointToLetter(x, y) {
    const column = Math.min(12, Math.floor((x / Math.max(1, width)) * 13));
    const row = y < height * .5 ? 0 : 1;
    return String.fromCharCode(65 + Math.min(25, column + row * 13));
  }

  function onCanvasPointer(event, force = false) {
    if (modal.hidden === false) return;
    const now = performance.now();
    const distance = Math.hypot(event.clientX - lastPointer.x, event.clientY - lastPointer.y);
    if (!force && now - lastPointer.time < 90 && distance < 34) return;
    lastPointer = { x: event.clientX, y: event.clientY, time: now };
    trigger(pointToLetter(event.clientX, event.clientY), event.clientX, event.clientY);
  }

  function openModal() {
    modal.hidden = false;
    document.getElementById('closeModal').focus();
  }

  function closeModal() {
    modal.hidden = true;
    document.getElementById('aboutButton').focus();
  }

  buildKeyboard();
  resize();
  setPalette(0, false);
  animationFrame = requestAnimationFrame(animate);

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (!modal.hidden) closeModal(); else clearStage();
      return;
    }
    if (!modal.hidden) return;
    if (event.code === 'Space') {
      event.preventDefault();
      setPalette(paletteIndex + 1);
      return;
    }
    if (!event.repeat && /^[a-z]$/i.test(event.key)) trigger(event.key);
  });

  canvas.addEventListener('pointerdown', event => {
    pointerDown = true;
    canvas.setPointerCapture?.(event.pointerId);
    onCanvasPointer(event, true);
  });
  canvas.addEventListener('pointermove', event => {
    if (pointerDown) onCanvasPointer(event);
  });
  canvas.addEventListener('pointerup', event => {
    pointerDown = false;
    canvas.releasePointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointercancel', () => { pointerDown = false; });

  soundButton.addEventListener('click', () => {
    const enabled = sound.toggle();
    soundButton.classList.toggle('is-on', enabled);
    soundButton.setAttribute('aria-pressed', String(enabled));
    soundLabel.textContent = enabled ? 'Sound on' : 'Sound off';
    updateReadout('AUDIO', enabled ? 'Sound on' : 'Sound off');
  });

  document.getElementById('clearButton').addEventListener('click', () => clearStage());
  document.getElementById('aboutButton').addEventListener('click', openModal);
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('startButton').addEventListener('click', () => {
    modal.hidden = true;
    trigger('A', width * .5, height * .45);
  });
  modal.addEventListener('pointerdown', event => {
    if (event.target === modal) closeModal();
  });
  document.getElementById('mobilePlay').addEventListener('click', () => {
    const letter = String.fromCharCode(65 + Math.floor(Math.random() * 26));
    trigger(letter, width * (.24 + Math.random() * .52), height * (.2 + Math.random() * .45));
  });
  document.querySelector('.brand').addEventListener('click', event => {
    event.preventDefault();
    clearStage(false);
    intro.classList.remove('is-gone');
    hasPlayed = false;
    updateReadout('KEY —', 'Ready');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(animationFrame);
    else animationFrame = requestAnimationFrame(animate);
  });
})();
