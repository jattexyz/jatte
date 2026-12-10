// /api/gaps rows and the server-rendered /feed page (top gaps now), shaped so a bot can post them later.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const sgn = (x) => (x > 0 ? "+" : x < 0 ? "-" : "") + Math.abs(x).toFixed(0);
const utc = (s) => (s ? new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "-");

export function topGaps(board, n = 8) {
  return board
    .filter((r) => r.gapBps !== null && r.pool)
    .sort((a, b) => Math.abs(b.gapBps) - Math.abs(a.gapBps))
    .slice(0, n)
    .map((r) => ({
      symbol: r.symbol, name: r.name, gap_bps: r.gapBps, perp_gap_bps: r.perpGapBps, pool_vs_perp_bps: r.poolVsPerpBps, tag: r.tag,
      pool_price: r.pool.mid, last_close: r.close?.price ?? null, close_round_at: r.close?.roundAt ?? null, perp_mark: r.perp?.mark ?? null,
      thin_pool: r.pool.thin, cost_1k_bps: { buy: r.pool.buy.costBps, sell: r.pool.sell.costBps }, pool: r.pool.address, read_at: r.pool.readAt,
      text: `$${r.symbol} token ${sgn(r.gapBps)} bps vs last close${r.perpGapBps !== null ? `, perp ${sgn(r.perpGapBps)} bps` : ""}${r.pool.thin ? " (thin pool)" : ""}`,
      link: `/app#${r.symbol}`,
    }));
}

export function renderFeed(state) {
  const rows = topGaps(state.board, 12);
  const m = state.market;
  const li = rows.map((r) => `<li><a href="${esc(r.link)}"><b>${esc(r.symbol)}</b> <span class="g ${r.gap_bps >= 0 ? "up" : "dn"}">${sgn(r.gap_bps)} bps</span></a> <span>${esc(r.text)}</span> <small>pool ${r.pool_price.toFixed(2)}, close ${r.last_close?.toFixed(2) ?? "-"}, read ${esc(utc(r.read_at))}</small></li>`).join("");
  const css = "body{font:15px/1.5 ui-monospace,Menlo,Consolas,monospace;background:#f1efe6;color:#1d2340;max-width:860px;margin:0 auto;padding:32px 20px}"
    + ".skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:#1d2340;color:#f1efe6;padding:8px 12px}"
    + "img{display:block;width:100%;height:auto;margin:0 0 22px;border-radius:2px}h1{font:500 22px/1.2 Georgia,serif;margin:0 0 4px;text-wrap:balance}p{margin:0 0 20px;color:#4a4f6a;text-wrap:pretty}"
    + "ol{padding-left:22px}li{margin:0 0 14px}a{color:#1d2340}a:focus-visible{outline:2px solid #c9962b;outline-offset:2px}small{display:block;color:#5b6079}.up{color:#7d5a10}.dn{color:#2f5a8a}"
    + "@media (prefers-reduced-motion: reduce){*{transition:none!important;animation:none!important}}";
  const desc = "Top gaps between Robinhood stock token pools and their last close, live.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Jatte feed: top gaps now</title><meta name="description" content="${desc}"><meta property="og:title" content="Jatte feed: top gaps now"><meta property="og:description" content="${desc}"><meta property="og:image" content="/img/og.jpg"><meta name="theme-color" content="#f1efe6"><link rel="icon" href="/img/brand/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/img/brand/apple-touch-icon.png"><style>${css}</style></head><body><a class="skip" href="#main">Skip to the list</a><main id="main"><img src="/img/hero-960.webp" width="960" height="412" alt="A pointillist river scene: a man in a top hat under a tree, a woman with a parasol holding out a gold coin across the water."><h1>Top gaps now</h1><p>${esc(m.label)}. Last close ${esc(utc(m.lastClose))}; next open ${esc(utc(m.nextOpen))}. JSON at <a href="/api/gaps">/api/gaps</a>.</p>${rows.length ? `<ol>${li}</ol>` : "<p>Reading the chain. The first board takes about a minute after the server starts.</p>"}<p><a href="/">Jatte</a>, <a href="/app">the Board</a>, <a href="/status">Status</a></p></main></body></html>`;
}
