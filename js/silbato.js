/* Detección del silbato del árbitro en el sonido del vídeo.
 * Un silbato es un tono casi puro y fuerte entre 2 y 5 kHz: en el espectro aparece como un pico
 * estrecho que destaca mucho sobre el resto (voces, público y balón reparten la energía).
 * Funciona en el navegador (window.Silbato) y en Node. */
(function (global) {
  'use strict';

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  /**
   * samples: Float32Array mono; sr: frecuencia de muestreo.
   * Devuelve [{t, fin, fuerza (0-1), hz}] con los pitidos encontrados.
   */
  function detectar(samples, sr, opts = {}) {
    const N = 1024, paso = 512;
    const lo = Math.floor((opts.min || 2000) * N / sr), hi = Math.min(N / 2 - 2, Math.ceil((opts.max || 5000) * N / sr));
    const ventana = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
    const re = new Float32Array(N), im = new Float32Array(N);
    const marcos = [];
    for (let s = 0; s + N <= samples.length; s += paso) {
      for (let i = 0; i < N; i++) { re[i] = samples[s + i] * ventana[i]; im[i] = 0; }
      fft(re, im);
      let total = 0, pico = 0, kp = 0;
      const mag = new Float32Array(N / 2);
      for (let k = 1; k < N / 2; k++) {
        const m = re[k] * re[k] + im[k] * im[k];
        mag[k] = m; total += m;
        if (k >= lo && k <= hi && m > pico) { pico = m; kp = k; }
      }
      // energía del pico (±2 bandas) frente a toda la del marco, y frente a la mediana de la banda
      let ep = 0;
      for (let k = kp - 2; k <= kp + 2; k++) ep += mag[k] || 0;
      const banda = Array.from(mag.subarray(lo, hi + 1)).sort((a, b) => a - b);
      const mediana = banda[banda.length >> 1] || 1e-12;
      const rms = Math.sqrt(total / N);
      marcos.push({ t: s / sr, ratio: total > 0 ? ep / total : 0, tono: pico / mediana, hz: (kp * sr) / N, rms });
    }
    // nivel de ruido general para descartar marcos casi en silencio
    const nivel = marcos.map((m) => m.rms).sort((a, b) => a - b)[Math.floor(marcos.length * 0.5)] || 0;
    const es = (m) => m.ratio > (opts.ratio || 0.35) && m.tono > (opts.tono || 60) && m.rms > 0.3 * nivel;
    const out = [];
    const minDur = opts.minDur || 0.12;
    let ini = -1;
    for (let i = 0; i <= marcos.length; i++) {
      const si = i < marcos.length && es(marcos[i]);
      if (si && ini < 0) ini = i;
      if (!si && ini >= 0) {
        // permitir un hueco de un marco (pitidos con trino)
        if (i + 1 < marcos.length && es(marcos[i + 1])) continue;
        const tramo = marcos.slice(ini, i);
        const dur = tramo.length * paso / sr;
        if (dur >= minDur) {
          const r = tramo.reduce((a, m) => a + m.ratio, 0) / tramo.length;
          const hz = tramo.reduce((a, m) => a + m.hz, 0) / tramo.length;
          out.push({ t: +marcos[ini].t.toFixed(2), fin: +(marcos[i - 1].t + N / sr).toFixed(2), fuerza: +Math.min(1, r).toFixed(2), hz: Math.round(hz) });
        }
        ini = -1;
      }
    }
    // unir pitidos separados por menos de 0,35 s (un pitido largo o doble)
    const unidos = [];
    for (const p of out) {
      const u = unidos[unidos.length - 1];
      if (u && p.t - u.fin < 0.35) { u.fin = p.fin; u.fuerza = Math.max(u.fuerza, p.fuerza); }
      else unidos.push({ ...p });
    }
    return unidos;
  }

  const api = { detectar, fft };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Silbato = api;
})(typeof window !== 'undefined' ? window : globalThis);
