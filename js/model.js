// Predictor de BirdSonar: BirdNET 2.4 (extractor de embeddings en ONNX) + cabeza lineal propia.
//
// Contrato que usa la UI (app.js):
//   loadModel(onProgress)          -> descarga y prepara el modelo (una sola vez)
//   predict(samples, sampleRate)   -> [{ id, confidence }, ...] ordenado de mayor a menor
//   MODEL_INFO                     -> { name, sampleRate, isDemo, ... }
//
// Igual que el proyecto principal (nb 03 + arnés nb 04): ventanas de 3 s a 48 kHz sin
// solapamiento (la última se rellena con silencio), embedding de 1024 valores por ventana,
// logits = E·Wᵀ + b, sigmoide o softmax por ventana (según head.json) y promedio entre ventanas.
//
// Para cambiar de cabeza (M2/M3) basta con regenerar model/head/ con tools/export_head.py.

const ORT_VERSION = "1.20.1";
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
const BACKBONE_URL = "model/birdnet24_embeddings.onnx";
const HEAD_URL = "model/head/";
// Si se reemplaza el .onnx, subir esta versión para que los navegadores no usen el antiguo.
const CACHE_NAME = "birdsonar-modelo-v1";
const BATCH = 4;

export const MODEL_INFO = {
  name: "M3-Mundo+ · BirdNET 2.4",
  sampleRate: 48000,
  windowSamples: 144000,
  isDemo: false,
};

let loading = null;
let session = null;
let head = null;

export function loadModel(onProgress = () => {}) {
  if (!loading) {
    loading = doLoad(onProgress).catch((err) => {
      loading = null; // permitir reintentar
      throw err;
    });
  }
  return loading;
}

async function doLoad(onProgress) {
  const ort = await loadOrt();
  ort.env.wasm.wasmPaths = ORT_BASE;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

  const [headMeta, headBin, backbone] = await Promise.all([
    // no-cache: revalida con el servidor para que una cabeza nueva se vea de inmediato.
    fetch(HEAD_URL + "head.json", { cache: "no-cache" }).then(okJson),
    fetch(HEAD_URL + "head.bin", { cache: "no-cache" }).then(okBuffer),
    fetchWithProgress(BACKBONE_URL, onProgress),
  ]);

  const { classes, dim } = headMeta;
  const all = new Float32Array(headBin);
  if (all.length !== classes * dim + classes) throw new Error("head.bin no calza con head.json");
  head = {
    meta: headMeta,
    labels: headMeta.labels,
    W: all.subarray(0, classes * dim),
    b: all.subarray(classes * dim),
    classes,
    dim,
  };
  MODEL_INFO.name = `${headMeta.name} · BirdNET 2.4`;
  MODEL_INFO.metrics = headMeta.metrics;
  MODEL_INFO.classes = classes;
  MODEL_INFO.threshold = headMeta.threshold || null; // regla de "no estoy seguro" (margen 1.ª − 2.ª)

  session = await ort.InferenceSession.create(new Uint8Array(backbone), {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  MODEL_INFO.ort = ort;
  return MODEL_INFO;
}

export async function predict(samples, sampleRate, onProgress = () => {}) {
  if (sampleRate !== MODEL_INFO.sampleRate) throw new Error("El audio debe venir a 48 kHz");
  await loadModel();
  const ort = MODEL_INFO.ort;
  const win = MODEL_INFO.windowSamples;
  const nWin = Math.max(1, Math.ceil(samples.length / win));
  const { W, b, classes, dim } = head;
  const sum = new Float64Array(classes);
  const logits = new Float64Array(classes);
  const softmax = head.meta.activation === "softmax";
  const inName = session.inputNames[0];
  const outName = session.outputNames[0];

  for (let start = 0; start < nWin; start += BATCH) {
    const n = Math.min(BATCH, nWin - start);
    const batch = new Float32Array(n * win); // ceros = relleno de silencio
    for (let i = 0; i < n; i++) {
      const from = (start + i) * win;
      batch.set(samples.subarray(from, Math.min(from + win, samples.length)), i * win);
    }
    const out = await session.run({ [inName]: new ort.Tensor("float32", batch, [n, win]) });
    const emb = out[outName].data; // n × 1024

    for (let i = 0; i < n; i++) {
      const e = emb.subarray(i * dim, (i + 1) * dim);
      for (let c = 0; c < classes; c++) {
        let z = b[c];
        const row = c * dim;
        for (let k = 0; k < dim; k++) z += e[k] * W[row + k];
        logits[c] = z;
      }
      if (softmax) {
        let max = -Infinity;
        for (let c = 0; c < classes; c++) if (logits[c] > max) max = logits[c];
        let total = 0;
        for (let c = 0; c < classes; c++) total += (logits[c] = Math.exp(logits[c] - max));
        for (let c = 0; c < classes; c++) sum[c] += logits[c] / total;
      } else {
        for (let c = 0; c < classes; c++) sum[c] += 1 / (1 + Math.exp(-logits[c]));
      }
    }
    onProgress(Math.min(start + n, nWin), nWin);
  }

  const result = [];
  for (let c = 0; c < classes; c++) result.push({ id: head.labels[c], confidence: sum[c] / nWin });
  result.sort((a, b2) => b2.confidence - a.confidence);
  result.windows = nWin;
  return result;
}

/* ---------- utilidades ---------- */

function loadOrt() {
  if (window.ort) return Promise.resolve(window.ort);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = ORT_BASE + "ort.wasm.min.js";
    s.onload = () => resolve(window.ort);
    s.onerror = () => reject(new Error("No se pudo cargar ONNX Runtime"));
    document.head.appendChild(s);
  });
}

async function okJson(res) {
  if (!res.ok) throw new Error(`${res.url}: ${res.status}`);
  return res.json();
}

async function okBuffer(res) {
  if (!res.ok) throw new Error(`${res.url}: ${res.status}`);
  return res.arrayBuffer();
}

// Descarga con progreso y la guarda en Cache Storage para las próximas visitas.
async function fetchWithProgress(url, onProgress) {
  let cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) {
      onProgress(1, 1, true);
      return hit.arrayBuffer();
    }
  } catch {
    cache = null; // Cache Storage no disponible (p. ej. navegación privada)
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(loaded, total, false);
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }
  if (cache) {
    cache.put(url, new Response(buf, { headers: { "Content-Type": "application/octet-stream" } })).catch(() => {});
  }
  return buf.buffer;
}
