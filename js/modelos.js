/*
 * Modelos del analizador táctico.
 *
 * Todo está en metros, con el centro del campo en (0, 0) y el equipo atacante
 * atacando hacia la derecha (portería rival en x = +52,5).
 *
 *  - controlEspacio(): modelo de control del espacio de Spearman (2017),
 *    siguiendo la implementación abierta de Laurie Shaw (Friends of Tracking).
 *  - xg(): probabilidad de gol de un tiro (distancia, ángulo, defensores en la
 *    trayectoria y presión sobre el tirador).
 *  - valorZona(): amenaza aproximada de tener el balón en un punto (estilo xT).
 *  - opciones(): evalúa tirar, pasar a cada compañero y conducir.
 *
 * Son modelos simplificados para entrenamiento y repaso de vídeo: los números
 * indican tendencias, no certezas.
 */
(function (global) {
  'use strict';

  const CAMPO = { largo: 105, ancho: 68 };
  const PORTERIA = { x: 52.5, medio: 7.32 / 2 };

  // Parámetros del modelo de Spearman (valores publicados)
  const P = {
    velMax: 5,            // m/s
    reaccion: 0.7,        // s
    sigma: 0.45,          // incertidumbre del tiempo de llegada
    lambdaAt: 4.3,
    lambdaDe: 4.3,
    lambdaPortero: 4.3 * 3,
    velBalon: 15,         // m/s, velocidad media de un pase
    dt: 0.04,
    tMax: 10,
    tol: 0.01,
  };
  const K = Math.PI / Math.sqrt(3) / P.sigma;
  const T_CONTROL = 3 * Math.log(10) * (Math.sqrt(3) * P.sigma / Math.PI + 1 / P.lambdaAt);

  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  /** Nombre corto de un jugador para los textos ("el 9" o "B"). */
  const quien = (j) => j.nombre || `el ${j.dorsal}`;

  /** Tiempo que tarda un jugador {x,y,vx,vy} en llegar a (tx,ty). */
  function tiempoLlegada(j, tx, ty, reaccion = P.reaccion) {
    const rx = j.x + j.vx * reaccion;
    const ry = j.y + j.vy * reaccion;
    return reaccion + dist(rx, ry, tx, ty) / P.velMax;
  }

  function probLlegada(t, tti) {
    return 1 / (1 + Math.exp(-K * (t - tti)));
  }

  /**
   * Probabilidad de que cada equipo (y cada jugador) controle el balón si se
   * envía desde balon=(bx,by) al punto (tx,ty).
   * Devuelve { at, de, porJugador: Map(id -> prob) }.
   */
  function controlPunto(tx, ty, bx, by, atacantes, defensores, detalle = false, velBalon = P.velBalon) {
    const tBalon = (bx == null) ? 0 : dist(bx, by, tx, ty) / velBalon;

    let minAt = Infinity, minDe = Infinity;
    const ttiAt = atacantes.map(j => { const t = tiempoLlegada(j, tx, ty); if (t < minAt) minAt = t; return t; });
    const ttiDe = defensores.map(j => { const t = tiempoLlegada(j, tx, ty); if (t < minDe) minDe = t; return t; });

    if (minAt - Math.max(tBalon, minDe) >= T_CONTROL) return { at: 0, de: 1, porJugador: null };
    if (minDe - Math.max(tBalon, minAt) >= T_CONTROL) {
      if (!detalle) return { at: 1, de: 0, porJugador: null };
      const m = new Map();
      // el atacante más rápido se lo queda
      let best = 0; ttiAt.forEach((t, i) => { if (t < ttiAt[best]) best = i; });
      m.set(atacantes[best].id, 1);
      return { at: 1, de: 0, porJugador: m };
    }

    const at = [], de = [];
    atacantes.forEach((j, i) => { if (ttiAt[i] - minAt < T_CONTROL) at.push({ j, tti: ttiAt[i], p: 0, lam: j.portero ? P.lambdaPortero : P.lambdaAt }); });
    defensores.forEach((j, i) => { if (ttiDe[i] - minDe < T_CONTROL) de.push({ j, tti: ttiDe[i], p: 0, lam: j.portero ? P.lambdaPortero : P.lambdaDe }); });

    let pAt = 0, pDe = 0;
    const pasos = Math.round(P.tMax / P.dt);
    for (let i = 1; i < pasos && pAt + pDe < 1 - P.tol; i++) {
      const T = tBalon - P.dt + i * P.dt;
      const libre = 1 - pAt - pDe;
      let sAt = 0, sDe = 0;
      for (const a of at) {
        const d = libre * probLlegada(T, a.tti) * a.lam;
        a.p += d * P.dt; sAt += a.p;
      }
      for (const d0 of de) {
        const d = libre * probLlegada(T, d0.tti) * d0.lam;
        d0.p += d * P.dt; sDe += d0.p;
      }
      pAt = sAt; pDe = sDe;
    }
    let porJugador = null;
    if (detalle) {
      porJugador = new Map();
      for (const a of at) porJugador.set(a.j.id, a.p);
      for (const d of de) porJugador.set(d.j.id, d.p);
    }
    return { at: pAt, de: pDe, porJugador };
  }

  /** Rejilla de control del espacio (probabilidad de control del atacante). */
  function controlEspacio(balon, atacantes, defensores, nx = 42, ny = 28) {
    const dx = CAMPO.largo / nx, dy = CAMPO.ancho / ny;
    const datos = new Float32Array(nx * ny);
    const bx = balon ? balon[0] : null, by = balon ? balon[1] : null;
    for (let iy = 0; iy < ny; iy++) {
      const y = -CAMPO.ancho / 2 + (iy + 0.5) * dy;
      for (let ix = 0; ix < nx; ix++) {
        const x = -CAMPO.largo / 2 + (ix + 0.5) * dx;
        datos[iy * nx + ix] = controlPunto(x, y, bx, by, atacantes, defensores).at;
      }
    }
    return { nx, ny, dx, dy, datos };
  }

  /** Ángulo (radianes) con el que se ve la portería rival desde (x,y). */
  function anguloPorteria(x, y) {
    const a1 = Math.atan2(PORTERIA.medio - y, PORTERIA.x - x);
    const a2 = Math.atan2(-PORTERIA.medio - y, PORTERIA.x - x);
    return Math.max(0, Math.abs(a1 - a2));
  }

  /** xG "geométrico": solo distancia y ángulo. */
  function xgBase(x, y) {
    if (x >= PORTERIA.x) return 0;
    const d = dist(x, y, PORTERIA.x, 0);
    const ang = anguloPorteria(x, y);
    const logit = -1.0 - 0.1 * d + 1.5 * ang;
    return 1 / (1 + Math.exp(-logit));
  }

  function enTriangulo(px, py, ax, ay, bx, by, cx, cy) {
    const s = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
    const t = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if ((s < 0) !== (t < 0) && s !== 0 && t !== 0) return false;
    const d = (cx - bx) * (py - by) - (cy - by) * (px - bx);
    return d === 0 || (d < 0) === (s + t <= 0);
  }

  /** Distancia de un punto a un segmento, y fracción (0..1) del punto más cercano. */
  function distSegmento(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy || 1e-9;
    let u = ((px - ax) * vx + (py - ay) * vy) / l2;
    u = Math.max(0, Math.min(1, u));
    return { d: dist(px, py, ax + u * vx, ay + u * vy), u };
  }

  /**
   * xG de un tiro desde (x,y) teniendo en cuenta a los defensores.
   * Devuelve { xg, base, bloqueadores, presion, portero }.
   */
  function xg(x, y, defensores) {
    const base = xgBase(x, y);
    let factor = 1;
    let bloqueadores = 0;
    let presion = Infinity;
    let portero = null;
    for (const d of defensores) {
      const dd = dist(d.x, d.y, x, y);
      if (d.portero) { portero = d; continue; }
      if (dd < presion) presion = dd;
      // defensor dentro del triángulo balón-postes (ampliado 0,5 m)
      if (enTriangulo(d.x, d.y, x, y, PORTERIA.x, PORTERIA.medio + 0.5, PORTERIA.x, -PORTERIA.medio - 0.5)) {
        bloqueadores++;
        factor *= dd < 6 ? 0.55 : 0.75;   // cerca del tirador tapa más
      }
    }
    if (presion < 2) factor *= 0.6 + 0.2 * presion;
    // Portero fuera de su sitio: la portería queda más vacía
    if (portero) {
      const fuera = distSegmento(portero.x, portero.y, x, y, PORTERIA.x, 0).d;
      if (fuera > 3) factor *= Math.min(2.2, 1 + (fuera - 3) * 0.15);
    } else {
      factor *= 2;
    }
    return { xg: Math.min(0.95, base * factor), base, bloqueadores, presion, portero };
  }

  /** Amenaza aproximada de tener el balón en (x,y), atacando hacia +x. */
  function valorZona(x, y) {
    const d = dist(x, y, PORTERIA.x, 0);
    const ang = anguloPorteria(x, y);
    return 0.006 + 0.33 * Math.exp(-d / 10.5) * Math.pow(Math.min(1, ang / 0.55), 0.6);
  }

  /** Lo que pierde el atacante si el rival recupera en (x,y). */
  function costePerdida(x, y) {
    return valorZona(-x, -y);
  }

  /** Probabilidad de que algún defensor corte la trayectoria de un pase raso. */
  function probCorteLinea(bx, by, tx, ty, defensores, raso = true) {
    const largo = dist(bx, by, tx, ty);
    if (largo < 3) return { p: 0, quien: null };
    let pasa = 1, peor = null, peorP = 0;
    for (const d of defensores) {
      if (d.portero && !raso) continue;
      const { u } = distSegmento(d.x, d.y, bx, by, tx, ty);
      // los extremos los cubre el modelo de control del espacio
      const uu = Math.max(1.5 / largo, Math.min(1 - 3 / largo, u));
      if (!raso && uu > 0.15) continue;
      const px = bx + uu * (tx - bx), py = by + uu * (ty - by);
      const tBalon = uu * largo / P.velBalon;
      const tDef = tiempoLlegada(d, px, py, 0.25);
      const p = 0.85 / (1 + Math.exp(-K * (tBalon - tDef)));
      pasa *= 1 - p;
      if (p > peorP) { peorP = p; peor = d; }
    }
    return { p: 1 - pasa, quien: peorP > 0.15 ? peor : null };
  }

  /**
   * Evalúa las opciones del portador.
   * estado = { balon:[x,y], portador, atacantes:[...], defensores:[...] }
   * Cada jugador: {id, dorsal, x, y, vx, vy, portero}
   */
  function opciones(estado) {
    const { portador, atacantes, defensores } = estado;
    const bx = portador.x, by = portador.y;
    const lista = [];

    // 1. Tirar
    if (bx > 10) {
      const t = xg(bx, by, defensores);
      const motivo = [];
      motivo.push(`${Math.round(dist(bx, by, PORTERIA.x, 0))} m de la portería`);
      if (t.bloqueadores) motivo.push(`${t.bloqueadores} defensor${t.bloqueadores > 1 ? 'es' : ''} en la trayectoria`);
      if (t.presion < 2) motivo.push(`presionado a ${t.presion.toFixed(1)} m`);
      lista.push({
        tipo: 'tiro', etiqueta: 'Tirar', destino: [PORTERIA.x, Math.max(-3, Math.min(3, by * 0.2))],
        exito: t.xg, valorExito: 1, ve: t.xg, detalle: motivo.join(' · '),
      });
    }

    // 2. Pasar a cada compañero
    for (const r of atacantes) {
      if (r.id === portador.id) continue;
      // dos destinos posibles: al pie o al espacio (hacia donde corre)
      const tB = dist(bx, by, r.x, r.y) / P.velBalon;
      const adelanto = Math.min(1.5, tB);
      const destinos = [[r.x, r.y, 'al pie']];
      const sx = r.x + r.vx * adelanto, sy = r.y + r.vy * adelanto;
      if (Math.hypot(r.vx, r.vy) > 2 && Math.abs(sx) < CAMPO.largo / 2 - 0.5 && Math.abs(sy) < CAMPO.ancho / 2 - 0.5) destinos.push([sx, sy, 'al espacio']);

      let mejor = null;
      for (const [tx, ty, como] of destinos) {
        const largo = dist(bx, by, tx, ty);
        // raso (rápido, se puede cortar en la línea) o por alto (más lento,
        // pasa por encima de la línea pero cuesta más controlarlo)
        const formas = [];
        if (largo <= 35) formas.push({ raso: true, vel: P.velBalon, control: 1 });
        if (largo >= 12) formas.push({ raso: false, vel: 11, control: 0.8 });
        for (const f of formas) {
          const c = controlPunto(tx, ty, bx, by, atacantes, defensores, true, f.vel);
          const pRec = c.porJugador ? (c.porJugador.get(r.id) || 0) : (c.at > 0.5 ? 1 : 0);
          const linea = probCorteLinea(bx, by, tx, ty, defensores, f.raso);
          const exito = Math.max(0, Math.min(0.99, pRec * (1 - linea.p) * f.control));
          const v = valorZona(tx, ty);
          const ve = exito * v - (1 - exito) * costePerdida(tx, ty);
          if (!mejor || ve > mejor.ve) mejor = { tx, ty, como, exito, v, ve, linea, raso: f.raso };
        }
      }
      const largo = dist(bx, by, mejor.tx, mejor.ty);
      const det = [`${Math.round(largo)} m ${mejor.como}`, mejor.raso ? 'raso' : 'por alto'];
      if (mejor.linea.quien) det.push(`línea vigilada por ${quien(mejor.linea.quien)}`);
      lista.push({
        tipo: 'pase', etiqueta: r.nombre ? `Pase a ${r.nombre}` : `Pase al ${r.dorsal}`, receptor: r, destino: [mejor.tx, mejor.ty],
        exito: mejor.exito, valorExito: mejor.v, ve: mejor.ve, detalle: det.join(' · '),
        cortador: mejor.linea.quien,
      });
    }

    // 3. Conducir (hacia portería y en diagonal)
    const angGol = Math.atan2(0 - by, PORTERIA.x - bx);
    const usadas = [];
    for (const a of [angGol, angGol + 0.6, angGol - 0.6, angGol + 1.2, angGol - 1.2]) {
      const metros = 7;
      let tx = bx + Math.cos(a) * metros, ty = by + Math.sin(a) * metros;
      tx = Math.min(CAMPO.largo / 2 - 0.5, tx); ty = Math.max(-CAMPO.ancho / 2 + 0.5, Math.min(CAMPO.ancho / 2 - 0.5, ty));
      if (usadas.some(([ux, uy]) => dist(ux, uy, tx, ty) < 3)) continue;
      usadas.push([tx, ty]);
      const tPort = 0.2 + dist(bx, by, tx, ty) / 5.5;       // conducir es algo más lento
      let tDef = Infinity, cierra = null;
      for (const d of defensores) {
        // ¿quién llega antes a algún punto del recorrido?
        for (const u of [0.35, 0.7, 1]) {
          const px = bx + u * (tx - bx), py = by + u * (ty - by);
          const t = tiempoLlegada(d, px, py, 0.3) - u * tPort;
          if (t < tDef) { tDef = t; cierra = d; }
        }
      }
      const exito = 0.92 / (1 + Math.exp(-K * (tDef - 0.25)));
      const v = Math.max(valorZona(tx, ty), xg(tx, ty, defensores).xg * 0.8);
      const ve = exito * v - (1 - exito) * costePerdida(bx, by);
      const nombre = Math.abs(a - angGol) < 0.1 ? 'hacia portería'
        : (Math.abs(ty) < Math.abs(by) ? 'hacia dentro' : 'hacia la banda');
      const det = [`${metros} m ${nombre}`];
      if (cierra && tDef < 0.8) det.push(`${quien(cierra)} llega a cerrar`);
      lista.push({
        tipo: 'conduccion', etiqueta: `Conducir ${nombre}`, destino: [tx, ty],
        exito, valorExito: v, ve, detalle: det.join(' · '),
      });
    }

    lista.sort((a, b) => b.ve - a.ve);
    // Para no saturar: tiro, las 2 mejores conducciones y todos los pases
    const conds = lista.filter(o => o.tipo === 'conduccion').slice(0, 2);
    return lista.filter(o => o.tipo !== 'conduccion' || conds.includes(o));
  }

  /**
   * Lectura defensiva: quién presiona al portador y cómo cerrar los pases
   * más peligrosos.
   */
  function lecturaDefensiva(estado, opcs) {
    const { portador, defensores } = estado;
    const campo = defensores.filter(d => !d.portero);
    // presión al portador
    let pres = null, tPres = Infinity;
    for (const d of campo) {
      const t = tiempoLlegada(d, portador.x, portador.y, 0.3);
      if (t < tPres) { tPres = t; pres = d; }
    }
    const peligros = [];
    const usados = new Set([pres && pres.id]);
    for (const o of opcs.filter(o => o.tipo === 'pase' && o.exito > 0.3).slice(0, 3)) {
      // el defensor que antes puede ponerse en la línea de pase o encima del receptor
      let mejor = null, tMejor = Infinity, como = '';
      for (const d of campo) {
        if (usados.has(d.id)) continue;
        const mx = portador.x + (o.destino[0] - portador.x) * 0.6;
        const my = portador.y + (o.destino[1] - portador.y) * 0.6;
        const tLinea = tiempoLlegada(d, mx, my, 0.3);
        const tMarca = tiempoLlegada(d, o.destino[0], o.destino[1], 0.3);
        if (tLinea < tMejor) { tMejor = tLinea; mejor = d; como = 'cerrar la línea de pase'; }
        if (tMarca < tMejor) { tMejor = tMarca; mejor = d; como = 'marcar al receptor'; }
      }
      if (mejor) usados.add(mejor.id);
      peligros.push({ opcion: o, defensor: mejor, tiempo: tMejor, como });
    }
    return { presion: pres, tPresion: tPres, peligros };
  }

  /** Cambia las medidas del campo (por defecto 105 x 68 m). */
  function configurarCampo(largo, ancho) {
    CAMPO.largo = largo; CAMPO.ancho = ancho; PORTERIA.x = largo / 2;
  }

  global.Modelos = {
    CAMPO, PORTERIA, P, configurarCampo,
    quien, controlPunto, controlEspacio, xg, xgBase, valorZona, opciones, lecturaDefensiva, tiempoLlegada,
  };
})(typeof window !== 'undefined' ? window : globalThis);
