// Acciones de la persona, juntando lo que ve la percepción (cara, manos y
// objetos). Son reglas sencillas, pensadas para un robot de escritorio:
//
//   comer     comida o cubierto cerca de la boca, o la mano en la boca y masticar
//   beber     taza, vaso o botella cerca de la boca
//   móvil     ve un móvil (y si está junto a la oreja: hablando por teléfono)
//   leer      ve un libro
//   bostezar  boca muy abierta un buen rato, sin masticar
//   saludar   mano abierta levantada
//   gestos    👍 👎 ✌️ 🤟 ☝️ ✊ (los reconoce el modelo de manos)
//   beso      labios fruncidos ("morritos")
//   guiño     un ojo cerrado y el otro abierto

import { FOOD, DRINKS, UTENSILS, withArticle } from './objects.js';

export const ACTION_LABELS = {
  eating: 'comiendo',
  drinking: 'bebiendo',
  phone: 'mirando el móvil',
  calling: 'hablando por teléfono',
  reading: 'leyendo',
  yawn: 'bostezando',
  wave: 'saludando',
  thumbsUp: 'pulgar arriba',
  thumbsDown: 'pulgar abajo',
  victory: 'haciendo la V',
  loveSign: 'haciendo «te quiero» con la mano',
  pointing: 'señalando hacia arriba',
  fist: 'enseñando el puño',
  kiss: 'lanzando un beso',
  wink: 'guiñando un ojo',
};

// Acciones que duran (estado) y las que son un momento (evento)
const STATES = ['eating', 'drinking', 'calling', 'phone', 'reading'];
const HOLD_MS = { eating: 5000, drinking: 3000, calling: 3000, phone: 3000, reading: 4000 };

const GESTURES = {
  Thumb_Up: 'thumbsUp',
  Thumb_Down: 'thumbsDown',
  Victory: 'victory',
  ILoveYou: 'loveSign',
  Pointing_Up: 'pointing',
  Closed_Fist: 'fist',
  Open_Palm: 'wave',
};

const COOLDOWN_MS = 4000; // el mismo evento no se repite antes de esto
const CHEW_WINDOW_MS = 4000;
const YAWN_MS = 1200;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const center = (o) => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });

// ¿El objeto está junto a un punto? (con margen relativo al tamaño de la cara)
function near(o, p, margin) {
  return p.x > o.x - margin && p.x < o.x + o.w + margin && p.y > o.y - margin && p.y < o.y + o.h + margin;
}

export class ActionReader {
  constructor() {
    this.reset();
  }

  reset() {
    this.until = {};      // estado → hasta cuándo se mantiene
    this.detail = {};     // estado → objeto (p. ej. "una manzana")
    this.lastEvent = {};  // evento → cuándo se dio
    this.jaw = [];        // [{ t, v }] apertura de la boca
    this.jawBase = 0.05;
    this.mouthNearAt = -Infinity; // última vez que había mano o comida en la boca
    this.foodSeen = null;         // { name, at }
    this.gestureStreak = { name: null, n: 0 };
    this.handsAt = 0;     // para contar cada lectura de las manos una sola vez
    this.puckerStreak = 0;
    this.yawnFrom = null;
    this.current = null;  // estado actual (el más importante)
  }

  // Devuelve una lista de eventos nuevos: [{ type, detail? }]
  update({ face, hands = [], objects = [] }, now) {
    const events = [];
    const fire = (type, detail = null) => {
      if (now - (this.lastEvent[type] ?? -Infinity) < COOLDOWN_MS) return;
      this.lastEvent[type] = now;
      events.push({ type, detail });
    };
    const hold = (type, detail = null) => {
      const was = this.until[type] && now < this.until[type];
      this.until[type] = now + HOLD_MS[type];
      if (detail) this.detail[type] = detail;
      if (!was) fire(type, detail || this.detail[type] || null);
    };

    const fresh = (x, ms = 1500) => x && now - x.at < ms;
    const faceOk = fresh(face);
    const fw = faceOk ? face.width : 0.25;

    // --- Cara: boca, masticar, bostezo, beso, guiño ---
    if (faceOk) {
      const b = face.bs;
      const jaw = b.jawOpen || 0;
      this.jaw.push({ t: now, v: jaw });
      while (this.jaw.length && now - this.jaw[0].t > CHEW_WINDOW_MS) this.jaw.shift();
      if (jaw < this.jawBase + 0.1) this.jawBase += (jaw - this.jawBase) * 0.05;

      // Bostezo: boca muy abierta y quieta un buen rato
      if (jaw > 0.5) {
        if (this.yawnFrom == null) this.yawnFrom = now;
        else if (now - this.yawnFrom > YAWN_MS && this.chewCycles() === 0) fire('yawn');
      } else {
        this.yawnFrom = null;
      }

      // Beso: morritos dos veces seguidas, con la boca cerrada
      const pucker = b.mouthPucker || 0;
      this.puckerStreak = pucker > 0.55 && jaw < 0.25 ? this.puckerStreak + 1 : 0;
      if (this.puckerStreak >= 2) fire('kiss');

      // Guiño: un ojo bastante más cerrado que el otro (y sin sonreír mucho,
      // que al sonreír se entornan los dos)
      const l = b.eyeBlinkLeft || 0;
      const r = b.eyeBlinkRight || 0;
      if (Math.abs(l - r) > 0.4 && Math.max(l, r) > 0.5 && Math.min(l, r) < 0.3) {
        fire('wink', l > r ? 'left' : 'right');
      }
    }

    // --- Objetos y manos junto a la boca ---
    let foodNear = null;
    let drinkNear = null;
    let phone = null;
    let book = null;
    for (const o of objects) {
      if (o.score < 0.4) continue;
      if (FOOD.has(o.name)) this.foodSeen = { name: o.name, at: now };
      if (faceOk) {
        if ((FOOD.has(o.name) || UTENSILS.has(o.name)) && near(o, face.mouth, fw * 0.35)) foodNear = foodNear || o;
        if (DRINKS.has(o.name) && near(o, face.mouth, fw * 0.3)) drinkNear = drinkNear || o;
      }
      if (o.name === 'cell phone') phone = phone || o;
      if (o.name === 'book') book = book || o;
    }
    let handAtMouth = false;
    if (faceOk) {
      for (const h of hands) {
        if (!fresh(h)) continue;
        // Puntas del pulgar, índice y corazón
        if ([4, 8, 12].some((i) => h.points[i] && dist(h.points[i], face.mouth) < fw * 0.45)) handAtMouth = true;
      }
    }
    if (foodNear || handAtMouth) this.mouthNearAt = now;

    // Comer: algo en la boca hace poco y masticar (o abrir la boca)
    const recentMouth = now - this.mouthNearAt < 2500;
    const chewing = this.chewCycles() >= 2;
    const opened = faceOk && (face.bs.jawOpen || 0) > this.jawBase + 0.15;
    if (drinkNear) {
      hold('drinking', withArticle(drinkNear.name, 'un'));
    } else if (recentMouth && (chewing || (opened && foodNear)) && (foodNear || this.foodSeen || chewing)) {
      const food = foodNear && FOOD.has(foodNear.name) ? foodNear.name : this.foodSeen && now - this.foodSeen.at < 8000 ? this.foodSeen.name : null;
      hold('eating', food ? withArticle(food, 'un') : null);
    }

    // Móvil: junto a la oreja = hablando por teléfono
    if (phone && phone.score >= 0.45) {
      const ear = faceOk && (near(phone, face.cheekR, fw * 0.25) || near(phone, face.cheekL, fw * 0.25));
      hold(ear ? 'calling' : 'phone');
    }
    if (book && book.score >= 0.45) hold('reading');

    // --- Gestos de las manos (solo con lecturas nuevas) ---
    const handsAt = hands.length ? hands[0].at : 0;
    const newHands = handsAt !== this.handsAt;
    this.handsAt = handsAt;
    let gesture = null;
    for (const h of hands) {
      if (!fresh(h) || !h.gesture || h.score < 0.6) continue;
      // La mano abierta solo cuenta como saludo si está levantada
      if (h.gesture === 'Open_Palm' && faceOk && h.points[0].y > face.mouth.y + fw * 0.3) continue;
      gesture = GESTURES[h.gesture] || null;
      if (gesture) break;
    }
    if (newHands || !hands.length) {
      if (gesture && gesture === this.gestureStreak.name) this.gestureStreak.n++;
      else this.gestureStreak = { name: gesture, n: gesture ? 1 : 0 };
      if (gesture && this.gestureStreak.n === 2) fire(gesture);
    }

    // Estado actual: el primero de la lista que siga vigente
    this.current = STATES.find((s) => this.until[s] && now < this.until[s]) || null;
    return events;
  }

  // Veces que ha abierto y cerrado la boca en los últimos segundos
  chewCycles() {
    let cycles = 0;
    let open = false;
    for (const { v } of this.jaw) {
      if (!open && v > this.jawBase + 0.1) open = true;
      else if (open && v < this.jawBase + 0.04) {
        open = false;
        cycles++;
      }
    }
    return cycles;
  }

  // Texto para la interfaz y la IA: "comiendo (una manzana)"
  describe(now) {
    const s = this.current;
    if (!s || now >= this.until[s]) return null;
    return this.detail[s] ? `${ACTION_LABELS[s]} (${this.detail[s]})` : ACTION_LABELS[s];
  }
}
