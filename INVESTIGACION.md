# Aplicaciones parecidas: qué hacen y qué hemos aprendido de ellas

Revisión hecha en diciembre de 2026. Las cifras de precisión son las que publican sus autores: nadie las ha comprobado por separado. Casi todas se miden en fútbol profesional con varias cámaras, no con una sola cámara en un partido amateur.

## 1. Lo que existe

### Sistemas oficiales

| Sistema | Qué hace | Idea útil para nosotros |
|---|---|---|
| **VAR** (IFAB) | Un equipo de árbitros revisa en vídeo cuatro tipos de jugadas: gol, penalti, roja directa y error de identidad. Solo corrige ante un **error claro y manifiesto**. | Si la imagen no lo deja claro, se mantiene lo que decidió el árbitro. |
| **Football Video Support (FVS)** de la FIFA ([qué es](https://inside.fifa.com/news/what-is-football-video-support)) | Es un VAR barato para competiciones con pocas cámaras. No hay sala de vídeo: el entrenador **pide la revisión** y el árbitro mira la retransmisión en un monitor junto al campo. La FIFA reconoce que con pocas cámaras la repetición muchas veces **no es concluyente** y la decisión no cambia. | Es lo más parecido a nuestro caso: una cámara, sin operadores, revisa el propio árbitro. |

### Productos para árbitros

| Producto | Qué hace | Qué no hace |
|---|---|---|
| [Ref-Vision](https://ref.vision/) | Graba el partido o importa vídeo de Veo. Cruza el vídeo con el GPS del reloj del árbitro (distancia, mapa de calor, cercanía al balón) y deja revisar el partido con un tutor. | No busca las faltas ni aplica el reglamento. |
| [Framesports](https://framesports.ai/features/referee-development/), RefLIVE, Elite Ref | Cortan clips de las jugadas clave, autoevaluación tras el partido, bibliotecas de vídeos de la federación. | Los clips los corta una persona; no hay análisis automático de la falta. |
| [Dartfish](https://www.dartfish.com/referee/), [Goal Sport](https://goalsport.software/TabletVideoReview) | Pantallas táctiles de repetición para VAR y FVS en competiciones profesionales. | Son caros y necesitan operadores; no detectan nada por sí solos. |

### Proyectos de código abierto

Casi todos se entrenan con **SoccerNet-MVFoul**: 3.901 faltas profesionales, cada una vista desde 2 a 4 cámaras.

| Proyecto | Cómo funciona | Resultados y lecciones |
|---|---|---|
| [SoccerNet/sn-mvfoul](https://github.com/SoccerNet/sn-mvfoul) (VARS) | El código de referencia: le das los clips **ya cortados** de una falta y clasifica el tipo de falta y la tarjeta. | 50 % de acierto en el tipo y 46 % en la sanción. |
| [Foulpraisal](https://github.com/crestadev/Foulpraisal) | Recorre el partido con una ventana de 3 s, puntúa con una red R(2+1)D, propone **candidatas** y una persona las revisa. | Precisión equilibrada del 65 % según sus autores. Entrenado con un 90 % de faltas, así que da muchos falsos avisos en jugadas limpias. Lo dice claro: «candidatas, no decisiones». |
| [RefereeVision](https://github.com/sharifderhem/RefereeVision) | VideoMAE con varias cámaras y 3 clases (sin infracción / falta sin tarjeta / falta con tarjeta). Las jugadas «entre dos grados» las trata como un **conjunto de respuestas aceptables**. | Su modelo base no acierta **ninguna** jugada sin infracción (0 %) aunque el acierto global parece alto. |
| [PitchVision_Ai](https://github.com/KamalGargspace/PitchVision_Ai) | Compara 6 modelos de vídeo grandes sobre 2 o 3 cámaras de una misma jugada. | El mejor (VideoMAE) se queda en un 41 % de precisión equilibrada. Los modelos pesan de 133 MB a 1,5 GB: imposibles en un navegador. |
| [refvision-ai](https://github.com/Mohamed554321/refvision-ai) (MIT) | Sin red neuronal para la falta: saca **fotogramas clave** (antes, contacto, después), mide movimiento y cita el artículo de la Regla 12 que aplica. Guarda la decisión del árbitro en un registro. | No mide su precisión, pero es honesto sobre lo que sabe y lo que no. |
| [AI-based-VAR](https://github.com/j05h777/AI-based-VAR) (MIT) | Programa de escritorio con YOLOv8, ByteTrack y MViT sobre clips de 3 a 6 s ya cortados, más una herramienta de fuera de juego. | No publica su precisión. |

### Investigación reciente

- **SoccerNet 2025**: ganó un 52 % de precisión equilibrada con un modelo de vídeo grande ([resultados](https://arxiv.org/abs/2508.19182)). Una revisión externa avisa de que pudo entrenarse también con los datos de prueba. Varios equipos usaron **modelos de lenguaje con vídeo sin entrenar**, dándoles el reglamento en el texto de la pregunta.
- **X-VARS** ([Held et al.](https://arxiv.org/abs/2404.06332)) explica la decisión con texto. Una de sus conclusiones: **las decisiones de falta son subjetivas** y los propios árbitros no siempre coinciden.
- **RefereeBench** (2026, [arXiv](https://arxiv.org/abs/2604.15736)) prueba modelos de lenguaje con vídeo como árbitros en 11 deportes:
  - Son buenos viendo que algo ha pasado (hasta un 92 %).
  - Fallan al situar el momento exacto y al aplicar el reglamento: un 60 % los mejores y un 47 % el mejor abierto.
  - **Se dejan llevar por las preguntas que sugieren la respuesta.**
- **SoccerRef-Agents** (2026, [arXiv](https://arxiv.org/abs/2604.23392)) reparte el trabajo entre agentes: uno mira, otro consulta el reglamento y un «árbitro jefe» decide y lo explica. Unos árbitros titulados puntuaron sus explicaciones con un 3,65 sobre 5, frente a 3,36 de GPT-4o.
- **FoulMFNet** ([PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC13578331/)) añade el esqueleto a la imagen y gana 3,1 puntos. Pero cuando el esqueleto falla por oclusión o posturas raras, todo el sistema empeora. Es justo lo que hemos visto con la repetición del ejemplo 1.
- **Detección de caídas por postura** (PLOS One 2025, Gate-Shift-Pose 2025): el ángulo del tronco y la altura de la cadera confirman una caída mejor que la forma de la caja.

## 2. Qué sacamos en claro

1. **Nadie resuelve bien «¿es falta?» de forma automática.** Los mejores sistemas aciertan en torno al 50 %, con varias cámaras profesionales y modelos enormes. Con una cámara amateur y en el navegador no hay atajo. Nuestra estrategia de proponer jugadas, medir lo que se puede medir y dejar que el árbitro valore con la Regla 12 es la misma a la que llegan Foulpraisal y refvision-ai.
2. **Casi todos necesitan los clips ya cortados.** Lo que más valor aporta a un árbitro amateur es encontrar las jugadas en el partido entero. Eso ya lo hace nuestra app.
3. **Las jugadas dudosas existen y hay que decirlo:** X-VARS, RefereeVision y el propio protocolo del VAR. Obligar a elegir un único grado esconde esa duda.
4. **Si la imagen no es concluyente, no se cambia la decisión** (VAR y FVS).
5. **Lo que la máquina sugiere condiciona** (RefereeBench). A un árbitro que se está formando le conviene poder decidir antes de ver la sugerencia.
6. **El esqueleto ayuda cuando se ve bien y estropea cuando no.** Mejor no enseñarlo si no es fiable.
7. **Unos pocos fotogramas bien elegidos explican la jugada** mejor que un porcentaje (refvision-ai).

## 3. Qué hemos cambiado en la app

| Mejora | De dónde viene | Qué hace |
|---|---|---|
| **Fotogramas clave** | refvision-ai, FVS | Cada jugada muestra tres recortes: *antes*, *choque o contacto* y *en el suelo*, centrados en el jugador aunque la cámara se mueva. Al pulsarlos, el vídeo salta a ese momento. En el primer ejemplo se ve de un vistazo que la jugadora resbala sin nadie cerca. |
| **Zona gris** | X-VARS, RefereeVision | En «¿Cómo fue la acción?» puedes contestar *dudo entre imprudente y temeraria* (o entre legal e imprudente, o entre temeraria y fuerza excesiva). La app calcula **las dos decisiones** y las muestra juntas. Si las dos coinciden, lo dice. |
| **Imagen no concluyente** | VAR, FVS | Nueva respuesta: *la imagen no deja verlo*. Resultado: se mantiene la decisión del campo. |
| **Revisión a ciegas** | RefereeBench | Con esta casilla, la app oculta lo que ha medido hasta que respondes. Al final te dice si **coincides o no** con lo que midió. |
| **Pruebas en el informe** | refvision-ai | El informe guarda lo que midió la app, si la postura era fiable, si tu decisión coincide con la medida y, en zona gris, la otra lectura. |
| **Confirmar la caída con la postura** | PLOS One, Gate-Shift-Pose | Cuando el jugador se ve bien, la app mira el ángulo del tronco y la altura de la cadera. Si la postura no muestra una caída, baja la prioridad de la jugada (puede ser alguien que se agacha). |
| **Esqueletos solo si son fiables** | FoulMFNet | Ya no se dibujan esqueletos dudosos que confunden. |
| **Faltas sin caída (frenazos)** | El hueco de todos los sistemas basados en caídas | Si un jugador que corría (más de 1,6 alturas por segundo, de forma constante) pierde más de la mitad de su velocidad de golpe justo cuando un rival se le pega, y no cae, se marca en morado como *posible agarrón o empujón*. Se descartan los planos cortos, los corrillos, los cambios de plano y los compañeros. Si la postura es fiable, dice si hubo contacto y con qué parte. |
| **Petición de revisión** | Football Video Support de la FIFA | Botón «Piden revisión»: indicas quién la pide y qué se decidió en el campo, y la app te dice si la revisión **confirma o cambia** esa decisión. El informe cuenta las revisiones pedidas y las cambiadas. |

## 4. Qué no hemos copiado y por qué

- **Modelos de vídeo grandes** (VideoMAE, MViT, SlowFast, TAdaFormer): pesan cientos de MB, necesitan GPU y se entrenan con fútbol profesional desde varias cámaras. En un navegador y con vídeo amateur no funcionarían, y aun así solo aciertan el 40–52 %.
- **Modelos de lenguaje con vídeo como segunda opinión** (Qwen3-VL, Gemini): necesitarían enviar el vídeo a un servidor de pago, y hoy aciertan menos de lo que parece (RefereeBench). Se podría añadir como opción si quieres. La app ya prepara los fotogramas clave y las preguntas de la Regla 12 que habría que darle.
- **GPS del árbitro** (Ref-Vision): necesita un reloj y otro producto.

## 5. Próximos pasos posibles

1. ~~Detectar empujones y agarrones sin caída~~ y ~~petición de revisión al estilo FVS~~: hechos (ver arriba). En 50 minutos de retransmisión a 480p, el detector de frenazos marca 12 momentos: 6 son disputas reales entre dos jugadoras (no sabemos cuáles fueron falta) y 6 son falsos avisos (gente junto a las vallas, el saludo antes del partido, una transición de la realización). Con una cámara fija en un partido amateur debería fallar menos, pero hay que medirlo.
2. **Segunda cámara**: si alguien graba desde otro ángulo, sincronizar los dos vídeos por el pitido.
3. **Medir la precisión con tus partidos**: si nos marcas qué fue falta en 2 o 3 partidos tuyos, podemos medir cuántas jugadas encuentra y cuántas sobran, y ajustar los umbrales.
