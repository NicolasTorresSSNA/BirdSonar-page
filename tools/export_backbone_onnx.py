"""Convierte BirdNET 2.4 en un extractor de embeddings ONNX para la web.

Fuente: el SavedModel oficial de Zenodo (BirdNET_v2.4_protobuf.zip, firma `embeddings`),
que entrega el mismo vector de 1024 valores (GLOBAL_AVG_POOL) que el paquete `birdnet`
lee del TFLite con LiteRT. La capa de clasificación queda fuera: la reemplaza nuestra
cabeza (model/head).

Por qué hay cirugía de grafo: las capas de espectrograma de BirdNET (MEL_SPEC1/2) hacen
`Cast(RFFT(marcos))`. En TensorFlow, convertir complejo -> float conserva solo la PARTE
REAL, y tf2onnx no sabe traducir esa combinación. La parte real de la RFFT es exactamente
una multiplicación por una matriz de cosenos, C[n, k] = cos(2*pi*k*n/N), así que se
reemplaza RFFT + Cast por BatchMatMulV2(marcos, C). Es la misma operación matemática;
solo cambia el redondeo float32.

Requiere un entorno con tensorflow 2.15 + tf2onnx 1.16 (Python 3.11), p. ej.:
    uv venv --python 3.11 venv-onnx
    uv pip install --python venv-onnx/Scripts/python.exe tensorflow-cpu==2.15.1 tf2onnx==1.16.1 onnx==1.15.0 onnxruntime "numpy<2"

Uso:
    venv-onnx/Scripts/python.exe tools/export_backbone_onnx.py RUTA/audio-model \
        --tflite D:/Proyectos/BirdSonar/modelos/base/acoustic-models/v2.4/tf/model-fp32.tflite
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parent.parent
TENSOR_EMB_TFLITE = "model/GLOBAL_AVG_POOL/Mean"


def reemplazar_rfft(graph_def, tf):
    """Cambia cada RFFT seguida de Cast(complejo->float) por un producto con cosenos."""
    from tensorflow.python.framework import tensor_util

    nodos = {n.name: n for n in graph_def.node}
    reemplazos = 0
    for rfft in [n for n in graph_def.node if n.op == "RFFT"]:
        n_fft = int(tensor_util.MakeNdarray(nodos[rfft.input[1].split(":")[0]].attr["value"].tensor).ravel()[0])
        consumidores = [n for n in graph_def.node if any(i.split(":")[0] == rfft.name for i in n.input)]
        assert consumidores and all(c.op == "Cast" for c in consumidores), f"{rfft.name}: consumidor inesperado"

        n = np.arange(n_fft)[:, None]
        k = np.arange(n_fft // 2 + 1)[None, :]
        cos = np.cos(2.0 * np.pi * ((k * n) % n_fft) / n_fft).astype(np.float32)  # (N, N/2+1)

        const = graph_def.node.add()
        const.name = rfft.name + "/cos_dft"
        const.op = "Const"
        const.attr["dtype"].type = tf.float32.as_datatype_enum
        const.attr["value"].tensor.CopyFrom(tensor_util.make_tensor_proto(cos))

        for cast in consumidores:
            nombre = cast.name
            cast.Clear()
            cast.name = nombre
            cast.op = "BatchMatMulV2"
            cast.input.extend([rfft.input[0], const.name])
            cast.attr["T"].type = tf.float32.as_datatype_enum
            cast.attr["adj_x"].b = False
            cast.attr["adj_y"].b = False
        reemplazos += 1
        print(f"  {rfft.name}: N={n_fft} -> producto con cosenos {cos.shape}")

    quedan = [n.name for n in graph_def.node if n.op == "RFFT"]
    for nombre in quedan:  # ya sin consumidores
        graph_def.node.remove(nodos[nombre])
    return reemplazos


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("saved_model", type=Path, help="carpeta audio-model del SavedModel de BirdNET 2.4")
    ap.add_argument("--tflite", type=Path, help="TFLite FP32 para validar contra lo que usa birdnet+LiteRT")
    ap.add_argument("--salida", type=Path, default=RAIZ / "model" / "birdnet24_embeddings.onnx")
    ap.add_argument("--opset", type=int, default=17)
    args = ap.parse_args()

    import onnx
    import onnxruntime as ort
    import tensorflow as tf
    import tf2onnx
    from tensorflow.python.framework.convert_to_constants import convert_variables_to_constants_v2

    sm = tf.saved_model.load(str(args.saved_model))
    fn = sm.signatures["embeddings"]
    congelada = convert_variables_to_constants_v2(fn)
    gd = congelada.graph.as_graph_def()
    nombre_in = congelada.inputs[0].name
    nombre_out = congelada.outputs[0].name
    print("Grafo congelado:", len(gd.node), "nodos; entrada", nombre_in, "salida", nombre_out)

    assert reemplazar_rfft(gd, tf) == 2

    # Grafo modificado como función de TF para comprobar que da lo mismo que el original
    def importar():
        tf.compat.v1.import_graph_def(gd, name="")

    w = tf.compat.v1.wrap_function(importar, [])
    mod = w.prune(w.graph.get_tensor_by_name(nombre_in), w.graph.get_tensor_by_name(nombre_out))

    args.salida.parent.mkdir(parents=True, exist_ok=True)
    tf2onnx.convert.from_graph_def(
        gd,
        input_names=[nombre_in],
        output_names=[nombre_out],
        opset=args.opset,
        output_path=str(args.salida),
    )
    m = onnx.load(str(args.salida))
    onnx.checker.check_model(m)
    print(f"ONNX: {args.salida} ({args.salida.stat().st_size / 1e6:.1f} MB)")
    print("  entradas:", [(i.name, [d.dim_value or d.dim_param for d in i.type.tensor_type.shape.dim]) for i in m.graph.input])
    print("  salidas: ", [(o.name, [d.dim_value or d.dim_param for d in o.type.tensor_type.shape.dim]) for o in m.graph.output])

    sess = ort.InferenceSession(str(args.salida), providers=["CPUExecutionProvider"])
    in_onnx = sess.get_inputs()[0].name

    it = None
    if args.tflite:
        it = tf.lite.Interpreter(model_path=str(args.tflite), experimental_preserve_all_tensors=True)
        it.allocate_tensors()
        idx_in = it.get_input_details()[0]["index"]
        idx_emb = next(d["index"] for d in it.get_tensor_details() if d["name"] == TENSOR_EMB_TFLITE)

    def coseno(a, b):
        return float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-12))

    rng = np.random.default_rng(0)
    t = np.arange(144_000) / 48_000
    pruebas = {
        "barrido": (0.1 * np.sin(2 * np.pi * 3000 * t * (1 + 0.3 * t))).astype(np.float32),
        "ruido": (0.05 * rng.standard_normal(144_000)).astype(np.float32),
        "trinos": (0.2 * np.sin(2 * np.pi * (4000 + 1500 * np.sin(2 * np.pi * 8 * t)) * t) * (np.sin(2 * np.pi * 2 * t) > 0)).astype(np.float32),
    }
    lote = np.stack(list(pruebas.values()))
    ref_sm = fn(inputs=tf.constant(lote))["embeddings"].numpy()
    ref_mod = mod(tf.constant(lote)).numpy()
    got = sess.run(None, {in_onnx: lote})[0]
    for i, nombre in enumerate(pruebas):
        linea = (
            f"  {nombre:8s} SavedModel vs grafo modificado: {coseno(ref_sm[i], ref_mod[i]):.6f} | "
            f"SavedModel vs ONNX: {coseno(ref_sm[i], got[i]):.6f} (dif. máx. {np.abs(ref_sm[i] - got[i]).max():.1e})"
        )
        if it is not None:
            it.set_tensor(idx_in, lote[i : i + 1])
            it.invoke()
            ref_tfl = it.get_tensor(idx_emb)[0]
            linea += f" | TFLite vs ONNX: {coseno(ref_tfl, got[i]):.6f} (dif. máx. {np.abs(ref_tfl - got[i]).max():.1e})"
        print(linea)


if __name__ == "__main__":
    main()
