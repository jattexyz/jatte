# LARP audit: every claim on jatte.xyz and in this repo, with its evidence

Audited **2026-12-11, 01:20 to 01:50 UTC, against production `https://jatte.xyz`** (VPS behind Cloudflare), the
public repo `github.com/jattexyz/jatte` (fresh clone). Market state at audit time: NYSE
closed, overnight. The last close was Thu 10 Dec 21:00 UTC, and the next open is Fri 11 Dec 14:30 UTC.

The two independent checkers are in this repo: `scripts/verify-live.mjs` (pool, close, perp and gap vs raw `eth_call` and the Hyperliquid API) and `scripts/verify-opens.mjs` (open prints). Anyone can re-run them against jatte.xyz. A re-run at 01:50 UTC (NVDA, SPY, MSTR) gave a pool mid within 1.2 to 3.5 bps (the pool moved in the up to 30 s since the site read it), exact closes and exact open prints.

Status words:

- **PROVEN**: a named command, endpoint or file shows it today, on production where that applies.
- **LIVE**: a number computed at request time from a named source. Spot-checked independently where marked.
- **PENDING**: the site says "not yet" and shows no value.
- **FLAG**: wrong or unproven.

## Production numbers at audit time (`/api/board`, `/api/history`, `/api/status`, 01:45 UTC)

| What | Value |
| --- | --- |
| Stock tokens on the board | 75, each with a live USDG pool |
| With a Chainlink close | 30. One of them, SGOV, has a round that is too old at the close, so it is shown as stale with no gap. 29 have a gap. |
| With a perp mark | 41 shown. 42 perps match; SNDK's perp is hidden because it sits more than 25% away from the stock. |
| Thin pools | 41 of 75 |
| Tags | 20 Ride, 6 Fade, 49 untagged (under 25 bps, or no close) |
| Pools in use, by fee tier | 13 at 0.05%, 42 at 0.3%, 20 at 1%. 124 pools considered in total. |
| USDG in the pools in use | $2.87M |
| Collector | since Thu 10 Dec 00:22:34 UTC: 307 snapshots, 1 open scored (Thu 10 Dec), 11 gaps closed, 17 ran, 0 flat |
| Sources on `/status` | pools, chainlink, perps, collector and candles all ok. The RPC uses the official endpoint; it last switched after an `official: status 503`, and the mirror served 2,782 requests. |

## Independent spot-check (raw `eth_call` and the Hyperliquid info API, no Jatte code)

Seven stocks were checked: TSLA, NVDA, AAPL, GME, MSTR, COIN and AMZN (`scripts/verify-live.mjs`, 01:24 UTC).

| Check | Result |
| --- | --- |
| Pool mid = `slot0` sqrtPrice, decimals and token order read from the pool | **0.0 bps difference on all 7** (the board was read 13 to 16 s earlier) |
| Close = feed `getRoundData(roundId)` for the round the site shows | **value and round time exact on all 7** |
| That round is the last one at or before 21:00 UTC | **yes on all 7**: round id + 1 is after 21:00 UTC each time (21:00:42 to 23:59:51) |
| Perp mark vs Hyperliquid `metaAndAssetCtxs` (dex `xyz`) | -1.6 to +3.2 bps. The two reads were 17 s apart. |
| `gap_bps` and `perp_gap_bps` recomputed from those numbers | exact on all 7 |
| Scored open print = first Chainlink round at or after 14:30 UTC (independent binary search) | NVDA 131.93031739, TSLA 351.67105 and GME 25.49: value and round time exact (`scripts/verify-opens.mjs`) |

## Open items

1. **X account `@jattexyz`.** Linked in the nav and footers; the account is being set up. **PENDING**.
2. **Contract address.** Empty until launch, so the site shows "CA soon" and a disabled Buy. **PENDING**.
3. **History origin.** The snapshots up to Thu 10 Dec 21:58 UTC were written by the same collector code on the first
   machine it ran on; the file then moved with the service to the current server, which has appended its own since
   22:04 UTC. The Thu 10 Dec open was scored by that first run. Real snapshots, nothing back-filled.

## Home `/`

| Claim (where) | Status | Evidence |
| --- | --- | --- |
| "Pool price, last close and perp mark for every Robinhood stock token, live" (hero) | LIVE | 75 rows from `/api/board`; 7 spot-checked above. "Every stock token" means every one with a live USDG pool (`/docs#stocks`). |
| "Then how each gap ended at the open" (hero) | LIVE | `/api/history`: 1 open scored, with 28 stock results. NVDA, TSLA and GME re-derived independently. |
| Live pill: market state, top gap | LIVE | `market.label` "NYSE closed, overnight"; the top gap was GME -1313 bps at 01:24 UTC (pool 22.03 vs close 25.355; Chainlink's latest round is 21.92, so the drop is real). |
| "16:00 New York: the exchange closes…" | PROVEN | `server/session.mjs` `sessionFor`. `/api/board` `lastClose` = 1796936400 = Thu 10 Dec 21:00 UTC (16:00 EST). |
| "All night, all weekend: the token keeps trading in its pool" / "reads it every 30 seconds" | PROVEN | `pools.readAt` was 13 to 16 s old at every fetch; `live.mjs` uses a 30e3 ms interval; block 135,164,248 is advancing. |
| "Every 5 minutes: Jatte files the pool, the close, the perp and the gap" | PROVEN | 307 snapshots since 00:22 UTC Thu 10 Dec, with no hole over 7 min in the last 288. |
| Chart "GME perp vs last close, 72 h, 15 minute candles, Pool now -1313 bps" | LIVE | `/api/chart` ← Hyperliquid `candleSnapshot`, 289 candles for `xyz:GME` (`/status`). |
| Gap.desk numbers, scenario P&Ls; "Both legs pay the pool fee and price impact from the live quote" | LIVE / PROVEN | `/api/plan` returns entry and exit quotes from the V3 tick simulation; test "plan: … exit cost counts". |
| 01.read / 02.compare / 03.settle copy | PROVEN | As above: `bestPool()` at $1,000, Chainlink `readClose()` binary search (spot-check), `recordOpens()` (1 open scored). |
| Gap Board top 8, tags, "Tags describe the numbers; they are not calls." | LIVE / PROVEN | `gapRow()`: mechanical tag rule, test "gapRow: tags follow the perp". |
| "Every stock on the chain" wall: 75 tiles | LIVE | `/api/board` 75 rows. |
| FAQ thin pool ">0.75% beyond the fee or under $5,000 of USDG" | PROVEN | `gap.mjs` `isThin()`, test "isThin". |
| FAQ fees "0.05% to 1% by pool" | PROVEN | The pools in use are at 0.05%, 0.3% and 1% (fee tiers above). |
| FAQ "Does Jatte hold my funds? Never." | PROVEN | There is no wallet or signing code. On production, `/rpc` `eth_sendRawTransaction`, `eth_sendTransaction`, `personal_sign` and `eth_getLogs` all return 403, as does a batch that hides a send. `eth_chainId` returns `0x1237`. |
| FAQ "the history page counts how often each happened" | LIVE | 11 closed and 17 ran from 1 session; the page says "too few to mean much yet". |
| Footer "Every time on this site is UTC" | PROVEN | Every clock time in the rendered text of the 8 pages is marked UTC (inline or by its label, e.g. "NEXT OPEN, UTC"), except the New York session times, which say "New York". |
| Nav and footer "X @jattexyz" | PENDING | Open item 1. |
| "CA soon", disabled "Buy $JATTE" | PENDING | `brand.json` `ca` is empty. The Buy link is aria-disabled and its click is cancelled (tested at 1440 and 390). |

## Board `/app` (+ `#SYM`, `#planner`)

| Claim | Status | Evidence |
| --- | --- | --- |
| Rows: the pool with the cheapest $1,000 round trip vs the last close vs the perp | PROVEN / LIVE | `bestPool()`. `/status` lists all 124 candidate pools with `chosen`; the 7 spot-checked pool addresses match `slot0`. |
| KPI tiles: widest above, widest below, median gap, USDG in the pools | LIVE | At 01:45 UTC: ASML +11.8, GME -1322.1, median -109.4, $2.87M across 75 pools (`/api/kpi` = `kpiOf`, test "kpiOf…"). |
| Filters All / Above / Below / Thin | LIVE | They return 75 / 3 / 26 / 41 rows. The counts add up: 29 gaps, of which 3 above and 26 below. Tested at 1440 and 390. |
| Gap map, detail panel, "$1k round trip" | LIVE | The same rows. The detail panel opens and closes on click; the hash follows (tested). |
| Planner: fade/ride, $10 to $250k, both swaps charged, three opens, thin warning | PROVEN | `/api/plan?usd=1e30` clamps to 250000, `usd=-5` to 10, junk to 1000; `side=junk` falls back to fade. |
| "The swap link opens the Uniswap app with the pair filled in" | PROVEN | In headless Chrome, `app.uniswap.org/swap?chain=robinhood&…` shows USDG → NVDA on Robinhood Chain, with Uniswap's own market-hours note. |
| "Pool on Blockscout" links | PROVEN | 130+ distinct `robinhoodchain.blockscout.com/address/…` links all answer 200. |
| Ctrl K search | PROVEN | "amz" lists 1 stock, and Enter opens `/app#AMZN` (1440 and 390). |

## History `/history`

| Claim | Status | Evidence |
| --- | --- | --- |
| "Collecting since Thu 10 Dec 00:22 UTC: N snapshots, M opens scored" | LIVE | `/api/history` `since` 1796862154, 307 snapshots, 1 session. Origin: open item 3. |
| "Nothing is back-filled" | PROVEN | `snapshot()` only appends; there is no import path. See open item 3. |
| Opens table (17 rows shown) and Closed / Ran / Flat definitions | PROVEN | `sessionOutcome()`. NVDA, TSLA and GME open prints were verified on chain. GME counts as "closed" although the open crossed the close (pre -38 bps, open +59 bps): captured = -1.5 < 0.5. That is right for a fade, but the page wording "nearer the last close than half way" fits it loosely. LOW. |

## Docs `/docs`

| Claim | Status | Evidence |
| --- | --- | --- |
| Factory `0x1f7d…2EfA`, chain id 4663, fee tiers 0.01/0.05/0.3/1% | PROVEN | `eth_chainId` returns `0x1237` through production `/rpc`; `pools.mjs` `FEES`. |
| "Chain reads go through Multicall3 and are read-only"; `/rpc` "refuses anything but reads" | PROVEN | The production `/rpc` tests above. |
| Close definition, 8 h staleness rule | PROVEN | Spot-check (round + 1 is after the close, 7/7). SGOV shows as stale with no gap (`/api/board`). |
| "Checked on 10 Dec 2026: Hyperliquid's oracle keeps moving after the close…" | PROVEN | Dated and quoted from LOG.md, 00:13 UTC. |
| SPY has no matching perp | PROVEN | `/api/board` SPY `perp: null`. |
| API table | PROVEN | All 8 paths answer 200 on production, `/api/kpi` included. |
| History: where snapshots live | PROVEN | The docs say "in its data folder" and give the collector start date. |
| Source code | PROVEN | GitHub links in the nav, both footers and `/docs#source`. |

## Status `/status` and Feed `/feed`

| Claim | Status | Evidence |
| --- | --- | --- |
| "Every number on Jatte comes from one of these sources." | PROVEN | Spot-check plus the code (`live.mjs` `state.sources`). No fixtures in `web-src/`. |
| RPC card: endpoint in use, failover, mirror count | LIVE | `using: official`, `lastError: official: status 503`, `mirrorServed: 2782`. |
| `/feed` and `/api/gaps`: top gaps with one text line each | LIVE | The 12 rows match `/api/board` (GME, DELL, ANT, SPCX, SLV, CRWV, …). |

## Site-wide technical checks (Playwright, 1440 and 390, 8 pages, after the 11 Dec redeploy)

| Check | Result |
| --- | --- |
| Console errors, failed requests, CSP violations | 0 (only the 404 page's own 404) |
| Horizontal scroll, broken images, mixed content, missing anchors | 0 / 0 / 0 / 0 |
| Link preview | absolute `https://jatte.xyz/img/og.jpg` (1200x630), `og:url`, canonical, `twitter:image`, `twitter:site` |
| `/sitemap.xml`, `/favicon.ico`, robots.txt | 200 / 200; robots names the sitemap and disallows `/rpc` |
| API bad input | unknown symbol 404, no close 409, unknown `/api/*` JSON 404, `/rpc` batch over 20 413, writes 403 |
| Static path guard | `web + sep`; paths outside `web/` return 404 |

## Repo `github.com/jattexyz/jatte`

| Claim | Status | Evidence |
| --- | --- | --- |
| Public, MIT | PROVEN | GitHub API: public, `license.spdx_id: MIT`, homepage https://jatte.xyz, created 2026-12-10. |
| Same code as production | PROVEN | `server/`, `serve.mjs`, `web-src/`, `config/` and `test/` match this folder (ignoring CRLF). Live HTML with the boot JSON stripped is byte-identical to `npm run build` output for 5 pages. |
| "npm test" | PROVEN | Fresh clone: `npm ci` OK, 17/17 pass (Node 26.13). |
| It runs from a fresh clone | PROVEN | `npm ci && npm test && npm run build && npm start` in an empty folder builds without `brand.json` (public defaults); `/api/board` serves 75 rows, 30 closes and 29 gaps after the cold pass. |
| No secrets | PROVEN | No `.env`, key or token in the tracked files. |
| README | PROVEN | Live URL, fresh-clone steps, links to `/status` and this file. |
