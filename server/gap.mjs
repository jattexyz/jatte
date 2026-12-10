// Gap math. Pure functions; every number on the site that is a gap, a tag or a plan comes from here.

export const bps = (a, b) => (a > 0 && b > 0 ? (a / b - 1) * 1e4 : null);
export const round1 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

/** Thin = the round trip at the quote size costs more than 150 bps beyond fees, or the pool cannot fill it, or under $5k USDG. */
export function isThin({ buy, sell, usdgBalance }) {
  if (!buy || !sell) return true;
  return buy.partial || sell.partial || buy.impactBps > 75 || sell.impactBps > 75 || usdgBalance < 5000;
}

/**
 * One board row. pool = mid price in USDG; close = last regular-session close; mark = perp mark.
 * Fade = trade against the gap (sell a rich pool, buy a cheap one); ride = trade with it.
 * `tag` is which side the gap invites if you think the open lands at the close: positive gap -> "Fade" sells, etc.
 */
export function gapRow({ pool, close, mark }) {
  const gapBps = bps(pool, close);
  const perpGapBps = bps(mark, close);
  const poolVsPerpBps = bps(pool, mark);
  // the perp crowd agrees with the pool when both sit on the same side of the close and the pool is not past the perp
  let tag = null;
  if (gapBps !== null && Math.abs(gapBps) >= 25) {
    if (perpGapBps === null) tag = "Fade";
    else tag = Math.sign(perpGapBps) === Math.sign(gapBps) && Math.abs(perpGapBps) >= Math.abs(gapBps) * 0.5 ? "Ride" : "Fade";
  }
  return { gapBps: round1(gapBps), perpGapBps: round1(perpGapBps), poolVsPerpBps: round1(poolVsPerpBps), tag };
}

/**
 * Planner for one trade in the pool, held into the next open and closed back into the pool after it.
 * side: "fade" | "ride". entry: quote object from pools.quote for the opening swap; exitCostBps: cost of the closing swap.
 * If the gap is positive, fade = sell tokens now, buy back after the open; ride = buy now, sell after.
 * Returns P&L in USD for three opens: at the close (gap closes), at the perp mark, and "against" = twice the gap against you.
 */
export function plan({ side, usd, pool, close, mark, entry, exitCostBps }) {
  const gap = pool / close - 1;
  const up = gap >= 0;
  const short = (side === "fade") === up; // true = you sell tokens now and buy back later
  const tokens = entry.tokens;
  const entryPx = entry.price;
  const exitFactor = exitCostBps / 1e4;
  const pnlAt = (open) => {
    // closing swap after the open happens near the open price, paying exitCostBps
    const exitPx = short ? open * (1 + exitFactor) : open * (1 - exitFactor);
    return short ? tokens * (entryPx - exitPx) : tokens * (exitPx - entryPx);
  };
  // stress case, not a bound: fade -> the open lands twice as far from the close as the pool; ride -> it lands as far the other way
  const worstOpen = side === "fade" ? close * (1 + 2 * gap) : close * (1 - gap);
  const scenarios = {
    closes: { open: close, pnl: pnlAt(close) },
    perp: mark ? { open: mark, pnl: pnlAt(mark) } : null,
    worst: { open: worstOpen, pnl: pnlAt(worstOpen) },
  };
  const feesUsd = tokens * entryPx * (entry.feeBps / 1e4) + tokens * close * (exitFactor);
  return {
    side, usd, direction: short ? "sell now, buy back after the open" : "buy now, sell after the open",
    action: short ? "sell" : "buy", tokens, entryPx, entryCostBps: entry.costBps, exitCostBps, gapBps: gap * 1e4,
    feesUsd, scenarios, breakEvenOpen: short ? entryPx / (1 + exitFactor) : entryPx / (1 - exitFactor),
  };
}

/**
 * Session outcome. preGap: pool vs close just before the open (bps); open: first regular-session price;
 * Captured share r = (open - close) / (preOpenPool - close). r < 0.5 -> "closed" (the open sided with the close, fade won);
 * r >= 0.5 -> "ran" (the open went at least half way to the pool or past it, ride won). |preGap| < 10 bps -> "flat".
 */
export function sessionOutcome({ close, preOpenPool, open }) {
  const preGap = bps(preOpenPool, close);
  if (preGap === null || open <= 0) return null;
  if (Math.abs(preGap) < 10) return { preGapBps: round1(preGap), openGapBps: round1(bps(open, close)), captured: null, result: "flat" };
  const r = (open - close) / (preOpenPool - close);
  return { preGapBps: round1(preGap), openGapBps: round1(bps(open, close)), captured: Math.round(r * 100) / 100, result: r < 0.5 ? "closed" : "ran" };
}
