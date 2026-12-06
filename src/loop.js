/* Kinetone — two-bar loop recorder with overdub takes. */

class Looper {
  constructor(beats = 8) {
    this.beats = beats;
    this.bpm = 96;
    this.events = [];
    this.takes = 0;
    this.state = 'idle'; // idle | record | play
    this.quantize = true;
    this.startTime = 0;
    this.lastPos = -0.001;
    this.pos = 0;
  }

  get loopMs() { return (this.beats * 60000) / this.bpm; }
  get count() { return this.events.length; }
  get running() { return this.state !== 'idle'; }

  setBpm(bpm, now) {
    const fraction = this.running ? this.pos / this.loopMs : 0;
    this.bpm = bpm;
    if (this.running) {
      this.startTime = now - fraction * this.loopMs;
      this.lastPos = fraction * this.loopMs;
    }
  }

  start(now, record) {
    this.startTime = now;
    this.lastPos = -0.001;
    this.pos = 0;
    this.state = record ? 'record' : 'play';
    if (record) this.takes += 1;
  }

  stop() {
    this.state = 'idle';
    this.pos = 0;
    this.lastPos = -0.001;
  }

  resync(now) {
    if (!this.running) return;
    this.startTime = now - this.pos;
    this.lastPos = this.pos;
  }

  toggleRecord(now) {
    if (this.state === 'record') {
      this.state = this.count ? 'play' : 'idle';
      if (!this.count) this.stop();
    } else if (this.state === 'play') {
      this.state = 'record';
      this.takes += 1;
    } else {
      this.start(now, true);
    }
    return this.state;
  }

  togglePlay(now) {
    if (this.running) this.stop();
    else if (this.count) this.start(now, false);
    return this.state;
  }

  record(index, nx, ny, now) {
    if (this.state !== 'record') return;
    const ms = this.loopMs;
    let t = (now - this.startTime) % ms;
    if (this.quantize) {
      const step = ms / (this.beats * 4);
      t = Math.round(t / step) * step;
    }
    t = ((t % ms) + ms) % ms;
    this.events.push({ t, index, nx, ny, take: this.takes });
    this.events.sort((a, b) => a.t - b.t);
  }

  undo() {
    if (!this.takes) return false;
    this.events = this.events.filter(event => event.take !== this.takes);
    this.takes -= 1;
    if (!this.count && this.state === 'play') this.stop();
    return true;
  }

  clear() {
    this.events = [];
    this.takes = 0;
    this.stop();
  }

  crossed(prev, pos, t, ms) {
    if (pos >= prev) return t > prev && t <= pos;
    return t > prev || t <= pos;
  }

  tick(now) {
    if (!this.running) return null;
    const ms = this.loopMs;
    const pos = ((now - this.startTime) % ms + ms) % ms;
    const prev = this.lastPos;
    const events = [];
    const beats = [];

    for (const event of this.events) {
      if (this.crossed(prev, pos, event.t, ms)) events.push(event);
    }
    for (let b = 0; b < this.beats; b++) {
      if (this.crossed(prev, pos, (b * ms) / this.beats, ms)) beats.push(b);
    }

    this.lastPos = pos;
    this.pos = pos;
    return { events, beats, progress: pos / ms };
  }
}
