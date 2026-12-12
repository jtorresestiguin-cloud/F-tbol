import numpy as np, cv2
from scipy.optimize import least_squares
from camara import proyectar, homografia
m = np.load('mask361.npy')
ys, xs = np.nonzero(m)
# píxeles de la línea de medio campo: cerca de la recta aproximada
a = (1000 - 575) / (1900 - 330)
sel = np.abs(ys - (575 + a * (xs - 330))) < 25
lin = np.stack([xs[sel], ys[sel]], 1)[::60].astype(float)
# arco derecho del círculo (máscara)
selc = (xs > 1700) & (ys < 720) & (ys > 600)
arco = np.stack([xs[selc], ys[selc]], 1)[::20].astype(float)
# puntos leídos a ojo de los arcos tenues
tenues = np.array([[1600,597],[1700,612],[1800,630],[1895,655],[1800,695],[1700,712],[1600,722],[1400,740],[1200,752],[1100,754],[100,583],[600,576],[1000,575],[1300,580]], float)
exactos = np.array([[325,576],[990,756]], float)
R9 = 9.15
circ = np.stack([R9 * np.cos(np.linspace(0, 2 * np.pi, 240)), R9 * np.sin(np.linspace(0, 2 * np.pi, 240))], 1)
medio = np.stack([np.zeros(200), np.linspace(-34, 34, 200)], 1)

def dist_a_curva(pts, curva):
    d = np.linalg.norm(pts[:, None, :] - curva[None], axis=2)
    return d.min(1)

def res(p):
    c, zc = proyectar(p, circ)
    c = c[zc > 0]
    l, zl = proyectar(p, medio)
    l = l[zl > 0]
    q, _ = proyectar(p, np.array([[0, -9.15], [0, 9.15]]))
    r = [dist_a_curva(lin, l) / 3, dist_a_curva(arco, c) / 2, dist_a_curva(tenues, c), (q - exactos).ravel()]
    # el círculo no debe salirse mucho a la derecha de 1898
    r.append(np.array([(c[:, 0].max() - 1898) / 2]))
    r.append(np.array([p[5] * 50]))
    return np.concatenate(r)

best = None
import itertools
for cx0, cy0, f0, h0 in itertools.product((-30, -12, 5, 20), (38, 50), (3000, 7000), (3,)):
        if True:
            yaw0 = np.arctan2(-cx0, cy0)
            p0 = [cx0, cy0, h0, yaw0, np.arctan2(h0, np.hypot(cx0, cy0)), 0, f0]
            try:
                lo=[-60,30,0.8,-1.5,0.0,-0.25,800]; hi=[60,90,20,1.5,0.7,0.25,20000]
                p0=np.clip(p0,np.array(lo)+1e-3,np.array(hi)-1e-3)
                s = least_squares(res, p0, bounds=(lo,hi), loss='soft_l1', f_scale=5, max_nfev=400)
            except Exception:
                continue
            if best is None or s.cost < best.cost:
                best = s
p = best.x
print('coste', best.cost, 'params', np.round(p, 3))
np.save('cam361.npy', p)
# dibujo de comprobación
im = cv2.imread('frames/0361.jpg')
def dib(P, col):
    q, z = proyectar(p, P)
    q = q[z > 0].astype(int)
    cv2.polylines(im, [q.reshape(-1, 1, 2)], False, col, 2)
dib(circ, (0, 0, 255)); dib(medio, (0, 0, 255))
for y in (-32, 32, -34, 34):
    dib(np.stack([np.linspace(-50, 50, 200), np.full(200, y)], 1), (0, 255, 255) if abs(y) == 34 else (255, 0, 255))
for x, y in tenues: cv2.circle(im, (int(x), int(y)), 6, (255, 255, 0), 2)
cv2.imwrite('calib361.jpg', cv2.resize(im, (1280, 720)))
