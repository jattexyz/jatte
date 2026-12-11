// Jatte server (https://jatte.xyz runs this same file): static site from web/, live JSON under /api, a read-only
// same-origin /rpc proxy to Robinhood Chain, and the server-rendered /feed. Listens on HOST:PORT, 127.0.0.1:5480 by
// default. `npm start`.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { loadEnv } from "./server/env.mjs";
import { initRpc, upstream } from "./server/rpc.mjs";
import * as live from "./server/live.mjs";
import { readPool, quote } from "./server/pools.mjs";
import { plan, round1, isThin } from "./server/gap.mjs";
import { renderFeed, topGaps } from "./server/feed.mjs";
import { kpiSeries } from "./server/kpi.mjs";

loadEnv();
const PORT = +(process.env.PORT || 5480);
const HOST = process.env.HOST || "127.0.0.1";
const WEB = path.join(live.ROOT, "web");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".ico": "image/x-icon" };
const PAGES = { "/": "index.html", "/app": "app.html", "/history": "history.html", "/docs": "docs.html", "/status": "status.html" };
const RPC_METHODS = new Set(["eth_call", "eth_blockNumber", "eth_chainId", "eth_getBlockByNumber", "eth_getCode", "eth_getBalance"]);

const now = () => Math.floor(Date.now() / 1000);
const etagged = new Map();

function send(req, res, status, body, type, cache = "no-store") {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const headers = { "content-type": type, "cache-control": cache, "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin" };
  // Cloudflare (production proxy) injects its Web Analytics beacon into HTML; allow exactly that script and its report
  // endpoint so it does not show up as a CSP violation and console error on every page.
  if (type.startsWith("text/html")) headers["content-security-policy"] = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; font-src 'self'; frame-ancestors 'none'; base-uri 'self'";
  const gz = buf.length > 1024 && /br/.test(req.headers["accept-encoding"] || "") && /text|json|javascript|svg|xml/.test(type);
  if (gz) { headers["content-encoding"] = "br"; headers.vary = "accept-encoding"; }
  res.writeHead(status, headers);
  res.end(gz ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : buf);
}
const json = (req, res, obj, status = 200) => send(req, res, status, JSON.stringify(obj), "application/json");

/** Board payload shared by /api/board and the boot JSON injected into every page. */
function boardPayload() {
  const m = live.state.market;
  return { now: now(), cachedAt: live.state.cachedAt || null, market: m, board: live.state.board, quoteUsd: live.QUOTE_USD, sources: live.statusReport().sources.map(({ key, ok, at, ageSec }) => ({ key, ok, at, ageSec })), chain: { block: lastBlock.n, at: lastBlock.at } };
}

const lastBlock = { n: null, at: 0 };
async function pollBlock() {
  try {
    const r = await upstream(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }));
    lastBlock.n = parseInt(JSON.parse(r.body.toString()).result, 16);
    lastBlock.at = now();
  } catch { /* status page shows the rpc state */ }
}

async function planFor(q) {
  const sym = String(q.get("sym") || "").toUpperCase();
  const side = q.get("side") === "ride" ? "ride" : "fade";
  const usd = Math.min(250000, Math.max(10, Number(q.get("usd")) || 1000));
  const row = live.state.board.find((r) => r.symbol === sym);
  if (!row) return { error: "unknown symbol", status: 404 };
  if (!row.pool || !row.close) return { error: "no pool or no close for this stock right now", status: 409 };
  const token = live.state.tokens.find((t) => t.symbol === sym);
  const pool = live.state.pools[sym]?.readAt >= now() - 60 ? live.state.pools[sym] : await readPool(row.pool.address, token);
  const close = row.close.price;
  const up = pool.mid >= close;
  const sellNow = (side === "fade") === up;
  const entry = quote(pool, sellNow ? "sell" : "buy", usd);
  const exit = quote(pool, sellNow ? "buy" : "sell", usd);
  const p = plan({ side, usd, pool: pool.mid, close, mark: row.perp?.mark ?? null, entry, exitCostBps: exit.costBps });
  return {
    symbol: sym, side, usd, at: now(), market: live.state.market,
    pool: { address: pool.address, fee: pool.fee, mid: pool.mid, usdg: Math.round(pool.usdgBalance), readAt: pool.readAt },
    close: row.close, perp: row.perp, gapBps: row.gapBps, perpGapBps: row.perpGapBps,
    entry: { side: entry.side, price: entry.price, tokens: entry.tokens, costBps: round1(entry.costBps), feeBps: entry.feeBps, impactBps: round1(entry.impactBps), partial: entry.partial },
    exit: { side: exit.side, costBps: round1(exit.costBps), impactBps: round1(exit.impactBps), partial: exit.partial },
    thin: isThin({ buy: sellNow ? exit : entry, sell: sellNow ? entry : exit, usdgBalance: pool.usdgBalance }),
    plan: p,
    trade: {
      swap: `https://app.uniswap.org/swap?chain=robinhood&inputCurrency=${sellNow ? token.address : "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"}&outputCurrency=${sellNow ? "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" : token.address}`,
      pool: `https://robinhoodchain.blockscout.com/address/${pool.address}`,
    },
  };
}

// /history and /status also get their own payload in the page, so the first paint already has the data (no layout shift)
const pageBoot = { "app.html": () => ({ kpi: kpiSeries(live.readSnapshots().slice(-288), live.state.board, now()) }), "history.html": () => live.historySummary(), "status.html": () => ({ ...live.statusReport(), chain: lastBlock }) };
function bootTag(page) {
  const tag = (id, v) => `<script id="${id}" type="application/json">${JSON.stringify(v).replace(/</g, "\\u003c")}</script>`;
  return tag("boot", boardPayload()) + (pageBoot[page] ? tag("boot-page", pageBoot[page]()) : "");
}

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname.replace(/\/+$/, "") || "/";
  try {
    if (p === "/rpc") {
      if (req.method !== "POST") return json(req, res, { error: "POST only" }, 405);
      const parts = [];
      let size = 0;
      for await (const d of req) { size += d.length; if (size > 64e3) return json(req, res, { error: "too large" }, 413); parts.push(d); }
      const body = Buffer.concat(parts).toString();
      let msg;
      try { msg = JSON.parse(body); } catch { return json(req, res, { error: "bad json" }, 400); }
      const list = Array.isArray(msg) ? msg : [msg];
      if (list.length > 20) return json(req, res, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "read-only proxy: at most 20 calls per batch" } }, 413);
      if (list.some((m) => !RPC_METHODS.has(m?.method))) return json(req, res, { jsonrpc: "2.0", id: null, error: { code: -32601, message: "read-only proxy: method not allowed" } }, 403);
      const r = await upstream(body);
      return send(req, res, r.status, r.body, "application/json");
    }
    if (p === "/api/board") return json(req, res, boardPayload());
    if (p === "/api/gaps") return json(req, res, { now: now(), market: live.state.market, gaps: topGaps(live.state.board, 12), note: "gap_bps = pool mid vs last regular-session close (Chainlink). perp_gap_bps = Hyperliquid mark vs the same close." });
    if (p === "/api/plan") { const { status = 200, ...out } = await planFor(url.searchParams); return json(req, res, out, status); }
    if (p === "/api/history") return json(req, res, live.historySummary());
    if (p === "/api/spark") return json(req, res, live.sparkSince());
    if (p === "/api/kpi") return json(req, res, kpiSeries(live.readSnapshots().slice(-288), live.state.board, now()));
    if (p === "/api/chart") return json(req, res, live.state.chart || { error: "chart not loaded yet" });
    if (p === "/api/status") return json(req, res, { ...live.statusReport(), chain: lastBlock });
    if (p === "/feed") return send(req, res, 200, renderFeed(live.state), "text/html; charset=utf-8");
    if (p === "/healthz") return json(req, res, { ok: true, now: now() });
    if (p.startsWith("/api/")) return json(req, res, { error: "unknown endpoint", endpoints: ["/api/board", "/api/gaps", "/api/plan", "/api/history", "/api/spark", "/api/kpi", "/api/chart", "/api/status"] }, 404);

    const page = PAGES[p] || (p === "/favicon.ico" ? "img/brand/favicon.ico" : null);
    let rel;
    try { rel = decodeURIComponent(p); } catch { rel = "/__bad__"; }
    const file = page ? path.join(WEB, page) : path.join(WEB, rel);
    // must stay inside web/ (a bare startsWith(WEB) would also accept a sibling such as web-src/)
    if (!file.startsWith(WEB + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      const nf = path.join(WEB, "404.html");
      return send(req, res, 404, fs.existsSync(nf) ? fs.readFileSync(nf) : "not found", "text/html; charset=utf-8");
    }
    const ext = path.extname(file);
    if (ext === ".html") return send(req, res, 200, fs.readFileSync(file, "utf8").replace("<!--BOOT-->", bootTag(path.basename(file))), TYPES[".html"]);
    const st = fs.statSync(file);
    const tag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    if (req.headers["if-none-match"] === tag) { res.writeHead(304); return res.end(); }
    etagged.set(file, tag);
    const immutable = /\/(js|css|fonts|img)\//.test(file.replace(/\\/g, "/"));
    res.setHeader("etag", tag);
    return send(req, res, 200, fs.readFileSync(file), TYPES[ext] || "application/octet-stream", immutable ? "public, max-age=31536000, immutable" : "public, max-age=300");
  } catch (e) {
    return json(req, res, { error: String(e.message).slice(0, 200) }, 500);
  }
}

await initRpc();
const server = http.createServer(handle);
server.listen(PORT, HOST, () => console.log(`jatte on http://${HOST}:${PORT}`));
pollBlock();
setInterval(pollBlock, 15e3).unref();
live.start().then(() => console.log("live data ready:", live.state.market.label)).catch((e) => console.error("live start failed", e));
