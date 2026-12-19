# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

BasketBhav compares grocery prices across five Indian quick-commerce apps (Blinkit, Zepto, Swiggy Instamart, Flipkart Minutes, BigBasket) for a delivery location. A zero-dependency Node 18+ server proxies QuickCommerceAPI and OpenStreetMap Nominatim; the frontend is vanilla JS with no build step.

## Commands

```powershell
npm start
```

Runs `node server.js` on `http://localhost:3000` (override with `PORT`). Requires `QCAPI_KEY` in `.env` (read by a hand-rolled loader in `src/server.js`; real env vars take precedence). There are no dependencies to install, and no test suite, linter or build step. Restart the server after backend changes; frontend files are served with `no-cache`, so a browser reload picks them up.

## Architecture

- `server.js` (root) is only an entry shim that calls `start()` from `src/server.js`. Hosting platforms expect this path, so keep it.
- `src/server.js` is a bare `node:http` server with a small `routes` map (all GET-only JSON endpoints) plus a static file server for `public/` that falls back to `index.html` for unknown paths:
  - `/api/search?q&lat&lon&pincode` fans out one `/v1/search` call per platform with `Promise.allSettled`, so one failed platform never fails the whole search. Each platform's result goes through `normaliseProduct`, then all of them are clustered by `groupProducts`. Per-platform failures are returned as `platforms[id].error` (mapped via `friendlyError`), not as an HTTP error.
  - `/api/eta` makes a single `/v1/groupeta` call and maps the API's platform names back to our IDs by fuzzy name matching.
  - `/api/geo/search` and `/api/geo/reverse` proxy Nominatim (India only) so a proper User-Agent is sent; `placeFrom` derives a short label and a 6-digit pincode.
- In-memory cache (`cached()`) stores **promises** keyed by query + rounded lat/lon + pincode, so concurrent identical requests share one upstream call. It evicts failures and caps at 500 entries. TTLs: search 5 min, ETA 2 min, geo 24 h. This exists to save paid API credits; keep it in front of any new upstream call.
- Platform IDs are the exact, case-sensitive QuickCommerceAPI identifiers: `BlinkIt`, `Zepto`, `Swiggy`, `Minutes`, `BigBasket`. They are duplicated in `PLATFORMS` (server) and `PLAT` (`public/app.js`, display names and badge CSS classes `pb-<badge>` in `styles.css`). Adding a platform means updating all three. `Minutes` (Flipkart) requires a pincode (`NEEDS_PINCODE`).
- `src/lib/match.js` holds the cross-platform matching logic:
  - `normaliseProduct` tolerates several upstream field-name variants (`offer_price`/`price`/`selling_price`, `mrp`/`max_price`, etc.) and parses pack sizes into `{base: 'ml'|'g'|'pc', amount}` for unit prices (per 100 ml/100 g/pc).
  - `groupProducts` greedily clusters offers in rank order. An offer joins a group only if that group has no offer from the same platform yet, the pack size matches within 4%, and the token similarity (max of Jaccard and 0.85 × containment, ignoring stop words, quantities and brand words) is at least 0.62. Group `relevance` rewards appearing on more platforms.
- `public/app.js` is a single-file SPA with hash routing (`#/search/<query>`). State lives in one `state` object; views are re-rendered wholesale with template strings (`renderHome`, `renderResults`), and listeners are re-bound after each render. Filtering and sorting happen client-side in `viewGroups()` over the server's groups. Location, recent locations and recent searches persist in `localStorage` under the `bb:` prefix. A hard-coded `DEFAULT_LOCATION` (Bengaluru) is used when none is saved.
- The UI deliberately treats a returned ETA as "open" even when the API's `open` flag says false (see the comment in `renderHome`).
