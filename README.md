# Asistente arbitral: revisión de faltas en vídeo

Sube el vídeo de un partido. La app:

1. **Localiza las jugadas sospechosas.** Detecta a los jugadores con un modelo de visión, sigue su movimiento y marca cuándo uno **cae al suelo**, sobre todo si justo antes estaba **en contacto con un rival**. También busca el **pitido** del árbitro en el sonido.
2. **Te deja revisarlas como en el VAR.** Repetición en bucle, a cámara lenta (½×, ¼×), imagen a imagen y con **zoom** automático sobre los jugadores implicados.
3. **Te guía con el reglamento.** Respondes unas preguntas (¿hubo contacto?, ¿qué acción fue?, ¿imprudente, temeraria o con fuerza excesiva?, ¿dentro del área?, ¿evitó una ocasión manifiesta de gol?, ¿hubo ventaja?) y la app aplica la **Regla 12** de la IFAB. Te da la decisión técnica (sin falta, tiro libre directo o indirecto, penalti) y la disciplinaria (sin tarjeta, amarilla o roja), y explica el porqué.
4. **Genera un informe** con todas las decisiones, para descargar o copiar.

El vídeo **no sale del dispositivo**: todo se calcula en el navegador.

## Cómo usarla

- **En internet:** GitHub → *Settings* → *Pages* → *Deploy from a branch* → rama `claude/modest-hawking-xcfygk`, carpeta `/ (root)`. Se abre en `https://<usuario>.github.io/F-tbol/`.
- **En local:** hace falta un servidor (con doble clic el navegador no deja cargar el modelo), por ejemplo `npx http-server -p 8000` y abrir `http://localhost:8000`.

Atajos: `Espacio` = reproducir/pausa · `←` `→` = imagen anterior/siguiente. Con «Marcar jugada aquí» puedes revisar cualquier momento aunque la app no lo haya marcado, como un agarrón o un empujón sin caída.

Funciona mejor con planos abiertos y cámara estable. Los vídeos de móvil en MP4 van bien. En vídeos largos el análisis tarda: más o menos lo que dura el vídeo con un ordenador normal, y el doble o más en un móvil. Puedes ir revisando jugadas mientras termina.

## Qué hay en el repositorio

| Archivo | Qué hace |
|---|---|
| `index.html`, `css/faltas.css`, `js/app.js` | La página: vídeo, línea de tiempo, revisión y asistente. |
| `js/reglamento.js` | Preguntas y decisión según la Regla 12 (faltas, juego brusco grave, conducta violenta, ocasión manifiesta de gol, ataque prometedor, ventaja, simulación). |
| `js/sospechas.js` | Seguimiento de jugadores, caídas, contactos y cambios de plano, para dar una lista de jugadas con su grado de sospecha. |
| `js/silbato.js` | Busca pitidos: tonos casi puros y fuertes entre 2 y 5 kHz. |
| `js/deteccion.js` | Ejecuta el detector YOLOX-Tiny en el navegador con ONNX Runtime Web. |
| `ejemplos/` | Vídeos de ejemplo con el análisis ya hecho. |
| `pruebas/` | Pruebas del asistente: `node pruebas/reglamento.test.js`. |
| `herramientas/` | Scripts para preparar los ejemplos. |

## Límites (importante)

- **La app no decide sola si hay falta.** Para eso hay que valorar la intención, la intensidad y el contexto, y esa valoración es el criterio del árbitro. La app encuentra y enseña las jugadas, y aplica el reglamento a lo que tú ves.
- Puede marcar caídas que no son falta (un resbalón, el portero que se lanza) y no ver faltas sin caída (agarrones, empujones, manos).
- En las retransmisiones de TV los cambios de plano y las repeticiones confunden al detector; se descartan cuando se notan.
- El asistente cubre las faltas con contacto o con intento de contacto, la obstrucción, el juego peligroso y la simulación. **No** cubre las manos, el fuera de juego ni las faltas del portero con las manos.
- Es una ayuda para formarse y repasar partidos. En competición oficial manda siempre el reglamento vigente de la IFAB y de tu federación.

## Créditos

- Vídeos de ejemplo: ver `ejemplos/LEEME.md`.
- Detector: [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) (Megvii, Apache-2.0).
- Motor: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (Microsoft, MIT).
- Reglamento: Reglas de Juego de la IFAB, Regla 12 (resumen propio, no es el texto oficial).
