const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errores = [];
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  await p.goto('' + (process.env.URL || 'http://localhost:8000') + '/index.html');
  await p.setInputFiles('#archivo', process.argv[2]);
  const t0 = Date.now();
  let ultimo = '';
  for (;;) {
    await p.waitForTimeout(5000);
    const est = await p.textContent('#estado');
    if (est !== ultimo) { console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', est.slice(0, 140)); ultimo = est; }
    if (/terminado|detenido|No se pudo|no puede/.test(est)) break;
    if (Date.now() - t0 > 900000) break;
  }
  const r = await p.evaluate(() => ({ n: estadoArbitro.frames.length, ev: estadoArbitro.eventos.map((e) => [e.t, e.tipo, e.puntos]), pit: estadoArbitro.pitidos, info: estadoArbitro.info }));
  console.log(JSON.stringify(r));
  if (process.argv[3]) require('fs').writeFileSync(process.argv[3], JSON.stringify(await p.evaluate(() => ({ info: estadoArbitro.info, frames: estadoArbitro.frames.map(({ ids, corte, ...f }) => f), pitidos: estadoArbitro.pitidos }))));
  await p.screenshot({ path: 'captura.png' });
  console.log('errores', errores);
  await b.close();
})();
