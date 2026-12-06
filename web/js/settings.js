// Ajustes del robot, guardados en el navegador (localStorage).
// Si el almacenamiento no está disponible, se usan los valores por defecto.

const KEY = 'mylooi.settings.v1';

export const DEFAULTS = Object.freeze({
  mirrorX: true,      // la cámara frontal ve la escena al revés que tú
  mirrorY: false,
  gain: 1.3,          // cuánto se mueven los ojos respecto a tu posición
  offsetX: 0,         // corrige que la cámara no esté en el centro de la pantalla
  offsetY: 0,
  detectHz: 6,        // detecciones por segundo (bájalo si los ojos van a tirones)
  glow: true,
  depth3d: 1,         // efecto 3D al mirar a los lados (0 = ojos planos)
  glint: true,        // reflejo de luz en los ojos
  color: '#38e1ff',
  volume: 0.8,         // volumen de los silbidos
  sfx: true,           // pitidos en las reacciones (saludar, toques, sustos…)
  recogThreshold: 0.5, // tolerancia al reconocer: más alto = acepta parecidos más lejanos
  see: true,        // reconocer tu ánimo y lo que haces
  objects: true,    // reconocer objetos y comentarlos
  aiComments: true, // comentar los objetos con la IA (si está configurada)
  mirror: false,    // modo espejo
  wake: true,       // escuchar siempre la palabra para llamarle
  wakeSensitivity: 1, // más alto = le llama más fácilmente (y también se confunde más)
});

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    return { ...DEFAULTS, ...(raw ? JSON.parse(raw) : {}) };
  } catch (err) {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch (err) {
    // Sin almacenamiento: los ajustes duran hasta recargar la página
  }
}

export function resetSettings() {
  try {
    localStorage.removeItem(KEY);
  } catch (err) {
    // nada que hacer
  }
  return { ...DEFAULTS };
}
