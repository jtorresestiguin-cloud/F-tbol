"""pistas.json + cámara -> datos/video.js para la página."""
import json, numpy as np
T = json.load(open('pistas.json'))
P = np.load('camara_final.npy')
N = T['n']
COD = {'celeste': 'c', 'marino': 'm', 'portero_celeste': 'pc', 'portero_marino': 'pm', 'arbitro': 'r'}
fot = [{'p': [], 'b': T['fotogramas'][i]['b']} for i in range(N)]
for j in T['jugadores']:
    for k, (x, y, vx, vy, vis) in enumerate(j['xy']):
        i = j['desde'] + k
        if i >= N:
            break
        c = j['cajas'].get(str(i)) or j['cajas'].get(i)
        extra = [round((c[0] + c[2]) / 2), round(c[1])] if (vis and c) else []
        fot[i]['p'].append([j['id'], COD[j['eq']], x, y, vx, vy, vis] + extra)
# balón: rellenar huecos cortos (hasta 0,8 s) por interpolación
bs = [f['b'] for f in fot]
idx = [i for i, b in enumerate(bs) if b]
for a, b in zip(idx, idx[1:]):
    if 1 < b - a <= 8:
        for i in range(a + 1, b):
            w = (i - a) / (b - a)
            fot[i]['b'] = [round(bs[a][0] + w * (bs[b][0] - bs[a][0]), 2), round(bs[a][1] + w * (bs[b][1] - bs[a][1]), 2)]
            fot[i]['bi'] = 1
datos = {
    'video': 'video/partido.mp4', 'w': 1920, 'h': 1080, 'hz': 10, 'n': N, 'duracion': 61.6,
    'campo': {'largo': 90, 'ancho': 66},
    'camaraPos': [round(float(v), 3) for v in P[0][:3]],
    'camara': [[round(float(v), 5) for v in r[3:]] for r in P[:N]],
    'ataca': {'m': 1, 'c': -1},
    'equipos': {'c': 'Celeste', 'm': 'Azul marino'},
    'fotogramas': fot,
    'creditos': {
        'autor': 'PantheraLeo1359531', 'licencia': 'CC BY-SA 4.0',
        'url': 'https://commons.wikimedia.org/wiki/File:2026-10-24_2160p120_Fu%C3%9Fballmatch_1._FC_Hofer_Filmtage_vs._Hofer_Filmwelt_a7RVI_C0108FIX.webm',
        'licenciaUrl': 'https://creativecommons.org/licenses/by-sa/4.0/deed.es',
    },
}
txt = json.dumps(datos, ensure_ascii=False, separators=(',', ':'))
open(__import__('os').path.join(__import__('os').path.dirname(__file__), '..', '..', 'datos', 'video.js'), 'w').write('// Generado por herramientas/video/exportar_web.py\nwindow.VIDEO = ' + txt + ';\n')
print(len(txt) / 1e6, 'MB')
print('jugadores por fotograma (visibles):', [sum(1 for p in f['p'] if p[6]) for f in fot[::40]])
print('balón detectado en', sum(1 for f in fot if f['b']), 'de', N)
