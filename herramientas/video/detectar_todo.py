import sys, glob, json, cv2
sys.path.insert(0, __import__('os').path.dirname(__file__))
from detector import Detector
d = Detector('../modelos/yolox_s.onnx')
fs = sorted(glob.glob('frames/*.jpg'))
out = []
for i, f in enumerate(fs):
    P, B = d.detectar(cv2.imread(f))
    out.append({'p': [[round(float(v), 1) for v in r] for r in P], 'b': [[round(float(v), 1) for v in r] for r in B]})
    if i % 100 == 0: print(i, flush=True)
json.dump(out, open('detecciones.json', 'w'))
print('fin')
