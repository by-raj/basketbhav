// BasketBhav frontend — vanilla JS, no build step.

const PLAT = {
  BlinkIt:   { name: 'Blinkit',          badge: 'blinkit' },
  Zepto:     { name: 'Zepto',            badge: 'zepto' },
  Swiggy:    { name: 'Swiggy Instamart', badge: 'instamart' },
  Minutes:   { name: 'Flipkart Minutes', badge: 'minutes' },
  BigBasket: { name: 'BigBasket',        badge: 'bigbasket' }
};
const PLAT_IDS = Object.keys(PLAT);

const TRENDING = [
  ['Milk', '🥛'], ['Curd', '🥣'], ['Paneer', '🧀'], ['Eggs', '🥚'], ['Bread', '🍞'], ['Atta', '🌾'],
  ['Rice', '🍚'], ['Toor Dal', '🫘'], ['Onion', '🧅'], ['Tomato', '🍅'], ['Bananas', '🍌'], ['Cooking Oil', '🫗'],
  ['Ghee', '🧈'], ['Tea', '🍵'], ['Coffee', '☕'], ['Detergent', '🧺']
];

const SORTS = [
  ['relevance', 'Relevance'],
  ['price_asc', 'Price: Low to High'],
  ['price_desc', 'Price: High to Low'],
  ['unit_asc', 'Unit price: Low to High'],
  ['discount_desc', 'Discount: High to Low']
];

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupee = n => n == null ? '–' : '₹' + (Number.isInteger(n) ? n : n.toFixed(2).replace(/\.00$/, ''));
const store = {
  get(k, d) { try { const v = localStorage.getItem('bb:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bb:' + k, JSON.stringify(v)); } catch {} }
};
const badge = (id, lg) => `<span class="pb pb-${id}${lg ? ' lg' : ''}" title="${esc(PLAT[id]?.name)}">${esc(PLAT[id]?.badge || id)}</span>`;
const mins = s => { const m = String(s ?? '').match(/(\d+)/); return m ? +m[1] : null; };
const shortEta = s => { const m = mins(s); return m != null ? `${m} min` : (s || ''); };
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
async function api(path) {
  const r = await fetch(path);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

// ---------- state ----------
const DEFAULT_LOCATION = { label: 'Talagattapura, Bengaluru', address: '560109, Talagattapura, Bengaluru, Karnataka, India', lat: 12.8664056, lon: 77.5235218, pincode: '560109' };
const state = {
  location: store.get('location', null) || DEFAULT_LOCATION,
  recentLocs: store.get('recentLocs', []),
  recent: store.get('recent', []),
  eta: {},
  results: null,
  loading: false,
  error: null,
  filters: { sort: 'relevance', inStock: false, fast: false, apps: new Set(PLAT_IDS) },
  expanded: new Set(),
  pendingQuery: null
};

// ---------- routing ----------
function currentQuery() {
  const m = location.hash.match(/^#\/search\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}
function go(q) {
  q = q.trim();
  if (!q) return;
  if (!state.location) { state.pendingQuery = q; openLoc(); return; }
  const target = '#/search/' + encodeURIComponent(q);
  if (location.hash === target) runSearch(q); else location.hash = target;
}
window.addEventListener('hashchange', route);

function route() {
  const q = currentQuery();
  document.body.classList.toggle('on-results', !!q);
  if (q) {
    $('#topQ').value = q;
    if (!state.results || state.results.query.toLowerCase() !== q.toLowerCase() || state.results._loc !== locKey()) runSearch(q);
    else renderResults();
  } else {
    renderHome();
  }
  window.scrollTo(0, 0);
}

const locKey = () => state.location ? `${state.location.lat},${state.location.lon},${state.location.pincode || ''}` : '';

// ---------- data ----------
async function loadEta() {
  if (!state.location) return;
  const { lat, lon, pincode } = state.location;
  try {
    const r = await api(`/api/eta?lat=${lat}&lon=${lon}&pincode=${pincode || ''}`);
    state.eta = r.platforms || {};
  } catch { state.eta = {}; }
  if (!currentQuery()) renderHome();
}

async function runSearch(q) {
  if (!state.location) { state.pendingQuery = q; openLoc(); renderHome(); return; }
  addRecent(q);
  state.loading = true; state.error = null; state.expanded.clear();
  renderResults();
  const { lat, lon, pincode } = state.location;
  try {
    const r = await api(`/api/search?q=${encodeURIComponent(q)}&lat=${lat}&lon=${lon}&pincode=${pincode || ''}`);
    r._loc = locKey();
    state.results = r;
  } catch (e) {
    state.error = e.message; state.results = null;
  }
  state.loading = false;
  if (currentQuery()?.toLowerCase() === q.toLowerCase()) renderResults();
}

function addRecent(q) {
  state.recent = [q, ...state.recent.filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  store.set('recent', state.recent);
}

// ---------- home ----------
function renderHome() {
  const app = $('#app');
  const etaCard = id => {
    const e = state.eta[id];
    let txt = '—', cls = '';
    // The API's `open` flag flickers (e.g. BigBasket reports open:false while still returning an ETA),
    // so an ETA wins; "Closed" only when the platform gives no delivery time at all.
    if (e?.ok) {
      const eta = shortEta(e.eta);
      if (eta) { txt = eta; cls = 'open'; }
      else { txt = e.open ? 'Open' : 'Closed'; cls = e.open ? 'open' : 'closed'; }
    }
    else if (id === 'Minutes' && state.location && !state.location.pincode) txt = 'Needs pincode';
    else if (state.location && Object.keys(state.eta).length) txt = 'Unavailable';
    return `<div class="plat-card">${badge(id, true)}<span class="eta ${cls}">${esc(txt)}</span></div>`;
  };
  app.innerHTML = `
    <div class="wrap">
      <section class="hero">
        <div class="eyebrow">⚡ 5 apps, one search</div>
        <h1>Find the best <em>bhav</em> before you add to cart</h1>
        <p>Compare live prices on Blinkit, Zepto, Swiggy Instamart, Flipkart Minutes and BigBasket for your address.</p>
        <form class="big-search" id="heroSearch" role="search">
          <svg viewBox="0 0 24 24" class="ic"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="heroQ" type="search" placeholder="Search to compare prices, e.g. amul butter" autocomplete="off" aria-label="Search products" />
          <button class="btn" type="submit">Compare</button>
        </form>
      </section>

      <section class="section">
        <div class="section-head"><h2>${state.location ? 'Delivering to you on' : 'Comparing'} ${PLAT_IDS.length} platforms</h2><div class="rule"></div>
          ${state.location ? '' : '<button class="link" id="setLocLink">Set location to see delivery times</button>'}</div>
        <div class="plat-row">${PLAT_IDS.map(etaCard).join('')}</div>
      </section>

      ${state.recent.length ? `
      <section class="section">
        <div class="section-head"><h2>Recent searches</h2><div class="rule"></div><button class="link" id="clearRecent">Clear all</button></div>
        <div class="chips">${state.recent.map((q, i) => `
          <a class="chip" href="#/search/${encodeURIComponent(q)}" data-q="${esc(q)}">
            <svg viewBox="0 0 24 24" class="ic" style="width:15px;height:15px;color:var(--muted)"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            ${esc(q)}<button class="x" data-del="${i}" aria-label="Remove ${esc(q)}">×</button></a>`).join('')}
        </div>
      </section>` : ''}

      <section class="section">
        <div class="section-head"><h2>Trending items</h2><div class="rule"></div></div>
        <div class="trend-grid">${TRENDING.map(([n, e]) => `<a class="trend" href="#/search/${encodeURIComponent(n)}" data-q="${esc(n)}"><span class="emo">${e}</span>${esc(n)}</a>`).join('')}</div>
      </section>

      <section class="section">
        <div class="section-head"><h2>How it works</h2><div class="rule"></div></div>
        <div class="how">
          <div><span class="n">1</span><b>Set your address</b><small>Prices and stock depend on the dark store near you.</small></div>
          <div><span class="n">2</span><b>Search once</b><small>We check every app in parallel and match the same product across them.</small></div>
          <div><span class="n">3</span><b>Pick the cheapest</b><small>See price, per-unit cost and delivery time, then jump straight to the app.</small></div>
        </div>
      </section>
    </div>`;

  $('#heroSearch').addEventListener('submit', e => { e.preventDefault(); go($('#heroQ').value); });
  $('#setLocLink')?.addEventListener('click', openLoc);
  $('#clearRecent')?.addEventListener('click', () => { state.recent = []; store.set('recent', []); renderHome(); });
  app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    state.recent.splice(+b.dataset.del, 1); store.set('recent', state.recent); renderHome();
  }));
  // Intercept chip/trend clicks so we can prompt for location first
  app.querySelectorAll('a[data-q]').forEach(a => a.addEventListener('click', e => {
    if (!state.location) { e.preventDefault(); go(a.dataset.q); }
  }));
}

// ---------- results ----------
function offerEta(o) {
  return o.sla || state.eta[o.platform]?.eta || null;
}

function viewGroups() {
  const f = state.filters;
  const out = [];
  for (const g of state.results.groups) {
    let offers = g.offers.filter(o => f.apps.has(o.platform));
    if (f.inStock) offers = offers.filter(o => o.available);
    if (f.fast) offers = offers.filter(o => { const m = mins(offerEta(o)); return m != null && m <= 10; });
    if (!offers.length) continue;
    const inStock = offers.filter(o => o.available && o.price != null);
    const best = inStock[0] || offers[0];
    const prices = inStock.map(o => o.price);
    const disc = Math.max(0, ...offers.map(o => o.mrp > o.price ? Math.round((1 - o.price / o.mrp) * 100) : 0));
    out.push({ ...g, offers, best, bestPrice: best.price, bestUnit: best.unit, discount: disc,
      gap: prices.length > 1 ? Math.max(...prices) - Math.min(...prices) : 0, hasStock: inStock.length > 0 });
  }
  const big = 1e12;
  const by = {
    relevance: (a, b) => (b.hasStock - a.hasStock) || (a.relevance - b.relevance),
    price_asc: (a, b) => (b.hasStock - a.hasStock) || ((a.bestPrice ?? big) - (b.bestPrice ?? big)),
    price_desc: (a, b) => (b.hasStock - a.hasStock) || ((b.bestPrice ?? 0) - (a.bestPrice ?? 0)),
    unit_asc: (a, b) => (b.hasStock - a.hasStock) || ((a.bestUnit?.value ?? big) - (b.bestUnit?.value ?? big)),
    discount_desc: (a, b) => b.discount - a.discount,
    saving_desc: (a, b) => b.gap - a.gap || b.offers.length - a.offers.length
  }[f.sort];
  return out.sort(by);
}

function offerRow(o, isBest, multi) {
  const eta = shortEta(offerEta(o));
  const unit = o.unit ? `₹${o.unit.value.toFixed(1)}/${o.unit.label}` : '';
  const tag = o.deeplink ? 'a' : 'div';
  const attrs = o.deeplink ? ` href="${esc(o.deeplink)}" target="_blank" rel="noopener" title="Open on ${esc(PLAT[o.platform].name)}"` : '';
  return `<${tag} class="offer${isBest ? ' best' : ''}${o.available ? '' : ' oos'}"${attrs}>
    <div class="l1">${badge(o.platform)}${o.available ? `<span>${esc(eta)}</span>` : '<span class="oos-tag">Out of stock</span>'}${isBest && multi ? '<span class="tag">Lowest</span>' : ''}</div>
    <div class="price">${o.mrp > o.price ? `<s>${rupee(o.mrp)}</s>` : ''}${rupee(o.price)}</div>
    <div class="qty">${esc(o.quantity || '')}</div>
    <div class="unit">${esc(unit)}</div>
  </${tag}>`;
}

function card(g) {
  const LIMIT = 5;
  const open = state.expanded.has(g.key);
  const shown = open ? g.offers : g.offers.slice(0, LIMIT);
  const multi = g.offers.filter(o => o.available).length > 1;
  const appCount = new Set(g.offers.map(o => o.platform)).size;
  return `<article class="card">
    <div class="card-top">
      ${g.discount > 0 ? `<span class="badge">${g.discount}% OFF</span>` : ''}
      ${appCount > 1 ? `<span class="badge multi">${appCount} apps</span>` : ''}
      ${g.image ? `<img src="${esc(g.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'noimg',textContent:'🛒'}))">` : '<span class="noimg">🛒</span>'}
    </div>
    <div class="card-body">
      ${g.brand ? `<div class="card-brand">${esc(g.brand)}</div>` : ''}
      <h3 class="card-title" title="${esc(g.title)}">${esc(g.title)}</h3>
      ${g.gap > 0 ? `<div class="save-line">Save ${rupee(g.gap)} by picking ${esc(PLAT[g.best.platform].name)}</div>` : ''}
      ${shown.map(o => offerRow(o, o === g.best && g.hasStock, multi)).join('')}
      ${g.offers.length > LIMIT ? `<button class="more-btn" data-key="${esc(g.key)}">${open ? 'Show less' : `+${g.offers.length - LIMIT} more`}</button>` : ''}
    </div>
  </article>`;
}

function renderResults() {
  const app = $('#app');
  const q = currentQuery() || '';
  const r = state.results;
  const f = state.filters;

  const counts = {};
  if (r) for (const id of PLAT_IDS) counts[id] = r.platforms[id];

  const filtersHtml = `
    <aside class="filters" id="filters">
      <h3>Filters</h3>
      <h4>Sort</h4>
      ${SORTS.map(([v, l]) => `<label class="opt"><input type="radio" name="sort" value="${v}" ${f.sort === v ? 'checked' : ''}> ${l}</label>`).join('')}
      <h4>Availability</h4>
      <label class="opt"><input type="checkbox" id="fStock" ${f.inStock ? 'checked' : ''}> In stock only</label>
      <label class="opt"><input type="checkbox" id="fFast" ${f.fast ? 'checked' : ''}> Delivery under 10 min</label>
      <h4>Apps · ${f.apps.size}/${PLAT_IDS.length}</h4>
      ${PLAT_IDS.map(id => {
        const c = counts[id];
        const sub = !r ? '' : c?.ok ? (c.sla ? shortEta(c.sla) : '') : `<small class="err">${esc(c?.error || '')}</small>`;
        return `<label class="opt"><input type="checkbox" data-app="${id}" ${f.apps.has(id) ? 'checked' : ''}>
          <span class="grow"><span>${esc(PLAT[id].name)}</span>${typeof sub === 'string' && sub.startsWith('<') ? sub : sub ? `<small>${esc(sub)}</small>` : ''}</span>
          <span class="count">${r ? (c?.count ?? 0) : ''}</span></label>`;
      }).join('')}
      <button class="btn filters-close" id="filtersDone">Show results</button>
    </aside>`;

  let body;
  if (state.loading) {
    body = `<div class="loading-row">Checking ${PLAT_IDS.map(id => badge(id)).join(' ')} for “${esc(q)}”…</div>
      <div class="grid">${'<div class="skel"></div>'.repeat(6)}</div>`;
  } else if (state.error) {
    body = `<div class="empty"><div class="big">⚠️</div><h3>Couldn’t compare prices</h3><p>${esc(state.error)}</p><button class="btn ghost" id="retry">Try again</button></div>`;
  } else if (r) {
    const groups = viewGroups();
    const failed = PLAT_IDS.filter(id => !r.platforms[id]?.ok);
    const okCount = PLAT_IDS.length - failed.length;
    body = `
      ${failed.length ? `<div class="notice">⚠️ <span>${failed.map(id => `<b>${esc(PLAT[id].name)}</b>: ${esc(r.platforms[id].error)}`).join(' · ')}</span></div>` : ''}
      <div class="summary">Checked <b>${okCount} apps</b> · ${r.totalProducts} listings matched into <b>${groups.length} products</b>${r.creditsRemaining ? ` · ${esc(r.creditsRemaining)} API credits left` : ''}</div>
      ${groups.length ? `<div class="grid">${groups.map(card).join('')}</div>` :
        `<div class="empty"><div class="big">🧺</div><h3>No matches</h3><p>${r.totalProducts ? 'Try loosening the filters.' : 'None of the apps returned results for this search at your location.'}</p></div>`}`;
  } else {
    body = '';
  }

  app.innerHTML = `
    <div class="wrap results">
      ${filtersHtml}
      <section>
        <div class="toolbar">
          <button class="chip filters-btn" id="filtersBtn">⚙︎ Filters</button>
          <button class="chip ${f.sort === 'price_asc' ? 'on' : ''}" data-quick="cheap">Cheapest first</button>
          <button class="chip ${f.inStock ? 'on' : ''}" data-quick="stock">In stock</button>
          <button class="chip ${f.fast ? 'on' : ''}" data-quick="fast">Under 10 min</button>
          <button class="chip ${f.sort === 'saving_desc' ? 'on' : ''}" data-quick="gap">Biggest savings</button>
        </div>
        ${body}
      </section>
    </div>`;

  // events
  app.querySelectorAll('input[name=sort]').forEach(i => i.addEventListener('change', () => { f.sort = i.value; renderResults(); }));
  $('#fStock').addEventListener('change', e => { f.inStock = e.target.checked; renderResults(); });
  $('#fFast').addEventListener('change', e => { f.fast = e.target.checked; renderResults(); });
  app.querySelectorAll('[data-app]').forEach(i => i.addEventListener('change', () => {
    i.checked ? f.apps.add(i.dataset.app) : f.apps.delete(i.dataset.app); renderResults();
  }));
  app.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.quick;
    if (k === 'cheap') f.sort = f.sort === 'price_asc' ? 'relevance' : 'price_asc';
    if (k === 'gap') f.sort = f.sort === 'saving_desc' ? 'relevance' : 'saving_desc';
    if (k === 'stock') f.inStock = !f.inStock;
    if (k === 'fast') f.fast = !f.fast;
    renderResults();
  }));
  app.querySelectorAll('.more-btn').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.key; state.expanded.has(k) ? state.expanded.delete(k) : state.expanded.add(k); renderResults();
  }));
  $('#retry')?.addEventListener('click', () => runSearch(q));
  $('#filtersBtn').addEventListener('click', () => $('#filters').classList.add('open'));
  $('#filtersDone').addEventListener('click', () => $('#filters').classList.remove('open'));
}

// ---------- location ----------
function renderLocPill() {
  const l = state.location;
  $('#locLabel').textContent = l ? l.label : 'Set delivery location';
  $('#locBtn').classList.toggle('unset', !l);
  $('#locBtn').title = l ? l.address : '';
}

function openLoc() {
  $('#locSheet').hidden = false;
  $('#locQ').value = '';
  $('#locResults').innerHTML = '';
  renderLocLists();
  setTimeout(() => $('#locQ').focus(), 50);
}
function closeLoc() { $('#locSheet').hidden = true; }

function locItem(l, i, removable) {
  return `<div class="loc-item" role="button" tabindex="0" data-pick="${i}">
    <svg viewBox="0 0 24 24" class="ic">${removable ? '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' : '<path d="M12 22s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12Z"/><circle cx="12" cy="10" r="2.6"/>'}</svg>
    <span class="grow"><span class="t">${esc(l.label)}</span><small>${esc(l.address)}</small></span>
    ${removable ? `<button class="icon-btn" data-rm="${i}" aria-label="Remove"><svg viewBox="0 0 24 24" class="ic"><path d="M6 6l12 12M18 6 6 18"/></svg></button>` : ''}
  </div>`;
}

function renderLocLists() {
  const l = state.location;
  $('#locCurrent').innerHTML = l ? `<div class="current"><small>Delivering to</small><p>${esc(l.address)}</p>
    <div class="pin-row">Pincode <input id="pinInput" inputmode="numeric" maxlength="6" value="${esc(l.pincode || '')}" placeholder="560001"> <span>Flipkart Minutes needs this</span></div></div>` : '';
  const rec = state.recentLocs.filter(x => !l || x.lat !== l.lat || x.lon !== l.lon);
  $('#locRecent').innerHTML = rec.length ? `<div class="list-label">RECENT LOCATIONS</div>${rec.map(x => locItem(x, state.recentLocs.indexOf(x), true)).join('')}` : '';
  $('#locRecent').querySelectorAll('[data-pick]').forEach(el => el.addEventListener('click', e => {
    if (e.target.closest('[data-rm]')) return;
    setLocation(state.recentLocs[+el.dataset.pick]);
  }));
  $('#locRecent').querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => {
    state.recentLocs.splice(+b.dataset.rm, 1); store.set('recentLocs', state.recentLocs); renderLocLists();
  }));
  $('#pinInput')?.addEventListener('change', e => {
    const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
    setLocation({ ...state.location, pincode: pin }, true);
  });
}

function setLocation(loc, keepOpen) {
  if (!loc) return;
  state.location = loc;
  store.set('location', loc);
  state.recentLocs = [loc, ...state.recentLocs.filter(x => x.lat !== loc.lat || x.lon !== loc.lon)].slice(0, 5);
  store.set('recentLocs', state.recentLocs);
  renderLocPill();
  state.eta = {};
  loadEta();
  if (!keepOpen) closeLoc(); else renderLocLists();
  const q = state.pendingQuery || currentQuery();
  state.pendingQuery = null;
  if (q) go(q); else renderHome();
}

let lastGeo = [];
const searchPlaces = debounce(async q => {
  const box = $('#locResults');
  if (q.trim().length < 3) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="loc-item"><small>Searching…</small></div>';
  try {
    const r = await api('/api/geo/search?q=' + encodeURIComponent(q));
    lastGeo = r.results;
    box.innerHTML = lastGeo.length ? lastGeo.map((l, i) => locItem(l, i, false)).join('') : '<div class="loc-item"><small>No places found. Try a nearby landmark or pincode.</small></div>';
    box.querySelectorAll('[data-pick]').forEach(el => el.addEventListener('click', () => setLocation(lastGeo[+el.dataset.pick])));
  } catch (e) { box.innerHTML = `<div class="loc-item"><small>${esc(e.message)}</small></div>`; }
}, 400);

function useGps() {
  const note = $('#gpsNote');
  if (!navigator.geolocation) { note.textContent = 'Location is not supported in this browser'; return; }
  if (!window.isSecureContext) { note.textContent = 'Current location needs HTTPS or localhost. Search for your area instead.'; return; }
  note.textContent = 'Finding you…';
  const onPos = async pos => {
    const lat = +pos.coords.latitude.toFixed(6), lon = +pos.coords.longitude.toFixed(6);
    // Keep the old pincode if reverse geocoding fails, so Flipkart Minutes etc. still work.
    try { setLocation(await api(`/api/geo/reverse?lat=${lat}&lon=${lon}`)); }
    catch { setLocation({ label: 'Current location', address: `${lat}, ${lon}`, lat, lon, pincode: state.location?.pincode || '' }); }
    note.textContent = "Uses your device's location";
  };
  const onErr = err => {
    note.textContent = err.code === 1 ? 'Location permission denied. Allow it in your browser, or search for your area.'
      : err.code === 3 ? 'Timed out getting your location. Try again or search for your area.'
      : 'Could not get your location. Search for your area instead.';
  };
  // High-accuracy GPS often fails or times out on laptops/desktops; retry with network-based location.
  navigator.geolocation.getCurrentPosition(onPos, err => {
    if (err.code === 1) return onErr(err);
    navigator.geolocation.getCurrentPosition(onPos, onErr, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
}

// ---------- boot ----------
$('#locBtn').addEventListener('click', openLoc);
$('#locClose').addEventListener('click', closeLoc);
$('#locSheet').addEventListener('click', e => { if (e.target.id === 'locSheet') closeLoc(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeLoc(); $('#filters')?.classList.remove('open'); } });
$('#locQ').addEventListener('input', e => searchPlaces(e.target.value));
$('#gpsBtn').addEventListener('click', useGps);
$('#topSearch').addEventListener('submit', e => { e.preventDefault(); go($('#topQ').value); });

renderLocPill();
loadEta();
route();
