// Objetos y símbolos que acompañan a los ojos en algunos gestos:
// boca que lanza un beso, oreja que escucha, nariz que olfatea, "?", "!",
// gota de sudor, lágrimas, enfado, notas musicales, bocadillo de pensar,
// corazones y estrellas de mareo.
//
// Se dibujan con el color de los ojos en el mismo lienzo, así que también brillan.
// Cada objeto recibe L (posición de la cara) y su edad en segundos.

// Duración por defecto (ms). null = hasta que se quite (oreja, bocadillo)
export const PROP_DURATIONS = {
  kiss: 1700,
  nose: 1900,
  ear: null,
  thought: null,
  question: 2200,
  exclaim: 1200,
  sweat: 1800,
  tear: 2400,
  anger: 2000,
  notes: 2600,
  hearts: 2200,
  stars: 2600,
};

export const PROP_NAMES = Object.keys(PROP_DURATIONS);

const TAU = Math.PI * 2;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

// Aparece y desaparece suavemente (p: progreso 0..1; null = sin final)
function fade(p, age) {
  const fadeIn = clamp(age / 0.18, 0, 1);
  const fadeOut = p == null ? 1 : clamp((1 - p) / 0.15, 0, 1);
  return Math.min(fadeIn, fadeOut);
}

function heart(o, x, y, size) {
  const w = size;
  const h = size * 0.9;
  const left = x - w / 2;
  const top = y - h / 2;
  o.beginPath();
  o.moveTo(x, top + h);
  o.bezierCurveTo(left - w * 0.15, top + h * 0.55, left + w * 0.02, top - h * 0.05, x, top + h * 0.3);
  o.bezierCurveTo(left + w * 0.98, top - h * 0.05, left + w * 1.15, top + h * 0.55, x, top + h);
  o.closePath();
  o.fill();
}

function drop(o, x, y, size) {
  // Gota: punta arriba y redonda abajo
  o.beginPath();
  o.moveTo(x, y - size);
  o.quadraticCurveTo(x + size * 0.75, y - size * 0.1, x + size * 0.55, y + size * 0.35);
  o.arc(x, y + size * 0.3, size * 0.55, 0.1, Math.PI - 0.1);
  o.quadraticCurveTo(x - size * 0.75, y - size * 0.1, x, y - size);
  o.closePath();
  o.fill();
}

function star(o, x, y, r, rot) {
  o.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) o.moveTo(px, py);
    else o.lineTo(px, py);
  }
  o.closePath();
  o.fill();
}

function note(o, x, y, s, double) {
  // Nota musical: cabeza ovalada, plica y corchete
  o.save();
  o.beginPath();
  o.ellipse(x, y, s * 0.32, s * 0.22, -0.4, 0, TAU);
  o.fill();
  o.lineWidth = s * 0.1;
  o.lineCap = 'round';
  o.beginPath();
  o.moveTo(x + s * 0.28, y - s * 0.05);
  o.lineTo(x + s * 0.28, y - s * 1.05);
  if (double) {
    o.lineTo(x + s * 1.05, y - s * 1.25);
    o.lineTo(x + s * 1.05, y - s * 0.25);
    o.stroke();
    o.beginPath();
    o.ellipse(x + s * 0.78, y - s * 0.2, s * 0.32, s * 0.22, -0.4, 0, TAU);
    o.fill();
  } else {
    o.quadraticCurveTo(x + s * 0.75, y - s * 0.85, x + s * 0.7, y - s * 0.45);
    o.stroke();
  }
  o.restore();
}

// --- Cada objeto -------------------------------------------------------------

const DRAW = {
  // Boca que frunce los labios, hace "mua" y lanza un corazón
  kiss(o, L, age, p) {
    const { bh } = L;
    const mx = L.cx;
    const my = Math.min(L.cy + bh * 0.72, L.H - bh * 0.2);
    const lips = p < 0.25 ? easeOut(p / 0.25) : p < 0.42 ? 1 : p < 0.5 ? 0.8 : clamp(1 - (p - 0.5) / 0.35, 0, 1);
    if (lips > 0.02) {
      o.save();
      o.translate(mx, my);
      o.scale(lips * 1.7, lips * 1.7);
      // Labio de arriba con dos bultitos (arco de cupido) y el de abajo más carnoso
      o.beginPath();
      for (const s of [-1, 1]) o.ellipse(s * bh * 0.035, -bh * 0.032, bh * 0.058, bh * 0.045, s * 0.35, 0, TAU);
      o.fill();
      o.beginPath();
      o.ellipse(0, bh * 0.04, bh * 0.085, bh * 0.058, 0, 0, TAU);
      o.fill();
      o.globalCompositeOperation = 'destination-out';
      o.lineWidth = bh * 0.018;
      o.beginPath();
      o.moveTo(-bh * 0.06, bh * 0.005);
      o.quadraticCurveTo(0, bh * 0.025, bh * 0.06, bh * 0.005);
      o.stroke();
      o.restore();
    }
    if (p >= 0.45) {
      const q = (p - 0.45) / 0.55;
      o.save();
      o.globalAlpha *= 1 - clamp((q - 0.6) / 0.4, 0, 1);
      heart(o, mx + q * bh * 0.8, my - q * bh * 0.95, bh * (0.12 + 0.2 * easeOut(q)));
      o.restore();
    }
  },

  // Oreja al lado de la cara, con ondas de sonido que le llegan
  ear(o, L, age) {
    const { bh } = L;
    const eh = bh * 0.5;
    const ew = eh * 0.55;
    const ex = Math.min(L.right.x + L.bw * 1.05, L.W - ew * 1.9);
    const ey = L.cy;
    o.save();
    o.lineCap = 'round';
    o.lineWidth = bh * 0.06;
    o.beginPath();
    o.ellipse(ex, ey, ew / 2, eh / 2, 0, -Math.PI * 0.62, Math.PI * 0.62);
    o.stroke();
    o.lineWidth = bh * 0.04;
    o.beginPath();
    o.ellipse(ex - ew * 0.05, ey - eh * 0.06, ew * 0.24, eh * 0.24, 0, -Math.PI * 0.55, Math.PI * 0.45);
    o.stroke();
    // Ondas que se acercan a la oreja
    o.lineWidth = bh * 0.03;
    for (let i = 0; i < 3; i++) {
      const phase = (age * 1.1 + i / 3) % 1;
      o.globalAlpha = Math.sin(phase * Math.PI) * 0.85 * L.alpha;
      o.beginPath();
      o.arc(ex, ey, ew * (1.75 - phase * 0.9), -0.55, 0.55);
      o.stroke();
    }
    o.restore();
  },

  // Nariz que olfatea, con olores ondulados que suben hacia ella
  nose(o, L, age, p) {
    const { bh } = L;
    const nx = L.cx;
    const ny = Math.min(L.cy + bh * 0.64, L.H - bh * 0.16);
    const sniff = p < 0.85 ? 1 + 0.16 * Math.abs(Math.sin(age * 11)) : 1;
    o.save();
    o.translate(nx, ny);
    o.scale(sniff * 1.6, 1.6 / sniff);
    o.beginPath();
    o.ellipse(0, 0, bh * 0.1, bh * 0.065, 0, 0, TAU);
    o.fill();
    o.globalCompositeOperation = 'destination-out';
    for (const s of [-1, 1]) {
      o.beginPath();
      o.ellipse(s * bh * 0.035, bh * 0.015, bh * 0.016, bh * 0.012, 0, 0, TAU);
      o.fill();
    }
    o.restore();
    // Olores
    o.save();
    o.lineWidth = bh * 0.03;
    o.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const phase = (age * 0.9 + i / 3) % 1;
      o.globalAlpha = Math.sin(phase * Math.PI) * 0.8 * L.alpha;
      const sx = nx - bh * (0.85 - phase * 0.45) + i * bh * 0.1;
      const sy = ny + bh * (0.32 - phase * 0.24);
      o.beginPath();
      for (let k = 0; k <= 12; k++) {
        const u = k / 12;
        const px = sx + u * bh * 0.3;
        const py = sy - u * bh * 0.14 + Math.sin(u * TAU * 1.5 + age * 6) * bh * 0.03;
        if (k === 0) o.moveTo(px, py);
        else o.lineTo(px, py);
      }
      o.stroke();
    }
    o.restore();
  },

  // Bocadillo de pensamiento con puntos suspensivos que se animan
  thought(o, L, age) {
    const { bh } = L;
    const bx = Math.min(L.right.x + L.bw * 0.85, L.W - bh * 0.35);
    const by = Math.max(L.right.y - bh * 0.78, bh * 0.28);
    o.save();
    // Burbujitas que suben hasta la nube
    for (let i = 0; i < 2; i++) {
      o.beginPath();
      o.arc(bx - bh * (0.28 - i * 0.12), by + bh * (0.36 - i * 0.14), bh * (0.03 + i * 0.02), 0, TAU);
      o.fill();
    }
    // Nube
    o.beginPath();
    const puffs = [[-0.16, 0.02, 0.1], [0, -0.05, 0.13], [0.17, 0.01, 0.1], [0.05, 0.07, 0.11], [-0.08, 0.08, 0.09]];
    for (const [dx, dy, r] of puffs) {
      o.moveTo(bx + dx * bh + r * bh, by + dy * bh);
      o.arc(bx + dx * bh, by + dy * bh, r * bh, 0, TAU);
    }
    o.fill();
    // Puntos suspensivos (se "borran" de la nube para que se vean)
    o.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 3; i++) {
      const on = Math.floor(age * 3) % 4 > i;
      if (!on) continue;
      o.beginPath();
      o.arc(bx + (i - 1) * bh * 0.09, by + bh * 0.02, bh * 0.025, 0, TAU);
      o.fill();
    }
    o.restore();
  },

  question(o, L, age) {
    textSymbol(o, L, '?', age, Math.sin(age * 4) * L.bh * 0.03);
  },

  exclaim(o, L, age) {
    const pop = age < 0.25 ? 1.5 - easeOut(age / 0.25) * 0.5 : 1;
    textSymbol(o, L, '!', age, 0, pop);
  },

  // Gota de sudor que resbala por un lado de la cabeza
  sweat(o, L, age, p) {
    const { bh } = L;
    drop(o, L.left.x - L.bw * 0.8, L.left.y - bh * 0.32 + easeOut(p) * bh * 0.28, bh * 0.11);
  },

  // Lágrimas que caen de los ojos
  tear(o, L, age) {
    const { bh } = L;
    for (const [eye, offset] of [[L.left, 0], [L.right, 0.5]]) {
      const t = (age * 0.8 + offset) % 1;
      o.save();
      o.globalAlpha = (1 - t) * L.alpha;
      drop(o, eye.x + L.bw * 0.15, eye.y + bh * 0.42 + t * t * bh * 0.5, bh * 0.09);
      o.restore();
    }
  },

  // Símbolo de enfado (la "vena" de los cómics) que late
  anger(o, L, age) {
    const { bh } = L;
    const s = bh * 0.16 * (1 + 0.15 * Math.abs(Math.sin(age * 8)));
    const ax = Math.min(L.right.x + L.bw * 0.65, L.W - s);
    const ay = Math.max(L.right.y - bh * 0.6, s);
    o.save();
    o.translate(ax, ay);
    o.lineWidth = s * 0.22;
    o.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      o.save();
      o.rotate((k * Math.PI) / 2);
      o.beginPath();
      o.moveTo(s * 0.18, s * 0.75);
      o.quadraticCurveTo(s * 0.18, s * 0.18, s * 0.75, s * 0.18);
      o.stroke();
      o.restore();
    }
    o.restore();
  },

  // Notas musicales que suben bailando
  notes(o, L, age) {
    const { bh } = L;
    for (let i = 0; i < 3; i++) {
      const t = (age * 0.55 + i / 3) % 1;
      o.save();
      o.globalAlpha = Math.sin(t * Math.PI) * L.alpha;
      const x = Math.min(L.right.x + L.bw * (0.75 + i * 0.25), L.W - bh * 0.15) + Math.sin(age * 3 + i) * bh * 0.05;
      note(o, x, L.cy + bh * (0.25 - t * 0.75), bh * 0.17, i === 1);
      o.restore();
    }
  },

  // Corazoncitos que suben alrededor de la cara
  hearts(o, L, age) {
    const { bh } = L;
    const spots = [[L.left.x - L.bw * 0.7, 0.1], [L.right.x + L.bw * 0.7, 0.45], [L.cx, 0.75], [L.left.x - L.bw * 0.2, 0.3]];
    spots.forEach(([x, offset], i) => {
      const t = (age * 0.6 + offset) % 1;
      o.save();
      o.globalAlpha = Math.sin(t * Math.PI) * L.alpha;
      heart(o, x + Math.sin(age * 3 + i) * bh * 0.04, L.cy + bh * (0.35 - t * 0.9), bh * (0.12 + 0.05 * (i % 2)));
      o.restore();
    });
  },

  // Estrellitas que dan vueltas sobre la cabeza (mareo)
  stars(o, L, age) {
    const { bh } = L;
    const cy = Math.max(L.cy - bh * 0.72, bh * 0.15);
    for (let i = 0; i < 3; i++) {
      const a = age * 3 + (i * TAU) / 3;
      const depth = (Math.sin(a) + 1) / 2; // las de delante más grandes
      o.save();
      o.globalAlpha = (0.45 + 0.55 * depth) * L.alpha;
      star(o, L.cx + Math.cos(a) * L.bw * 1.3, cy + Math.sin(a) * bh * 0.1, bh * (0.075 + 0.05 * depth), age * 2);
      o.restore();
    }
  },
};

function textSymbol(o, L, char, age, dy = 0, scale = 1) {
  const { bh } = L;
  const size = bh * 0.4 * scale;
  const x = Math.min(L.right.x + L.bw * 0.7, L.W - size * 0.6);
  const y = Math.max(L.right.y - bh * 0.6 + dy, size * 0.6);
  o.save();
  o.font = `800 ${Math.round(size)}px system-ui, sans-serif`;
  o.textAlign = 'center';
  o.textBaseline = 'middle';
  o.fillText(char, x, y);
  o.restore();
}

// Dibuja todos los objetos activos. props: Map nombre → { from, until }
export function drawProps(o, props, L, now) {
  for (const [name, prop] of props) {
    if (now >= prop.until) {
      props.delete(name);
      continue;
    }
    if (now < prop.from || !DRAW[name]) continue;
    const age = (now - prop.from) / 1000;
    const p = isFinite(prop.until) ? (now - prop.from) / (prop.until - prop.from) : null;
    const alpha = fade(p, age);
    o.save();
    o.globalAlpha = alpha;
    o.fillStyle = L.color;
    o.strokeStyle = L.color;
    DRAW[name](o, { ...L, alpha }, age, p == null ? 0 : p);
    o.restore();
  }
}

// Boca del modo espejo: copia la tuya. m = { open 0..1, smile -1..1, pucker 0..1 }
export function drawMouth(o, L, m) {
  const bh = L.bh;
  const cx = L.cx;
  const cy = Math.min(L.cy + bh * 0.74, L.H - bh * 0.22);
  const open = clamp(m.open, 0, 1);
  const smile = clamp(m.smile, -1, 1);
  const pucker = clamp(m.pucker, 0, 1);
  const hw = bh * 0.2 * (1 - pucker * 0.6) * (1 + Math.max(0, smile) * 0.25);
  const corner = cy - smile * bh * 0.09;                          // comisuras arriba al sonreír
  const top = cy - open * bh * 0.05 + smile * bh * 0.015;
  const bottom = cy + open * bh * 0.3 + Math.max(0, smile) * bh * 0.1 + pucker * bh * 0.06;
  o.save();
  o.fillStyle = L.color;
  o.strokeStyle = L.color;
  o.lineWidth = bh * 0.04;
  o.lineCap = 'round';
  o.lineJoin = 'round';
  o.beginPath();
  o.moveTo(cx - hw, corner);
  o.quadraticCurveTo(cx, top * 2 - (corner + cy) / 2, cx + hw, corner);
  o.quadraticCurveTo(cx, bottom * 2 - (corner + cy) / 2, cx - hw, corner);
  o.closePath();
  if (open > 0.08 || pucker > 0.3) o.fill();
  o.stroke();
  if (open > 0.25) {
    // Hueco de la boca abierta
    o.globalCompositeOperation = 'destination-out';
    o.beginPath();
    o.ellipse(cx, (top + bottom) / 2 + bh * 0.01, hw * 0.62, Math.max(1, (bottom - top) * 0.3), 0, 0, TAU);
    o.fill();
  }
  o.restore();
}
