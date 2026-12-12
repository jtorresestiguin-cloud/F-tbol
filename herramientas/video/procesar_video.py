"""Detecciones + cámara -> jugadores con equipo, posición en el campo y velocidad."""
import json, sys
import numpy as np, cv2, glob
from scipy.optimize import linear_sum_assignment
sys.path.insert(0, '.')
from camara import homografia

HZ = 10
fs = sorted(glob.glob('frames/*.jpg'))
D = json.load(open('detecciones.json'))
P = np.load('camara_final.npy')
LARGO, ANCHO = 90.0, 66.0
N = 431  # tramo calibrado (0-43 s)


def equipo(hsv, caja):
    x1, y1, x2, y2 = map(int, caja[:4])
    h, w = y2 - y1, x2 - x1
    t = hsv[max(0, y1 + int(.18 * h)):y1 + int(.5 * h), max(0, x1 + int(.25 * w)):x2 - int(.25 * w)].reshape(-1, 3)
    if len(t) == 0:
        return 'x'
    cesped = (t[:, 0] > 30) & (t[:, 0] < 85) & (t[:, 1] > 60)
    t = t[~cesped]
    if len(t) < 8:
        return 'x'
    H_, S, V = np.median(t, 0)
    amar = np.mean((t[:, 0] >= 18) & (t[:, 0] <= 35) & (t[:, 1] > 110) & (t[:, 2] > 110))
    oscuro = np.mean(t[:, 2] < 70)
    if amar > 0.35:
        return 'amarillo'
    if oscuro > 0.5 and S < 80:
        return 'arbitro'
    if 97 <= H_ <= 107 and V >= 165:
        return 'celeste'
    if 105 <= H_ <= 122 and V < 170 and S >= 90:
        return 'marino'
    return 'x'


def a_campo(Hinv, u):
    uh = np.hstack([u, np.ones((len(u), 1))]) @ Hinv.T
    return uh[:, :2] / uh[:, 2:3]


pistas = []   # cada pista: dict(id, puntos={frame:(x,y)}, votos)
activas = []
sig_id = 0
fot = []
for i in range(N):
    im = cv2.imread(fs[i])
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
    Hm = homografia(P[i])
    Hinv = np.linalg.inv(Hm)
    cajas = [c for c in D[i]['p'] if (c[3] - c[1]) > 25]
    # descartar cuerpos cortados en el borde inferior (espectadores en primer plano)
    cajas = [c for c in cajas if c[3] < 1075 or (c[3] - c[1]) < 400]
    pies = np.array([[(c[0] + c[2]) / 2, c[3]] for c in cajas]) if cajas else np.zeros((0, 2))
    pos = a_campo(Hinv, pies) if len(pies) else np.zeros((0, 2))
    eqs = [equipo(hsv, c) for c in cajas]
    # filtrar puntos fuera del campo (gente en la banda)
    dentro = [k for k in range(len(cajas)) if abs(pos[k, 0]) < LARGO / 2 + 4 and abs(pos[k, 1]) < ANCHO / 2 + 3]
    # asociación con las pistas activas (distancia en el campo)
    vivas = [p for p in activas if i - p['ult'] <= 15]
    if vivas and dentro:
        C = np.zeros((len(vivas), len(dentro)))
        for a, p in enumerate(vivas):
            px, py = p['pred']
            for b, k in enumerate(dentro):
                d = np.hypot(pos[k, 0] - px, pos[k, 1] - py)
                gate = 2.0 + 0.6 * (i - p['ult'])
                pen = 0 if (eqs[k] == 'x' or p['eq'] in ('x', eqs[k])) else 4
                C[a, b] = d + pen if d < gate else 1e6
        fa, fb = linear_sum_assignment(C)
        usadas = set()
        for a, b in zip(fa, fb):
            if C[a, b] >= 1e6:
                continue
            p = vivas[a]; k = dentro[b]
            p['pts'][i] = (pos[k, 0], pos[k, 1], cajas[k][:4])
            p['votos'][eqs[k]] = p['votos'].get(eqs[k], 0) + 1
            p['ult'] = i
            usadas.add(k)
        nuevas = [k for k in dentro if k not in usadas]
    else:
        nuevas = dentro
    for k in nuevas:
        p = {'id': sig_id, 'pts': {i: (pos[k, 0], pos[k, 1], cajas[k][:4])}, 'votos': {eqs[k]: 1}, 'ult': i}
        sig_id += 1
        activas.append(p); pistas.append(p)
    # predicción simple y equipo provisional
    for p in activas:
        ks = sorted(p['pts'])[-4:]
        if len(ks) >= 2:
            (x0, y0, _), (x1, y1, _) = p['pts'][ks[0]], p['pts'][ks[-1]]
            dt = ks[-1] - ks[0]
            vx, vy = (x1 - x0) / dt, (y1 - y0) / dt
            p['pred'] = (x1 + vx * (i + 1 - ks[-1]), y1 + vy * (i + 1 - ks[-1]))
        else:
            x1, y1, _ = p['pts'][ks[-1]]
            p['pred'] = (x1, y1)
        v = {e: n for e, n in p['votos'].items() if e != 'x'}
        p['eq'] = max(v, key=v.get) if v else 'x'
    activas = [p for p in activas if i - p['ult'] <= 15]

    # balón: centro inferior de la caja de mayor confianza
    b = sorted(D[i]['b'], key=lambda r: -r[4])
    if b:
        u = np.array([[(b[0][0] + b[0][2]) / 2, b[0][3]]])
        bp = a_campo(Hinv, u)[0]
        fot.append({'b': [round(float(bp[0]), 2), round(float(bp[1]), 2)], 'bpx': [round((b[0][0] + b[0][2]) / 2), round(b[0][3])]})
    else:
        fot.append({'b': None, 'bpx': None})
    if i % 100 == 0:
        print(i, len(cajas), 'pistas activas', len(activas), flush=True)

# limpiar pistas cortas y fijar equipo por mayoría
salida = []
for p in pistas:
    if len(p['pts']) < 5:
        continue
    v = {e: n for e, n in p['votos'].items() if e != 'x'}
    if not v:
        continue
    eq = max(v, key=v.get)
    xm = np.mean([q[0] for q in p['pts'].values()])
    if eq in ('amarillo', 'arbitro'):
        # amarillo junto a la portería de +x = portero celeste; negro junto a la de -x = portero marino
        if eq == 'amarillo' and xm > LARGO / 2 - 16:
            eq = 'portero_celeste'
        elif eq == 'arbitro' and xm < -LARGO / 2 + 16:
            eq = 'portero_marino'
        else:
            eq = 'arbitro'
    salida.append((p, eq))
print('pistas útiles', len(salida), {e: sum(1 for _, x in salida if x == e) for e in ('celeste', 'marino', 'portero_celeste', 'portero_marino', 'arbitro')})

# posiciones suavizadas y velocidades
def suavizar(arr, k=5):
    out = arr.copy()
    for d in range(arr.shape[1]):
        s = np.convolve(np.pad(arr[:, d], (k // 2, k // 2), mode='edge'), np.ones(k) / k, mode='valid')
        out[:, d] = s
    return out

jug = []
for idx, (p, eq) in enumerate(salida):
    ks = sorted(p['pts'])
    a, b = ks[0], ks[-1]
    marcos = np.arange(a, b + 1)
    xs = np.interp(marcos, ks, [p['pts'][k][0] for k in ks])
    ys = np.interp(marcos, ks, [p['pts'][k][1] for k in ks])
    xy = suavizar(np.stack([xs, ys], 1), 5)
    v = np.gradient(xy, axis=0) * HZ
    v = np.stack([suavizar(v[:, :1], 5)[:, 0], suavizar(v[:, 1:], 5)[:, 0]], 1)
    rap = np.hypot(v[:, 0], v[:, 1])
    v[rap > 9] *= (9 / rap[rap > 9])[:, None]
    jug.append({'id': idx, 'eq': eq, 'desde': int(a), 'hasta': int(b),
                'xy': [[round(float(x), 2), round(float(y), 2), round(float(vx), 2), round(float(vy), 2),
                        1 if (a + k) in p['pts'] else 0] for k, ((x, y), (vx, vy)) in enumerate(zip(xy, v))],
                'cajas': {int(k): [round(float(c)) for c in p['pts'][k][2]] for k in ks}})

json.dump({'hz': HZ, 'n': N, 'camara': [[round(float(x), 5) for x in r] for r in P], 'jugadores': jug, 'fotogramas': fot},
          open('pistas.json', 'w'))
print('escrito pistas.json')
