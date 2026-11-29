import { decodeAudioFile } from "./audio.js";
import { loadModel, predict, MODEL_INFO } from "./model.js";
import { getTaxon, getRecentObservations } from "./inat.js";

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
};

let currentFile = null;
let currentUrl = null;
let species = {};
let map = null;
let markersLayer = null;
let renderToken = 0;

init();

async function init() {
  els.demoBanner.hidden = !MODEL_INFO.isDemo;

  try {
    const res = await fetch("data/species.json");
    if (!res.ok) throw new Error(res.statusText);
    const list = await res.json();
    species = Object.fromEntries(list.map((s) => [s.id, s]));
    renderSpeciesGrid(list);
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

  els.sampleBtn.addEventListener("click", useSample);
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

/* ---------- Selección de audio ---------- */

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

/* ---------- Análisis ---------- */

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
  const token = ++renderToken;
  const [top, ...rest] = predictions;
  const info = speciesInfo(top.id);
  const pct = toPct(top.confidence);

  // Datos locales (inmediatos)
  els.resultImg.src = info.image;
  els.resultImg.alt = info.commonName;
  els.resultCommon.textContent = info.commonName;
  els.resultScientific.textContent = info.scientificName;
  els.resultNote.textContent = info.description || "";
  els.resultConfidence.textContent = `${pct}% de confianza`;
  els.resultCredit.replaceChildren(creditLine(info.imageCredit, info.imageSource));
  els.resultBar.style.width = "0";
  els.resultInat.hidden = !info.inatTaxonId;
  els.resultInat.href = info.inatTaxonId ? `https://www.inaturalist.org/taxa/${info.inatTaxonId}` : "#";
  els.resultWiki.hidden = true;

  els.alternatives.replaceChildren(
    ...rest.slice(0, 3).map((p) => {
      const s = speciesInfo(p.id);
      const li = el("li");
      const img = el("img");
      img.src = s.image;
      img.alt = "";
      const name = el("span", "alt-name", s.commonName + " ");
      name.append(el("em", "", s.scientificName));
      li.append(img, name, el("span", "alt-pct", `${toPct(p.confidence)}%`));
      return li;
    })
  );

  els.result.hidden = false;
  requestAnimationFrame(() => (els.resultBar.style.width = `${pct}%`));
  els.result.scrollIntoView({ behavior: "smooth", block: "start" });

  // Datos en vivo de iNaturalist
  if (info.inatTaxonId) {
    enrichWithInat(info, token);
  } else {
    els.sightingsTotal.textContent = "";
    els.sightingsList.replaceChildren();
  }
}

async function enrichWithInat(info, token) {
  const mapReady = ensureMap();
  els.sightingsTotal.textContent = "Cargando avistamientos…";
  els.sightingsList.replaceChildren();
  if (markersLayer) markersLayer.clearLayers();

  const [taxonRes, obsRes] = await Promise.allSettled([
    getTaxon(info.inatTaxonId),
    getRecentObservations(info.inatTaxonId),
  ]);
  if (token !== renderToken) return; // llegó un resultado más nuevo

  if (taxonRes.status === "fulfilled") {
    const t = taxonRes.value;
    if (t.summary) els.resultNote.textContent = t.summary;
    if (t.wikipediaUrl) {
      els.resultWiki.href = t.wikipediaUrl.replace(/^http:/, "https:");
      els.resultWiki.hidden = false;
    }
  } else {
    console.warn(taxonRes.reason);
  }

  if (obsRes.status === "fulfilled") {
    const { total, observations, url } = obsRes.value;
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
  } else {
    console.warn(obsRes.reason);
    els.sightingsTotal.textContent = "No se pudieron cargar los avistamientos.";
  }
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
  // El contenedor estaba oculto: recalcular tamaño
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
    popup.append(el("strong", "", formatDate(o.date)), el("br"), document.createTextNode(o.place));
    popup.append(el("br"));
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

function speciesInfo(id) {
  return (
    species[id] || {
      id,
      commonName: id,
      scientificName: "",
      image: "assets/img/logo-dark.png",
      imageCredit: "",
    }
  );
}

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

function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" });
}

function toPct(x) {
  return Math.round(x * 1000) / 10;
}

function setStatus(text, kind = "") {
  els.status.textContent = text;
  els.status.className = `status ${kind}`.trim();
}
