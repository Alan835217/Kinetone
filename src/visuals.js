/* Kinetone — visual engine.
   One shape system, two renderers:
   grid = hard-edged editorial geometry, flux = fluid additive glow. */

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const value = parseInt(full, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.shapes = [];
    this.mode = 'grid';
    this.trails = false;
    this.pulseValue = 0;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.maxShapes = 22;
    this.quality = 2;            // 2 = full, 1 = medium, 0 = lean
    this.qualityMode = 'auto';
    this.frameAvg = 16;
    this.frameCount = 0;
    this.lastFrame = 0;
    this.width = 1;
    this.height = 1;
    this.palette = null;
    this.font = (window.getComputedStyle(document.body).fontFamily || 'Helvetica, Arial, sans-serif');
    this.orbCanvas = document.createElement('canvas');
    this.orbCtx = this.orbCanvas.getContext('2d');
    this.gridCanvas = document.createElement('canvas');
    this.gridCtx = this.gridCanvas.getContext('2d');
    this.glowSprites = new Map();
    this.resize();
  }

  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    const fluxScale = [0.62, 0.74, 0.85][this.quality];
    this.dpr = Math.min(window.devicePixelRatio || 1, 2) * (this.mode === 'flux' ? fluxScale : 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = this.width + 'px';
    this.canvas.style.height = this.height + 'px';
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.orbCanvas.width = Math.max(1, Math.ceil(this.width / 4));
    this.orbCanvas.height = Math.max(1, Math.ceil(this.height / 4));
    this.gridDirty = true;
    this.dirty = true;
  }

  buildGridCache() {
    const c = this.gridCanvas;
    const ctx = this.gridCtx;
    c.width = Math.max(1, Math.round(this.width));
    c.height = Math.max(1, Math.round(this.height));
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.strokeStyle = this.palette.line;
    ctx.lineWidth = 1;
    const grid = Math.max(48, Math.min(74, this.width / 18));
    ctx.beginPath();
    for (let x = grid; x < this.width; x += grid) { ctx.moveTo(x, 0); ctx.lineTo(x, this.height); }
    for (let y = grid; y < this.height; y += grid) { ctx.moveTo(0, y); ctx.lineTo(this.width, y); }
    ctx.stroke();
    this.gridDirty = false;
  }

  setPalette(palette) {
    this.palette = palette;
    this.gridDirty = true;
    this.dirty = true;
  }

  setMode(mode) {
    if (this.mode === mode) { this.dirty = true; return; }
    this.mode = mode;
    this.resize();
  }

  setTrails(on) {
    this.trails = on;
    this.dirty = true;
  }

  clear() {
    this.shapes.length = 0;
    this.dirty = true;
  }

  pulse(strength = 1) {
    this.pulseValue = Math.min(1.4, this.pulseValue + strength);
  }

  wipe(color) {
    this.shapes.push({
      kind: 10, birth: performance.now(), duration: 820,
      x: this.width / 2, y: this.height / 2,
      size: Math.max(this.width, this.height), color, secondary: color,
      letter: '', index: 0, rotation: -0.22, particles: []
    });
  }

  spawn(index, letter, x, y) {
    const p = this.palette;
    const colors = [p.accent, p.secondary, p.third, p.fg];
    const count = this.reduceMotion ? 0 : Math.round((5 + (index % 7)) * [0.34, 0.65, 1][this.quality]);
    const shape = {
      kind: index % 10,
      birth: performance.now(),
      duration: this.reduceMotion ? 340 : 760 + (index % 5) * 160,
      x: Number.isFinite(x) ? x : this.width * (0.2 + Math.random() * 0.6),
      y: Number.isFinite(y) ? y : this.height * (0.18 + Math.random() * 0.55),
      size: Math.min(this.width, this.height) * (0.16 + Math.random() * 0.22),
      rotation: (Math.random() - 0.5) * 1.8,
      color: colors[index % colors.length],
      secondary: colors[(index + 1) % colors.length],
      index,
      letter,
      wobble: 2 + (index % 4),
      particles: Array.from({ length: count }, (_, i) => ({
        angle: (Math.PI * 2 * i / Math.max(1, count)) + Math.random() * 0.6,
        speed: 45 + Math.random() * 150,
        size: 2 + Math.random() * 7
      }))
    };
    this.shapes.push(shape);
    if (this.shapes.length > this.maxShapes) this.shapes.splice(0, this.shapes.length - this.maxShapes);
    return shape;
  }

  /* ---------------- background ---------------- */

  background(now) {
    const ctx = this.ctx;
    const p = this.palette;
    const pulse = this.pulseValue;

    if (this.mode === 'grid') {
      const smear = this.trails && !this.reduceMotion;
      const fade = smear ? 0.22 : 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = rgba(p.bg, fade);
      ctx.fillRect(0, 0, this.width, this.height);

      if (this.gridDirty) this.buildGridCache();
      ctx.save();
      // when smearing, the grid re-accumulates every frame — scale it down to match
      ctx.globalAlpha = Math.min(1, (0.34 + pulse * 0.4) * (smear ? 0.22 : 1));
      ctx.drawImage(this.gridCanvas, 0, 0, this.width, this.height);
      ctx.restore();
      return;
    }

    const fade = this.trails && !this.reduceMotion ? 0.2 : 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = rgba(p.deep, fade);
    ctx.fillRect(0, 0, this.width, this.height);

    // slow ambient orbs
    const t = now * 0.00013;
    const orbs = [
      { c: p.accent, x: 0.28 + Math.sin(t) * 0.14, y: 0.34 + Math.cos(t * 0.8) * 0.12, r: 0.62 },
      { c: p.secondary, x: 0.74 + Math.cos(t * 1.1) * 0.13, y: 0.62 + Math.sin(t * 0.9) * 0.13, r: 0.55 },
      { c: p.third, x: 0.5 + Math.sin(t * 0.6) * 0.2, y: 0.2 + Math.cos(t * 1.3) * 0.1, r: 0.48 }
    ];
    const base = (this.trails && !this.reduceMotion ? 0.03 : 0.12) * (1 + pulse * 0.8);
    const oc = this.orbCtx;
    const ow = this.orbCanvas.width;
    const oh = this.orbCanvas.height;
    const k = ow / Math.max(1, this.width);
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.clearRect(0, 0, ow, oh);
    oc.globalCompositeOperation = 'lighter';
    orbs.forEach(orb => {
      const radius = Math.max(ow, oh) * orb.r;
      const cx = ow * orb.x;
      const cy = oh * orb.y;
      const gradient = oc.createRadialGradient(cx, cy, 0, cx, cy, radius);
      gradient.addColorStop(0, rgba(orb.c, base));
      gradient.addColorStop(0.55, rgba(orb.c, base * 0.28));
      gradient.addColorStop(1, rgba(orb.c, 0));
      oc.fillStyle = gradient;
      oc.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    });
    ctx.drawImage(this.orbCanvas, 0, 0, this.width, this.height);
  }

  /* ---------------- shared helpers ---------------- */

  glowSprite(color) {
    let sprite = this.glowSprites.get(color);
    if (sprite) return sprite;
    const size = 96;
    sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const c = sprite.getContext('2d');
    const half = size / 2;
    const gradient = c.createRadialGradient(half, half, 0, half, half, half);
    gradient.addColorStop(0, rgba(color, 1));
    gradient.addColorStop(0.35, rgba(color, 0.45));
    gradient.addColorStop(1, rgba(color, 0));
    c.fillStyle = gradient;
    c.fillRect(0, 0, size, size);
    this.glowSprites.set(color, sprite);
    return sprite;
  }

  glowDot(x, y, radius, color, alpha) {
    if (alpha <= 0.002) return;
    const r = Math.max(0.6, radius);
    const ctx = this.ctx;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(this.glowSprite(color), x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }

  strokeGlow(path, color, width, alpha) {
    const ctx = this.ctx;
    const passes = [[3.4, 0.07], [1.9, 0.15], [1, 0.62]];
    for (const [mul, a] of passes) {
      ctx.beginPath();
      path();
      ctx.lineWidth = Math.max(0.6, width * mul);
      ctx.strokeStyle = rgba(color, alpha * a);
      ctx.stroke();
    }
  }

  polygonPath(sides, radius) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const angle = -Math.PI / 2 + (Math.PI * 2 * i / sides);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  blobPath(radius, lobes, phase, amount) {
    const ctx = this.ctx;
    const steps = 64;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const angle = (Math.PI * 2 * i) / steps;
      const r = radius * (1 + Math.sin(angle * lobes + phase) * amount + Math.sin(angle * (lobes + 2) - phase * 0.7) * amount * 0.4);
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  beam(width, height, color, alpha) {
    const ctx = this.ctx;
    const gradient = ctx.createLinearGradient(-width / 2, 0, width / 2, 0);
    gradient.addColorStop(0, rgba(color, 0));
    gradient.addColorStop(0.5, rgba(color, alpha));
    gradient.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(-width / 2, -height / 2, width, height);
  }

  particles(shape, raw, fade) {
    if (!shape.particles || !shape.particles.length) return;
    const ctx = this.ctx;
    const flux = this.mode === 'flux';
    ctx.save();
    if (flux) ctx.globalCompositeOperation = 'lighter';
    shape.particles.forEach(particle => {
      const distance = easeOut(raw) * particle.speed;
      const x = shape.x + Math.cos(particle.angle) * distance;
      const y = shape.y + Math.sin(particle.angle) * distance;
      const size = particle.size * (1 - raw * 0.65);
      if (flux) {
        this.glowDot(x, y, size * 3.2, shape.secondary, fade * 0.3);
      } else {
        ctx.globalAlpha = fade * 0.74;
        ctx.fillStyle = shape.secondary;
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
      }
    });
    ctx.restore();
  }

  /* ---------------- frame ---------------- */

  setQuality(mode) {
    this.qualityMode = ['auto', 'high', 'lean'].includes(mode) ? mode : 'auto';
    this.quality = this.qualityMode === 'lean' ? 0 : 2;
    this.maxShapes = [10, 16, 22][this.quality];
    if (this.shapes.length > this.maxShapes) this.shapes.splice(0, this.shapes.length - this.maxShapes);
    this.frameAvg = 16;
    this.resize();
  }

  adapt(now) {
    if (this.qualityMode !== 'auto') { this.lastFrame = now; return; }
    if (this.lastFrame) {
      const delta = Math.min(120, now - this.lastFrame);
      this.frameAvg += (delta - this.frameAvg) * 0.08;
    }
    this.lastFrame = now;
    this.frameCount += 1;
    if (this.frameCount % 75 !== 0) return;
    if (this.frameAvg > 27 && this.quality > 0) {
      this.quality -= 1;
      this.maxShapes = [10, 16, 22][this.quality];
      if (this.shapes.length > this.maxShapes) this.shapes.splice(0, this.shapes.length - this.maxShapes);
      this.frameAvg = 16;
      this.resize();
    }
  }

  frame(now) {
    this.adapt(now);
    this.pulseValue *= 0.9;
    if (this.pulseValue < 0.002) this.pulseValue = 0;
    this.background(now);

    const ctx = this.ctx;
    for (let i = this.shapes.length - 1; i >= 0; i--) {
      const shape = this.shapes[i];
      const raw = Math.max(0, Math.min(1, (now - shape.birth) / shape.duration));
      const fade = raw < 0.68 ? 1 : (1 - raw) / 0.32;
      ctx.save();
      ctx.translate(shape.x, shape.y);
      ctx.rotate(shape.rotation || 0);
      ctx.lineCap = this.mode === 'flux' ? 'round' : 'square';
      ctx.lineJoin = this.mode === 'flux' ? 'round' : 'miter';
      if (this.mode === 'flux') {
        ctx.globalCompositeOperation = 'lighter';
        this.drawFlux(shape, raw, Math.max(0, fade), now);
      } else {
        ctx.globalAlpha = Math.max(0, fade) * 0.94;
        this.drawGrid(shape, raw, Math.max(0, fade));
      }
      ctx.restore();
      this.particles(shape, raw, Math.max(0, fade));
      if (raw >= 1) this.shapes.splice(i, 1);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /* ---------------- world 1: grid ---------------- */

  drawGrid(shape, raw, fade) {
    const ctx = this.ctx;
    const p = easeOut(raw);
    const s = shape.size;

    switch (shape.kind) {
      case 0: {
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * 0.018);
        for (let i = 0; i < 4; i++) {
          ctx.globalAlpha = fade * (1 - i * 0.14);
          ctx.beginPath();
          ctx.arc(0, 0, s * (0.1 + p * (0.48 + i * 0.19)), 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = fade;
        ctx.fillStyle = shape.secondary;
        ctx.fillRect(-4, -4, 8, 8);
        break;
      }
      case 1: {
        const w = s * 2.3 * easeInOut(Math.min(1, raw * 1.6));
        ctx.fillStyle = shape.color;
        ctx.fillRect(-w / 2, -s * 0.1, w, s * 0.2);
        ctx.strokeStyle = shape.secondary;
        ctx.lineWidth = 2;
        ctx.strokeRect(-s * 0.48, -s * 0.48, s * 0.96, s * 0.96);
        break;
      }
      case 2: {
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * 0.024 * (1 - raw * 0.5));
        for (let i = 0; i < 14; i++) {
          const a = Math.PI * 2 * i / 14;
          const inner = s * (0.05 + p * 0.19);
          const outer = s * (0.16 + p * (0.35 + (i % 3) * 0.13));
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
          const offset = i * s * 0.16;
          const slide = (1 - p) * (i % 2 ? s : -s);
          ctx.globalAlpha = fade * (0.45 + Math.abs(i) * 0.08);
          ctx.fillRect(offset + slide, -s * 0.42, s * 0.1, s * (0.84 - Math.abs(i) * 0.07));
        }
        break;
      }
      case 4: {
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(5, s * 0.08);
        ctx.setLineDash([s * 0.18, s * 0.06]);
        ctx.lineDashOffset = -p * s;
        ctx.beginPath();
        ctx.arc(0, 0, s * (0.25 + p * 0.36), -Math.PI * 0.25, Math.PI * 1.42);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = shape.secondary;
        ctx.rotate(p * Math.PI);
        ctx.fillRect(s * 0.18, -s * 0.035, s * 0.42, s * 0.07);
        break;
      }
      case 5: {
        ctx.scale(0.4 + p * 0.72, 0.4 + p * 0.72);
        this.polygonPath(3 + (shape.index % 5), s * 0.54);
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * 0.025);
        ctx.stroke();
        ctx.scale(0.58, 0.58);
        ctx.rotate(-p * Math.PI);
        this.polygonPath(3 + ((shape.index + 2) % 5), s * 0.54);
        ctx.fillStyle = shape.secondary;
        ctx.fill();
        break;
      }
      case 6: {
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * 0.018);
        ctx.beginPath();
        for (let i = 0; i <= 42; i++) {
          const x = (i / 42 - 0.5) * s * 2.2;
          const envelope = Math.sin(Math.PI * i / 42);
          const y = Math.sin(i * 0.75 + p * 8) * s * 0.32 * envelope * (1 - raw * 0.35);
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
        break;
      }
      case 7: {
        ctx.fillStyle = shape.color;
        ctx.fillRect(-s * p, -s * 0.075, s * 2 * p, s * 0.15);
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = shape.secondary;
        ctx.fillRect(-s * p, -s * 0.045, s * 2 * p, s * 0.09);
        ctx.strokeStyle = this.palette.fg;
        ctx.lineWidth = 1;
        ctx.strokeRect(-s * 0.62, -s * 0.62, s * 1.24, s * 1.24);
        break;
      }
      case 8: {
        for (let i = 0; i < 18; i++) {
          const angle = Math.PI * 2 * i / 18 + p * 0.9;
          const radius = s * (0.1 + p * (0.28 + (i % 4) * 0.08));
          ctx.fillStyle = i % 3 ? shape.color : shape.secondary;
          ctx.beginPath();
          ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, Math.max(3, s * (0.045 - raw * 0.018)), 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 9: {
        ctx.font = `800 ${Math.max(90, s * 1.65)}px ${this.font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = Math.max(2, s * 0.014);
        ctx.strokeText(shape.letter, 0, s * 0.08);
        ctx.globalAlpha = fade * 0.18;
        ctx.fillStyle = shape.secondary;
        ctx.fillText(shape.letter, s * 0.06 * (1 - p), -s * 0.04 * (1 - p));
        break;
      }
      case 10: {
        const span = shape.size * 2.2;
        ctx.fillStyle = shape.color;
        ctx.globalAlpha = fade * 0.13;
        ctx.fillRect(-span, -span * 0.08, span * 2 * p, span * 0.16);
        break;
      }
    }
  }

  /* ---------------- world 2: flux ---------------- */

  drawFlux(shape, raw, fade, now) {
    const ctx = this.ctx;
    const p = easeOut(raw);
    const s = shape.size;
    fade *= 0.62; // headroom: additive blending clips to white very quickly
    const breathe = 1 + Math.sin(now * 0.004 + shape.index) * 0.04;

    switch (shape.kind) {
      case 0: {
        for (let i = 0; i < 4; i++) {
          const radius = s * (0.12 + p * (0.44 + i * 0.2)) * breathe;
          const alpha = fade * (0.55 - i * 0.1);
          this.strokeGlow(() => ctx.arc(0, 0, radius, 0, Math.PI * 2), i % 2 ? shape.secondary : shape.color, Math.max(1.4, s * 0.016), alpha);
        }
        this.glowDot(0, 0, s * 0.3 * (1 - raw * 0.4), shape.color, fade * 0.55);
        break;
      }
      case 1: {
        const w = s * 2.8 * easeInOut(Math.min(1, raw * 1.5));
        this.beam(w, s * 0.5, shape.color, fade * 0.3);
        this.beam(w * 0.8, s * 0.12, shape.secondary, fade * 0.55);
        this.glowDot(0, 0, s * 0.42, shape.color, fade * 0.3);
        break;
      }
      case 2: {
        const rays = 16;
        const inner = s * (0.06 + p * 0.16);
        const burst = odd => () => {
          for (let i = 0; i < rays; i++) {
            if ((i % 4 === 0) !== odd) continue;
            const a = Math.PI * 2 * i / rays + p * 0.3;
            const outer = s * (0.18 + p * (0.34 + (i % 3) * 0.16));
            ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
            ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
          }
        };
        const width = Math.max(1.2, s * 0.016 * (1 - raw * 0.4));
        this.strokeGlow(burst(false), shape.color, width, fade * 0.6);
        this.strokeGlow(burst(true), shape.secondary, width, fade * 0.6);
        this.glowDot(0, 0, s * 0.34 * (1 - raw * 0.5), shape.secondary, fade * 0.5);
        break;
      }
      case 3: {
        for (let i = -3; i <= 3; i++) {
          const slide = (1 - p) * (i % 2 ? s * 0.8 : -s * 0.8);
          const x = i * s * 0.19 + slide;
          const h = s * (0.95 - Math.abs(i) * 0.1);
          const gradient = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
          const color = i % 2 ? shape.secondary : shape.color;
          gradient.addColorStop(0, rgba(color, 0));
          gradient.addColorStop(0.5, rgba(color, fade * (0.4 - Math.abs(i) * 0.04)));
          gradient.addColorStop(1, rgba(color, 0));
          ctx.fillStyle = gradient;
          const w = s * 0.16;
          ctx.fillRect(x - w / 2, -h / 2, w, h);
        }
        break;
      }
      case 4: {
        const radius = s * (0.26 + p * 0.38) * breathe;
        const start = -Math.PI * 0.3 + p * 1.2;
        const end = start + Math.PI * 1.55;
        this.strokeGlow(() => ctx.arc(0, 0, radius, start, end), shape.color, Math.max(2, s * 0.045), fade * 0.6);
        const headX = Math.cos(end) * radius;
        const headY = Math.sin(end) * radius;
        this.glowDot(headX, headY, s * 0.22, shape.secondary, fade * 0.7);
        this.glowDot(0, 0, s * 0.16, shape.color, fade * 0.3);
        break;
      }
      case 5: {
        const scale = (0.45 + p * 0.7) * breathe;
        const radius = s * 0.55 * scale;
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 1.25);
        gradient.addColorStop(0, rgba(shape.color, fade * 0.55));
        gradient.addColorStop(0.6, rgba(shape.color, fade * 0.22));
        gradient.addColorStop(1, rgba(shape.color, 0));
        this.blobPath(radius, shape.wobble, now * 0.002 + shape.index, 0.13);
        ctx.fillStyle = gradient;
        ctx.fill();
        this.blobPath(radius * 0.62, shape.wobble + 1, -now * 0.0026, 0.16);
        ctx.fillStyle = rgba(shape.secondary, fade * 0.3);
        ctx.fill();
        break;
      }
      case 6: {
        const width = s * 2.4;
        const wave = (offset, amp) => () => {
          for (let i = 0; i <= 48; i++) {
            const x = (i / 48 - 0.5) * width;
            const envelope = Math.sin(Math.PI * i / 48);
            const y = Math.sin(i * 0.42 + p * 7 + offset) * amp * envelope * (1 - raw * 0.3);
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
        };
        this.strokeGlow(wave(0, s * 0.34), shape.color, Math.max(1.6, s * 0.03), fade * 0.6);
        this.strokeGlow(wave(1.6, s * 0.22), shape.secondary, Math.max(1, s * 0.018), fade * 0.4);
        break;
      }
      case 7: {
        const w = s * 2.2 * p;
        this.beam(w, s * 0.34, shape.color, fade * 0.3);
        ctx.rotate(Math.PI / 2);
        this.beam(w * 0.85, s * 0.24, shape.secondary, fade * 0.3);
        ctx.rotate(-Math.PI / 2);
        this.glowDot(0, 0, s * 0.36, shape.color, fade * 0.34);
        break;
      }
      case 8: {
        const count = 12;
        for (let i = 0; i < count; i++) {
          const angle = Math.PI * 2 * i / count + p * 1.1;
          const radius = s * (0.12 + p * (0.3 + (i % 4) * 0.09));
          const color = i % 3 ? shape.color : shape.secondary;
          for (let ghost = 0; ghost < 2; ghost++) {
            const a = angle - ghost * 0.09;
            this.glowDot(Math.cos(a) * radius, Math.sin(a) * radius,
              s * (0.09 - raw * 0.03) * (1 - ghost * 0.22), color, fade * (0.5 - ghost * 0.15));
          }
        }
        break;
      }
      case 9: {
        const size = Math.max(90, s * 1.7) * (0.9 + p * 0.18);
        ctx.font = `800 ${size}px ${this.font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = rgba(shape.color, 0.9);
        ctx.shadowBlur = 46;
        ctx.fillStyle = rgba(shape.color, fade * 0.34);
        ctx.fillText(shape.letter, 0, s * 0.06);
        ctx.shadowBlur = 0;
        ctx.fillStyle = rgba(shape.secondary, fade * 0.16);
        ctx.fillText(shape.letter, s * 0.05 * (1 - p), -s * 0.03 * (1 - p));
        break;
      }
      case 10: {
        const radius = shape.size * (0.2 + p * 1.1);
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
        gradient.addColorStop(0, rgba(shape.color, fade * 0.22));
        gradient.addColorStop(0.7, rgba(shape.color, fade * 0.07));
        gradient.addColorStop(1, rgba(shape.color, 0));
        ctx.fillStyle = gradient;
        ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
        break;
      }
    }
  }

  snapshot() {
    try { return this.canvas.toDataURL('image/png'); } catch (error) { return null; }
  }
}
