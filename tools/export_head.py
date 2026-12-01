"""Exporta una cabeza lineal (W, b, etiquetas) al formato que lee la web.

Uso (desde la raíz del repo), modelo actual M3-Mundo+ (cabeza softmax):
    python tools/export_head.py M3_mundo/cabeza.npz \
        --nombre "M3-Mundo+" --activacion softmax \
        --metricas M3_mundo/metricas.json --umbral M3_mundo/umbral.json \
        --lista-chile D:/Proyectos/BirdSonar/metadata/lista_chile.csv

--umbral (opcional) agrega la regla de "no estoy seguro": si el margen entre la 1.ª y la
2.ª probabilidad es menor que el umbral, la web muestra las 3 más probables sin elegir una.

Antes (M1-app, sigmoide):
    python tools/export_head.py M1_birdnet24_chile/cabeza_lista_app.npz \
        --nombre "M1-app" --variante lista_app \
        --metricas M1_birdnet24_chile/metricas.json \
        --lista-chile D:/Proyectos/BirdSonar/metadata/lista_chile.csv

El .npz debe tener W, b y las etiquetas en "etiquetas" o "clases". Las etiquetas pueden ser
de BirdNET 2.4 ("Genus species_Common Name", como M1) o nombres científicos de la Lista
Chile (xc_sci, como M2/M3). metricas.json puede ser una lista de filas con "variante" y
"conjunto" (M1) o un diccionario por conjunto (M3).

Salidas:
    model/head/head.bin    W (clases x dim) y luego b (clases), float32 little-endian
    model/head/head.json   etiquetas, dimensiones, activación, agregación, métricas
    data/especies_app.json nombre chileno y especie de la Lista Chile por etiqueta

Para una cabeza nueva (M2/M3) basta con correr este script con su .npz: el JS no cambia.
Si la cabeza usa softmax en vez de sigmoide (M2/M3), pasar --activacion softmax.
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parent.parent


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("npz", type=Path, help="archivo .npz con W, b y etiquetas (o clases)")
    ap.add_argument("--nombre", default="M1-app")
    ap.add_argument("--variante", default="lista_app", help="variante a buscar en metricas.json")
    ap.add_argument("--metricas", type=Path, help="metricas.json del experimento (opcional)")
    ap.add_argument("--lista-chile", type=Path, help="lista_chile.csv con xc_sci, nombre_es y v24_label")
    ap.add_argument("--activacion", choices=["sigmoid", "softmax"], default="sigmoid")
    ap.add_argument("--umbral", type=Path, help="umbral.json con la regla de 'no estoy seguro' (opcional)")
    ap.add_argument("--salida", type=Path, default=RAIZ / "model" / "head")
    args = ap.parse_args()

    d = np.load(args.npz, allow_pickle=False)
    W = np.ascontiguousarray(d["W"], dtype="<f4")
    b = np.ascontiguousarray(d["b"], dtype="<f4")
    clave = "etiquetas" if "etiquetas" in d.files else "clases"
    etiquetas = [str(e) for e in d[clave]]
    n, dim = W.shape
    assert b.shape == (n,) and len(etiquetas) == n, "W, b y etiquetas no calzan"

    args.salida.mkdir(parents=True, exist_ok=True)
    (args.salida / "head.bin").write_bytes(W.tobytes() + b.tobytes())

    claves = ("grabaciones", "especies", "top1", "top3", "f1_macro")
    metricas = {}
    if args.metricas and args.metricas.exists():
        datos = json.loads(args.metricas.read_text(encoding="utf-8"))
        if isinstance(datos, dict):  # {conjunto: {top1, ...}}
            for conjunto, m in datos.items():
                metricas[conjunto] = {k: m[k] for k in claves if k in m}
        else:  # [{variante, conjunto, top1, ...}]
            for m in datos:
                if m.get("variante") == args.variante:
                    metricas[m["conjunto"]] = {k: m[k] for k in claves if k in m}

    meta = {
        "name": args.nombre,
        "source": args.npz.name,
        "classes": n,
        "dim": dim,
        "activation": args.activacion,
        "aggregation": "mean",
        "window_s": 3,
        "sample_rate": 48000,
        "dtype": "float32",
        "layout": "W[classes][dim] luego b[classes]",
        "metrics": metricas,
    }
    if args.umbral:
        u = json.loads(args.umbral.read_text(encoding="utf-8"))
        assert "margen" in u["puntaje"], f"puntaje no soportado por la web: {u['puntaje']}"
        meta["threshold"] = {
            "score": "margin",  # probabilidad de la 1.ª menos la de la 2.ª
            "value": u["umbral"],
            "rule": u.get("regla", ""),
            "choice": u.get("eleccion", ""),
            "by_set": u.get("por_conjunto", {}),
        }
    meta["labels"] = etiquetas
    (args.salida / "head.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")

    # Comprobación: releer el binario y comparar
    raw = np.fromfile(args.salida / "head.bin", dtype="<f4")
    assert np.array_equal(raw[: n * dim].reshape(n, dim), W) and np.array_equal(raw[n * dim :], b)
    print(f"Cabeza {args.nombre}: {n} clases x {dim} -> {args.salida} (verificada)")
    if "threshold" in meta:
        print(f"Umbral de 'no estoy seguro': margen < {meta['threshold']['value']}")

    if args.lista_chile:
        especies: dict[str, list[dict[str, str]]] = {e: [] for e in etiquetas}
        # Etiquetas de BirdNET ("Genus species_Common") -> columna v24_label; si no, xc_sci.
        columna = "v24_label" if all("_" in e for e in etiquetas) else "xc_sci"
        with open(args.lista_chile, encoding="utf-8-sig", newline="") as f:
            for fila in csv.DictReader(f):
                lab = fila.get(columna, "")
                if lab in especies and fila.get("en_lista_chile") == "True":
                    especies[lab].append({"sci": fila["xc_sci"], "es": fila["nombre_es"]})
        for lab, lista in especies.items():
            if not lista:  # sin equivalencia: usar la propia etiqueta
                sci, _, en = lab.partition("_")
                lista.append({"sci": sci, "es": en or sci})
        destino = RAIZ / "data" / "especies_app.json"
        destino.write_text(json.dumps(especies, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"Nombres chilenos ({columna}): {len(especies)} etiquetas -> {destino}")


if __name__ == "__main__":
    main()
