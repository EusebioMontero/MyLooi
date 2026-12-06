// Ojos animados del robot, dibujados en un <canvas>.
//
// Cada expresión es un conjunto de parámetros (tamaño, párpados, redondez,
// temblor, saltitos…). Puede tener valores distintos para cada ojo (l = el de
// la izquierda de la pantalla, r = el de la derecha) y una forma especial
// (corazón o espiral). Los ojos pasan de una expresión a otra de forma suave,
// parpadean solos y miran hacia donde les digas con setGaze(x, y) (-1..1).

const BASE = { sx: 1, sy: 1, top: 0, tilt: 0, bottom: 0, low: 0, round: 0.3, shake: 0, hop: 0, open: 1 };

// top: párpado superior (0 = nada, 1 = cerrado). tilt: inclinación del párpado
// (+ enfadado, - triste). bottom: párpado inferior curvo (ojos en arco).
// low: párpado inferior recto (ojos entornados). shake: temblor. hop: saltitos.
// open: cuánto está abierto el ojo (lo usa el modo espejo para copiar parpadeos).
// shape: 'heart' | 'spiral'.
const EXPRESSIONS = {
  neutral:    {},
  happy:      { sx: 1.06, bottom: 0.5, round: 0.42 },
  excited:    { sx: 1.12, sy: 1.04, bottom: 0.48, round: 0.45, hop: 1 },
  content:    { sx: 1.08, sy: 0.9, bottom: 0.8, round: 0.45 },
  love:       { shape: 'heart', sx: 1.12, sy: 1.05, hop: 0.35 },
  wink:       { l: { sx: 1.06, bottom: 0.5, round: 0.42 }, r: { sx: 1.08, sy: 0.9, bottom: 0.82, round: 0.45 } },
  sad:        { sy: 0.92, top: 0.3, tilt: -0.9, round: 0.32 },
  angry:      { sy: 0.92, top: 0.3, tilt: 0.9, round: 0.24 },
  annoyed:    { l: { top: 0.42 }, r: { top: 0.5 }, round: 0.26 },
  surprised:  { sx: 1.12, sy: 1.16, round: 0.48 },
  scared:     { sx: 0.8, sy: 0.84, top: 0.1, tilt: -0.5, round: 0.5, shake: 1 },
  curious:    { l: { sx: 1.12, sy: 1.14, round: 0.42 }, r: { sx: 0.9, sy: 0.84, top: 0.14, tilt: -0.3 } },
  suspicious: { l: { top: 0.5, low: 0.18 }, r: { top: 0.34, low: 0.18 }, tilt: 0.25, round: 0.28 },
  focused:    { top: 0.2, low: 0.15, round: 0.38 },
  bored:      { sy: 0.95, top: 0.5, round: 0.3 },
  sleepy:     { sx: 1.04, top: 0.58, tilt: -0.15 },
  sleeping:   { sx: 1.08, top: 0.94 },
  dizzy:      { shape: 'spiral', sx: 1.05, sy: 1.05 },
};

export const EXPRESSION_NAMES = Object.keys(EXPRESSIONS);

// Parámetros finales de cada ojo para una expresión
function targetFor(name, side) {
  const e = EXPRESSIONS[name] || EXPRESSIONS.neutral;
  const { l, r, shape, ...common } = e;
  return { ...BASE, ...common, ...(side < 0 ? l : r) };
}

import { drawProps, drawMouth, PROP_DURATIONS } from './props.js';

const MAX_DPR = 1.5; // más resolución no se nota y gasta batería

// Efecto 3D: la cabeza es una esfera y los ojos van pegados a su superficie.
// Mirar a un lado = girar la esfera, así que los ojos se desplazan, el que se
// aleja se estrecha y encoge, y el que se acerca crece.
const DEG = Math.PI / 180;
const EYE_ANGLE = 22 * DEG; // separación de cada ojo respecto al centro de la cara
const MAX_YAW = 45 * DEG;   // giro máximo a izquierda/derecha
const MAX_PITCH = 20 * DEG; // giro máximo arriba/abajo
const CAMERA = 4;           // distancia del observador, en radios de la esfera (perspectiva)
const DAMPING = 0.7;        // < 1: la mirada se pasa un pelín al llegar y vuelve

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function heartPath(ctx, x, y, w, h) {
  // Corazón dentro del recuadro (x, y) - (x + w, y + h)
  const top = y + h * 0.3;
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y + h);
  ctx.bezierCurveTo(x - w * 0.15, y + h * 0.55, x + w * 0.02, y - h * 0.05, x + w / 2, top);
  ctx.bezierCurveTo(x + w * 0.98, y - h * 0.05, x + w * 1.15, y + h * 0.55, x + w / 2, y + h);
  ctx.closePath();
}

export class Eyes {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    // Los ojos se dibujan primero en un lienzo aparte y luego se copian con
    // brillo; así el brillo sigue la forma real (con párpados incluidos).
    this.off = document.createElement('canvas');
    this.offCtx = this.off.getContext('2d');

    this.color = '#38e1ff';
    this.glow = true;

    this.gaze = { x: 0, y: 0 };
    this.gazeVel = { x: 0, y: 0 };
    this.gazeTarget = { x: 0, y: 0 };
    this.gazeSpeed = 14; // cuanto mayor, más rápido llega la mirada al objetivo

    this.depth = 1;     // intensidad del efecto 3D (0 = ojos planos)
    this.glint = true;  // reflejo de luz en los ojos
    this.talking = false; // mientras habla, los ojos laten con la voz
    this.talkAmt = 0;

    this.exprName = 'neutral';
    this.eyeL = targetFor('neutral', -1);
    this.eyeR = targetFor('neutral', 1);
    this.exprSpeed = 7;
    this.shape = null;        // forma actual (null = ojo normal)
    this.pendingShape = null; // forma que se pondrá a mitad del próximo parpadeo

    this.blinkEnabled = true;
    this.blinkDur = 190; // ms
    this.blinkT = -1; // -1 = sin parpadeo en curso
    this.doubleBlink = false;
    this.nextBlinkAt = performance.now() + 1500;

    this.bounceY = 0;
    this.bounceV = 0;
    this.time = 0;
    this.zzz = false;
    this.caption = null; // { text, from, until }
    this.props = new Map(); // objetos que acompañan a los ojos (boca, oreja, "?"…)
    this.lift = 0;       // subir los ojos (fracción de alto), p. ej. con el formulario abierto
    this.liftCur = 0;
    this.custom = null;  // modo espejo: { l, r } con los parámetros de cada ojo
    this.mouth = null;   // modo espejo: { open, smile, pucker } (null = sin boca)
    this.mouthCur = null;

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    for (const c of [this.canvas, this.off]) {
      c.width = w;
      c.height = h;
    }
    this.W = w;
    this.H = h;
  }

  setGaze(x, y) {
    const nx = clamp(x, -1, 1);
    const ny = clamp(y, -1, 1);
    // Como las personas: un cambio grande de mirada a veces va con parpadeo
    const jump = Math.hypot(nx - this.gazeTarget.x, ny - this.gazeTarget.y);
    if (jump > 0.8 && Math.random() < 0.35) this.blink();
    this.gazeTarget.x = nx;
    this.gazeTarget.y = ny;
  }

  setExpression(name) {
    if (!EXPRESSIONS[name] || name === this.exprName) return;
    this.exprName = name;
    const shape = EXPRESSIONS[name].shape || null;
    if (shape !== this.shape) {
      // El cambio de forma se esconde dentro de un parpadeo
      this.pendingShape = shape;
      this.blink(true);
    }
  }

  // Modo espejo: parámetros de cada ojo puestos desde fuera ({ l, r } o null)
  setCustom(params) {
    this.custom = params;
    if (params && this.shape) {
      this.pendingShape = null; // sin corazones ni espirales
      this.blink(true);
    }
  }

  setMouth(mouth) {
    this.mouth = mouth;
    if (!mouth) this.mouthCur = null;
  }

  setColor(color) {
    this.color = color;
  }

  setGlow(on) {
    this.glow = !!on;
  }

  blink(force = false) {
    if (this.blinkT < 0 && (this.blinkEnabled || force)) this.blinkT = 0;
  }

  // Pequeño salto (por ejemplo, cuando le tocas)
  bounce(strength = 1) {
    this.bounceV -= 0.9 * strength;
  }

  // Muestra un objeto (ver props.js). ms: duración (null = hasta hideProp).
  // delay: retraso en ms antes de aparecer.
  showProp(name, ms = undefined, delay = 0) {
    const now = performance.now();
    const dur = ms === undefined ? PROP_DURATIONS[name] : ms;
    this.props.set(name, { from: now + delay, until: dur == null ? Infinity : now + delay + dur });
  }

  hideProp(name) {
    this.props.delete(name);
  }

  // Texto corto bajo los ojos, p. ej. "¡Hola, Eusebio!"
  say(text, ms = 2500) {
    const now = performance.now();
    this.caption = { text, from: now, until: now + ms };
  }

  update(dt, now) {
    this.time += dt;

    // Mirada: un muelle amortiguado. Arranca rápido, se pasa un poco y se asienta,
    // que es lo que hace que el movimiento parezca vivo. Pasos pequeños para que
    // sea estable aunque el móvil vaya a tirones.
    const k = this.gazeSpeed * this.gazeSpeed;
    const c = 2 * DAMPING * this.gazeSpeed;
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      for (const axis of ['x', 'y']) {
        const a = k * (this.gazeTarget[axis] - this.gaze[axis]) - c * this.gazeVel[axis];
        this.gazeVel[axis] += a * h;
        this.gaze[axis] += this.gazeVel[axis] * h;
      }
    }

    // Expresión: interpolamos cada parámetro de cada ojo
    // (en modo espejo, más rápido: tiene que seguir tus parpadeos)
    const ke = 1 - Math.exp(-dt * (this.custom ? 22 : this.exprSpeed));
    for (const [eye, side] of [[this.eyeL, -1], [this.eyeR, 1]]) {
      const target = this.custom ? { ...BASE, ...this.custom[side < 0 ? 'l' : 'r'] } : targetFor(this.exprName, side);
      for (const key in target) eye[key] += (target[key] - eye[key]) * ke;
    }
    if (this.mouth) {
      if (!this.mouthCur) this.mouthCur = { ...this.mouth };
      const km = 1 - Math.exp(-dt * 18);
      for (const key in this.mouth) this.mouthCur[key] += (this.mouth[key] - this.mouthCur[key]) * km;
    }

    // Parpadeo automático
    if (this.blinkEnabled && this.blinkT < 0 && now >= this.nextBlinkAt) {
      this.blinkT = 0;
      this.doubleBlink = Math.random() < 0.15;
    }
    if (this.blinkT >= 0) {
      this.blinkT += dt * 1000;
      // Con el ojo cerrado cambiamos de forma (corazón, espiral…)
      if (this.pendingShape !== this.shape && this.blinkT >= this.blinkDur * 0.4) {
        this.shape = this.pendingShape;
      }
      if (this.blinkT >= this.blinkDur) {
        this.blinkT = -1;
        if (this.doubleBlink) {
          this.doubleBlink = false;
          this.nextBlinkAt = now + 90;
        } else {
          this.nextBlinkAt = now + 1800 + Math.random() * 4200;
        }
      }
    }

    this.liftCur += (this.lift - this.liftCur) * (1 - Math.exp(-dt * 6));
    this.talkAmt += ((this.talking ? 1 : 0) - this.talkAmt) * (1 - Math.exp(-dt * 8));

    // Rebote (muelle amortiguado)
    this.bounceV += (-140 * this.bounceY - 11 * this.bounceV) * dt;
    this.bounceY += this.bounceV * dt;
  }

  // 1 = ojo abierto, ~0 = cerrado
  openness() {
    if (this.blinkT < 0) return 1;
    const p = clamp(this.blinkT / this.blinkDur, 0, 1);
    const closing = p < 0.4 ? p / 0.4 : 1 - (p - 0.4) / 0.6;
    return 1 - 0.94 * easeInOut(closing);
  }

  draw() {
    const { ctx, off, offCtx: o, W, H } = this;
    o.clearRect(0, 0, W, H);

    const t = this.time;
    const breathe = 1 + 0.012 * Math.sin(t * 1.6);
    const baseH = Math.min(H * 0.42, W * 0.3);
    const baseW = baseH * 0.62;
    const spacing = baseW * 1.15; // del centro de la pantalla al centro de cada ojo
    const gx = this.gaze.x;
    const gy = this.gaze.y;
    const depth = this.depth;

    // Con el 3D al mínimo, los ojos solo se desplazan (como antes)
    const cx = W / 2 + gx * W * 0.14 * (1 - depth);
    const cy = H / 2 + gy * H * 0.13 * (1 - depth) + this.bounceY * H - this.liftCur * H;
    const open = this.openness();

    // Giro de la "cabeza" y tamaño de la esfera
    const yaw = gx * MAX_YAW * depth;
    const pitch = gy * MAX_PITCH * depth;
    const R = spacing / Math.sin(EYE_ANGLE);
    const D = R * CAMERA;
    const z0 = R * Math.cos(EYE_ANGLE);

    // Al moverse rápido, los ojos se estiran en la dirección del movimiento
    const speed = Math.abs(this.gazeVel.x);
    const stretch = 1 + Math.min(0.22, speed * 0.02);
    // Hablando: los ojos se aplastan y estiran un poco, como sílabas
    const syllables = (0.5 + 0.5 * Math.sin(t * 17)) * (0.6 + 0.4 * Math.sin(t * 5.3));
    const squash = (1 - Math.min(0.12, speed * 0.01)) * (1 - 0.1 * this.talkAmt * syllables);

    const centers = [];
    for (const [e, side] of [[this.eyeL, -1], [this.eyeR, 1]]) {
      // Posición del ojo en la esfera girada y proyectada con perspectiva
      const a = side * EYE_ANGLE + yaw;
      const z = R * Math.cos(a) * Math.cos(pitch);
      const persp = (D - z0) / (D - z);                                // más cerca = más grande
      const fore = Math.max(0.22, Math.cos(a) / Math.cos(EYE_ANGLE)); // de lado = más estrecho
      const ex = R * Math.sin(a) * persp;
      const ey = R * Math.cos(a) * Math.sin(pitch) * persp;

      const w = baseW * e.sx * fore * persp * breathe * stretch;
      const h = baseH * e.sy * persp * Math.cos(pitch) * breathe * squash * open * clamp(e.open, 0.04, 1.2);
      // Temblor (asustado) y saltitos (emocionado)
      const shakeX = e.shake * baseW * 0.05 * Math.sin(t * 47 + side * 1.7);
      const shakeY = e.shake * baseH * 0.025 * Math.sin(t * 59 + side);
      const hop = e.hop * baseH * 0.09 * Math.abs(Math.sin(t * 7.5));
      const x = cx + ex + shakeX;
      const y = cy + ey + shakeY - hop;
      this.drawEye(o, x, y, w, h, side, e);
      centers.push({ x, y });
    }

    // Objetos (boca, oreja, nariz, símbolos…) en el mismo lienzo, para que brillen igual
    if (this.props.size || this.mouthCur) {
      const [l, r] = centers;
      const L = { left: l, right: r, cx: (l.x + r.x) / 2, cy: (l.y + r.y) / 2, bw: baseW, bh: baseH, W, H, color: this.color };
      if (this.props.size) drawProps(o, this.props, L, performance.now());
      if (this.mouthCur) drawMouth(o, L, this.mouthCur);
    }

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (this.glow) {
      ctx.shadowColor = this.color;
      ctx.shadowBlur = baseH * 0.12;
    }
    ctx.drawImage(off, 0, 0);
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';

    if (this.zzz) this.drawZzz(centers[1], baseW, baseH);
    if (this.caption) this.drawCaption(baseH);
  }

  drawEye(o, x, y, w, h, side, e) {
    if (this.shape === 'heart') return this.drawHeart(o, x, y, w, h);
    if (this.shape === 'spiral') return this.drawSpiral(o, x, y, w, h, side);

    const left = x - w / 2;
    const right = x + w / 2;
    const top = y - h / 2;
    const bottom = y + h / 2;

    o.save();
    o.fillStyle = this.color;
    roundRectPath(o, left, top, w, h, Math.min(w, h) * e.round);
    o.fill();

    // Reflejo: se mueve al revés que la mirada, como en una superficie curva.
    // 'source-atop' hace que solo se pinte dentro del ojo.
    if (this.glint && this.depth > 0 && h > w * 0.3) {
      o.globalCompositeOperation = 'source-atop';
      o.fillStyle = `rgba(255, 255, 255, ${0.5 * this.depth})`;
      o.beginPath();
      o.ellipse(
        x - w * 0.2 - this.gaze.x * w * 0.12,
        y - h * 0.24 + e.top * h * 0.75 - this.gaze.y * h * 0.08, // por debajo del párpado
        w * 0.13,
        h * 0.085,
        -0.35,
        0,
        Math.PI * 2,
      );
      o.fill();
    }

    // Los párpados "borran" parte del ojo
    o.globalCompositeOperation = 'destination-out';
    o.fillStyle = '#000';

    // Párpado superior, con inclinación (enfadado / triste)
    if (e.top > 0.005 || Math.abs(e.tilt) > 0.005) {
      const inner = clamp(e.top + e.tilt * 0.22, -0.2, 1.2);
      const outer = clamp(e.top - e.tilt * 0.22, -0.2, 1.2);
      // El lado interior es el que mira al centro de la pantalla
      const yLeft = top + (side < 0 ? outer : inner) * h;
      const yRight = top + (side < 0 ? inner : outer) * h;
      o.beginPath();
      o.moveTo(left - 4, top - 4);
      o.lineTo(right + 4, top - 4);
      o.lineTo(right + 4, yRight);
      o.lineTo(left - 4, yLeft);
      o.closePath();
      o.fill();
    }

    // Párpado inferior recto: ojos entornados
    if (e.low > 0.005) {
      o.fillRect(left - 4, bottom - e.low * h, w + 8, e.low * h + 4);
    }

    // Párpado inferior curvo: deja los ojos en forma de arco (cara feliz)
    if (e.bottom > 0.005) {
      const rx = w * 0.72;
      const ry = h * 0.7;
      const edge = bottom - e.bottom * h;
      o.beginPath();
      o.ellipse(x, edge + ry, rx, ry, 0, 0, Math.PI * 2);
      o.fill();
    }

    o.restore();
  }

  drawHeart(o, x, y, w, h) {
    const pulse = 1 + 0.07 * Math.max(0, Math.sin(this.time * 7));
    const size = Math.max(w * 1.45, h * 0.75) * pulse;
    const hh = size * 0.92 * Math.max(0.06, h / (w * 1.6));
    o.save();
    o.fillStyle = this.color;
    heartPath(o, x - size / 2, y - hh / 2, size, Math.min(size * 0.92, hh));
    o.fill();
    o.restore();
  }

  drawSpiral(o, x, y, w, h, side) {
    const r = Math.min(w, h) * 0.55;
    if (r < 2) return;
    const turns = 3;
    const rot = this.time * 6 * side;
    o.save();
    o.strokeStyle = this.color;
    o.lineWidth = Math.max(2, r * 0.18);
    o.lineCap = 'round';
    o.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * turns * Math.PI * 2;
      const rr = (r * i) / 120;
      const px = x + Math.cos(a + rot) * rr;
      const py = y + Math.sin(a + rot) * rr;
      if (i === 0) o.moveTo(px, py);
      else o.lineTo(px, py);
    }
    o.stroke();
    o.restore();
  }

  drawZzz(eye, baseW, baseH) {
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = this.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const p = (this.time * 0.35 + i / 3) % 1;
      const size = baseH * (0.1 + p * 0.12);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85;
      ctx.font = `bold ${Math.round(size)}px system-ui, sans-serif`;
      ctx.fillText('z', eye.x + baseW * (0.55 + p * 0.6), eye.y - baseH * (0.35 + p * 0.55));
    }
    ctx.restore();
  }

  drawCaption(baseH) {
    const { ctx, W, H, caption } = this;
    const now = performance.now();
    if (now >= caption.until) {
      this.caption = null;
      return;
    }
    const fadeIn = Math.min(1, (now - caption.from) / 250);
    const fadeOut = Math.min(1, (caption.until - now) / 400);
    ctx.save();
    ctx.globalAlpha = Math.min(fadeIn, fadeOut);
    ctx.fillStyle = this.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Que quepa: si no entra en una línea, se parte en dos; si aún no entra, se encoge
    const maxW = W * 0.92;
    let size = Math.round(baseH * 0.2);
    const font = (s) => `600 ${s}px system-ui, sans-serif`;
    ctx.font = font(size);
    let lines = [caption.text];
    if (ctx.measureText(caption.text).width > maxW) {
      lines = splitInTwo(caption.text);
      size = Math.round(size * 0.85);
      ctx.font = font(size);
    }
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (widest > maxW) {
      size = Math.floor((size * maxW) / widest);
      ctx.font = font(size);
    }
    const lineH = size * 1.2;
    // Con los ojos subidos (formulario abierto abajo), el subtítulo va arriba
    const bottom = this.liftCur > 0.05
      ? Math.max(size * 0.8, H * 0.05) + (lines.length - 1) * lineH + size * 0.5
      : H - Math.max(size * 0.8, H * 0.06);
    lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, bottom - (lines.length - 1 - i) * lineH);
    });
    ctx.restore();
  }
}

// Parte un texto en dos líneas por el espacio más cercano a la mitad
function splitInTwo(text) {
  const mid = text.length / 2;
  let best = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  return best < 0 ? [text] : [text.slice(0, best), text.slice(best + 1)];
}
