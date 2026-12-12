import numpy as np, cv2, sys
from camara import proyectar
P = np.load(sys.argv[1] if len(sys.argv) > 1 else 'params_camara.npy')
L, A = float(sys.argv[2]), float(sys.argv[3])
def lineas():
    l = []
    hl, ha = L / 2, A / 2
    l += [np.array([[-hl, -ha], [hl, -ha]]), np.array([[-hl, ha], [hl, ha]]), np.array([[-hl, -ha], [-hl, ha]]), np.array([[hl, -ha], [hl, ha]]), np.array([[0, -ha], [0, ha]])]
    t = np.linspace(0, 2 * np.pi, 120); l.append(np.stack([9.15 * np.cos(t), 9.15 * np.sin(t)], 1))
    for s in (-1, 1):
        l.append(np.array([[s * hl, -20.16], [s * (hl - 16.5), -20.16], [s * (hl - 16.5), 20.16], [s * hl, 20.16]]))
        l.append(np.array([[s * hl, -9.16], [s * (hl - 5.5), -9.16], [s * (hl - 5.5), 9.16], [s * hl, 9.16]]))
    return l
out = []
for f in [1, 60, 120, 180, 200, 240, 300, 361, 400, 430]:
    im = cv2.imread(f'frames/{f:04d}.jpg'); p = P[f - 1]
    for seg in lineas():
        pts = np.concatenate([np.linspace(seg[k], seg[k + 1], 60) for k in range(len(seg) - 1)])
        q, z = proyectar(p, pts)
        ok = (z > 1) & (np.abs(q[:, 0]) < 5000) & (np.abs(q[:, 1]) < 5000)
        q = q[ok].astype(int)
        if len(q) > 1: cv2.polylines(im, [q.reshape(-1, 1, 2)], False, (0, 0, 255), 3)
    cv2.putText(im, str(f), (20, 60), 0, 2, (0, 0, 255), 4)
    out.append(cv2.resize(im, (640, 360)))
cv2.imwrite('validar.jpg', np.vstack([np.hstack(out[i:i + 2]) for i in range(0, 10, 2)]))
