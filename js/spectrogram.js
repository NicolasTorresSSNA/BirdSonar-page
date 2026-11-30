// Espectrograma del audio subido: STFT con ventana de Hann, escala lineal de 0 a 15 kHz
// (el mismo rango que usa BirdNET 2.4), colores "magma". Se calcula en el navegador a partir
// de las muestras ya decodificadas a 48 kHz.
//
//   const view = createSpectrogramView(figureEl, audioEl);
//   view.show({ samples, sampleRate, duration });
//   view.clear();

const FFT_SIZE = 1024; // 21 ms a 48 kHz
const F_MAX = 15000;
const FIT_S = 15; // hasta 15 s el espectrograma cabe completo; más largo, se desplaza
const PX_PER_S = 40; // en pantallas angostas, la mitad
const MAX_COLUMNS = 8192;
const WINDOW_S = 3; // tramos que analiza el modelo

// Paleta magma (matplotlib), interpolada a 256 colores.
const MAGMA_STOPS = [
  [0, 0, 4], [28, 16, 68], [79, 18, 123], [129, 37, 129], [181, 54, 122],
  [229, 80, 100], [251, 135, 97], [254, 194, 135], [252, 253, 191],
];
const LUT = buildLut(MAGMA_STOPS);

export function createSpectrogramView(figure, player) {
  const scroll = figure.querySelector(".spectro-scroll");
  const inner = figure.querySelector(".spectro-inner");
  const track = figure.querySelector(".spectro-track");
  const canvas = track.querySelector("canvas");
  const marks = figure.querySelector(".spectro-marks");
  const axis = figure.querySelector(".spectro-time");
  const playhead = figure.querySelector(".spectro-playhead");
  let duration = 0;
  let raf = 0;

  function show({ samples, sampleRate, duration: d }) {
    duration = d;
    figure.hidden = false;
    const pxPerS = scroll.clientWidth < 480 ? PX_PER_S / 2 : PX_PER_S;
    inner.style.width = duration <= FIT_S ? "100%" : `max(100%, ${Math.round(duration * pxPerS)}px)`;
    scroll.scrollLeft = 0;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const columns = Math.max(64, Math.min(MAX_COLUMNS, Math.round(track.clientWidth * dpr)));
    const spec = computeSpectrogram(samples, sampleRate, columns);
    paint(canvas, spec);
    drawMarks();
    movePlayhead();
  }

  function clear() {
    figure.hidden = true;
    duration = 0;
    cancelAnimationFrame(raf);
  }

  function drawMarks() {
    const lines = [];
    for (let t = WINDOW_S; t < duration; t += WINDOW_S) {
      const m = document.createElement("span");
      m.className = "spectro-window";
      m.style.left = `${(t / duration) * 100}%`;
      lines.push(m);
    }
    marks.replaceChildren(...lines);

    // Separación de las etiquetas según el zoom: al menos ~48 px entre una y otra
    const pxPerSecond = track.clientWidth / duration;
    const step = [1, 2, 3, 5, 10, 15, 30, 60, 120].find((st) => st * pxPerSecond >= 48) || 300;
    const labels = [];
    for (let t = 0; t <= duration + 1e-6; t += step) {
      const s = document.createElement("span");
      s.textContent = `${t} s`;
      s.style.left = `${(t / duration) * 100}%`;
      if (t === 0) s.style.transform = "none";
      else if (duration - t < step * 0.5) continue; // evita que choque con el borde
      labels.push(s);
    }
    axis.replaceChildren(...labels);
  }

  function movePlayhead() {
    if (!duration) return;
    const x = Math.min(1, player.currentTime / duration) * track.clientWidth;
    playhead.style.transform = `translateX(${x}px)`;
    // Mantener el cabezal a la vista en audios largos
    if (!player.paused && (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 24)) {
      scroll.scrollLeft = Math.max(0, x - scroll.clientWidth * 0.2);
    }
  }

  function loop() {
    movePlayhead();
    if (!player.paused) raf = requestAnimationFrame(loop);
  }

  player.addEventListener("play", () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  });
  ["pause", "seeked", "timeupdate", "emptied"].forEach((ev) => player.addEventListener(ev, movePlayhead));

  track.addEventListener("click", (e) => {
    if (!duration) return;
    const rect = track.getBoundingClientRect();
    player.currentTime = ((e.clientX - rect.left) / rect.width) * duration;
    player.play().catch(() => {});
  });

  return { show, clear };
}

/* ---------- Cálculo ---------- */

export function computeSpectrogram(samples, sampleRate, columns) {
  const rows = Math.min(FFT_SIZE / 2, Math.floor(F_MAX / (sampleRate / FFT_SIZE)));
  const out = new Float32Array(columns * rows);
  const hann = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
  const fft = makeFft(FFT_SIZE);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const hop = samples.length / columns;

  for (let c = 0; c < columns; c++) {
    const start = Math.round((c + 0.5) * hop - FFT_SIZE / 2);
    for (let i = 0; i < FFT_SIZE; i++) {
      const j = start + i;
      re[i] = j >= 0 && j < samples.length ? samples[j] * hann[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < rows; k++) {
      out[c * rows + k] = 10 * Math.log10(re[k] * re[k] + im[k] * im[k] + 1e-12);
    }
  }
  return { data: out, columns, rows };
}

function paint(canvas, { data, columns, rows }) {
  // Contraste por percentiles: el ruido de fondo queda oscuro y los cantos resaltan.
  const sample = [];
  const stride = Math.max(1, Math.floor(data.length / 60000));
  for (let i = 0; i < data.length; i += stride) sample.push(data[i]);
  sample.sort((a, b) => a - b);
  const pick = (q) => sample[Math.min(sample.length - 1, Math.floor(q * sample.length))];
  const hi = pick(0.998);
  const lo = Math.max(pick(0.6), hi - 70);
  const span = Math.max(1e-6, hi - lo);

  canvas.width = columns;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(columns, rows);
  const px = img.data;
  for (let c = 0; c < columns; c++) {
    for (let k = 0; k < rows; k++) {
      let v = (data[c * rows + k] - lo) / span;
      v = v <= 0 ? 0 : v >= 1 ? 1 : v;
      const ci = Math.round(v * 255) * 3;
      const p = ((rows - 1 - k) * columns + c) * 4; // frecuencias altas arriba
      px[p] = LUT[ci];
      px[p + 1] = LUT[ci + 1];
      px[p + 2] = LUT[ci + 2];
      px[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// FFT radix-2 in situ (n potencia de 2).
function makeFft(n) {
  const levels = Math.log2(n);
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) r = (r << 1) | ((i >>> b) & 1);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = -Math.sin((2 * Math.PI * i) / n);
  }
  return (re, im) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j;
          const b = a + half;
          const tr = re[b] * cos[k] - im[b] * sin[k];
          const ti = re[b] * sin[k] + im[b] * cos[k];
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  };
}

function buildLut(stops) {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * (stops.length - 1);
    const a = Math.floor(x);
    const b = Math.min(stops.length - 1, a + 1);
    const t = x - a;
    for (let ch = 0; ch < 3; ch++) lut[i * 3 + ch] = stops[a][ch] + (stops[b][ch] - stops[a][ch]) * t;
  }
  return lut;
}
