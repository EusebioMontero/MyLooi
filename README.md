# MyLooi

Robot de escritorio casero inspirado en [LOOI](https://looirobot.com): un móvil antiguo
(Honor 8) pone la cara, la cámara y el cerebro, y una base con un ESP32 y dos motores lo mueve.

## Estado

- [x] **Fase 1 – Cara**: ojos animados que te siguen con la cámara frontal (`web/`)
- [ ] **Fase 2 – Base**: ESP32 + motores N20 controlados por Bluetooth (BLE) desde la web (`firmware/`)
- [ ] **Fase 3 – Seguimiento**: la base gira para tenerte siempre delante
- [ ] **Fase 4 – Voz y LLM**: habla contigo y decide movimientos y emociones
- [ ] **Piezas 3D** de la base y del soporte del móvil (`hardware/`)

## Estructura

```
web/        App del móvil: cara, cámara y (más adelante) voz y BLE. HTML + JS, sin compilar.
firmware/   Código del ESP32 de la base.
hardware/   Piezas para imprimir en 3D y lista de componentes.
```

## Probarlo en el móvil

1. La primera vez, activa GitHub Pages: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   Cada `push` a `main` que toque `web/` vuelve a publicar la web.
2. Abre en Chrome del Honor 8: **https://eusebiomontero.github.io/MyLooi/**
3. Toca la pantalla y acepta el permiso de cámara.
4. Opcional: menú de Chrome → **Añadir a pantalla de inicio**. Así se abre a pantalla completa y en horizontal.

La primera vez descarga unos 10 MB (MediaPipe y el modelo de caras); después tira de caché.

## Ajustes

Toca la pantalla y aparece **⚙** arriba a la derecha. El panel muestra la cámara con el recuadro
de la cara detectada, las detecciones por segundo y el ánimo del robot.

| Si pasa esto… | Prueba esto |
| --- | --- |
| Los ojos miran hacia el lado contrario al tuyo | Activa o desactiva **Invertir horizontal** |
| En la vista previa la imagen sale girada | Apúntalo: hay que rotar las coordenadas en `tracker.js` |
| Los ojos se mueven poco o demasiado | Cambia la **Sensibilidad** |
| Estando centrado, los ojos no miran al frente | Ajusta la **Corrección horizontal / vertical** (la cámara no está en el centro de la pantalla) |
| La animación va a tirones | Baja las **Detecciones por segundo** o quita el **Brillo** |

Los ajustes se guardan en el navegador.

## Cómo se comporta

| Situación | Reacción |
| --- | --- |
| Te ve | Te sigue con la mirada |
| Apareces tras un rato sin verte | Se sorprende y se alegra |
| Te acercas mucho | Pone cara feliz |
| Le tocas la pantalla | Da un saltito y se alegra |
| No hay nadie | Mira alrededor de vez en cuando |
| 30 s sin nadie | Le entra sueño |
| 75 s sin nadie | Se duerme (Zzz) hasta que vuelvas o le toques |

## Desarrollo

No hay dependencias ni paso de compilación. Para probar en el ordenador:

```bash
python3 -m http.server -d web 8000
# abre http://localhost:8000 (la cámara solo funciona en localhost o con HTTPS)
```

Para depurar en el propio móvil: activa la depuración USB, conéctalo al PC y abre
`chrome://inspect` en el Chrome del ordenador. En la consola tienes `window.mylooi`
con `eyes`, `behavior`, `tracker` y `settings`. Por ejemplo:

```js
mylooi.behavior.force('angry', performance.now(), 5000)
```

### Archivos de la web

| Archivo | Qué hace |
| --- | --- |
| `js/eyes.js` | Dibuja los ojos, las expresiones, el parpadeo y la mirada |
| `js/behavior.js` | Decide expresión y hacia dónde mirar según lo que ve |
| `js/tracker.js` | Cámara frontal y detección de caras con MediaPipe |
| `js/settings.js` | Ajustes guardados en el navegador |
| `js/main.js` | Arranque, bucle de animación y panel de ajustes |
| `sw.js`, `manifest.webmanifest` | Para instalarla como app |

### Notas técnicas

- **MediaPipe Tasks Vision 0.10.14** (fijada a propósito): funciona en el Chrome que se queda
  congelado en el Honor 8 (119 con Android 7, 138 con Android 8). Modelo: BlazeFace de corto alcance.
- Detección a 6 por segundo por defecto y dibujado a 30 fps como máximo, con la resolución
  limitada a 1,5× para no calentar el móvil.
- La pantalla se mantiene encendida con la Wake Lock API mientras la web está abierta.
