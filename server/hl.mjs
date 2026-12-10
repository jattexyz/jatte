// Hyperliquid public info API: stock perps on builder-deployed perp dexes (default dex "xyz": xyz:TSLA ...).
// Read-only POSTs to https://api.hyperliquid.xyz/info. No keys, no orders.
export const HL_URL = process.env.HL_URL || "https://api.hyperliquid.xyz/info";
export const HL_DEX = process.env.HL_DEX || "xyz";

export async function hlInfo(body, fetchFn = fetch) {
  const r = await fetchFn(HL_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`hyperliquid ${r.status}`);
  return r.json();
}

/** Parse metaAndAssetCtxs into { SYMBOL: { coin, mark, oracle, mid, funding, openInterest, dayVolume, prevDay } }. */
export function parseCtxs([meta, ctxs]) {
  const out = {};
  meta.universe.forEach((u, i) => {
    const c = ctxs[i];
    if (!c || u.isDelisted) return;
    const sym = u.name.includes(":") ? u.name.split(":")[1] : u.name;
    const num = (v) => (v === null || v === undefined ? null : Number(v));
    out[sym] = { coin: u.name, mark: num(c.markPx), oracle: num(c.oraclePx), mid: num(c.midPx), funding: num(c.funding), openInterest: num(c.openInterest), dayVolume: num(c.dayNtlVlm), prevDay: num(c.prevDayPx) };
  });
  return out;
}

export async function readPerps(dex = HL_DEX, fetchFn = fetch) {
  return parseCtxs(await hlInfo({ type: "metaAndAssetCtxs", dex }, fetchFn));
}

/** 15 min candles of a perp, for the hero chart: [{ t, c }]. */
export async function readCandles(coin, hours = 72, fetchFn = fetch) {
  const end = Date.now();
  const rows = await hlInfo({ type: "candleSnapshot", req: { coin, interval: "15m", startTime: end - hours * 3600e3, endTime: end } }, fetchFn);
  return rows.map((k) => ({ t: Math.floor(k.t / 1000), c: Number(k.c) }));
}
