/* Detección de jugadores y balón en el navegador con YOLOX-Tiny (Apache-2.0) y ONNX Runtime Web (MIT).
 * El vídeo no sale del dispositivo: se recorre fotograma a fotograma en un <video> oculto. */
(function (global) {
  'use strict';

  const TAM = 416;
  let sesion = null;

  async function cargarModelo(ruta, alProgreso) {
    if (sesion) return sesion;
    const ort = global.ort;
    ort.env.wasm.wasmPaths = new URL('vendor/ort/', location.href).href;
    ort.env.wasm.numThreads = global.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    // descarga con progreso (el modelo pesa unos 20 MB)
    const r = await fetch(ruta);
    const total = +r.headers.get('content-length') || 0;
    const lector = r.body.getReader();
    const trozos = [];
    let n = 0;
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      trozos.push(value); n += value.length;
      if (alProgreso && total) alProgreso(n / total);
    }
    const buf = new Uint8Array(n);
    let o = 0;
    for (const t of trozos) { buf.set(t, o); o += t.length; }
    sesion = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return sesion;
  }

  // rejilla de anclas de YOLOX
  const rejilla = [];
  for (const s of [8, 16, 32]) {
    const n = TAM / s;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) rejilla.push([x, y, s]);
  }

  const lienzo = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (lienzo) { lienzo.width = TAM; lienzo.height = TAM; }
  const ctx = lienzo ? lienzo.getContext('2d', { willReadFrequently: true }) : null;

  /** Ejecuta el modelo sobre un trozo (sx,sy,sw,sh) de la imagen fuente. */
  async function inferir(fuente, sx, sy, sw, sh) {
    const r = Math.min(TAM / sw, TAM / sh);
    ctx.fillStyle = 'rgb(114,114,114)';
    ctx.fillRect(0, 0, TAM, TAM);
    ctx.drawImage(fuente, sx, sy, sw, sh, 0, 0, Math.round(sw * r), Math.round(sh * r));
    const px = ctx.getImageData(0, 0, TAM, TAM).data;
    const plano = TAM * TAM;
    const x = new Float32Array(3 * plano);
    for (let i = 0; i < plano; i++) {
      // YOLOX espera BGR en 0-255
      x[i] = px[4 * i + 2];
      x[plano + i] = px[4 * i + 1];
      x[2 * plano + i] = px[4 * i];
    }
    const ort = global.ort;
    const res = await sesion.run({ [sesion.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, TAM, TAM]) });
    const out = res[sesion.outputNames[0]].data;
    const P = [], B = [];
    for (let i = 0; i < rejilla.length; i++) {
      const o = i * 85;
      const obj = out[o + 4];
      if (obj < 0.1) continue;
      const sp = obj * out[o + 5], sb = obj * out[o + 5 + 32];
      if (sp < 0.3 && sb < 0.15) continue;
      const [gx, gy, s] = rejilla[i];
      const cx = (out[o] + gx) * s, cy = (out[o + 1] + gy) * s;
      const w = Math.exp(out[o + 2]) * s, h = Math.exp(out[o + 3]) * s;
      const caja = [(cx - w / 2) / r + sx, (cy - h / 2) / r + sy, (cx + w / 2) / r + sx, (cy + h / 2) / r + sy];
      if (sp >= 0.3) P.push([...caja, sp]);
      if (sb >= 0.15) B.push([...caja, sb]);
    }
    return { P, B };
  }

  // color medio del pecho (zona central de la parte de arriba de la caja), para separar equipos
  const pecho = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (pecho) { pecho.width = 4; pecho.height = 4; }
  const pctx = pecho ? pecho.getContext('2d', { willReadFrequently: true }) : null;
  function colorPecho(fuente, c) {
    const w = c[2] - c[0], h = c[3] - c[1];
    pctx.drawImage(fuente, c[0] + 0.3 * w, c[1] + 0.18 * h, 0.4 * w, 0.27 * h, 0, 0, 4, 4);
    const d = pctx.getImageData(0, 0, 4, 4).data;
    const r = [], g = [], b = [];
    for (let i = 0; i < d.length; i += 4) { r.push(d[i]); g.push(d[i + 1]); b.push(d[i + 2]); }
    const med = (L) => L.sort((x, y) => x - y)[L.length >> 1];
    return [med(r), med(g), med(b)];
  }

  function nms(L, umbral) {
    L.sort((a, b) => b[4] - a[4]);
    const out = [];
    for (const c of L) if (!out.some((o) => global.Sospechas.iou(o, c) > umbral)) out.push(c);
    return out;
  }

  /** Detecta en la imagen actual de `fuente` (video o canvas). preciso = imagen entera + dos mitades. */
  async function detectar(fuente, W, H, preciso) {
    const trozos = [[0, 0, W, H]];
    if (preciso) {
      const m = Math.round(W * 0.55);
      trozos.push([0, 0, m, H], [W - m, 0, m, H]);
    }
    let P = [], B = [];
    for (const t of trozos) {
      const r = await inferir(fuente, ...t);
      P = P.concat(r.P); B = B.concat(r.B);
    }
    const red = (c) => c.map((v, i) => (i < 4 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100));
    const p = nms(P, 0.5).map(red);
    return { p, b: nms(B, 0.3).slice(0, 3).map(red), c: p.map((c) => colorPecho(fuente, c)) };
  }

  // miniatura 16x9 en gris: sirve para notar los cambios de plano
  const mini = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (mini) { mini.width = 16; mini.height = 9; }
  const mctx = mini ? mini.getContext('2d', { willReadFrequently: true }) : null;
  function firma(fuente) {
    mctx.drawImage(fuente, 0, 0, 16, 9);
    const d = mctx.getImageData(0, 0, 16, 9).data;
    let s = '';
    for (let i = 0; i < d.length; i += 4) s += String.fromCharCode(48 + ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) >> 2));
    return s;
  }

  function esperar(video, evento) {
    return new Promise((ok) => video.addEventListener(evento, ok, { once: true }));
  }

  /**
   * Recorre el vídeo a `hz` fotogramas por segundo.
   * alAvance({k, total, t, frame, ms}) se llama tras cada fotograma; devuelve frames.
   * control.parar = true detiene el análisis.
   */
  async function analizarVideo(video, { hz = 5, preciso = false, desde = 0, hasta = null, alAvance, control = {} }) {
    const W = video.videoWidth, H = video.videoHeight;
    const fin = Math.min(hasta || video.duration, video.duration);
    const frames = [];
    const total = Math.floor((fin - desde) * hz);
    for (let k = 0; k < total; k++) {
      if (control.parar) break;
      const t = desde + k / hz;
      const t0 = performance.now();
      video.currentTime = t + 0.001;
      await esperar(video, 'seeked');
      const f = await detectar(video, W, H, preciso);
      f.t = +t.toFixed(3);
      f.firma = firma(video);
      frames.push(f);
      if (alAvance) alAvance({ k, total, t, frame: f, ms: performance.now() - t0 });
    }
    return { frames, info: { w: W, h: H, hz } };
  }

  /** Extrae el sonido del archivo y busca pitidos. Devuelve [] si no hay audio o el archivo es enorme. */
  async function silbatos(archivo) {
    if (!archivo || archivo.size > 450e6) return { pitidos: [], aviso: 'Archivo muy grande: no se analiza el sonido.' };
    try {
      const buf = await archivo.arrayBuffer();
      const sr = 11025;
      const Ctx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
      const ctxA = new Ctx(1, sr, sr);
      const audio = await ctxA.decodeAudioData(buf);
      // mezcla a mono (decodeAudioData ya remuestrea a 11025 Hz)
      const n = audio.length;
      const mono = new Float32Array(n);
      for (let c = 0; c < audio.numberOfChannels; c++) {
        const d = audio.getChannelData(c);
        for (let i = 0; i < n; i++) mono[i] += d[i] / audio.numberOfChannels;
      }
      return { pitidos: global.Silbato.detectar(mono, audio.sampleRate) };
    } catch (e) {
      return { pitidos: [], aviso: 'El vídeo no tiene sonido o el navegador no puede leerlo.' };
    }
  }

  global.Deteccion = { cargarModelo, detectar, analizarVideo, silbatos };
})(window);
