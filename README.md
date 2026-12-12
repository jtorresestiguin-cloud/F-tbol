# Anticipar la jugada con datos (fútbol)

Analizador táctico para entrenamientos y repaso de vídeo. Se reproduce una jugada real y, al **pausarla**, la app:

- identifica al jugador con balón;
- calcula sus opciones: **tirar**, **pasar** a cada compañero (raso o por alto, al pie o al espacio) y **conducir**;
- da a cada opción una **probabilidad de éxito** y un **valor esperado en goles**, y marca la mejor;
- compara con **lo que hizo de verdad** el jugador;
- en la vista **Defensa**: quién debe presionar al portador y qué defensor debe cerrar cada pase peligroso;
- dibuja el **control del espacio** (qué zonas domina cada equipo).

## Cómo abrirla

No hace falta instalar nada: abre `index.html` en el navegador (doble clic).

Atajos: `Espacio` = reproducir/pausar · `←` `→` = fotograma a fotograma.
Cada jugada tiene su enlace (por ejemplo `index.html#p1-2289`).

## Datos

46 jugadas que terminan en tiro (11 goles) de los dos partidos de ejemplo de
[Metrica Sports](https://github.com/metrica-sports/sample-data): posición de los 22 jugadores y del balón a 25 Hz, más los eventos (pases, tiros…).

Para regenerarlas:

```bash
git clone https://github.com/metrica-sports/sample-data
pip install numpy pandas
python3 herramientas/preparar_datos.py sample-data/data
```

## Modelos (`js/modelos.js`)

| Pieza | Qué hace |
|---|---|
| Control del espacio | Modelo de Spearman (2017), como en la implementación abierta de Laurie Shaw (Friends of Tracking): tiempo de llegada de cada jugador según posición, velocidad y reacción (0,7 s, 5 m/s). |
| xG del tiro | Regresión logística de distancia y ángulo, corregida por defensores en la trayectoria, presión sobre el tirador y posición del portero. |
| Pase | Probabilidad de que el receptor controle el balón en el destino × probabilidad de que nadie lo corte en la línea (raso) o de controlarlo (por alto). |
| Conducción | ¿Llega algún defensor a cerrar antes de avanzar 7 m? |
| Valor de zona | Amenaza aproximada de tener el balón en cada punto (estilo xT). |
| Valor esperado | Éxito × valor de la zona de destino − fallo × lo que gana el rival al recuperar ahí. |

Son modelos simplificados: indican tendencias, no certezas. No tienen en cuenta la calidad individual ni la pierna buena.

## Próximos pasos

1. **Vídeo → datos**: detección de jugadores y balón (YOLO), seguimiento (ByteTrack), separación por color de camiseta y calibración del campo (homografía) para sacar estas mismas posiciones de un vídeo propio.
2. Calibrar los modelos con más partidos (xG con datos abiertos de StatsBomb, xT real).
3. Perfiles por jugador (porcentaje de acierto en pase y tiro).
4. Exportar clips con el análisis dibujado para las charlas.
