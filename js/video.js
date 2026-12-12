/* Analizador sobre vídeo real: reproduce el partido y, al pausar, dibuja las opciones encima. */
(function () {
  'use strict';
  const M = window.Modelos;
  const D = window.VIDEO;
  M.configurarCampo(D.campo.largo, D.campo.ancho);
  const $ = (s) => document.querySelector(s);
  const video = $('#video');
  const capa = $('#capa');
  const ctx = capa.getContext('2d');
  const mapa = $('#mapa');
  const mctx = mapa.getContext('2d');
  const FIN = (D.n - 1) / D.hz; // último instante analizado (s)

  const COL = {
    at: '#f2b705', de: '#4c8dff', bien: '#3ddc84', mal: '#ff5c5c',
    c: '#7fd3ff', m: '#1d2f6f', r: '#222',
  };
  const NOMBRE = { c: 'Celeste', m: 'Azul marino' };
  const equipoDe = (cod) => (cod === 'pc' ? 'c' : cod === 'pm' ? 'm' : cod);

  const estado = { vista: 'ataque', marcas: true, control: false, an: null, manual: null, resaltada: -1 };
  const fmt = (v, d = 2) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (v) => Math.round(v * 100) + ' %';
  const minus = (s) => s[0].toLowerCase() + s.slice(1);
  const reloj = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  // ---------- Cámara: proyección campo -> píxel ----------
  function matriz(q) {
    const [yaw, pitch, roll] = q;
    const fwd = [Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch)];
    let r = [fwd[1], -fwd[0], 0]; // fwd x (0,0,1)
    const n = Math.hypot(r[0], r[1]); r = [r[0] / n, r[1] / n, 0];
    const up = [r[1] * fwd[2] - r[2] * fwd[1], r[2] * fwd[0] - r[0] * fwd[2], r[0] * fwd[1] - r[1] * fwd[0]];
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const r2 = r.map((v, i) => cr * v + sr * up[i]);
    const u2 = r.map((v, i) => -sr * v + cr * up[i]);
    return { R: [r2, u2.map((v) => -v), fwd], f: q[3] };
  }
  function camaraEn(t) {
    const k = Math.max(0, Math.min(D.n - 1, t * D.hz));
    const a = Math.floor(k), b = Math.min(D.n - 1, a + 1), w = k - a;
    const q = D.camara[a].map((v, i) => v + (D.camara[b][i] - v) * w);
    return matriz(q);
  }
  /** Punto del campo (x, y, z) -> píxel en el lienzo, o null si queda detrás. */
  function aPixel(cam, x, y, z = 0) {
    const C = D.camaraPos;
    const d = [x - C[0], y - C[1], z - C[2]];
    const c = cam.R.map((row) => row[0] * d[0] + row[1] * d[1] + row[2] * d[2]);
    if (c[2] < 0.5) return null;
    const s = capa.width / D.w;
    return [(D.w / 2 + cam.f * c[0] / c[2]) * s, (D.h / 2 + cam.f * c[1] / c[2]) * s];
  }

  // ---------- Jugadores de un instante ----------
  function jugadoresEn(t) {
    const k = Math.max(0, Math.min(D.n - 1, t * D.hz));
    const a = Math.floor(k), b = Math.min(D.n - 1, a + 1), w = k - a;
    const fb = new Map(D.fotogramas[b].p.map((p) => [p[0], p]));
    const lista = [];
    for (const p of D.fotogramas[a].p) {
      const q = fb.get(p[0]) || p;
      lista.push({
        id: p[0], cod: p[1], eqp: equipoDe(p[1]), portero: p[1] === 'pc' || p[1] === 'pm',
        x: p[2] + (q[2] - p[2]) * w, y: p[3] + (q[3] - p[3]) * w,
        vx: p[4] + (q[4] - p[4]) * w, vy: p[5] + (q[5] - p[5]) * w, visible: !!p[6],
        caja: p.length > 8 ? [p[7], p[8]] : null,
      });
    }
    // fusionar trayectorias duplicadas del mismo jugador (mismo equipo, a menos de 1,2 m)
    lista.sort((u, v) => (v.visible - u.visible) || (!!v.caja - !!u.caja));
    const unicos = [];
    for (const j of lista) {
      if (!unicos.some((u) => u.eqp === j.eqp && Math.hypot(u.x - j.x, u.y - j.y) < 1.2)) unicos.push(j);
    }
    return unicos;
  }

  // ---------- Análisis de una pausa ----------
  function analizar(t) {
    estado.resaltada = -1;
    if (t > FIN + 0.05) { estado.an = { fuera: true }; return; }
    const k = Math.round(t * D.hz);
    const todos = jugadoresEn(k / D.hz).filter((j) => j.eqp !== 'r');
    const balon = D.fotogramas[k].b;
    let portador = null;
    if (estado.manual != null) portador = todos.find((j) => j.id === estado.manual) || null;
    if (!portador && balon) {
      let dm = Infinity;
      for (const j of todos) {
        const d = Math.hypot(j.x - balon[0], j.y - balon[1]);
        if (d < dm) { dm = d; portador = j; }
      }
      if (dm > 2.5) portador = null;
    }
    if (!portador) { estado.an = { k, todos, portador: null }; return; }

    // el equipo del portador ataca; los modelos esperan ataque hacia +x
    const s = D.ataca[portador.eqp];
    const conv = (j) => ({ ...j, x: s * j.x, y: s * j.y, vx: s * j.vx, vy: s * j.vy });
    const at = todos.filter((j) => j.eqp === portador.eqp).map(conv);
    const de = todos.filter((j) => j.eqp !== portador.eqp).map(conv);
    // nombres: compañeros con letras y rivales con números, de izquierda a derecha en la imagen
    const cam = camaraEn(k / D.hz);
    const orden = (l) => l.map((j) => ({ j, px: (aPixel(cam, s * j.x, s * j.y) || [1e9])[0] })).sort((a, b) => a.px - b.px).map((o) => o.j);
    let letra = 0;
    for (const j of orden(at)) j.nombre = j.id === portador.id ? 'el portador' : String.fromCharCode(65 + letra++);
    orden(de).forEach((j, i) => { j.nombre = (j.portero ? 'el portero' : 'el ' + (i + 1)); j.dorsal = i + 1; });
    const port = at.find((j) => j.id === portador.id);
    const est = { balon: [port.x, port.y], portador: port, atacantes: at, defensores: de };
    const opcs = M.opciones(est);
    const def = M.lecturaDefensiva(est, opcs);
    const rejilla = M.controlEspacio(est.balon, at, de, 30, 22);
    estado.an = { k, s, todos, at, de, portador: port, opcs, def, rejilla, visibles: todos.filter((j) => j.visible).length };
  }

  // ---------- Dibujo sobre el vídeo ----------
  function redimensionar() {
    const r = capa.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    capa.width = Math.round(r.width * dpr);
    capa.height = Math.round(r.height * dpr);
    const w = mapa.clientWidth;
    mapa.width = Math.round(w * dpr);
    mapa.height = Math.round(w * (D.campo.ancho + 6) / (D.campo.largo + 6) * dpr);
    dibujar();
  }
  window.addEventListener('resize', redimensionar);

  const esc = () => capa.width / 1280;

  function anillo(cam, x, y, color, grosor, radio = 0.7) {
    ctx.beginPath();
    let primero = true;
    for (let a = 0; a <= 24; a++) {
      const p = aPixel(cam, x + radio * Math.cos(a / 24 * 2 * Math.PI), y + radio * Math.sin(a / 24 * 2 * Math.PI));
      if (!p) return;
      if (primero) { ctx.moveTo(p[0], p[1]); primero = false; } else ctx.lineTo(p[0], p[1]);
    }
    ctx.strokeStyle = color; ctx.lineWidth = grosor; ctx.stroke();
  }

  function flechaSuelo(cam, x0, y0, x1, y1, color, grosor, discontinua) {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const p = aPixel(cam, x0 + (x1 - x0) * i / 24, y0 + (y1 - y0) * i / 24);
      if (p) pts.push(p);
    }
    if (pts.length < 2) return null;
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = grosor; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 4;
    if (discontinua) ctx.setLineDash(discontinua.map((v) => v * esc()));
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    pts.forEach((p) => ctx.lineTo(p[0], p[1]));
    ctx.stroke(); ctx.setLineDash([]);
    const [bx, by] = pts[pts.length - 1], [ax, ay] = pts[Math.max(0, pts.length - 3)];
    const ang = Math.atan2(by - ay, bx - ax), t = Math.max(8 * esc(), grosor * 3.2);
    ctx.beginPath(); ctx.moveTo(bx, by);
    ctx.lineTo(bx - t * Math.cos(ang - 0.45), by - t * Math.sin(ang - 0.45));
    ctx.lineTo(bx - t * Math.cos(ang + 0.45), by - t * Math.sin(ang + 0.45));
    ctx.closePath(); ctx.fill();
    ctx.restore();
    return pts[pts.length - 1];
  }

  function etiqueta(px, py, texto, color, fondo = 'rgba(0,0,0,.75)') {
    const fs = Math.max(11, 15 * esc());
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    const w = ctx.measureText(texto).width + 10 * esc();
    px = Math.max(w / 2 + 2, Math.min(capa.width - w / 2 - 2, px));
    py = Math.max(fs + 8 * esc(), py);
    ctx.fillStyle = fondo;
    ctx.fillRect(px - w / 2, py - fs - 6 * esc(), w, fs + 6 * esc());
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(texto, px, py - 4 * esc());
  }

  function cabeza(cam, j, s) {
    // encima de la caja detectada (más fiable que proyectar la altura)
    if (j.caja) { const e = capa.width / D.w; return [j.caja[0] * e, j.caja[1] * e - 4 * esc()]; }
    return aPixel(cam, s * j.x, s * j.y, 1.8);
  }

  function dibujarControl(cam, an) {
    const g = an.rejilla, s = an.s;
    for (let iy = 0; iy < g.ny; iy++) {
      for (let ix = 0; ix < g.nx; ix++) {
        const p = g.datos[iy * g.nx + ix];
        const x0 = -M.CAMPO.largo / 2 + ix * g.dx, y0 = -M.CAMPO.ancho / 2 + iy * g.dy;
        const q = [[x0, y0], [x0 + g.dx, y0], [x0 + g.dx, y0 + g.dy], [x0, y0 + g.dy]].map(([x, y]) => aPixel(cam, s * x, s * y));
        if (q.some((v) => !v)) continue;
        ctx.beginPath(); q.forEach((v, i) => (i ? ctx.lineTo(v[0], v[1]) : ctx.moveTo(v[0], v[1]))); ctx.closePath();
        ctx.fillStyle = p > 0.5 ? `rgba(242,183,5,${(p - 0.5) * 0.7})` : `rgba(76,141,255,${(0.5 - p) * 0.7})`;
        ctx.fill();
      }
    }
  }

  function dibujar() {
    ctx.clearRect(0, 0, capa.width, capa.height);
    const t = video.currentTime;
    const parado = video.paused;
    const cam = camaraEn(Math.min(t, FIN));
    const an = estado.an;
    const enTramo = t <= FIN + 0.05;

    if (parado && an && an.portador && enTramo) {
      const s = an.s;
      if (estado.control) dibujarControl(cam, an);
      // jugadores con su papel
      for (const j of [...an.at, ...an.de]) {
        if (!j.visible) continue;
        const esP = j.id === an.portador.id;
        anillo(cam, s * j.x, s * j.y, esP ? '#fff' : (an.at.includes(j) ? COL.at : COL.de), (esP ? 4 : 2.5) * esc(), esP ? 0.9 : 0.7);
      }
      if (estado.vista === 'ataque') {
        const visibles = an.opcs.slice(0, 5);
        if (estado.resaltada >= 0 && !visibles.includes(an.opcs[estado.resaltada])) visibles.push(an.opcs[estado.resaltada]);
        [...visibles].reverse().forEach((o) => {
          const i = an.opcs.indexOf(o);
          const res = i === estado.resaltada;
          const col = res ? COL.at : i === 0 ? COL.bien : `rgba(255,255,255,${(0.9 - i * 0.14).toFixed(2)})`;
          const g = (i === 0 ? 5 : 3) * esc() * (res ? 1.3 : 1);
          const fin = flechaSuelo(cam, s * an.portador.x, s * an.portador.y, s * o.destino[0], s * o.destino[1], col, g,
            o.tipo === 'conduccion' ? [8, 7] : null);
          if (fin && (i < 3 || res)) etiqueta(fin[0], fin[1] - 8 * esc(), `${i + 1}. ${pct(o.exito)}`, col);
        });
      } else {
        const d = an.def;
        if (d.presion) flechaSuelo(cam, s * d.presion.x, s * d.presion.y, s * an.portador.x, s * an.portador.y, COL.de, 3.5 * esc(), [6, 6]);
        d.peligros.forEach((p, i) => {
          flechaSuelo(cam, s * an.portador.x, s * an.portador.y, s * p.opcion.destino[0], s * p.opcion.destino[1], `rgba(255,92,92,${0.95 - i * 0.2})`, 2.5 * esc(), [4, 6]);
          if (p.defensor) {
            const marca = p.como === 'marcar al receptor';
            const tx = marca ? p.opcion.destino[0] : an.portador.x + (p.opcion.destino[0] - an.portador.x) * 0.6;
            const ty = marca ? p.opcion.destino[1] : an.portador.y + (p.opcion.destino[1] - an.portador.y) * 0.6;
            const fin = flechaSuelo(cam, s * p.defensor.x, s * p.defensor.y, s * tx, s * ty, COL.de, 4 * esc());
            if (fin) etiqueta(fin[0], fin[1] - 8 * esc(), String(i + 1), '#fff', 'rgba(76,141,255,.9)');
          }
        });
      }
      // nombres encima de las cabezas
      for (const j of [...an.at, ...an.de]) {
        if (!j.visible) continue;
        const h = cabeza(cam, j, s);
        if (!h) continue;
        const esP = j.id === an.portador.id;
        const texto = esP ? 'CON BALÓN' : an.at.includes(j) ? j.nombre : (j.portero ? 'POR' : String(j.dorsal));
        etiqueta(h[0], h[1], texto, esP ? '#111' : an.at.includes(j) ? '#111' : '#fff', esP ? '#fff' : an.at.includes(j) ? COL.at : 'rgba(76,141,255,.95)');
      }
    } else if (estado.marcas && enTramo) {
      // durante la reproducción: anillos por equipo
      for (const j of jugadoresEn(t)) {
        if (!j.visible) continue;
        const col = j.eqp === 'c' ? COL.c : j.eqp === 'm' ? '#c9d4ff' : '#999';
        anillo(cam, j.x, j.y, col, 2.5 * esc());
      }
    }
    $('#grande').hidden = !parado || estado.yaVisto;
    $('#play').textContent = parado ? '▶' : '❚❚';
    $('#reloj').textContent = reloj(t);
    if (document.activeElement !== $('#tiempo')) $('#tiempo').value = t;
    const aviso = $('#aviso');
    if (!enTramo) { aviso.hidden = false; aviso.textContent = 'Tramo final sin análisis: quien grababa se movió y no se puede calibrar el campo con precisión.'; }
    else if (parado && an && !an.portador && !an.fuera) { aviso.hidden = false; aviso.textContent = 'Nadie controla el balón ahora mismo. Toca a un jugador para decir quién lo lleva.'; }
    else aviso.hidden = true;
    dibujarMapa(cam);
  }

  // ---------- Mapa desde arriba ----------
  function dibujarMapa(cam) {
    const W = mapa.width, Hh = mapa.height;
    const L = D.campo.largo, A = D.campo.ancho, m = 3;
    const e = W / (L + 2 * m);
    const X = (x) => (x + L / 2 + m) * e, Y = (y) => (y + A / 2 + m) * e;
    mctx.fillStyle = '#1e5a32'; mctx.fillRect(0, 0, W, Hh);
    // zona que ve la cámara
    const t = Math.min(video.currentTime, FIN);
    const camR = camaraEn(t);
    const zona = visibleEnSuelo(camR);
    if (zona.length > 2) {
      mctx.beginPath(); zona.forEach(([x, y], i) => (i ? mctx.lineTo(X(x), Y(y)) : mctx.moveTo(X(x), Y(y)))); mctx.closePath();
      mctx.fillStyle = 'rgba(255,255,255,.10)'; mctx.fill();
    }
    mctx.strokeStyle = 'rgba(255,255,255,.8)'; mctx.lineWidth = Math.max(1, e * 0.2);
    mctx.strokeRect(X(-L / 2), Y(-A / 2), L * e, A * e);
    mctx.beginPath(); mctx.moveTo(X(0), Y(-A / 2)); mctx.lineTo(X(0), Y(A / 2)); mctx.stroke();
    mctx.beginPath(); mctx.arc(X(0), Y(0), 9.15 * e, 0, 7); mctx.stroke();
    for (const sg of [-1, 1]) {
      const bx = sg > 0 ? L / 2 - 16.5 : -L / 2;
      mctx.strokeRect(X(bx), Y(-20.16), 16.5 * e, 40.32 * e);
    }
    // cámara
    mctx.fillStyle = '#fff';
    mctx.beginPath(); mctx.arc(X(D.camaraPos[0]), Y(D.camaraPos[1]), e * 1.1, 0, 7); mctx.fill();
    const an = estado.an;
    const parado = video.paused;
    const r = Math.max(3, e * 1.1);
    if (parado && an && an.portador && !an.fuera) {
      const s = an.s;
      const P = (j) => [X(s * j.x), Y(s * j.y)];
      const fl = (x0, y0, x1, y1, col, g, d) => {
        mctx.save(); mctx.strokeStyle = col; mctx.lineWidth = g; if (d) mctx.setLineDash(d);
        mctx.beginPath(); mctx.moveTo(x0, y0); mctx.lineTo(x1, y1); mctx.stroke(); mctx.restore();
      };
      const [px, py] = P(an.portador);
      if (estado.vista === 'ataque') {
        an.opcs.slice(0, 5).reverse().forEach((o) => {
          const i = an.opcs.indexOf(o);
          fl(px, py, X(s * o.destino[0]), Y(s * o.destino[1]), i === 0 ? COL.bien : 'rgba(255,255,255,.6)', i === 0 ? 3 : 1.5, o.tipo === 'conduccion' ? [4, 3] : null);
        });
      }
      for (const j of [...an.at, ...an.de]) {
        const [x, y] = P(j);
        mctx.beginPath(); mctx.arc(x, y, r, 0, 7);
        mctx.fillStyle = an.at.includes(j) ? COL.at : COL.de;
        mctx.globalAlpha = j.visible ? 1 : 0.45; mctx.fill(); mctx.globalAlpha = 1;
        if (j.id === an.portador.id) { mctx.lineWidth = 2; mctx.strokeStyle = '#fff'; mctx.stroke(); }
      }
      $('#nota-mapa').textContent = `Amarillo: ${NOMBRE[an.portador.eqp]} (con balón). Azul: rival. Zona clara: lo que ve la cámara. Solo se ven ${an.visibles} jugadores.`;
    } else {
      for (const j of jugadoresEn(t)) {
        if (j.eqp === 'r') continue;
        mctx.beginPath(); mctx.arc(X(j.x), Y(j.y), r, 0, 7);
        mctx.fillStyle = j.eqp === 'c' ? COL.c : '#3b5bd6'; mctx.globalAlpha = j.visible ? 1 : 0.45; mctx.fill(); mctx.globalAlpha = 1;
      }
      const b = D.fotogramas[Math.round(t * D.hz)] && D.fotogramas[Math.round(t * D.hz)].b;
      if (b) { mctx.beginPath(); mctx.arc(X(b[0]), Y(b[1]), r * 0.6, 0, 7); mctx.fillStyle = '#fff'; mctx.fill(); }
      $('#nota-mapa').textContent = 'Celeste y azul marino según el color de la camiseta. Zona clara: lo que ve la cámara. El celeste ataca hacia la izquierda y el azul marino hacia la derecha.';
    }
  }

  /** Polígono del suelo que entra en la imagen (aprox.), recortado a 120 m. */
  function visibleEnSuelo(cam) {
    const C = D.camaraPos;
    const Rt = [0, 1, 2].map((i) => cam.R.map((row) => row[i])); // transpuesta
    const borde = [];
    const pts = [[0, D.h], [D.w, D.h], [D.w, 0], [0, 0]];
    const rayo = (u, v) => {
      const dc = [(u - D.w / 2) / cam.f, (v - D.h / 2) / cam.f, 1];
      return Rt.map((row) => row[0] * dc[0] + row[1] * dc[1] + row[2] * dc[2]);
    };
    const suelo = (d) => {
      if (d[2] >= -1e-3) return null;
      const t = -C[2] / d[2];
      const dist = Math.min(t, 120 / Math.hypot(d[0], d[1]));
      return [C[0] + d[0] * dist, C[1] + d[1] * dist];
    };
    // borde inferior y superior muestreados
    for (let i = 0; i <= 10; i++) { const p = suelo(rayo(D.w * i / 10, D.h)); if (p) borde.push(p); }
    for (let i = 10; i >= 0; i--) {
      let p = suelo(rayo(D.w * i / 10, D.h * 0.35));
      if (!p) { const d = rayo(D.w * i / 10, D.h * 0.35); const n = Math.hypot(d[0], d[1]); p = [C[0] + d[0] / n * 120, C[1] + d[1] / n * 120]; }
      borde.push(p);
    }
    void pts;
    return borde;
  }

  // ---------- Panel ----------
  function pintarPanel() {
    const caja = $('#analisis');
    const t = video.currentTime;
    if (!video.paused) {
      caja.innerHTML = `<h2>Reproduciendo · ${reloj(t)}</h2><p class="vacio">Pausa cuando quieras (o toca uno de los momentos de abajo) para ver qué opciones había.</p>`;
      return;
    }
    const an = estado.an;
    if (!an || an.fuera) {
      caja.innerHTML = `<h2>${reloj(t)}</h2><p class="vacio">Este tramo no se analiza (la cámara se desplazó). Vuelve a un momento anterior a ${reloj(FIN)}.</p>`;
      return;
    }
    if (!an.portador) {
      caja.innerHTML = `<h2>${reloj(t)}</h2><div class="pista">El balón está en el aire o no se ve. <b>Toca a un jugador en el vídeo</b> para decir quién lo lleva, o salta al siguiente momento con balón controlado.</div>
        <p><button id="irSig" class="btn-sec">Siguiente momento con balón →</button></p>`;
      $('#irSig').onclick = irSiguiente;
      return;
    }
    const { portador, opcs } = an;
    const eq = NOMBRE[portador.eqp];
    const mejor = opcs[0];
    let html = `<h2>${reloj(t)} · Balón para el ${eq.toLowerCase()}</h2>
      <div class="meta">El jugador marcado como <b>CON BALÓN</b> va a ${fmt(Math.hypot(portador.vx, portador.vy), 1)} m/s. Sus compañeros tienen letras (A, B…) y los rivales, números.</div>
      <div class="veredicto bien"><b>Mejor opción: ${minus(mejor.etiqueta)}</b> · ${pct(mejor.exito)} de que salga bien.</div>`;
    if (estado.vista === 'ataque') {
      const maxVe = Math.max(0.001, ...opcs.map((o) => o.ve));
      html += opcs.map((o, i) => `
        <div class="opcion ${i === 0 ? 'mejor' : ''} ${i === estado.resaltada ? 'resaltada' : ''}" data-i="${i}">
          <span class="n">${i + 1}</span>
          <span class="nom">${o.etiqueta}</span>
          <span class="ve" title="Valor esperado en goles">${o.ve >= 0 ? '+' : ''}${fmt(o.ve, 3)}</span>
          <span class="barras"><span>Éxito ${pct(o.exito)}</span><span class="barra"><b style="width:${Math.max(0, o.ve) / maxVe * 100}%"></b></span></span>
          <span class="det">${o.detalle}</span>
        </div>`).join('');
      html += `<div class="leyenda"><span>Número de la derecha = valor esperado (goles)</span><span><i style="background:${COL.bien}"></i>mejor</span><span>— — conducir</span></div>`;
    } else {
      const d = an.def;
      const nom = (j) => (j.portero ? 'el portero' : `el ${j.dorsal}`);
      html += `<div class="defensa">
        <h3>Presión al que lleva el balón</h3>
        <p>${d.presion ? `${nom(d.presion)[0].toUpperCase() + nom(d.presion).slice(1)} puede llegar a presionar en <b>${fmt(d.tPresion, 1)} s</b>.` : 'No hay ningún rival cerca.'}
        ${d.tPresion > 1.2 ? ' Llega tarde: tiene tiempo para pensar.' : ''}</p>
        <h3>Peligros que cerrar</h3>
        <ul>${d.peligros.map((p, i) => `<li><b>${i + 1}. ${p.opcion.etiqueta}</b> (${pct(p.opcion.exito)} de éxito).<br>
          ${!p.defensor ? 'Nadie puede cerrarlo.' : p.tiempo <= 1.5 ? `${nom(p.defensor)[0].toUpperCase() + nom(p.defensor).slice(1)} debería ${p.como} (llega en ${fmt(p.tiempo, 1)} s).` : `Nadie llega a tiempo; el más cercano es ${nom(p.defensor)} (${fmt(p.tiempo, 1)} s).`}</li>`).join('') || '<li>No hay pases peligrosos.</li>'}</ul>
        <p class="meta">En el vídeo: flechas azules = movimiento recomendado; líneas rojas = pases peligrosos.</p>
      </div>`;
    }
    caja.innerHTML = html;
    caja.querySelectorAll('.opcion').forEach((el) => {
      el.addEventListener('mouseenter', () => { estado.resaltada = +el.dataset.i; dibujar(); });
      el.addEventListener('mouseleave', () => { estado.resaltada = -1; dibujar(); });
      el.addEventListener('click', () => { estado.resaltada = estado.resaltada === +el.dataset.i ? -1 : +el.dataset.i; dibujar(); pintarPanel(); });
    });
  }

  // ---------- Momentos para pausar ----------
  function portadorAuto(k) {
    const b = D.fotogramas[k].b;
    if (!b || D.fotogramas[k].bi) return null;
    let dm = Infinity, mejor = null;
    for (const p of D.fotogramas[k].p) {
      if (p[1] === 'r' || !p[6]) continue;
      const d = Math.hypot(p[2] - b[0], p[3] - b[1]);
      if (d < dm) { dm = d; mejor = p; }
    }
    return dm <= 1.6 ? mejor : null;
  }
  function momentos() {
    const lista = [];
    const ventana = 5 * D.hz;
    for (let a = 0; a < D.n; a += ventana) {
      let mejor = null, nota = -1;
      for (let k = a; k < Math.min(D.n, a + ventana); k++) {
        const p = portadorAuto(k);
        if (!p) continue;
        const vis = D.fotogramas[k].p.filter((q) => q[6] && q[1] !== 'r').length;
        if (vis > nota) { nota = vis; mejor = { k, eq: equipoDe(p[1]) }; }
      }
      if (mejor && nota >= 7) lista.push(mejor);
    }
    return lista;
  }
  function pintarMomentos() {
    const ms = momentos();
    $('#momentos').innerHTML = '';
    ms.forEach((m) => {
      const b = document.createElement('button');
      b.textContent = `${reloj(m.k / D.hz)} · balón ${NOMBRE[m.eq].toLowerCase()}`;
      b.onclick = () => irA(m.k / D.hz);
      $('#momentos').appendChild(b);
    });
    $('#marcas').innerHTML = ms.map((m) => `<i style="left:${m.k / D.hz / D.duracion * 100}%"></i>`).join('') +
      `<i class="tiro" style="left:${FIN / D.duracion * 100}%" title="Fin del tramo analizado"></i>`;
  }

  function irSiguiente() {
    for (let k = Math.round(video.currentTime * D.hz) + 1; k < D.n; k++) {
      if (portadorAuto(k)) { irA(k / D.hz); return; }
    }
  }

  // ---------- Control ----------
  let pendiente = null;
  function irA(t, inicial) {
    if (!inicial) { estado.yaVisto = true; }
    estado.manual = null;
    video.pause();
    pendiente = t;
    video.currentTime = t;
  }
  video.addEventListener('seeked', () => {
    if (video.paused) { analizar(video.currentTime); dibujar(); pintarPanel(); }
    pendiente = null;
  });
  video.addEventListener('pause', () => {
    if (pendiente != null) return;
    // ajustar al fotograma de datos más cercano
    const t = Math.round(video.currentTime * D.hz) / D.hz;
    if (Math.abs(t - video.currentTime) > 0.01 && t <= D.duracion) { pendiente = t; video.currentTime = t; return; }
    analizar(video.currentTime); dibujar(); pintarPanel();
  });
  video.addEventListener('play', () => { estado.yaVisto = true; estado.an = null; estado.manual = null; pintarPanel(); bucle(); });
  video.addEventListener('ended', () => { dibujar(); pintarPanel(); });
  video.addEventListener('loadeddata', redimensionar);
  function bucle() { dibujar(); if (!video.paused) requestAnimationFrame(bucle); }

  const alternar = () => {
    if (video.paused) {
      video.playbackRate = +$('#velocidad').value;
      video.play().catch(() => {});
    } else video.pause();
  };
  $('#play').onclick = alternar;
  $('#grande').onclick = alternar;
  $('#tiempo').addEventListener('input', (e) => { irA(+e.target.value); });
  $('#velocidad').onchange = (e) => { video.playbackRate = +e.target.value; };
  $('#verMarcas').onchange = (e) => { estado.marcas = e.target.checked; dibujar(); };
  $('#verControl').onchange = (e) => { estado.control = e.target.checked; dibujar(); };
  document.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-vista]').forEach((x) => x.classList.toggle('activo', x === b));
    estado.vista = b.dataset.vista; dibujar(); pintarPanel();
  }));
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); alternar(); }
    if (e.code === 'ArrowRight') irA(Math.min(D.duracion, Math.round(video.currentTime * D.hz + 1) / D.hz));
    if (e.code === 'ArrowLeft') irA(Math.max(0, Math.round(video.currentTime * D.hz - 1) / D.hz));
  });

  // tocar a un jugador = decir que lleva el balón
  capa.addEventListener('click', (e) => {
    if (!video.paused) { video.pause(); return; }
    const t = video.currentTime;
    if (t > FIN + 0.05) return;
    const r = capa.getBoundingClientRect();
    const dpr = capa.width / r.width;
    const mx = (e.clientX - r.left) * dpr, my = (e.clientY - r.top) * dpr;
    const cam = camaraEn(t);
    let mejor = null, dm = 60 * esc();
    for (const j of jugadoresEn(t)) {
      if (!j.visible || j.eqp === 'r') continue;
      const pie = aPixel(cam, j.x, j.y), cab = aPixel(cam, j.x, j.y, 1.8);
      if (!pie || !cab) continue;
      const cx = pie[0], top = cab[1], bot = pie[1];
      const d = Math.abs(mx - cx) + (my < top ? top - my : my > bot ? my - bot : 0);
      if (d < dm) { dm = d; mejor = j; }
    }
    if (!mejor) { alternar(); return; }
    estado.manual = mejor.id;
    analizar(t); dibujar(); pintarPanel();
  });

  window.analisisActual = () => estado.an; // para pruebas
  const cr = D.creditos;
  $('#creditos').innerHTML = `Vídeo: <a href="${cr.url}" target="_blank" rel="noopener">${cr.autor}, Wikimedia Commons</a>, licencia <a href="${cr.licenciaUrl}" target="_blank" rel="noopener">${cr.licencia}</a>. Partido amateur (Hof, Alemania, 24-10-2026). Recortado y recodificado; el análisis se dibuja encima en el navegador.`;

  pintarMomentos();
  redimensionar();
  pintarPanel();
  // empezar pausado en el primer momento con balón
  const primero = momentos()[0];
  if (primero) irA(primero.k / D.hz, true);
})();
