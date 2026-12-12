/* Asistente arbitral: interfaz. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const R = window.Reglamento, S = window.Sospechas;

  const video = $('#video');
  const capa = $('#capa');
  const ctx = capa.getContext('2d');

  const estado = {
    nombre: '',
    archivo: null,
    frames: [],
    info: null,
    eventos: [],
    manuales: [],
    pitidos: [],
    sel: null,
    respuestas: {},
    decisiones: new Map(),
    analizando: null,
    analizadoHasta: 0,
    verif: new Map(),
    equipos: null,
    claves: new Map(), // fotogramas clave ya recortados, por jugada
  };

  // ---------- utilidades ----------
  const reloj = (t) => {
    if (!isFinite(t)) return '0:00';
    const m = Math.floor(t / 60), s = t - 60 * m;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  };
  const clave = (e) => `${e.tipo}@${e.t.toFixed(2)}`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const COLOR = { contacto: '#ff4d4d', cerca: '#ffa53a', sin_contacto: '#8a9aab', sola: '#8a9aab', companero: '#5a6878', manual: '#8a9aab', frenazo: '#b48cff', pide: '#3fb6ff' };

  function todos() {
    return [...estado.eventos, ...estado.manuales].sort((a, b) => a.t - b.t);
  }

  // ---------- ejemplos ----------
  function pintarEjemplos() {
    const cont = $('#ejemplos');
    for (const ej of window.EJEMPLOS || []) {
      const b = document.createElement('button');
      b.className = 'ejemplo';
      b.innerHTML = `<img src="${ej.poster}" alt="" loading="lazy"><div><b>${esc(ej.titulo)}</b><small>${esc(ej.desc)}</small></div>`;
      b.onclick = () => abrirEjemplo(ej);
      cont.appendChild(b);
    }
  }

  $('#ciega').onchange = () => pintarPanel();

  function reiniciar(nombre) {
    if (estado.analizando) estado.analizando.parar = true;
    Object.assign(estado, {
      nombre, archivo: null, frames: [], info: null, eventos: [], manuales: [], pitidos: [],
      sel: null, respuestas: {}, decisiones: new Map(), analizando: null, analizadoHasta: 0, verif: new Map(), equipos: null, claves: new Map(),
    });
    $('#inicio').hidden = true;
    $('#revision').hidden = false;
    $('#informe').hidden = true;
    $('#estado').textContent = '';
    $('#pie').innerHTML = '';
    pintarLista(); pintarPanel(); pintarLinea();
  }

  function abrirEjemplo(ej) {
    reiniciar(ej.titulo);
    video.src = ej.video;
    estado.info = { ...ej.datos.info };
    estado.frames = JSON.parse(JSON.stringify(ej.datos.frames));
    estado.pitidos = ej.datos.pitidos || [];
    estado.analizadoHasta = Infinity;
    for (const [k, v] of Object.entries(ej.datos.verif || {})) estado.verif.set(k, v);
    recalcular();
    if (estado.eventos.some((e) => !estado.verif.has(claveV(e)))) verificarEventos(ej.video, { parar: false });
    $('#pie').innerHTML = ej.creditos;
    $('#estado').textContent = `Análisis ya hecho: ${estado.eventos.length} jugada${estado.eventos.length === 1 ? '' : 's'} para revisar. Pulsa una para verla a cámara lenta.`;
    video.addEventListener('loadedmetadata', () => { pintarLinea(); if (estado.eventos[0]) seleccionar(estado.eventos[0], false); }, { once: true });
  }

  async function abrirArchivo(archivo) {
    reiniciar(archivo.name);
    estado.archivo = archivo;
    const url = URL.createObjectURL(archivo);
    video.src = url;
    await new Promise((ok, mal) => {
      video.addEventListener('loadedmetadata', ok, { once: true });
      video.addEventListener('error', () => mal(new Error('formato')), { once: true });
    }).catch(() => null);
    if (!video.videoWidth) {
      $('#estado').textContent = 'El navegador no puede abrir este vídeo. Prueba con un MP4 (H.264), que es el formato del móvil.';
      return;
    }
    pintarLinea();
    analizar(url);
  }

  async function analizar(url) {
    const control = { parar: false };
    estado.analizando = control;
    const est = $('#estado');
    est.innerHTML = 'Preparando el detector… <div class="barra"><i id="barra"></i></div>';
    try {
      await Deteccion.cargarModelo('modelos/yolox_tiny.onnx', (p) => { const b = $('#barra'); if (b) b.style.width = `${(p * 100).toFixed(0)}%`; });
    } catch (e) {
      est.textContent = 'No se pudo cargar el detector. Abre la página desde internet (GitHub Pages) o desde un servidor local, no con doble clic.';
      return;
    }
    if (control.parar) return;
    // sonido: en paralelo
    Deteccion.silbatos(estado.archivo).then((r) => {
      if (control.parar) return;
      estado.pitidos = r.pitidos;
      estado.avisoSonido = r.aviso || '';
      pintarLinea();
    });
    const oculto = document.createElement('video');
    oculto.muted = true; oculto.playsInline = true; oculto.preload = 'auto'; oculto.src = url;
    await new Promise((ok) => oculto.addEventListener('loadeddata', ok, { once: true }));
    const hz = +$('#ritmo').value;
    estado.info = { w: oculto.videoWidth, h: oculto.videoHeight, hz };
    const preciso = $('#preciso').checked;
    let ultimo = 0;
    const t0 = performance.now();
    await Deteccion.analizarVideo(oculto, {
      hz, preciso, control,
      alAvance: ({ k, total, t, frame }) => {
        estado.frames.push(frame);
        estado.analizadoHasta = t;
        const ahora = performance.now();
        if (ahora - ultimo > 700 || k === total - 1) {
          ultimo = ahora;
          recalcular();
          const pct = ((k + 1) / total) * 100;
          const resta = ((ahora - t0) / (k + 1)) * (total - k - 1) / 1000;
          est.innerHTML = `Analizando el vídeo… ${pct.toFixed(0)} % · ${estado.eventos.length} jugadas encontradas · quedan unos ${resta < 90 ? Math.ceil(resta) + ' s' : Math.ceil(resta / 60) + ' min'}. Puedes ir revisando mientras tanto. <button class="btn btn-sec" id="parar">Parar</button><div class="barra"><i style="width:${pct}%"></i></div>`;
          $('#parar').onclick = () => { control.parar = true; };
          pintarLinea();
        }
      },
    });
    oculto.removeAttribute('src'); oculto.load();
    if (estado.analizando !== control) return;
    recalcular();
    await verificarEventos(url, control);
    if (estado.analizando !== control) return;
    estado.analizando = null;
    recalcular();
    pintarLinea();
    const n = estado.eventos.length;
    est.textContent = (control.parar ? 'Análisis detenido. ' : 'Análisis terminado. ') +
      (n ? `${n} jugada${n > 1 ? 's' : ''} para revisar.` : 'No se ha encontrado ninguna caída clara. Puedes marcar jugadas a mano con «Marcar jugada aquí».') +
      (estado.avisoSonido ? ' ' + estado.avisoSonido : '');
  }

  function recalcular() {
    if (!estado.info) return;
    const antes = estado.sel;
    const r = S.analizar(estado.frames, estado.info);
    // un pitido cerca (hasta 3 s después) sube la sospecha
    for (const e of r.eventos) {
      const p = estado.pitidos.find((q) => q.t > e.t - 0.5 && q.t < e.t + 3);
      if (p) { e.pitido = p.t; e.puntos = Math.min(99, e.puntos + 10); }
    }
    estado.equipos = r.equipos;
    for (const e of r.eventos) { const v = estado.verif.get(claveV(e)); if (v) aplicarVerif(e, v); }
    estado.eventos = r.eventos;
    if (antes && !antes.manual) {
      const igual = estado.eventos.find((e) => Math.abs(e.t - antes.t) < 1);
      estado.sel = igual || antes;
      if (igual) Object.assign(igual, { n: igual.n });
    }
    pintarLista();
  }

  // ---------- comprobación del contacto con la postura ----------
  const claveV = (e) => `${e.cae}@${e.tCaida.toFixed(1)}`;
  const PARTE = { pie: 'pie', pierna: 'pierna', mano: 'mano', codo: 'brazo', cuerpo: 'cuerpo' };

  function aplicarVerif(e, v) {
    e.verificacion = v;
    if (e.tipo === 'frenazo') {
      if (!v.fiable) return;
      if (v.contacto) {
        e.texto = `Frenado en seco con contacto del rival (${PARTE[v.parte]}): posible ${v.parte === 'mano' || v.parte === 'codo' ? 'agarrón o empujón' : 'bloqueo o carga'}`;
        e.puntos = Math.max(e.puntos, 65);
        if (v.rival) e.rival = v.rival;
      } else {
        e.texto = 'Frenado en seco sin contacto en la postura: probablemente se paró a defender';
        e.puntos = Math.min(e.puntos, 20);
      }
      return;
    }
    if (v.caida && !v.caida.cae) {
      // la postura no ve una caída: probablemente un falso aviso (se agacha, gira, o la caja se deformó)
      e.texto += ' · la postura no confirma la caída';
      e.puntos = Math.min(e.puntos, 30);
    }
    if (!v.fiable) return;
    if (v.contacto) {
      e.tipo = 'contacto';
      e.texto = `Contacto del rival (${PARTE[v.parte]}) y caída`;
      e.puntos = Math.max(e.puntos, 85);
      if (v.rival) e.rival = v.rival;
    } else if (e.tipo !== 'companero') {
      e.tipo = 'sin_contacto';
      e.texto = 'Sin contacto en la postura: posible resbalón o simulación';
      e.puntos = Math.min(e.puntos, 35);
    }
  }

  function cajaDe(f, id) { const i = f.ids ? f.ids.indexOf(id) : -1; return i >= 0 ? f.p[i] : null; }

  /** Mide la postura del que cae y de los rivales cercanos desde que empieza a caer hasta que está en el suelo. */
  async function verificar(e, v2) {
    const F = estado.frames, info = estado.info, hz = info.hz;
    const k = v2.videoWidth / info.w;
    const eq = estado.equipos ? estado.equipos.de : new Map();
    const mio = eq.get(e.cae);
    const muestras = [];
    let altura = 0;
    for (const f of F) {
      if (f.t < (e.tInicio ?? e.t) - 0.6 || f.t > e.tCaida + 0.01) continue;
      const c = cajaDe(f, e.cae);
      if (!c) continue;
      altura = Math.max(altura, (c[3] - c[1]) * k);
      // rivales candidatos: cerca y de otro equipo (o sin equipo conocido)
      const h = c[3] - c[1];
      const rivales = f.p.map((b, i) => [b, f.ids[i]]).filter(([b, id]) => id && id !== e.cae &&
        !(mio && mio !== 'otro' && eq.get(id) === mio) &&
        Math.abs((b[0] + b[2]) / 2 - (c[0] + c[2]) / 2) < 1.4 * Math.max(h, b[3] - b[1]) && Math.abs(b[3] - c[3]) < 0.6 * Math.max(h, b[3] - b[1]));
      // dos muestras por fotograma analizado: en el fotograma y a mitad del siguiente (más fino en el momento del choque)
      for (const dt of [0, 0.5 / hz]) muestras.push({ t: f.t + dt, c, rivales });
    }
    if (!muestras.length) return { fiable: false, motivo: 'sin datos' };
    if (altura < 90) return { fiable: false, motivo: 'pequeño', altura: Math.round(altura) };
    const esc = (b) => b.map((x, j) => (j < 4 ? x * k : x));
    const poses = [];
    let validas = 0, soloCae = 0, mejor = null;
    for (const m of muestras) {
      v2.currentTime = m.t + 0.001;
      await new Promise((ok) => v2.addEventListener('seeked', ok, { once: true }));
      const cc = esc(m.c);
      const Lc = Postura.enCaja(v2, cc, v2.videoWidth, v2.videoHeight);
      const okC = S.posturaFiable(Lc, cc) && S.posturaEnCaja(Lc, cc);
      const reg = { t: +m.t.toFixed(2), cae: okC ? Lc : null, rivales: [] };
      let algunRival = false;
      const hayRivales = m.rivales.length > 0;
      for (const [b, id] of m.rivales) {
        const bb = esc(b);
        const Lr = Postura.enCaja(v2, bb, v2.videoWidth, v2.videoHeight);
        if (!S.posturaFiable(Lr, bb) || !S.posturaEnCaja(Lr, bb)) continue;
        if (okC && S.mismaPersona(Lc, Lr, altura)) continue; // el modelo ha vuelto a encontrar al que cae
        algunRival = true;
        reg.rivales.push({ id, L: Lr });
        if (!okC) continue;
        const d = S.contactoPostura(Lc, Lr, altura);
        if (d && (!mejor || d.d < mejor.d)) mejor = { ...d, t: m.t, rival: id };
      }
      if (okC && algunRival) validas++;
      if (okC && !hayRivales) soloCae++;
      poses.push(reg);
    }
    // fiable: se ven bien el que cae y el rival a la vez en al menos la mitad de las imágenes
    // (o el que cae se ve bien y no hay ningún rival cerca)
    const fiable = validas >= Math.max(3, 0.5 * muestras.length) || (validas === 0 && soloCae >= Math.max(3, 0.6 * muestras.length));
    const UMBRAL = 0.06; // unos 10 cm en un jugador de 1,70 m
    const cp = S.caidaPostura(poses.map((x) => x.cae));
    const caida = cp && poses.filter((x) => x.cae).length >= 3 ? cp : null;
    const contacto = !!(fiable && mejor && mejor.d < UMBRAL);
    return {
      fiable, contacto, poses,
      d: mejor ? +mejor.d.toFixed(3) : null,
      parte: mejor ? mejor.parte : null,
      t: mejor ? +mejor.t.toFixed(2) : null,
      tTexto: mejor ? reloj(mejor.t) : '',
      punto: mejor && contacto ? mejor.punto.map((x) => x / k) : null,
      rival: mejor ? mejor.rival : null,
      altura: Math.round(altura),
      caida,
    };
  }

  async function verificarEventos(src, control) {
    const pendientes = estado.eventos.filter((e) => !estado.verif.has(claveV(e)) && e.tipo !== 'companero');
    if (!pendientes.length) return;
    const est = $('#estado');
    const previo = est.innerHTML;
    try {
      est.textContent = 'Cargando el modelo de postura…';
      await Postura.cargar();
    } catch (err) { est.innerHTML = previo; return; }
    const v2 = document.createElement('video');
    v2.muted = true; v2.playsInline = true; v2.preload = 'auto'; v2.src = src;
    await new Promise((ok) => v2.addEventListener('loadeddata', ok, { once: true }));
    let n = 0;
    for (const e of pendientes) {
      if (control.parar) break;
      est.textContent = `Comprobando el contacto con la postura de los jugadores… jugada ${++n} de ${pendientes.length}`;
      const v = await verificar(e, v2);
      estado.verif.set(claveV(e), v);
      aplicarVerif(e, v);
      pintarLista(); pintarLinea();
      if (estado.sel === e) pintarPanel();
    }
    v2.removeAttribute('src'); v2.load();
    est.innerHTML = previo.replace(/Comprobando[^<]*/, '');
    if (!estado.analizando) est.textContent = `Análisis hecho: ${estado.eventos.length} jugada${estado.eventos.length === 1 ? '' : 's'} para revisar. Pulsa una para verla a cámara lenta.`;
  }

  // ---------- línea de tiempo ----------
  function pintarLinea() {
    const linea = $('#linea');
    linea.querySelectorAll('.marca, .marca-pito').forEach((m) => m.remove());
    const D = video.duration;
    if (!isFinite(D) || !D) return;
    $('#linea-analizado').style.width = `${Math.min(100, (estado.analizadoHasta / D) * 100)}%`;
    for (const e of todos()) {
      const m = document.createElement('button');
      m.className = `marca ${e.pide ? 'pide' : e.tipo}` + (estado.sel === e ? ' sel' : '');
      m.style.left = `${(e.t / D) * 100}%`;
      m.title = `${reloj(e.t)} · ${e.texto}`;
      m.onclick = (ev) => { ev.stopPropagation(); seleccionar(e); };
      linea.appendChild(m);
    }
    for (const p of estado.pitidos) {
      const m = document.createElement('span');
      m.className = 'marca-pito';
      m.textContent = '▼';
      m.style.left = `${(p.t / D) * 100}%`;
      linea.appendChild(m);
    }
  }

  $('#linea').addEventListener('click', (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    if (isFinite(video.duration)) video.currentTime = ((ev.clientX - r.left) / r.width) * video.duration;
  });

  // ---------- lista ----------
  function pintarLista() {
    const ol = $('#lista');
    ol.innerHTML = '';
    const L = todos();
    if (!L.length) {
      ol.innerHTML = `<li class="vacio">${estado.analizando ? 'Buscando jugadas…' : 'Ninguna todavía.'} También puedes pausar el vídeo donde quieras y pulsar «Marcar jugada aquí».</li>`;
      return;
    }
    L.forEach((e, i) => {
      const li = document.createElement('li');
      const hecha = estado.decisiones.get(clave(e));
      li.innerHTML = `<button class="${estado.sel === e ? 'sel' : ''}"><span class="n" style="background:${COLOR[e.tipo]}">${i + 1}</span>` +
        `<span class="t">${esc(e.texto)}<small>${reloj(e.t)}${e.pitido !== undefined ? ' · con pitido' : ''}${hecha ? ' · <span class="hecha">✓ ' + esc(resumen(hecha.d)) + '</span>' : ''}</small></span>` +
        `<span class="p">${e.manual ? '' : e.puntos + '%'}</span></button>`;
      li.firstChild.onclick = () => seleccionar(e);
      li.firstChild.title = e.manual ? '' : 'Grado de sospecha según la detección (no es la probabilidad de falta)';
      ol.appendChild(li);
    });
  }

  function resumen(d) {
    if (d.concluyente === false) return 'No concluyente';
    if (!d.falta) return 'Sin falta';
    const t = d.tarjeta === 'roja' ? 'roja' : d.tarjeta === 'amarilla' ? 'amarilla' : 'sin tarjeta';
    return `${d.reanudacion.split(' donde')[0]}, ${t}`;
  }

  // ---------- selección y revisión ----------
  function tramo(e) {
    return [Math.max(0, e.t - 2), (e.tCaida || e.t) + 1.5];
  }

  function seleccionar(e, reproducir = true) {
    estado.sel = e;
    const guardada = estado.decisiones.get(clave(e));
    estado.respuestas = guardada ? { ...guardada.respuestas } : {};
    const [a] = tramo(e);
    video.currentTime = a;
    if (reproducir) {
      ponerVelocidad(0.5);
      video.play().catch(() => {});
    }
    pintarLista(); pintarLinea(); pintarPanel();
  }

  function sugerencias() {
    return estado.sel && !estado.sel.manual ? S.sugerencias(estado.sel) : { notas: [] };
  }

  // ---------- petición de revisión (FVS) ----------
  const CAMPO = { nada: 'Sin falta', falta: 'Falta sin tarjeta', amarilla: 'Falta y amarilla', roja: 'Falta y roja', penalti: 'Penalti' };
  function categoria(d) {
    if (!d.falta) return 'nada';
    if (d.reanudacion.startsWith('Penalti')) return 'penalti';
    return d.tarjeta || 'falta';
  }
  function resultadoFVS(e, d) {
    if (!e.pide || !e.pide.campo) return null;
    const campo = CAMPO[e.pide.campo];
    if (d.concluyente === false) return { cambia: false, texto: `Se mantiene lo decidido en el campo (${campo.toLowerCase()}): la imagen no es concluyente.` };
    const c = categoria(d);
    if (c === e.pide.campo) return { cambia: false, texto: `Se confirma lo decidido en el campo: ${campo.toLowerCase()}.` };
    return { cambia: true, texto: `Se cambia lo decidido en el campo: ${campo.toLowerCase()} → ${CAMPO[c].toLowerCase()}${c === 'penalti' && d.tarjeta ? ` y ${d.tarjeta}` : ''}.` };
  }
  const QUIEN = { A: 'el equipo A', B: 'el equipo B', arbitro: 'el árbitro' };

  function notasApp(e, sug) {
    const notas = [...sug.notas];
    if (e.pitido !== undefined) notas.push(`Se oye un pitido en ${reloj(e.pitido)}.`);
    return notas;
  }

  /** ¿Coincide lo que respondió el árbitro sobre el contacto con lo que midió la app? */
  function comparar(e, sug, r) {
    if (e.manual || !sug.contacto || !r.contacto) return null;
    const ve = sug.contacto === 'si' ? 'contacto' : 'ningún contacto';
    if (r.contacto === 'nose') return { ok: true, texto: `La app midió ${ve}, pero tú no lo ves claro: con esta imagen es razonable no cambiar la decisión del campo.` };
    const tuyo = r.contacto === 'si' ? 'si' : r.contacto === 'nada' ? 'nada' : null;
    if (!tuyo) return null;
    const fuente = e.verificacion && e.verificacion.fiable ? 'con la postura' : 'por la posición de los jugadores';
    return tuyo === sug.contacto
      ? { ok: true, texto: `Coincides con la app: midió ${ve} ${fuente}.` }
      : { ok: false, texto: `No coincides con la app: midió ${ve} ${fuente}. Vuelve a mirar los fotogramas clave antes de guardar.` };
  }

  // ---------- fotogramas clave: antes, choque y suelo ----------
  function tiemposClave(e) {
    const v = e.verificacion;
    const t0 = e.tInicio ?? e.t;
    const tc = v && v.contacto && v.t != null ? v.t : t0 + 0.15;
    if (e.tipo === 'frenazo') {
      return [
        { t: Math.max(0, t0 - 0.6), n: 'Corriendo' },
        { t: v && v.contacto && v.t != null ? v.t : t0, n: v && v.contacto ? 'Contacto' : 'Frenazo' },
        { t: e.tCaida, n: 'Después' },
      ];
    }
    return [
      { t: Math.max(0, t0 - 0.5), n: 'Antes' },
      { t: tc, n: v && v.contacto ? 'Contacto' : e.tipo === 'cerca' ? 'Choque' : 'Empieza a caer' },
      { t: e.tCaida ?? e.t + 0.6, n: 'En el suelo' },
    ];
  }

  let vClaves = null;
  async function recortes(e) {
    const k0 = clave(e);
    if (estado.claves.has(k0)) return estado.claves.get(k0);
    if (!vClaves) { vClaves = document.createElement('video'); vClaves.muted = true; vClaves.playsInline = true; vClaves.preload = 'auto'; }
    if (vClaves.src !== video.currentSrc) {
      vClaves.src = video.currentSrc;
      await new Promise((ok) => vClaves.addEventListener('loadeddata', ok, { once: true }));
    }
    const vw = vClaves.videoWidth, vh = vClaves.videoHeight, k = vw / estado.info.w;
    // encuadre: centrado en el que cae en cada momento (la cámara puede moverse), mismo tamaño en los tres
    const T = tiemposClave(e);
    const caja = (t) => { for (const dt of [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3]) { const f = frameEn(t + dt); const b = f && cajaDe(f, e.cae); if (b) return b; } return null; };
    const cajas = T.map((c) => caja(c.t));
    const hay = cajas.filter(Boolean);
    const alto = hay.length ? Math.max(...hay.map((b) => b[3] - b[1])) * k : vh / 3;
    let w = Math.min(vw, Math.max(alto * 2.4 * 4 / 3, 160));
    const h = Math.min(vh, w * 3 / 4); w = h * 4 / 3;
    const zona = (e.zona || [0, 0, estado.info.w, estado.info.h]).map((v) => v * k);
    const out = [];
    for (let i = 0; i < T.length; i++) {
      const c = T[i];
      const b = cajas[i] || hay[0];
      const [cx, cy] = b ? [(b[0] + b[2]) / 2 * k, (b[1] + b[3]) / 2 * k] : [(zona[0] + zona[2]) / 2, (zona[1] + zona[3]) / 2];
      const x = Math.min(Math.max(0, cx - w / 2), vw - w), y = Math.min(Math.max(0, cy - h / 2), vh - h);
      vClaves.currentTime = c.t + 0.001;
      await new Promise((ok) => vClaves.addEventListener('seeked', ok, { once: true }));
      const cv = document.createElement('canvas');
      cv.width = 240; cv.height = 180;
      const g = cv.getContext('2d');
      g.drawImage(vClaves, x, y, w, h, 0, 0, 240, 180);
      // marca al que cae
      if (cajas[i]) {
        const b = cajas[i];
        const s = 240 / w;
        g.strokeStyle = '#ffd400'; g.lineWidth = 2;
        g.strokeRect((b[0] * k - x) * s, (b[1] * k - y) * s, (b[2] - b[0]) * k * s, (b[3] - b[1]) * k * s);
      }
      out.push({ ...c, url: cv.toDataURL('image/jpeg', 0.8) });
    }
    estado.claves.set(k0, out);
    return out;
  }

  async function pintarClaves(e) {
    let L;
    try { L = await recortes(e); } catch (err) { return; }
    const div = $('#claves');
    if (!div || estado.sel !== e) return;
    div.innerHTML = L.map((c) => `<button class="clave" data-t="${c.t}"><img src="${c.url}" alt="${esc(c.n)}"><span>${esc(c.n)} · ${reloj(c.t)}</span></button>`).join('');
    div.querySelectorAll('.clave').forEach((b) => { b.onclick = () => { video.pause(); video.currentTime = +b.dataset.t; }; });
  }

  function pintarPanel() {
    const p = $('#panel');
    const e = estado.sel;
    if (!e) {
      p.innerHTML = '<h3>Cómo revisar</h3><p class="sub">Elige una jugada de la lista o de la línea de tiempo. Se repetirá a cámara lenta y con zoom. Después responde las preguntas y la app te dirá qué dice el reglamento.</p>';
      return;
    }
    const L = todos();
    const num = L.indexOf(e) + 1;
    const sug = sugerencias();
    let h = `<h3>Jugada ${num} · ${reloj(e.t)}</h3><p class="sub">${esc(e.texto)}</p>`;
    const eqs = estado.equipos;
    if (!e.manual && eqs && eqs.colores.length === 2) {
      const chip = (q) => q === 'A' || q === 'B' ? `<span class="chip-eq" style="background:rgb(${eqs.colores[q === 'A' ? 0 : 1].join(',')})"></span>` : '';
      const nom = (q) => (q === 'A' || q === 'B' ? `equipo ${q}` : 'sin equipo claro');
      h += `<p class="equipos">Cae: ${chip(e.equipoCae)}${nom(e.equipoCae)}${e.rival ? ` · ${e.tipo === 'companero' ? 'Compañero' : 'Rival'}: ${chip(e.equipoRival)}${nom(e.equipoRival)}` : ''}</p>`;
    }
    if (e.pide) {
      const sel = (id, ops, v) => `<select data-pide="${id}">${ops.map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
      h += '<div class="pide"><b>Revisión pedida (como en el Football Video Support)</b>' +
        `<label>¿Quién la pide? ${sel('quien', [['', 'Elige…'], ['A', 'Equipo A'], ['B', 'Equipo B'], ['arbitro', 'El propio árbitro']], e.pide.quien)}</label>` +
        `<label>¿Qué se decidió en el campo? ${sel('campo', [['', 'Elige…'], ...Object.entries(CAMPO)], e.pide.campo)}</label>` +
        '<small>Solo se cambia lo decidido en el campo si la imagen muestra un error claro.</small></div>';
    }
    if (!e.manual) h += '<div class="claves" id="claves" aria-label="Fotogramas clave"></div>';
    const q = R.siguiente(estado.respuestas);
    const ciega = $('#ciega').checked && !!q; // revisión a ciegas: la sugerencia se ve al final
    if (!e.manual) {
      const notas = notasApp(e, sug);
      h += ciega
        ? '<div class="ia ciega"><b>Revisión a ciegas</b><p>Decide primero tú. Al terminar verás lo que midió la app y si coincide contigo.</p></div>'
        : `<div class="ia"><b>Lo que ha visto la app</b><ul>${notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
    }
    const hechas = R.respondidas(estado.respuestas);
    if (hechas.length) {
      h += '<ul class="hechas">' + hechas.map((x) => `<li><span>${esc(x.pregunta)}</span> <b>${esc(x.respuesta)}</b> <button data-cambiar="${x.id}">cambiar</button></li>`).join('') + '</ul>';
    }
    if (q) {
      h += `<div class="pregunta">${esc(q.texto)}</div>`;
      if (q.ayuda) h += `<p class="ayuda">${esc(q.ayuda)}</p>`;
      for (const o of q.opciones) {
        const marcada = !ciega && sug[q.id] === o.v;
        h += `<button class="opcion" data-v="${o.v}">${marcada ? '<span class="sugerida">lo que ve la app</span>' : ''}${esc(o.t)}${o.d ? `<small>${esc(o.d)}</small>` : ''}</button>`;
      }
    } else {
      const d = R.decidir(estado.respuestas);
      const tarjeta = d.tarjeta || 'ninguna';
      const titulo = d.concluyente === false ? 'Imagen no concluyente' : !d.falta ? 'No es falta' : d.tarjeta === 'roja' ? 'Falta y tarjeta roja' : d.tarjeta === 'amarilla' ? 'Falta y tarjeta amarilla' : 'Falta sin tarjeta';
      h += `<div class="decision"><div class="tarjeta ${tarjeta}" aria-label="Tarjeta: ${tarjeta}"></div><div><div class="titulo">${titulo}</div>` +
        `<div class="reanuda">${esc(d.reanudacion)}</div>${d.tarjeta ? `<div>${d.tarjeta === 'roja' ? 'Expulsión' : 'Amonestación'} para ${esc(d.a)} · ${esc(d.motivo)}</div>` : d.falta ? `<div>${esc(d.motivo)}</div>` : ''}</div></div>`;
      if (d.alternativa) {
        const a = d.alternativa;
        const t2 = !a.falta ? 'No es falta' : a.tarjeta === 'roja' ? 'Falta y tarjeta roja' : a.tarjeta === 'amarilla' ? 'Falta y tarjeta amarilla' : 'Falta sin tarjeta';
        h += `<p class="zona-gris">Zona gris · si la ves ${esc(R.INTENSIDAD[d.grados[1]].toLowerCase())}:</p>` +
          `<div class="decision alternativa"><div class="tarjeta ${a.tarjeta || 'ninguna'}"></div><div><div class="titulo">${t2}</div><div class="reanuda">${esc(a.reanudacion)}</div>${a.tarjeta ? `<div>${esc(a.motivo)}</div>` : ''}</div></div>`;
      }
      const rf = resultadoFVS(e, d);
      if (rf) h += `<p class="resultado-fvs ${rf.cambia ? 'cambia' : 'mantiene'}">${esc(rf.texto)}</p>`;
      const cmp = comparar(e, sug, estado.respuestas);
      if (cmp) h += `<p class="comparacion ${cmp.ok ? 'coincide' : 'difiere'}">${esc(cmp.texto)}</p>`;
      h += `<b>Por qué</b><ul class="porque">${d.porque.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      h += d.notas.map((n) => `<p class="nota">⚠ ${esc(n)}</p>`).join('');
      h += `<p class="regla">${esc(d.regla)} · Reglas de Juego de la IFAB</p>`;
      const guardada = estado.decisiones.get(clave(e));
      h += `<div class="acciones"><button class="btn btn-pri" id="guardar">${guardada ? '✓ Guardada' : 'Guardar decisión'}</button><button class="btn btn-sec" id="siguiente">Siguiente jugada →</button><button class="btn btn-sec" id="empezar">Empezar de nuevo</button></div>`;
    }
    if (e.manual) h += '<div class="acciones"><button class="btn btn-sec" id="quitar">Quitar esta jugada</button></div>';
    p.innerHTML = h;
    if (!e.manual) pintarClaves(e);

    p.querySelectorAll('[data-pide]').forEach((s2) => {
      s2.onchange = () => {
        e.pide[s2.dataset.pide] = s2.value;
        const g2 = estado.decisiones.get(clave(e));
        if (g2) g2.e = e;
        pintarPanel(); pintarInforme(); pintarLinea();
      };
    });
    p.querySelectorAll('.opcion').forEach((b) => {
      b.onclick = () => {
        estado.respuestas = R.limpiar({ ...estado.respuestas, [q.id]: b.dataset.v });
        pintarPanel();
      };
    });
    p.querySelectorAll('[data-cambiar]').forEach((b) => {
      b.onclick = () => {
        const r = {};
        for (const x of R.respondidas(estado.respuestas)) { if (x.id === b.dataset.cambiar) break; r[x.id] = estado.respuestas[x.id]; }
        estado.respuestas = r;
        pintarPanel();
      };
    });
    const g = $('#guardar');
    if (g) g.onclick = () => {
      estado.decisiones.set(clave(e), { e, respuestas: { ...estado.respuestas }, d: R.decidir(estado.respuestas) });
      pintarPanel(); pintarLista(); pintarInforme();
    };
    const s = $('#siguiente');
    if (s) s.onclick = () => { const L2 = todos(); const i = L2.indexOf(e); if (L2[i + 1]) seleccionar(L2[i + 1]); };
    const em = $('#empezar');
    if (em) em.onclick = () => { estado.respuestas = {}; pintarPanel(); };
    const qu = $('#quitar');
    if (qu) qu.onclick = () => {
      estado.manuales = estado.manuales.filter((x) => x !== e);
      estado.decisiones.delete(clave(e));
      estado.sel = null;
      pintarLista(); pintarLinea(); pintarPanel(); pintarInforme();
    };
  }

  // ---------- informe ----------
  function pintarInforme() {
    const sec = $('#informe');
    const L = [...estado.decisiones.values()].sort((a, b) => a.e.t - b.e.t);
    sec.hidden = !L.length;
    $('#decisiones').innerHTML = L.map((x) => {
      const c = x.d.tarjeta === 'roja' ? '#ff4d4d' : x.d.tarjeta === 'amarilla' ? '#ffd400' : 'transparent';
      return `<li><span class="chip" style="background:${c}"></span><button data-t="${x.e.t}">${reloj(x.e.t)}</button> ${esc(lineaInforme(x.d))}</li>`;
    }).join('');
    sec.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { const e = todos().find((x) => x.t === +b.dataset.t); if (e) seleccionar(e); }; });
  }

  function lineaInforme(d) {
    if (d.concluyente === false) return `Imagen no concluyente. ${d.reanudacion}.`;
    if (!d.falta) return `Sin falta. ${d.reanudacion}.`;
    return `${d.motivo}. ${d.reanudacion}.` + (d.tarjeta ? ` Tarjeta ${d.tarjeta} para ${d.a}.` : ' Sin tarjeta.');
  }

  function textoInforme() {
    const L = [...estado.decisiones.values()].sort((a, b) => a.e.t - b.e.t);
    let s = `Informe de revisión — ${estado.nombre}\n${new Date().toLocaleString('es-ES')}\n\n`;
    const pedidas = L.filter((x) => x.e.pide);
    if (pedidas.length) {
      const cambios = pedidas.filter((x) => { const rf = resultadoFVS(x.e, x.d); return rf && rf.cambia; }).length;
      s += `Revisiones pedidas: ${pedidas.length} · decisiones cambiadas: ${cambios}\n\n`;
    }
    L.forEach((x, i) => {
      s += `${i + 1}. ${reloj(x.e.t)} — ${lineaInforme(x.d)}\n`;
      if (x.e.pide) {
        const rf = resultadoFVS(x.e, x.d);
        s += `   Revisión pedida${x.e.pide.quien ? ` por ${QUIEN[x.e.pide.quien]}` : ''}.${rf ? ` ${rf.texto}` : ''}\n`;
      }
      for (const r of R.respondidas(x.respuestas)) s += `   · ${r.pregunta} ${r.respuesta}\n`;
      if (x.d.alternativa) s += `   Zona gris: con la otra lectura sería ${lineaInforme(x.d.alternativa)}\n`;
      s += `   Motivo: ${x.d.porque.join(' ')}\n   ${x.d.regla}\n`;
      if (!x.e.manual) {
        const sug = S.sugerencias(x.e);
        s += `   Lo que midió la app: ${x.e.texto}.`;
        const v = x.e.verificacion;
        if (v) s += v.fiable ? ` Postura fiable (jugador de ${v.altura} px).` : ` Postura no fiable${v.altura ? ` (jugador de ${v.altura} px)` : ''}.`;
        const cmp = comparar(x.e, sug, x.respuestas);
        if (cmp) s += ` ${cmp.texto}`;
        s += '\n';
      }
      s += '\n';
    });
    return s + 'Generado con el Asistente arbitral (ayuda a la decisión; no sustituye al reglamento oficial).\n';
  }

  $('#descargar').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([textoInforme()], { type: 'text/plain;charset=utf-8' }));
    a.download = 'informe-arbitral.txt';
    a.click();
  };
  $('#copiar').onclick = async () => {
    try { await navigator.clipboard.writeText(textoInforme()); $('#copiar').textContent = '✓ Copiado'; } catch (e) { $('#copiar').textContent = 'No se pudo copiar'; }
    setTimeout(() => { $('#copiar').textContent = 'Copiar al portapapeles'; }, 2000);
  };

  // ---------- dibujo ----------
  function rectVideo() {
    const W = capa.width, H = capa.height;
    const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
    const s = Math.min(W / vw, H / vh);
    return { x: (W - vw * s) / 2, y: (H - vh * s) / 2, w: vw * s, h: vh * s, s };
  }

  function frameEn(t) {
    const F = estado.frames;
    if (!F.length || !estado.info) return null;
    let lo = 0, hi = F.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (F[m].t <= t) lo = m; else hi = m - 1; }
    const a = F[lo], b = F[lo + 1];
    const f = b && Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a;
    return Math.abs(f.t - t) <= 1.2 / estado.info.hz ? f : null;
  }

  function vistaZoom() {
    const e = estado.sel;
    if (!e || !e.zona || !$('#zoom').checked) return null;
    const [a, b] = tramo(e);
    const t = video.currentTime;
    if (t < a - 0.3 || t > b + 0.5) return null;
    const vw = video.videoWidth, vh = video.videoHeight;
    const k = vw / estado.info.w;
    const z = e.zona.map((v) => v * k);
    const cx = (z[0] + z[2]) / 2, cy = (z[1] + z[3]) / 2;
    let w = Math.max((z[2] - z[0]) * 2.4, (z[3] - z[1]) * 2.4 * vw / vh, vw / Math.max(1.6, Math.min(3, vh / 240)));
    w = Math.min(vw, w);
    const h = w * vh / vw;
    const x = Math.min(Math.max(0, cx - w / 2), vw - w), y = Math.min(Math.max(0, cy - h / 2), vh - h);
    return { x, y, w, h };
  }

  function caja(c, rv, zoom, color, grosor, texto) {
    const k = video.videoWidth / estado.info.w;
    let [x1, y1, x2, y2] = c.map((v, i) => (i < 4 ? v * k : v));
    if (zoom) {
      const s = rv.w / zoom.w;
      x1 = rv.x + (x1 - zoom.x) * s; x2 = rv.x + (x2 - zoom.x) * s;
      y1 = rv.y + (y1 - zoom.y) * s; y2 = rv.y + (y2 - zoom.y) * s;
    } else {
      x1 = rv.x + x1 * rv.s; x2 = rv.x + x2 * rv.s; y1 = rv.y + y1 * rv.s; y2 = rv.y + y2 * rv.s;
    }
    ctx.strokeStyle = color; ctx.lineWidth = grosor;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    if (texto) {
      const dpr = window.devicePixelRatio || 1;
      ctx.font = `bold ${13 * dpr}px system-ui, sans-serif`;
      const tw = ctx.measureText(texto).width + 8 * dpr;
      const ty = Math.max(rv.y, y1 - 18 * dpr);
      ctx.fillStyle = color; ctx.fillRect(x1, ty, tw, 17 * dpr);
      ctx.fillStyle = '#111'; ctx.fillText(texto, x1 + 4 * dpr, ty + 13 * dpr);
    }
  }

  /** De píxeles de análisis (info.w) a la pantalla, con o sin zoom. */
  function aPantalla(x, y, rv, zoom) {
    const k = video.videoWidth / estado.info.w;
    x *= k; y *= k;
    if (zoom) { const s = rv.w / zoom.w; return [rv.x + (x - zoom.x) * s, rv.y + (y - zoom.y) * s]; }
    return [rv.x + x * rv.s, rv.y + y * rv.s];
  }

  function esqueleto(L, k, rv, zoom, color, dpr) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.5 * dpr; ctx.lineCap = 'round';
    for (const [a, b] of S.SEGMENTOS) {
      if (L[a][2] < 0.5 || L[b][2] < 0.5) continue;
      const [x1, y1] = aPantalla(L[a][0] * k, L[a][1] * k, rv, zoom);
      const [x2, y2] = aPantalla(L[b][0] * k, L[b][1] * k, rv, zoom);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  }

  function dibujar() {
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(capa.clientWidth * dpr), H = Math.round(capa.clientHeight * dpr);
    if (capa.width !== W || capa.height !== H) { capa.width = W; capa.height = H; }
    ctx.clearRect(0, 0, W, H);
    const t = video.currentTime;
    $('#reloj').textContent = reloj(t);
    if (isFinite(video.duration)) $('#linea-cursor').style.left = `${(t / video.duration) * 100}%`;
    $('#play').textContent = video.paused ? '▶' : '❚❚';

    // bucle de la jugada
    const e = estado.sel;
    if (e && $('#bucle').checked && !video.paused) {
      const [a, b] = tramo(e);
      if (t > b) video.currentTime = a;
    }
    if (!video.videoWidth || !estado.info) { requestAnimationFrame(dibujar); return; }
    const rv = rectVideo();
    const zoom = vistaZoom();
    $('#etiqueta-zoom').hidden = !zoom;
    if (zoom) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(video, zoom.x, zoom.y, zoom.w, zoom.h, rv.x, rv.y, rv.w, rv.h);
    }
    const f = frameEn(t);
    if (f && f.ids) {
      if ($('#cajas').checked) {
        const eqs = estado.equipos;
        f.p.forEach((c, i) => {
          const q = eqs && eqs.de.get(f.ids[i]);
          const col = q === 'A' || q === 'B' ? `rgb(${eqs.colores[q === 'A' ? 0 : 1].join(',')})` : 'rgba(255,255,255,.6)';
          caja(c, rv, zoom, col, 1.5 * dpr, q === 'A' || q === 'B' ? q : null);
        });
        (f.b || []).forEach((c) => caja(c, rv, zoom, '#ffd400', 1.5 * dpr, null));
      }
      if (e && !e.manual) {
        const [a, b] = tramo(e);
        if (t >= a - 0.3 && t <= b + 0.5) {
          f.p.forEach((c, i) => {
            if (f.ids[i] === e.cae) caja(c, rv, zoom, '#ff4d4d', 3 * dpr, 'cae');
            else if (f.ids[i] === e.rival) caja(c, rv, zoom, '#ffa53a', 3 * dpr, e.tipo === 'contacto' ? 'contacto' : e.tipo === 'companero' ? 'compañero' : 'rival');
          });
        }
      }
    }
    // esqueletos medidos y punto de contacto
    if (e && e.verificacion && e.verificacion.poses && e.verificacion.fiable) { // si no es fiable, no se dibujan esqueletos que confundan
      const v = e.verificacion;
      let mejor = null;
      for (const ps of v.poses) if (!mejor || Math.abs(ps.t - t) < Math.abs(mejor.t - t)) mejor = ps;
      if (mejor && Math.abs(mejor.t - t) < 0.12) {
        const k = estado.info.w / video.videoWidth;
        if (mejor.cae) esqueleto(mejor.cae, k, rv, zoom, '#ff4d4d', dpr);
        for (const r of mejor.rivales) esqueleto(r.L, k, rv, zoom, '#ffa53a', dpr);
      }
      if (v.punto && Math.abs(t - v.t) < 0.3) {
        const [px, py] = aPantalla(v.punto[0], v.punto[1], rv, zoom);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * dpr;
        ctx.beginPath(); ctx.arc(px, py, 14 * dpr, 0, 2 * Math.PI); ctx.stroke();
        ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 2 * dpr;
        ctx.beginPath(); ctx.arc(px, py, 18 * dpr, 0, 2 * Math.PI); ctx.stroke();
      }
    }
    // aviso del momento clave
    if (e && Math.abs(t - e.t) < 0.25) {
      ctx.fillStyle = 'rgba(255,77,77,.85)';
      ctx.font = `bold ${15 * dpr}px system-ui, sans-serif`;
      const txt = e.pide ? 'REVISIÓN PEDIDA' : e.manual ? 'MOMENTO MARCADO' : e.tipo === 'frenazo' ? 'FRENADO EN SECO' : e.tipo === 'contacto' ? 'CONTACTO' : e.tipo === 'sin_contacto' || e.tipo === 'sola' ? 'CAÍDA SIN CONTACTO' : 'CAÍDA';
      const tw = ctx.measureText(txt).width;
      ctx.fillRect(W - tw - 26 * dpr, 10 * dpr, tw + 16 * dpr, 24 * dpr);
      ctx.fillStyle = '#fff'; ctx.fillText(txt, W - tw - 18 * dpr, 27 * dpr);
    }
    requestAnimationFrame(dibujar);
  }

  // ---------- controles ----------
  function ponerVelocidad(v) {
    video.playbackRate = v;
    document.querySelectorAll('.vel').forEach((b) => b.classList.toggle('activo', +b.dataset.v === v));
  }
  document.querySelectorAll('.vel').forEach((b) => { b.onclick = () => ponerVelocidad(+b.dataset.v); });
  const alternar = () => (video.paused ? video.play().catch(() => {}) : video.pause());
  $('#play').onclick = alternar;
  capa.onclick = alternar;
  const paso = (d) => { video.pause(); video.currentTime = Math.max(0, video.currentTime + d / 25); };
  $('#atras').onclick = () => paso(-1);
  $('#adelante').onclick = () => paso(1);
  $('#marcar').onclick = () => {
    video.pause();
    const t = video.currentTime;
    const e = { tipo: 'manual', manual: true, texto: 'Jugada marcada a mano', t, tCaida: t, puntos: 0, zona: null };
    estado.manuales.push(e);
    seleccionar(e, false);
  };
  $('#pedir').onclick = () => {
    video.pause();
    const t = video.currentTime;
    const e = { tipo: 'manual', manual: true, pide: { quien: '', campo: '' }, texto: 'Revisión pedida', t, tCaida: t, puntos: 0, zona: null };
    estado.manuales.push(e);
    seleccionar(e, false);
  };
  $('#otro').onclick = () => {
    if (estado.analizando) estado.analizando.parar = true;
    video.pause();
    $('#revision').hidden = true; $('#informe').hidden = true; $('#inicio').hidden = false;
    $('#archivo').value = '';
  };
  $('#archivo').onchange = (ev) => { const f = ev.target.files[0]; if (f) abrirArchivo(f); };
  document.addEventListener('keydown', (ev) => {
    if ($('#revision').hidden || /input|select|textarea/i.test(ev.target.tagName)) return;
    if (ev.code === 'Space') { ev.preventDefault(); alternar(); }
    else if (ev.code === 'ArrowLeft') { ev.preventDefault(); paso(-1); }
    else if (ev.code === 'ArrowRight') { ev.preventDefault(); paso(1); }
  });
  video.addEventListener('durationchange', pintarLinea);

  window.estadoArbitro = estado; // para depurar
  pintarEjemplos();
  requestAnimationFrame(dibujar);
})();
