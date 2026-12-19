// BasketBhav — price comparison across quick commerce apps.
// Zero-dependency Node server (Node 18+). Keeps the QuickCommerceAPI key on the server
// and fans each search out to the supported platforms in parallel.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normaliseProduct, groupProducts } from './lib/match.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

// --- tiny .env loader -------------------------------------------------------
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const PORT = +(process.env.PORT || 3000);
const API_BASE = 'https://api.quickcommerceapi.com';
const API_KEY = (process.env.QCAPI_KEY || '').trim();
const CACHE_TTL = 300 * 1000;
const TIMEOUT = 25000;
const GEO_UA = 'BasketBhav/1.0 (price comparison)';

// The platforms BasketBhav compares. `id` is the exact (case-sensitive) API identifier.
const PLATFORMS = ['BlinkIt', 'Zepto', 'Swiggy', 'Minutes', 'BigBasket'];
const NEEDS_PINCODE = new Set(['Minutes']);

// --- small in-memory cache so repeat searches don't burn credits ------------
const cache = new Map();
function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.promise;
  const promise = fn().catch(e => { cache.delete(key); throw e; });
  cache.set(key, { exp: Date.now() + ttl, promise });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return promise;
}

async function qcapi(pathname, params) {
  if (!API_KEY) throw Object.assign(new Error('QCAPI_KEY is not configured'), { status: 402 });
  return qcapiWithKey(API_KEY, pathname, params);
}

async function qcapiWithKey(apiKey, pathname, params) {
  const url = new URL(API_BASE + pathname);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { headers: { 'X-API-Key': apiKey, Accept: 'application/json' }, signal: ctrl.signal });
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
    if (!res.ok) {
      const msg = body?.error?.message || body?.message || body?.detail || body?.error || `HTTP ${res.status}`;
      const err = new Error(typeof msg === 'string' ? msg : `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return { body, credits: res.headers.get('x-credits-remaining') };
  } catch (e) {
    if (e.name === 'AbortError') { const err = new Error('Timed out'); err.status = 504; throw err; }
    throw e;
  } finally { clearTimeout(t); }
}

const round = (n, d = 3) => Math.round(+n * 10 ** d) / 10 ** d;

function friendlyError(e) {
  switch (e.status) {
    case 401: return 'Invalid API key';
    case 402: return 'Out of API credits';
    case 404: return 'Not available at this location';
    case 422: return 'Rejected request';
    case 429: return 'Rate limited, try again shortly';
    case 502: case 504: return 'App did not respond';
    default: return e.message || 'Failed';
  }
}

async function searchPlatform(platform, q, lat, lon, pincode) {
  if (NEEDS_PINCODE.has(platform) && !pincode) throw Object.assign(new Error('Needs a pincode for this location'), { status: 422 });
  const { body, credits } = await qcapi('/v1/search', { q, lat, lon, platform, pincode });
  const data = body.data || body;
  return { products: data.products || data.results || [], credits };
}

async function handleSearch(qs) {
  const q = (qs.get('q') || '').trim().slice(0, 80);
  const lat = qs.get('lat'), lon = qs.get('lon');
  const pincode = (qs.get('pincode') || '').replace(/\D/g, '').slice(0, 6);
  if (!q) return [400, { error: 'Missing search term' }];
  if (!lat || !lon || isNaN(+lat) || isNaN(+lon)) return [400, { error: 'Set a delivery location first' }];

  const key = `s|${q.toLowerCase()}|${round(lat)}|${round(lon)}|${pincode}`;
  const result = await cached(key, CACHE_TTL, async () => {
    const settled = await Promise.allSettled(PLATFORMS.map(p => searchPlatform(p, q, lat, lon, pincode)));
    const platforms = {};
    let all = [], credits = null;
    settled.forEach((s, i) => {
      const id = PLATFORMS[i];
      if (s.status === 'fulfilled') {
        const items = s.value.products.map((p, r) => normaliseProduct(p, id, r));
        all = all.concat(items);
        if (s.value.credits) credits = s.value.credits;
        const sla = items.find(x => x.sla)?.sla || null;
        platforms[id] = { ok: true, count: items.length, sla };
      } else {
        platforms[id] = { ok: false, count: 0, error: friendlyError(s.reason) };
      }
    });
    return { query: q, platforms, totalProducts: all.length, groups: groupProducts(all), creditsRemaining: credits };
  });
  return [200, result];
}

async function handleEta(qs) {
  const lat = qs.get('lat'), lon = qs.get('lon');
  const pincode = (qs.get('pincode') || '').replace(/\D/g, '').slice(0, 6);
  if (!lat || !lon) return [400, { error: 'Missing location' }];
  const key = `e|${round(lat)}|${round(lon)}|${pincode}`;
  const result = await cached(key, 120000, async () => {
    const list = PLATFORMS.filter(p => pincode || !NEEDS_PINCODE.has(p));
    const out = {};
    for (const p of PLATFORMS) out[p] = { ok: false, eta: null, open: false };
    try {
      const { body } = await qcapi('/v1/groupeta', { lat, lon, pincode, platforms: list.join(',') });
      const data = body.data || body;
      const rows = Array.isArray(data.results) ? data.results : Object.values(data.results || {});
      for (const r of rows) {
        const name = String(r.platform?.name || r.platform || '');
        const id = PLATFORMS.find(p => name.toLowerCase().startsWith(p.toLowerCase()) || (p === 'Swiggy' && /instamart|swiggy/i.test(name)) || (p === 'Minutes' && /minutes/i.test(name)));
        if (!id) continue;
        const eta = typeof r.eta === 'number' ? `${r.eta} mins` : r.eta;
        out[id] = { ok: true, eta: eta || null, open: r.open !== false };
      }
    } catch (e) {
      return { error: friendlyError(e), platforms: out };
    }
    return { platforms: out };
  });
  return [200, result];
}

// Geocoding via OpenStreetMap Nominatim (free, no key). Proxied so we can set a proper User-Agent.
async function nominatim(pathname, params) {
  const url = new URL('https://nominatim.openstreetmap.org' + pathname);
  for (const [k, v] of Object.entries({ format: 'jsonv2', addressdetails: 1, ...params })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'User-Agent': GEO_UA, 'Accept-Language': 'en-IN,en' } });
  if (!res.ok) {
    console.error(`Nominatim ${pathname} -> HTTP ${res.status} (User-Agent: ${GEO_UA})`);
    throw Object.assign(new Error(res.status === 429 ? 'Location service is busy, try again in a moment' : 'Location lookup failed'), { status: 502 });
  }
  return res.json();
}

function placeFrom(r) {
  const a = r.address || {};
  const short = [a.neighbourhood || a.suburb || a.village || a.road, a.city_district || a.city || a.town || a.county].filter(Boolean).join(', ');
  return { label: short || r.name || (r.display_name || '').split(',')[0], address: r.display_name, lat: +r.lat, lon: +r.lon, pincode: (a.postcode || '').replace(/\D/g, '').slice(0, 6) };
}

async function handleGeoSearch(qs) {
  const q = (qs.get('q') || '').trim();
  if (q.length < 3) return [200, { results: [] }];
  const rows = await cached(`gs|${q.toLowerCase()}`, 86400000, () => nominatim('/search', { q, countrycodes: 'in', limit: 6 }));
  return [200, { results: rows.map(placeFrom) }];
}

async function handleGeoReverse(qs) {
  const lat = qs.get('lat'), lon = qs.get('lon');
  const r = await cached(`gr|${round(lat, 4)}|${round(lon, 4)}`, 86400000, () => nominatim('/reverse', { lat, lon, zoom: 18 }));
  return [200, placeFrom({ ...r, lat, lon })];
}

// --- static files -----------------------------------------------------------
const PUBLIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const routes = {
  '/api/search': handleSearch,
  '/api/eta': handleEta,
  '/api/geo/search': handleGeoSearch,
  '/api/geo/reverse': handleGeoReverse
};

export function start() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const route = routes[url.pathname];
    if (route) {
      if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
      try { const [status, body] = await route(url.searchParams); send(res, status, body); }
      catch (e) { console.error(url.pathname, e); send(res, 500, { error: e.message || 'Server error' }); }
      return;
    }
    serveStatic(req, res, decodeURIComponent(url.pathname));
  }).listen(PORT, () => {
    console.log(`BasketBhav running on http://localhost:${PORT}`);
    if (!API_KEY) console.warn('No QCAPI_KEY configured; set it in .env');
  });
}
