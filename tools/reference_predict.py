"""Predicción de referencia igual que el proyecto principal (nb 03 + arnés nb 04).

BirdNET 2.4 vía `birdnet` 1.6 + LiteRT para los embeddings, lectura con soundfile,
remuestreo a 48 kHz, cabeza lineal y puntaje = promedio entre ventanas de 3 s de la
sigmoide o la softmax (según "activation" en head.json). Sirve para comprobar que la web (ONNX) da lo mismo.

Uso:
    set BIRDNET_APP_DATA=D:/Proyectos/BirdSonar/modelos/base
    python tools/reference_predict.py audio1.mp3 audio2.mp3 --head model/head --json salida.json
"""

from __future__ import annotations

import argparse
import json
from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

SR = 48_000


def leer_audio(ruta: Path) -> np.ndarray:
    y, sr = sf.read(ruta, dtype="float32", always_2d=True)
    y = y.mean(axis=1)
    if sr != SR:
        g = gcd(sr, SR)
        y = resample_poly(y, SR // g, sr // g).astype(np.float32)
    return y


def cargar_cabeza(carpeta: Path) -> tuple[np.ndarray, np.ndarray, list[str], str]:
    meta = json.loads((carpeta / "head.json").read_text(encoding="utf-8"))
    raw = np.fromfile(carpeta / "head.bin", dtype="<f4")
    n, dim = meta["classes"], meta["dim"]
    return raw[: n * dim].reshape(n, dim), raw[n * dim :], meta["labels"], meta.get("activation", "sigmoid")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("audios", nargs="+", type=Path)
    ap.add_argument("--head", type=Path, default=Path("model/head"))
    ap.add_argument("--json", type=Path, help="guardar embeddings y puntajes")
    args = ap.parse_args()

    import birdnet

    modelo = birdnet.load("acoustic", "2.4", "tf", library="litert")
    W, b, etiquetas, activacion = cargar_cabeza(args.head)

    salida = {}
    for ruta in args.audios:
        y = leer_audio(ruta)
        res = modelo.encode_arrays((y, SR))
        # Una entrada por llamada: todas las ventanas son válidas. Se copia porque
        # `birdnet` entrega vistas sobre memoria compartida.
        emb = np.array(res.embeddings[0], dtype=np.float32, copy=True)
        logits = emb @ W.T + b
        if activacion == "softmax":
            z = np.exp(logits - logits.max(axis=1, keepdims=True))
            probs = z / z.sum(axis=1, keepdims=True)
        else:
            probs = 1.0 / (1.0 + np.exp(-logits))
        puntaje = probs.mean(axis=0)
        orden = np.argsort(-puntaje)[:3]
        top = [(etiquetas[i], float(puntaje[i])) for i in orden]
        print(f"{ruta.name}: {len(emb)} ventanas -> " + " | ".join(f"{e} {p:.3f}" for e, p in top))
        salida[ruta.name] = {"windows": len(emb), "top3": top, "embeddings": emb.tolist()}

    if args.json:
        args.json.write_text(json.dumps(salida), encoding="utf-8")


if __name__ == "__main__":
    main()
