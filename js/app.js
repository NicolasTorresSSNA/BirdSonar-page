import { decodeAudioFile } from "./audio.js";
import { loadModel, predict, MODEL_INFO } from "./model.js";

const MAX_BYTES = 20 * 1024 * 1024;

const $ = (id) => document.getElementById(id);
const els = {
  demoBanner: $("demo-banner"),
  dropzone: $("dropzone"),
  fileInput: $("file-input"),
  fileInfo: $("file-info"),
  fileName: $("file-name"),
  player: $("audio-player"),
  analyzeBtn: $("analyze-btn"),
  status: $("status"),
  result: $("result"),
  resultImg: $("result-img"),
  resultCommon: $("result-common"),
  resultScientific: $("result-scientific"),
  resultBar: $("result-bar"),
  resultConfidence: $("result-confidence"),
  resultCredit: $("result-credit"),
  alternatives: $("alternatives"),
};

let currentFile = null;
let currentUrl = null;
let species = {};

init();

async function init() {
  els.demoBanner.hidden = !MODEL_INFO.isDemo;

  try {
    const res = await fetch("data/species.json");
    if (!res.ok) throw new Error(res.statusText);
    const list = await res.json();
    species = Object.fromEntries(list.map((s) => [s.id, s]));
  } catch (err) {
    setStatus("No se pudo cargar el catálogo de especies.", "error");
    console.error(err);
  }

  loadModel().catch((err) => {
    setStatus("No se pudo cargar el modelo.", "error");
    console.error(err);
  });

  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files[0]) selectFile(els.fileInput.files[0]);
  });

  ["dragenter", "dragover"].forEach((ev) =>
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.add("dragover");
    })
  );
  ["dragleave", "drop"].forEach((ev) =>
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.remove("dragover");
    })
  );
  els.dropzone.addEventListener("drop", (e) => {
    const file = e.dataTransfer.files[0];
    if (file) selectFile(file);
  });

  els.analyzeBtn.addEventListener("click", analyze);
}

function isMp3(file) {
  return file.type === "audio/mpeg" || file.type === "audio/mp3" || /\.mp3$/i.test(file.name);
}

function selectFile(file) {
  els.result.hidden = true;

  if (!isMp3(file)) {
    setStatus("El archivo debe ser un MP3.", "error");
    return;
  }
  if (file.size > MAX_BYTES) {
    setStatus("El archivo supera los 20 MB.", "error");
    return;
  }

  currentFile = file;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(file);
  els.player.src = currentUrl;
  els.fileName.textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  els.fileInfo.hidden = false;
  setStatus("");
}

async function analyze() {
  if (!currentFile) return;
  els.analyzeBtn.disabled = true;
  els.result.hidden = true;

  try {
    setStatus("Procesando audio…", "loading");
    const { samples, sampleRate, duration } = await decodeAudioFile(currentFile, MODEL_INFO.sampleRate);

    setStatus(`Analizando ${duration.toFixed(1)} s de audio…`, "loading");
    const predictions = await predict(samples, sampleRate);

    showResult(predictions);
    setStatus("");
  } catch (err) {
    console.error(err);
    setStatus("No se pudo analizar el audio. ¿Es un MP3 válido?", "error");
  } finally {
    els.analyzeBtn.disabled = false;
  }
}

function showResult(predictions) {
  const [top, ...rest] = predictions;
  const info = speciesInfo(top.id);
  const pct = toPct(top.confidence);

  els.resultImg.src = info.image;
  els.resultImg.alt = info.commonName;
  els.resultCommon.textContent = info.commonName;
  els.resultScientific.textContent = info.scientificName;
  els.resultConfidence.textContent = `${pct}% de confianza`;
  els.resultCredit.textContent = info.imageCredit ? `Imagen: ${info.imageCredit}` : "";
  els.resultBar.style.width = "0";

  els.alternatives.replaceChildren(
    ...rest.slice(0, 3).map((p) => {
      const s = speciesInfo(p.id);
      const li = document.createElement("li");
      const img = document.createElement("img");
      img.src = s.image;
      img.alt = "";
      const name = document.createElement("span");
      name.className = "alt-name";
      name.innerHTML = `${escapeHtml(s.commonName)} <em>${escapeHtml(s.scientificName)}</em>`;
      const pctEl = document.createElement("span");
      pctEl.className = "alt-pct";
      pctEl.textContent = `${toPct(p.confidence)}%`;
      li.append(img, name, pctEl);
      return li;
    })
  );

  els.result.hidden = false;
  requestAnimationFrame(() => (els.resultBar.style.width = `${pct}%`));
  els.result.scrollIntoView({ behavior: "smooth", block: "start" });
}

function speciesInfo(id) {
  return (
    species[id] || {
      id,
      commonName: id,
      scientificName: "",
      image: "assets/birds/unknown.svg",
      imageCredit: "",
    }
  );
}

function toPct(x) {
  return Math.round(x * 1000) / 10;
}

function setStatus(text, kind = "") {
  els.status.textContent = text;
  els.status.className = `status ${kind}`.trim();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
