// The live engine: polls pools (Robinhood Chain), Chainlink closes and latest rounds, and Hyperliquid perps, builds the
// board, and runs the 5 minute gap collector. Every number served by /api comes out of `state` here.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rpc, rpcState } from "./rpc.mjs";
import { discoverPools, readPool, quote, bestPool } from "./pools.mjs";
import { FEEDS, feedFor, readClose, readLatest, feedReader } from "./chainlink.mjs";
import { findFirstRoundAtOrAfter } from "./rounds.mjs";
import { readPerps, readCandles, HL_DEX } from "./hl.mjs";
import { gapRow, isThin, sessionOutcome, round1 } from "./gap.mjs";
import { marketState } from "./session.mjs";
import { explorer } from "./chain.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DATA = process.env.JATTE_DATA || path.join(ROOT, "data");
export const QUOTE_USD = 1000;
const TOKENS = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "tokens.json"), "utf8")).tokens.filter((t) => t.kind === "stock");
const now = () => Math.floor(Date.now() / 1000);

export const state = {
  startedAt: now(),
  tokens: TOKENS,
  candidates: {}, // sym -> [{ fee, address, usdgBalance }]
  pools: {}, // sym -> pool read (chosen pool)
  closes: {}, // sym -> close read
  latest: {}, // sym -> chainlink latest
  perps: {}, // sym -> perp ctx
  chart: null, // { symbol, coin, candles, close, from }
  board: [],
  market: marketState(now()),
  sources: {
    pools: { name: "Uniswap V3 pools, Robinhood Chain", ok: false, at: 0, error: "", detail: "" },
    chainlink: { name: "Chainlink stock feeds, Robinhood Chain", ok: false, at: 0, error: "", detail: "" },
    perps: { name: `Hyperliquid perps (dex ${HL_DEX})`, ok: false, at: 0, error: "", detail: "" },
    collector: { name: "Gap collector (5 min snapshots)", ok: false, at: 0, error: "", detail: "" },
    candles: { name: "Hyperliquid 15 min candles (chart)", ok: false, at: 0, error: "", detail: "" },
  },
};

// last board and chart from disk so a restart shows the previous read (marked cachedAt) until the first live pass
const CACHE = () => path.join(DATA, "board-cache.json");
try {
  const c = JSON.parse(fs.readFileSync(CACHE(), "utf8"));
  state.board = c.board.map((r) => ({ ...r, cachedAt: c.at }));
  state.chart = c.chart || null;
  state.cachedAt = c.at;
} catch { /* first run */ }
export function saveCache() {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(CACHE(), JSON.stringify({ at: now(), board: state.board, chart: state.chart }));
}

// at most n reads in flight: the public RPC rate-limits bursts, and the token list is ~80 stocks since FIX-1
async function each(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }
const fail = (k, e) => { state.sources[k].error = `${new Date().toISOString().slice(11, 19)} UTC ${String(e?.message || e).slice(0, 140)}`; state.sources[k].ok = false; };
const good = (k, detail) => Object.assign(state.sources[k], { ok: true, at: now(), detail });

export async function discover() {
  for (const t of TOKENS) {
    try {
      const found = await discoverPools(t);
      const reads = (await Promise.allSettled(found.map((p) => readPool(p.address, t)))).filter((r) => r.status === "fulfilled").map((r) => r.value);
      const best = bestPool(reads, QUOTE_USD);
      state.candidates[t.symbol] = reads.map((r) => ({ fee: r.fee, address: r.address, usdgBalance: Math.round(r.usdgBalance), mid: r.mid, chosen: best?.p.address === r.address }));
      if (best) state.pools[t.symbol] = best.p;
    } catch (e) { fail("pools", `${t.symbol}: ${e.message}`); }
  }
}

async function pollPools() {
  let n = 0;
  await each(TOKENS, 6, async (t) => {
    const cur = state.pools[t.symbol];
    if (!cur) return;
    try { state.pools[t.symbol] = await readPool(cur.address, t); n++; } catch (e) { fail("pools", `${t.symbol}: ${e.message}`); }
  });
  if (n) good("pools", `${n} pools read`);
}

async function pollChainlink() {
  const m = state.market;
  let n = 0;
  await each(TOKENS, 6, async (t) => {
    const f = feedFor(t.symbol);
    if (!f) return;
    try {
      const c = state.closes[t.symbol];
      if (!c || c.closeAt !== m.lastClose) state.closes[t.symbol] = await readClose(f, m.lastClose, rpc);
      state.latest[t.symbol] = await readLatest(f, rpc);
      n++;
    } catch (e) { fail("chainlink", `${t.symbol}: ${e.message}`); }
  });
  if (n) good("chainlink", `${n} feeds; close = last round at or before ${new Date(m.lastClose * 1000).toISOString().slice(0, 16)} UTC`);
}

async function pollPerps() {
  try {
    const all = await readPerps();
    state.perps = Object.fromEntries(TOKENS.filter((t) => all[t.symbol]).map((t) => [t.symbol, all[t.symbol]]));
    good("perps", `${Object.keys(state.perps).length} matching perps`);
  } catch (e) { fail("perps", e); }
}

export function buildBoard() {
  state.market = marketState(now());
  state.cachedAt = null;
  state.board = TOKENS.map((t) => {
    // a perp mark older than 3 minutes (failed polls) is dropped rather than shown as current
    const p = state.pools[t.symbol], c = state.closes[t.symbol], l = state.latest[t.symbol];
    let h = now() - state.sources.perps.at < 180 ? state.perps[t.symbol] : null;
    // a same-ticker perp more than 25% away from the stock (close, else pool) is a different instrument: not shown
    const ref = c && !c.stale ? c.price : p?.mid;
    const mismatch = h && ref ? Math.abs(h.mark / ref - 1) > 0.25 : false;
    if (mismatch) h = null;
    const buy = p ? quote(p, "buy", QUOTE_USD) : null, sell = p ? quote(p, "sell", QUOTE_USD) : null;
    const close = c && !c.stale ? c.price : null;
    const g = gapRow({ pool: p?.mid ?? null, close, mark: h?.mark ?? null });
    return {
      symbol: t.symbol, name: t.name, token: t.address,
      pool: p ? {
        address: p.address, fee: p.fee, mid: p.mid, usdg: Math.round(p.usdgBalance), tokens: p.tokenBalance, readAt: p.readAt, explorer: explorer(p.address),
        buy: { price: buy.price, costBps: round1(buy.costBps), impactBps: round1(buy.impactBps), partial: buy.partial },
        sell: { price: sell.price, costBps: round1(sell.costBps), impactBps: round1(sell.impactBps), partial: sell.partial },
        thin: isThin({ buy, sell, usdgBalance: p.usdgBalance }), quoteUsd: QUOTE_USD,
      } : null,
      close: c ? { price: c.price, closeAt: c.closeAt, roundAt: c.updatedAt, roundId: c.roundId, stale: c.stale, feed: c.feed, source: "chainlink" } : null,
      feed: l ? { price: l.price, at: l.updatedAt } : null,
      perp: h ? { coin: h.coin, mark: h.mark, oracle: h.oracle, funding: h.funding, openInterest: h.openInterest } : null,
      perpMismatch: mismatch ? state.perps[t.symbol].coin : null,
      ...g,
    };
  });
  return state.board;
}

// ---------- collector ----------
const SNAP = () => path.join(DATA, "snapshots.jsonl");
const SESS = () => path.join(DATA, "sessions.json");
export function readSnapshots() {
  if (!fs.existsSync(SNAP())) return [];
  return fs.readFileSync(SNAP(), "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
export function readSessions() { try { return JSON.parse(fs.readFileSync(SESS(), "utf8")); } catch { return { sessions: [] }; } }

export function snapshot() {
  const m = state.market;
  // every stock with a live pool; c (and so g) is null for a stock without a Chainlink close
  const rows = state.board.filter((r) => r.pool).map((r) => ({ s: r.symbol, p: +r.pool.mid.toFixed(4), c: r.close && !r.close.stale ? r.close.price : null, m: r.perp?.mark ?? null, g: r.gapBps, pg: r.perpGapBps, thin: r.pool.thin, u: r.pool.usdg }));
  if (!rows.length) return null;
  const snap = { t: now(), state: m.state, lastClose: m.lastClose, nextOpen: m.nextOpen, rows };
  fs.mkdirSync(DATA, { recursive: true });
  fs.appendFileSync(SNAP(), JSON.stringify(snap) + "\n");
  saveCache();
  good("collector", `snapshot ${new Date(snap.t * 1000).toISOString().slice(0, 16)} UTC, ${rows.length} stocks`);
  return snap;
}

/** After each regular open: compare the last pre-open snapshot with the Chainlink open (first round at/after 09:30 NY). */
export async function recordOpens() {
  const snaps = readSnapshots();
  const db = readSessions();
  const done = new Set(db.sessions.map((s) => s.openAt));
  // candidate opens: nextOpen values seen in snapshots that are now in the past by 10+ minutes
  const opens = [...new Set(snaps.map((s) => s.nextOpen))].filter((o) => o + 600 <= now() && !done.has(o));
  for (const openAt of opens) {
    const pre = snaps.filter((s) => s.nextOpen === openAt && s.t < openAt && s.t >= openAt - 3600).at(-1);
    if (!pre) { db.sessions.push({ openAt, skipped: "no snapshot in the hour before the open" }); continue; }
    const results = [];
    for (const row of pre.rows) {
      const f = row.c ? feedFor(row.s) : null;
      if (!f) continue;
      try {
        const first = await findFirstRoundAtOrAfter(feedReader(f.address, rpc), openAt);
        if (!first || first.round.updatedAt > openAt + 1800) continue;
        const open = Number(first.round.answer) / 10 ** f.decimals;
        const o = sessionOutcome({ close: row.c, preOpenPool: row.p, open });
        if (o) results.push({ s: row.s, close: row.c, pool: row.p, open, openRoundAt: first.round.updatedAt, ...o });
      } catch (e) { fail("collector", `open ${row.s}: ${e.message}`); }
    }
    db.sessions.push({ openAt, preSnapshotAt: pre.t, preState: pre.state, results });
  }
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(SESS(), JSON.stringify(db, null, 1));
  return db;
}

export function historySummary() {
  const snaps = readSnapshots();
  const db = readSessions();
  const scored = db.sessions.filter((s) => s.results?.length);
  const per = {};
  for (const s of scored) for (const r of s.results) {
    const x = (per[r.s] ||= { symbol: r.s, closed: 0, ran: 0, flat: 0, rows: [] });
    x[r.result]++;
    x.rows.push({ openAt: s.openAt, ...r });
  }
  const totals = Object.values(per).reduce((a, x) => ({ closed: a.closed + x.closed, ran: a.ran + x.ran, flat: a.flat + x.flat }), { closed: 0, ran: 0, flat: 0 });
  return {
    since: snaps[0]?.t ?? null, snapshots: snaps.length, sessions: scored.length, skipped: db.sessions.filter((s) => s.skipped).length,
    totals, perStock: Object.values(per), last: snaps.slice(-288).map((s) => ({ t: s.t, state: s.state, rows: s.rows.map((r) => ({ s: r.s, g: r.g, pg: r.pg })) })),
  };
}

/** Pool mid per stock since the last regular close: the collector's 5 minute snapshots plus the live read now. */
export function sparkSince() {
  const from = state.market?.lastClose ?? 0;
  const out = {}, marks = {};
  for (const s of readSnapshots()) {
    if (s.t < from) continue;
    for (const r of s.rows) {
      (out[r.s] ||= []).push([s.t, r.p]);
      if (r.m !== null && r.m !== undefined) (marks[r.s] ||= []).push([s.t, r.m]);
    }
  }
  for (const r of state.board) {
    if (!r.pool) continue;
    (out[r.symbol] ||= []).push([r.pool.readAt || now(), +r.pool.mid.toFixed(4)]);
    if (r.perp?.mark) (marks[r.symbol] ||= []).push([now(), r.perp.mark]);
  }
  return { since: from, every: 300, series: out, marks, note: "pool mid (series) and Hyperliquid perp mark (marks) from the 5 minute collector since the last close, plus the live read; real reads only, nothing back-filled" };
}

// ---------- chart ----------
async function pollChart() {
  const top = [...state.board].filter((r) => r.gapBps !== null && r.perp && !r.pool?.thin).sort((a, b) => Math.abs(b.gapBps) - Math.abs(a.gapBps))[0]
    || state.board.find((r) => r.perp);
  if (!top) return;
  try {
    const candles = await readCandles(top.perp.coin, 72);
    state.chart = { symbol: top.symbol, coin: top.perp.coin, close: top.close?.price ?? null, closeAt: top.close?.closeAt ?? null, candles, at: now() };
    good("candles", `${top.perp.coin}: ${candles.length} candles`);
  } catch (e) { fail("candles", e); }
}

// ---------- loop ----------
export async function start({ fast = 30e3 } = {}) {
  await discover();
  await Promise.all([pollPools(), pollChainlink(), pollPerps()]);
  buildBoard();
  await pollChart();
  snapshot();
  recordOpens().catch((e) => fail("collector", e));
  setInterval(async () => { await Promise.all([pollPools(), pollPerps()]); buildBoard(); }, fast).unref();
  setInterval(async () => { await pollChainlink(); buildBoard(); }, 60e3).unref();
  setInterval(() => { buildBoard(); snapshot(); recordOpens().catch((e) => fail("collector", e)); }, 300e3).unref();
  setInterval(pollChart, 900e3).unref();
  setInterval(() => discover().catch((e) => fail("pools", e)), 3600e3).unref();
}

export function statusReport() {
  const s = state.sources;
  return { now: now(), startedAt: state.startedAt, market: state.market, rpc: rpcState(), sources: Object.entries(s).map(([k, v]) => ({ key: k, ...v, ageSec: v.at ? now() - v.at : null })), candidates: state.candidates, feeds: FEEDS.filter((f) => f.hours === "us_equities").map((f) => ({ symbol: f.symbol, address: f.address })) };
}
