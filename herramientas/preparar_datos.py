"""
Prepara las jugadas para el analizador táctico.

Lee los datos abiertos de Metrica Sports (partidos de ejemplo 1 y 2:
seguimiento a 25 Hz + eventos) y genera datos/jugadas.js con todas las
jugadas que terminan en tiro:

  * 12 segundos antes del tiro y 1,6 segundos después.
  * Muestreo a 10 Hz (suficiente para ver y analizar, y el archivo pesa poco).
  * Coordenadas en metros con el centro del campo en (0, 0).
  * La jugada se gira si hace falta para que el equipo atacante ataque
    SIEMPRE hacia la derecha (portería en x = +52,5).
  * Velocidades suavizadas calculadas con los 25 Hz originales.

Uso:
    python3 herramientas/preparar_datos.py RUTA/A/metrica-sample-data/data

Datos: Metrica Sports, https://github.com/metrica-sports/sample-data
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

LARGO, ANCHO = 105.0, 68.0
FPS = 25
ANTES_S, DESPUES_S = 12.0, 1.6


def leer_seguimiento(ruta):
    """Devuelve DataFrame con columnas Period, Frame, Time, <id>_x, <id>_y, ball_x, ball_y."""
    cab = pd.read_csv(ruta, nrows=3, header=None)
    equipo = cab.iloc[0, 3]
    nombres = cab.iloc[2].tolist()
    cols = ["Period", "Frame", "Time"]
    i = 3
    while i < len(nombres):
        n = nombres[i]
        if isinstance(n, str) and n.startswith("Player"):
            pid = ("H" if equipo == "Home" else "A") + n.replace("Player", "")
            cols += [pid + "_x", pid + "_y"]
        elif n == "Ball":
            cols += ["ball_x", "ball_y"]
        i += 2
    df = pd.read_csv(ruta, skiprows=3, header=None)
    df.columns = cols[: df.shape[1]]
    return df


def a_metros(df):
    for c in df.columns:
        if c.endswith("_x"):
            df[c] = (df[c] - 0.5) * LARGO
        elif c.endswith("_y"):
            df[c] = (df[c] - 0.5) * ANCHO
    return df


def velocidades(df, ids):
    """Velocidad con media móvil de 7 fotogramas (0,28 s) y tope a 12 m/s."""
    vel = {}
    for pid in ids:
        for eje in "xy":
            s = df[f"{pid}_{eje}"]
            v = s.diff() * FPS
            v = v.rolling(7, center=True, min_periods=1).mean()
            vel[f"{pid}_v{eje}"] = v
    v = pd.DataFrame(vel, index=df.index)
    for pid in ids:
        rap = np.hypot(v[f"{pid}_vx"], v[f"{pid}_vy"])
        factor = np.where(rap > 12, 12 / rap, 1.0)
        v[f"{pid}_vx"] *= factor
        v[f"{pid}_vy"] *= factor
    return v


def sentido_ataque(df, ids_equipo, periodo):
    """+1 si el equipo ataca hacia x positivo en ese periodo."""
    sub = df[df.Period == periodo]
    xs = sub[[f"{p}_x" for p in ids_equipo]].mean().mean()
    return 1 if xs < 0 else -1


def procesar_partido(carpeta, n_partido):
    base = Path(carpeta) / f"Sample_Game_{n_partido}"
    casa = a_metros(leer_seguimiento(base / f"Sample_Game_{n_partido}_RawTrackingData_Home_Team.csv"))
    fuera = a_metros(leer_seguimiento(base / f"Sample_Game_{n_partido}_RawTrackingData_Away_Team.csv"))
    fuera = fuera.drop(columns=["Period", "Frame", "Time", "ball_x", "ball_y"])
    df = pd.concat([casa, fuera], axis=1)
    ids = sorted({c[:-2] for c in df.columns if c.endswith("_x") and c != "ball_x"},
                 key=lambda s: (s[0] != "H", int(s[1:])))
    vel = velocidades(df, ids)

    ev = pd.read_csv(base / f"Sample_Game_{n_partido}_RawEventsData.csv")
    for c in ["Start X", "End X"]:
        ev[c] = (ev[c] - 0.5) * LARGO
    for c in ["Start Y", "End Y"]:
        ev[c] = (ev[c] - 0.5) * ANCHO

    ids_h = [p for p in ids if p[0] == "H"]
    ids_a = [p for p in ids if p[0] == "A"]
    sentido = {(e, per): sentido_ataque(df, ids_h if e == "Home" else ids_a, per)
               for e in ("Home", "Away") for per in (1, 2)}

    # Ventanas alrededor de cada tiro; se fusionan si se solapan (rechaces).
    tiros = ev[ev.Type == "SHOT"].sort_values("Start Frame")
    ventanas = []
    for _, t in tiros.iterrows():
        ini = int(t["Start Frame"] - ANTES_S * FPS)
        fin = int(t["Start Frame"] + DESPUES_S * FPS)
        if ventanas and ventanas[-1]["equipo"] == t.Team and ini <= ventanas[-1]["fin"]:
            ventanas[-1]["fin"] = fin
            ventanas[-1]["tiros"].append(t)
        else:
            ventanas.append({"ini": ini, "fin": fin, "equipo": t.Team,
                             "periodo": int(t.Period), "tiros": [t]})

    jugadas = []
    idx = df.set_index("Frame")
    vidx = vel.set_index(df.Frame)
    for w in ventanas:
        per = w["periodo"]
        frames_periodo = df.Frame[df.Period == per]
        ini = max(w["ini"], int(frames_periodo.min()))
        fin = min(w["fin"], int(frames_periodo.max()))
        frames = list(range(ini, fin + 1, PASO_REAL))
        s = sentido[(w["equipo"], per)]          # girar para atacar a la derecha
        atac = "H" if w["equipo"] == "Home" else "A"

        presentes = [p for p in ids if idx.loc[frames, f"{p}_x"].notna().mean() > 0.5]
        jugadores = [{"id": p, "eq": "at" if p[0] == atac else "de",
                      "dorsal": int(p[1:]),
                      "portero": p in ("H11", "A25")} for p in presentes]

        fot = []
        for f in frames:
            fila = idx.loc[f]
            vf = vidx.loc[f]
            pos = []
            for p in presentes:
                x, y = fila[f"{p}_x"], fila[f"{p}_y"]
                if np.isnan(x):
                    pos.append(None)
                    continue
                vx, vy = vf[f"{p}_vx"], vf[f"{p}_vy"]
                vx = 0.0 if np.isnan(vx) else vx
                vy = 0.0 if np.isnan(vy) else vy
                pos.append([round(s * x, 1), round(s * y, 1), round(s * vx, 1), round(s * vy, 1)])
            bx, by = fila["ball_x"], fila["ball_y"]
            balon = None if np.isnan(bx) else [round(s * bx, 1), round(s * by, 1)]
            fot.append({"t": round(float(fila["Time"]), 2), "p": pos, "b": balon})

        # Eventos dentro de la ventana (para saber qué decidió el jugador)
        sub = ev[(ev["Start Frame"] >= ini) & (ev["Start Frame"] <= fin)]
        eventos = []
        for _, e in sub.iterrows():
            def pid(v):
                if not isinstance(v, str):
                    return None
                return ("H" if e.Team == "Home" else "A") + v.replace("Player", "")
            def coord(x, y):
                return None if np.isnan(x) else [round(s * x, 1), round(s * y, 1)]
            eventos.append({
                "i": round((e["Start Frame"] - ini) / PASO_REAL, 2),
                "f": round((e["End Frame"] - ini) / PASO_REAL, 2) if e["End Frame"] > 0 else None,
                "eq": "at" if e.Team == w["equipo"] else "de",
                "tipo": e.Type, "sub": e.Subtype if isinstance(e.Subtype, str) else "",
                "de": pid(e.From), "a": pid(e.To),
                "ini": coord(e["Start X"], e["Start Y"]), "fin": coord(e["End X"], e["End Y"]),
            })

        goles = sum("GOAL" in str(t.Subtype) for t in w["tiros"])
        t0 = w["tiros"][0]
        minuto = int(t0["Start Time [s]"] // 60) + 1
        jugadas.append({
            "id": f"p{n_partido}-{int(t0['Start Frame'])}",
            "partido": n_partido,
            "periodo": per,
            "minuto": minuto,
            "equipo": "Local" if w["equipo"] == "Home" else "Visitante",
            "resultado": "Gol" if goles else ("Parada" if any("SAVED" in str(t.Subtype) for t in w["tiros"])
                                             else ("Bloqueado" if any("BLOCKED" in str(t.Subtype) for t in w["tiros"])
                                                   else "Fuera")),
            "tiros": len(w["tiros"]),
            "hz": FPS / PASO_REAL,
            "jugadores": jugadores,
            "fotogramas": fot,
            "eventos": eventos,
        })
    return jugadas


PASO_REAL = 3   # 25 / 3 ≈ 8,3 Hz


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    carpeta = sys.argv[1]
    todas = []
    for n in (1, 2):
        js = procesar_partido(carpeta, n)
        print(f"Partido {n}: {len(js)} jugadas")
        todas += js
    salida = Path(__file__).resolve().parent.parent / "datos" / "jugadas.js"
    texto = json.dumps(todas, ensure_ascii=False, separators=(",", ":"))
    salida.write_text("// Generado por herramientas/preparar_datos.py — Datos: Metrica Sports (sample data)\n"
                      "window.JUGADAS = " + texto + ";\n", encoding="utf-8")
    print(f"Escrito {salida} ({len(texto) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
