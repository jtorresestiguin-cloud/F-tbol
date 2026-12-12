# Del vídeo a los datos

Scripts que convierten el vídeo en `datos/video.js`. Se ejecutan desde una carpeta de trabajo que contenga `frames/` (fotogramas a 10 fps) y `../modelos/yolox_s.onnx`.

```bash
pip install numpy scipy opencv-python-headless onnxruntime
# 1. Fotogramas a 10 fps
ffmpeg -i partido_1080p.webm -vf fps=10 -q:v 3 frames/%04d.jpg
# 2. Modelo de detección (YOLOX, licencia Apache-2.0)
curl -L -o ../modelos/yolox_s.onnx https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx
# 3. Personas y balón en cada fotograma
python3 detectar_todo.py            # -> detecciones.json
# 4. Calibración en el fotograma 361 (línea de medio campo + círculo central)
python3 calibrar361.py              # -> cam361.npy
# 5. Giro y zoom de la cámara en todo el clip (puntos del fondo, SIFT)
python3 seguir_camara.py            # -> params_camara.npy
# 6. Ajuste conjunto con el círculo central y la portería lejana
python3 calib_conjunta.py           # -> conjunta.npy (posición de la cámara y largo del campo)
#    (las correcciones se aplican por interpolación entre anclajes -> camara_final.npy)
# 7. Equipos por color, seguimiento y velocidades
python3 procesar_video.py           # -> pistas.json
# 8. Datos para la página
python3 exportar_web.py             # -> ../../datos/video.js
# Comprobación visual: dibuja las líneas del campo sobre varios fotogramas
python3 validar.py camara_final.npy 90 66
```

| Archivo | Qué hace |
|---|---|
| `detector.py` | YOLOX en ONNX: imagen entera + dos mitades solapadas para ver mejor a los jugadores lejanos. |
| `camara.py` | Modelo de cámara (posición, giro, inclinación, alabeo y focal) y su homografía con el suelo. |
| `calibrar361.py` | Ajusta la cámara para que la línea de medio campo y el círculo central coincidan con los del vídeo. |
| `seguir_camara.py` | La cámara no se desplaza, solo gira y hace zoom: entre fotogramas se estima la rotación con puntos del fondo. |
| `calib_conjunta.py` | Afina la posición de la cámara y el largo del campo con el círculo central y la portería lejana. |
| `procesar_video.py` | Equipo por color de la camiseta, asociación entre fotogramas (algoritmo húngaro), suavizado y velocidades. |
| `exportar_web.py` | Une todo en `datos/video.js`. |

**Resultado de la calibración:** cámara a unos 2,1 m de altura, en la banda cercana, a unos 7 m del medio campo. Campo de unos 90 × 66 m.

**Límite conocido:** a partir del segundo 43 quien grababa se desplaza, y la posición fija de la cámara deja de valer. Ese tramo se ve en la página, pero no se analiza.
