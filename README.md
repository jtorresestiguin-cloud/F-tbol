# Asistente arbitral: revisión de faltas en vídeo

Sube el vídeo de un partido. La app:

1. **Localiza las jugadas sospechosas.** Detecta a los jugadores con un modelo de visión, los separa por **equipos** según el color de la camiseta, sigue su movimiento y marca cuándo uno **cae al suelo** o **se frena en seco** con un rival pegado (posible agarrón o empujón sin caída). También busca el **pitido** del árbitro en el sonido.
2. **Comprueba si hubo contacto.** Dibuja el **esqueleto** de quien cae y de los rivales cercanos (33 puntos del cuerpo) y mide si el pie, la pierna, la mano o el cuerpo de un rival llega a tocarle mientras cae. Así distingue un **choque** de un **resbalón o una simulación**, y no cuenta los choques entre compañeros.
3. **Te deja revisarlas como en el VAR.** Repetición en bucle, a cámara lenta (½×, ¼×), imagen a imagen y con **zoom** automático sobre los jugadores implicados. Cada jugada trae tres **fotogramas clave** (antes, choque y en el suelo). Con la **revisión a ciegas** decides antes de ver lo que midió la app, y al final te dice si coincidís.
4. **Te guía con el reglamento.** Respondes unas preguntas (¿hubo contacto?, ¿qué acción fue?, ¿imprudente, temeraria o con fuerza excesiva?, ¿dentro del área?, ¿evitó una ocasión manifiesta de gol?, ¿hubo ventaja?) y la app aplica la **Regla 12** de la IFAB. Te da la decisión técnica (sin falta, tiro libre directo o indirecto, penalti) y la disciplinaria (sin tarjeta, amarilla o roja), y explica el porqué. Si dudas entre dos grados (**zona gris**) te enseña las dos decisiones, y si la imagen **no es concluyente** se mantiene la decisión del campo, como en el VAR.
5. **Genera un informe** con todas las decisiones, lo que midió la app y si coincide contigo, para descargar o copiar.

El vídeo **no sale del dispositivo**: todo se calcula en el navegador.

## Cómo usarla

- **En internet:** GitHub → *Settings* → *Pages* → *Deploy from a branch* → rama `claude/modest-hawking-xcfygk`, carpeta `/ (root)`. Se abre en `https://<usuario>.github.io/F-tbol/`.
- **En local:** hace falta un servidor (con doble clic el navegador no deja cargar el modelo), por ejemplo `npx http-server -p 8000` y abrir `http://localhost:8000`.

Atajos: `Espacio` = reproducir/pausa · `←` `→` = imagen anterior/siguiente. Con «Marcar jugada aquí» puedes revisar cualquier momento aunque la app no lo haya marcado. Con «📣 Piden revisión» funciona como el **Football Video Support** de la FIFA: indicas quién pide la revisión y qué se decidió en el campo, y la app te dice si la revisión lo confirma o lo cambia.

Funciona mejor con planos abiertos y cámara estable. Los vídeos de móvil en MP4 van bien. En vídeos largos el análisis tarda: más o menos lo que dura el vídeo con un ordenador normal, y el doble o más en un móvil. Puedes ir revisando jugadas mientras termina.

## Qué hay en el repositorio

| Archivo | Qué hace |
|---|---|
| `index.html`, `css/faltas.css`, `js/app.js` | La página: vídeo, línea de tiempo, revisión y asistente. |
| `js/reglamento.js` | Preguntas y decisión según la Regla 12 (faltas, juego brusco grave, conducta violenta, ocasión manifiesta de gol, ataque prometedor, ventaja, simulación). |
| `js/sospechas.js` | Seguimiento de jugadores (compensando el giro de la cámara), equipos por color, caídas, rivales pegados y medida del contacto entre esqueletos. |
| `js/postura.js` | Ejecuta MediaPipe Pose Landmarker sobre el recorte de cada jugador implicado. |
| `js/silbato.js` | Busca pitidos: tonos casi puros y fuertes entre 2 y 5 kHz. |
| `js/deteccion.js` | Ejecuta el detector YOLOX-Tiny en el navegador con ONNX Runtime Web. |
| `ejemplos/` | Vídeos de ejemplo con el análisis ya hecho. |
| `INVESTIGACION.md` | Aplicaciones parecidas, qué hacen y qué ideas hemos adoptado. |
| `pruebas/` | Pruebas del asistente: `node pruebas/reglamento.test.js`. |
| `herramientas/` | Scripts para preparar los ejemplos. |

## Cómo decide si hubo contacto

1. **Caída:** la caja del jugador pasa de «de pie» a mucho más baja y ancha en menos de un segundo, se mantiene abajo y el jugador venía moviéndose (para descartar a quien se sienta en el banquillo).
2. **¿Quién estaba pegado?** En el momento en que empieza a caer (±0,4 s), un rival cuyas cajas se solapan con las suyas y con los pies a la misma profundidad. Si solo hay compañeros, es un choque entre compañeros. Si no hay nadie, es una **caída sin contacto**.
3. **Postura:** desde 0,6 s antes de la caída hasta que está en el suelo, a 10 imágenes por segundo, se calcula el esqueleto del que cae y de los rivales cercanos. Hay contacto si un punto del pie, la pierna, la mano, el codo o el cuerpo del rival queda a menos del 6 % de la altura del jugador (unos 10 cm) de algún segmento de su cuerpo. Si el jugador mide menos de unos 90 píxeles en el vídeo, la postura no es fiable y la app lo dice.

## Qué dice la investigación

Comparativa completa con otras aplicaciones (VAR, Football Video Support de la FIFA, Ref-Vision, VARS, Foulpraisal, RefereeVision…) y qué hemos adoptado de cada una: **[INVESTIGACION.md](INVESTIGACION.md)**.

Decidir automáticamente si una acción es falta y qué tarjeta merece es un problema abierto:

- El sistema de referencia, **VARS** (Universidad de Lieja), se entrena con **SoccerNet-MVFoul** (3.901 jugadas profesionales con 2 a 4 cámaras, etiquetadas por árbitros). Acierta el tipo de falta en un 50 % de los casos y la sanción en un 46 % ([Held et al. 2024](https://arxiv.org/abs/2407.12483)).
- El ganador del reto **SoccerNet 2025** llegó al 52 % de precisión media entre tipo y gravedad, con un modelo de vídeo grande ([resultados](https://arxiv.org/abs/2508.19182)).
- **X-VARS** añade explicaciones en texto con un modelo de lenguaje ([Held et al. 2024](https://arxiv.org/abs/2404.06332)).
- Usar la postura de los jugadores mejora la predicción de faltas ([FutureFoul, 2024](https://arxiv.org/abs/2402.09650)).

Por eso esta app no da un veredicto automático: mide lo que sí se puede medir con una cámara (caída, quién estaba cerca, si hubo contacto) y deja la valoración (imprudente, temeraria, fuerza excesiva) al árbitro, guiado por la Regla 12.

## Límites (importante)

- **La app no decide sola si hay falta.** Para eso hay que valorar la intención, la intensidad y el contexto, y esa valoración es el criterio del árbitro. La app encuentra y enseña las jugadas, y aplica el reglamento a lo que tú ves.
- Con una sola cámara, un jugador puede tapar el contacto. La postura falla con jugadores pequeños (plano muy abierto o vídeo de baja resolución): graba en 1080p y lo más cerca posible.
- Las faltas sin caída solo las intuye por el frenazo (aviso de baja prioridad: también se frena quien se para a defender). Las manos no las ve: usa «Marcar jugada aquí».
- En las retransmisiones de TV los cambios de plano y las repeticiones confunden al detector; se descartan cuando se notan.
- El asistente cubre las faltas con contacto o con intento de contacto, la obstrucción, el juego peligroso y la simulación. **No** cubre las manos, el fuera de juego ni las faltas del portero con las manos.
- Es una ayuda para formarse y repasar partidos. En competición oficial manda siempre el reglamento vigente de la IFAB y de tu federación.

## Créditos

- Vídeos de ejemplo: ver `ejemplos/LEEME.md`.
- Postura: [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (Google, Apache-2.0).
- Detector: [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) (Megvii, Apache-2.0).
- Motor: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (Microsoft, MIT).
- Reglamento: Reglas de Juego de la IFAB, Regla 12 (resumen propio, no es el texto oficial).
