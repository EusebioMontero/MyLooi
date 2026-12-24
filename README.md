# MyLooi

Robot de escritorio casero inspirado en [LOOI](https://looirobot.com): un móvil antiguo
(Honor 8) pone la cara, la cámara y el cerebro, y una base con un ESP32 y dos motores lo mueve.

## Estado

- [x] **Cara**: ojos animados con 18 expresiones y efecto 3D que te siguen con la cámara frontal (`web/`)
- [x] **Personas**: reconoce quién eres y te saluda por tu nombre
- [x] **IA**: habla contigo por voz y elige la expresión de cada respuesta. Proveedor configurable
  (Claude, OpenAI, Gemini o cualquier API compatible con OpenAI)
- [x] **Visión**: reconoce tu ánimo y lo que haces (comer, beber, bostezar, saludar…), los objetos
  que le enseñas (los sigue con la mirada y los comenta) y tiene **modo espejo**
- [x] **Llamarle por su nombre**: escucha siempre la palabra «looi» (o la que elijas), sin
  internet, y atiende con la IA lo que le pidas después
- [x] **Acciones por voz**: «hazme una foto», «modo espejo», «sube el volumen»… también sin IA
- [ ] **Hardware** (al final):
  - Base: ESP32 + motores N20 controlados por Bluetooth (BLE) desde la web (`firmware/`)
  - Seguimiento: la base gira para tenerte siempre delante
  - Piezas 3D de la base y del soporte del móvil (`hardware/`)

## Estructura

```
web/        App del móvil: cara, cámara, voz, IA y (más adelante) BLE. HTML + JS, sin compilar.
tests/      Pruebas con Node (node --test tests/*.test.mjs).
firmware/   Código del ESP32 de la base.
hardware/   Piezas para imprimir en 3D y lista de componentes.
```

## Probarlo en el móvil

1. Abre en Chrome del Honor 8: **https://eusebiomontero.github.io/MyLooi/**
2. Toca la pantalla y acepta el permiso de cámara.
3. Opcional: menú de Chrome → **Añadir a pantalla de inicio**. Así se abre a pantalla completa y en horizontal.

La web se publica sola con GitHub Actions cada vez que haces `push` a `main` con cambios en `web/`.

Al abrirla comprueba si hay una versión nueva y se actualiza sola. La versión sale en la pantalla de
inicio y en **⚙ → Versión**, donde también puedes buscar actualizaciones con la app en marcha.
Si se quedara con una versión antigua, abre
**https://eusebiomontero.github.io/MyLooi/actualizar.html**: vuelve a bajarlo todo sin borrar tus datos.

La primera vez descarga unos 27 MB (MediaPipe, los modelos de caras y el de reconocimiento);
después tira de caché.

## Reconocer personas

1. Cuando ve una cara que no conoce, aparece abajo **«No te conozco. ¿Cómo te llamas?»**, con una
   **foto del momento en que te ha visto** (con un pequeño «flash»), para que sepas a quién pregunta.
2. Escribe tu nombre y pulsa **Guardar**. Mientras el formulario está abierto va guardando
   muestras de tu cara, y te contesta «¡Encantado, …!».
3. La próxima vez que te vea te dirá «¡Hola, …!».

- **Ahora no** cierra el formulario y no vuelve a preguntar en 3 minutos. Si nadie lo toca, se cierra solo a los 25 s.
- Si no te reconoce bien, vuelve a escribir **el mismo nombre**: añade muestras a esa persona
  (guarda las 12 más recientes). También puedes hacerlo en **⚙ → Personas → Aprender cara**.
- En **⚙ → Personas** ves la lista, puedes borrar a alguien (toca dos veces **Borrar**) y ajustar
  la **Tolerancia**: más baja es más estricta (menos confusiones, pero a veces no te reconoce).
- Si duda (te pareces a medias, o a dos personas guardadas), vuelve a mirar antes de decir un nombre.
- Cuando está muy segura de quién eres, guarda sola alguna muestra más si te ve distinto
  (otra luz, gafas…), hasta 8.
- Guarda una «huella» de 128 números por muestra y **una foto pequeña** (160×160, unos 6 KB) que se
  ve como avatar en **⚙ → Personas**. Si la persona ya tenía foto, no la cambia. Todo se queda en el
  navegador del móvil: no se sube a ningún sitio ni se envía a la IA. Al borrar a alguien se borra su foto.

## Hablar con la IA

1. Abre el panel (desliza desde el borde derecho) → **Inteligencia artificial**.
2. Elige el **proveedor** y pega tu **clave API**. El modelo se rellena con uno rápido y barato;
   con **Ver modelos** puedes elegir otro de los que tenga tu cuenta.
3. Pulsa **Probar**: debería presentarse en voz alta.
4. Aparece un **micrófono** abajo a la izquierda. Tócalo, habla, y el robot:
   - te escucha con cara de curiosidad (verás lo que entiende como subtítulo),
   - piensa mirando hacia arriba,
   - contesta en voz alta con subtítulos y la expresión que elige la IA, con los ojos «latiendo» al hablar.
   Tocar el micrófono otra vez lo interrumpe. También puedes escribirle desde el panel.

| Proveedor | Modelo por defecto | Notas |
| --- | --- | --- |
| Anthropic (Claude) | `claude-haiku-5-5` | Llamada directa desde el navegador (cabecera `anthropic-dangerous-direct-browser-access`) |
| OpenAI | `gpt-6-luna` | Si da error de conexión (CORS), usa OpenRouter con «Compatible con OpenAI» |
| Google Gemini | `gemini-3.5-flash-lite` | Clave de Google AI Studio |
| Compatible con OpenAI | el que pongas | OpenRouter (`https://openrouter.ai/api/v1`), tu propio proxy, etc. Debe ser HTTPS |

La IA sabe a quién tiene delante (si te ha reconocido), qué hora es y la personalidad que
escribas en el panel. Recuerda los últimos 6 intercambios y empieza de cero si cambia la
persona o pasan 5 minutos sin hablar. El reconocimiento de voz de Chrome necesita internet.

> **Sobre la clave**: se guarda solo en el navegador del móvil, pero cualquier web publicada en
> `eusebiomontero.github.io` comparte ese almacenamiento. Usa una clave con **límite de gasto**.
> Si algún día quieres más seguridad, la opción es un proxy (Cloudflare Worker o la Raspberry)
> que guarde la clave y configurarlo como «Compatible con OpenAI».

### Voz: silbidos robóticos

Por defecto el robot no habla con palabras: contesta con **silbidos y pitidos** sintetizados
(Web Audio API, `js/chirps.js`) y el texto se lee en los subtítulos. Cada frase suena según sus
sílabas y la emoción que elige la IA: contento es agudo y rápido, triste grave y lento,
enfadado áspero… y las preguntas acaban subiendo. En **⚙ → Voz y sonido** puedes
cambiar a otra voz. También pita en las reacciones (saludar, toques, sustos, mareo, dormirse,
despedirse); se quita ahí mismo.

### Voz natural de Gemini (opcional)

En **⚙ → Voz y sonido → Voz** elige **Voz natural de Gemini**, pega una clave de
[Google AI Studio](https://aistudio.google.com/) (la misma que para el proveedor Gemini) y pulsa
**Probar la voz**. Usa `gemini-3.8-flash-lite-tts` (`js/gemini-voice.js`) y le indica el tono según la
expresión del robot: alegre, triste, asustado…

- El texto de todo lo que dice, incluidas las reacciones con tu nombre, se envía a Google. En el
  nivel gratuito puede usarlo para mejorar sus productos.
- Si falla o tarda más de 12 s, habla con la voz del móvil durante un minuto y lo anota en el registro.
- La primera vez busca en el catálogo de Google las voces con acento de España (`es-ES`) y elige una.
  Las demás están en **Voz de Gemini**. El acento depende de la voz: no se puede pedir con indicaciones.
- Las frases repetidas no se vuelven a pedir mientras la app siga abierta.

## Registro

Los mensajes (cámara, detección, reconocimiento, respuestas de la IA, errores) no salen en
pantalla: se guardan en **⚙ → Registro**, con la hora. Si hay un error nuevo, ⚙ muestra un
punto rojo y la rayita del borde se pone roja. **Copiar** copia todo el registro (útil para
mandarlo cuando algo falla).

## Ajustes

**Desliza el dedo desde el borde derecho** hacia el centro: el panel sale siguiendo el dedo
(al tocar la pantalla se ve una rayita en ese borde que lo recuerda). También puedes tocar **⚙**
arriba a la derecha. Para cerrarlo, deslízalo hacia la derecha, toca **✕** o toca la cara.
El panel muestra la cámara con el recuadro
de la cara detectada, las detecciones por segundo y el ánimo del robot.

| Si pasa esto… | Prueba esto |
| --- | --- |
| Los ojos miran hacia el lado contrario al tuyo | Activa o desactiva **Invertir horizontal** |
| En la vista previa la imagen sale girada | Apúntalo: hay que rotar las coordenadas en `tracker.js` |
| Los ojos se mueven poco o demasiado | Cambia la **Sensibilidad** |
| Estando centrado, los ojos no miran al frente | Ajusta la **Corrección horizontal / vertical** (la cámara no está en el centro de la pantalla) |
| La animación va a tirones | Baja las **Detecciones por segundo** o quita el **Brillo** |
| El giro 3D al mirar a los lados es demasiado (o poco) | Ajusta **Efecto 3D al mirar** (0 = ojos planos) |
| No te gusta el reflejo blanco en los ojos | Desactiva **Reflejo en los ojos** |

Los ajustes se guardan en el navegador.

## Visión: tu ánimo, lo que haces, objetos y modo espejo

Además del detector de caras, usa tres modelos de MediaPipe que se descargan la primera vez
(unos 17 MB, luego quedan guardados en el móvil). Todo se analiza en el propio móvil: no se
envía ninguna imagen a ningún sitio. Se activan y desactivan en **⚙ → Visión**.

| Modelo | Qué ve | Para qué |
| --- | --- | --- |
| Face Landmarker | 478 puntos de la cara y 52 rasgos (sonrisa, cejas, ojos cerrados, boca abierta, morritos…) | Tu ánimo, comer, bostezos, besos, guiños y el modo espejo |
| Gesture Recognizer | 21 puntos por mano y su gesto | Saludos y 👍 👎 ✌️ 🤟 ☝️ ✊ |
| Object Detector (EfficientDet-Lite0) | 80 tipos de objetos | Comentar lo que le enseñas, comer y beber, móvil, libros |

### Tu ánimo

Distingue **contento, triste, enfadado, sorprendido y con cara de asco**. Aprende cómo es tu cara
en reposo (hay quien tiene las cejas algo bajas sin estar enfadado) y un gesto tiene que
mantenerse un momento para contar. Lo que sientes se le contagia un poco y reacciona:

| Tu ánimo | Reacción |
| --- | --- |
| Contento | Se alegra; a veces dice «¡Qué sonrisa!» |
| Triste | «¿Estás bien?» y luego te anima con corazones: «¡Ánimo! Aquí estoy yo.» |
| Enfadado | Se asusta: «¡Uy! ¿Qué he hecho?» |
| Sorprendido | «¿Qué pasa?» |
| Con cara de asco | Olfatea: «¿Huele raro?» |

### Lo que haces

| Acción | Cómo lo sabe | Reacción |
| --- | --- | --- |
| Comer | Comida o cubiertos junto a la boca, o la mano en la boca, y masticar | Lo huele y dice «¡Mmm, una manzana! ¿Me das?» o «¡Que aproveche!» |
| Beber | Taza, vaso o botella junto a la boca | «¡Salud!» |
| Mirar el móvil | Ve un móvil | Desconfía; si sigues 15 s: «Ejem… ¿me haces caso?» |
| Hablar por teléfono | Móvil junto a la oreja | Se calla (sin pitidos) y escucha: «Shhh…» |
| Leer | Ve un libro | «¿Qué lees?» |
| Bostezar | Boca muy abierta un rato, sin masticar | Se le pega: «Uaaah… ¡Me lo has pegado!» |
| Saludar | Mano abierta levantada | Te saluda (con tu nombre si te conoce) |
| 👍 / 👎 / ✌️ / 🤟 / ☝️ / ✊ | Gesto de la mano | Se emociona / se apena / «¡Victoria!» / «¡Yo también te quiero!» / mira arriba / «¡Choca ese puño!» |
| Lanzar un beso | Morritos | Te devuelve el beso |
| Guiñar un ojo | Un ojo cerrado y el otro abierto | Te guiña |

### Objetos

Enséñale algo y lo **mira**, lo **sigue con la mirada** mientras lo mueves y **dice algo**: con
la IA si está configurada (como mucho un comentario cada 20 s) o con frases propias según el tipo
(comida, bebida, animales, juguetes, aparatos, cosas peligrosas como tijeras o cuchillos…). Lo que
ya estaba a la vista al arrancar es «decorado» y no lo comenta, ni tampoco personas, sillas, mesas,
plantas o la tele. Un objeto vuelve a ser nuevo si pasa 45 s sin verlo.

La IA también sabe lo que ve (tu ánimo, lo que haces y los objetos cercanos, como texto) y puede
mencionarlo en la conversación.

### Modo espejo

Con el **botón del espejo** (abajo a la izquierda) o en **⚙ → Visión**, los ojos copian tu
cara como un reflejo: parpadeos y guiños de cada ojo, sonrisa (ojos en arco), ceño fruncido, cara
de pena, ojos muy abiertos y el giro de la cabeza. Además aparece una **boca** que copia la tuya:
abierta, sonriendo o con morritos. Mientras está activo no hace nada más (ni pregunta nombres).

## Llamarle por su nombre («looi»)

Mientras MyLooi está en pantalla, escucha sin parar una palabra para llamarle. Al oírla se
espabila, saca la oreja y escucha lo que le pidas; la respuesta la da la IA, como con el botón del
micrófono.

1. En **⚙ → Llamarle por su nombre**, escribe la palabra (por defecto, «looi»; vale cualquiera,
   también dos palabras como «oye robot»).
2. Pulsa **Enseñarle la palabra** y dila 3 veces, como la dirás normalmente. Si las grabaciones no
   se parecen entre sí, te pide una o dos más y se queda con las 3 mejores.
3. Di «looi», **espera a que salga la oreja** y pide lo que quieras: «cuéntame un chiste».

En el mismo panel ves lo que se ha parecido el último sonido a tu palabra y el umbral. Si salta
sin llamarle, baja la **Sensibilidad**; si no te oye, súbela o vuelve a grabar.

Cómo funciona (`wake.js`): no usa ningún modelo ni internet. Separa los trozos en los que alguien
habla (por la energía del sonido frente al ruido de fondo), resume cada 10 ms el timbre del sonido
con 12 coeficientes **MFCC** y compara el principio de cada trozo con tus grabaciones con **DTW**,
que tolera que lo digas más rápido o más despacio (la misma idea que Raven, el detector de
Rhasspy). El umbral sale de lo que se parecen tus grabaciones entre sí. La petición de después la
entiende el reconocimiento de voz de Chrome, que es más preciso: por eso, al oír la palabra, suelta
el micrófono un momento (en Android solo puede usarlo uno a la vez).

Por qué no el reconocimiento de voz de Chrome todo el rato: en Android pita cada vez que empieza a
escuchar y se corta a los pocos segundos de silencio. Y un reconocedor de español sin conexión
(Vosk) pesa 34 MB y no conoce palabras inventadas como «looi».

**Con la app cerrada o en segundo plano** no puede: una web no puede usar el micrófono ni ponerse
delante cuando no está en pantalla. Para eso haría falta una app Android pequeña que cargue esta
misma web desde GitHub Pages (así los cambios se seguirían viendo al momento) y que tenga un
servicio que escuche la palabra y abra la app.

## Acciones por voz

Llámale («looi») o toca el micrófono y pídeselo. Estas órdenes las entiende él mismo, así que
funcionan aunque no haya IA configurada (el reconocimiento de voz de Chrome sí necesita internet):

| Dile… | Qué hace |
| --- | --- |
| «Hazme una foto», «¿nos haces un selfie?», «otra foto» | Te ves en pantalla, cuenta 3, 2, 1, flash y te la enseña |
| «Enséñame la última foto» | La abre en grande |
| «Modo espejo» / «deja de imitarme» | Empieza o termina el modo espejo |
| «Sube el volumen», «habla más bajito», «volumen al 50», «silencio» | Cambia el volumen de los silbidos y de la voz |

Si lo pides de otra manera («quiero un recuerdo de este momento»), la IA también puede hacer estas
acciones añadiendo `"accion"` a su respuesta. Tocar el micrófono durante la cuenta atrás la cancela.

Las fotos se guardan en **⚙ → Fotos**, solo en el navegador del móvil, y no se envían a la IA. Si
borras los datos de Chrome se pierden: para conservar una, tócala y elige **Guardar en el móvil**
o **Compartir**. No salen en espejo, para que se lean los textos. Se pide la foto a la resolución de
la cámara (y se reduce a 1920 px); si el móvil no puede o tarda más de 2,5 s, usa la imagen del vídeo
(640×480). En **⚙ → Registro** se ve cuál ha usado.

Para añadir otra acción: una regla en `js/commands.js` y qué hacer en `runCommand` (`js/main.js`).

## Cómo se comporta

| Situación | Reacción |
| --- | --- |
| Te ve | Te sigue girando la «cabeza» en 3D, con pequeños movimientos sueltos |
| Tocas el micrófono | Escucha (curioso, con una oreja al lado), piensa (mira arriba, con un bocadillo de pensar) y contesta con la expresión y, a veces, el gesto que elige la IA |
| Apareces tras un rato sin verte | Se sorprende |
| Te reconoce | Te saluda por tu nombre: emocionado, feliz, con un guiño o con corazones |
| No te conoce | Pone cara de curiosidad, le sale una «?» y te pregunta cómo te llamas |
| Cambia la persona que tiene delante | Lo nota (al recomprobar cada 3 s o por un salto brusco de la cara) y vuelve a reconocer |
| Te vas | Entorna los ojos y te busca: gira hacia donde te fuiste y barre de lado a lado. Si estuviste un rato y no vuelves, se pone triste y dice «¡Adiós, …!» |
| Estás lejos | Entorna los ojos para verte |
| Te acercas mucho | Pone cara feliz |
| Le tocas la pantalla | Da un saltito: feliz, emocionado o guiño |
| 3 toques rápidos | Se enamora (ojos de corazón) |
| Muchos toques seguidos | Se enfada: «¡Eh! ¡Para ya!» |
| Dejas el dedo apoyado (caricia) | Pone cara de estar a gusto |
| Zarandeas el móvil | Se asusta (tiembla) y luego se marea (espirales) |
| De vez en cuando | Microgestos: guiños, curiosidad, miradas de reojo, te lanza un beso (si te conoce) o saca la nariz y olfatea (a un desconocido, o cuando no hay nadie) |
| 15 s sin nadie | Se aburre y mira hacia abajo |
| 30 s sin nadie | Le entra sueño |
| 75 s sin nadie | Se duerme (Zzz). Si le despiertas tocándole, se molesta un poco |

Expresiones disponibles (puedes probarlas en **⚙ → Probar expresiones**): normal, feliz,
emocionado, a gusto, enamorado, guiño, triste, enfadado, molesto, sorprendido, asustado,
curioso, desconfiado, concentrado, aburrido, con sueño, dormido y mareado.

### Gestos con objetos

Además de los ojos, a veces aparecen objetos que dan pistas de lo que siente o hace
(puedes probarlos en **⚙ → Probar gestos**):

| Objeto | Cuándo sale |
| --- | --- |
| Boca que lanza un beso (y un corazón que vuela) | Microgesto con alguien conocido, o si lo pide la IA (`"gesto": "beso"`) |
| Nariz que olfatea | Microgesto con un desconocido o sin nadie, o `"oler"` |
| Oreja con ondas de sonido | Mientras te escucha |
| Bocadillo de pensar | Mientras espera a la IA |
| «?» / «!» | Ve a alguien que no conoce / se sorprende |
| Lágrimas, gota de sudor, vena de enfado | Triste, asustado, enfadado |
| Notas musicales, corazones, estrellas | A gusto (o le acaricias), enamorado, mareado |

Cada objeto sale al **entrar** en la emoción, no todo el rato, y se dibuja con el mismo
color y brillo que los ojos. La IA puede añadir a su respuesta un `"gesto"` opcional
(beso, oler, musica, pregunta, exclamacion, corazones, lagrima, sudor, enfado, estrellas).

## Desarrollo

No hay dependencias ni paso de compilación. Para probar en el ordenador:

```bash
python3 -m http.server -d web 8000
# abre http://localhost:8000 (la cámara solo funciona en localhost o con HTTPS)
```

Para depurar en el propio móvil: activa la depuración USB, conéctalo al PC y abre
`chrome://inspect` en el Chrome del ordenador. En la consola tienes `window.mylooi`
con `eyes`, `behavior`, `tracker`, `recognizer`, `people` y `settings`. Por ejemplo:

```js
mylooi.behavior.force('angry', performance.now(), 5000)
```

Pruebas del comportamiento (sin navegador, con Node 18 o superior):

```bash
node --test tests/*.test.mjs
```

Los audios de `tests/audio/` son voces sintéticas hechas con `espeak-ng`: tres «looi» que hacen de
grabaciones, otras formas de decirlo que debe reconocer (`si_*`) y palabras que no (`no_*`).

### Archivos de la web

| Archivo | Qué hace |
| --- | --- |
| `js/eyes.js` | Dibuja los ojos, las expresiones, el parpadeo y la mirada |
| `js/props.js` | Objetos de los gestos: boca, oreja, nariz, bocadillo, lágrimas, notas… |
| `js/behavior.js` | Decide expresión y hacia dónde mirar según lo que ve |
| `js/tracker.js` | Cámara frontal y detección de caras con MediaPipe |
| `js/vision.js` | Carga compartida de MediaPipe (librería y motor WASM) |
| `js/perception.js` | Rasgos de la cara, manos y objetos con MediaPipe, por turnos |
| `js/mood.js` | Tu ánimo a partir de los rasgos de la cara |
| `js/actions.js` | Lo que haces: comer, beber, móvil, leer, bostezar, gestos, besos, guiños |
| `js/objects.js` | Nombres de los objetos en español, frases y el vigilante que sigue lo nuevo |
| `js/mirror.js` | Modo espejo: de tus rasgos a los ojos y la boca del robot |
| `js/wake.js` | Palabra para llamarle: MFCC, detector de voz, DTW y micrófono |
| `js/recognizer.js` | Endereza la cara y pide su «huella» (modelo SFace) |
| `js/recognizer-worker.js` | Hilo aparte que calcula la huella, para no frenar la animación |
| `models/sface_int8.onnx` | SFace con los pesos en 8 bits (se genera con `tools/sface_int8.py`) |
| `js/people.js` | Personas conocidas, sus huellas, su foto y la comparación |
| `js/snapshot.js` | Foto de la cara (recorte cuadrado en espejo) para el formulario y los avatares |
| `js/ai.js` | Llamadas a cada proveedor de IA, lista de modelos y lectura de la respuesta |
| `js/aiconfig.js` | Ajustes de la IA (proveedor, claves, modelo, voz) |
| `js/conversation.js` | Instrucciones del robot para la IA e historial de la conversación |
| `js/commands.js` | Órdenes por voz que hace él mismo y acciones que puede pedir la IA |
| `js/photo.js` | Hacer la foto y el álbum (IndexedDB) |
| `js/voice.js` | Escuchar (reconocimiento de voz) y hablar (síntesis de voz) |
| `js/gemini-voice.js` | Voz natural de Gemini, opcional |
| `js/chirps.js` | Silbidos robóticos y efectos de sonido (Web Audio API) |
| `js/version.js`, `version.json` | Versión publicada (la escribe `pages.yml`) y actualización |
| `js/log.js` | Registro de mensajes del panel |
| `js/settings.js` | Ajustes guardados en el navegador |
| `js/main.js` | Arranque, bucle de animación y panel de ajustes |
| `sw.js`, `manifest.webmanifest` | Para instalarla como app |

### Notas técnicas

- **MediaPipe Tasks Vision 0.10.14** (fijada a propósito): funciona en el Chrome que se queda
  congelado en el Honor 8 (119 con Android 7, 138 con Android 8). Modelo: BlazeFace de corto alcance.
- **SFace** ([OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface),
  licencia Apache-2.0) con **ONNX Runtime Web 1.17.3** para reconocer personas. Face Landmarker da los
  ojos, la nariz y la boca, y con ellos se endereza la cara antes de sacar la huella: sin ese paso
  falla mucho más. Se ejecuta cada 0,7 s hasta saber quién es y cada 3 s después. Decide con la media
  de las últimas 5 imágenes y descarta las caras de perfil o muy pequeñas. Sustituye a face-api, que
  con las mismas fotos de prueba reconocía el 45 % de las parejas de fotos de la misma persona, frente
  al 96 % de SFace, con las mismas confusiones o menos.
- **Efecto 3D** (`eyes.js`): la cabeza es una esfera con los ojos pegados a 22° del centro.
  Mirar a un lado la gira hasta 45° (y 20° arriba/abajo) y cada ojo se proyecta con
  perspectiva: el que se aleja se estrecha (coseno del ángulo) y encoge, el que se acerca crece.
  La mirada se mueve con un muelle amortiguado (se pasa un pelín y vuelve) y los ojos se
  estiran al moverse rápido. El reflejo se mueve al revés que la mirada.
- La cámara se pide a 640×480: la detección no lo nota y el reconocimiento necesita más detalle.
- Detección a 6 por segundo por defecto y dibujado a 30 fps como máximo, con la resolución
  limitada a 1,5× para no calentar el móvil.
- La pantalla se mantiene encendida con la Wake Lock API mientras la web está abierta.
- **Visión** (`perception.js`): los tres modelos se turnan en el hilo principal y, tras cada uno,
  descansan algo más de lo que han tardado (como mucho ~45 % del tiempo), así que en un móvil lento
  van solos más despacio en vez de trabar la animación. Por defecto: cara 4 veces por segundo,
  manos 3 y objetos 1 (4 mientras sigue un objeto); en modo espejo, solo la cara, hasta 12. Sin
  nadie delante o dormido, descansan. Cara y manos usan la GPU; objetos, el modelo int8 en CPU.
- Los rasgos de MediaPipe van nombrados desde la persona (`eyeBlinkRight` = su ojo derecho). Lo
  comprobé tapando un ojo en una foto: en la imagen sin espejo, su ojo derecho sale a la izquierda.
- El service worker guarda las librerías y modelos (versión fija) y los sirve desde el móvil;
  los archivos de la web siempre se piden primero a la red.
