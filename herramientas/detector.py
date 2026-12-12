"""Detector de personas y balón con YOLOX (Apache-2.0) en ONNX."""
import cv2
import numpy as np
import onnxruntime as ort


class Detector:
    def __init__(self, ruta_modelo, tam=640):
        self.ses = ort.InferenceSession(ruta_modelo, providers=["CPUExecutionProvider"])
        self.entrada = self.ses.get_inputs()[0].name
        self.tam = tam
        # rejilla de anclas de YOLOX
        rejillas, pasos = [], []
        for s in (8, 16, 32):
            n = tam // s
            xv, yv = np.meshgrid(np.arange(n), np.arange(n))
            rejillas.append(np.stack((xv, yv), 2).reshape(-1, 2))
            pasos.append(np.full((n * n, 1), s))
        self.rejilla = np.concatenate(rejillas)
        self.paso = np.concatenate(pasos)

    def _inferir(self, img):
        h, w = img.shape[:2]
        r = min(self.tam / h, self.tam / w)
        lienzo = np.full((self.tam, self.tam, 3), 114, np.uint8)
        lienzo[: int(h * r), : int(w * r)] = cv2.resize(img, (int(w * r), int(h * r)))
        x = lienzo.transpose(2, 0, 1)[None].astype(np.float32)
        out = self.ses.run(None, {self.entrada: x})[0][0]
        out[:, :2] = (out[:, :2] + self.rejilla) * self.paso
        out[:, 2:4] = np.exp(out[:, 2:4]) * self.paso
        cajas = np.empty((len(out), 4), np.float32)
        cajas[:, 0] = (out[:, 0] - out[:, 2] / 2) / r
        cajas[:, 1] = (out[:, 1] - out[:, 3] / 2) / r
        cajas[:, 2] = (out[:, 0] + out[:, 2] / 2) / r
        cajas[:, 3] = (out[:, 1] + out[:, 3] / 2) / r
        obj = out[:, 4]
        return cajas, obj[:, None] * out[:, 5:]

    def detectar(self, img, umbral_persona=0.3, umbral_balon=0.15, mosaico=True):
        """Devuelve (personas[N,5], balones[M,5]) con x1,y1,x2,y2,score en píxeles."""
        trozos = [(0, 0, img)]
        if mosaico:
            # dos mitades solapadas: los jugadores lejanos salen más grandes
            h, w = img.shape[:2]
            m = int(w * 0.55)
            trozos = [(0, 0, img), (0, 0, img[:, :m]), (w - m, 0, img[:, w - m:])]
        P, B = [], []
        for ox, oy, t in trozos:
            cajas, sc = self._inferir(t)
            cajas[:, [0, 2]] += ox
            cajas[:, [1, 3]] += oy
            for clase, umbral, lista in ((0, umbral_persona, P), (32, umbral_balon, B)):
                s = sc[:, clase]
                k = s > umbral
                if k.any():
                    lista.append(np.hstack([cajas[k], s[k, None]]))
        def nms(L, iou):
            if not L:
                return np.zeros((0, 5), np.float32)
            a = np.vstack(L)
            idx = cv2.dnn.NMSBoxes(a[:, :4].tolist(), a[:, 4].tolist(), 0.0, iou)
            idx = np.array(idx).reshape(-1)
            a = a[idx]
            # cajas xyxy desde NMSBoxes (que espera xywh): recalcular con xyxy reales
            return a
        def a_xywh(L):
            return [np.hstack([l[:, :2], l[:, 2:4] - l[:, :2], l[:, 4:]]) for l in L]
        P = nms(a_xywh(P), 0.5)
        B = nms(a_xywh(B), 0.3)
        for a in (P, B):
            a[:, 2:4] += a[:, :2]
        return P, B
