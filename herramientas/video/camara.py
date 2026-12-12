import numpy as np
W, H = 1920, 1080

def rot(yaw, pitch, roll):
    # cámara mira por +z_c; mundo: x largo, y ancho (hacia la cámara positivo), z arriba
    cy, sy = np.cos(yaw), np.sin(yaw)
    cp, sp = np.cos(pitch), np.sin(pitch)
    cr, sr = np.cos(roll), np.sin(roll)
    # dirección de vista en el plano: yaw medido desde -y (mirando al campo desde la banda cercana)
    fwd = np.array([sy * cp, -cy * cp, -sp])
    right = np.cross(fwd, [0.0, 0.0, 1.0])
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    # roll
    r2 = cr * right + sr * up
    u2 = -sr * right + cr * up
    return np.stack([r2, -u2, fwd])  # filas: x_c (derecha), y_c (abajo), z_c (frente)

def proyectar(p, P):
    cx, cy_, h, yaw, pitch, roll, f = p
    R = rot(yaw, pitch, roll)
    X = np.atleast_2d(P).astype(float)
    if X.shape[1] == 2:
        X = np.hstack([X, np.zeros((len(X), 1))])
    c = (X - np.array([cx, cy_, h])) @ R.T
    z = c[:, 2]
    return np.stack([W / 2 + f * c[:, 0] / z, H / 2 + f * c[:, 1] / z], 1), z

def homografia(p):
    """Matriz 3x3 campo(x,y,1) -> imagen."""
    cx, cy_, h, yaw, pitch, roll, f = p
    R = rot(yaw, pitch, roll)
    K = np.array([[f, 0, W / 2], [0, f, H / 2], [0, 0, 1]])
    t = -R @ np.array([cx, cy_, h])
    Hm = K @ np.column_stack([R[:, 0], R[:, 1], t])
    return Hm / Hm[2, 2]
