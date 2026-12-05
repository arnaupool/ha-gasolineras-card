/*
 * Gasolineras Card for Home Assistant.
 *
 * Shows the cheapest fuel stations around a position, using the open price
 * API of the Spanish Ministry for the Ecological Transition (MITECO).
 * The browser downloads only the provinces that intersect the search radius,
 * so the exact position never leaves the device.
 *
 * License: MIT.
 */

export const VERSION = '1.2.0';

const CARD_TAG = 'gasolineras-card';
const EDITOR_TAG = 'gasolineras-card-editor';

const API_URL =
  'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/';

const CACHE_PREFIX = 'gasolineras-card:v1:';
const CACHE_INDEX_KEY = CACHE_PREFIX + 'index';
const RADIUS_KEY = CACHE_PREFIX + 'radius';
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_PROVINCES = 6;
const FETCH_TIMEOUT_MS = 20 * 1000;
// While the service fails, retries wait 1, 2, 4, 8 and then 15 minutes.
const BACKOFF_BASE_MS = 60 * 1000;
const BACKOFF_MAX_MS = 15 * 60 * 1000;
// Opening the app or getting the network back retries at once, but not more often than this.
const WAKE_RETRY_MIN_MS = 15 * 1000;
// A download with far fewer stations than a recent copy is treated as a broken answer.
const SHRINK_RATIO = 0.5;
const SHRINK_CHECK_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const MOVE_THRESHOLD_KM = 0.3;
const BOUNDS_MARGIN_KM = 5;
const NEAREST_TOWN_MAX_KM = 15;
const MAX_RADIUS_KM = 50;
const MAX_COUNT = 20;

// Bounding box [south, west, north, east] of the stations of each province,
// keyed by the ministry's IDProvincia. Regenerate with `npm run bounds`.
// BEGIN PROVINCE_BOUNDS
export const PROVINCE_BOUNDS = {
  '10': [39.132, -7.299, 40.385, -5.198],
  '11': [36.018, -6.433, 36.935, -5.163],
  '12': [39.74, -0.704, 40.664, 0.476],
  '13': [38.431, -4.973, 39.461, -2.691],
  '14': [37.226, -5.444, 38.573, -4.1],
  '15': [42.554, -9.266, 43.732, -7.845],
  '16': [39.325, -3.084, 40.451, -1.272],
  '17': [41.675, 1.922, 42.463, 3.277],
  '18': [36.699, -4.285, 37.984, -2.333],
  '19': [40.298, -3.455, 41.215, -1.683],
  '20': [42.949, -2.536, 43.357, -1.752],
  '21': [37.02, -7.41, 38.139, -6.22],
  '22': [41.413, -0.787, 42.774, 0.732],
  '23': [37.411, -4.262, 38.415, -2.557],
  '24': [42.076, -6.922, 43.015, -4.978],
  '25': [41.365, 0.393, 42.833, 1.846],
  '26': [41.982, -3.014, 42.576, -1.726],
  '27': [42.474, -7.93, 43.688, -7.017],
  '28': [40.02, -4.477, 41.135, -3.112],
  '29': [36.332, -5.337, 37.268, -3.876],
  '30': [37.388, -1.974, 38.621, -0.707],
  '31': [41.926, -2.375, 43.31, -0.939],
  '32': [41.825, -8.247, 42.514, -6.978],
  '33': [43.038, -7.149, 43.609, -4.557],
  '34': [41.786, -4.967, 42.895, -4.075],
  '35': [27.753, -15.796, 29.149, -13.464],
  '36': [41.91, -8.884, 42.794, -7.941],
  '37': [40.34, -6.825, 41.237, -5.2],
  '38': [27.705, -18.012, 28.832, -16.208],
  '39': [42.805, -4.607, 43.486, -3.154],
  '40': [40.713, -4.7, 41.44, -3.383],
  '41': [36.853, -6.324, 38.091, -4.677],
  '42': [41.168, -3.193, 42.028, -1.926],
  '43': [40.533, 0.284, 41.539, 1.625],
  '44': [40.063, -1.652, 41.22, 0.215],
  '45': [39.354, -5.333, 40.245, -2.989],
  '46': [38.736, -1.438, 40.128, -0.072],
  '47': [41.18, -5.331, 42.162, -4.113],
  '48': [42.986, -3.356, 43.42, -2.495],
  '49': [41.171, -6.839, 42.09, -5.317],
  '50': [41.117, -2.123, 42.491, 0.251],
  '51': [35.879, -5.337, 35.895, -5.3],
  '52': [35.269, -2.949, 35.291, -2.936],
  '01': [42.49, -3.123, 43.149, -2.312],
  '02': [38.151, -2.752, 39.368, -0.943],
  '03': [37.859, -1.047, 38.859, 0.187],
  '04': [36.709, -3.004, 37.86, -1.664],
  '05': [40.139, -5.517, 41.133, -4.333],
  '06': [38.028, -7.169, 39.364, -4.947],
  '07': [38.708, 1.297, 40.008, 4.272],
  '08': [41.201, 1.399, 42.246, 2.756],
  '09': [41.573, -4.246, 43.167, -2.696],
};
// END PROVINCE_BOUNDS

export const FUELS = {
  diesel: { field: 'Precio Gasoleo A', icon: 'mdi:barrel', unit: 'l' },
  diesel_premium: { field: 'Precio Gasoleo Premium', icon: 'mdi:barrel', unit: 'l' },
  diesel_b: { field: 'Precio Gasoleo B', icon: 'mdi:tractor', unit: 'l' },
  renewable_diesel: { field: 'Precio Diésel Renovable', icon: 'mdi:leaf', unit: 'l' },
  gasoline_95: { field: 'Precio Gasolina 95 E5', icon: 'mdi:gas-station', unit: 'l' },
  gasoline_95_premium: { field: 'Precio Gasolina 95 E5 Premium', icon: 'mdi:gas-station', unit: 'l' },
  gasoline_98: { field: 'Precio Gasolina 98 E5', icon: 'mdi:gas-station', unit: 'l' },
  lpg: { field: 'Precio Gases licuados del petróleo', icon: 'mdi:propane-tank', unit: 'l' },
  cng: { field: 'Precio Gas Natural Comprimido', icon: 'mdi:gas-cylinder', unit: 'kg' },
  lng: { field: 'Precio Gas Natural Licuado', icon: 'mdi:gas-cylinder', unit: 'kg' },
  hydrogen: { field: 'Precio Hidrogeno', icon: 'mdi:hydrogen-station', unit: 'kg' },
  adblue: { field: 'Precio Adblue', icon: 'mdi:water', unit: 'l' },
};
const FUEL_KEYS = Object.keys(FUELS);

export const MAPS = {
  google: (lat, lon) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving`,
  apple: (lat, lon) => `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`,
  waze: (lat, lon) => `https://waze.com/ul?ll=${lat},${lon}&navigate=yes`,
};

export const DEFAULTS = {
  entity: '',
  title: '',
  fuels: ['diesel', 'gasoline_95'],
  radius: 10,
  radius_options: [5, 10, 20, 30],
  count: 5,
  maps: 'google',
  show_average: true,
  show_hours: true,
  accent_color: '',
};

const I18N = {
  es: {
    locating: 'Buscando gasolineras...',
    no_position: 'No hay posición GPS. Elige una entidad de ubicación en la configuración de la tarjeta.',
    entity_no_position: 'La entidad {entity} no tiene posición GPS.',
    outside: 'La posición está fuera de España: no hay datos.',
    none: 'Ninguna gasolinera a {radius} km.',
    error: 'No se han podido cargar los precios ({error}).',
    stale: 'No se han podido actualizar los precios ({error}). Se muestran los guardados {age}.',
    err_unreachable: 'el servicio del Ministerio no responde',
    err_timeout: 'el servicio del Ministerio tarda demasiado en responder',
    err_http: 'el servicio del Ministerio ha devuelto el error {code}',
    auto_retry: 'Se reintentará automáticamente.',
    err_invalid: 'el servicio del Ministerio ha devuelto datos no válidos',
    err_incomplete: 'el servicio del Ministerio ha devuelto datos incompletos',
    partial: 'Faltan gasolineras de parte de la zona porque no se han podido descargar ({error}).',
    average: 'media {price} · {count} gasolineras',
    vs_average: '{diff} vs media',
    refresh: 'Actualizar',
    open_maps: 'Cómo llegar a {name}',
    source: 'Precios: Ministerio para la Transición Ecológica',
    fuels: {
      diesel: 'Diésel', diesel_premium: 'Diésel premium', diesel_b: 'Gasóleo B', renewable_diesel: 'Diésel renovable',
      gasoline_95: 'Gasolina 95', gasoline_95_premium: 'Gasolina 95 premium', gasoline_98: 'Gasolina 98',
      lpg: 'GLP', cng: 'GNC', lng: 'GNL', hydrogen: 'Hidrógeno', adblue: 'AdBlue',
    },
    editor: {
      entity: 'Ubicación (vacío: la persona del usuario que ha iniciado sesión)',
      title: 'Título',
      fuels: 'Combustibles',
      radius: 'Radio inicial (km)',
      count: 'Gasolineras por combustible',
      maps: 'App de mapas',
      show_average: 'Mostrar la media de la zona',
      show_hours: 'Mostrar el horario',
      accent_color: 'Color de acento (hex, opcional)',
    },
  },
  ca: {
    locating: 'Cercant gasolineres...',
    no_position: 'No hi ha posició GPS. Tria una entitat d\'ubicació a la configuració de la targeta.',
    entity_no_position: 'L\'entitat {entity} no té posició GPS.',
    outside: 'La posició és fora d\'Espanya: no hi ha dades.',
    none: 'Cap gasolinera a {radius} km.',
    error: 'No s\'han pogut carregar els preus ({error}).',
    stale: 'No s\'han pogut actualitzar els preus ({error}). Es mostren els desats {age}.',
    err_unreachable: 'el servei del Ministeri no respon',
    err_timeout: 'el servei del Ministeri tarda massa a respondre',
    err_http: 'el servei del Ministeri ha retornat l\'error {code}',
    auto_retry: 'Es tornarà a provar automàticament.',
    err_invalid: 'el servei del Ministeri ha retornat dades no vàlides',
    err_incomplete: 'el servei del Ministeri ha retornat dades incompletes',
    partial: 'Falten gasolineres d\'una part de la zona perquè no s\'han pogut descarregar ({error}).',
    average: 'mitjana {price} · {count} gasolineres',
    vs_average: '{diff} vs mitjana',
    refresh: 'Actualitza',
    open_maps: 'Com arribar a {name}',
    source: 'Preus: Ministeri per a la Transició Ecològica',
    fuels: {
      diesel: 'Dièsel', diesel_premium: 'Dièsel prèmium', diesel_b: 'Gasoli B', renewable_diesel: 'Dièsel renovable',
      gasoline_95: 'Gasolina 95', gasoline_95_premium: 'Gasolina 95 prèmium', gasoline_98: 'Gasolina 98',
      lpg: 'GLP', cng: 'GNC', lng: 'GNL', hydrogen: 'Hidrogen', adblue: 'AdBlue',
    },
    editor: {
      entity: 'Ubicació (buit: la persona de l\'usuari que ha iniciat sessió)',
      title: 'Títol',
      fuels: 'Combustibles',
      radius: 'Radi inicial (km)',
      count: 'Gasolineres per combustible',
      maps: 'App de mapes',
      show_average: 'Mostra la mitjana de la zona',
      show_hours: 'Mostra l\'horari',
      accent_color: 'Color d\'accent (hex, opcional)',
    },
  },
  en: {
    locating: 'Looking for fuel stations...',
    no_position: 'No GPS position. Pick a location entity in the card settings.',
    entity_no_position: 'Entity {entity} has no GPS position.',
    outside: 'The position is outside Spain: no data.',
    none: 'No fuel station within {radius} km.',
    error: 'Could not load prices ({error}).',
    stale: 'Prices could not be updated ({error}). Showing prices saved {age}.',
    err_unreachable: 'the ministry service is not responding',
    err_timeout: 'the ministry service is taking too long to respond',
    err_http: 'the ministry service returned error {code}',
    auto_retry: 'It will retry automatically.',
    err_invalid: 'the ministry service returned invalid data',
    err_incomplete: 'the ministry service returned incomplete data',
    partial: 'Part of the area is missing because its stations could not be downloaded ({error}).',
    average: 'average {price} · {count} stations',
    vs_average: '{diff} vs average',
    refresh: 'Refresh',
    open_maps: 'Directions to {name}',
    source: 'Prices: Spanish Ministry for the Ecological Transition',
    fuels: {
      diesel: 'Diesel', diesel_premium: 'Premium diesel', diesel_b: 'Agricultural diesel (B)', renewable_diesel: 'Renewable diesel',
      gasoline_95: 'Petrol 95', gasoline_95_premium: 'Premium petrol 95', gasoline_98: 'Petrol 98',
      lpg: 'LPG', cng: 'CNG', lng: 'LNG', hydrogen: 'Hydrogen', adblue: 'AdBlue',
    },
    editor: {
      entity: 'Location (empty: the person of the logged-in user)',
      title: 'Title',
      fuels: 'Fuels',
      radius: 'Initial radius (km)',
      count: 'Stations per fuel',
      maps: 'Maps app',
      show_average: 'Show the area average',
      show_hours: 'Show opening hours',
      accent_color: 'Accent color (hex, optional)',
    },
  },
};

// ---------------------------------------------------------------------------
// Pure helpers (exported for the tests).
// ---------------------------------------------------------------------------

export function languageOf(hass) {
  const lang = String((hass && ((hass.locale && hass.locale.language) || hass.language)) || 'es').toLowerCase();
  if (lang.startsWith('ca')) return 'ca';
  if (lang.startsWith('en')) return 'en';
  return 'es';
}

// "hace 3 horas" / "fa 3 hores" / "3 hours ago", never less than one minute.
export function relativeAge(timestamp, lang, now = Date.now()) {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'always' });
  const minutes = Math.max(1, Math.round((now - timestamp) / 60000));
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 48) return rtf.format(-hours, 'hour');
  return rtf.format(-Math.round(hours / 24), 'day');
}

// Human wording for the loader's error codes ('unreachable', 'timeout', 'HTTP 503', ...).
export function describeError(error, t) {
  const text = String(error || '');
  if (text === 'unreachable') return t.err_unreachable;
  if (text === 'timeout') return t.err_timeout;
  if (text === 'invalid') return t.err_invalid;
  if (text === 'incomplete') return t.err_incomplete;
  const http = /^HTTP (\d+)$/.exec(text);
  if (http) return format(t.err_http, { code: http[1] });
  return text;
}

export function format(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value == null ? '' : value).trim().replace(',', '.');
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = (x) => (x * Math.PI) / 180;
  const h =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function provincesFor(lat, lon, radiusKm, bounds = PROVINCE_BOUNDS) {
  const marginKm = radiusKm + BOUNDS_MARGIN_KM;
  const dLat = marginKm / 111.32;
  const dLon = marginKm / (111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return Object.keys(bounds).filter((id) => {
    const [s, w, n, e] = bounds[id];
    return lat >= s - dLat && lat <= n + dLat && lon >= w - dLon && lon <= e + dLon;
  });
}

// Collapses repeated spaces and drops the stray trailing commas some records carry.
export function cleanText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim();
}

// Station tuple kept in the cache: [lat, lon, brand, address, town, hours, prices[]]
// where prices follows the order of FUEL_KEYS and holds null when not sold.
export function compactResponse(json) {
  if (!json || !Array.isArray(json.ListaEESSPrecio)) throw new Error('invalid');
  // The service reports its own failures in this field while still answering 200.
  if (json.ResultadoConsulta !== undefined && String(json.ResultadoConsulta).trim().toUpperCase() !== 'OK') {
    throw new Error('invalid');
  }
  const stations = [];
  for (const s of json.ListaEESSPrecio) {
    const lat = parseNumber(s['Latitud']);
    const lon = parseNumber(s['Longitud (WGS84)']);
    if (lat === null || lon === null || (lat === 0 && lon === 0)) continue;
    const prices = FUEL_KEYS.map((k) => {
      const p = parseNumber(s[FUELS[k].field]);
      return p !== null && p > 0 ? p : null;
    });
    if (prices.every((p) => p === null)) continue;
    stations.push([lat, lon, cleanText(s['Rótulo']), cleanText(s['Dirección']), cleanText(s['Municipio'] || s['Localidad']), cleanText(s['Horario']), prices]);
  }
  return { t: Date.now(), date: json.Fecha || '', stations };
}

export function rankStations(stations, lat, lon, radiusKm, fuels, count) {
  const near = [];
  let closest = null;
  for (const s of stations) {
    const distance = haversineKm(lat, lon, s[0], s[1]);
    if (distance <= radiusKm) near.push({ s, distance });
    if (!closest || distance < closest.distance) closest = { s, distance };
  }
  const groups = fuels.map((fuel) => {
    const i = FUEL_KEYS.indexOf(fuel);
    const list = [];
    let sum = 0;
    for (const { s, distance } of near) {
      const price = s[6][i];
      if (price === null || price === undefined) continue;
      list.push({ price, distance, lat: s[0], lon: s[1], brand: s[2], address: s[3], town: s[4], hours: s[5] });
      sum += price;
    }
    list.sort((a, b) => a.price - b.price || a.distance - b.distance);
    return { fuel, total: list.length, average: list.length ? sum / list.length : null, top: list.slice(0, count) };
  });
  const nearestTown = closest && closest.distance <= NEAREST_TOWN_MAX_KM ? closest.s[4] : '';
  return { groups, nearestTown };
}

export function titleCase(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/(^|[\s\-/(.'"])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
}

// Brands are often acronyms (BP, GM, ...): short words keep their capitals.
export function brandCase(text) {
  return String(text || '')
    .split(' ')
    .map((word) => (word.length <= 3 ? word.toUpperCase() : titleCase(word)))
    .join(' ');
}

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Readable text color for a hex background, or null when it is not a hex color.
export function textColorFor(color) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return luminance > 0.4 ? '#1c1b1f' : '#ffffff';
}

const isInt = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

export function normalizeConfig(config) {
  if (!config || typeof config !== 'object') throw new Error('Invalid configuration');
  const c = { ...DEFAULTS, ...config };
  const fuels = [...new Set(Array.isArray(c.fuels) ? c.fuels : [c.fuels])];
  const unknown = fuels.filter((f) => !FUELS[f]);
  if (!fuels.length || unknown.length) {
    throw new Error(`Unknown fuel "${unknown.join(', ')}". Valid fuels: ${FUEL_KEYS.join(', ')}`);
  }
  const radius = Number(c.radius);
  if (!isInt(radius, 1, MAX_RADIUS_KM)) throw new Error(`radius must be a whole number between 1 and ${MAX_RADIUS_KM}`);
  if (!Array.isArray(c.radius_options)) throw new Error('radius_options must be a list of numbers');
  const options = c.radius_options.map(Number);
  if (options.some((r) => !isInt(r, 1, MAX_RADIUS_KM))) {
    throw new Error(`radius_options must hold whole numbers between 1 and ${MAX_RADIUS_KM}`);
  }
  const radiusOptions = [...new Set([...options, radius])].sort((a, b) => a - b);
  const count = Number(c.count);
  if (!isInt(count, 1, MAX_COUNT)) throw new Error(`count must be a whole number between 1 and ${MAX_COUNT}`);
  if (!MAPS[c.maps]) throw new Error(`maps must be one of: ${Object.keys(MAPS).join(', ')}`);
  if (c.entity && typeof c.entity !== 'string') throw new Error('entity must be an entity id');
  return {
    ...c,
    entity: c.entity || '',
    title: String(c.title || ''),
    fuels,
    radius,
    radius_options: radiusOptions,
    count,
    show_average: c.show_average !== false,
    show_hours: c.show_hours !== false,
    accent_color: String(c.accent_color || '').trim(),
  };
}

export function positionOf(state) {
  if (!state || !state.attributes) return null;
  const { latitude, longitude } = state.attributes;
  return typeof latitude === 'number' && typeof longitude === 'number' ? [latitude, longitude] : null;
}

// ---------------------------------------------------------------------------
// Data loading: per-province download, shared between cards, cached in
// localStorage with a size cap. A failed download falls back to stale cache.
//
// Self-healing while the ministry service is down:
// - Automatic loads back off (1, 2, 4, 8, then 15 minutes) and answer from the
//   saved copy in between, so a long outage does not hammer the service.
// - A broken answer (an HTML page, an error flag, far fewer stations than the
//   saved copy) never overwrites good saved prices.
// - A damaged cache entry or index is repaired instead of blocking the cache.
// ---------------------------------------------------------------------------

const inflight = new Map();

// Shared by every card on the page.
const health = { failures: 0, error: null, retryAt: 0 };

export function serviceHealth() {
  return { ...health };
}

export function resetServiceHealth() {
  health.failures = 0;
  health.error = null;
  health.retryAt = 0;
}

export function backoffDelay(failures) {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1));
}

function markFailure(error) {
  health.error = error;
  // Provinces failing in the same round count once.
  if (Date.now() < health.retryAt) return;
  health.failures += 1;
  // Some jitter so that devices that lost the service together do not retry together.
  health.retryAt = Date.now() + backoffDelay(health.failures) * (0.9 + Math.random() * 0.2);
}

function storage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch (e) {
    return null; // Access can throw in sandboxed or private contexts.
  }
}

const provinceOfKey = (key) => {
  const id = key && key.startsWith(CACHE_PREFIX) ? key.slice(CACHE_PREFIX.length) : '';
  return /^\d{2}$/.test(id) ? id : null;
};

function cacheRead(province) {
  const ls = storage();
  if (!ls) return null;
  const key = CACHE_PREFIX + province;
  try {
    const raw = ls.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value && Array.isArray(value.stations) && Number.isFinite(value.t)) return value;
  } catch (e) {
    // Damaged entry: dropped below.
  }
  try {
    ls.removeItem(key); // Download it again instead of failing on it forever.
  } catch (e) {
    // Blocked storage: nothing to repair.
  }
  return null;
}

// Download time of each stored province. Entries missing from the index (after a
// damaged index was reset) get time 0, so they are the first to be evicted.
function readIndex(ls) {
  let index = null;
  try {
    index = JSON.parse(ls.getItem(CACHE_INDEX_KEY) || '{}');
  } catch (e) {
    index = null;
  }
  if (!index || typeof index !== 'object' || Array.isArray(index)) index = {};
  const stored = [];
  for (let i = 0; i < ls.length; i++) {
    const id = provinceOfKey(ls.key(i));
    if (id) stored.push(id);
  }
  const clean = {};
  for (const id of stored) clean[id] = Number.isFinite(index[id]) ? index[id] : 0;
  return clean;
}

function cacheWrite(province, data) {
  const ls = storage();
  if (!ls) return;
  try {
    const index = readIndex(ls);
    delete index[province];
    // Oldest first.
    const others = Object.keys(index).sort((a, b) => index[a] - index[b]);
    while (others.length >= CACHE_MAX_PROVINCES) {
      const old = others.shift();
      ls.removeItem(CACHE_PREFIX + old);
      delete index[old];
    }
    const text = JSON.stringify(data);
    for (;;) {
      try {
        ls.setItem(CACHE_PREFIX + province, text);
        index[province] = data.t;
        break;
      } catch (e) {
        // Storage full: free the oldest other province and try again.
        if (!others.length) break;
        const old = others.shift();
        ls.removeItem(CACHE_PREFIX + old);
        delete index[old];
      }
    }
    ls.setItem(CACHE_INDEX_KEY, JSON.stringify(index));
  } catch (e) {
    // Storage blocked: the data is still used for this session.
  }
}

async function fetchProvince(province) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(API_URL + encodeURIComponent(province), { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return compactResponse(await response.json());
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('timeout');
    // A maintenance page served with status 200 is not JSON.
    if (e instanceof SyntaxError) throw new Error('invalid');
    // fetch rejects with a TypeError when the server is unreachable, and also when it
    // answers with an error page that lacks CORS headers (the ministry's 503 page does).
    if (e instanceof TypeError) throw new Error('unreachable');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// A service coming back from an outage can answer before its data is complete.
export function checkComplete(data, previous, now = Date.now()) {
  if (!data.stations.length) throw new Error('incomplete');
  if (
    previous &&
    now - previous.t < SHRINK_CHECK_MAX_AGE_MS &&
    data.stations.length < previous.stations.length * SHRINK_RATIO
  ) {
    throw new Error('incomplete');
  }
}

// Options: force skips the fresh cache and the back-off (the refresh button);
// retry only skips the back-off (the app came back to the foreground or online).
export function loadProvince(province, options = {}) {
  const { force = false, retry = false } = typeof options === 'boolean' ? { force: options } : options;
  const cached = cacheRead(province);
  if (!force && cached && Date.now() - cached.t < CACHE_TTL_MS) return Promise.resolve(cached);
  if (inflight.has(province)) return inflight.get(province);
  if (!force && !retry && Date.now() < health.retryAt) {
    if (cached) return Promise.resolve({ ...cached, stale: true, error: health.error });
    return Promise.reject(new Error(health.error || 'unreachable'));
  }
  const job = fetchProvince(province)
    .then((data) => {
      checkComplete(data, cached);
      cacheWrite(province, data);
      resetServiceHealth();
      return data;
    })
    .catch((error) => {
      const message = (error && error.message) || String(error);
      markFailure(message);
      if (cached) return { ...cached, stale: true, error: message };
      throw new Error(message);
    })
    .finally(() => inflight.delete(province));
  inflight.set(province, job);
  return job;
}

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

const STYLE = `
  :host {
    --gc-accent: var(--gasolineras-accent-color, var(--primary-color));
    --gc-on-accent: var(--gasolineras-on-accent-color, var(--text-primary-color, #fff));
  }
  ha-card { padding: 12px 14px 10px; }
  .title { font-size: 18px; font-weight: 600; margin: 2px 2px 10px; }
  .bar { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
  .loc { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; font-size: 16px; font-weight: 600; }
  .loc span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .loc ha-icon { --mdc-icon-size: 20px; color: var(--gc-accent); flex: none; }
  .chips { display: flex; gap: 6px; }
  button { font: inherit; color: var(--primary-text-color); border: none; cursor: pointer; }
  .chip { flex: 1; border-radius: 16px; padding: 7px 0; font-size: 13px; background: var(--secondary-background-color); }
  .chip.on { background: var(--gc-accent); color: var(--gc-on-accent); font-weight: 600; }
  .refresh { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; flex: none; padding: 0;
    background: var(--secondary-background-color); }
  .refresh ha-icon { --mdc-icon-size: 18px; }
  .refresh.busy ha-icon { animation: spin 1s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .sec { margin-top: 14px; }
  .sec-h { display: flex; align-items: center; gap: 8px; margin: 0 4px 8px; }
  .sec-h ha-icon { --mdc-icon-size: 20px; color: var(--gc-accent); }
  .sec-h .name { font-size: 16px; font-weight: 700; flex: 1; }
  .sec-h .avg { font-size: 12px; color: var(--secondary-text-color); text-align: right; }
  .row { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 10px; margin-bottom: 6px; border-radius: 22px;
    background: var(--secondary-background-color); }
  .rank { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; font-weight: 700;
    flex: none; background: var(--card-background-color, var(--ha-card-background)); color: var(--secondary-text-color); }
  .row.best .rank { background: var(--gc-accent); color: var(--gc-on-accent); }
  .info { flex: 1; min-width: 0; }
  .brand { font-weight: 600; font-size: 14px; }
  .brand, .sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 12px; color: var(--secondary-text-color); }
  .price { text-align: right; flex: none; }
  .value { font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .row.best .value { color: var(--gc-accent); }
  .value small { font-size: 11px; font-weight: 500; color: var(--secondary-text-color); margin-left: 2px; }
  .diff { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--secondary-text-color); }
  .diff.below { color: var(--success-color, #43a047); }
  .go { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; flex: none; text-decoration: none;
    background: var(--gc-accent); color: var(--gc-on-accent); }
  .go ha-icon { --mdc-icon-size: 22px; }
  .msg { padding: 18px 8px; text-align: center; color: var(--secondary-text-color); }
  .warn { display: flex; align-items: flex-start; gap: 8px; margin-top: 12px; padding: 10px 12px; border-radius: 14px;
    font-size: 13px; line-height: 1.35; color: var(--primary-text-color);
    background: color-mix(in srgb, var(--warning-color, #ffa600) 18%, transparent);
    border: 1px solid color-mix(in srgb, var(--warning-color, #ffa600) 55%, transparent); }
  .warn ha-icon { --mdc-icon-size: 20px; color: var(--warning-color, #ffa600); flex: none; }
  .foot { margin-top: 8px; font-size: 11px; color: var(--secondary-text-color); text-align: center; }
`;

function register() {
  const formatters = new Map();
  const numberFormat = (lang, digits) => {
    const key = lang + digits;
    if (!formatters.has(key)) {
      formatters.set(key, new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }));
    }
    return formatters.get(key);
  };

  class GasolinerasCard extends HTMLElement {
    constructor() {
      super();
      this._token = 0;
      this._lastAttempt = 0;
      this._retryTimer = null;
      this._onWake = () => this._wake();
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>${STYLE}</style><ha-card><div id="content"></div></ha-card>`;
      this.shadowRoot.addEventListener('click', (ev) => this._onClick(ev));
    }

    connectedCallback() {
      window.addEventListener('online', this._onWake);
      document.addEventListener('visibilitychange', this._onWake);
      if (this._needsRetry()) this._scheduleRetry();
    }

    disconnectedCallback() {
      window.removeEventListener('online', this._onWake);
      document.removeEventListener('visibilitychange', this._onWake);
      this._clearRetry();
    }

    static getConfigElement() {
      return document.createElement(EDITOR_TAG);
    }

    static getStubConfig() {
      return {};
    }

    setConfig(config) {
      this._config = normalizeConfig(config);
      let saved = null;
      try {
        const ls = storage();
        saved = ls ? Number(ls.getItem(RADIUS_KEY)) : null;
      } catch (e) {
        saved = null;
      }
      this._radius = this._config.radius_options.includes(saved) ? saved : this._config.radius;
      this._personCache = null;
      this._result = null;
      this._origin = null;
      this._loadedAt = 0;
      this._applyAccent();
      if (this._hass) this._update(true);
      else this._render();
    }

    set hass(hass) {
      this._hass = hass;
      this._update(false);
    }

    getCardSize() {
      return 2 + this._config.fuels.length * (this._config.count + 1);
    }

    getGridOptions() {
      return { columns: 12, min_columns: 6 };
    }

    _applyAccent() {
      const accent = this._config.accent_color;
      if (accent) {
        this.style.setProperty('--gasolineras-accent-color', accent);
        const text = textColorFor(accent);
        if (text) this.style.setProperty('--gasolineras-on-accent-color', text);
        else this.style.removeProperty('--gasolineras-on-accent-color');
      } else {
        this.style.removeProperty('--gasolineras-accent-color');
        this.style.removeProperty('--gasolineras-on-accent-color');
      }
    }

    // Where to search: the configured entity, or the person linked to the logged-in user.
    _resolveSource() {
      const states = this._hass.states;
      if (this._config.entity) {
        const st = states[this._config.entity];
        return { id: this._config.entity, name: (st && st.attributes.friendly_name) || '', position: positionOf(st) };
      }
      const uid = this._hass.user && this._hass.user.id;
      if (!uid) return null;
      if (!this._personCache || this._personCache.uid !== uid) {
        const id = Object.keys(states).find((k) => k.startsWith('person.') && states[k].attributes.user_id === uid) || null;
        this._personCache = { uid, id };
      }
      const st = this._personCache.id && states[this._personCache.id];
      return st ? { id: this._personCache.id, name: st.attributes.friendly_name || '', position: positionOf(st) } : null;
    }

    _update(force) {
      if (!this._config || !this._hass) return;
      const source = this._resolveSource();
      const previous = this._source;
      this._source = source;
      if (!source || !source.position) {
        this._render();
        return;
      }
      const [lat, lon] = source.position;
      const now = Date.now();
      const moved = !this._origin || haversineKm(this._origin[0], this._origin[1], lat, lon) > MOVE_THRESHOLD_KM;
      const stale =
        now - this._loadedAt > CACHE_TTL_MS &&
        !this._loading &&
        now - this._lastAttempt > WAKE_RETRY_MIN_MS &&
        now >= serviceHealth().retryAt;
      if (force || moved || stale) this._load(false);
      else if (!previous || previous.name !== source.name) this._render();
    }

    // Something on screen is not up to date and should be fetched again by itself.
    _needsRetry() {
      if (this._error) return this._error !== 'outside';
      return Boolean(this._result && this._result.problem);
    }

    _clearRetry() {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }

    // Retries when the back-off expires, without waiting for Home Assistant to push an update.
    _scheduleRetry() {
      this._clearRetry();
      const wait = Math.max(WAKE_RETRY_MIN_MS, serviceHealth().retryAt - Date.now());
      this._retryTimer = setTimeout(() => {
        this._retryTimer = null;
        if (this.isConnected && !this._loading) this._load(false);
      }, wait);
    }

    // Back to the foreground or back online: retry now if the data is not up to date.
    _wake() {
      if (document.visibilityState === 'hidden' || this._loading || !this.isConnected) return;
      if (Date.now() - this._lastAttempt < WAKE_RETRY_MIN_MS) return;
      if (this._needsRetry()) this._load(false, true);
      else if (Date.now() - this._loadedAt > CACHE_TTL_MS) this._load(false);
    }

    async _load(force, retry = false) {
      const source = this._source;
      if (!source || !source.position) return;
      const [lat, lon] = source.position;
      const radius = this._radius;
      const token = ++this._token;
      this._origin = [lat, lon];
      this._loading = true;
      this._lastAttempt = Date.now();
      this._render();

      let result = null;
      let error = null;
      let date = '';
      let staleSince = 0; // Oldest download time among provinces served from cache after a failure.
      let missing = false; // A province could not be loaded at all.
      const provinces = provincesFor(lat, lon, radius);
      if (!provinces.length) {
        error = 'outside';
      } else {
        const settled = await Promise.allSettled(provinces.map((p) => loadProvince(p, { force, retry })));
        const stations = [];
        for (const r of settled) {
          if (r.status === 'fulfilled') {
            for (const s of r.value.stations) stations.push(s);
            if (r.value.stale) {
              staleSince = staleSince ? Math.min(staleSince, r.value.t) : r.value.t;
              if (!error) error = r.value.error;
            }
            if (!date) date = r.value.date;
          } else {
            missing = true;
            if (!error) error = (r.reason && r.reason.message) || String(r.reason);
          }
        }
        if (settled.some((r) => r.status === 'fulfilled')) {
          result = rankStations(stations, lat, lon, radius, this._config.fuels, this._config.count);
        }
      }
      if (token !== this._token) return; // A newer request superseded this one.
      this._loading = false;
      if (result) {
        const degraded = Boolean(staleSince || missing);
        this._result = {
          ...result,
          radius,
          date,
          fetchedAt: staleSince || Date.now(),
          staleSince,
          missing,
          problem: degraded ? error || 'error' : null,
        };
        // Degraded data is retried on the back-off schedule instead of waiting for the cache TTL.
        this._loadedAt = degraded ? 0 : Date.now();
        this._error = null;
      } else {
        if (error === 'outside') this._result = null;
        this._error = error;
        this._loadedAt = 0;
      }
      if (this._needsRetry()) this._scheduleRetry();
      else this._clearRetry();
      this._render();
    }

    _onClick(ev) {
      const chip = ev.target.closest('[data-radius]');
      if (chip) {
        this._radius = Number(chip.dataset.radius);
        try {
          const ls = storage();
          if (ls) ls.setItem(RADIUS_KEY, String(this._radius));
        } catch (e) {
          // Not persisted: the choice still applies to this view.
        }
        this._load(false);
        return;
      }
      if (ev.target.closest('.refresh')) this._load(true);
    }

    _render() {
      const root = this.shadowRoot.getElementById('content');
      if (!this._config) return;
      const lang = languageOf(this._hass);
      const t = I18N[lang];
      const price = numberFormat(lang, 3);
      const km = numberFormat(lang, 1);
      const source = this._source;
      const result = this._result;
      const town = result && result.nearestTown ? titleCase(result.nearestTown) : '';
      const label = [source && source.name, town].filter(Boolean).join(' · ');

      let html = this._config.title ? `<div class="title">${escapeHtml(this._config.title)}</div>` : '';
      // Radius chips stay visible abroad: a bigger radius can reach Spain from near the border.
      if (source && source.position) {
        html += `<div class="bar"><div class="loc"><ha-icon icon="mdi:crosshairs-gps"></ha-icon><span>${escapeHtml(label)}</span></div>
          <button class="refresh${this._loading ? ' busy' : ''}" title="${escapeHtml(t.refresh)}" aria-label="${escapeHtml(t.refresh)}">
          <ha-icon icon="mdi:refresh"></ha-icon></button></div>
          <div class="chips">${this._config.radius_options
            .map((r) => `<button class="chip${r === this._radius ? ' on' : ''}" data-radius="${r}" aria-pressed="${r === this._radius}">${r} km</button>`)
            .join('')}</div>`;
      }

      if (!source) {
        html += `<div class="msg">${escapeHtml(t.no_position)}</div>`;
      } else if (!source.position) {
        html += `<div class="msg">${escapeHtml(format(t.entity_no_position, { entity: source.id }))}</div>`;
      } else if (this._error === 'outside') {
        html += `<div class="msg">${escapeHtml(t.outside)}</div>`;
      } else if (!result) {
        const text = this._error ? `${format(t.error, { error: describeError(this._error, t) })} ${t.auto_retry}` : t.locating;
        html += `<div class="msg">${escapeHtml(text)}</div>`;
      } else {
        html += this._renderWarning(result, t, lang);
        for (const group of result.groups) html += this._renderGroup(group, result.radius, t, price, km);
        const notes = [t.source, result.date ? result.date.slice(0, 16) : ''];
        html += `<div class="foot">${escapeHtml(notes.filter(Boolean).join(' · '))}</div>`;
      }
      root.innerHTML = html;
    }

    // Visible banner when the prices on screen are not fresh: the last refresh failed
    // (old prices kept), some provinces came from an older cache, or some are missing.
    _renderWarning(result, t, lang) {
      const raw = this._error || result.problem;
      if (!raw) return '';
      const error = describeError(raw, t);
      const text =
        result.missing && !result.staleSince && !this._error
          ? format(t.partial, { error })
          : format(t.stale, { error, age: relativeAge(result.fetchedAt, lang) });
      return `<div class="warn" role="alert"><ha-icon icon="mdi:alert-circle-outline"></ha-icon><span>${escapeHtml(`${text} ${t.auto_retry}`)}</span></div>`;
    }

    _renderGroup(group, radius, t, price, km) {
      const fuel = FUELS[group.fuel];
      const unit = `€/${fuel.unit}`;
      const average =
        this._config.show_average && group.average !== null
          ? format(t.average, { price: `${price.format(group.average)} €`, count: group.total })
          : '';
      let html = `<div class="sec"><div class="sec-h"><ha-icon icon="${fuel.icon}"></ha-icon>
        <span class="name">${escapeHtml(t.fuels[group.fuel])}</span><span class="avg">${escapeHtml(average)}</span></div>`;
      if (!group.top.length) html += `<div class="msg">${escapeHtml(format(t.none, { radius }))}</div>`;
      group.top.forEach((s, i) => {
        const brand = brandCase(s.brand);
        const details = [`${km.format(s.distance)} km`, this._config.show_hours ? s.hours : ''].filter(Boolean).join(' · ');
        let diff = '';
        if (this._config.show_average && group.total > 1) {
          const d = s.price - group.average;
          const sign = d < 0 ? '−' : '+';
          diff = `<div class="diff${d < 0 ? ' below' : ''}">${escapeHtml(format(t.vs_average, { diff: sign + price.format(Math.abs(d)) }))}</div>`;
        }
        const url = MAPS[this._config.maps](s.lat, s.lon);
        html += `<div class="row${i === 0 ? ' best' : ''}"><div class="rank">${i + 1}</div>
          <div class="info"><div class="brand">${escapeHtml(brand)}</div>
            <div class="sub">${escapeHtml([titleCase(s.address), titleCase(s.town)].filter(Boolean).join(', '))}</div>
            <div class="sub">${escapeHtml(details)}</div></div>
          <div class="price"><div class="value">${price.format(s.price)}<small>${unit}</small></div>${diff}</div>
          <a class="go" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"
            aria-label="${escapeHtml(format(t.open_maps, { name: brand }))}"><ha-icon icon="mdi:navigation-variant"></ha-icon></a></div>`;
      });
      return html + '</div>';
    }
  }

  class GasolinerasCardEditor extends HTMLElement {
    setConfig(config) {
      this._config = { ...config };
      this._render();
    }

    set hass(hass) {
      this._hass = hass;
      this._render();
    }

    _schema(t) {
      return [
        { name: 'entity', selector: { entity: { filter: [{ domain: 'person' }, { domain: 'device_tracker' }, { domain: 'zone' }] } } },
        { name: 'fuels', selector: { select: { multiple: true, mode: 'list', options: FUEL_KEYS.map((k) => ({ value: k, label: t.fuels[k] })) } } },
        {
          type: 'grid',
          name: '',
          schema: [
            { name: 'radius', selector: { number: { min: 1, max: MAX_RADIUS_KM, mode: 'box', unit_of_measurement: 'km' } } },
            { name: 'count', selector: { number: { min: 1, max: MAX_COUNT, mode: 'box' } } },
          ],
        },
        {
          name: 'maps',
          selector: {
            select: { mode: 'dropdown', options: [
              { value: 'google', label: 'Google Maps' },
              { value: 'apple', label: 'Apple Maps' },
              { value: 'waze', label: 'Waze' },
            ] },
          },
        },
        { name: 'title', selector: { text: {} } },
        { name: 'accent_color', selector: { text: {} } },
        {
          type: 'grid',
          name: '',
          schema: [
            { name: 'show_average', selector: { boolean: {} } },
            { name: 'show_hours', selector: { boolean: {} } },
          ],
        },
      ];
    }

    _render() {
      if (!this._hass || !this._config) return;
      if (!this._form) {
        this._form = document.createElement('ha-form');
        this._form.addEventListener('value-changed', (ev) => this._changed(ev.detail.value));
        this.appendChild(this._form);
      }
      const lang = languageOf(this._hass);
      if (lang !== this._lang) {
        const t = I18N[lang];
        this._lang = lang;
        this._form.computeLabel = (s) => t.editor[s.name] || s.name;
        this._form.schema = this._schema(t);
      }
      this._form.hass = this._hass;
      this._form.data = { ...DEFAULTS, ...this._config };
    }

    // Only keep what differs from the defaults, so the YAML stays short.
    _changed(value) {
      const config = { type: this._config.type || `custom:${CARD_TAG}` };
      for (const [key, v] of Object.entries(value)) {
        if (key === 'type' || v === undefined || v === null || v === '') continue;
        if (Array.isArray(v) && !v.length) continue; // An empty list falls back to the default.
        if (key in DEFAULTS && JSON.stringify(v) === JSON.stringify(DEFAULTS[key])) continue;
        config[key] = v;
      }
      this._config = config;
      this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
    }
  }

  if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, GasolinerasCard);
  if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, GasolinerasCardEditor);
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === CARD_TAG)) {
    window.customCards.push({
      type: CARD_TAG,
      name: 'Gasolineras',
      description: 'Cheapest fuel stations in Spain around a person or device tracker.',
      preview: false,
    });
  }
}

if (typeof window !== 'undefined' && typeof customElements !== 'undefined') {
  register();
  console.info(`%c GASOLINERAS-CARD %c ${VERSION} `, 'color:#fff;background:#555;font-weight:600', 'color:#fff;background:#2e7d32');
}
