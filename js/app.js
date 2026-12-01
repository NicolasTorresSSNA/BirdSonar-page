import { decodeAudioFile } from "./audio.js";
import { loadModel, predict, MODEL_INFO } from "./model.js";
import { findTaxonByName, getTaxon, getRecentObservations } from "./inat.js";
import { createSpectrogramView } from "./spectrogram.js";
import { micSupport, startRecording, encodeMp3, MAX_SECONDS } from "./recorder.js";

const MAX_BYTES = 20 * 1024 * 1024;
const SAMPLE_AUDIO = "assets/audio/chincol-ejemplo.mp3";

const $ = (id) => document.getElementById(id);
const els = {
  demoBanner: $("demo-banner"),
  speciesGrid: $("species-grid"),
  dropzone: $("dropzone"),
  fileInput: $("file-input"),
  sampleBtn: $("sample-btn"),
  fileInfo: $("file-info"),
  fileName: $("file-name"),
  player: $("audio-player"),
  analyzeBtn: $("analyze-btn"),
  status: $("status"),
  result: $("result"),
  resultImg: $("result-img"),
  resultCommon: $("result-common"),
  resultScientific: $("result-scientific"),
  resultNote: $("result-note"),
  resultBar: $("result-bar"),
  resultConfidence: $("result-confidence"),
  resultCredit: $("result-credit"),
  resultInat: $("result-inat"),
  resultWiki: $("result-wiki"),
  sightingsTotal: $("sightings-total"),
  sightingsMap: $("sightings-map"),
  sightingsList: $("sightings-list"),
  sightingsLink: $("sightings-link"),
  alternatives: $("alternatives"),
  recordBtn: $("record-btn"),
  recordLabel: $("record-label"),
  recordLive: $("record-live"),
  recordTime: $("record-time"),
  recordLevel: $("record-level"),
  downloadLink: $("download-link"),
  resultConfident: $("result-confident"),
  resultUnsure: $("result-unsure"),
  unsureWhy: $("unsure-why"),
  unsureList: $("unsure-list"),
  sightings: $("sightings"),
  alternativesBox: $("alternatives-box"),
};

let currentFile = null;
let currentUrl = null;
let currentAudio = null; // promesa del audio decodificado a 48 kHz (se reutiliza al analizar)
const spectro = createSpectrogramView($("spectro"), els.player);
let gallery = {}; // fotos curadas de la galería, por nombre científico
let appSpecies = {}; // etiqueta del modelo -> [{ sci, es }]
let map = null;
let markersLayer = null;
let renderToken = 0;
let modelReady = false;

init();

async function init() {
  els.demoBanner.hidden = !MODEL_INFO.isDemo;

  const [galleryRes, appRes] = await Promise.allSettled([
    fetch("data/species.json").then(okJson),
    fetch("data/especies_app.json").then(okJson),
  ]);
  if (galleryRes.status === "fulfilled") {
    gallery = Object.fromEntries(galleryRes.value.map((s) => [s.scientificName, s]));
    renderSpeciesGrid(galleryRes.value);
  } else {
    console.error(galleryRes.reason);
  }
  if (appRes.status === "fulfilled") appSpecies = appRes.value;
  else console.error(appRes.reason);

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

  els.sampleBtn.addEventListener("click", useSample);
  els.recordBtn.addEventListener("click", toggleRecording);
  els.analyzeBtn.addEventListener("click", analyze);
}

/* ---------- Galería ---------- */

function renderSpeciesGrid(list) {
  els.speciesGrid.replaceChildren(
    ...list.map((s) => {
      const card = el("article", "species-card");
      const img = el("img");
      img.src = s.image;
      img.alt = s.commonName;
      img.loading = "lazy";
      const body = el("div", "species-body");
      body.append(
        el("h3", "", s.commonName),
        el("p", "scientific", s.scientificName),
        el("p", "", s.description),
        creditLine(s.imageCredit, s.imageSource)
      );
      card.append(img, body);
      return card;
    })
  );
}

/* ---------- Modelo ---------- */

// Empieza a descargar el modelo apenas hay un audio, sin esperar a "Analizar".
function ensureModel() {
  return loadModel((loaded, total, fromCache) => {
    if (modelReady || recording) return; // no tapar el aviso de grabación
    if (fromCache) setStatus("Cargando el modelo guardado…", "loading");
    else if (total) setStatus(`Descargando el modelo… ${Math.round((loaded / total) * 100)} %`, "loading");
    else setStatus(`Descargando el modelo… ${(loaded / 1e6).toFixed(1)} MB`, "loading");
  }).then((info) => {
    if (!modelReady) {
      modelReady = true;
      if (els.status.classList.contains("loading")) setStatus("Modelo listo. Presiona «Analizar canto».");
    }
    return info;
  });
}

/* ---------- Selección de audio ---------- */

function isMp3(file) {
  return file.type === "audio/mpeg" || file.type === "audio/mp3" || /\.mp3$/i.test(file.name);
}

// decoded: audio ya decodificado a 48 kHz (grabaciones), para no volver a leer el MP3.
function selectFile(file, decoded = null) {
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
  els.downloadLink.hidden = !decoded;
  if (decoded) {
    els.downloadLink.href = currentUrl;
    els.downloadLink.download = file.name;
  }
  els.fileInfo.hidden = false;
  setStatus("");

  spectro.clear();
  const audio = decoded ? Promise.resolve(decoded) : decodeAudioFile(file, MODEL_INFO.sampleRate);
  currentAudio = audio;
  audio
    .then((decoded) => {
      if (currentAudio === audio) spectro.show(decoded);
    })
    .catch((err) => {
      console.error(err);
      if (currentAudio === audio) setStatus("No se pudo leer el audio. ¿Es un MP3 válido?", "error");
    });

  ensureModel().catch((err) => {
    console.error(err);
    setStatus("No se pudo descargar el modelo. Revisa tu conexión e inténtalo de nuevo.", "error");
  });
}

async function useSample() {
  els.sampleBtn.disabled = true;
  try {
    const res = await fetch(SAMPLE_AUDIO);
    if (!res.ok) throw new Error(res.statusText);
    const blob = await res.blob();
    selectFile(new File([blob], "chincol-ejemplo.mp3", { type: "audio/mpeg" }));
  } catch (err) {
    console.error(err);
    setStatus("No se pudo cargar el canto de ejemplo.", "error");
  } finally {
    els.sampleBtn.disabled = false;
  }
}

/* ---------- Grabación con el micrófono ---------- */

let recording = null;

async function toggleRecording() {
  if (recording) return finishRecording();

  const support = micSupport();
  if (!support.ok) {
    setStatus(
      support.reason === "insecure"
        ? "El micrófono solo funciona si la página se abre con https://."
        : "Tu navegador no permite grabar audio. Prueba con Chrome, Edge, Firefox o Safari actualizados.",
      "error"
    );
    return;
  }

  els.recordBtn.disabled = true;
  try {
    recording = await startRecording({
      onLevel: (peak) => (els.recordLevel.style.width = `${Math.min(100, Math.sqrt(peak) * 100)}%`),
      onTick: (s) => (els.recordTime.textContent = fmtClock(s)),
      onLimit: () => finishRecording(),
    });
  } catch (err) {
    console.error(err);
    recording = null;
    const denied = err?.name === "NotAllowedError" || err?.name === "SecurityError";
    setStatus(
      denied
        ? "No hay permiso para usar el micrófono. Actívalo en la configuración del navegador (el ícono junto a la dirección) e inténtalo de nuevo."
        : err?.name === "NotFoundError"
          ? "No se encontró ningún micrófono."
          : "No se pudo iniciar la grabación.",
      "error"
    );
    return;
  } finally {
    els.recordBtn.disabled = false;
  }

  els.player.pause();
  els.result.hidden = true;
  els.recordBtn.classList.add("recording");
  els.recordBtn.setAttribute("aria-pressed", "true");
  els.recordLabel.textContent = "Detener grabación";
  els.recordTime.textContent = "0:00";
  els.recordLive.hidden = false;
  setStatus(`Grabando… (máximo ${MAX_SECONDS / 60} minutos)`);
}

async function finishRecording() {
  const rec = recording;
  if (!rec) return;
  recording = null;
  els.recordBtn.disabled = true;
  els.recordBtn.classList.remove("recording");
  els.recordBtn.setAttribute("aria-pressed", "false");
  els.recordLabel.textContent = "Grabar con el micrófono";
  els.recordLive.hidden = true;
  els.recordLevel.style.width = "0";
  setStatus("Preparando tu grabación…", "loading");

  try {
    const blob = await rec.stop();
    const decoded = await decodeAudioFile(blob, MODEL_INFO.sampleRate);
    if (decoded.duration < 1) {
      setStatus("La grabación quedó muy corta. Graba al menos unos segundos.", "error");
      return;
    }
    const mp3 = await encodeMp3(decoded.samples, decoded.sampleRate);
    const d = new Date(); // hora local
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
    selectFile(new File([mp3], `birdsonar-grabacion-${stamp}.mp3`, { type: "audio/mpeg" }), decoded);
    setStatus(
      decoded.duration < 3
        ? "Listo. Es una grabación corta: el modelo funciona mejor con 10 segundos o más."
        : "Listo. Revisa el espectrograma y presiona «Analizar canto»."
    );
  } catch (err) {
    console.error(err);
    setStatus("No se pudo procesar la grabación. Inténtalo de nuevo.", "error");
  } finally {
    els.recordBtn.disabled = false;
  }
}

function fmtClock(s) {
  const t = Math.floor(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/* ---------- Análisis ---------- */

async function analyze() {
  if (!currentFile) return;
  els.analyzeBtn.disabled = true;
  els.result.hidden = true;

  try {
    if (!modelReady) setStatus("Esperando el modelo…", "loading");
    await ensureModel();

    setStatus("Procesando audio…", "loading");
    const { samples, sampleRate, duration } = await currentAudio;

    const t0 = performance.now();
    const predictions = await predict(samples, sampleRate, (done, total) =>
      setStatus(`Analizando ${duration.toFixed(1)} s de audio… tramo ${done} de ${total}`, "loading")
    );
    console.info(`Inferencia: ${predictions.windows} tramos en ${Math.round(performance.now() - t0)} ms`);

    showResult(predictions);
    setStatus("");
  } catch (err) {
    console.error(err);
    setStatus("No se pudo analizar el audio. ¿Es un MP3 válido?", "error");
  } finally {
    els.analyzeBtn.disabled = false;
  }
}

// Regla del equipo (M3_mundo/umbral.json): respuesta segura si la probabilidad de la 1.ª
// supera a la de la 2.ª por al menos el umbral; si no, "no estoy seguro" con las 3 más probables.
function isConfident(predictions) {
  const t = MODEL_INFO.threshold;
  if (!t || predictions.length < 2) return true;
  return predictions[0].confidence - predictions[1].confidence >= t.value;
}

function showResult(predictions) {
  const confident = isConfident(predictions);
  els.resultConfident.hidden = !confident;
  els.sightings.hidden = !confident;
  els.alternativesBox.hidden = !confident;
  els.resultUnsure.hidden = confident;
  if (confident) showConfident(predictions);
  else showUnsure(predictions);
  console.info(
    `Margen 1.ª − 2.ª: ${(predictions[0].confidence - (predictions[1]?.confidence ?? 0)).toFixed(3)}` +
      (MODEL_INFO.threshold ? ` (umbral ${MODEL_INFO.threshold.value}) → ${confident ? "segura" : "no estoy seguro"}` : "")
  );
}

function showUnsure(predictions) {
  const token = ++renderToken;
  const [p1, p2] = predictions;
  const pts = (x) => (Math.round(x * 1000) / 10).toLocaleString("es-CL", { maximumFractionDigits: 1 });
  els.unsureWhy.textContent =
    `El canto se parece a varias especies: entre la primera y la segunda opción hay solo ` +
    `${pts(p1.confidence - p2.confidence)} puntos de diferencia, y BirdSonar da una respuesta solo ` +
    `cuando la diferencia es de al menos ${pts(MODEL_INFO.threshold.value)}. Las tres más probables son:`;

  const top3 = predictions.slice(0, 3);
  const items = top3.map((p) => {
    const s = labelInfo(p.id);
    const li = el("li");
    const name = el("span", "unsure-name");
    const common = el("strong", "", s.es);
    name.append(common, " ", el("em", "", s.sciText));
    const link = el("a", "unsure-link", "Ver en iNaturalist");
    link.href = `https://www.inaturalist.org/taxa/search?q=${encodeURIComponent(s.sci)}`;
    link.target = "_blank";
    link.rel = "noopener";
    li.append(name, el("span", "unsure-pct", fmtPct(p.confidence)), link);
    return { li, common, link, sci: s.sci };
  });
  els.unsureList.replaceChildren(...items.map((i) => i.li));

  els.result.hidden = false;
  els.result.scrollIntoView({ behavior: "smooth", block: "start" });

  // Nombre usado en Chile y ficha exacta desde iNaturalist (sin fotos: no hay una respuesta)
  items.forEach(async (it) => {
    try {
      const taxon = await findTaxonByName(it.sci);
      if (token !== renderToken || !taxon) return;
      if (taxon.commonName) it.common.textContent = capitalize(taxon.commonName);
      it.link.href = taxon.url;
    } catch (err) {
      console.warn(err);
    }
  });
}

function showConfident(predictions) {
  const token = ++renderToken;
  const [top, ...rest] = predictions;
  const info = labelInfo(top.id);
  const pct = toPct(top.confidence);
  const curated = gallery[info.sci];

  // Lo inmediato: nombres y puntaje
  els.resultCommon.textContent = info.es;
  els.resultScientific.textContent = info.sciText;
  els.resultConfidence.textContent = `${fmtPct(top.confidence)} de puntaje`;
  els.resultNote.textContent = curated?.description || "";
  els.resultBar.style.width = "0";
  els.resultImg.removeAttribute("src");
  els.resultImg.alt = info.es;
  els.resultCredit.replaceChildren();
  els.resultInat.hidden = true;
  els.resultWiki.hidden = true;

  // 2.ª y 3.ª opción: solo el nombre
  els.alternatives.replaceChildren(
    ...rest.slice(0, 2).map((p) => {
      const s = labelInfo(p.id);
      const li = el("li");
      const name = el("span", "alt-name", s.es + " ");
      name.append(el("em", "", s.sciText));
      li.append(name, el("span", "alt-pct", fmtPct(p.confidence)));
      return li;
    })
  );

  els.result.hidden = false;
  requestAnimationFrame(() => (els.resultBar.style.width = `${Math.min(100, pct)}%`));
  els.result.scrollIntoView({ behavior: "smooth", block: "start" });

  enrichWithInat(info, curated, token);
}

async function enrichWithInat(info, curated, token) {
  const mapReady = ensureMap();
  els.sightingsTotal.textContent = "Cargando avistamientos…";
  els.sightingsList.replaceChildren();
  if (markersLayer) markersLayer.clearLayers();

  let taxon = null;
  try {
    taxon = curated?.inatTaxonId ? await getTaxon(curated.inatTaxonId) : await findTaxonByName(info.sci);
  } catch (err) {
    console.warn(err);
  }
  if (token !== renderToken) return; // llegó un resultado más nuevo

  // Nombre común usado en Chile (p. ej. "Chincol") cuando iNaturalist lo tiene
  if (taxon?.commonName) {
    els.resultCommon.textContent = capitalize(taxon.commonName);
    els.resultImg.alt = taxon.commonName;
  }

  // Foto: pedida en línea a iNaturalist (decisión del equipo); respaldo, la foto curada
  if (taxon?.photo) {
    els.resultImg.src = taxon.photo.url;
    els.resultCredit.replaceChildren(el("span", "credit", `Foto: ${taxon.photo.attribution} · vía iNaturalist`));
  } else if (curated) {
    els.resultImg.src = curated.image;
    els.resultCredit.replaceChildren(creditLine(curated.imageCredit, curated.imageSource));
  } else {
    els.resultImg.src = "assets/img/logo-dark.png";
  }

  if (!taxon) {
    els.sightingsTotal.textContent = "Sin datos de iNaturalist para esta especie.";
    return;
  }

  if (taxon.summary) els.resultNote.textContent = taxon.summary;
  els.resultInat.href = taxon.url;
  els.resultInat.hidden = false;
  if (taxon.wikipediaUrl) {
    els.resultWiki.href = taxon.wikipediaUrl.replace(/^http:/, "https:");
    els.resultWiki.hidden = false;
  }

  try {
    const { total, observations, url } = await getRecentObservations(taxon.id);
    if (token !== renderToken) return;
    els.sightingsTotal.textContent = `${total.toLocaleString("es-CL")} observaciones verificadas en Chile`;
    els.sightingsLink.href = url;
    if (mapReady) plotObservations(observations);
    els.sightingsList.replaceChildren(
      ...observations.slice(0, 5).map((o) => {
        const li = el("li");
        const a = el("a", "", o.place || "Ubicación sin nombre");
        a.href = o.url;
        a.target = "_blank";
        a.rel = "noopener";
        li.append(el("span", "sighting-date", formatDate(o.date)), a);
        return li;
      })
    );
  } catch (err) {
    console.warn(err);
    els.sightingsTotal.textContent = "No se pudieron cargar los avistamientos.";
  }
}

// Etiqueta de BirdNET -> especie(s) de la Lista Chile con su nombre en español.
// Cuando BirdNET junta dos especies en una clase, se muestran ambas.
function labelInfo(label) {
  const list = appSpecies[label];
  if (list?.length) {
    const names = [...new Set(list.map((s) => s.es))];
    return {
      sci: list[0].sci,
      es: names.join(" / "),
      sciText: list.map((s) => s.sci).join(" / "),
    };
  }
  const [sci, en] = label.split("_");
  return { sci, es: en || sci, sciText: sci };
}

/* ---------- Mapa (Leaflet + OpenStreetMap) ---------- */

function ensureMap() {
  if (!window.L) {
    els.sightingsMap.hidden = true;
    return false;
  }
  if (!map) {
    map = L.map(els.sightingsMap, { scrollWheelZoom: false }).setView([-35.5, -71.5], 4);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    markersLayer = L.layerGroup().addTo(map);
  }
  setTimeout(() => map.invalidateSize(), 50);
  return true;
}

function plotObservations(observations) {
  markersLayer.clearLayers();
  const points = [];
  for (const o of observations) {
    const marker = L.circleMarker([o.lat, o.lng], {
      radius: 6,
      color: "#11221a",
      weight: 1,
      fillColor: "#8cc084",
      fillOpacity: 0.85,
    });
    const popup = el("div");
    popup.append(el("strong", "", formatDate(o.date)), el("br"), document.createTextNode(o.place), el("br"));
    const a = el("a", "", "Ver observación");
    a.href = o.url;
    a.target = "_blank";
    a.rel = "noopener";
    popup.append(a);
    marker.bindPopup(popup);
    markersLayer.addLayer(marker);
    points.push([o.lat, o.lng]);
  }
  // Encuadrar el Chile continental (las islas oceánicas siguen marcadas, pero no definen el zoom)
  const continental = points.filter(([, lng]) => lng > -76);
  const bounds = continental.length ? continental : points;
  setTimeout(() => {
    map.invalidateSize();
    if (bounds.length) map.fitBounds(bounds, { padding: [20, 20], maxZoom: 9 });
  }, 60);
}

/* ---------- Utilidades ---------- */

function creditLine(text, href) {
  const p = el("span", "credit");
  if (!text) return p;
  p.append("Foto: ");
  if (href) {
    const a = el("a", "", text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    p.append(a);
  } else {
    p.append(text);
  }
  return p;
}

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function okJson(res) {
  if (!res.ok) throw new Error(`${res.url}: ${res.status}`);
  return res.json();
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" });
}

function toPct(x) {
  return Math.round(x * 1000) / 10;
}

function fmtPct(x) {
  return `${toPct(x).toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

function setStatus(text, kind = "") {
  els.status.textContent = text;
  els.status.className = `status ${kind}`.trim();
}
