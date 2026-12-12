/* De las detecciones (cajas de personas y balón por fotograma) a las jugadas sospechosas.
 * 1. Seguimiento: une las cajas de un fotograma con las del anterior.
 * 2. Caídas: la caja de un jugador pasa de "de pie" a "tumbado" (mucho más baja y más ancha) en menos de un segundo.
 * 3. Contactos: dos jugadores a la misma profundidad cuyas cajas se tocan, mejor si venían acercándose deprisa.
 * 4. Jugada sospechosa: contacto + caída de uno de los dos (lo más típico de una falta), o una caída sola.
 * Es una ayuda para encontrar jugadas: no decide si hay falta. */
(function (global) {
  'use strict';

  const iou = (a, b) => {
    const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
    const x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
    const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i;
    return u > 0 ? i / u : 0;
  };
  const alto = (c) => c[3] - c[1];
  const ancho = (c) => c[2] - c[0];
  const pie = (c) => [(c[0] + c[2]) / 2, c[3]];

  /** Diferencia media entre dos miniaturas en gris (0-255) para detectar cambios de plano. */
  function distanciaFirma(a, b) {
    let d = 0;
    for (let i = 0; i < a.length; i++) d += Math.abs(a.charCodeAt(i) - b.charCodeAt(i));
    return (d / a.length) * 4;
  }

  /** Seguimiento sencillo por solape y distancia. Añade el id de pista a cada caja (posición 5). */
  function seguir(frames, opts = {}) {
    const maxHueco = opts.maxHueco || 4;
    let sig = 1;
    let vivas = []; // {id, caja, ultimo, v:[dx,dy]}
    frames.forEach((f, k) => {
      const cajas = f.p.filter((c) => c[4] >= (opts.umbral || 0.3) && alto(c) > (opts.altoMin || 18));
      // movimiento de la cámara: desplazamiento mediano de las cajas que solapan claramente con la imagen anterior
      const dxs = [], dys = [];
      for (const c of cajas) {
        let mejor = null, mi = 0.3;
        for (const p of vivas) if (p.ultimo === k - 1) { const s = iou(c, p.caja); if (s > mi) { mi = s; mejor = p; } }
        if (mejor) { dxs.push((c[0] + c[2] - mejor.caja[0] - mejor.caja[2]) / 2 - mejor.v[0]); dys.push(c[3] - mejor.caja[3] - mejor.v[1]); }
      }
      const med = (L) => (L.length >= 2 ? L.sort((a, b) => a - b)[L.length >> 1] : 0);
      const gx = med(dxs), gy = med(dys);
      const pares = [];
      cajas.forEach((c, i) => vivas.forEach((p, j) => {
        const hueco = k - p.ultimo;
        const mx = p.v[0] * hueco + gx, my = p.v[1] * hueco + gy;
        const pred = [p.caja[0] + mx, p.caja[1] + my, p.caja[2] + mx, p.caja[3] + my];
        const s = iou(c, pred);
        const d = Math.hypot(pie(c)[0] - pie(pred)[0], (c[1] + c[3]) / 2 - (pred[1] + pred[3]) / 2);
        const h = Math.max(alto(p.caja), alto(c));
        if (s > 0.1 || d < 0.6 * h) pares.push([s - d / (h * 4), i, j]);
      }));
      pares.sort((a, b) => b[0] - a[0]);
      const usadaC = new Set(), usadaP = new Set();
      f.ids = new Array(f.p.length).fill(0);
      // cambio de plano (realización de TV, repetición): casi nada enlaza con la imagen anterior
      const recientes = vivas.filter((p) => p.ultimo === k - 1).length;
      const enlazables = new Set(pares.filter(([s]) => s > -0.05).map(([, i]) => i)).size;
      f.corte = k > 0 && (recientes >= 3 && cajas.length >= 3 && enlazables < 0.35 * Math.min(recientes, cajas.length) ||
        recientes >= 2 && cajas.length === 0 || (f.firma && frames[k - 1].firma && distanciaFirma(f.firma, frames[k - 1].firma) > 28));
      if (f.corte) { vivas = []; pares.length = 0; }
      for (const [, i, j] of pares) {
        if (usadaC.has(i) || usadaP.has(j)) continue;
        usadaC.add(i); usadaP.add(j);
        const p = vivas[j];
        const c = cajas[i];
        const hueco = k - p.ultimo;
        const v = [((c[0] + c[2]) / 2 - (p.caja[0] + p.caja[2]) / 2) / hueco, (c[3] - p.caja[3]) / hueco];
        p.v = [0.5 * p.v[0] + 0.5 * v[0], 0.5 * p.v[1] + 0.5 * v[1]];
        p.caja = c; p.ultimo = k;
        f.ids[f.p.indexOf(c)] = p.id;
      }
      cajas.forEach((c, i) => {
        if (usadaC.has(i)) return;
        const p = { id: sig++, caja: c, ultimo: k, v: [0, 0] };
        vivas.push(p);
        f.ids[f.p.indexOf(c)] = p.id;
      });
      vivas = vivas.filter((p) => k - p.ultimo <= maxHueco);
    });
    // pistas: id -> [{k, caja}]
    const pistas = new Map();
    frames.forEach((f, k) => f.p.forEach((c, i) => {
      const id = f.ids[i];
      if (!id) return;
      if (!pistas.has(id)) pistas.set(id, []);
      pistas.get(id).push({ k, caja: c });
    }));
    return pistas;
  }

  /** Caídas: devuelve [{id, k (fotograma en que ya está en el suelo), kInicio, caida (0-1)}] */
  function caidas(pistas, frames, info) {
    const hz = info.hz;
    const W = info.w, H = info.h;
    const out = [];
    for (const [id, P] of pistas) {
      if (P.length < hz) continue;
      let ultima = -1e9;
      for (let n = 0; n < P.length; n++) {
        const { k, caja } = P[n];
        if (k - ultima < 2 * hz) continue;
        // en el borde de la imagen la caja sale cortada: no vale
        const borde = 0.01 * W;
        if (caja[0] < borde || caja[2] > W - borde || caja[3] > H - 0.01 * H || caja[1] < 0.01 * H) continue;
        // ¿estaba de pie hace poco? (altura de referencia en la ventana anterior)
        let ref = 0, kRef = -1;
        for (let m = n - 1; m >= 0 && P[m].k >= k - 1.5 * hz; m--) {
          const c = P[m].caja;
          if (alto(c) > ref && alto(c) > 1.3 * ancho(c)) { ref = alto(c); kRef = P[m].k; }
        }
        if (!ref) continue;
        const h = alto(caja), w = ancho(caja);
        const bajo = h < 0.65 * ref && h < 1.25 * w;
        if (!bajo) continue;
        // debe seguir abajo al menos 0,4 s (un tropiezo no es una caída)
        let sigue = 0, total = 0;
        for (let m = n + 1; m < P.length && P[m].k <= k + 0.8 * hz; m++) {
          total++;
          const c = P[m].caja;
          if (alto(c) < 0.75 * ref) sigue++;
        }
        if (total < 2 || sigue < 0.6 * total) continue;
        // la caja no debe hacerse pequeña por alejarse: el pie apenas se mueve hacia arriba en la imagen
        const cRef = P.find((x) => x.k === kRef).caja;
        if (cRef[3] - caja[3] > 0.3 * ref) continue; // quien cae se queda donde estaba: el pie no sube en la imagen
        if (cRef[1] < 0.01 * H) continue;
        // un jugador en juego se mueve: el público o el banquillo que se sienta no
        let recorrido = 0, ant = null, n0 = 0;
        for (let m = n - 1; m >= 0 && P[m].k >= k - 2 * hz; m--) {
          const c = P[m].caja;
          if (ant) recorrido += Math.hypot((c[0] + c[2]) / 2 - (ant[0] + ant[2]) / 2, c[3] - ant[3]);
          ant = c; n0++;
        }
        if (n0 < 0.5 * hz || recorrido < 0.5 * ref) continue;
        const caida = Math.min(1, (1 - h / ref) / 0.55) * Math.min(1, w / h / 1.3);
        out.push({ id, k, kInicio: kRef, caida, ref });
        ultima = k;
      }
    }
    return out;
  }

  /** Contacto entre dos pistas en un fotograma: cajas que se tocan y pies a la misma profundidad. */
  function enContacto(a, b) {
    const h = Math.max(alto(a), alto(b));
    const sx = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    if (sx < -0.05 * h) return false;
    const sy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    if (sy <= 0) return false;
    // misma profundidad: pies a una altura parecida (o uno ya en el suelo)
    return Math.abs(a[3] - b[3]) < 0.28 * h;
  }

  function cajaEn(P, k) {
    for (const x of P) if (x.k === k) return x.caja;
    return null;
  }

  /** Busca el rival en contacto con `id` cerca del fotograma k (antes de la caída). */
  function contactoAntes(pistas, id, k0, k1) {
    const P = pistas.get(id);
    let mejor = null;
    for (const [otro, Q] of pistas) {
      if (otro === id) continue;
      if (Q[Q.length - 1].k < k0 || Q[0].k > k1) continue;
      let n = 0, primero = -1, vel = 0;
      for (let k = k0; k <= k1; k++) {
        const a = cajaEn(P, k), b = cajaEn(Q, k);
        if (!a || !b) continue;
        if (enContacto(a, b)) {
          n++;
          if (primero < 0) {
            primero = k;
            // velocidad de acercamiento en el segundo anterior (en alturas de jugador por segundo)
            const a0 = cajaEn(P, k - 3) || a, b0 = cajaEn(Q, k - 3) || b;
            const d0 = Math.abs(pie(a0)[0] - pie(b0)[0]), d1 = Math.abs(pie(a)[0] - pie(b)[0]);
            vel = Math.max(0, (d0 - d1) / alto(a)) / 3;
          }
        }
      }
      if (n && (!mejor || n > mejor.n)) mejor = { id: otro, n, k: primero, vel };
    }
    return mejor;
  }

  /** Jugador más cercano a una caja en el fotograma k (para dar contexto a una caída sin contacto claro). */
  function masCercano(frames, k, caja, id) {
    const f = frames[k];
    if (!f) return null;
    let mejor = null;
    f.p.forEach((c, i) => {
      if (!f.ids[i] || f.ids[i] === id) return;
      const d = Math.hypot(pie(c)[0] - pie(caja)[0], pie(c)[1] - pie(caja)[1]) / alto(caja);
      if (!mejor || d < mejor.d) mejor = { id: f.ids[i], d };
    });
    return mejor && mejor.d < 1.5 ? mejor : null;
  }

  function balonCerca(frames, k0, k1, caja) {
    const h = alto(caja);
    for (let k = Math.max(0, k0); k <= Math.min(frames.length - 1, k1); k++) {
      for (const b of frames[k].b || []) {
        const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
        if (Math.abs(cx - (caja[0] + caja[2]) / 2) < 1.5 * h && Math.abs(cy - caja[3]) < 1.2 * h) return true;
      }
    }
    return false;
  }

  /**
   * frames: [{t, p:[[x1,y1,x2,y2,score]...], b:[[...]]}] a ritmo constante.
   * info: {w, h, hz}
   * Devuelve {eventos, frames (con ids de pista)}.
   */
  function analizar(frames, info) {
    const hz = info.hz;
    const pistas = seguir(frames);
    const C = caidas(pistas, frames, info);
    let ev = [];
    for (const c of C) {
      const P = pistas.get(c.id);
      const k0 = Math.max(0, c.kInicio - Math.round(0.6 * hz));
      const con = contactoAntes(pistas, c.id, k0, c.k + 1);
      const caja = cajaEn(P, c.k);
      const kClave = con ? con.k : c.kInicio;
      const cajaClave = cajaEn(P, kClave) || caja;
      let puntos, tipo, texto;
      const cerca = con ? null : masCercano(frames, c.kInicio, cajaEn(P, c.kInicio) || caja, c.id);
      if (con) {
        tipo = 'contacto_caida';
        puntos = 60 + 25 * c.caida + Math.min(15, con.vel * 25);
        texto = 'Contacto entre dos jugadores y uno cae al suelo';
      } else if (cerca) {
        tipo = 'caida_cerca';
        puntos = 35 + 25 * c.caida;
        texto = 'Un jugador cae con un rival cerca (contacto no visible)';
      } else {
        tipo = 'caida';
        puntos = 20 + 20 * c.caida;
        texto = 'Un jugador cae sin nadie cerca';
      }
      const otro = con ? con.id : cerca ? cerca.id : null;
      ev.push({
        tipo, texto,
        puntos: Math.round(Math.min(99, puntos)),
        t: frames[kClave].t,
        tCaida: frames[c.k].t,
        cae: c.id,
        rival: otro,
        contacto: !!con,
        velocidad: con ? +con.vel.toFixed(2) : 0,
        balon: balonCerca(frames, kClave - hz, c.k, cajaClave),
        zona: unir([cajaClave, caja, otro ? cajaEn(pistas.get(otro), kClave) : null]),
      });
    }
    // una sola jugada por cada 2,5 s: la de más puntos
    ev.sort((a, b) => b.puntos - a.puntos);
    const elegidos = [];
    for (const e of ev) if (!elegidos.some((x) => Math.abs(x.t - e.t) < 2.5)) elegidos.push(e);
    elegidos.sort((a, b) => a.t - b.t);
    elegidos.forEach((e, i) => { e.n = i + 1; });
    return { eventos: elegidos, frames };
  }

  function unir(cajas) {
    const L = cajas.filter(Boolean);
    return [Math.min(...L.map((c) => c[0])), Math.min(...L.map((c) => c[1])), Math.max(...L.map((c) => c[2])), Math.max(...L.map((c) => c[3]))].map((v) => Math.round(v));
  }

  /** Sugerencias para el asistente a partir de lo que vio la detección. */
  function sugerencias(e) {
    const s = {};
    if (!e) return s;
    s.contacto = e.contacto ? 'si' : null;
    s.notas = [];
    if (e.contacto) s.notas.push('La detección ve las dos siluetas juntas justo antes de la caída.');
    else s.notas.push('La detección no ve contacto claro: puede estar tapado o no haberlo.');
    if (e.velocidad >= 0.8) s.notas.push('Llegada rápida: se acercaban a más de ' + e.velocidad.toFixed(1) + ' alturas de jugador por segundo.');
    if (e.balon) s.notas.push('El balón estaba cerca: probablemente era una disputa.');
    return s;
  }

  const api = { analizar, seguir, caidas, sugerencias, iou };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Sospechas = api;
})(typeof window !== 'undefined' ? window : globalThis);
