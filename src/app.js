/* Kinetone — application wiring: worlds, palettes, transport, shortcuts. */

(() => {
  'use strict';

  const PALETTES = [
    { name: 'Volt', bg: '#090a0d', fg: '#f3f0e8', accent: '#ff594d', secondary: '#54e3bd', third: '#786cff', deep: '#07080b', fluxFg: '#f3f0e8' },
    { name: 'Cobalt', bg: '#1026c8', fg: '#fff9e8', accent: '#ffcf31', secondary: '#ff6f91', third: '#7cf1d6', deep: '#070f45', fluxFg: '#fff9e8' },
    { name: 'Paper', bg: '#eee9dc', fg: '#171717', accent: '#ff4e24', secondary: '#2259e5', third: '#10a57b', deep: '#14120c', fluxFg: '#fff4e2' },
    { name: 'Nightlife', bg: '#200c3b', fg: '#fff2fb', accent: '#fe3db7', secondary: '#72f1b8', third: '#ffa62b', deep: '#150726', fluxFg: '#fff2fb' },
    { name: 'Ember', bg: '#170c07', fg: '#ffe9d6', accent: '#ff7a18', secondary: '#ffd23f', third: '#ff3d6e', deep: '#110704', fluxFg: '#ffe9d6' },
    { name: 'Terminal', bg: '#04140f', fg: '#d8ffe9', accent: '#00ff9d', secondary: '#6ee7ff', third: '#c6ff4f', deep: '#030f0b', fluxFg: '#d8ffe9' }
  ];

  const QWERTY = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  const VOICE_NAMES = VOICES.map(v => v[0]);
  const root = document.documentElement;
  const body = document.body;
  const $ = id => document.getElementById(id);

  const canvas = $('stage');
  const renderer = new Renderer(canvas);
  const sound = new SoundEngine();
  const looper = new Looper(8);
  const device = new DeviceLayer({
    note: (index, velocity, nx, ny) => trigger(String.fromCharCode(65 + index), nx * renderer.width, ny * renderer.height, { velocity }),
    action: name => handleAction(name),
    palette: index => setPalette(index),
    space: value => { state.space = Math.round(value * 100); $('spaceSlider').value = String(state.space); $('spaceValue').textContent = String(state.space); sound.setSpace(value); persist(); },
    volume: value => { state.volume = Math.round(value * 100); $('volumeSlider').value = String(state.volume); $('volumeValue').textContent = String(state.volume); sound.setVolume(value); persist(); },
    toast,
    devicesChanged: () => { renderCapabilities(); renderDeviceBadge(); }
  });

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  const state = {
    mode: 'grid',
    palette: 0,
    scale: 'pent',
    bpm: 96,
    trails: false,
    volume: 72,
    space: 30,
    zen: false,
    demo: false,
    metronome: false,
    quality: 'auto',
    haptics: false,
    wake: false
  };

  let hasPlayed = false;
  let bootDemo = false;
  let frameId = 0;
  let toastTimer = 0;
  let demoNext = 0;
  let demoStep = -1;
  let exporting = false;
  const viz = { active: false, context: null, analyser: null, source: null, data: null, url: null, lastHit: 0, average: 0, hits: 0, previous: null, fluxAvg: 0 };
  const keyTimers = new Map();
  const pointers = new Map();
  let beatDots = [];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- helpers ---------------- */

  function effectivePalette(index, mode) {
    const p = PALETTES[index];
    if (mode === 'grid') {
      return Object.assign({}, p, {
        line: rgba(p.fg, 0.2), soft: rgba(p.fg, 0.58), panel: rgba(p.bg, 0.78)
      });
    }
    const fg = p.fluxFg || p.fg;
    return Object.assign({}, p, {
      bg: p.deep, fg,
      line: rgba(fg, 0.18), soft: rgba(fg, 0.6), panel: rgba(p.deep, 0.72)
    });
  }

  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2400);
  }

  function download(url, filename) {
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      return true;
    } catch (error) {
      return false;
    }
  }

  function serialise() {
    const params = new URLSearchParams({
      m: state.mode, p: String(state.palette), s: state.scale, b: String(state.bpm),
      t: state.trails ? '1' : '0', v: String(state.volume), x: String(state.space)
    });
    return params.toString();
  }

  function syncHash() {
    try { history.replaceState(null, '', '#' + serialise()); } catch (error) { /* sandboxed preview */ }
    persist();
  }

  function readHash() {
    if (!location.hash || location.hash.length < 2) return;
    const params = new URLSearchParams(location.hash.slice(1));
    const mode = params.get('m');
    if (mode === 'grid' || mode === 'flux') state.mode = mode;
    const palette = parseInt(params.get('p'), 10);
    if (Number.isFinite(palette) && palette >= 0 && palette < PALETTES.length) state.palette = palette;
    const scale = params.get('s');
    if (scale && SCALES.some(s => s.id === scale)) state.scale = scale;
    const bpm = parseInt(params.get('b'), 10);
    if (Number.isFinite(bpm)) state.bpm = Math.max(50, Math.min(180, bpm));
    state.trails = params.get('t') === '1';
    const volume = parseInt(params.get('v'), 10);
    if (Number.isFinite(volume)) state.volume = Math.max(0, Math.min(100, volume));
    const space = parseInt(params.get('x'), 10);
    if (Number.isFinite(space)) state.space = Math.max(0, Math.min(100, space));
    bootDemo = params.get('demo') === '1';
  }

  function loadStored() {
    const saved = device.loadSettings();
    if (!saved) return;
    if (saved.mode === 'grid' || saved.mode === 'flux') state.mode = saved.mode;
    if (Number.isInteger(saved.palette) && saved.palette >= 0 && saved.palette < PALETTES.length) state.palette = saved.palette;
    if (SCALES.some(scale => scale.id === saved.scale)) state.scale = saved.scale;
    if (Number.isFinite(saved.bpm)) state.bpm = clamp(saved.bpm, 50, 180);
    if (typeof saved.trails === 'boolean') state.trails = saved.trails;
    if (Number.isFinite(saved.volume)) state.volume = clamp(saved.volume, 0, 100);
    if (Number.isFinite(saved.space)) state.space = clamp(saved.space, 0, 100);
    if (['auto', 'high', 'lean'].includes(saved.quality)) state.quality = saved.quality;
    state.haptics = !!saved.haptics;
  }

  function persist() {
    device.saveSettings({
      mode: state.mode, palette: state.palette, scale: state.scale, bpm: state.bpm,
      trails: state.trails, volume: state.volume, space: state.space,
      quality: state.quality, haptics: state.haptics
    });
  }

  /* ---------------- world / palette ---------------- */

  function applyWorld(announce) {
    const palette = effectivePalette(state.palette, state.mode);
    ['bg', 'fg', 'accent', 'secondary', 'third', 'line', 'soft', 'panel'].forEach(key => {
      root.style.setProperty('--' + key, palette[key]);
    });
    body.dataset.mode = state.mode;
    root.dataset.mode = state.mode;
    renderer.setPalette(palette);
    renderer.setMode(state.mode);
    renderer.setTrails(state.trails);

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', palette.bg);

    $('paletteName').textContent = palette.name;
    $('readoutMeta').textContent = `${state.mode} · ${palette.name}`;

    document.querySelectorAll('#modeSwitch button').forEach(button => {
      const active = button.dataset.setMode === state.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('.swatch').forEach((swatch, i) => {
      swatch.classList.toggle('is-active', i === state.palette);
      swatch.setAttribute('aria-pressed', String(i === state.palette));
    });
    document.querySelectorAll('.keycap').forEach((key, i) => {
      const colors = [palette.accent, palette.secondary, palette.third];
      key.style.setProperty('--key-color', colors[i % colors.length]);
    });
    $('trailsButton').classList.toggle('is-on', state.trails);
    $('trailsButton').setAttribute('aria-pressed', String(state.trails));

    if (announce) {
      renderer.wipe(palette.accent);
      renderer.pulse(0.8);
    }
    syncHash();
  }

  function setPalette(index, announce = true) {
    state.palette = ((index % PALETTES.length) + PALETTES.length) % PALETTES.length;
    applyWorld(announce);
    if (announce) {
      updateReadout('PALETTE', `${String(state.palette + 1).padStart(2, '0')} / ${PALETTES[state.palette].name}`);
    }
  }

  function setMode(mode, announce = true) {
    state.mode = mode === 'flux' ? 'flux' : 'grid';
    if (state.mode === 'flux' && !state.trails) state.trails = true;
    if (state.mode === 'grid') state.trails = false;
    applyWorld(announce);
    if (announce) {
      updateReadout('WORLD', state.mode === 'flux' ? 'Flux / fluid glow' : 'Grid / hard geometry');
      toast(state.mode === 'flux' ? 'Flux — fluid, glowing, organic' : 'Grid — sharp editorial geometry');
    }
  }

  /* ---------------- playing ---------------- */

  function updateReadout(top, bottom) {
    const readout = $('noteReadout');
    readout.querySelector('.note-number').textContent = top;
    readout.querySelector('strong').textContent = bottom;
    readout.classList.remove('is-hit');
    void readout.offsetWidth;
    readout.classList.add('is-hit');
  }

  function trigger(letter, x, y, options = {}) {
    const upper = String(letter).toUpperCase();
    if (!/^[A-Z]$/.test(upper)) return;
    const index = upper.charCodeAt(0) - 65;
    const w = renderer.width;
    const h = renderer.height;
    const px = Number.isFinite(x) ? x : w * (0.22 + Math.random() * 0.56);
    const py = Number.isFinite(y) ? y : h * (0.2 + Math.random() * 0.48);

    if (!hasPlayed) {
      hasPlayed = true;
      $('intro').classList.add('is-gone');
    }

    if (!viz.active) {
      sound.play(index, (px / Math.max(1, w)) * 2 - 1, options.velocity || 1);
      checkAudio();
    }
    renderer.spawn(index, upper, px, py);

    if (!options.fromLoop && looper.state === 'record') {
      looper.record(index, px / Math.max(1, w), py / Math.max(1, h), performance.now());
      updateLoopUI();
    }

    if (!options.silentUI) {
      updateReadout(`KEY ${String(index + 1).padStart(2, '0')}`, `${upper} / ${VOICE_NAMES[index]}`);
      const flash = $('flashLabel');
      flash.textContent = upper;
      flash.classList.remove('hit');
      void flash.offsetWidth;
      flash.classList.add('hit');
    }

    const key = document.querySelector(`.keycap[data-key="${upper}"]`);
    if (key) {
      key.classList.add('is-active');
      clearTimeout(keyTimers.get(upper));
      keyTimers.set(upper, setTimeout(() => key.classList.remove('is-active'), 170));
    }
  }

  function clearStage() {
    renderer.clear();
    updateReadout('SYSTEM', 'Stage cleared');
  }

  /* ---------------- loop ---------------- */

  function updateLoopUI() {
    const recording = looper.state === 'record';
    const running = looper.running;
    $('loopStatus').textContent = recording
      ? `Rec · ${looper.count}`
      : looper.count ? `${looper.count} hits · ${looper.takes} ${looper.takes === 1 ? 'take' : 'takes'}` : 'Empty';
    $('recButton').classList.toggle('is-on', recording);
    $('recButton').setAttribute('aria-pressed', String(recording));
    $('playButton').classList.toggle('is-on', running);
    $('playButton').setAttribute('aria-pressed', String(running));
    $('undoButton').disabled = !looper.takes;
    $('clearLoopButton').disabled = !looper.count;
    if (!running) {
      $('playheadFill').style.width = '0%';
      beatDots.forEach(dot => dot.classList.remove('is-hit'));
    }
  }

  function toggleRecord() {
    if (viz.active) { toast('Exit audio visualizer to record instrument sounds'); return; }
    const now = performance.now();
    const before = looper.state;
    looper.toggleRecord(now);
    updateLoopUI();
    if (looper.state === 'record') toast(before === 'play' ? 'Overdubbing a new take' : 'Recording — two bars, then it loops');
    else toast(looper.count ? 'Loop playing' : 'Nothing recorded yet');
  }

  function togglePlay() {
    if (viz.active) { toast('Exit audio visualizer to play your loop'); return; }
    if (!looper.count && !looper.running) { toast('Record something first — hit Rec'); return; }
    looper.togglePlay(performance.now());
    updateLoopUI();
    toast(looper.running ? 'Loop playing' : 'Loop stopped');
  }

  function setBpm(delta) {
    state.bpm = Math.max(50, Math.min(180, state.bpm + delta));
    looper.setBpm(state.bpm, performance.now());
    sound.setBpm(state.bpm);
    $('bpmValue').textContent = String(state.bpm);
    syncHash();
  }

  function finishExport(blob, ext, label) {
    exporting = false;
    $('exportButton').classList.remove('is-busy');
    $('exportLabel').textContent = 'Export loop as audio';
    if (!blob || !blob.size) { toast('Export failed — try again'); return; }
    const url = URL.createObjectURL(blob);
    const ok = download(url, `kinetone-loop-${state.bpm}bpm.${ext}`);
    setTimeout(() => URL.revokeObjectURL(url), 8000);
    toast(ok ? `Loop exported as ${label}` : 'Download blocked — open the page in a browser tab');
  }

  async function exportLoop() {
    if (viz.active) { toast('Exit audio visualizer to export a loop'); return; }
    if (exporting) return;
    if (!looper.count) { toast('Record a loop first'); return; }
    sound.ensure();
    exporting = true;
    const button = $('exportButton');
    button.classList.add('is-busy');

    const events = looper.events.map(event => ({ t: event.t, index: event.index, nx: event.nx, ny: event.ny }));
    const loopMs = looper.loopMs;

    // Preferred path: capture the live bus (small, compressed file).
    const mime = sound.canExport ? sound.startExport() : null;
    if (mime) {
      $('exportLabel').textContent = 'Bouncing one loop…';
      if (looper.state === 'record') looper.state = 'play';
      looper.start(performance.now(), false);
      updateLoopUI();
      setTimeout(async () => {
        const result = await sound.stopExport();
        finishExport(result && result.blob, (result && result.ext) || 'webm', 'audio');
      }, loopMs + 160);
      return;
    }

    // Fallback: render the loop offline and encode a WAV. No MediaRecorder needed,
    // so this also works in Safari / WebKit and inside restricted webviews.
    $('exportLabel').textContent = 'Rendering loop…';
    try {
      const blob = await renderLoopToWav({
        events, loopMs, bpm: state.bpm, scaleId: state.scale,
        volume: state.volume / 100, space: state.space / 100
      });
      finishExport(blob, 'wav', 'WAV');
    } catch (error) {
      finishExport(null, 'wav', 'WAV');
    }
  }

  function checkAudio() {
    const blocked = !viz.active && sound.enabled && sound.context && sound.state !== 'running';
    $('audioUnlock').hidden = !blocked;
  }

  /* ---------------- demo ---------------- */

  const DEMO_MELODIC = [1, 3, 5, 6, 7, 11, 15, 16, 20, 22, 24];

  function demoTick(now) {
    if (!state.demo || now < demoNext) return;
    demoStep = (demoStep + 1) % 16;
    demoNext = now + (60000 / state.bpm) / 2;
    const w = renderer.width;
    const h = renderer.height;
    const place = seed => ({
      x: w * (0.5 + 0.3 * Math.sin(now * 0.0004 + seed)),
      y: h * (0.42 + 0.24 * Math.cos(now * 0.00062 + seed * 0.7))
    });
    const hit = (index, seed, velocity) => {
      const point = place(seed);
      trigger(String.fromCharCode(65 + index), point.x, point.y, { velocity });
    };
    if (demoStep % 4 === 0) hit(0, 0.4, 0.95);
    if (demoStep % 8 === 4) hit(13, 2.1, 0.8);
    if (demoStep % 2 === 1 && Math.random() < 0.7) hit(Math.random() < 0.5 ? 2 : 18, 3.4, 0.55);
    if (Math.random() < 0.55) {
      hit(DEMO_MELODIC[Math.floor(Math.random() * DEMO_MELODIC.length)], 1 + demoStep * 0.3, 0.8);
    }
    if (demoStep === 0) renderer.pulse(0.6);
  }

  function toggleDemo() {
    if (viz.active && !state.demo) { toast('Exit audio visualizer to use demo'); return; }
    state.demo = !state.demo;
    demoNext = 0;
    demoStep = -1;
    $('demoButton').classList.toggle('is-on', state.demo);
    $('demoButton').setAttribute('aria-pressed', String(state.demo));
    $('demoChip').classList.toggle('is-on', state.demo);
    $('demoChip').setAttribute('aria-pressed', String(state.demo));
    toast(state.demo ? 'Demo playing — press Shift+D to stop' : 'Demo stopped');
  }

  /* ---------------- chrome ---------------- */

  function toggleZen() {
    state.zen = !state.zen;
    body.classList.toggle('zen', state.zen);
    $('zenButton').classList.toggle('is-on', state.zen);
    $('zenButton').setAttribute('aria-pressed', String(state.zen));
    $('zenChip').classList.toggle('is-on', state.zen);
    $('zenChip').setAttribute('aria-pressed', String(state.zen));
  }

  async function toggleFullscreen() {
    const result = await device.toggleFullscreen();
    if (result === 'unsupported') {
      // iPhone Safari has no element fullscreen — zen mode is the honest fallback
      if (!state.zen) toggleZen();
      toast(device.caps.ios ? 'iPhone: add to Home Screen for a fullscreen app' : 'Fullscreen unavailable — zen mode instead');
    } else if (result === 'blocked') {
      toast('Fullscreen was blocked by the browser');
    }
    $('fullscreenButton').classList.toggle('is-on', !!document.fullscreenElement);
    $('fullscreenButton2').classList.toggle('is-on', !!document.fullscreenElement);
  }

  function savePng() {
    const data = renderer.snapshot();
    if (!data) { toast('Could not capture the canvas'); return; }
    const ok = download(data, `kinetone-${state.mode}-${PALETTES[state.palette].name.toLowerCase()}.png`);
    toast(ok ? 'Frame saved as PNG' : 'Download blocked — open the page in a browser tab');
  }

  async function shareLink() {
    syncHash();
    let url;
    try { url = location.href; } catch (error) { url = '#' + serialise(); }
    if (!/^https?:/.test(url)) url = '#' + serialise();
    const result = await device.share({
      title: 'Kinetone',
      text: `My Kinetone setup — ${state.mode} world, ${PALETTES[state.palette].name} palette`,
      url
    });
    if (result === 'shared') toast('Shared');
    else if (result === 'copied') toast('Link copied — it remembers your world');
    else if (result === 'manual') toast('Your setup lives in the address bar — copy that URL');
  }

  function modalOpen() { return !$('helpModal').hidden || !$('appModal').hidden; }

  function openModal() {
    $('appModal').hidden = true;
    $('helpModal').hidden = false;
    $('closeModal').focus();
  }

  function closeModal() {
    $('helpModal').hidden = true;
    $('helpButton').focus();
  }

  function openApp() {
    $('helpModal').hidden = true;
    renderCapabilities();
    renderInstall();
    renderOffline();
    renderLibrary();
    $('deviceInfo').textContent = device.describe();
    $('appModal').hidden = false;
    $('closeApp').focus();
  }

  function closeApp() {
    $('appModal').hidden = true;
    $('appButton').focus();
  }

  function trapFocus(event) {
    if (event.key !== 'Tab' || !modalOpen()) return;
    const modal = !$('helpModal').hidden ? $('helpModal') : $('appModal');
    const items = Array.from(modal.querySelectorAll('button, input, select, [href], [tabindex]:not([tabindex="-1"])'))
      .filter(el => !el.disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  /* ---------------- app + device panel ---------------- */

  function renderCapabilities() {
    const caps = device.caps;
    const rows = [
      ['Keyboard', true, 'A–Z'],
      ['Touch', caps.touch, caps.touch ? `${navigator.maxTouchPoints || 1} points` : 'not detected'],
      ['Gamepad', caps.gamepad, device.padCount ? `${device.padCount} connected` : (caps.gamepad ? 'press a button' : 'unavailable')],
      ['MIDI', caps.midi, device.midiCount ? `${device.midiCount} input${device.midiCount > 1 ? 's' : ''}` : (caps.midi ? 'not enabled' : 'unavailable')],
      ['Haptics', caps.vibrate, caps.vibrate ? (state.haptics ? 'on' : 'off') : 'unavailable'],
      ['Screen wake lock', caps.wakeLock, caps.wakeLock ? (state.wake ? 'on' : 'off') : 'unavailable'],
      ['Native share', caps.share, caps.share ? 'available' : 'copy link'],
      ['Fullscreen', caps.fullscreen, caps.fullscreen ? 'available' : 'zen fallback'],
      ['Local storage', device.storageOK, device.storageOK ? 'saving' : 'session only'],
      ['Running as', caps.standalone, caps.standalone ? 'installed app' : 'browser tab']
    ];
    $('capList').innerHTML = rows
      .map(([label, ok, value]) => `<li><span>${escapeHtml(label)}</span><b class="${ok ? '' : 'no'}">${escapeHtml(value)}</b></li>`)
      .join('');
    $('hapticsButton').classList.toggle('is-on', state.haptics);
    $('hapticsButton').setAttribute('aria-pressed', String(state.haptics));
    $('hapticsButton').disabled = !caps.vibrate;
    $('wakeButton').classList.toggle('is-on', state.wake);
    $('wakeButton').setAttribute('aria-pressed', String(state.wake));
    $('wakeButton').disabled = !caps.wakeLock;
    $('midiButton').classList.toggle('is-on', device.midiCount > 0);
    $('midiButton').disabled = !caps.midi;
    $('qualitySelect').value = state.quality;
  }

  function renderDeviceBadge() {
    const badge = $('deviceBadge');
    const parts = [];
    if (device.padCount) parts.push('gamepad');
    if (device.midiCount) parts.push('midi');
    if (!parts.length) { badge.hidden = true; return; }
    badge.hidden = false;
    badge.textContent = parts.join(' + ') + ' live';
  }

  function renderInstall() {
    const button = $('installButton');
    const help = $('installHelp');
    if (device.caps.standalone) {
      help.textContent = 'Kinetone is installed and running as an app on this device.';
      button.disabled = true;
      button.innerHTML = 'Already installed <span>✓</span>';
    } else if (device.canInstall) {
      help.textContent = 'Add Kinetone to your home screen or desktop — it opens fullscreen and works with no connection.';
      button.disabled = false;
      button.innerHTML = 'Install Kinetone <span>↗</span>';
    } else if (device.caps.ios) {
      help.textContent = 'On iPhone or iPad: tap the Share button in Safari, then choose “Add to Home Screen”.';
      button.disabled = true;
      button.innerHTML = 'Use Safari’s Share menu <span>↗</span>';
    } else {
      help.textContent = 'Use the install icon in your address bar, or the browser menu → “Install app” / “Add to Dock”. Bookmarking works too.';
      button.disabled = true;
      button.innerHTML = 'Install from the browser menu <span>↗</span>';
    }
  }

  function renderOffline() {
    const messages = {
      ready: 'Offline: ready — the app is cached on this device.',
      installing: 'Offline: caching the app…',
      blocked: 'Offline: unavailable in this context (needs https and a normal browser tab).',
      unsupported: 'Offline: this browser does not support service workers.'
    };
    $('offlineStatus').textContent = messages[device.swState] || messages.unsupported;
  }

  function renderLibrary() {
    const list = $('libraryList');
    $('libraryNote').textContent = device.storageOK
      ? 'Saved on this device only — export to move them elsewhere.'
      : 'Storage is blocked here, so loops live in this session only.';
    if (!device.library.length) {
      list.innerHTML = '<li class="library-empty">No saved loops yet — record one, then hit Save.</li>';
      return;
    }
    list.innerHTML = device.library.map(item => `
      <li>
        <span class="lib-name">${escapeHtml(item.name)}</span>
        <span class="lib-meta">${escapeHtml(String(item.bpm))} bpm · ${escapeHtml(String((item.events || []).length))} hits</span>
        <button type="button" data-load="${escapeHtml(item.id)}">Load</button>
        <button type="button" data-delete="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.name)}">×</button>
      </li>`).join('');
  }

  function saveCurrentLoop() {
    if (!looper.count) { toast('Record a loop first'); return; }
    const field = $('loopName');
    const name = (field.value || '').trim() || `Loop ${device.library.length + 1}`;
    device.saveLoop({
      name,
      bpm: state.bpm, scale: state.scale, mode: state.mode, palette: state.palette,
      beats: looper.beats, takes: looper.takes,
      events: looper.events.map(event => ({ t: event.t, index: event.index, nx: event.nx, ny: event.ny, take: event.take }))
    });
    field.value = '';
    renderLibrary();
    toast(device.storageOK ? `Saved “${name}”` : 'Saved for this session');
  }

  function loadLoop(id) {
    if (viz.active) { toast('Exit audio visualizer to load a loop'); return; }
    const item = device.getLoop(id);
    if (!item) return;
    state.bpm = clamp(item.bpm || 96, 50, 180);
    state.scale = SCALES.some(scale => scale.id === item.scale) ? item.scale : state.scale;
    state.palette = Number.isInteger(item.palette) ? clamp(item.palette, 0, PALETTES.length - 1) : state.palette;
    state.mode = item.mode === 'flux' ? 'flux' : 'grid';
    looper.events = (item.events || []).map(event => ({ t: event.t, index: event.index, nx: event.nx, ny: event.ny, take: event.take }));
    looper.takes = item.takes || 1;
    looper.bpm = state.bpm;
    sound.setBpm(state.bpm);
    sound.setScale(state.scale);
    $('bpmValue').textContent = String(state.bpm);
    $('scaleSelect').value = state.scale;
    applyWorld(true);
    looper.start(performance.now(), false);
    updateLoopUI();
    closeApp();
    toast(`Loaded “${item.name}”`);
  }

  function exportLibrary() {
    if (!device.library.length) { toast('Nothing saved yet'); return; }
    const blob = new Blob([JSON.stringify({ app: 'kinetone', version: 1, loops: device.library }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const ok = download(url, 'kinetone-loops.json');
    setTimeout(() => URL.revokeObjectURL(url), 8000);
    toast(ok ? 'Library exported' : 'Download blocked in this context');
  }

  async function importLibrary(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const loops = Array.isArray(parsed) ? parsed : parsed.loops;
      if (!Array.isArray(loops)) throw new Error('bad shape');
      const clean = loops
        .filter(item => item && Array.isArray(item.events))
        .slice(0, 40)
        .map((item, i) => ({
          id: 'import-' + Date.now().toString(36) + '-' + i,
          name: String(item.name || `Imported ${i + 1}`).slice(0, 40),
          created: Date.now(),
          bpm: clamp(parseInt(item.bpm, 10) || 96, 50, 180),
          scale: SCALES.some(scale => scale.id === item.scale) ? item.scale : 'pent',
          mode: item.mode === 'flux' ? 'flux' : 'grid',
          palette: clamp(parseInt(item.palette, 10) || 0, 0, PALETTES.length - 1),
          beats: 8,
          takes: parseInt(item.takes, 10) || 1,
          events: item.events
            .filter(event => Number.isFinite(event.t) && Number.isInteger(event.index))
            .map(event => ({
              t: Math.max(0, event.t),
              index: clamp(event.index, 0, 25),
              nx: clamp(Number(event.nx) || 0.5, 0, 1),
              ny: clamp(Number(event.ny) || 0.4, 0, 1),
              take: parseInt(event.take, 10) || 1
            }))
        }));
      if (!clean.length) throw new Error('no loops');
      device.library = clean.concat(device.library).slice(0, 40);
      device.writeLibrary();
      renderLibrary();
      toast(`Imported ${clean.length} loop${clean.length > 1 ? 's' : ''}`);
    } catch (error) {
      toast('That file is not a Kinetone library');
    }
  }

  function resetSettings() {
    state.mode = 'grid'; state.palette = 0; state.scale = 'pent'; state.bpm = 96;
    state.trails = false; state.volume = 72; state.space = 30; state.quality = 'auto';
    sound.setScale(state.scale);
    sound.setVolume(state.volume / 100);
    sound.setSpace(state.space / 100);
    sound.setBpm(state.bpm);
    looper.setBpm(state.bpm, performance.now());
    renderer.setQuality('auto');
    $('volumeSlider').value = '72'; $('volumeValue').textContent = '72';
    $('spaceSlider').value = '30'; $('spaceValue').textContent = '30';
    $('bpmValue').textContent = '96';
    $('scaleSelect').value = 'pent';
    applyWorld(true);
    renderCapabilities();
    toast('Settings reset — saved loops kept');
  }

  /* ---------------- build UI ---------------- */

  function buildKeyboard() {
    QWERTY.forEach((row, rowIndex) => {
      const rowEl = document.querySelector(`.key-row[data-row="${rowIndex + 1}"]`);
      [...row].forEach(letter => {
        const button = document.createElement('button');
        button.className = 'keycap';
        button.type = 'button';
        button.dataset.key = letter;
        button.textContent = letter;
        button.setAttribute('aria-label', `Play ${letter}: ${VOICE_NAMES[letter.charCodeAt(0) - 65]}`);
        button.addEventListener('pointerdown', event => {
          event.preventDefault();
          sound.unlock();
          if (event.pointerType !== 'mouse') device.haptic(6);
          const rect = button.getBoundingClientRect();
          const pressure = event.pressure > 0 && event.pressure < 1 ? 0.5 + event.pressure * 0.5 : 1;
          trigger(letter, rect.left + rect.width / 2, Math.max(80, rect.top - 120), { velocity: pressure });
        });
        rowEl.appendChild(button);
      });
    });
  }

  function buildSwatches() {
    const wrap = $('swatches');
    PALETTES.forEach((palette, index) => {
      const button = document.createElement('button');
      button.className = 'swatch';
      button.type = 'button';
      button.style.setProperty('--s-bg', palette.bg);
      button.style.setProperty('--s-a', palette.accent);
      button.style.setProperty('--s-b', palette.secondary);
      button.setAttribute('aria-label', `Palette ${index + 1}: ${palette.name}`);
      button.innerHTML = '<i></i><i></i><i></i>';
      button.addEventListener('click', () => setPalette(index));
      wrap.appendChild(button);
    });
  }

  function buildScales() {
    const select = $('scaleSelect');
    SCALES.forEach(scale => {
      const option = document.createElement('option');
      option.value = scale.id;
      option.textContent = scale.name;
      select.appendChild(option);
    });
    select.value = state.scale;
  }

  function buildBeats() {
    const wrap = $('beatDots');
    for (let i = 0; i < looper.beats; i++) {
      const dot = document.createElement('span');
      if (i % 4 === 0) dot.classList.add('is-down');
      wrap.appendChild(dot);
    }
    beatDots = Array.from(wrap.children);
  }

  /* Responsive controls move rather than duplicate, preserving state/listeners. */
  function setupMobileDrawer() {
    const nav = document.querySelector('.controls');
    const panel = $('visualizerPanel');
    const navMarker = document.createComment('nav home');
    const panelMarker = document.createComment('visualizer home');
    nav.before(navMarker);
    panel.before(panelMarker);
    const mobile = window.matchMedia('(max-width: 860px)');
    function setDrawer(open) {
      body.classList.toggle('mobile-menu-open', open);
      $('mobileMenuButton').setAttribute('aria-expanded', String(open));
      $('dock').inert = mobile.matches && !open;
    }
    function sync() {
      if (mobile.matches) {
        $('mobileControlsSlot').append(nav, panel);
        setDrawer(false);
      } else {
        navMarker.after(nav);
        panelMarker.after(panel);
        setDrawer(false);
      }
    }
    $('mobileMenuButton').addEventListener('click', () => {
      const opening = !body.classList.contains('mobile-menu-open');
      setDrawer(opening);
      if (opening) $('mobileMenuClose').focus();
    });
    $('mobileMenuClose').addEventListener('click', () => { setDrawer(false); $('mobileMenuButton').focus(); });
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && mobile.matches && body.classList.contains('mobile-menu-open') && !modalOpen()) {
        event.stopImmediatePropagation(); setDrawer(false); $('mobileMenuButton').focus();
      }
    }, true);
    if (mobile.addEventListener) mobile.addEventListener('change', sync);
    else mobile.addListener(sync);
    sync();
  }

  /* ---------------- audio visualizer ---------------- */

  function showVisualizer(show) {
    $('visualizerPanel').hidden = !show;
    $('visualizerButton').setAttribute('aria-expanded', String(show));
    if (show) $('vizChoose').focus();
    else $('visualizerButton').focus();
  }

  function stopVisualizer() {
    const audio = $('vizAudio');
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (viz.url) URL.revokeObjectURL(viz.url);
    viz.url = null;
    viz.active = false;
    viz.average = 0;
    sound.setVisualizerMuted(false);
    $('vizFile').value = '';
    $('vizStatus').textContent = 'No clip selected';
    $('vizExit').disabled = true;
    $('visualizerButton').classList.remove('is-on');
    checkAudio();
    toast('Instrument mode restored');
  }

  function startVisualizer(file) {
    if (!file) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { $('vizStatus').textContent = 'Audio analysis is not supported in this browser.'; return; }
    try {
      if (!viz.context) {
        viz.context = new AC();
        viz.analyser = viz.context.createAnalyser();
        viz.analyser.fftSize = 512;
        viz.analyser.smoothingTimeConstant = 0.25;
        viz.data = new Uint8Array(viz.analyser.frequencyBinCount);
        viz.source = viz.context.createMediaElementSource($('vizAudio'));
        viz.source.connect(viz.analyser);
        viz.analyser.connect(viz.context.destination);
      }
      const audio = $('vizAudio');
      audio.pause();
      if (viz.url) URL.revokeObjectURL(viz.url);
      viz.url = URL.createObjectURL(file);
      viz.active = true;
      viz.average = 0;
      viz.lastHit = 0;
      viz.previous = null;
      viz.fluxAvg = 0;
      sound.setVisualizerMuted(true);
      if (looper.running) looper.stop();
      updateLoopUI();
      if (state.demo) toggleDemo();
      $('vizExit').disabled = false;
      $('visualizerButton').classList.add('is-on');
      $('vizStatus').textContent = file.name + ' — press play below';
      audio.src = viz.url;
      audio.load();
      if (!hasPlayed) { hasPlayed = true; $('intro').classList.add('is-gone'); }
      updateReadout('AUDIO', 'Visualizer ready');
      checkAudio();
      if (viz.context.state !== 'running') viz.context.resume().catch(() => {});
    } catch (error) {
      if (viz.active) stopVisualizer();
      $('vizStatus').textContent = 'Could not open the visualizer on this browser.';
    }
  }

  function visualizerTick(now) {
    const audio = $('vizAudio');
    if (!viz.active || !viz.analyser || audio.paused || audio.ended || viz.context.state !== 'running') return;
    viz.analyser.getByteFrequencyData(viz.data);
    const hzPerBin = viz.context.sampleRate / viz.analyser.fftSize;
    function band(low, high) {
      const start = Math.max(1, Math.floor(low / hzPerBin));
      const end = Math.min(viz.data.length, Math.max(start + 1, Math.ceil(high / hzPerBin)));
      let total = 0;
      for (let i = start; i < end; i++) total += viz.data[i];
      return total / (end - start) / 255;
    }
    const bass = band(45, 220), mids = band(220, 2000), highs = band(2000, 8000);
    // Spectral onsets: respond to new changes in all three bands rather than
    // firing at a fixed interval. This can follow faster phrases/percussion;
    // it does not isolate vocals or claim beat-perfect synchronization.
    const energy = bass * 0.35 + mids * 0.45 + highs * 0.20;
    const sensitivity = Number($('vizSensitivity').value) / 100;
    const previous = viz.previous || [bass, mids, highs];
    const flux = Math.max(0, bass - previous[0]) * 0.35 + Math.max(0, mids - previous[1]) * 0.45 + Math.max(0, highs - previous[2]) * 0.20;
    viz.previous = [bass, mids, highs];
    viz.fluxAvg = viz.fluxAvg * 0.93 + flux * 0.07;
    viz.average = viz.average * 0.94 + energy * 0.06;
    const threshold = 0.012 + (1 - sensitivity) * 0.035;
    const interval = 200 - sensitivity * 100;
    if (energy > 0.08 && flux > Math.max(threshold, viz.fluxAvg * (2.1 - sensitivity * 0.6)) && now - viz.lastHit > interval) {
      viz.lastHit = now;
      viz.hits++;
      const dominant = bass >= mids && bass >= highs ? 0 : mids >= highs ? 1 : 2;
      const choices = [[0, 5, 9, 14], [3, 7, 11, 15, 20], [2, 12, 18, 23, 25]][dominant];
      const index = choices[Math.floor(Math.random() * choices.length)];
      const x = renderer.width * (0.2 + Math.random() * 0.6);
      const y = renderer.height * (0.18 + Math.random() * 0.55);
      renderer.spawn(index, String.fromCharCode(65 + index), x, y);
      if (bass > 0.3) renderer.pulse(Math.min(0.75, bass));
    }
  }

  /* ---------------- frame loop ---------------- */

  function frame(now) {
    const tick = looper.tick(now);
    if (tick) {
      tick.events.forEach(event => {
        trigger(String.fromCharCode(65 + event.index),
          event.nx * renderer.width, event.ny * renderer.height,
          { fromLoop: true, silentUI: false, velocity: 0.9 });
      });
      if (tick.beats.length) {
        const dots = beatDots;
        tick.beats.forEach(beat => {
          renderer.pulse(beat % 4 === 0 ? 0.55 : 0.24);
          if (state.metronome) sound.metronome(beat % 4 === 0);
          const dot = dots[beat];
          if (dot) {
            dot.classList.add('is-hit');
            setTimeout(() => dot.classList.remove('is-hit'), 110);
          }
        });
      }
      $('playheadFill').style.width = (tick.progress * 100).toFixed(2) + '%';
    }
    demoTick(now);
    visualizerTick(now);
    device.pollGamepads();
    renderer.frame(now);
    frameId = requestAnimationFrame(frame);
  }

  /* ---------------- input ---------------- */

  function pointToLetter(x, y) {
    const column = Math.min(12, Math.floor((x / Math.max(1, renderer.width)) * 13));
    const row = y < renderer.height * 0.5 ? 0 : 1;
    return String.fromCharCode(65 + Math.min(25, column + row * 13));
  }

  function canvasHit(event, force) {
    if (modalOpen()) return;
    const previous = pointers.get(event.pointerId);
    const now = performance.now();
    if (!force && previous) {
      const distance = Math.hypot(event.clientX - previous.x, event.clientY - previous.y);
      if (now - previous.time < 85 && distance < 32) return;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, time: now, down: true });
    trigger(pointToLetter(event.clientX, event.clientY), event.clientX, event.clientY);
  }

  function handleAction(name) {
    const key = String(name).toLowerCase();
    switch (key) {
      case 'm': case 'mode': setMode(state.mode === 'grid' ? 'flux' : 'grid'); break;
      case 'a': openApp(); break;
      case 'palettenext': setPalette(state.palette + 1); break;
      case 'paletteprev': setPalette(state.palette - 1); break;
      case 'r': toggleRecord(); break;
      case 'p': togglePlay(); break;
      case 'u':
        toast(looper.undo() ? 'Last take removed' : 'Nothing to undo');
        updateLoopUI();
        break;
      case 'c': looper.clear(); updateLoopUI(); toast('Loop cleared'); break;
      case 'd': toggleDemo(); break;
      case 'h': toggleZen(); break;
      case 'f': toggleFullscreen(); break;
      case 's': savePng(); break;
      case 't':
        state.trails = !state.trails;
        applyWorld(false);
        toast(state.trails ? 'Trails on' : 'Trails off');
        break;
      default: break;
    }
  }

  function bindEvents() {
    window.addEventListener('resize', () => renderer.resize(), { passive: true });

    window.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (!$('helpModal').hidden) closeModal();
        else if (!$('appModal').hidden) closeApp();
        else if (state.zen) toggleZen();
        else clearStage();
        return;
      }
      trapFocus(event);
      const target = event.target;
      const tag = target && target.tagName;
      const isRange = tag === 'INPUT' && target.type === 'range';
      if ((tag === 'INPUT' && !isRange) || tag === 'SELECT' || tag === 'TEXTAREA') return;
      // a focused slider keeps its arrow keys, but letters still play notes
      if (isRange && /^(Arrow|Home$|End$|Page)/.test(event.key)) return;
      if (modalOpen()) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === '?') { event.preventDefault(); openModal(); return; }
      if (event.code === 'Space') {
        if (target && target.closest && target.closest('button, a')) return;
        event.preventDefault();
        setPalette(state.palette + 1);
        return;
      }
      if (/^[1-6]$/.test(event.key)) { setPalette(parseInt(event.key, 10) - 1); return; }
      const shiftedCode = event.code || '';
      if (event.shiftKey && /^Key[A-Z]$/.test(shiftedCode)) {
        event.preventDefault();
        handleAction(shiftedCode.slice(3).toLowerCase());
        return;
      }
      if (event.shiftKey && /^[a-z]$/i.test(event.key)) {
        event.preventDefault();
        handleAction(event.key.toLowerCase());
        return;
      }
      // event.code keeps the instrument playable on non-Latin keyboard layouts
      const code = event.code || '';
      if (!event.repeat && /^Key[A-Z]$/.test(code)) { trigger(code.slice(3)); return; }
      if (!event.repeat && /^[a-z]$/i.test(event.key)) trigger(event.key);
    });

    canvas.addEventListener('pointerdown', event => {
      sound.unlock();
      if (event.pointerType !== 'mouse') device.haptic(8);
      canvas.setPointerCapture && canvas.setPointerCapture(event.pointerId);
      canvasHit(event, true);
    });
    canvas.addEventListener('pointermove', event => {
      const pointer = pointers.get(event.pointerId);
      if (pointer && pointer.down) canvasHit(event, false);
    });
    const release = event => {
      pointers.delete(event.pointerId);
      if (canvas.releasePointerCapture && event.pointerId !== undefined) {
        try { canvas.releasePointerCapture(event.pointerId); } catch (error) { /* ignore */ }
      }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', release);

    document.querySelectorAll('#modeSwitch button').forEach(button => {
      button.addEventListener('click', () => setMode(button.dataset.setMode));
    });

    $('visualizerButton').addEventListener('click', () => showVisualizer($('visualizerPanel').hidden));
    $('vizHide').addEventListener('click', () => showVisualizer(false));
    $('vizChoose').addEventListener('click', () => $('vizFile').click());
    $('vizFile').addEventListener('change', event => startVisualizer(event.target.files[0]));
    $('vizExit').addEventListener('click', stopVisualizer);
    $('vizSensitivity').addEventListener('input', event => { $('vizSensitivityValue').textContent = event.target.value + '%'; });
    $('vizAudio').addEventListener('play', () => { if (viz.context && viz.context.state !== 'running') viz.context.resume().catch(() => { $('vizStatus').textContent = 'Audio is blocked. Tap play again or check browser sound settings.'; }); });
    $('vizAudio').addEventListener('error', () => { if (viz.active && $('vizAudio').error) $('vizStatus').textContent = 'This audio file could not be played. Try another format supported by your browser.'; });

    $('audioUnlock').addEventListener('click', () => {
      sound.unlock();
      setTimeout(() => {
        checkAudio();
        toast(sound.state === 'running' ? 'Sound enabled' : 'Still blocked — check your device sound settings');
      }, 350);
    });

    $('soundButton').addEventListener('click', () => {
      if (viz.active) { toast('Use the audio player volume in visualizer mode'); return; }
      const enabled = sound.toggle();
      checkAudio();
      $('soundButton').classList.toggle('is-on', enabled);
      $('soundButton').setAttribute('aria-pressed', String(enabled));
      $('soundLabel').textContent = enabled ? 'Sound on' : 'Sound off';
      updateReadout('AUDIO', enabled ? 'Sound on' : 'Sound off');
    });

    $('scaleSelect').addEventListener('change', event => {
      state.scale = event.target.value;
      sound.setScale(state.scale);
      syncHash();
      toast(`Scale — ${event.target.selectedOptions[0].textContent}`);
    });

    $('volumeSlider').addEventListener('input', event => {
      state.volume = parseInt(event.target.value, 10);
      $('volumeValue').textContent = String(state.volume);
      sound.setVolume(state.volume / 100);
      syncHash();
    });

    $('spaceSlider').addEventListener('input', event => {
      state.space = parseInt(event.target.value, 10);
      $('spaceValue').textContent = String(state.space);
      sound.setSpace(state.space / 100);
      syncHash();
    });

    $('trailsButton').addEventListener('click', () => handleAction('t'));
    $('fullscreenButton').addEventListener('click', toggleFullscreen);
    $('fullscreenButton2').addEventListener('click', toggleFullscreen);
    $('snapshotButton').addEventListener('click', savePng);
    $('shareButton').addEventListener('click', shareLink);

    $('recButton').addEventListener('click', toggleRecord);
    $('playButton').addEventListener('click', togglePlay);
    $('undoButton').addEventListener('click', () => handleAction('u'));
    $('clearLoopButton').addEventListener('click', () => handleAction('c'));
    $('bpmDown').addEventListener('click', () => setBpm(-2));
    $('bpmUp').addEventListener('click', () => setBpm(2));
    $('quantizeButton').addEventListener('click', () => {
      looper.quantize = !looper.quantize;
      $('quantizeButton').classList.toggle('is-on', looper.quantize);
      $('quantizeButton').setAttribute('aria-pressed', String(looper.quantize));
      toast(looper.quantize ? 'Quantize on — hits snap to the grid' : 'Quantize off — free timing');
    });
    $('metroButton').addEventListener('click', () => {
      state.metronome = !state.metronome;
      $('metroButton').classList.toggle('is-on', state.metronome);
      $('metroButton').setAttribute('aria-pressed', String(state.metronome));
    });
    $('exportButton').addEventListener('click', exportLoop);

    $('demoButton').addEventListener('click', toggleDemo);
    $('zenButton').addEventListener('click', toggleZen);
    $('demoChip').addEventListener('click', toggleDemo);
    $('zenChip').addEventListener('click', toggleZen);

    document.querySelectorAll('.fold').forEach(button => {
      button.addEventListener('click', () => {
        const column = button.closest('.dock-col');
        const folded = column.classList.toggle('is-folded');
        button.setAttribute('aria-expanded', String(!folded));
        if (!folded && window.matchMedia('(max-width: 860px)').matches) {
          column.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
        }
      });
    });
    $('helpButton').addEventListener('click', openModal);
    $('closeModal').addEventListener('click', closeModal);
    $('startButton').addEventListener('click', () => {
      $('helpModal').hidden = true;
      trigger('A', renderer.width * 0.5, renderer.height * 0.44);
    });
    $('helpModal').addEventListener('pointerdown', event => {
      if (event.target === $('helpModal')) closeModal();
    });

    $('appButton').addEventListener('click', openApp);
    $('closeApp').addEventListener('click', closeApp);
    $('appModal').addEventListener('pointerdown', event => {
      if (event.target === $('appModal')) closeApp();
    });
    $('installButton').addEventListener('click', async () => {
      const outcome = await device.promptInstall();
      renderInstall();
      if (outcome === 'accepted') toast('Installing…');
      else if (outcome === 'dismissed') toast('Install dismissed');
    });
    $('midiButton').addEventListener('click', async () => {
      const result = await device.enableMidi();
      renderCapabilities();
      renderDeviceBadge();
      if (result.ok) toast(result.count ? `${result.count} MIDI input(s) live` : 'MIDI ready — plug in a controller');
      else toast(result.reason === 'denied' ? 'MIDI permission was declined' : 'MIDI is not supported here');
    });
    $('hapticsButton').addEventListener('click', () => {
      state.haptics = !state.haptics;
      device.hapticsOn = state.haptics;
      device.haptic(14);
      renderCapabilities();
      persist();
      toast(state.haptics ? 'Haptics on' : 'Haptics off');
    });
    $('wakeButton').addEventListener('click', async () => {
      const wanted = !state.wake;
      const ok = await device.setWake(wanted);
      state.wake = ok && wanted;
      renderCapabilities();
      toast(ok ? (state.wake ? 'Screen will stay awake' : 'Screen can sleep again') : 'Wake lock was refused');
    });
    $('qualitySelect').addEventListener('change', event => {
      state.quality = event.target.value;
      renderer.setQuality(state.quality);
      persist();
      toast(`Quality — ${event.target.selectedOptions[0].textContent}`);
    });
    $('resetButton').addEventListener('click', resetSettings);
    $('saveLoopButton').addEventListener('click', saveCurrentLoop);
    $('loopName').addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); saveCurrentLoop(); }
    });
    $('libraryList').addEventListener('click', event => {
      const loadId = event.target.getAttribute('data-load');
      const deleteId = event.target.getAttribute('data-delete');
      if (loadId) loadLoop(loadId);
      else if (deleteId) { device.removeLoop(deleteId); renderLibrary(); toast('Loop deleted'); }
    });
    $('exportLibraryButton').addEventListener('click', exportLibrary);
    $('importLibraryButton').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', event => {
      importLibrary(event.target.files && event.target.files[0]);
      event.target.value = '';
    });

    $('dockToggle').addEventListener('click', () => {
      const dock = $('dock');
      const collapsed = dock.classList.toggle('is-collapsed');
      $('dockToggle').setAttribute('aria-expanded', String(!collapsed));
      $('dockToggle').setAttribute('aria-label', collapsed ? 'Show the studio panel' : 'Hide the studio panel');
    });

    $('brand').addEventListener('click', event => {
      event.preventDefault();
      renderer.clear();
      hasPlayed = false;
      $('intro').classList.remove('is-gone');
      updateReadout('KEY —', 'Ready');
    });

    document.addEventListener('fullscreenchange', () => {
      $('fullscreenButton').classList.toggle('is-on', !!document.fullscreenElement);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        cancelAnimationFrame(frameId);
      } else {
        sound.unlock();
        checkAudio();
        device.reassertWake();
        looper.resync(performance.now());
        demoNext = 0;
        frameId = requestAnimationFrame(frame);
      }
    });

    // mobile browser chrome, on-screen keyboards, foldables, rotation
    const viewport = window.visualViewport;
    const onViewport = () => {
      renderer.resize();
      document.documentElement.style.setProperty('--vv-offset', viewport ? `${Math.max(0, window.innerHeight - viewport.height)}px` : '0px');
    };
    if (viewport) {
      viewport.addEventListener('resize', onViewport, { passive: true });
      viewport.addEventListener('scroll', onViewport, { passive: true });
    }
    window.addEventListener('orientationchange', () => setTimeout(onViewport, 220), { passive: true });
    if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener) {
      window.screen.orientation.addEventListener('change', () => setTimeout(onViewport, 220));
    }

    // first gesture anywhere unlocks audio (iOS requirement)
    ['pointerdown', 'keydown', 'touchend'].forEach(type => {
      window.addEventListener(type, () => sound.unlock(), { once: true, passive: true });
    });
  }

  /* ---------------- boot ---------------- */

  loadStored();
  readHash();
  buildKeyboard();
  buildSwatches();
  buildScales();
  buildBeats();

  sound.setScale(state.scale);
  sound.setVolume(state.volume / 100);
  sound.setSpace(state.space / 100);
  sound.setBpm(state.bpm);
  looper.bpm = state.bpm;

  $('volumeSlider').value = String(state.volume);
  $('volumeValue').textContent = String(state.volume);
  $('spaceSlider').value = String(state.space);
  $('spaceValue').textContent = String(state.space);
  $('bpmValue').textContent = String(state.bpm);

  const shortScreen = window.matchMedia('(max-height: 540px)').matches;
  if (window.matchMedia('(max-width: 860px)').matches || shortScreen) {
    const loopColumn = document.querySelector('.col-loop');
    loopColumn.classList.add('is-folded');
    loopColumn.querySelector('.fold').setAttribute('aria-expanded', 'false');
  }
  if (shortScreen) $('dock').classList.add('is-collapsed');

  device.hapticsOn = state.haptics;
  renderer.setQuality(state.quality);
  applyWorld(false);
  updateLoopUI();
  bindEvents();
  setupMobileDrawer();
  renderCapabilities();
  renderDeviceBadge();
  frameId = requestAnimationFrame(frame);
  setInterval(checkAudio, 1500);

  device.initInstall(() => { renderInstall(); renderCapabilities(); });
  device.initServiceWorker(() => toast('Update ready — reload for the new version')).then(renderOffline);
  renderInstall();
  renderOffline();
  if (bootDemo) toggleDemo();

  if (reduceMotion) {
    state.trails = false;
    applyWorld(false);
    const trailsButton = $('trailsButton');
    trailsButton.disabled = true;
    trailsButton.title = 'Trails stay off while your system prefers reduced motion';
    trailsButton.style.opacity = '0.4';
  }

  // small public handle for tinkering in the console
  window.Kinetone = { renderer, sound, looper, state, device, viz, trigger, setMode, setPalette, palettes: PALETTES, scales: SCALES };
})();
