/* Analizador táctico: reproducción, pausa y análisis de opciones. */
(function () {
  'use strict';
  const M = window.Modelos;
  const JUGADAS = window.JUGADAS || [];

  const $ = (s) => document.querySelector(s);
  const lienzo = $('#campo');
  const ctx = lienzo.getContext('2d');
  const MARGEN = 3; // metros alrededor del campo

  const COL = {
    at: '#f2b705', atPortero: '#ffe08a',
    de: '#4c8dff', dePortero: '#a9c6ff',
    bien: '#3ddc84', mal: '#ff5c5c', linea: 'rgba(255,255,255,.85)',
  };

  const estado = {
    jugada: null, t: 0, reproduciendo: false, ultimoTick: 0,
    vista: 'ataque', verControl: true, verVel: true, velocidad: 0.5,
    analisis: null, rejilla: null, resaltada: -1,
  };

  const fmt = (v, d = 2) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (v) => Math.round(v * 100) + ' %';

  // ---------- Selector de jugadas ----------
  const sel = $('#jugada');
  [1, 2].forEach((n) => {
    const g = document.createElement('optgroup');
    g.label = `Partido ${n}`;
    JUGADAS.forEach((j, i) => {
      if (j.partido !== n) return;
      const o = document.createElement('option');
      o.value = i;
      o.textContent = `Min ${j.minuto} · ${j.equipo} · ${j.resultado}${j.tiros > 1 ? ` (${j.tiros} tiros)` : ''}`;
      g.appendChild(o);
    });
    sel.appendChild(g);
  });
  sel.addEventListener('change', () => cargar(+sel.value));

  // ---------- Geometría del lienzo ----------
  let escala = 1, ancho = 0, alto = 0;
  function redimensionar() {
    const w = lienzo.parentElement.clientWidth;
    ancho = w;
    escala = w / (M.CAMPO.largo + 2 * MARGEN);
    alto = Math.round(escala * (M.CAMPO.ancho + 2 * MARGEN));
    const dpr = window.devicePixelRatio || 1;
    lienzo.width = Math.round(ancho * dpr);
    lienzo.height = Math.round(alto * dpr);
    lienzo.style.height = alto + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dibujar();
  }
  const X = (x) => (x + M.CAMPO.largo / 2 + MARGEN) * escala;
  const Y = (y) => (y + M.CAMPO.ancho / 2 + MARGEN) * escala;
  window.addEventListener('resize', redimensionar);

  // ---------- Datos de un instante ----------
  function instante(t) {
    const fs = estado.jugada.fotogramas;
    const i0 = Math.max(0, Math.min(fs.length - 1, Math.floor(t)));
    const i1 = Math.min(fs.length - 1, i0 + 1);
    const a = t - i0;
    const f0 = fs[i0], f1 = fs[i1];
    const jugadores = [];
    estado.jugada.jugadores.forEach((p, k) => {
      const p0 = f0.p[k], p1 = f1.p[k] || p0;
      if (!p0) return;
      jugadores.push({
        id: p.id, dorsal: p.dorsal, eq: p.eq, portero: p.portero,
        x: p0[0] + (p1[0] - p0[0]) * a, y: p0[1] + (p1[1] - p0[1]) * a,
        vx: p0[2] + (p1[2] - p0[2]) * a, vy: p0[3] + (p1[3] - p0[3]) * a,
      });
    });
    let balon = f0.b;
    if (f0.b && f1.b) balon = [f0.b[0] + (f1.b[0] - f0.b[0]) * a, f0.b[1] + (f1.b[1] - f0.b[1]) * a];
    return { jugadores, balon, seg: f0.t + (f1.t - f0.t) * a };
  }

  function portadorDe(inst) {
    if (!inst.balon) return null;
    let mejor = null, dm = Infinity;
    for (const j of inst.jugadores) {
      if (j.eq !== 'at') continue;
      const d = Math.hypot(j.x - inst.balon[0], j.y - inst.balon[1]);
      if (d < dm) { dm = d; mejor = j; }
    }
    // ¿hay un defensor más cerca? entonces el balón está disputado
    let dDef = Infinity;
    for (const j of inst.jugadores) if (j.eq === 'de') dDef = Math.min(dDef, Math.hypot(j.x - inst.balon[0], j.y - inst.balon[1]));
    return dm <= 2.5 && dm <= dDef + 0.3 ? mejor : null;
  }

  // ---------- Lo que hizo de verdad ----------
  function decisionReal(portador, t) {
    const evs = estado.jugada.eventos;
    const hz = estado.jugada.hz;
    for (const e of evs) {
      if (e.i < t - 1) continue;
      if (e.eq !== 'at') { if (e.i > t + 0.5 && e.tipo !== 'CHALLENGE') return null; continue; }
      if (e.de !== portador.id) {
        if (e.tipo === 'PASS' || e.tipo === 'SHOT') return null; // otro jugador ya actuó
        continue;
      }
      const antes = (e.i - t) / hz; // segundos hasta la acción
      if (e.tipo === 'PASS') return { tipo: 'pase', a: e.a, antes, evento: e };
      if (e.tipo === 'SHOT') return { tipo: 'tiro', antes, evento: e };
      if (e.tipo === 'BALL LOST') return { tipo: 'perdida', antes, evento: e };
    }
    return null;
  }

  // ---------- Análisis ----------
  function analizar() {
    const t = Math.round(estado.t);
    const inst = instante(t);
    const at = inst.jugadores.filter((j) => j.eq === 'at');
    const de = inst.jugadores.filter((j) => j.eq === 'de');
    estado.rejilla = M.controlEspacio(inst.balon, at, de);
    const portador = portadorDe(inst);
    if (!portador) { estado.analisis = { inst, portador: null }; return; }
    const est = { balon: inst.balon, portador, atacantes: at, defensores: de };
    const opcs = M.opciones(est);
    const def = M.lecturaDefensiva(est, opcs);
    const real = decisionReal(portador, t);
    let idxReal = -1;
    if (real) {
      idxReal = opcs.findIndex((o) => (real.tipo === 'tiro' && o.tipo === 'tiro') ||
        (real.tipo === 'pase' && o.tipo === 'pase' && o.receptor.id === real.a));
    }
    estado.analisis = { inst, portador, opcs, def, real, idxReal, t };
  }

  // ---------- Dibujo ----------
  function dibujarCampo() {
    ctx.fillStyle = '#1e5a32';
    ctx.fillRect(0, 0, ancho, alto);
    // franjas
    for (let i = 0; i < 12; i++) {
      if (i % 2) continue;
      ctx.fillStyle = 'rgba(255,255,255,.035)';
      ctx.fillRect(X(-52.5 + i * 8.75), Y(-34), 8.75 * escala, 68 * escala);
    }
  }

  function dibujarLineas() {
    ctx.strokeStyle = COL.linea; ctx.lineWidth = Math.max(1, escala * 0.15);
    const r = (x, y, w, h) => ctx.strokeRect(X(x), Y(y), w * escala, h * escala);
    r(-52.5, -34, 105, 68);
    ctx.beginPath(); ctx.moveTo(X(0), Y(-34)); ctx.lineTo(X(0), Y(34)); ctx.stroke();
    ctx.beginPath(); ctx.arc(X(0), Y(0), 9.15 * escala, 0, Math.PI * 2); ctx.stroke();
    for (const s of [-1, 1]) {
      const bx = s > 0 ? 52.5 - 16.5 : -52.5;
      r(bx, -20.16, 16.5, 40.32);
      r(s > 0 ? 52.5 - 5.5 : -52.5, -9.16, 5.5, 18.32);
      ctx.beginPath(); ctx.arc(X(s * 41.5), Y(0), 9.15 * escala, s > 0 ? Math.PI - 0.93 : -0.93, s > 0 ? Math.PI + 0.93 : 0.93); ctx.stroke();
      ctx.fillStyle = COL.linea; ctx.beginPath(); ctx.arc(X(s * 41.5), Y(0), escala * 0.3, 0, 7); ctx.fill();
    }
    // porterías
    ctx.lineWidth = Math.max(2, escala * 0.4);
    ctx.beginPath(); ctx.moveTo(X(52.5), Y(-3.66)); ctx.lineTo(X(52.5), Y(3.66)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(-52.5), Y(-3.66)); ctx.lineTo(X(-52.5), Y(3.66)); ctx.stroke();
    // flecha de dirección de ataque
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = `${Math.max(10, escala * 1.6)}px system-ui`;
    ctx.textAlign = 'center';
    ctx.fillText('ataque  →', X(0), Y(-34) - escala * 0.8);
  }

  let capaControl = null;
  function dibujarControl() {
    const g = estado.rejilla;
    if (!g) return;
    if (!capaControl || capaControl.width !== g.nx) {
      capaControl = document.createElement('canvas');
      capaControl.width = g.nx; capaControl.height = g.ny;
    }
    const c2 = capaControl.getContext('2d');
    const img = c2.createImageData(g.nx, g.ny);
    for (let i = 0; i < g.datos.length; i++) {
      const p = g.datos[i];
      // amarillo (ataque) ↔ azul (defensa)
      img.data[i * 4] = 76 + (242 - 76) * p;
      img.data[i * 4 + 1] = 141 + (183 - 141) * p;
      img.data[i * 4 + 2] = 255 + (5 - 255) * p;
      img.data[i * 4 + 3] = 40 + 130 * Math.abs(p - 0.5) * 2;
    }
    c2.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.8;
    ctx.drawImage(capaControl, X(-52.5), Y(-34), 105 * escala, 68 * escala);
    ctx.restore();
  }

  function flecha(x0, y0, x1, y1, color, grosor, discontinua, punta = true) {
    const ax = X(x0), ay = Y(y0), bx = X(x1), by = Y(y1);
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = grosor;
    if (discontinua) ctx.setLineDash(discontinua);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.setLineDash([]);
    if (punta) {
      const a = Math.atan2(by - ay, bx - ax), s = Math.max(6, grosor * 3);
      ctx.beginPath(); ctx.moveTo(bx, by);
      ctx.lineTo(bx - s * Math.cos(a - 0.45), by - s * Math.sin(a - 0.45));
      ctx.lineTo(bx - s * Math.cos(a + 0.45), by - s * Math.sin(a + 0.45));
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function etiqueta(x, y, texto, color) {
    const fs = Math.max(10, escala * 1.25);
    ctx.font = `600 ${fs}px system-ui`;
    const w = ctx.measureText(texto).width + 8;
    ctx.fillStyle = 'rgba(0,0,0,.72)';
    ctx.fillRect(X(x) - w / 2, Y(y) - fs - 6, w, fs + 4);
    ctx.fillStyle = color; ctx.textAlign = 'center';
    ctx.fillText(texto, X(x), Y(y) - 6);
  }

  function colorOpcion(i, n) {
    if (i === 0) return COL.bien;
    const a = 0.85 - 0.5 * (i / Math.max(1, n - 1));
    return `rgba(255,255,255,${a.toFixed(2)})`;
  }

  function dibujarOpciones(an) {
    const { portador, opcs, idxReal } = an;
    const visibles = opcs.slice(0, 5);
    if (idxReal >= 5) visibles.push(opcs[idxReal]);
    if (estado.resaltada >= 0 && !visibles.includes(opcs[estado.resaltada])) visibles.push(opcs[estado.resaltada]);
    [...visibles].reverse().forEach((o) => {
      const i = opcs.indexOf(o);
      const res = i === estado.resaltada;
      const col = res ? COL.at : colorOpcion(i, 5);
      const gro = (i === 0 ? 3.5 : 2) * (res ? 1.4 : 1) * Math.max(0.7, escala / 9);
      const disc = o.tipo === 'conduccion' ? [6, 5] : null;
      flecha(portador.x, portador.y, o.destino[0], o.destino[1], col, gro, disc);
      if (i < 3 || res || i === idxReal) etiqueta(o.destino[0], o.destino[1] - 0.6, pct(o.exito), col);
    });
  }

  function dibujarDefensa(an) {
    const { portador, def } = an;
    if (def.presion) flecha(def.presion.x, def.presion.y, portador.x, portador.y, COL.de, 2.5, [4, 4]);
    def.peligros.forEach((p, i) => {
      // línea de pase peligrosa en rojo, movimiento recomendado en azul
      flecha(portador.x, portador.y, p.opcion.destino[0], p.opcion.destino[1], `rgba(255,92,92,${0.9 - i * 0.2})`, 2, [3, 4], false);
      if (p.defensor) {
        const tx = p.como === 'marcar al receptor' ? p.opcion.destino[0] : portador.x + (p.opcion.destino[0] - portador.x) * 0.6;
        const ty = p.como === 'marcar al receptor' ? p.opcion.destino[1] : portador.y + (p.opcion.destino[1] - portador.y) * 0.6;
        flecha(p.defensor.x, p.defensor.y, tx, ty, COL.de, 3);
        etiqueta(p.opcion.destino[0], p.opcion.destino[1] - 0.6, `${i + 1}`, COL.mal);
      }
    });
  }

  function dibujarJugadores(inst, portador) {
    const r = Math.max(5, escala * 0.95);
    // balón por debajo de los números
    for (const j of inst.jugadores) {
      if (estado.verVel && !estado.reproduciendo) {
        const v = Math.hypot(j.vx, j.vy);
        if (v > 0.8) flecha(j.x, j.y, j.x + j.vx, j.y + j.vy, 'rgba(255,255,255,.55)', 1.3, null);
      }
    }
    for (const j of inst.jugadores) {
      const col = j.eq === 'at' ? (j.portero ? COL.atPortero : COL.at) : (j.portero ? COL.dePortero : COL.de);
      ctx.beginPath(); ctx.arc(X(j.x), Y(j.y), r, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
      ctx.lineWidth = portador && portador.id === j.id ? 3 : 1;
      ctx.strokeStyle = portador && portador.id === j.id ? '#fff' : 'rgba(0,0,0,.5)';
      ctx.stroke();
      ctx.fillStyle = j.eq === 'at' ? '#111' : '#fff';
      ctx.font = `700 ${Math.max(8, r * 1.05)}px system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(j.dorsal, X(j.x), Y(j.y) + 0.5);
      ctx.textBaseline = 'alphabetic';
    }
    if (inst.balon) {
      ctx.beginPath(); ctx.arc(X(inst.balon[0]), Y(inst.balon[1]), Math.max(3, escala * 0.45), 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
    }
  }

  function dibujar() {
    if (!estado.jugada || !ancho) return;
    dibujarCampo();
    const parado = !estado.reproduciendo;
    if (parado && estado.verControl && estado.rejilla) dibujarControl();
    dibujarLineas();
    const inst = instante(estado.t);
    const an = parado ? estado.analisis : null;
    if (an && an.portador) {
      if (estado.vista === 'ataque') dibujarOpciones(an); else dibujarDefensa(an);
    }
    dibujarJugadores(inst, an && an.portador);
    $('#reloj').textContent = fmt(estado.t / estado.jugada.hz, 1) + ' s';
    $('#tiempo').value = estado.t;
    const aviso = $('#aviso');
    if (parado && an && !an.portador) { aviso.hidden = false; aviso.textContent = 'Ahora mismo nadie del equipo atacante controla el balón'; }
    else aviso.hidden = true;
  }

  // ---------- Panel ----------
  function nombreReal(an) {
    const r = an.real;
    if (!r) return null;
    if (r.tipo === 'perdida') return 'Perdió el balón';
    if (r.tipo === 'tiro') return 'Tiró';
    const rec = estado.jugada.jugadores.find((j) => j.id === r.a);
    return `Pasó al ${rec ? rec.dorsal : '?'}`;
  }

  function pintarPanel() {
    const caja = $('#analisis');
    const j = estado.jugada;
    const cab = `<h2>Partido ${j.partido} · Min ${j.minuto} · ${j.equipo}</h2>
      <div class="meta">Acaba en: <b>${j.resultado.toLowerCase()}</b> · Segundo ${fmt(estado.t / j.hz, 1)} de la jugada</div>`;
    if (estado.reproduciendo) {
      caja.innerHTML = cab + '<p class="vacio">Reproduciendo… Pausa en cualquier momento para ver las opciones.</p>';
      return;
    }
    const an = estado.analisis;
    if (!an) { caja.innerHTML = cab; return; }
    if (!an.portador) {
      caja.innerHTML = cab + `<p class="vacio">En este instante el balón está en el aire o disputado, así que no hay una decisión que analizar.<br>
        <button id="irSiguiente">Ir al siguiente momento con balón controlado</button></p>`;
      $('#irSiguiente').onclick = irSiguienteControlado;
      return;
    }
    const { portador, opcs, idxReal, real } = an;
    const mejor = opcs[0];
    let ver = '';
    if (real) {
      const nom = nombreReal(an);
      const cuando = real.antes > 0.6 ? ` (${fmt(real.antes, 1)} s después)` : '';
      if (idxReal === 0) {
        ver = `<div class="veredicto bien"><b>${nom}${cuando}:</b> eligió la mejor opción según el modelo.</div>`;
      } else if (idxReal > 0) {
        const o = opcs[idxReal];
        const dif = mejor.ve - o.ve;
        const clase = dif < 0.01 ? 'bien' : dif < 0.04 ? 'regular' : 'mal';
        ver = `<div class="veredicto ${clase}"><b>${nom}${cuando}:</b> fue la opción nº ${idxReal + 1} de ${opcs.length}.
          ${dif < 0.01 ? 'Prácticamente igual de buena que la mejor.' : `La mejor era <b>${mejor.etiqueta.toLowerCase()}</b>: ${fmt(dif)} goles esperados más.`}</div>`;
      } else {
        ver = `<div class="veredicto regular"><b>${nom}${cuando}.</b> La mejor opción era <b>${mejor.etiqueta.toLowerCase()}</b>.</div>`;
      }
    }

    const maxVe = Math.max(0.001, ...opcs.map((o) => o.ve));
    let html = cab + `<div class="meta">Con balón: <b style="color:${COL.at}">nº ${portador.dorsal}</b> · ${fmt(Math.hypot(portador.vx, portador.vy), 1)} m/s</div>` + ver;

    if (estado.vista === 'ataque') {
      html += opcs.map((o, i) => `
        <div class="opcion ${i === 0 ? 'mejor' : ''} ${i === idxReal ? 'real' : ''} ${i === estado.resaltada ? 'resaltada' : ''}" data-i="${i}">
          <span class="n">${i + 1}</span>
          <span class="nom">${o.etiqueta}</span>
          <span class="ve" title="Valor esperado en goles">${o.ve >= 0 ? '+' : ''}${fmt(o.ve, 3)}</span>
          <span class="barras"><span>Éxito ${pct(o.exito)}</span><span class="barra"><b style="width:${Math.max(0, o.ve) / maxVe * 100}%"></b></span></span>
          <span class="det">${o.detalle}</span>
        </div>`).join('');
      html += `<div class="leyenda"><span>Número de la derecha = valor esperado (goles)</span><span><i style="background:${COL.bien}"></i>mejor opción</span><span>— — conducir</span></div>`;
    } else {
      const d = an.def;
      html += `<div class="defensa">
        <h3>Presión al portador</h3>
        <p>${d.presion ? `El <b>${d.presion.dorsal}</b> puede llegar a presionar en <b>${fmt(d.tPresion, 1)} s</b>.` : 'Nadie puede presionar.'}
        ${d.tPresion > 1.2 ? ' Llega tarde: el portador tiene tiempo para decidir.' : ''}</p>
        <h3>Peligros que cerrar</h3>
        <ul>${d.peligros.map((p, i) => `<li><b>${i + 1}. ${p.opcion.etiqueta}</b> (${pct(p.opcion.exito)} de éxito, ${fmt(p.opcion.ve, 3)} goles esperados).<br>
          ${!p.defensor ? 'Nadie puede cerrarlo.' : p.tiempo <= 1.5 ? `El <b>${p.defensor.dorsal}</b> debería ${p.como} (llega en ${fmt(p.tiempo, 1)} s).` : `Nadie llega a tiempo; el más cercano es el <b>${p.defensor.dorsal}</b> (${fmt(p.tiempo, 1)} s): hay que anticiparse antes.`}</li>`).join('') || '<li>No hay pases peligrosos.</li>'}</ul>
        <p class="meta">En el campo: flechas azules = movimiento recomendado; líneas rojas = pases peligrosos.</p>
      </div>`;
    }
    caja.innerHTML = html;
    caja.querySelectorAll('.opcion').forEach((el) => {
      el.addEventListener('mouseenter', () => { estado.resaltada = +el.dataset.i; dibujar(); });
      el.addEventListener('mouseleave', () => { estado.resaltada = -1; dibujar(); });
      el.addEventListener('click', () => { estado.resaltada = estado.resaltada === +el.dataset.i ? -1 : +el.dataset.i; dibujar(); pintarPanel(); });
    });
  }

  function irSiguienteControlado() {
    const n = estado.jugada.fotogramas.length;
    for (let t = Math.round(estado.t) + 1; t < n; t++) {
      if (portadorDe(instante(t))) { pausarEn(t); return; }
    }
  }

  // ---------- Momentos clave ----------
  function momentosClave(j) {
    const m = [];
    for (const e of j.eventos) {
      if (e.eq !== 'at') continue;
      const rec = (id) => j.jugadores.find((p) => p.id === id);
      if (e.tipo === 'PASS' && e.f != null && e.a) {
        const r = rec(e.a);
        m.push({ t: Math.min(j.fotogramas.length - 1, e.f + 0.6), txt: `Recibe el ${r ? r.dorsal : '?'}` });
      } else if (e.tipo === 'SHOT') {
        m.push({ t: Math.max(0, e.i - 1.5), txt: 'Justo antes del tiro', tiro: true });
      }
    }
    return m.filter((x) => x.t >= 0 && x.t < j.fotogramas.length).sort((a, b) => a.t - b.t);
  }

  function pintarMomentos() {
    const j = estado.jugada;
    const n = j.fotogramas.length - 1;
    const ms = momentosClave(j);
    $('#marcas').innerHTML = ms.map((m) => `<i class="${m.tiro ? 'tiro' : ''}" style="left:${m.t / n * 100}%"></i>`).join('');
    const caja = $('#momentos');
    caja.innerHTML = '';
    ms.forEach((m) => {
      const b = document.createElement('button');
      b.textContent = `${fmt(m.t / j.hz, 1)} s · ${m.txt}`;
      b.onclick = () => pausarEn(m.t);
      caja.appendChild(b);
    });
    return ms;
  }

  // ---------- Control de reproducción ----------
  function pausarEn(t) {
    estado.reproduciendo = false;
    estado.t = Math.round(t);
    estado.resaltada = -1;
    $('#play').textContent = '▶';
    analizar(); dibujar(); pintarPanel();
  }

  function play() {
    if (estado.t >= estado.jugada.fotogramas.length - 1) estado.t = 0;
    estado.reproduciendo = true;
    estado.ultimoTick = performance.now();
    $('#play').textContent = '❚❚';
    pintarPanel();
    requestAnimationFrame(tick);
  }

  function tick(ahora) {
    if (!estado.reproduciendo) return;
    const dt = (ahora - estado.ultimoTick) / 1000;
    estado.ultimoTick = ahora;
    estado.t += dt * estado.jugada.hz * estado.velocidad;
    const fin = estado.jugada.fotogramas.length - 1;
    if (estado.t >= fin) { pausarEn(fin); return; }
    dibujar();
    requestAnimationFrame(tick);
  }

  $('#play').onclick = () => (estado.reproduciendo ? pausarEn(estado.t) : play());
  const slider = $('#tiempo');
  slider.addEventListener('input', () => {
    estado.reproduciendo = false; $('#play').textContent = '▶';
    estado.t = +slider.value; estado.analisis = null; estado.rejilla = null; dibujar();
    clearTimeout(slider._t); slider._t = setTimeout(() => pausarEn(estado.t), 120);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (e.code === 'Space') { e.preventDefault(); $('#play').click(); }
    if (e.code === 'ArrowRight') pausarEn(Math.min(estado.jugada.fotogramas.length - 1, Math.round(estado.t) + 1));
    if (e.code === 'ArrowLeft') pausarEn(Math.max(0, Math.round(estado.t) - 1));
  });
  document.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-vista]').forEach((x) => x.classList.toggle('activo', x === b));
    estado.vista = b.dataset.vista; dibujar(); pintarPanel();
  }));
  $('#verControl').onchange = (e) => { estado.verControl = e.target.checked; dibujar(); };
  $('#verVel').onchange = (e) => { estado.verVel = e.target.checked; dibujar(); };
  $('#velocidad').onchange = (e) => { estado.velocidad = +e.target.value; };

  function cargar(i) {
    estado.jugada = JUGADAS[i];
    sel.value = i;
    slider.max = estado.jugada.fotogramas.length - 1;
    const ms = pintarMomentos();
    // empezar en la última recepción antes del tiro: la decisión que llevó al tiro
    const tiro = ms.find((m) => m.tiro);
    const previas = ms.filter((m) => !m.tiro && (!tiro || m.t < tiro.t));
    const inicio = previas.length ? previas[previas.length - 1].t : 0;
    pausarEn(inicio);
    const url = new URL(location.href); url.hash = estado.jugada.id; history.replaceState(null, '', url);
  }

  redimensionar();
  const desdeUrl = JUGADAS.findIndex((j) => '#' + j.id === location.hash);
  cargar(desdeUrl >= 0 ? desdeUrl : 0);
})();
