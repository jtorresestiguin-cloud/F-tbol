/* Asistente de la Regla 12 (Faltas y conducta incorrecta) de las Reglas de Juego de la IFAB.
 * Preguntas guiadas -> decisión técnica (reanudación) y disciplinaria (tarjeta), con el porqué.
 * No sustituye al reglamento oficial: resume los casos más habituales de juego con contacto.
 * Funciona en el navegador (window.Reglamento) y en Node (module.exports) para las pruebas. */
(function (global) {
  'use strict';

  const INTENSIDAD = {
    legal: 'Acción legal',
    imprudente: 'Imprudente',
    temeraria: 'Temeraria',
    excesiva: 'Con uso de fuerza excesiva',
  };

  // Respuestas de "zona gris": el árbitro duda entre dos grados. Se decide con los dos y se muestran ambos.
  const DUDAS = {
    duda_li: ['legal', 'imprudente'],
    duda_it: ['imprudente', 'temeraria'],
    duda_te: ['temeraria', 'excesiva'],
  };
  const OPC_DUDA = {
    duda_li: { v: 'duda_li', t: 'Dudo entre legal e imprudente', d: 'Zona gris: la app te enseña las dos decisiones.' },
    duda_it: { v: 'duda_it', t: 'Dudo entre imprudente y temeraria', d: 'Zona gris: la app te enseña las dos decisiones.' },
    duda_te: { v: 'duda_te', t: 'Dudo entre temeraria y fuerza excesiva', d: 'Zona gris: la app te enseña las dos decisiones.' },
  };

  // Acciones en las que el infractor no disputa el balón (para penalti + ocasión de gol).
  const SIN_DISPUTA = new Set(['agarron', 'empujon', 'golpe']);

  const PREGUNTAS = [
    {
      id: 'balon',
      texto: '¿Estaba el balón en juego?',
      ayuda: 'Si el juego ya estaba parado (balón fuera, tras el silbato), no hay tiro libre: solo cuenta la tarjeta.',
      opciones: [
        { v: 'si', t: 'Sí, el balón estaba en juego' },
        { v: 'no', t: 'No, el juego estaba parado' },
      ],
    },
    {
      id: 'contacto',
      texto: '¿Qué pasó entre los dos jugadores?',
      ayuda: 'Mira la repetición a cámara lenta y fíjate en el primer contacto.',
      opciones: [
        { v: 'si', t: 'Hubo contacto', d: 'El defensor tocó al rival con el pie, la pierna, el cuerpo, el brazo o la mano.' },
        { v: 'intento', t: 'No lo tocó, pero lo intentó', d: 'Patada o zancadilla que no llega, saltar sobre el rival, amago de golpe.' },
        { v: 'obstruccion', t: 'Se cruzó en su camino sin tocarlo', d: 'Le cierra el paso sin intención de jugar el balón.' },
        { v: 'peligroso', t: 'Juego peligroso sin contacto', d: 'Pie alto cerca de la cabeza, chilena con un rival cerca…' },
        { v: 'nada', t: 'No hubo contacto y el jugador cayó', d: 'Se cayó solo o se dejó caer.' },
        { v: 'nose', t: 'La imagen no deja verlo', d: 'Jugadores tapados, lejos o la cámara no enfoca el momento del contacto.' },
      ],
      cuando: (r) => r.balon === 'si',
    },
    {
      id: 'simulacion',
      texto: '¿Se dejó caer para engañar al árbitro?',
      ayuda: 'Fingir una falta o una lesión es simulación. Si resbaló o perdió el equilibrio sin intención, no lo es.',
      opciones: [
        { v: 'si', t: 'Sí, fingió la falta' },
        { v: 'no', t: 'No, se cayó sin querer' },
      ],
      cuando: (r) => r.balon === 'si' && r.contacto === 'nada',
    },
    {
      id: 'accion',
      texto: '¿Qué tipo de acción fue?',
      opciones: [
        { v: 'entrada', t: 'Entrada o disputa del balón con el pie' },
        { v: 'zancadilla', t: 'Zancadilla' },
        { v: 'carga', t: 'Carga con el cuerpo', d: 'Hombro con hombro o con el cuerpo, disputando el balón.' },
        { v: 'empujon', t: 'Empujón', d: 'Con las manos o los brazos.' },
        { v: 'agarron', t: 'Agarrón', d: 'De la camiseta, el brazo o el cuerpo.' },
        { v: 'brazo', t: 'Golpe con el brazo o el codo' },
        { v: 'pisoton', t: 'Pisotón' },
        { v: 'golpe', t: 'Patada o golpe sin disputar el balón', d: 'La acción no busca el balón: va contra el rival.' },
      ],
      cuando: (r) => r.balon === 'no' || r.contacto === 'si' || r.contacto === 'intento',
    },
    {
      id: 'intensidad',
      texto: '¿Cómo fue la acción?',
      ayuda: 'Es la pregunta clave. Valora la velocidad, la altura del pie, si llega tarde, desde dónde entra y el riesgo para el rival.',
      opciones: (r) => opcionesIntensidad(r),
      cuando: (r) => (r.balon === 'no' || r.contacto === 'si' || r.contacto === 'intento') && !!r.accion && !(r.accion === 'agarron' && r.balon === 'si'),
    },
    {
      id: 'agarre',
      texto: '¿Cómo fue el agarrón?',
      opciones: [
        { v: 'leve', t: 'Leve, sin efecto', d: 'Una mano apoyada que no frena al rival.' },
        { v: 'falta', t: 'Lo frenó o lo desequilibró', d: 'El agarrón impide que siga la jugada como quería.' },
      ],
      cuando: (r) => r.accion === 'agarron' && r.balon === 'si',
    },
    {
      id: 'zona',
      texto: '¿Dónde ocurrió la infracción?',
      ayuda: 'Cuenta el lugar del contacto (o donde empieza un agarrón que sigue dentro del área), no donde cae el jugador.',
      opciones: [
        { v: 'fuera', t: 'Fuera del área del infractor' },
        { v: 'area', t: 'Dentro del área de su propio equipo' },
      ],
      cuando: (r) => esInfraccion(r) && r.balon === 'si',
    },
    {
      id: 'ataque',
      texto: '¿Qué impidió la infracción?',
      ayuda: 'Ocasión manifiesta de gol: se cumplen a la vez las cuatro condiciones de abajo. Ataque prometedor: una jugada con ventaja clara, pero sin llegar a eso.',
      opciones: [
        { v: 'dogso', t: 'Una ocasión manifiesta de gol', d: 'Cerca de la portería · va hacia ella · tenía o iba a tener el balón · casi ningún defensor podía evitarlo.' },
        { v: 'spa', t: 'Un ataque prometedor', d: 'Contraataque, superioridad, pase al espacio con ventaja…' },
        { v: 'nada', t: 'Nada especial', d: 'Una disputa normal en cualquier parte del campo.' },
      ],
      cuando: (r) => esInfraccion(r) && r.balon === 'si' && r.simulacion !== 'si',
    },
    {
      id: 'disputa',
      texto: '¿El infractor intentó jugar el balón?',
      ayuda: 'Dentro del área, si la infracción fue un intento real de jugar o disputar el balón, la tarjeta baja un grado.',
      opciones: [
        { v: 'si', t: 'Sí, fue a por el balón' },
        { v: 'no', t: 'No, no tenía opción de jugarlo' },
      ],
      cuando: (r) => r.zona === 'area' && (r.ataque === 'dogso' || r.ataque === 'spa') &&
        tipoTiro(r) === 'directo' && !SIN_DISPUTA.has(r.accion) && r.intensidad !== 'excesiva',
    },
    {
      id: 'ventaja',
      texto: '¿Se pudo dar ventaja?',
      ayuda: 'Solo si el equipo que sufrió la falta siguió con la jugada en mejores condiciones que con el tiro libre.',
      opciones: [
        { v: 'no', t: 'No, el juego se detuvo' },
        { v: 'si', t: 'Sí, se dejó seguir y no hubo gol' },
        { v: 'gol', t: 'Sí, se dejó seguir y acabó en gol' },
      ],
      cuando: (r) => esInfraccion(r) && r.balon === 'si' && r.contacto !== 'nada' && !!r.ataque,
    },
  ];

  function opcionesIntensidad(r) {
    const base = opcionesIntensidadBase(r);
    const vs = base.map((o) => o.v);
    return base.concat(Object.keys(DUDAS).filter((k) => DUDAS[k].every((x) => vs.includes(x))).map((k) => OPC_DUDA[k]));
  }

  function opcionesIntensidadBase(r) {
    if (r.accion === 'brazo') {
      return [
        { v: 'legal', t: 'Uso normal del brazo', d: 'Para equilibrarse o protegerse, sin golpear.' },
        { v: 'imprudente', t: 'Lo abre sin cuidado', d: 'Toca al rival sin fuerza ni peligro.' },
        { v: 'temeraria', t: 'Lo abre con riesgo', d: 'Golpea con el brazo sin mirar a quién o con algo de fuerza.' },
        { v: 'excesiva', t: 'Codazo o golpe a la cara o la cabeza', d: 'Usa el brazo como un arma (salvo que la fuerza sea mínima).' },
      ];
    }
    if (r.accion === 'golpe') {
      return [
        { v: 'imprudente', t: 'Sin fuerza', d: 'Un toque sin peligro.' },
        { v: 'temeraria', t: 'Con algo de fuerza', d: 'Sin llegar a la agresión.' },
        { v: 'excesiva', t: 'Con fuerza o brutalidad', d: 'Agresión: patada, puñetazo, cabezazo.' },
      ];
    }
    const legal = {
      entrada: 'Juega el balón limpiamente y el contacto llega después, sin peligro.',
      carga: 'Hombro con hombro, con el balón cerca y sin fuerza excesiva.',
      zancadilla: 'Toca primero el balón y el rival tropieza sin culpa del defensor.',
      empujon: 'Un apoyo leve que no desplaza al rival.',
      pisoton: 'Coincidencia casual al disputar el balón.',
    }[r.accion] || 'Contacto normal del juego.';
    return [
      { v: 'legal', t: 'Legal', d: legal },
      { v: 'imprudente', t: 'Imprudente', d: 'Falta de atención o de precaución: llega tarde, pero sin peligro.' },
      { v: 'temeraria', t: 'Temeraria', d: 'Sin tener en cuenta el peligro para el rival: tarde y con fuerza, desde atrás, pie alto.' },
      { v: 'excesiva', t: 'Con uso de fuerza excesiva', d: 'Pone en peligro su integridad: plancha con los tacos, con las dos piernas, a gran velocidad.' },
    ];
  }

  function opciones(p, r) {
    return typeof p.opciones === 'function' ? p.opciones(r) : p.opciones;
  }

  function esInfraccion(r) {
    if (r.balon === 'no') return !!r.intensidad && r.intensidad !== 'legal';
    if (r.contacto === 'obstruccion' || r.contacto === 'peligroso') return true;
    if (r.contacto === 'nada') return false; // la simulación se trata aparte
    if (r.accion === 'agarron') return r.agarre === 'falta';
    return !!r.intensidad && r.intensidad !== 'legal';
  }

  function tipoTiro(r) {
    if (r.contacto === 'obstruccion' || r.contacto === 'peligroso') return 'indirecto';
    return 'directo';
  }

  /** Siguiente pregunta pendiente, o null si ya se puede decidir. */
  function siguiente(r) {
    for (const p of PREGUNTAS) {
      if (p.cuando && !p.cuando(r)) continue;
      if (r[p.id] === undefined) return { ...p, opciones: opciones(p, r) };
    }
    return null;
  }

  /** Quita las respuestas que ya no aplican (al cambiar una anterior). */
  function limpiar(r) {
    const out = {};
    for (const p of PREGUNTAS) {
      if (p.cuando && !p.cuando(out)) continue;
      if (r[p.id] === undefined) break;
      if (!opciones(p, out).some((o) => o.v === r[p.id])) break;
      out[p.id] = r[p.id];
    }
    return out;
  }

  /** Lista de preguntas ya respondidas, con su texto, para mostrarlas y poder cambiarlas. */
  function respondidas(r) {
    const out = [];
    const parcial = {};
    for (const p of PREGUNTAS) {
      if (p.cuando && !p.cuando(parcial)) continue;
      if (r[p.id] === undefined) break;
      const o = opciones(p, parcial).find((x) => x.v === r[p.id]);
      out.push({ id: p.id, pregunta: p.texto, respuesta: o ? o.t : r[p.id] });
      parcial[p.id] = r[p.id];
    }
    return out;
  }

  const AMARILLA = 'amarilla';
  const ROJA = 'roja';

  /** Decisión final a partir de las respuestas. Con una respuesta dudosa devuelve la más leve con la otra en d.alternativa. */
  function decidir(r) {
    const par = DUDAS[r.intensidad];
    if (!par) return decidirUna(r);
    const d1 = decidirUna({ ...r, intensidad: par[0] });
    const d2 = decidirUna({ ...r, intensidad: par[1] });
    const igual = d1.falta === d2.falta && d1.tarjeta === d2.tarjeta && d1.reanudacion === d2.reanudacion;
    if (igual) {
      d1.notas.push(`Aunque dudes entre ${INTENSIDAD[par[0]].toLowerCase()} y ${INTENSIDAD[par[1]].toLowerCase()}, la decisión es la misma.`);
      return d1;
    }
    d1.dudosa = true;
    d1.alternativa = d2;
    d1.grados = par;
    d1.notas.push(`Zona gris: si la ves ${INTENSIDAD[par[0]].toLowerCase()}, ${resumenCorto(d1)}; si la ves ${INTENSIDAD[par[1]].toLowerCase()}, ${resumenCorto(d2)}. Decide el árbitro en el campo; la revisión solo debería cambiarlo ante un error claro.`);
    return d1;
  }

  function resumenCorto(d) {
    if (!d.falta) return 'no es falta';
    const t = d.tarjeta === 'roja' ? 'roja' : d.tarjeta === 'amarilla' ? 'amarilla' : 'sin tarjeta';
    return `${d.reanudacion.split(' donde')[0].toLowerCase()} y ${t}`;
  }

  function decidirUna(r) {
    const d = {
      falta: false,
      reanudacion: '',
      tarjeta: null, // null | 'amarilla' | 'roja'
      a: 'el infractor', // a quién se muestra la tarjeta
      motivo: '',
      porque: [],
      notas: [],
      regla: 'Regla 12',
    };

    // --- Juego parado: solo disciplina ---
    if (r.balon === 'no') {
      d.reanudacion = 'La que correspondía antes (no hay tiro libre: el balón no estaba en juego)';
      d.porque.push('Con el balón fuera de juego no se puede conceder un tiro libre por esta acción.');
      if (r.intensidad === 'excesiva') {
        d.falta = true;
        d.tarjeta = ROJA;
        d.motivo = 'Conducta violenta';
        d.porque.push('Usar fuerza excesiva o brutalidad contra un rival sin disputar el balón es conducta violenta.');
        d.regla = 'Regla 12.3 (expulsión)';
      } else if (r.intensidad === 'temeraria') {
        d.falta = true;
        d.tarjeta = AMARILLA;
        d.motivo = 'Conducta antideportiva';
        d.porque.push('Una acción temeraria contra un rival, aunque el juego esté parado, merece amonestación.');
        d.regla = 'Regla 12.3 (amonestación)';
      } else if (r.intensidad === 'imprudente') {
        d.falta = true;
        d.motivo = 'Acción imprudente con el juego parado';
        d.porque.push('Sin peligro ni fuerza: basta con hablar con el jugador.');
      } else {
        d.motivo = 'Sin infracción';
      }
      return d;
    }

    // --- Imagen no concluyente ---
    if (r.contacto === 'nose') {
      d.concluyente = false;
      d.reanudacion = 'Se mantiene la decisión tomada en el campo';
      d.motivo = 'Imagen no concluyente';
      d.porque.push('Si las imágenes no muestran con claridad lo que pasó, no se puede corregir al árbitro: la decisión del campo se mantiene (es el criterio del VAR y del Football Video Support de la FIFA).');
      d.notas.push('Busca otro ángulo o una repetición. Para la próxima, grabar más cerca y en 1080p ayuda mucho.');
      d.regla = 'Protocolo de revisión por vídeo (IFAB)';
      return d;
    }

    // --- Sin contacto: simulación o nada ---
    if (r.contacto === 'nada') {
      if (r.simulacion === 'si') {
        d.falta = true;
        d.tarjeta = AMARILLA;
        d.a = 'el jugador que simula';
        d.reanudacion = 'Tiro libre indirecto para el otro equipo, donde ocurrió';
        d.motivo = 'Simulación (conducta antideportiva)';
        d.porque.push('Intentar engañar al árbitro fingiendo una falta es conducta antideportiva y se amonesta.');
        d.regla = 'Regla 12.3 (amonestación)';
      } else {
        d.reanudacion = 'Sigue el juego';
        d.motivo = 'Sin infracción';
        d.porque.push('No hubo contacto ni intención de engañar: es una caída fortuita.');
      }
      return d;
    }

    if (!esInfraccion(r)) {
      d.reanudacion = 'Sigue el juego';
      d.motivo = 'Sin infracción';
      d.porque.push(r.accion === 'agarron'
        ? 'Un agarrón leve que no frena al rival no se sanciona.'
        : 'La acción es legal: disputa normal del balón.');
      return d;
    }

    d.falta = true;
    const tiro = tipoTiro(r);
    const enArea = r.zona === 'area';

    // --- Sanción técnica ---
    if (tiro === 'directo') {
      d.reanudacion = enArea ? 'Penalti' : 'Tiro libre directo donde ocurrió la falta';
      d.porque.push(enArea
        ? 'Falta de tiro libre directo dentro del área del infractor: penalti.'
        : 'Es una falta de tiro libre directo.');
    } else {
      d.reanudacion = 'Tiro libre indirecto donde ocurrió la infracción';
      d.porque.push(r.contacto === 'obstruccion'
        ? 'Obstaculizar sin contacto se castiga con tiro libre indirecto.'
        : 'El juego peligroso sin contacto se castiga con tiro libre indirecto.');
      if (enArea) d.notas.push('Si ocurre dentro del área de meta, el tiro libre se lanza desde la línea del área de meta más cercana.');
    }

    // --- Base disciplinaria por la forma de la acción ---
    let base = null;
    let motivo = '';
    if (r.accion === 'agarron') {
      motivo = 'Agarrón';
      d.porque.push('Agarrar a un rival es falta aunque no haya fuerza; la tarjeta depende de lo que impide.');
    } else if (r.contacto === 'obstruccion') {
      motivo = 'Obstaculizar el avance de un rival sin contacto';
    } else if (r.intensidad === 'excesiva') {
      base = ROJA;
      if (r.accion === 'golpe' || r.accion === 'brazo') {
        motivo = r.accion === 'brazo' ? 'Conducta violenta (golpe con el brazo a la cara o la cabeza)' : 'Conducta violenta';
        d.porque.push('Golpear a un rival con fuerza o brutalidad sin disputar el balón es conducta violenta: expulsión.');
      } else {
        motivo = 'Juego brusco grave';
        d.porque.push('Una entrada que pone en peligro la integridad del rival (fuerza excesiva) es juego brusco grave: expulsión.');
      }
    } else if (r.intensidad === 'temeraria') {
      base = AMARILLA;
      motivo = r.contacto === 'peligroso' ? 'Juego peligroso temerario' : 'Falta temeraria';
      d.porque.push('Actuar sin tener en cuenta el peligro para el rival es temerario: amonestación.');
    } else {
      motivo = r.contacto === 'peligroso' ? 'Juego peligroso' : 'Falta imprudente';
      if (r.contacto !== 'peligroso') d.porque.push('Imprudente: falta, pero sin tarjeta por sí misma.');
    }

    // --- Lo que impidió la falta (ocasión de gol / ataque prometedor) ---
    let tactica = null;
    let motivoTactico = '';
    if (r.ataque === 'dogso') {
      if (enArea && tiro === 'directo' && r.disputa === 'si') {
        tactica = AMARILLA;
        motivoTactico = 'Evitar una ocasión manifiesta de gol (dentro del área, intentando jugar el balón)';
        d.porque.push('Ocasión manifiesta de gol evitada dentro del área con un intento de jugar el balón: penalti y amarilla, no roja.');
      } else {
        tactica = ROJA;
        motivoTactico = 'Evitar una ocasión manifiesta de gol';
        d.porque.push(enArea && SIN_DISPUTA.has(r.accion)
          ? 'Dentro del área, un agarrón, un empujón o una acción sin opción de jugar el balón que evita una ocasión manifiesta de gol es roja.'
          : 'Evitar una ocasión manifiesta de gol con una infracción es expulsión.');
      }
    } else if (r.ataque === 'spa') {
      if (enArea && tiro === 'directo' && r.disputa === 'si') {
        tactica = null;
        d.porque.push('Ataque prometedor cortado dentro del área intentando jugar el balón: el penalti basta, sin tarjeta por este motivo.');
      } else {
        tactica = AMARILLA;
        motivoTactico = 'Cortar un ataque prometedor';
        d.porque.push('Cortar un ataque prometedor con una infracción es conducta antideportiva: amarilla.');
      }
    }

    // La tarjeta final es la más grave de las dos razones.
    const grado = (t) => (t === ROJA ? 2 : t === AMARILLA ? 1 : 0);
    let tarjeta = grado(base) >= grado(tactica) ? base : tactica;
    d.motivo = grado(tactica) > grado(base) ? motivoTactico : motivo;

    // --- Ventaja ---
    if (r.ventaja === 'si' || r.ventaja === 'gol') {
      d.reanudacion = r.ventaja === 'gol' ? 'Gol (se aplicó la ventaja)' : 'Sigue el juego (ventaja)';
      if (base === ROJA) {
        d.notas.push('La ventaja no debería darse en un juego brusco grave o una conducta violenta salvo que haya una clara ocasión de gol. La roja se muestra igualmente en la siguiente interrupción.');
      } else if (r.ataque === 'dogso' && tactica) {
        tarjeta = AMARILLA;
        d.motivo = 'Conducta antideportiva (ventaja tras evitar una ocasión de gol)';
        d.porque.push('Si se da ventaja en una ocasión manifiesta de gol, el infractor ya no es expulsado: se le amonesta.');
      } else if (r.ataque === 'spa' && grado(base) < 1) {
        tarjeta = null;
        d.motivo = motivo;
        d.porque.push('Con ventaja tras cortar un ataque prometedor, no se muestra la amarilla por ese motivo.');
      }
      if (tarjeta) d.notas.push('La tarjeta se muestra en la siguiente interrupción del juego.');
    }

    d.tarjeta = tarjeta;
    if (tarjeta === ROJA) d.regla = 'Regla 12.3 (expulsión)';
    else if (tarjeta === AMARILLA) d.regla = 'Regla 12.3 (amonestación)';
    else d.regla = tiro === 'directo' ? 'Regla 12.1 (tiro libre directo)' : 'Regla 12.2 (tiro libre indirecto)';
    return d;
  }

  const api = { PREGUNTAS, INTENSIDAD, DUDAS, siguiente, limpiar, respondidas, decidir, esInfraccion };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Reglamento = api;
})(typeof window !== 'undefined' ? window : globalThis);
