import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadProvince } from '../gasolineras-card.js';

// In-memory stand-ins for the browser APIs the loader uses.
class MemoryStorage {
  constructor() { this.map = new Map(); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

let calls;
let fail;
const payload = {
  Fecha: '01/01/2026 10:00:00',
  ListaEESSPrecio: [{ 'Latitud': '40,4', 'Longitud (WGS84)': '-3,7', 'Rótulo': 'ACME', 'Precio Gasoleo A': '1,5' }],
};

beforeEach(() => {
  calls = [];
  fail = false;
  globalThis.localStorage = new MemoryStorage();
  globalThis.fetch = async (url) => {
    calls.push(url);
    await new Promise((r) => setTimeout(r, 5));
    if (fail) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => payload };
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
  fail = true;
  const stale = await loadProvince('03', true);
  assert.equal(stale.stale, true);
  assert.equal(stale.error, 'HTTP 503', 'the failure reason travels with the cached data');
  await assert.rejects(loadProvince('04'), /HTTP 503/);
});

test('a network failure (or an error page without CORS) is reported as unreachable', async () => {
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(loadProvince('05'), /unreachable/);
});

test('the cache keeps at most six provinces', async () => {
  for (const id of ['10', '11', '12', '13', '14', '15', '16', '17']) await loadProvince(id);
  const stored = [...localStorage.map.keys()].filter((k) => /:v1:\d+$/.test(k));
  assert.equal(stored.length, 6);
  const index = JSON.parse(localStorage.getItem('gasolineras-card:v1:index'));
  assert.equal(Object.keys(index).length, 6);
});
