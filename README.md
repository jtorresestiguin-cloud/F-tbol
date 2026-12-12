# Anticipar la jugada con datos (fútbol)

Analizador táctico sobre **vídeo real**. Al **pausar** el partido, la app dibuja encima de la imagen:

- quién lleva el balón;
- sus opciones: **tirar**, **pasar** a cada compañero (A, B, C…) y **conducir**, con la **probabilidad de éxito** de cada una y la mejor marcada;
- en la vista **Defensa**: quién debe presionar al portador y qué defensor debe cerrar cada pase peligroso;
- el **control del espacio** (qué zonas domina cada equipo) y un minimapa del campo.

## Páginas

| Página | Qué es |
|---|---|
| `index.html` | **Vídeo real** (partido amateur, licencia libre) con el análisis dibujado encima. |
| `campo.html` | Vista 2D con 46 jugadas de datos profesionales (Metrica Sports). |

Para verla en internet: GitHub → *Settings* → *Pages* → *Deploy from a branch* → rama `claude/modest-hawking-xcfygk`, carpeta `/ (root)`.
En local hace falta un servidor que permita saltar en el vídeo, por ejemplo `npx http-server -p 8000`.

Atajos: `Espacio` = reproducir/pausar · `←` `→` = avanzar/retroceder. Pulsa sobre un jugador para darle el balón.

## Del vídeo a los datos

Todo sale del propio vídeo, sin datos externos (detalles en `herramientas/video/LEEME.md`):

1. **Detección** de personas y balón con YOLOX (código abierto).
2. **Calibración de la cámara** con la línea de medio campo, el círculo central y la portería, y **seguimiento** de su giro y zoom.
3. **Equipos** por color de la camiseta, **seguimiento** de cada jugador y cálculo de velocidades.
4. Los mismos modelos de `js/modelos.js` analizan cada momento en el navegador.

**Límites:** la cámara no ve todo el campo, así que solo se analiza a los jugadores visibles. Las posiciones tienen 1–3 m de error, más en la zona lejana. No se leen los dorsales. Solo se analizan los primeros 43 s; después quien graba se mueve y la calibración deja de valer.

## Créditos del vídeo

«2026-10-24 2160p120 Fußballmatch 1. FC Hofer Filmtage vs. Hofer Filmwelt», de **PantheraLeo1359531**, en [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2026-10-24_2160p120_Fu%C3%9Fballmatch_1._FC_Hofer_Filmtage_vs._Hofer_Filmwelt_a7RVI_C0108FIX.webm), con licencia [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.es). La copia de `video/` es una versión recodificada que se comparte con la misma licencia (ver `video/LEEME.md`).

## Vista 2D: datos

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

1. Leer dorsales y unir el seguimiento cuando un jugador sale de plano.
2. Calibrar los modelos con más partidos (xG con datos abiertos de StatsBomb, xT real).
3. Perfiles por jugador (porcentaje de acierto en pase y tiro).
4. Exportar clips con el análisis dibujado para las charlas.
