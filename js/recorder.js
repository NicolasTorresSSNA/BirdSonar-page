// Grabación con el micrófono del teléfono o computador.
//
//   const rec = await startRecording({ onLevel, onTick, onLimit });
//   const blob = await rec.stop();          // audio en el formato del navegador (webm/mp4/ogg)
//   const mp3 = await encodeMp3(samples, sampleRate);   // para escucharlo y descargarlo
//
// Se desactivan la cancelación de eco, la supresión de ruido y el control automático de
// ganancia: están pensados para voz y borran o deforman los cantos de las aves.

const LAME_URL = "https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js";
export const MAX_SECONDS = 120;

export function micSupport() {
  if (!window.isSecureContext) return { ok: false, reason: "insecure" };
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return { ok: false, reason: "unsupported" };
  return { ok: true };
}

export async function startRecording({ onLevel = () => {}, onTick = () => {}, onLimit = () => {} } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  });

  const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"].find(
    (t) => MediaRecorder.isTypeSupported?.(t)
  );
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = [];
  recorder.addEventListener("dataavailable", (e) => e.data.size && chunks.push(e.data));

  // Medidor de nivel
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);

  const t0 = performance.now();
  let raf = 0;
  let limitHit = false;
  const loop = () => {
    analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
    onLevel(peak);
    const s = (performance.now() - t0) / 1000;
    onTick(s);
    if (s >= MAX_SECONDS && !limitHit) {
      limitHit = true;
      onLimit();
      return;
    }
    raf = requestAnimationFrame(loop);
  };

  const stopped = new Promise((resolve) => recorder.addEventListener("stop", resolve, { once: true }));
  recorder.start(250);
  raf = requestAnimationFrame(loop);

  async function finish() {
    cancelAnimationFrame(raf);
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  }

  return {
    async stop() {
      await finish();
      return new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
    },
    cancel: finish,
  };
}

// Convierte muestras mono (Float32) a MP3.
export async function encodeMp3(samples, sampleRate, kbps = 128) {
  const lame = await loadLame();
  const encoder = new lame.Mp3Encoder(1, sampleRate, kbps);
  const BLOCK = 1152;
  const pcm = new Int16Array(BLOCK);
  const parts = [];
  for (let i = 0, n = 0; i < samples.length; i += BLOCK, n++) {
    const len = Math.min(BLOCK, samples.length - i);
    for (let j = 0; j < len; j++) {
      const v = Math.max(-1, Math.min(1, samples[i + j]));
      pcm[j] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const out = encoder.encodeBuffer(len === BLOCK ? pcm : pcm.subarray(0, len));
    if (out.length) parts.push(new Uint8Array(out));
    if (n % 200 === 199) await new Promise((r) => setTimeout(r)); // no congelar la página
  }
  const end = encoder.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: "audio/mpeg" });
}

let lamePromise = null;
function loadLame() {
  if (window.lamejs) return Promise.resolve(window.lamejs);
  if (!lamePromise) {
    lamePromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = LAME_URL;
      s.onload = () => resolve(window.lamejs);
      s.onerror = () => {
        lamePromise = null;
        reject(new Error("No se pudo cargar el codificador MP3"));
      };
      document.head.appendChild(s);
    });
  }
  return lamePromise;
}
