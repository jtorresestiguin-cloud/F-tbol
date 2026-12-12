import numpy as np
from scipy.optimize import least_squares
from camara import proyectar
Q = np.load('params_camara.npy')
p361 = np.load('cam361.npy')
m = np.load('mask361.npy'); ys, xs = np.nonzero(m)
a = (1000 - 575) / (1900 - 330)
sel = np.abs(ys - (575 + a * (xs - 330))) < 25
lin = np.stack([xs[sel], ys[sel]], 1)[::60].astype(float)
selc = (xs > 1700) & (ys < 720) & (ys > 600)
arco = np.stack([xs[selc], ys[selc]], 1)[::20].astype(float)
ten = np.array([[1600,597],[1700,612],[1800,630],[1895,655],[1800,695],[1700,712],[1600,722],[1400,740],[1200,752],[1100,754],[100,583],[600,576],[1000,575],[1300,580]], float)
exact = np.array([[325,576],[990,756]], float)
t = np.linspace(0, 2*np.pi, 240); circ = np.stack([9.15*np.cos(t), 9.15*np.sin(t)], 1)
medio = np.stack([np.zeros(200), np.linspace(-34, 34, 200)], 1)
# porterías: (y, z) -> píxel; el poste +3.66 es el más cercano a la cámara
g240 = {(+3.66, 0): (1248, 497), (-3.66, 0): (763, 505), (+3.66, 2.44): (1247, 330), (-3.66, 2.44): (761, 332)}
g616 = {(+3.66, 0): (117, 605), (-3.66, 0): (690, 575), (+3.66, 2.44): (112, 365), (-3.66, 2.44): (688, 360)}
def dmin(p, c): return np.linalg.norm(p[:, None] - c[None], axis=2).min(1)
def res(z):
    cx, cy, h, L = z[:4]
    qs = z[4:].reshape(3, 4)
    p = [np.r_[cx, cy, h, q] for q in qs]
    r = []
    c, zc = proyectar(p[0], circ); c = c[zc > 0]
    l, zl = proyectar(p[0], medio); l = l[zl > 0]
    qq, _ = proyectar(p[0], np.array([[0, -9.15], [0, 9.15]]))
    r += [dmin(lin, l) / 3, dmin(arco, c) / 2, dmin(ten, c), (qq - exact).ravel()]
    for pk, g, sx in ((p[1], g240, -1), (p[2], g616, +1)):
        pts = np.array([[sx * L / 2, y if sx > 0 else -y, zz] for (y, zz) in g])
        # en la portería de -x el poste cercano a la cámara también tiene y>0
        pts = np.array([[sx * L / 2, y, zz] for (y, zz) in g])
        o = np.array(list(g.values()), float)
        q, _ = proyectar(pk, pts)
        r.append((q - o).ravel() * 1.5)
    # el seguimiento conoce bien los giros relativos: prior débil
    for k, idx in ((1, 239), (2, 615)):
        r.append(np.array([(qs[k][0] - qs[0][0]) - (Q[idx][3] - Q[360][3])]) * 300)
    r.append(qs[:, 2] * 100)
    return np.concatenate(r)
z0 = np.r_[p361[:3], 100, p361[3:], Q[239][3:], Q[615][3:]]
lo = np.r_[-40, 30, 0.8, 85, np.tile([-3, -0.2, -0.3, 1500], 3)]
hi = np.r_[40, 80, 15, 120, np.tile([3, 0.6, 0.3, 15000], 3)]
best = None
for L0 in (90, 100, 110):
    for cy0 in (32, 40, 50):
        z = z0.copy(); z[3] = L0; z[1] = cy0
        s = least_squares(res, np.clip(z, lo + 1e-3, hi - 1e-3), bounds=(lo, hi), loss='soft_l1', f_scale=4, max_nfev=600)
        if best is None or s.cost < best.cost: best = s
z = best.x
print('coste', round(best.cost, 1), 'camara', np.round(z[:3], 2), 'largo', round(z[3], 1))
print(np.round(z[4:].reshape(3, 4), 4))
r = res(z); print('residuo porterías px', np.round(r[-14:-2] / 1.5, 1) if False else '')
np.save('conjunta.npy', z)
