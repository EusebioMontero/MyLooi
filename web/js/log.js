// Registro de mensajes, visible en el panel de ajustes (sección «Registro»).
// Sustituye a los avisos flotantes: así no tapan la cara y quedan guardados
// para revisarlos o copiarlos.

const MAX_ENTRIES = 200;

export class Log {
  constructor() {
    this.entries = [];
    this.listeners = new Set();
  }

  add(level, text) {
    const entry = { time: new Date(), level, text: String(text) };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.shift();
    for (const fn of this.listeners) {
      try {
        fn(entry);
      } catch (err) {
        // un fallo al pintar el registro no debe romper nada
      }
    }
    return entry;
  }

  info(text) {
    return this.add('info', text);
  }

  warn(text) {
    return this.add('warn', text);
  }

  error(text) {
    return this.add('error', text);
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  clear() {
    this.entries = [];
    for (const fn of this.listeners) fn(null);
  }

  // Texto plano para copiar y pegar (por ejemplo, para enviármelo)
  toText() {
    return this.entries.map((e) => `${formatTime(e.time)} [${e.level}] ${e.text}`).join('\n');
  }
}

export function formatTime(date) {
  return date.toLocaleTimeString('es-ES', { hour12: false });
}

// Lleva al registro los errores de la consola y los que nadie captura
export function captureErrors(log) {
  for (const level of ['warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      const text = args.map(describe).join(' ');
      if (!isNoise(text)) log.add(level, text);
    };
  }
  window.addEventListener('error', (event) => {
    log.error(`${event.message} (${(event.filename || '').split('/').pop()}:${event.lineno})`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    log.error(`Promesa sin capturar: ${describe(event.reason)}`);
  });
}

// Mensajes internos de MediaPipe/TensorFlow que no son errores de verdad
// ("INFO: Created TensorFlow Lite XNNPACK delegate…", "W1206 12:00:00 gl_context.cc…")
export function isNoise(text) {
  return /^INFO: /.test(text) || /^[IW]\d{4} \d\d:\d\d:\d\d/.test(text);
}

function describe(value) {
  if (value instanceof Error) return value.message;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch (err) {
    return String(value);
  }
}

export const log = new Log();
