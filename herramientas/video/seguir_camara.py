"""Sigue la rotación y el zoom de la cámara (posición fija) desde un fotograma calibrado.

Como la cámara no se desplaza (solo gira y hace zoom), dos fotogramas cualesquiera
están relacionados por una homografía de rotación. Se emparejan puntos del fondo
(SIFT) y se ajustan yaw, pitch, roll y focal de cada fotograma.
"""
import numpy as np, cv2, glob, json, os
from scipy.optimize import least_squares
from camara import rot, W, H

fs = sorted(glob.glob('frames/*.jpg'))
N = len(fs)
REF = 360  # índice del fotograma 361 (calibrado)
p_ref = np.load('cam361.npy')
ESC = 0.5
sift = cv2.SIFT_create(nfeatures=2500)
bf = cv2.BFMatcher()
dets = json.load(open('detecciones.json')) if os.path.exists('detecciones.json') else None


def K(f):
    return np.array([[f, 0, W / 2], [0, f, H / 2], [0, 0, 1]])


def rayos(q, u):
    """q = (yaw, pitch, roll, f) -> direcciones en el mundo de los píxeles u."""
    R = rot(q[0], q[1], q[2])
    uh = np.hstack([u, np.ones((len(u), 1))])
    return (R.T @ (np.linalg.inv(K(q[3])) @ uh.T)).T


def a_pixel(q, d):
    R = rot(q[0], q[1], q[2])
    c = d @ R.T
    return np.stack([W / 2 + q[3] * c[:, 0] / c[:, 2], H / 2 + q[3] * c[:, 1] / c[:, 2]], 1)


cache = {}


def feats(i):
    if i not in cache:
        g = cv2.cvtColor(cv2.resize(cv2.imread(fs[i]), None, fx=ESC, fy=ESC), cv2.COLOR_BGR2GRAY)
        mask = np.full(g.shape, 255, np.uint8)
        mask[-int(40 * ESC):] = 0
        if dets:
            for x1, y1, x2, y2, *_ in dets[i]['p']:
                cv2.rectangle(mask, (int(x1 * ESC) - 4, int(y1 * ESC) - 4), (int(x2 * ESC) + 4, int(y2 * ESC) + 4), 0, -1)
        k, d = sift.detectAndCompute(g, mask)
        cache[i] = (np.array([kp.pt for kp in k]) / ESC, d)
        if len(cache) > 6:
            cache.pop(next(iter(cache)))
    return cache[i]


def paso(i, j, qi):
    ki, di = feats(i)
    kj, dj = feats(j)
    m = bf.knnMatch(di, dj, k=2)
    buenos = [a for a, b in m if a.distance < 0.75 * b.distance]
    ui = ki[[b.queryIdx for b in buenos]]
    uj = kj[[b.trainIdx for b in buenos]]
    _, ok = cv2.findHomography(ui, uj, cv2.RANSAC, 3.0)
    ok = ok.ravel().astype(bool)
    ui, uj = ui[ok], uj[ok]
    d = rayos(qi, ui)
    s = least_squares(lambda q: (a_pixel(q, d) - uj).ravel(), qi, loss='huber', f_scale=2.0,
                      x_scale=[0.01, 0.01, 0.01, 50])
    err = float(np.median(np.abs(a_pixel(s.x, d) - uj)))
    return s.x, int(len(ui)), err


q = [None] * N
q[REF] = p_ref[3:].copy()
info = [None] * N
for rango in (range(REF + 1, N), range(REF - 1, -1, -1)):
    cache.clear()
    for j in rango:
        i = j - 1 if j > REF else j + 1
        q[j], n, e = paso(i, j, q[i])
        info[j] = (n, e)
        if j % 50 == 0:
            print(j, n, round(e, 2), np.round(q[j], 3), flush=True)
params = np.array([np.r_[p_ref[:3], x] for x in q])
np.save('params_camara.npy', params)
json.dump(info, open('info_camara.json', 'w'))
print('fin')
