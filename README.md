# BasketBhav

**Find the best *bhav* (price) before you add to cart.**

BasketBhav compares live grocery prices across five Indian quick-commerce apps (**Blinkit, Zepto, Swiggy Instamart, Flipkart Minutes and BigBasket**) for your delivery address. Search once and it checks every app in parallel, matches the same product across them, and shows the cheapest option, the per-unit price and the delivery time.

![BasketBhav home page](docs/screenshots/home.png)

## Features

- **One search, five apps.** All platforms are queried in parallel. If one app is slow or down, the others still show results, with a notice saying which one failed.
- **Cross-app product matching.** Listings for the same product and pack size are grouped into one card, so you can compare like for like.
- **Unit pricing.** Pack sizes such as `2 x 200 ml`, `1.25 L` or `500 g` are parsed, so prices can be compared per 100 ml, per 100 g or per piece.
- **Delivery times.** Live ETAs for each app at your address.
- **Filters and sorting.** Sort by relevance, price, unit price, discount or biggest saving. Filter to in-stock items, delivery under 10 minutes, or specific apps.
- **Location search.** Look up any area, landmark or pincode in India (via OpenStreetMap), or use your device's location.
- **Deep links.** Click an offer to open that product in the app.

### Search results

Prices from each app side by side, with the lowest highlighted and the saving called out:

![Search results for "amul butter"](docs/screenshots/search-results.png)

### Delivery location

Prices and stock depend on the dark store near you, so the location sets where each app is checked:

![Delivery location picker](docs/screenshots/location-picker.png)

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 18 or newer
- An API key from [QuickCommerceAPI](https://quickcommerceapi.com), which provides the price data

There are no npm dependencies, so you don't need to run `npm install`.

### Setup

1. Clone the repository:

   ```bash
   git clone https://github.com/by-raj/BasketBhav.git
   cd BasketBhav
   ```

2. Copy the example env file and add your API key:

   ```bash
   cp .env.example .env
   ```

   ```env
   QCAPI_KEY=your_quickcommerceapi_key
   # PORT=3000   (optional)
   ```

3. Start the server:

   ```bash
   npm start
   ```

4. Open <http://localhost:3000>.

> "Use my current location" needs a secure context: it works on `localhost` and over HTTPS. On other origins, search for your area instead.

## How it works

```
Browser (public/)  ──►  Node server (src/server.js)  ──►  QuickCommerceAPI  (search, ETAs)
                                                    └─►  OpenStreetMap Nominatim  (geocoding)
```

- **Backend:** a zero-dependency Node HTTP server. It keeps the API key on the server, sends each search to all platforms at once, and caches responses in memory (searches for 5 minutes, ETAs for 2 minutes, geocoding for 24 hours) to save API credits.
- **Matching** (`src/lib/match.js`): normalises each app's product data, then groups offers from different apps when the pack size matches and the product names are similar enough.
- **Frontend:** a single-page app in plain HTML, CSS and JavaScript, with no build step and hash-based routing (`#/search/<query>`).

### API endpoints

| Endpoint | Description |
| --- | --- |
| `GET /api/search?q=&lat=&lon=&pincode=` | Search all platforms and return matched product groups |
| `GET /api/eta?lat=&lon=&pincode=` | Delivery ETA for each platform |
| `GET /api/geo/search?q=` | Search for places in India |
| `GET /api/geo/reverse?lat=&lon=` | Turn coordinates into an address and pincode |

Flipkart Minutes needs a pincode. The others work from latitude and longitude alone.

## Project structure

```
├── server.js            # Entry point
├── src/
│   ├── server.js        # HTTP server, API routes, caching, static files
│   └── lib/match.js     # Product normalisation and cross-app matching
└── public/
    ├── index.html
    ├── app.js           # Frontend SPA
    └── styles.css
```

## Disclaimer

BasketBhav compares listed prices. The final price, fees and stock are set by each app at checkout. BasketBhav is not affiliated with Blinkit, Zepto, Swiggy, Flipkart or BigBasket. Price data comes from QuickCommerceAPI, and location data from © OpenStreetMap contributors.
