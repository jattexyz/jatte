# LARP audit: every claim on the website, where it is, and the evidence

Audited 2026-12-10 around 01:10 UTC against the running server (127.0.0.1:5480) and the code in this folder.

Status words:

- **PROVEN**: a named command, endpoint or file shows it today.
- **LIVE**: a number computed at request time from a named source. The evidence is the code path plus `/status` showing the source as ok.
- **PENDING**: the site says "not yet" and shows no value.
- **FLAG**: needs a decision or an action from the owner.

## Owner-only items (cannot be done by an agent under the hard rules)

1. **Contract address.** `brand.json` → `ca` is empty. The site shows "CA soon" and a disabled "Buy $JATTE"; fill `ca` and run `npm run build`.
2. **Hosting and domain.** The site runs only on 127.0.0.1:5480. `og:image` is the relative `/img/og.jpg`; make it absolute once a domain exists.
3. **X account** `@jattexyz` (from brand.json) is linked in the nav and footer. Its existence was not checked from here.
4. **Uniswap app on Robinhood Chain.** The planner's swap link uses `app.uniswap.org/swap?chain=robinhood&…`. Open it once in a wallet browser to confirm the app lists the chain; the Blockscout pool link sits next to it either way.

## Home `/`

| Claim (where) | Status | Evidence |
| --- | --- | --- |
| "Pool price, last close and perp mark for every Robinhood stock token, live" (hero sub) | LIVE | `/api/board` returns 12 rows, each with `pool.mid`, `close.price` (11 with `perp.mark`, SPY none). Token list: `config/tokens.json` (12 stocks, from canarium). `npm run discover` lists the pools. |
| "Then how each gap ended at the open" (hero sub) | LIVE, young | `server/live.mjs` `recordOpens()`. `/api/history` shows `sessions: 0` until the first open after the collector started (Thu 10 Dec 14:30 UTC). The history page says so. |
| Live pill: market state, read age, top gap (hero) | LIVE | `site.js` pill ← `/api/board` `market.label` (from `server/session.mjs` `marketState`) and `ranked()[0]`. |
| "16:00 New York: the exchange closes. The last regular-session price becomes the close." (story beat 1) | PROVEN | `server/session.mjs` `sessionFor` (16:00, or 13:00 on `NYSE_EARLY_CLOSES`). Test "NYSE session state in UTC". |
| "The token keeps trading in its pool on Robinhood Chain. Jatte reads it every 30 seconds." (story beat 2) | PROVEN | `live.mjs` `start()`: `pollPools` on a 30e3 ms interval. `/status` shows the pool read age. |
| "Every 5 minutes: Jatte files the pool, the close, the perp and the gap." (story beat 3) | PROVEN | `live.mjs` `snapshot()` on a 300e3 ms interval; `data/snapshots.jsonl` (10 lines at 01:02 UTC, one per 5 min since 00:22). |
| Chart "NVDA perp vs last close, 72 hours, 15 minute candles", "Pool now +X bps" (story end line, mobile line chart) | LIVE | `/api/chart` ← Hyperliquid `candleSnapshot` 15m for the top non-thin gap with a perp; close = that stock's Chainlink close. `/status` "Hyperliquid 15 min candles: xyz:NVDA: 289 candles". |
| "The token on Robinhood Chain trades every minute of the week" (One stock, two clocks) | PROVEN | Pools are AMMs with no hours. The overnight board reads fresh `slot0` values every 30 s (`/api/board` `pool.readAt`). |
| Gap.desk: pool fee, $1k buy cost, USDG depth, Chainlink close and round, perp mark, gap, two scenario P&Ls (Pool.leg / Close.leg / Gap.out) | LIVE | `home.js` `desk()` ← `/api/board` and `/api/plan` (live quote at $1,000). |
| "Both legs pay the pool fee and price impact from the live quote." (desk) | PROVEN | `serve.mjs` `/api/plan`: entry `quote(pool, side, usd)`, exit `exitCostBps` from the opposite quote; `gap.mjs` `plan()`. Test "plan: ride a rich pool loses the gap if it closes; exit cost counts". |
| "Every 30 seconds Jatte reads the Uniswap pool … with the cheapest $1,000 round trip … quotes $1,000 both ways" (01.read) | PROVEN | `pools.mjs` `bestPool()` sorts by buy + sell cost at `QUOTE_USD = 1000`; partial fills rank last. 30 s interval as above. |
| "The last regular-session close comes from the Chainlink stock feed on the same chain." (02.compare) | PROVEN | `chainlink.mjs` `readClose()` + `rounds.mjs` binary search. Test "Chainlink close = last round at or before the close". `npm run verify-sources`: 12/12 Chainlink (LOG.md). |
| "The Hyperliquid perp mark is the third opinion." (02.compare) | LIVE | `hl.mjs` `readPerps("xyz")`: `markPx`. 11 perps (`/status`). |
| "At 09:30 New York … Jatte records whether the open sided with the close or with the pool." (03.settle) | PROVEN (code), PENDING (data) | `recordOpens()` + `gap.mjs` `sessionOutcome()` (test "sessionOutcome"). No open has been scored yet. |
| Gap Board top 8: pool, close, gap, perp mark, perp gap, $1k cost, read age, Fade/Ride tag | LIVE | `home.js` `board()` ← `/api/board`. Tags: `gap.mjs` `gapRow()`, test "gapRow: tags follow the perp". |
| "Tags describe the numbers; they are not calls." | PROVEN | The tag rule is mechanical (same side and ≥ half as far → Ride, else Fade, none under 25 bps). |
| Wall "Every stock on the chain": 12 tiles with symbol, name, gap, pool price, each linking to `/app#SYM` | LIVE | `home.js` `wall()` ← `/api/board`. |
| Stats strip: stock tokens with a live pool and a Chainlink close, widest gap in bps, USDG in the pools used (and how many are thin), opens scored, next open | LIVE | `home.js` `stats()` ← `/api/board` and `/api/history`. |
| FAQ "A gap often runs … the history page counts how often each happened" | PROVEN (mechanism), PENDING (counts) | The /history counts start at 0. The sentence describes the mechanism, not a number. |
| FAQ thin pool: "$1,000 moves the price more than 0.75% beyond the fee, or holds under $5,000 of USDG" | PROVEN | `gap.mjs` `isThin()` (impact > 75 bps, partial, or USDG < 5,000). Test "isThin". |
| FAQ sources: Uniswap pools on Robinhood Chain, Chainlink on the same chain, Hyperliquid public API | PROVEN | `/status` lists exactly these three plus the collector and candles. |
| FAQ fees "0.05% to 1% by pool" | PROVEN | Pools in use are 0.05%, 0.3% and 1% (`npm run discover`; REPORT.md table). The factory is also queried for 0.01%. |
| FAQ "A fade is two swaps … the planner charges both from the live quote" | PROVEN | `/api/plan` entry and exit quotes (see above). |
| FAQ "Does Jatte hold my funds? Never. … Jatte only reads public data." | PROVEN | No wallet code, no keys, no signing in the repo. `/rpc` refuses send methods: `curl -X POST /rpc … eth_sendRawTransaction` → HTTP 403 `read-only proxy: method not allowed` (run 2026-12-10 01:03 UTC). `eth_chainId` → `0x1237` (4663). |
| Footer "Next bell in …" countdown | LIVE | `site.js` countdown to `market.nextOpen`. |
| Footer "Every time on this site is UTC." | PROVEN | `fmt.utc` everywhere; `/api/*` uses unix seconds. No local-time formatter in `web-src/js`. |

## Board `/app`

| Claim | Status | Evidence |
| --- | --- | --- |
| "Each row is one stock token's USDG pool … (the one with the cheapest $1,000 round trip) against the stock's last regular-session close and its Hyperliquid perp" | PROVEN | `bestPool()`, `readClose()`, `readPerps()` as above. |
| Meta line: market state, pools read age, last close time, next open, "showing the cached board from …" after a restart | LIVE | `app.js` `board()`; `cachedAt` from `data/board-cache.json` until the first live pass. |
| Column "$1k cost bps" = "fee plus price impact of a $1,000 swap, from the pool's own ticks" | PROVEN | `pools.mjs` `quote()` → `v3math.mjs` `simulateExactIn()` over `readPool().ticks`. Tests "single range swap matches the closed form", "quote on a synthetic stock/USDG pool". |
| Planner: entry from the pool quote, fee + impact in and out, close, mark, break-even open, three opens, thin/partial warning | LIVE | `/api/plan?sym=NVDA&side=fade&usd=1000`; math in `gap.mjs` `plan()` (3 plan tests). |
| "Stress case … Not a floor." | PROVEN | Fade stress = open at close·(1 + 2·gap), ride stress = close·(1 − gap) (`plan()`). The copy says it is not a limit. |
| "The swap link opens the Uniswap app with the pair filled in; you sign in your own wallet. Jatte never holds funds." | PROVEN (link built), FLAG (app support) | `serve.mjs` `/api/plan` `trade.swap`. Owner item 4. |
| "Scenarios are arithmetic on today's quote, not forecasts." | PROVEN | `plan()` takes only the quote, close, mark and size. |

## History `/history`

| Claim | Status | Evidence |
| --- | --- | --- |
| "Collecting since <time>: N snapshots, M opens scored" | LIVE | `/api/history` `since`, `snapshots`, `sessions` ← `data/snapshots.jsonl`, `data/sessions.json`. At 01:02 UTC: since 00:22 UTC, 10 snapshots, 0 sessions. |
| "Only its own snapshots count; nothing is back-filled." | PROVEN | `snapshot()` only appends the current board. There is no import path. The first line of `snapshots.jsonl` is at 2026-12-10 00:22:34 UTC, the server's first start. |
| Gap lines per stock since collecting began | LIVE | `history.js` `spark()` ← `/api/history.last` (the last 288 snapshots). |
| Closed / Ran / Flat definitions | PROVEN | `gap.mjs` `sessionOutcome()` (r < 0.5 closed, ≥ 0.5 ran, \|pre-gap\| < 10 bps flat). Test "sessionOutcome". |
| "No open scored yet. The first one is scored 10 minutes after the next 09:30 New York open" | PENDING, accurate | `recordOpens()` runs every 5 min and scores opens that are ≥ 10 min old (so 10 to 15 min after). |

## Docs `/docs`

| Claim | Status | Evidence |
| --- | --- | --- |
| Factory `0x1f7d…2EfA`, chain id 4663 | PROVEN | `server/chain.mjs` `ADDR`; resolved from SwapRouter02 `factory()` (LOG.md 00:13). `eth_chainId` = 0x1237. |
| Fee tiers 0.01%, 0.05%, 0.3%, 1% | PROVEN | `pools.mjs` `FEES = [100, 500, 3000, 10000]`. |
| "Chain reads go through Multicall3 and are read-only" | PROVEN | `chain.mjs` viem client with `batch.multicall`; Multicall3 code present at `0xcA11…CA11` (LOG.md). The `/rpc` allowlist is `eth_call`, `eth_blockNumber`, `eth_chainId`, `eth_getBlockByNumber`, `eth_getCode`, `eth_getBalance` (`serve.mjs` `RPC_METHODS`). |
| Close = round with the latest `updatedAt` at or before 16:00 NY (13:00 early close), binary search; > 8 h old = missing | PROVEN | `chainlink.mjs` `MAX_AGE = 8*3600`; `readClose()` → `stale`. `buildBoard()` sets close null when stale → no gap. |
| "Checked on 10 Dec 2026: Hyperliquid's oracle … keeps moving after the close (TSLA 353.44 to 353.40 within 45 s at 00:12 UTC)" | PROVEN | LOG.md 00:13:55Z. Re-checked by `npm run verify-sources` (LOG.md): the oracle moved for 11/11 perps. |
| SPY has no matching perp; the S&P 500 perp tracks the index | PROVEN | `/api/board` SPY `perp: null`; the `xyz` universe has `xyz:SP500` but no `xyz:SPY` (`data/hl-xyz-1.json`: `xyz:SP500`, `xyz:SPCX`, no `xyz:SPY`). |
| Gap formulas (gap_bps, perp_gap_bps, pool_vs_perp) | PROVEN | `gap.mjs` `gapRow()`, test "bps". |
| Session states and DST handling | PROVEN | `session.mjs` (New York zone per date), test "NYSE session state in UTC" (DST, holiday, early close). |
| Planner definition | PROVEN | `plan()` + tests. |
| Collector, scoring rule, "At the first 5 minute tick at least 10 minutes after each open" | PROVEN | `start()` 300e3 ms interval + `recordOpens()` filter `o + 600 <= now()`. |
| API table (7 paths) | PROVEN | `serve.mjs` routes. Each path answers 200 (shots + curl). |
| Limits: thin pools; Chainlink vs auction print; ±4 bitmap words; history only as long as the collector | PROVEN | `pools.mjs` `readPool` tick window; the rest as above. |

## Status `/status`

| Claim | Status | Evidence |
| --- | --- | --- |
| "Every number on Jatte comes from one of these sources." | PROVEN | The five sources in `live.mjs` `state.sources` are the only data inputs. There are no fixtures in `web-src/`: a grep of the pages for decimal numbers finds only the quoted 00:12 UTC oracle check on /docs and the 0.75% thin rule. Every price renders from `/api/*` or the boot JSON. |
| "If a source is late, the board marks it rather than guessing." | PROVEN | Stale close → no gap. Perp marks older than 3 min are dropped (`buildBoard`). The pill and meta lines show read ages. A failed source shows `ok: false` plus its last error. |
| RPC card: endpoint in use, failover, last error | LIVE | `rpc.mjs` `rpcState` (copied from clapper). At 01:03 UTC: `using: official`. Earlier in the night the official RPC timed out and the mirror served (LOG.md). |
| Pools considered per stock, "the one with the cheapest $1,000 round trip is used" | LIVE / PROVEN | `state.candidates` from `discover()`, `chosen` flag from `bestPool()`. |

## Feed `/feed` and `/api/gaps`

| Claim | Status | Evidence |
| --- | --- | --- |
| "Top gaps now", one text line per gap, JSON at `/api/gaps` | LIVE | `feed.mjs` `topGaps()` ← the board; served by `serve.mjs`. |

## Site-wide

| Claim | Status | Evidence |
| --- | --- | --- |
| "$JATTE", "CA soon" | PENDING | `brand.json` `ca` is empty; the buttons are disabled (owner item 1). |
| "Jatte reads public data and never holds funds." (footer) | PROVEN | As in FAQ above. |
| "Pools can be thin and gaps can run; the history page shows how often." (footer) | PROVEN (mechanism), PENDING (counts) | As in FAQ above. |
| No WIB/Indonesia, no NFA lines, no dev-buy/tax talk, no "not affiliated" lines | PROVEN | `grep -ri "WIB\|Indonesia\|NFA\|financial advice\|dev buy\|tax\|affiliated" web/*.html web-src/js server/feed.mjs` finds nothing (run 2026-12-10 ~01:12 UTC). |

## FIX-2 desk (`/app`, shell on `/history` and `/status`)

| Claim | Status | Evidence |
| --- | --- | --- |
| KPI "Widest above close", "Widest below close", "Median gap" | LIVE | Computed in `app.js` `kpiNow()` from `/api/board` gaps (Chainlink close vs pool mid); sparklines from `/api/kpi` = `server/kpi.mjs` over the last 288 collector snapshots; `test/kpi.test.mjs`. |
| KPI "USDG in the pools" | LIVE (value), COLLECTING (series) | Sum of each pool's USDG balance read on chain; the collector stores depth (`u`) only since FIX-2, so the sparkline starts then; nothing back-filled. |
| Session clock "Next open ..., Updated ... ago" | LIVE | `shell.js` from `market.nextOpen` (NYSE calendar, `server/session.mjs`) and the latest pool `readAt`. |
| Gap map tiles | LIVE | Same board rows; colour step = abs(gap) bins 10/25/50/100/200 bps, hatch = the pool's `thin` flag. |
| Detail chart "Pool price / Perp mark / Last close since the last close" | LIVE | `/api/spark` `series` (pool mid) and `marks` (Hyperliquid mark) from the 5 minute snapshots plus the live read; close = the Chainlink round used for the gap. |
| Detail "Gap history", "opens closed / ran / flat" | LIVE (snapshots), PENDING (opens) | `/api/history` `last` snapshots; scored opens come from `sessions.json` after each 09:30 New York open (0 so far). |
| Detail "$1k round trip" | LIVE | `pool.buy.costBps + pool.sell.costBps` from the V3 tick simulation of a $1,000 swap, in dollars = bps / 10. |
| Company logos on rows, tiles, detail and search | SOURCED | Fetched once from financialmodelingprep.com/image-stock, re-encoded by `scripts/logos.py`; used only to label each stock (nominative use), no partnership implied; DJT, GLD, USO, CBRS use the monogram (wrong or unreadable logo). |
