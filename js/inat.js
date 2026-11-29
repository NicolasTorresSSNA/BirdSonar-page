// Cliente mínimo de la API pública de iNaturalist (no requiere clave y permite CORS).
// Docs: https://api.inaturalist.org/v1/docs/

const API = "https://api.inaturalist.org/v1";
export const CHILE_PLACE_ID = 7182;

const cache = new Map();

async function getJson(url) {
  if (cache.has(url)) return cache.get(url);
  const promise = fetch(url).then((res) => {
    if (!res.ok) throw new Error(`iNaturalist respondió ${res.status}`);
    return res.json();
  });
  cache.set(url, promise);
  promise.catch(() => cache.delete(url));
  return promise;
}

function stripHtml(html) {
  const div = document.createElement("div");
  div.innerHTML = html || "";
  return div.textContent.trim();
}

// Información de la especie: nombre usado en Chile, resumen de Wikipedia en español y foto.
export async function getTaxon(taxonId) {
  const data = await getJson(`${API}/taxa/${taxonId}?locale=es&preferred_place_id=${CHILE_PLACE_ID}`);
  const t = data.results[0];
  const photo = t.default_photo;
  return {
    id: t.id,
    commonName: t.preferred_common_name,
    summary: stripHtml(t.wikipedia_summary),
    wikipediaUrl: t.wikipedia_url,
    photo: photo && {
      url: photo.medium_url.replace("/medium.", "/large."),
      attribution: photo.attribution,
    },
    url: `https://www.inaturalist.org/taxa/${t.id}`,
  };
}

// Avistamientos recientes con grado de investigación en Chile (con coordenadas).
export async function getRecentObservations(taxonId, perPage = 200) {
  const params = new URLSearchParams({
    taxon_id: taxonId,
    place_id: CHILE_PLACE_ID,
    quality_grade: "research",
    geo: "true",
    order_by: "observed_on",
    order: "desc",
    per_page: perPage,
  });
  const data = await getJson(`${API}/observations?${params}`);
  return {
    total: data.total_results,
    observations: data.results
      .filter((o) => o.geojson && !o.obscured)
      .map((o) => ({
        lat: o.geojson.coordinates[1],
        lng: o.geojson.coordinates[0],
        date: o.observed_on,
        place: o.place_guess || "",
        url: o.uri,
        user: o.user?.login || "",
      })),
    url: `https://www.inaturalist.org/observations?taxon_id=${taxonId}&place_id=${CHILE_PLACE_ID}`,
  };
}
