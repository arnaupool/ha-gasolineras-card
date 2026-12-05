import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { backoffDelay, checkComplete, loadProvince, resetServiceHealth, serviceHealth } from '../gasolineras-card.js';

// In-memory stand-ins for the browser APIs the loader uses.
class MemoryStorage {
  constructor() { this.map = new Map(); this.limit = Infinity; }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) {
    const others = [...this.map].filter(([key]) => key !== k).reduce((n, [, val]) => n + val.length, 0);
    if (others + String(v).length > this.limit) throw new Error('QuotaExceededError');
    this.map.set(k, String(v));
  }
  removeItem(k) { this.map.delete(k); }
}

const station = (lat) => ({ 'Latitud': String(lat).replace('.', ','), 'Longitud (WGS84)': '-3,7', 'Rótulo': 'ACME', 'Precio Gasoleo A': '1,5' });
const payloadOf = (n) => ({ Fecha: '01/01/2026 10:00:00', ResultadoConsulta: 'OK', ListaEESSPrecio: Array.from({ length: n }, (_, i) => station(40 + i / 100)) });

let calls;
let respond; // () => fake Response, or throws
const ok = (n = 1) => () => ({ ok: true, status: 200, json: async () => payloadOf(n) });
const http503 = () => ({ ok: false, status: 503, json: async () => ({}) });

beforeEach(() => {
  calls = [];
  respond = ok();
  resetServiceHealth();
  globalThis.localStorage = new MemoryStorage();
  globalThis.fetch = async (url) => {
    calls.push(url);
    await new Promise((r) => setTimeout(r, 5));
    return respond();
  };
});

test('concurrent requests for a province share one download', async () => {
  const [a, b] = await Promise.all([loadProvince('01'), loadProvince('01')]);
  assert.equal(calls.length, 1);
  assert.equal(a, b);
  assert.equal(a.stations.length, 1);
  assert.match(calls[0], /FiltroProvincia\/01$/);
});

test('a fresh cache entry avoids the network, force bypasses it', async () => {
  await loadProvince('02');
  await loadProvince('02');
  assert.equal(calls.length, 1);
  await loadProvince('02', true);
  assert.equal(calls.length, 2);
});

test('a failed download falls back to stale cache, or fails without one', async () => {
  await loadProvince('03');
  respond = http503;
  const stale = await loadProvince('03', true);
  assert.equal(stale.stale, true);
  assert.equal(stale.error, 'HTTP 503', 'the failure reason travels with the cached data');
  await assert.rejects(loadProvince('04', true), /HTTP 503/);
});

test('a network failure (or an error page without CORS) is reported as unreachable', async () => {
  respond = () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(loadProvince('05'), /unreachable/);
});

test('the cache keeps at most six provinces', async () => {
  for (const id of ['10', '11', '12', '13', '14', '15', '16', '17']) await loadProvince(id);
  const stored = [...localStorage.map.keys()].filter((k) => /:v1:\d+$/.test(k));
  assert.equal(stored.length, 6);
  const index = JSON.parse(localStorage.getItem('gasolineras-card:v1:index'));
  assert.deepEqual(Object.keys(index).sort(), ['12', '13', '14', '15', '16', '17']);
});

test('back-off grows 1, 2, 4, 8 and stops at 15 minutes', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((n) => backoffDelay(n) / 60000), [1, 2, 4, 8, 15, 15]);
});

test('during an outage, automatic loads use the saved copy without hitting the service', async () => {
  await loadProvince('20');
  respond = http503;
  await loadProvince('20', true);
  assert.equal(calls.length, 2);
  assert.equal(serviceHealth().failures, 1);
  // Make the saved copy older than the 30-minute freshness window.
  const saved = JSON.parse(localStorage.getItem('gasolineras-card:v1:20'));
  localStorage.setItem('gasolineras-card:v1:20', JSON.stringify({ ...saved, t: saved.t - 3600e3 }));

  const quiet = await loadProvince('20');
  assert.equal(calls.length, 2, 'no request while backing off');
  assert.equal(quiet.stale, true);
  assert.equal(quiet.error, 'HTTP 503');
  await assert.rejects(loadProvince('21'), /HTTP 503/, 'no saved copy: the last error is reported');
  assert.equal(calls.length, 2);

  // Coming back to the app (retry) or pressing refresh (force) does try.
  await loadProvince('20', { retry: true });
  assert.equal(calls.length, 3);
  assert.equal(serviceHealth().failures, 1, 'failures in the same back-off window count once');
});

test('each failed round after the back-off waits longer, and recovery clears it', async () => {
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    respond = http503;
    await assert.rejects(loadProvince('22'));
    assert.equal(serviceHealth().failures, 1);
    clock = serviceHealth().retryAt + 1;
    await assert.rejects(loadProvince('22'));
    const h = serviceHealth();
    assert.equal(h.failures, 2);
    const wait = h.retryAt - clock;
    assert.ok(wait >= 0.9 * 120e3 && wait <= 1.1 * 120e3, `second wait is about 2 minutes, got ${wait}`);

    respond = ok();
    clock = h.retryAt + 1;
    const data = await loadProvince('22');
    assert.equal(data.stale, undefined, 'fresh data, no warning');
    assert.deepEqual(serviceHealth(), { failures: 0, error: null, retryAt: 0 }, 'the service is healthy again');
  } finally {
    Date.now = realNow;
  }
});

test('a maintenance page served as 200 never replaces good prices', async () => {
  await loadProvince('23');
  respond = () => ({ ok: true, status: 200, json: async () => JSON.parse('<!DOCTYPE html>') });
  const kept = await loadProvince('23', true);
  assert.equal(kept.stale, true);
  assert.equal(kept.error, 'invalid');
  assert.equal(kept.stations.length, 1);
});

test('an answer flagged as failed by the service is rejected', async () => {
  respond = () => ({ ok: true, status: 200, json: async () => ({ ...payloadOf(3), ResultadoConsulta: 'ERROR' }) });
  await assert.rejects(loadProvince('24'), /invalid/);
});

test('an answer with far fewer stations than the saved copy keeps the saved copy', async () => {
  respond = ok(10);
  await loadProvince('25');
  respond = ok(2);
  const kept = await loadProvince('25', true);
  assert.equal(kept.error, 'incomplete');
  assert.equal(kept.stations.length, 10);
  assert.equal(JSON.parse(localStorage.getItem('gasolineras-card:v1:25')).stations.length, 10);
});

test('checkComplete accepts normal changes and an old reference', () => {
  const now = Date.now();
  const prev = { t: now, stations: new Array(10) };
  assert.doesNotThrow(() => checkComplete({ stations: new Array(8) }, prev, now));
  assert.throws(() => checkComplete({ stations: new Array(4) }, prev, now), /incomplete/);
  assert.throws(() => checkComplete({ stations: [] }, null, now), /incomplete/);
  const old = { t: now - 8 * 24 * 3600e3, stations: new Array(10) };
  assert.doesNotThrow(() => checkComplete({ stations: new Array(4) }, old, now), 'a week-old copy is no reference');
});

test('a damaged cache entry is dropped and downloaded again', async () => {
  localStorage.setItem('gasolineras-card:v1:26', '{not json');
  const data = await loadProvince('26');
  assert.equal(calls.length, 1);
  assert.equal(data.stations.length, 1);
  assert.equal(JSON.parse(localStorage.getItem('gasolineras-card:v1:26')).stations.length, 1);
});

test('a damaged index is rebuilt and the cap still applies', async () => {
  for (const id of ['30', '31', '32', '33', '34', '35']) await loadProvince(id);
  localStorage.setItem('gasolineras-card:v1:index', 'garbage');
  await loadProvince('36');
  const stored = [...localStorage.map.keys()].filter((k) => /:v1:\d+$/.test(k));
  assert.equal(stored.length, 6);
  const index = JSON.parse(localStorage.getItem('gasolineras-card:v1:index'));
  assert.ok(index['36'] > 0);
  assert.equal(Object.keys(index).length, 6);
});

test('a full storage frees the oldest provinces to fit the new one', async () => {
  respond = ok(20);
  await loadProvince('40');
  await loadProvince('41');
  const size = localStorage.getItem('gasolineras-card:v1:41').length;
  localStorage.limit = size * 2 + 100; // Room for two provinces plus the index.
  await loadProvince('42');
  assert.equal(localStorage.getItem('gasolineras-card:v1:40'), null, 'oldest evicted');
  assert.ok(localStorage.getItem('gasolineras-card:v1:41'));
  assert.ok(localStorage.getItem('gasolineras-card:v1:42'));
  assert.deepEqual(Object.keys(JSON.parse(localStorage.getItem('gasolineras-card:v1:index'))).sort(), ['41', '42']);
});
