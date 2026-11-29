// Interfaz del predictor de BirdSonar.
//
// Contrato que la UI (app.js) espera:
//   loadModel()                    -> prepara el modelo (descarga pesos, etc.)
//   predict(samples, sampleRate)   -> [{ id, confidence }, ...] ordenado de mayor a menor
//   MODEL_INFO                     -> { name, sampleRate, isDemo }
//
// Hoy es una implementación DEMO que devuelve resultados simulados (deterministas:
// el mismo audio siempre da el mismo resultado). Para integrar el modelo real basta con
// reemplazar este archivo manteniendo el mismo contrato (p. ej. con onnxruntime-web).

export const MODEL_INFO = {
  name: "demo",
  sampleRate: 32000,
  isDemo: true,
};

// Debe coincidir con los "id" de data/species.json (y, a futuro, con las clases del modelo).
const LABELS = [
  "zonotrichia_capensis",
  "turdus_falcklandii",
  "mimus_thenca",
  "diuca_diuca",
  "leistes_loyca",
  "vanellus_chilensis",
];

export async function loadModel() {
  // Modelo real: aquí iría, por ejemplo,
  //   session = await ort.InferenceSession.create("model/birdsonar.onnx");
}

export async function predict(samples, sampleRate) {
  // Pequeña pausa para simular el tiempo de inferencia.
  await new Promise((r) => setTimeout(r, 700));

  const rand = mulberry32(hashSamples(samples));
  const scores = LABELS.map(() => Math.pow(rand(), 3));
  scores[Math.floor(rand() * LABELS.length)] += 1.5; // una especie claramente dominante
  const total = scores.reduce((a, b) => a + b, 0);

  return LABELS
    .map((id, i) => ({ id, confidence: scores[i] / total }))
    .sort((a, b) => b.confidence - a.confidence);
}

// Hash FNV-1a sobre una muestra de los valores del audio.
function hashSamples(samples) {
  let h = 2166136261;
  const step = Math.max(1, Math.floor(samples.length / 5000));
  for (let i = 0; i < samples.length; i += step) {
    h ^= Math.round(samples[i] * 32767) & 0xffff;
    h = Math.imul(h, 16777619);
  }
  h ^= samples.length;
  return h >>> 0;
}

// Generador pseudoaleatorio con semilla.
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
