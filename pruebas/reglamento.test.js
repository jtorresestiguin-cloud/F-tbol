// node pruebas/reglamento.test.js
const R = require('../js/reglamento.js');
const assert = require('assert');
let n = 0;
function caso(nombre, r, esperado) {
  // comprueba que el flujo pide exactamente estas preguntas
  const limpio = R.limpiar(r);
  assert.deepStrictEqual(limpio, r, `${nombre}: respuestas sobrantes o inválidas -> ${JSON.stringify(limpio)}`);
  assert.strictEqual(R.siguiente(r), null, `${nombre}: falta responder ${R.siguiente(r) && R.siguiente(r).id}`);
  const d = R.decidir(r);
  for (const [k, v] of Object.entries(esperado)) {
    if (k === 'reanudacion') assert.ok(d.reanudacion.startsWith(v), `${nombre}: reanudación "${d.reanudacion}"`);
    else if (k === 'motivo') assert.ok(d.motivo.includes(v), `${nombre}: motivo "${d.motivo}"`);
    else assert.strictEqual(d[k], v, `${nombre}: ${k}=${d[k]} (esperado ${v})`);
  }
  n++;
}
const base = { balon: 'si', contacto: 'si' };
caso('entrada legal', { ...base, accion: 'entrada', intensidad: 'legal' }, { falta: false, tarjeta: null, reanudacion: 'Sigue' });
caso('imprudente medio campo', { ...base, accion: 'entrada', intensidad: 'imprudente', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { falta: true, tarjeta: null, reanudacion: 'Tiro libre directo' });
caso('temeraria', { ...base, accion: 'zancadilla', intensidad: 'temeraria', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { tarjeta: 'amarilla' });
caso('juego brusco grave', { ...base, accion: 'entrada', intensidad: 'excesiva', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { tarjeta: 'roja', motivo: 'Juego brusco grave' });
caso('codazo', { ...base, accion: 'brazo', intensidad: 'excesiva', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { tarjeta: 'roja', motivo: 'Conducta violenta' });
caso('penalti imprudente', { ...base, accion: 'entrada', intensidad: 'imprudente', zona: 'area', ataque: 'nada', ventaja: 'no' }, { reanudacion: 'Penalti', tarjeta: null });
caso('DOGSO fuera', { ...base, accion: 'zancadilla', intensidad: 'imprudente', zona: 'fuera', ataque: 'dogso', ventaja: 'no' }, { tarjeta: 'roja' });
caso('DOGSO área disputando', { ...base, accion: 'entrada', intensidad: 'imprudente', zona: 'area', ataque: 'dogso', disputa: 'si', ventaja: 'no' }, { reanudacion: 'Penalti', tarjeta: 'amarilla' });
caso('DOGSO área sin disputa', { ...base, accion: 'entrada', intensidad: 'imprudente', zona: 'area', ataque: 'dogso', disputa: 'no', ventaja: 'no' }, { tarjeta: 'roja' });
caso('DOGSO área agarrón', { ...base, accion: 'agarron', agarre: 'falta', zona: 'area', ataque: 'dogso', ventaja: 'no' }, { reanudacion: 'Penalti', tarjeta: 'roja' });
caso('SPA', { ...base, accion: 'agarron', agarre: 'falta', zona: 'fuera', ataque: 'spa', ventaja: 'no' }, { tarjeta: 'amarilla', motivo: 'ataque prometedor' });
caso('SPA área disputando', { ...base, accion: 'entrada', intensidad: 'imprudente', zona: 'area', ataque: 'spa', disputa: 'si', ventaja: 'no' }, { reanudacion: 'Penalti', tarjeta: null });
caso('SPA con ventaja', { ...base, accion: 'agarron', agarre: 'falta', zona: 'fuera', ataque: 'spa', ventaja: 'si' }, { tarjeta: null, reanudacion: 'Sigue' });
caso('DOGSO con ventaja y gol', { ...base, accion: 'zancadilla', intensidad: 'imprudente', zona: 'fuera', ataque: 'dogso', ventaja: 'gol' }, { tarjeta: 'amarilla', reanudacion: 'Gol' });
caso('agarrón leve', { ...base, accion: 'agarron', agarre: 'leve' }, { falta: false });
caso('simulación', { balon: 'si', contacto: 'nada', simulacion: 'si' }, { tarjeta: 'amarilla', reanudacion: 'Tiro libre indirecto' });
caso('caída fortuita', { balon: 'si', contacto: 'nada', simulacion: 'no' }, { falta: false });
caso('obstrucción', { balon: 'si', contacto: 'obstruccion', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { reanudacion: 'Tiro libre indirecto', tarjeta: null });
caso('obstrucción DOGSO', { balon: 'si', contacto: 'obstruccion', zona: 'fuera', ataque: 'dogso', ventaja: 'no' }, { tarjeta: 'roja' });
caso('juego parado agresión', { balon: 'no', accion: 'golpe', intensidad: 'excesiva' }, { tarjeta: 'roja', motivo: 'Conducta violenta' });
caso('juego parado agarrón temerario', { balon: 'no', accion: 'agarron', intensidad: 'temeraria' }, { tarjeta: 'amarilla' });
caso('intento de zancadilla', { balon: 'si', contacto: 'intento', accion: 'zancadilla', intensidad: 'temeraria', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { tarjeta: 'amarilla', reanudacion: 'Tiro libre directo' });
// imagen no concluyente: se mantiene la decisión del campo
caso('imagen no concluyente', { balon: 'si', contacto: 'nose' }, { falta: false, reanudacion: 'Se mantiene', concluyente: false });
// zona gris: dos decisiones posibles
caso('duda imprudente/temeraria', { ...base, accion: 'entrada', intensidad: 'duda_it', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { falta: true, tarjeta: null, dudosa: true });
assert.strictEqual(R.decidir({ ...base, accion: 'entrada', intensidad: 'duda_it', zona: 'fuera', ataque: 'nada', ventaja: 'no' }).alternativa.tarjeta, 'amarilla');
caso('duda temeraria/excesiva', { ...base, accion: 'entrada', intensidad: 'duda_te', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { tarjeta: 'amarilla', dudosa: true });
assert.strictEqual(R.decidir({ ...base, accion: 'entrada', intensidad: 'duda_te', zona: 'fuera', ataque: 'nada', ventaja: 'no' }).alternativa.tarjeta, 'roja');
caso('duda legal/imprudente', { ...base, accion: 'entrada', intensidad: 'duda_li', zona: 'fuera', ataque: 'nada', ventaja: 'no' }, { falta: false, dudosa: true });
// la duda no importa si las dos lecturas dan lo mismo (DOGSO fuera del área: roja en ambos casos)
caso('duda sin efecto', { ...base, accion: 'zancadilla', intensidad: 'duda_it', zona: 'fuera', ataque: 'dogso', ventaja: 'no' }, { tarjeta: 'roja', dudosa: undefined });
// cambiar una respuesta anterior borra las que dependían de ella
assert.deepStrictEqual(R.limpiar({ balon: 'si', contacto: 'nada', accion: 'entrada', intensidad: 'legal' }), { balon: 'si', contacto: 'nada' });
console.log(`OK: ${n} casos`);
