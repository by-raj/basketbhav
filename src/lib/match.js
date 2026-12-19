// Product normalisation + cross-platform matching for BasketBhav.

const STOP = new Set([
  'the', 'of', 'and', 'with', 'a', 'an', 'for', 'in', 'pack', 'combo', 'new',
  'x', 'pc', 'pcs', 'piece', 'pieces', 'unit', 'units', 'n', 'free'
]);

function toNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = parseFloat(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function firstImage(images, p) {
  const list = Array.isArray(images) ? images : images ? [images] : [];
  for (const img of list) {
    if (typeof img === 'string' && img) return img;
    if (img && typeof img === 'object') return img.url || img.src || img.image || null;
  }
  return p.image || p.image_url || p.thumbnail || null;
}

function isAvailable(p) {
  const a = p.available ?? p.in_stock ?? p.availability;
  if (typeof a === 'boolean') return a;
  if (typeof a === 'number') return a > 0;
  if (typeof a === 'string') return !/out|unavail|false|no/i.test(a);
  const inv = toNumber(p.inventory);
  return inv === null ? true : inv > 0;
}

// Parse quantity strings like "750 ml", "1.25 L", "2 x 200 ml", "1 pc (750 ml)", "500 g", "1 kg"
function parseQuantity(q) {
  if (!q) return null;
  const s = String(q).toLowerCase().replace(/,/g, '');
  const unitRe = /(\d+(?:\.\d+)?)\s*(ml|millilitre|milliliter|ltr|litre|liter|lt|l|kg|kilogram|gm|gms|grams|gram|g)\b/g;
  const matches = [...s.matchAll(unitRe)];
  if (matches.length) {
    // Prefer a multiplied pack like "2 x 200 ml"
    const multi = s.match(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(ml|ltr|litre|liter|lt|l|kg|gm|gms|grams|gram|g)\b/);
    let count = 1, val, unit;
    if (multi) { count = +multi[1]; val = +multi[2]; unit = multi[3]; }
    else { val = +matches[0][1]; unit = matches[0][2]; }
    let base, amount;
    if (/^(ml|millilitre|milliliter)$/.test(unit)) { base = 'ml'; amount = val; }
    else if (/^(ltr|litre|liter|lt|l)$/.test(unit)) { base = 'ml'; amount = val * 1000; }
    else if (/^(kg|kilogram)$/.test(unit)) { base = 'g'; amount = val * 1000; }
    else { base = 'g'; amount = val; }
    return { base, amount: Math.round(amount * count * 100) / 100 };
  }
  const pcs = s.match(/(\d+)\s*(pc|pcs|piece|pieces|unit|units|n|nos|eggs?|pack)\b/);
  if (pcs) return { base: 'pc', amount: +pcs[1] };
  return null;
}

function unitPrice(price, qty) {
  if (!price || !qty || !qty.amount) return null;
  if (qty.base === 'pc') return { value: price / qty.amount, label: 'pc' };
  const per = qty.base === 'ml' ? '100 ml' : '100 g';
  return { value: (price / qty.amount) * 100, label: per };
}

export function normaliseProduct(p, platformId, rank) {
  const price = toNumber(p.offer_price ?? p.price ?? p.selling_price);
  let mrp = toNumber(p.mrp ?? p.max_price);
  if (!mrp || (price && mrp < price)) mrp = price;
  const quantity = p.quantity ? String(p.quantity) : '';
  const qty = parseQuantity(quantity) || parseQuantity(p.name);
  const plat = p.platform && typeof p.platform === 'object' ? p.platform : {};
  return {
    id: String(p.id ?? p.item_id ?? `${platformId}-${rank}`),
    platform: platformId,
    name: String(p.name || '').trim(),
    brand: p.brand ? String(p.brand).trim() : '',
    quantity,
    qty,
    available: isAvailable(p),
    price,
    mrp,
    unit: unitPrice(price, qty),
    image: firstImage(p.images, p),
    deeplink: p.deeplink || p.url || null,
    sla: plat.sla || null,
    rank
  };
}

function tokens(name, brand) {
  const s = `${name}`.toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\d+(\.\d+)?\s*(ml|l|ltr|litre|liter|kg|g|gm|gms|grams?|pcs?|x)\b/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ');
  const set = new Set(s.split(/\s+/).filter(t => t && t.length > 1 && !STOP.has(t)));
  // Brand words are noise when one platform repeats them and another doesn't
  if (brand) for (const b of brand.toLowerCase().split(/\s+/)) if (set.size > 2) set.delete(b);
  return set;
}

function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const jacc = inter / (a.size + b.size - inter);
  const contain = inter / Math.min(a.size, b.size);
  return Math.max(jacc, contain * 0.85);
}

function sameQty(a, b) {
  if (!a || !b) return !a && !b;
  if (a.base !== b.base) return false;
  return Math.abs(a.amount - b.amount) / Math.max(a.amount, b.amount) < 0.04;
}

// Cluster offers from different platforms that look like the same product + pack size.
export function groupProducts(products) {
  const groups = [];
  const ordered = [...products].sort((x, y) => x.rank - y.rank);
  for (const p of ordered) {
    const tk = tokens(p.name, p.brand);
    let best = null, bestScore = 0;
    for (const g of groups) {
      if (g.platforms.has(p.platform)) continue;
      if (!sameQty(g.qty, p.qty)) continue;
      const score = similarity(g.tokens, tk);
      if (score > bestScore) { bestScore = score; best = g; }
    }
    if (best && bestScore >= 0.62) {
      best.offers.push(p);
      best.platforms.add(p.platform);
      if (!best.image && p.image) best.image = p.image;
      best.minRank = Math.min(best.minRank, p.rank);
    } else {
      groups.push({ tokens: tk, qty: p.qty, offers: [p], platforms: new Set([p.platform]), image: p.image, minRank: p.rank, name: p.name, brand: p.brand });
    }
  }

  return groups.map((g, i) => {
    const offers = g.offers.sort((a, b) => (b.available - a.available) || ((a.price ?? 1e9) - (b.price ?? 1e9)));
    // pick the shortest clean name as the title
    const brand = offers.find(o => o.brand)?.brand || '';
    const names = offers.map(o => o.name.replace(/\s*\([^)]*\)\s*$/, '').trim()).filter(Boolean);
    const b0 = brand.toLowerCase().split(/\s+/)[0];
    const branded = b0 ? names.filter(n => n.toLowerCase().startsWith(b0)) : [];
    const title = (branded.length ? branded : names).sort((a, b) => a.length - b.length)[0] || g.name;
    return {
      key: `g${i}-${offers[0].platform}-${offers[0].id}`,
      title, brand, image: g.image,
      offers,
      relevance: g.minRank - (g.platforms.size - 1) * 2.5
    };
  });
}
