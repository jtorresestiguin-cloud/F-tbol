/* Postura de cada jugador (33 puntos del cuerpo) con MediaPipe Pose Landmarker (Google, Apache-2.0).
 * Se ejecuta "de arriba abajo": se recorta la caja de cada jugador, se amplía y, entre las personas que aparezcan, se elige la que encaja con su caja. */
(function (global) {
  'use strict';
  let marcador = null;
  const lienzo = document.createElement('canvas');
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });

  async function cargar() {
    if (marcador) return marcador;
    const base = new URL('vendor/mediapipe/', location.href).href;
    const vision = await import(base + 'vision_bundle.mjs');
    const archivos = await vision.FilesetResolver.forVisionTasks(base + 'wasm');
    marcador = await vision.PoseLandmarker.createFromOptions(archivos, {
      baseOptions: { modelAssetPath: new URL('modelos/pose_landmarker_full.task', location.href).href, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numPoses: 3,
      minPoseDetectionConfidence: 0.3,
      minPosePresenceConfidence: 0.3,
    });
    return marcador;
  }

  /**
   * Postura del jugador de la caja [x1,y1,x2,y2] (en píxeles de la imagen fuente de ancho W y alto H).
   * Devuelve 33 puntos [x, y, visibilidad] en píxeles de la imagen, o null.
   */
  function enCaja(fuente, caja, W, H) {
    const [x1, y1, x2, y2] = caja;
    const w = x2 - x1, h = y2 - y1;
    // margen: los brazos y piernas extendidos (o tumbado) salen de la caja
    const lado = Math.max(w, h) * 1.35;
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    const sx = Math.max(0, cx - lado / 2), sy = Math.max(0, cy - lado / 2);
    const sw = Math.min(W - sx, lado), sh = Math.min(H - sy, lado);
    const T = 256;
    const esc = T / Math.max(sw, sh);
    lienzo.width = Math.round(sw * esc); lienzo.height = Math.round(sh * esc);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fuente, sx, sy, sw, sh, 0, 0, lienzo.width, lienzo.height);
    const r = marcador.detect(lienzo);
    if (!r.landmarks || !r.landmarks.length) return null;
    // si hay varias personas en el recorte, la que mejor encaja con la caja del jugador
    const caj = [(x1 - sx) / sw, (y1 - sy) / sh, (x2 - sx) / sw, (y2 - sy) / sh];
    let L = null, mejor = -1;
    for (const cand of r.landmarks) {
      const v = cand.filter((p) => (p.visibility ?? 1) > 0.5);
      if (v.length < 8) continue;
      const bx = [Math.min(...v.map((p) => p.x)), Math.min(...v.map((p) => p.y)), Math.max(...v.map((p) => p.x)), Math.max(...v.map((p) => p.y))];
      const ix = Math.max(0, Math.min(bx[2], caj[2]) - Math.max(bx[0], caj[0])), iy = Math.max(0, Math.min(bx[3], caj[3]) - Math.max(bx[1], caj[1]));
      const inter = ix * iy, u = (bx[2] - bx[0]) * (bx[3] - bx[1]) + (caj[2] - caj[0]) * (caj[3] - caj[1]) - inter;
      const s = u > 0 ? inter / u : 0;
      if (s > mejor) { mejor = s; L = cand; }
    }
    if (!L || mejor < 0.3) return null;
    return L.map((p) => [
      Math.round((sx + p.x * sw) * 10) / 10,
      Math.round((sy + p.y * sh) * 10) / 10,
      Math.round((p.visibility ?? 1) * 100) / 100,
    ]);
  }

  global.Postura = { cargar, enCaja };
})(window);
