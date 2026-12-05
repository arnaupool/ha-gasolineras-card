import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULTS,
  FUELS,
  brandCase,
  cleanText,
  describeError,
  MAPS,
  PROVINCE_BOUNDS,
  compactResponse,
  escapeHtml,
  format,
  haversineKm,
  languageOf,
  normalizeConfig,
  parseNumber,
  positionOf,
  provincesFor,
  rankStations,
  relativeAge,
  textColorFor,
  titleCase,
} from '../gasolineras-card.js';

// Synthetic data around a public landmark (Puerta del Sol, Madrid).
const SOL = [40.4169, -3.7035];

const apiStation = (over = {}) => ({
  'Latitud': '40,420000',
  'Longitud (WGS84)': '-3,700000',
  'Rótulo': 'ACME',
  'Dirección': 'CALLE MAYOR, 1',
  'Municipio': 'Madrid',
  'Horario': 'L-D: 24H',
  'Precio Gasoleo A': '1,500',
  'Precio Gasolina 95 E5': '1,600',
  ...over,
});

test('parseNumber handles the API decimal comma and empty values', () => {
  assert.equal(parseNumber('1,549'), 1.549);
  assert.equal(parseNumber('-3,70'), -3.7);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('  '), null);
  assert.equal(parseNumber(undefined), null);
  assert.equal(parseNumber('abc'), null);
  assert.equal(parseNumber(2), 2);
  assert.equal(parseNumber(NaN), null);
});

test('haversineKm matches a known distance', () => {
  // Madrid to Barcelona city centres: about 505 km in a straight line.
  const d = haversineKm(40.4169, -3.7035, 41.3874, 2.1686);
  assert.ok(d > 500 && d < 510, `got ${d}`);
  assert.equal(haversineKm(...SOL, ...SOL), 0);
});

test('province bounds cover all 52 provinces with sane boxes', () => {
  const ids = Object.keys(PROVINCE_BOUNDS);
  assert.equal(ids.length, 52);
  for (const id of ids) {
    const [s, w, n, e] = PROVINCE_BOUNDS[id];
    assert.ok(s < n && w < e, `bad box for ${id}`);
    assert.ok(s > 27 && n < 44.5 && w > -18.5 && e < 4.6, `box out of Spain for ${id}`);
  }
});

test('provincesFor finds the province, its neighbours near a border, and nothing abroad', () => {
  assert.deepEqual(provincesFor(...SOL, 5), ['28']);
  // Near the Madrid / Toledo / Guadalajara area a wide radius reaches several provinces.
  assert.ok(provincesFor(...SOL, 50).length > 1);
  // Lisbon and Paris are outside every province.
  assert.deepEqual(provincesFor(38.7223, -9.1393, 10), []);
  assert.deepEqual(provincesFor(48.8566, 2.3522, 10), []);
});

test('compactResponse keeps valid stations and drops broken ones', () => {
  const out = compactResponse({
    Fecha: '01/01/2026 10:00:00',
    ListaEESSPrecio: [
      apiStation(),
      apiStation({ 'Latitud': '0,000000', 'Longitud (WGS84)': '0,000000' }),
      apiStation({ 'Latitud': '' }),
      apiStation({ 'Precio Gasoleo A': '', 'Precio Gasolina 95 E5': '' }),
      apiStation({ 'Precio Gasoleo A': '0,000' }),
    ],
  });
  assert.equal(out.date, '01/01/2026 10:00:00');
  assert.equal(out.stations.length, 2);
  const [lat, lon, brand, , town, hours, prices] = out.stations[0];
  assert.deepEqual([lat, lon, brand, town, hours], [40.42, -3.7, 'ACME', 'Madrid', 'L-D: 24H']);
  assert.equal(prices.length, Object.keys(FUELS).length);
  assert.equal(out.stations[1][6][0], null, 'a zero price counts as not sold');
});

test('compactResponse rejects an unexpected payload', () => {
  assert.throws(() => compactResponse({}), /invalid/);
  assert.throws(() => compactResponse(null), /invalid/);
  assert.throws(() => compactResponse({ ResultadoConsulta: 'ERROR', ListaEESSPrecio: [apiStation()] }), /invalid/);
  assert.equal(compactResponse({ ResultadoConsulta: 'OK', ListaEESSPrecio: [apiStation()] }).stations.length, 1);
});

test('rankStations orders by price, breaks ties by distance and filters by radius', () => {
  const { stations } = compactResponse({
    ListaEESSPrecio: [
      apiStation({ 'Rótulo': 'FAR', 'Latitud': '40,600000', 'Precio Gasoleo A': '1,000' }), // ~20 km away
      apiStation({ 'Rótulo': 'B', 'Latitud': '40,430000', 'Precio Gasoleo A': '1,400' }),
      apiStation({ 'Rótulo': 'A', 'Latitud': '40,418000', 'Precio Gasoleo A': '1,400' }),
      apiStation({ 'Rótulo': 'C', 'Latitud': '40,425000', 'Precio Gasoleo A': '1,700', 'Precio Gasolina 95 E5': '' }),
    ],
  });
  const { groups, nearestTown } = rankStations(stations, ...SOL, 10, ['diesel', 'gasoline_95'], 2);
  const [diesel, petrol] = groups;
  assert.deepEqual(diesel.top.map((s) => s.brand), ['A', 'B']);
  assert.equal(diesel.total, 3);
  assert.ok(Math.abs(diesel.average - 1.5) < 1e-9);
  assert.equal(petrol.total, 2, 'stations without that fuel are skipped');
  assert.equal(nearestTown, 'Madrid');
});

test('rankStations reports no nearest town when everything is far', () => {
  const { stations } = compactResponse({ ListaEESSPrecio: [apiStation({ 'Latitud': '41,500000' })] });
  const { groups, nearestTown } = rankStations(stations, ...SOL, 10, ['diesel'], 5);
  assert.equal(groups[0].total, 0);
  assert.equal(nearestTown, '');
});

test('normalizeConfig fills defaults and validates every option', () => {
  const c = normalizeConfig({});
  assert.deepEqual(c.fuels, DEFAULTS.fuels);
  assert.equal(c.entity, '');
  assert.equal(c.radius, 10);
  assert.deepEqual(normalizeConfig({ fuels: 'lpg' }).fuels, ['lpg']);
  assert.deepEqual(normalizeConfig({ radius: 15 }).radius_options, [5, 10, 15, 20, 30]);
  assert.throws(() => normalizeConfig({ fuels: ['kerosene'] }), /Unknown fuel/);
  assert.throws(() => normalizeConfig({ fuels: [] }), /Unknown fuel/);
  assert.throws(() => normalizeConfig({ radius: 0 }), /radius/);
  assert.throws(() => normalizeConfig({ radius: 500 }), /radius/);
  assert.throws(() => normalizeConfig({ radius_options: 'x' }), /radius_options/);
  assert.throws(() => normalizeConfig({ count: 0 }), /count/);
  assert.throws(() => normalizeConfig({ maps: 'bing' }), /maps/);
  assert.throws(() => normalizeConfig(null), /Invalid/);
});

test('relativeAge describes how old saved prices are', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  assert.equal(relativeAge(now - 3 * 3600e3, 'es', now), 'hace 3 horas');
  assert.equal(relativeAge(now - 3 * 3600e3, 'ca', now), 'fa 3 hores');
  assert.equal(relativeAge(now - 3 * 3600e3, 'en', now), '3 hours ago');
  assert.equal(relativeAge(now - 20 * 60e3, 'es', now), 'hace 20 minutos');
  assert.equal(relativeAge(now - 5e3, 'en', now), '1 minute ago', 'never less than one minute');
  assert.equal(relativeAge(now - 3 * 86400e3, 'es', now), 'hace 3 días');
});

test('describeError turns loader codes into readable text', () => {
  const t = { err_unreachable: 'down', err_timeout: 'slow', err_http: 'error {code}', err_invalid: 'bad', err_incomplete: 'partial' };
  assert.equal(describeError('unreachable', t), 'down');
  assert.equal(describeError('timeout', t), 'slow');
  assert.equal(describeError('HTTP 503', t), 'error 503');
  assert.equal(describeError('invalid', t), 'bad');
  assert.equal(describeError('incomplete', t), 'partial');
  assert.equal(describeError('something else', t), 'something else');
});

test('maps links point to the station coordinates', () => {
  for (const make of Object.values(MAPS)) assert.match(make(40.1, -3.2), /40\.1,-3\.2/);
});

test('helpers: language, format, escaping, title case, contrast and position', () => {
  assert.equal(languageOf({ locale: { language: 'ca-ES' } }), 'ca');
  assert.equal(languageOf({ language: 'en' }), 'en');
  assert.equal(languageOf({ language: 'gl' }), 'es');
  assert.equal(languageOf(undefined), 'es');
  assert.equal(format('{a} y {b}', { a: 1 }), '1 y {b}');
  assert.equal(escapeHtml('<a href="x">\'</a>'), '&lt;a href=&quot;x&quot;&gt;&#39;&lt;/a&gt;');
  assert.equal(titleCase('CALLE DE ÁVILA S/N'), 'Calle De Ávila S/N');
  assert.equal(cleanText('CALLE  MAYOR, 3,  '), 'CALLE MAYOR, 3');
  assert.equal(cleanText(null), '');
  assert.equal(brandCase('BP EXPRESS'), 'BP Express');
  assert.equal(brandCase('REPSOL'), 'Repsol');
  assert.equal(textColorFor('#F4C95D'), '#1c1b1f');
  assert.equal(textColorFor('#123'), '#ffffff');
  assert.equal(textColorFor('var(--x)'), null);
  assert.deepEqual(positionOf({ attributes: { latitude: 1, longitude: 2 } }), [1, 2]);
  assert.equal(positionOf({ attributes: {} }), null);
  assert.equal(positionOf(undefined), null);
});
