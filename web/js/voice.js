// Voz: escuchar (reconocimiento de voz de Chrome) y hablar (síntesis de voz).
//
// El reconocimiento de Chrome en Android usa los servicios de Google, así que
// necesita internet. La síntesis usa las voces instaladas en el móvil.

const LANG = 'es-ES';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export class Voice {
  constructor() {
    this.recognition = null;
    this.speaking = false;
    this.cancelled = false;
  }

  get canListen() {
    return !!Recognition;
  }

  get canSpeak() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  // Voces en español disponibles en el móvil
  voices() {
    if (!this.canSpeak) return [];
    return speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('es'));
  }

  // Escucha una frase. onPartial recibe el texto mientras hablas.
  // Devuelve el texto final ('' si no se oyó nada).
  listen({ onPartial } = {}) {
    if (!Recognition) {
      return Promise.reject(new Error('Este navegador no tiene reconocimiento de voz.'));
    }
    this.stop();
    return new Promise((resolve, reject) => {
      const rec = new Recognition();
      this.recognition = rec;
      rec.lang = LANG;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      let finalText = '';
      let failed = null;

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        if (onPartial) onPartial((finalText + interim).trim());
      };
      rec.onerror = (event) => {
        const messages = {
          'not-allowed': 'Permiso de micrófono denegado. Actívalo en los ajustes del sitio en Chrome.',
          'service-not-allowed': 'El reconocimiento de voz no está disponible.',
          network: 'El reconocimiento de voz necesita internet.',
          'audio-capture': 'No encuentro el micrófono.',
        };
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
          failed = new Error(messages[event.error] || `Error de reconocimiento de voz: ${event.error}`);
        }
      };
      rec.onend = () => {
        this.recognition = null;
        if (failed) reject(failed);
        else resolve(finalText.trim());
      };
      try {
        rec.start();
      } catch (err) {
        this.recognition = null;
        reject(err);
      }
    });
  }

  // Habla el texto frase a frase. onSentence(frase) se llama al empezar cada una
  // (para los subtítulos). Devuelve una promesa que termina al acabar de hablar.
  async speak(text, { voiceURI = '', pitch = 1, rate = 1, volume = 1, onSentence } = {}) {
    const sentences = splitSentences(text);
    this.cancelled = false;
    this.speaking = true;
    try {
      for (const sentence of sentences) {
        if (this.cancelled) break;
        if (onSentence) onSentence(sentence);
        await this._speakOne(sentence, { voiceURI, pitch, rate, volume });
      }
    } finally {
      this.speaking = false;
    }
  }

  _speakOne(sentence, { voiceURI, pitch, rate, volume }) {
    // Sin voz o si el móvil no avisa al terminar, esperamos lo que tardaría en leerse
    const estimate = Math.max(1200, sentence.length * 75 / rate);
    if (!this.canSpeak) return new Promise((resolve) => setTimeout(resolve, estimate));
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(sentence);
      u.lang = LANG;
      const voice = this.voices().find((v) => v.voiceURI === voiceURI) || this.voices()[0];
      if (voice) u.voice = voice;
      u.pitch = pitch;
      u.rate = rate;
      u.volume = volume;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, estimate + 4000);
      u.onend = finish;
      u.onerror = finish;
      speechSynthesis.speak(u);
    });
  }

  stop() {
    this.cancelled = true;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch (err) {
        // ya parado
      }
      this.recognition = null;
    }
    if (this.canSpeak) speechSynthesis.cancel();
  }
}

// Frases cortas: los subtítulos caben mejor y Chrome no corta textos largos
export function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
