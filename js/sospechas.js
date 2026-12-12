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
        // tapado, no caído: la caja se encoge porque otro jugador más cerca de la cámara le tapa
        let tapado = 0, vistos = 0;
        for (let m = n; m < P.length && P[m].k <= k + 0.8 * hz; m++) {
          const c = P[m].caja, f = frames[P[m].k];
          vistos++;
          const area = alto(c) * ancho(c);
          if (f.p.some((o) => o !== c && o[3] > c[3] + 0.1 * ref &&
            (Math.max(0, Math.min(o[2], c[2]) - Math.max(o[0], c[0])) * Math.max(0, Math.min(o[3], c[3]) - Math.max(o[1], c[1]))) > 0.5 * area)) tapado++;
        }
        if (tapado >= 0.5 * vistos) continue;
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

  /** Rivales pegados: las cajas se solapan de verdad en horizontal y los pies están a la misma profundidad. */
  function pegados(a, b) {
    const h = Math.max(alto(a), alto(b));
    const sx = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    if (sx < 0.1 * Math.min(ancho(a), ancho(b))) return false;
    return Math.abs(a[3] - b[3]) < 0.15 * h;
  }

  function cajaEn(P, k) {
    for (const x of P) if (x.k === k) return x.caja;
    return null;
  }

  // ---------- equipos por el color de la camiseta ----------
  // Cada caja trae el color medio del pecho (f.c[i] = [r,g,b]). Se agrupan las pistas en 4 grupos de color;
  // los dos más numerosos son los equipos y el resto (árbitro, porteros, público) queda como «otro».
  function aLab(c) {
    const f = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
    const [r, g, b] = c.map(f);
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089;
    const g3 = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * g3(y) - 16, 500 * (g3(x) - g3(y)), 200 * (g3(y) - g3(z))];
  }

  function equipos(frames, pistas) {
    const col = [];
    for (const [id, P] of pistas) {
      const cs = P.map(({ k, caja }) => { const f = frames[k]; const i = f.p.indexOf(caja); return f.c && f.c[i]; }).filter(Boolean);
      if (cs.length < 2) continue;
      const med = [0, 1, 2].map((j) => cs.map((c) => c[j]).sort((x, y) => x - y)[cs.length >> 1]);
      col.push({ id, lab: aLab(med), n: cs.length, rgb: med });
    }
    const res = new Map();
    if (col.length < 4) return { de: res, colores: [] };
    const d2 = (a, b) => (a[0] - b[0]) ** 2 * 0.5 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    // k-medias con 4 grupos, semillas lejanas entre sí (determinista)
    const orden = [...col].sort((a, b) => b.n - a.n);
    const cen = [orden[0].lab];
    while (cen.length < 4) {
      let mejor = null, md = -1;
      for (const c of col) { const d = Math.min(...cen.map((x) => d2(x, c.lab))); if (d > md) { md = d; mejor = c; } }
      cen.push(mejor.lab);
    }
    let grupo = new Array(col.length).fill(0);
    for (let it = 0; it < 20; it++) {
      grupo = col.map((c) => { let g = 0; cen.forEach((x, j) => { if (d2(x, c.lab) < d2(cen[g], c.lab)) g = j; }); return g; });
      for (let j = 0; j < 4; j++) {
        const m = col.filter((_, i) => grupo[i] === j);
        const w = m.reduce((s, c) => s + c.n, 0);
        if (w) cen[j] = [0, 1, 2].map((q) => m.reduce((s, c) => s + c.lab[q] * c.n, 0) / w);
      }
    }
    const peso = [0, 1, 2, 3].map((j) => col.reduce((s, c, i) => s + (grupo[i] === j ? c.n : 0), 0));
    const [g1, g2] = [0, 1, 2, 3].sort((a, b) => peso[b] - peso[a]);
    const colores = [g1, g2].map((g) => {
      const m = col.filter((_, i) => grupo[i] === g);
      return [0, 1, 2].map((q) => Math.round(m.reduce((s, c) => s + c.rgb[q] * c.n, 0) / m.reduce((s, c) => s + c.n, 0)));
    });
    col.forEach((c, i) => res.set(c.id, grupo[i] === g1 ? 'A' : grupo[i] === g2 ? 'B' : 'otro'));
    return { de: res, colores };
  }

  /**
   * ¿Quién estaba pegado al que cae justo cuando empieza a caer? Devuelve el rival (otro equipo)
   * y, aparte, si solo había compañeros.
   */
  function quienCerca(pistas, eq, id, k0, k1) {
    const P = pistas.get(id);
    const mio = eq.get(id);
    let rival = null, companero = null;
    for (const [otro, Q] of pistas) {
      if (otro === id) continue;
      if (Q[Q.length - 1].k < k0 || Q[0].k > k1) continue;
      let n = 0, primero = -1, vel = 0;
      for (let k = k0; k <= k1; k++) {
        const a = cajaEn(P, k), b = cajaEn(Q, k);
        if (!a || !b || !pegados(a, b)) continue;
        n++;
        if (primero < 0) {
          primero = k;
          const a0 = cajaEn(P, k - 3) || a, b0 = cajaEn(Q, k - 3) || b;
          vel = Math.max(0, (Math.abs(pie(a0)[0] - pie(b0)[0]) - Math.abs(pie(a)[0] - pie(b)[0])) / alto(a)) / 3;
        }
      }
      if (!n) continue;
      const suyo = eq.get(otro);
      const mismo = mio && suyo && mio !== 'otro' && mio === suyo;
      const x = { id: otro, n, k: primero, vel };
      if (mismo) { if (!companero || n > companero.n) companero = x; }
      else if (!rival || n > rival.n) rival = x;
    }
    return { rival, companero };
  }

  // ---------- frenazos: faltas sin caída (agarrón, empujón, bloqueo) ----------
  /** Movimiento de la cámara entre cada fotograma y el anterior: mediana del desplazamiento de los pies. */
  function movimientoCamara(pistas, frames) {
    const dx = frames.map(() => []), dy = frames.map(() => []);
    for (const P of pistas.values()) {
      for (let n = 1; n < P.length; n++) {
        if (P[n].k !== P[n - 1].k + 1) continue;
        const a = pie(P[n - 1].caja), b = pie(P[n].caja);
        dx[P[n].k].push(b[0] - a[0]); dy[P[n].k].push(b[1] - a[1]);
      }
    }
    const med = (L) => (L.length >= 3 ? L.sort((x, y) => x - y)[L.length >> 1] : 0);
    return frames.map((f, k) => [med(dx[k]), med(dy[k])]);
  }

  /**
   * Un jugador que corre se para de golpe justo cuando un rival se le pega, y no cae.
   * Es lo que deja ver una cámara de un agarrón, un empujón que frena o un bloqueo.
   * Devuelve [{id, k, rival, antes, despues}] (velocidades en alturas de jugador por segundo).
   */
  function frenazos(pistas, frames, info, eq, yaCaidas) {
    const hz = info.hz, W = info.w, H = info.h;
    const cam = movimientoCamara(pistas, frames);
    const out = [];
    for (const [id, P] of pistas) {
      if (P.length < 2 * hz) continue;
      // velocidad sobre el suelo, quitando el giro de la cámara
      const vel = new Map();
      for (let n = 1; n < P.length; n++) {
        if (P[n].k !== P[n - 1].k + 1 || frames[P[n].k].corte) continue;
        const a = pie(P[n - 1].caja), b = pie(P[n].caja), c = cam[P[n].k];
        const h = Math.max(alto(P[n].caja), alto(P[n - 1].caja));
        vel.set(P[n].k, Math.hypot(b[0] - a[0] - c[0], (b[1] - a[1] - c[1]) * 2) * hz / h);
      }
      // mediana de la velocidad en un tramo (la media se dispara con un salto de caja o un cambio de identidad)
      const tramo = (k0, k1) => { const L = []; for (let k = k0; k <= k1; k++) if (vel.has(k)) L.push(vel.get(k)); return L.length >= Math.max(2, 0.6 * (k1 - k0 + 1)) ? L.sort((x, y) => x - y) : null; };
      const cortes = frames.map((f, k) => (f.corte ? k : -1)).filter((k) => k >= 0);
      let ultima = -1e9;
      for (const { k, caja } of P) {
        if (k - ultima < 2 * hz) continue;
        if (alto(caja) < 1.3 * ancho(caja)) continue; // sigue de pie
        if (alto(caja) > 0.3 * H) continue; // plano corto (tele, banquillo): no es una jugada en juego
        if (cortes.some((kc) => Math.abs(kc - k) < 1.5 * hz)) continue; // cerca de un cambio de plano
        if (caja[0] < 0.01 * W || caja[2] > 0.99 * W || caja[3] > 0.99 * H || caja[1] < 0.01 * H) continue;
        const w = Math.max(2, Math.round(0.6 * hz));
        const A = tramo(k - w, k - 1), D = tramo(k + 1, k + w);
        if (!A || !D) continue;
        const antes = A[A.length >> 1], despues = D[D.length >> 1];
        if (antes < 1.6 || A[0] < 1.0 || despues > 0.45 * antes) continue; // corría de forma constante y se para de golpe
        // en un corrillo (saque, celebración, tiempo muerto) todos se tocan: no vale
        const f = frames[k];
        const juntos = f.p.filter((o) => o !== caja && pegados(o, caja)).length;
        if (juntos > 2) continue;
        if (f.p.filter((o) => alto(o) > 0.5 * alto(caja)).length < 4) continue; // pocos jugadores a la vista: plano raro
        if (yaCaidas.some((c) => c.id === id && Math.abs(c.k - k) < 2 * hz)) continue; // eso ya es una caída
        // un rival pegado justo en ese momento
        const mio = eq.get(id);
        let rival = null;
        for (const [otro, Q] of pistas) {
          if (otro === id) continue;
          const suyo = eq.get(otro);
          if (mio && suyo && mio !== 'otro' && mio === suyo) continue;
          if (suyo === 'otro' && mio && mio !== 'otro') continue; // árbitro o público
          let n2 = 0;
          for (let kk = k - 1; kk <= k + 1; kk++) { const a = cajaEn(P, kk), b = cajaEn(Q, kk); if (a && b && pegados(a, b)) n2++; }
          if (n2 >= 2 && (!rival || n2 > rival.n)) rival = { id: otro, n: n2 };
        }
        if (!rival) continue;
        out.push({ id, k, rival: rival.id, antes: +antes.toFixed(2), despues: +despues.toFixed(2) });
        ultima = k;
      }
    }
    return out;
  }

  function balonCerca(frames, k0, k1, caja, radio = 1.5) {
    const h = alto(caja);
    for (let k = Math.max(0, k0); k <= Math.min(frames.length - 1, k1); k++) {
      for (const b of frames[k].b || []) {
        const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
        if (Math.abs(cx - (caja[0] + caja[2]) / 2) < radio * h && Math.abs(cy - caja[3]) < 0.8 * radio * h) return true;
      }
    }
    return false;
  }

  const TEXTO = {
    cerca: 'Cae justo cuando un rival está pegado a él',
    companero: 'Cae al chocar con un compañero',
    sola: 'Cae sin ningún rival pegado: posible resbalón',
    frenazo: 'Frenado en seco con un rival pegado: posible agarrón o empujón',
  };

  /**
   * frames: [{t, p:[[x1,y1,x2,y2,score]...], b:[[...]], c:[[r,g,b]...]}] a ritmo constante.
   * info: {w, h, hz}
   * Devuelve {eventos, frames (con ids de pista), equipos}.
   */
  function analizar(frames, info) {
    const hz = info.hz;
    const pistas = seguir(frames);
    const eqs = equipos(frames, pistas);
    const C = caidas(pistas, frames, info);
    let ev = [];
    for (const c of C) {
      const P = pistas.get(c.id);
      // el contacto que importa es el del momento en que empieza a caer (±0,4 s)
      const k0 = Math.max(0, c.kInicio - Math.round(0.4 * hz));
      const k1 = Math.min(c.k, c.kInicio + Math.round(0.4 * hz));
      const { rival, companero } = quienCerca(pistas, eqs.de, c.id, k0, k1);
      const caja = cajaEn(P, c.k);
      const tipo = rival ? 'cerca' : companero ? 'companero' : 'sola';
      const quien = rival || companero;
      const kClave = quien ? quien.k : c.kInicio;
      const cajaClave = cajaEn(P, kClave) || caja;
      const puntos = tipo === 'cerca' ? 55 + 25 * c.caida + Math.min(15, rival.vel * 25) : tipo === 'companero' ? 20 + 10 * c.caida : 25 + 15 * c.caida;
      ev.push({
        tipo, texto: TEXTO[tipo],
        puntos: Math.round(Math.min(99, puntos)),
        t: frames[kClave].t,
        tInicio: frames[c.kInicio].t,
        tCaida: frames[c.k].t,
        cae: c.id,
        rival: quien ? quien.id : null,
        equipoCae: eqs.de.get(c.id) || null,
        equipoRival: quien ? eqs.de.get(quien.id) || null : null,
        velocidad: rival ? +rival.vel.toFixed(2) : 0,
        balon: balonCerca(frames, kClave - hz, c.k, cajaClave),
        zona: unir([cajaClave, caja, quien ? cajaEn(pistas.get(quien.id), kClave) : null]),
      });
    }
    // faltas sin caída: frenazo con un rival pegado
    for (const fz of frenazos(pistas, frames, info, eqs.de, C)) {
      const caja = cajaEn(pistas.get(fz.id), fz.k);
      ev.push({
        tipo: 'frenazo', texto: TEXTO.frenazo,
        puntos: Math.round(Math.min(60, 30 + 6 * (fz.antes - 1.6) + (balonCerca(frames, fz.k - hz, fz.k + hz, caja, 2.5) ? 12 : 0))),
        t: frames[fz.k].t, tInicio: frames[fz.k].t, tCaida: frames[Math.min(frames.length - 1, fz.k + Math.round(0.6 * hz))].t,
        cae: fz.id, rival: fz.rival,
        equipoCae: eqs.de.get(fz.id) || null, equipoRival: eqs.de.get(fz.rival) || null,
        velocidad: fz.antes, frena: fz.despues,
        balon: balonCerca(frames, fz.k - hz, fz.k + hz, caja),
        zona: unir([caja, cajaEn(pistas.get(fz.rival), fz.k)]),
      });
    }
    // una sola jugada por cada 2,5 s: la de más puntos
    ev.sort((a, b) => b.puntos - a.puntos);
    const elegidos = [];
    for (const e of ev) if (!elegidos.some((x) => Math.abs(x.t - e.t) < 2.5)) elegidos.push(e);
    elegidos.sort((a, b) => a.t - b.t);
    elegidos.forEach((e, i) => { e.n = i + 1; });
    return { eventos: elegidos, frames, equipos: eqs };
  }

  function unir(cajas) {
    const L = cajas.filter(Boolean);
    return [Math.min(...L.map((c) => c[0])), Math.min(...L.map((c) => c[1])), Math.max(...L.map((c) => c[2])), Math.max(...L.map((c) => c[3]))].map((v) => Math.round(v));
  }

  // ---------- contacto con la postura (33 puntos de MediaPipe) ----------
  // Partes del rival que suelen cometer la falta y partes del que cae que pueden recibirla.
  const PARTES = { pie: [27, 28, 29, 30, 31, 32], pierna: [25, 26], mano: [15, 16, 17, 18, 19, 20], codo: [13, 14], cuerpo: [11, 12, 23, 24] };
  const SEGMENTOS = [[11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [11, 13], [13, 15], [12, 14], [14, 16], [0, 11], [0, 12]];

  function distPuntoSegmento(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }

  /** ¿Es creíble esta postura para esta caja? (puntos visibles y dentro de la caja ampliada) */
  function posturaFiable(L, caja) {
    if (!L) return false;
    const vis = L.filter((p) => p[2] > 0.5).length;
    if (vis < 20) return false;
    const h = alto(caja), w = ancho(caja), m = 0.35 * Math.max(h, w);
    const dentro = L.filter((p) => p[2] > 0.5 && p[0] > caja[0] - m && p[0] < caja[2] + m && p[1] > caja[1] - m && p[1] < caja[3] + m).length;
    return dentro >= 0.85 * vis;
  }

  /** ¿Son dos posturas la misma persona? (pasa si el recorte del rival incluye al que cae y el modelo elige a este) */
  function mismaPersona(A, B, altura) {
    let d = 0, n = 0;
    for (const i of [0, 11, 12, 23, 24, 25, 26, 27, 28]) {
      if (A[i][2] < 0.5 || B[i][2] < 0.5) continue;
      d += Math.hypot(A[i][0] - B[i][0], A[i][1] - B[i][1]); n++;
    }
    return n >= 4 && d / n < 0.12 * altura;
  }

  /** ¿La postura cae dentro de la caja de su jugador? (centro de las caderas y hombros dentro de la caja) */
  function posturaEnCaja(L, caja) {
    const P = [11, 12, 23, 24].map((i) => L[i]).filter((p) => p[2] > 0.5);
    if (P.length < 2) return false;
    const x = P.reduce((s, p) => s + p[0], 0) / P.length, y = P.reduce((s, p) => s + p[1], 0) / P.length;
    return x > caja[0] && x < caja[2] && y > caja[1] && y < caja[3];
  }

  /**
   * Distancia mínima entre una parte del rival y el cuerpo del que cae, en alturas de jugador.
   * Devuelve {d, parte, punto} o null.
   */
  function contactoPostura(Lcae, Lriv, altura) {
    let mejor = null;
    for (const [parte, idx] of Object.entries(PARTES)) {
      for (const i of idx) {
        const p = Lriv[i];
        if (p[2] < 0.5) continue;
        for (const [a, b] of SEGMENTOS) {
          if (Lcae[a][2] < 0.5 || Lcae[b][2] < 0.5) continue;
          const d = distPuntoSegmento(p, Lcae[a], Lcae[b]) / altura;
          if (!mejor || d < mejor.d) mejor = { d, parte, punto: [p[0], p[1]] };
        }
      }
    }
    return mejor;
  }

  /** Sugerencias para el asistente a partir de lo que vio la detección. */
  function sugerencias(e) {
    const s = { notas: [] };
    if (!e) return s;
    const v = e.verificacion;
    if (v && v.fiable) {
      if (v.contacto) {
        s.contacto = 'si';
        s.notas.push(`La postura muestra contacto: ${v.parte === 'pie' ? 'el pie' : v.parte === 'pierna' ? 'la pierna' : v.parte === 'mano' ? 'la mano' : v.parte === 'codo' ? 'el brazo' : 'el cuerpo'} del rival toca al que cae (${v.tTexto}).`);
      } else {
        s.contacto = 'nada';
        s.notas.push(`Según la postura, ninguna parte del rival llega a tocarle (la más cercana queda a ${Math.round(v.d * 170)} cm aprox.). Puede ser un resbalón o una simulación.`);
      }
    } else if (v && !v.fiable) {
      s.notas.push('Los jugadores se ven demasiado pequeños o tapados para medir la postura: decide tú si hubo contacto.');
    }
    if (e.tipo === 'frenazo') {
      s.notas.unshift(`Corría a ${e.velocidad.toFixed(1)} alturas de jugador por segundo y se frenó en seco justo cuando un rival se le pegó, sin caer. Mira si le agarran, le empujan o le bloquean.`);
      if (!(v && v.fiable)) s.notas.push('Ojo: también se frena quien se para a defender o a esperar el balón.');
      return s;
    }
    if (e.tipo === 'sola') { s.contacto = s.contacto || 'nada'; s.notas.unshift('Ningún rival estaba pegado al jugador cuando empezó a caer.'); }
    if (e.tipo === 'companero') s.notas.unshift('Solo había un compañero de su equipo pegado: un choque entre compañeros no es falta.');
    if (e.tipo === 'cerca' && !(v && v.fiable)) s.notas.unshift('Un rival estaba pegado a él justo cuando empezó a caer.');
    if (e.velocidad >= 0.8) s.notas.push('Llegada rápida: se acercaban a más de ' + e.velocidad.toFixed(1) + ' alturas de jugador por segundo.');
    if (e.balon) s.notas.push('El balón estaba cerca: probablemente era una disputa.');
    if (v && v.caida && !v.caida.cae) s.notas.push(`La postura no muestra una caída clara (tronco a ${v.caida.angulo}°): puede ser un falso aviso.`);
    return s;
  }

  /** ¿Muestra la postura una caída? Compara la primera y la última postura buena del que cae:
   *  tronco inclinado más de 45° o cadera casi a la altura de los pies. Devuelve null si no hay datos. */
  function caidaPostura(Ls) {
    const ok = Ls.filter(Boolean);
    if (ok.length < 2) return null;
    const medida = (L) => {
      const m = (a, b) => [(L[a][0] + L[b][0]) / 2, (L[a][1] + L[b][1]) / 2];
      const hom = m(11, 12), cad = m(23, 24), pie = m(27, 28);
      const ang = Math.atan2(Math.abs(hom[0] - cad[0]), Math.max(1e-6, cad[1] - hom[1])) * 180 / Math.PI;
      const tronco = Math.hypot(hom[0] - cad[0], hom[1] - cad[1]);
      return { ang: cad[1] < hom[1] ? 180 - ang : ang, alturaCadera: (pie[1] - cad[1]) / Math.max(1, tronco) };
    };
    const a = medida(ok[0]), b = medida(ok[ok.length - 1]);
    const cae = b.ang > 45 || b.alturaCadera < 0.5 || (a.alturaCadera - b.alturaCadera > 0.8);
    return { cae, angulo: Math.round(b.ang), cadera: +b.alturaCadera.toFixed(2) };
  }

  const api = { frenazos, movimientoCamara, caidaPostura, analizar, seguir, caidas, sugerencias, iou, equipos, contactoPostura, posturaFiable, mismaPersona, posturaEnCaja, SEGMENTOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Sospechas = api;
})(typeof window !== 'undefined' ? window : globalThis);
