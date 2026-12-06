// Modo espejo: los ojos copian tu cara como si fueran tu reflejo.
//
// De los rasgos de MediaPipe (blendshapes) sacamos, para cada ojo, cuánto está
// abierto, si sonríe (párpado de abajo en arco), si frunce el ceño o pone cara
// de pena (inclinación del párpado) y si abre mucho los ojos. También copia el
// giro de la cabeza y la boca (que en este modo aparece debajo de los ojos).
//
// Izquierda y derecha: MediaPipe nombra los rasgos desde la persona
// (eyeBlinkRight = su ojo derecho). En un espejo, tu ojo derecho aparece a tu
// derecha, que es el ojo de la derecha de la pantalla. Si la cámara ya da la
// imagen en espejo (ajuste "Invertir izquierda/derecha" desactivado), se
// cambia de lado.

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
// 0 por debajo de a, 1 por encima de b
const ramp = (v, a, b) => clamp((v - a) / (b - a), 0, 1);

export class MirrorMapper {
  constructor() {
    this.blinkBase = { Left: 0.1, Right: 0.1 }; // ojos abiertos de esta persona
    this.pitchBase = null;
  }

  // face: resumen de perception.js. mirrorX: ajuste de la mirada.
  // Devuelve { l, r, gaze: {x, y}, mouth: {open, smile, pucker} }
  map(face, { mirrorX = true, gain = 1.3 } = {}) {
    const b = face.bs;
    const g = (k) => b[k] || 0;
    const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
    const frown = (g('mouthFrownLeft') + g('mouthFrownRight')) / 2;
    const jaw = g('jawOpen');
    const innerUp = g('browInnerUp');

    const eye = (side) => {
      // Aprende cómo tiene esta persona los ojos abiertos (solo cuando lo están)
      const blink = g(`eyeBlink${side}`);
      if (blink < this.blinkBase[side] + 0.15) this.blinkBase[side] += (blink - this.blinkBase[side]) * 0.05;
      const closed = ramp(blink - this.blinkBase[side], 0.12, 0.45);
      const wide = g(`eyeWide${side}`);
      const squint = g(`eyeSquint${side}`);
      const browDown = g(`browDown${side}`);
      const browUp = g(`browOuterUp${side}`);
      return {
        open: clamp(1 - closed * 0.94, 0.06, 1),
        sx: 1 + smile * 0.08 + wide * 0.08,
        sy: 1 + wide * 0.22 + browUp * 0.12 + (jaw > 0.3 ? 0.06 : 0) - squint * 0.08,
        bottom: clamp(smile * 0.85 + squint * 0.15, 0, 0.82),
        top: clamp(browDown * 0.55 + innerUp * frown * 0.4, 0, 0.6),
        tilt: clamp(browDown * 1.4 - innerUp * 1.1 - frown * 0.6, -1, 1),
        round: 0.3 + wide * 0.15 + smile * 0.12,
      };
    };

    // Tu ojo derecho → ojo de la derecha de la pantalla (con cámara sin espejo)
    const right = eye('Right');
    const left = eye('Left');
    const [l, r] = mirrorX ? [left, right] : [right, left];

    // Giro de la cabeza: en espejo, si giras a tu derecha, él gira a su izquierda
    // (que en la pantalla también es la derecha)
    if (this.pitchBase == null) this.pitchBase = face.pitch;
    this.pitchBase += (face.pitch - this.pitchBase) * 0.01;
    const sx = mirrorX ? -1 : 1;
    const gaze = {
      x: clamp(sx * face.yaw * gain, -1, 1),
      y: clamp((face.pitch - this.pitchBase) * 4 * gain, -1, 1),
    };

    const mouth = {
      open: ramp(jaw, 0.05, 0.6),
      smile: clamp(smile - frown, -1, 1),
      pucker: ramp(g('mouthPucker'), 0.3, 0.8),
    };
    return { l, r, gaze, mouth };
  }
}
