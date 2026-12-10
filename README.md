# Jatte

A live desk for the after-hours and weekend gap of Robinhood stock tokens. For every stock token with a live USDG
Uniswap pool on Robinhood Chain it shows the pool price, the last regular-session close (Chainlink) and the
Hyperliquid perp mark, the gap between them in bps, a planner for the next open, and the history of how each gap
ended. Everything is read-only: no wallet, no keys, no transactions.

## Start

Needs Node 20+ (tested on Node 22, Windows 10).

```
npm install
npm run build      # web-src/ -> web/ (only needed after editing web-src/)
npm start          # http://127.0.0.1:5480
```

The first live pass takes about a minute (pool discovery over every fee tier). Until then the pages show the last
board from `data/board-cache.json`, marked as cached, or "Reading the chain" on a fresh checkout.
Leave the server running: the gap collector writes a snapshot every 5 minutes and scores each 09:30 New York open.

Environment (all optional): `JATTE_DATA` (data folder, default `./data`), `HL_URL`, `HL_DEX` (default `xyz`),
plus the RPC settings read by `server/env.mjs` (official Robinhood Chain RPC with a public mirror as failover).

## Pages and endpoints

| Path | What |
| --- | --- |
| `/` | Home: pointillist WebGL story (desktop), live desk, how it works, top 8 gaps, every stock, stats, FAQ |
| `/app`, `/app#NVDA`, `/app#planner` | The desk: KPI row, gap map, the Gap Board with a detail panel per stock, Planner.gap docked; the hash selects a stock or opens the planner; Ctrl K searches |
| `/history` | Collector summary, gap lines since collecting began, scored opens |
| `/docs` | Definitions, formulas, sources, API, limits |
| `/status` | Each data source with last update and last error, RPC state, every pool considered |
| `/feed` | Top gaps now as plain HTML (for a bot to read later; no bot is built) |
| `/api/board` `/api/gaps` `/api/plan?sym=NVDA&side=fade&usd=1000` `/api/history` `/api/chart` `/api/spark` `/api/kpi` `/api/status` | JSON (`/api/spark`: each pool mid and perp mark since the last close, from the 5 minute snapshots; `/api/kpi`: the four desk KPIs now and over the last 288 snapshots) |
| `/rpc` | Same-origin read-only JSON-RPC proxy (method allowlist, max 20 per batch, send methods return 403) |

## Scripts

| Command | What |
| --- | --- |
| `npm test` | Gap math, planner, session scoring, thin rule, V3 tick math and swap simulation, Chainlink close search, Hyperliquid parsing, NYSE calendar, desk KPIs (17 tests) |
| `npm run discover` | Every V3 USDG pool per stock token and the one used at $1,000 |
| `npm run verify-sources` | Which close source works per stock (Chainlink round at the close; Hyperliquid oracle sampled twice to show it moves after hours) |
| `node scripts/once.mjs` | One full live pass without the server, prints the board |
| `node scripts/shots.mjs` | Screenshots of every page at 1440 and 390 into `shots/`, with overflow and console-error checks |
| `bash scripts/lh.sh` | Lighthouse desktop and mobile on every page into `shots/lh/` |
| `node scripts/wow.mjs` | The wow score of the home page (1280x720) |
| `node scripts/discover-tokens.mjs [from] [to]` | Every token paired with USDG in a V3 pool whose code is the Robinhood stock-token proxy (prints JSON lines) |
| `node scripts/merge-tokens.mjs <found.jsonl>` | Adds the found stock tokens that have a live USDG pool to `config/tokens.json` |
| `node scripts/add-feeds.mjs <directory.json>` | Adds Chainlink US-equity feeds from the feed directory, each checked on chain |
| `python -I scripts/layers.py` | Cuts the hero and close-up paintings into layers (rembg + hand masks, inpainted holes, full-res webp/avif with alpha, water masks) |
| `python -I brand/logo/gen.py <root>` / `export.py <root>` | Renders the 4 gold logo concepts / exports the chosen mark, svg, favicons, apple-touch icon, x pfp |
| `node scripts/shots-fix2.mjs` | The desk at 1440 and 390 (default, row selected, gap map, planner open, palette, chart hover) + history, status, home into `shots/fix2/` |
| `python -I scripts/logos.py work/logos-raw web-src/img/logos <rejects>` | Checks the downloaded stock logos, re-encodes them to 96 px PNG + WebP, picks each chip style, writes a contact sheet |
| `node brand/logo/flat/gen-flat.mjs` / `render-flat.mjs sheet` / `render-flat.mjs export a-rosette` | The 6 flat mark options, the sheet, and the exports of the chosen parasol rosette (svg, favicons, apple-touch, pfp) |
| `python scripts/images.py` | Re-exports the web images from `img/hero-v2.jpg` and `img/closeup-v3.jpg` (crops, lanczos, webp/avif only) |

Lint: `node <path-to>/slop-lint.cjs web/*.html shots/dom/*.html` (the `shots/dom/` copies
are the rendered DOM saved by `shots.mjs`).

## Layout

```
serve.mjs            HTTP server: static web/, JSON API, /feed, /rpc proxy, boot JSON injected into pages
server/              live engine (live.mjs), pools + V3 math, Chainlink, Hyperliquid, gap math, NYSE sessions, RPC failover
config/              Chainlink feed list, stock token list
web-src/             page sources, CSS, JS (home story, hero-gl.js layered three.js painting, the app shell: shell.js, app.js, charts.js, history, status)
web-src/img/layers/  the painting layers (hero back/grass/left/right, close-up back/hand) + water masks + layers.json
brand/logo/          the flat parasol mark (flat/ sources, flat-sheet.png, exports); FIX-1 rendered concepts archived in concepts/
web-src/img/logos/   company logos per stock (nominative use, labels only) + logos.json (chip style per logo)
web/                 build output (do not edit)
data/                snapshots.jsonl (collector), sessions.json (scored opens), board-cache.json
test/                node --test suites
shots/               screenshots, rendered DOM, Lighthouse JSON (FIX-1: shots/fix1/)
```

See REPORT.md for what works and what is still missing, LARP-AUDIT.md for the evidence behind every claim on the
site, and LOG.md for the build log.
