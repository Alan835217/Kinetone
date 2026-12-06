/* Kinetone — device layer.
   Everything that makes the same page behave like an application on a phone,
   a laptop, a tablet, a TV or a console: install, offline, storage, and the
   input methods each platform actually has. */

const STORAGE_SETTINGS = 'kinetone.settings.v1';
const STORAGE_LIBRARY = 'kinetone.library.v1';

/* standard-gamepad button -> voice index (or an action name) */
const GAMEPAD_MAP = {
  0: 1, 1: 3, 2: 5, 3: 7,
  4: 0, 5: 13, 6: 2, 7: 18,
  8: 'palettePrev', 9: 'paletteNext',
  10: 'mode', 11: 'demo',
  12: 11, 13: 15, 14: 20, 15: 24
};

class DeviceLayer {
  constructor(hooks) {
    this.hooks = hooks;
    this.caps = this.detect();
    this.installEvent = null;
    this.padState = new Map();
    this.padCount = 0;
    this.axes = [0, 0];
    this.midi = null;
    this.midiCount = 0;
    this.hapticsOn = false;
    this.wakeLock = null;
    this.wakeWanted = false;
    this.swState = 'unsupported';
    this.storageOK = this.probeStorage();
    this.library = this.readLibrary();
  }

  detect() {
    const mm = query => window.matchMedia && window.matchMedia(query).matches;
    const ua = navigator.userAgent || '';
    const ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return {
      touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
      coarse: mm('(pointer: coarse)'),
      hover: mm('(hover: hover)'),
      gamepad: typeof navigator.getGamepads === 'function',
      midi: typeof navigator.requestMIDIAccess === 'function',
      vibrate: typeof navigator.vibrate === 'function',
      wakeLock: 'wakeLock' in navigator,
      share: typeof navigator.share === 'function',
      clipboard: !!(navigator.clipboard && navigator.clipboard.writeText),
      fullscreen: !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen),
      serviceWorker: 'serviceWorker' in navigator,
      standalone: mm('(display-mode: standalone)') || mm('(display-mode: window-controls-overlay)') || navigator.standalone === true,
      ios,
      cores: navigator.hardwareConcurrency || 0,
      memory: navigator.deviceMemory || 0,
      dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
      reducedMotion: mm('(prefers-reduced-motion: reduce)'),
      reducedTransparency: mm('(prefers-reduced-transparency: reduce)'),
      moreContrast: mm('(prefers-contrast: more)')
    };
  }

  probeStorage() {
    try {
      const key = '__kinetone_probe__';
      localStorage.setItem(key, '1');
      localStorage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  }

  /* ---------------- settings ---------------- */

  loadSettings() {
    if (!this.storageOK) return null;
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS);
      return raw ? JSON.parse(raw) : null;
    } catch (error) { return null; }
  }

  saveSettings(settings) {
    if (!this.storageOK) return;
    clearTimeout(this._settingsTimer);
    this._settingsTimer = setTimeout(() => {
      try { localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings)); } catch (error) { /* quota */ }
    }, 250);
  }

  /* ---------------- loop library ---------------- */

  readLibrary() {
    if (!this.storageOK) return [];
    try {
      const raw = localStorage.getItem(STORAGE_LIBRARY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) { return []; }
  }

  writeLibrary() {
    if (!this.storageOK) return false;
    try {
      localStorage.setItem(STORAGE_LIBRARY, JSON.stringify(this.library));
      return true;
    } catch (error) { return false; }
  }

  saveLoop(entry) {
    const record = Object.assign({ id: 'loop-' + Date.now().toString(36), created: Date.now() }, entry);
    this.library.unshift(record);
    if (this.library.length > 40) this.library.length = 40;
    this.writeLibrary();
    return record;
  }

  removeLoop(id) {
    this.library = this.library.filter(item => item.id !== id);
    this.writeLibrary();
  }

  getLoop(id) { return this.library.find(item => item.id === id) || null; }

  /* ---------------- install + offline ---------------- */

  initInstall(onChange) {
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      this.installEvent = event;
      onChange();
    });
    window.addEventListener('appinstalled', () => {
      this.installEvent = null;
      this.caps.standalone = true;
      onChange();
      this.hooks.toast('Kinetone installed');
    });
    if (window.matchMedia) {
      const query = window.matchMedia('(display-mode: standalone)');
      const handler = () => { this.caps.standalone = query.matches; onChange(); };
      if (query.addEventListener) query.addEventListener('change', handler);
    }
  }

  get canInstall() { return !!this.installEvent; }

  async promptInstall() {
    if (!this.installEvent) return 'unavailable';
    try {
      this.installEvent.prompt();
      const choice = await this.installEvent.userChoice;
      this.installEvent = null;
      return choice ? choice.outcome : 'dismissed';
    } catch (error) { return 'unavailable'; }
  }

  async initServiceWorker(onUpdate) {
    if (!this.caps.serviceWorker || location.protocol === 'file:') { this.swState = 'unsupported'; return; }
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      this.swState = registration.active ? 'ready' : 'installing';
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) onUpdate();
        });
      });
      await navigator.serviceWorker.ready;
      this.swState = 'ready';
    } catch (error) {
      // sandboxed iframe, private mode, or plain http — the app still runs
      this.swState = 'blocked';
    }
  }

  get offlineReady() { return this.swState === 'ready'; }

  /* ---------------- gamepad ---------------- */

  pollGamepads() {
    if (!this.caps.gamepad) return;
    let pads;
    try { pads = navigator.getGamepads(); } catch (error) { return; }
    let count = 0;
    for (const pad of pads) {
      if (!pad) continue;
      count += 1;
      const previous = this.padState.get(pad.index) || [];
      pad.buttons.forEach((button, index) => {
        const pressed = button.pressed || button.value > 0.5;
        if (pressed && !previous[index]) this.gamepadHit(index);
        previous[index] = pressed;
      });
      this.padState.set(pad.index, previous);
      if (pad.axes && pad.axes.length >= 2) this.axes = [pad.axes[0] || 0, pad.axes[1] || 0];
    }
    if (count !== this.padCount) {
      this.padCount = count;
      this.padState.clear();
      this.hooks.devicesChanged();
      this.hooks.toast(count ? 'Controller connected — buttons play voices' : 'Controller disconnected');
    }
  }

  gamepadHit(button) {
    const mapping = GAMEPAD_MAP[button];
    if (mapping === undefined) return;
    this.haptic(10);
    if (typeof mapping === 'string') { this.hooks.action(mapping); return; }
    const x = 0.5 + Math.max(-1, Math.min(1, this.axes[0])) * 0.32;
    const y = 0.45 + Math.max(-1, Math.min(1, this.axes[1])) * 0.26;
    this.hooks.note(mapping, 0.9, x, y);
  }

  /* ---------------- MIDI ---------------- */

  async enableMidi() {
    if (!this.caps.midi) return { ok: false, reason: 'unsupported' };
    try {
      this.midi = await navigator.requestMIDIAccess({ sysex: false });
      this.bindMidi();
      this.midi.onstatechange = () => this.bindMidi();
      return { ok: true, count: this.midiCount };
    } catch (error) {
      return { ok: false, reason: 'denied' };
    }
  }

  bindMidi() {
    if (!this.midi) return;
    let count = 0;
    this.midi.inputs.forEach(input => {
      count += 1;
      input.onmidimessage = event => this.onMidi(event);
    });
    if (count !== this.midiCount) {
      this.midiCount = count;
      this.hooks.devicesChanged();
    }
  }

  onMidi(event) {
    const data = event.data;
    if (!data || data.length < 2) return;
    const command = data[0] & 0xf0;
    if (command === 0x90 && data[2] > 0) {
      const index = (((data[1] - 36) % 26) + 26) % 26;
      const x = 0.18 + (index / 25) * 0.64;
      this.hooks.note(index, Math.max(0.25, data[2] / 127), x, 0.3 + ((data[1] % 5) / 5) * 0.35);
    } else if (command === 0xb0) {
      if (data[1] === 1) this.hooks.space(data[2] / 127);
      if (data[1] === 7) this.hooks.volume(data[2] / 127);
    } else if (command === 0xc0) {
      this.hooks.palette(data[1] % 6);
    }
  }

  /* ---------------- platform niceties ---------------- */

  haptic(ms) {
    if (!this.hapticsOn || !this.caps.vibrate) return;
    try { navigator.vibrate(ms); } catch (error) { /* ignore */ }
  }

  async setWake(on) {
    this.wakeWanted = on;
    if (!this.caps.wakeLock) return false;
    try {
      if (on) {
        if (this.wakeLock) return true;
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => { this.wakeLock = null; });
        return true;
      }
      if (this.wakeLock) { await this.wakeLock.release(); this.wakeLock = null; }
      return true;
    } catch (error) {
      this.wakeLock = null;
      return false;
    }
  }

  async reassertWake() {
    if (this.wakeWanted && !this.wakeLock && !document.hidden) await this.setWake(true);
  }

  async share(payload) {
    if (this.caps.share) {
      try {
        await navigator.share(payload);
        return 'shared';
      } catch (error) {
        if (error && error.name === 'AbortError') return 'cancelled';
      }
    }
    if (this.caps.clipboard) {
      try {
        await navigator.clipboard.writeText(payload.url);
        return 'copied';
      } catch (error) { /* fall through */ }
    }
    return 'manual';
  }

  async toggleFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } catch (error) { /* ignore */ }
      return 'exited';
    }
    try {
      if (el.requestFullscreen) { await el.requestFullscreen(); return 'entered'; }
      if (el.webkitRequestFullscreen) { el.webkitRequestFullscreen(); return 'entered'; }
    } catch (error) { return 'blocked'; }
    return 'unsupported';
  }

  describe() {
    const caps = this.caps;
    const input = caps.coarse ? 'touch' : caps.hover ? 'mouse / keyboard' : 'keyboard';
    const screen = `${window.screen.width}×${window.screen.height} @${caps.dpr}x`;
    const cores = caps.cores ? `${caps.cores} cores` : 'cores n/a';
    return `${input} · ${screen} · ${cores}`;
  }
}
