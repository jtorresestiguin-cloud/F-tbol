"""Une los ejemplos (vídeo + detecciones ya calculadas) en ejemplos/ejemplos.js."""
import json, os
RAIZ = os.path.join(os.path.dirname(__file__), '..', 'ejemplos')
CREDITO = ('Vídeo: «Liga FUTVE Futsal Fem 2026 - Metropolitanos vs Deportivo Lara», La Vinotinto Media, '
           '<a href="https://commons.wikimedia.org/wiki/File:Liga_FUTVE_Futsal_Fem_2026_-_Metropolitanos_vs_Deportivo_Lara.webm">Wikimedia Commons</a>, dominio público.')
EJEMPLOS = json.load(open(os.path.join(RAIZ, 'lista.json')))
out = []
for e in EJEMPLOS:
    datos = json.load(open(os.path.join(RAIZ, e['id'] + '.json')))
    out.append({**e, 'video': f"ejemplos/{e['id']}.mp4", 'poster': f"ejemplos/{e['id']}.jpg", 'creditos': CREDITO, 'datos': datos})
with open(os.path.join(RAIZ, 'ejemplos.js'), 'w') as f:
    f.write('// Generado por herramientas/empaquetar_ejemplos.py\nwindow.EJEMPLOS = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(len(out), 'ejemplos')
