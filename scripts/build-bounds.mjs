// Regenerates PROVINCE_BOUNDS in gasolineras-card.js from the live ministry API.
// Usage: npm run bounds
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const API = 'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/';
const CARD = fileURLToPath(new URL('../gasolineras-card.js', import.meta.url));
// Stations further than this from their province median are treated as bad coordinates.
const OUTLIER_KM = 300;

const num = (v) => {
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const km = (a, b, c, d) => {
  const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

const response = await fetch(API);
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const { ListaEESSPrecio: stations } = await response.json();

const byProvince = new Map();
for (const s of stations) {
  const lat = num(s['Latitud']);
  const lon = num(s['Longitud (WGS84)']);
  if (lat === null || lon === null || (lat === 0 && lon === 0)) continue;
  const id = s['IDProvincia'];
  if (!byProvince.has(id)) byProvince.set(id, []);
  byProvince.get(id).push([lat, lon]);
}

const bounds = {};
let dropped = 0;
for (const id of [...byProvince.keys()].sort()) {
  const points = byProvince.get(id);
  const mLat = median(points.map((p) => p[0]));
  const mLon = median(points.map((p) => p[1]));
  const good = points.filter(([lat, lon]) => km(mLat, mLon, lat, lon) <= OUTLIER_KM);
  dropped += points.length - good.length;
  const down = (x) => Math.floor(x * 1000) / 1000;
  const up = (x) => Math.ceil(x * 1000) / 1000;
  bounds[id] = [
    down(Math.min(...good.map((p) => p[0]))),
    down(Math.min(...good.map((p) => p[1]))),
    up(Math.max(...good.map((p) => p[0]))),
    up(Math.max(...good.map((p) => p[1]))),
  ];
}

const lines = Object.entries(bounds).map(([id, b]) => `  '${id}': [${b.join(', ')}],`);
const block = `// BEGIN PROVINCE_BOUNDS\nexport const PROVINCE_BOUNDS = {\n${lines.join('\n')}\n};\n// END PROVINCE_BOUNDS`;
const source = await readFile(CARD, 'utf8');
const updated = source.replace(/\/\/ BEGIN PROVINCE_BOUNDS[\s\S]*?\/\/ END PROVINCE_BOUNDS/, block);
if (updated === source && !source.includes(block)) throw new Error('PROVINCE_BOUNDS markers not found');
await writeFile(CARD, updated);
console.log(`${Object.keys(bounds).length} provinces, ${stations.length} stations, ${dropped} outliers dropped.`);
