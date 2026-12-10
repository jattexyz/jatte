// The four dashboard KPIs (biggest gap above the close, biggest gap below, median gap, total USDG depth),
// now from the live board and as a series from the collector's own 5 minute snapshots. Pure functions.

export function median(xs) {
  const s = xs.filter((v) => v !== null && v !== undefined && isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : +((s[m - 1] + s[m]) / 2).toFixed(2);
}

/** KPI values for one set of rows: {s, g, u, thin?}; g = gap bps (null without a close), u = USDG in the pool. */
export function kpiOf(rows) {
  let up = null, down = null, depth = 0, depthN = 0;
  for (const r of rows) {
    if (r.g !== null && r.g !== undefined) {
      if (r.g > 0 && (!up || r.g > up.g)) up = { s: r.s, g: r.g };
      if (r.g < 0 && (!down || r.g < down.g)) down = { s: r.s, g: r.g };
    }
    if (typeof r.u === "number" && isFinite(r.u)) { depth += r.u; depthN++; }
  }
  const gs = rows.map((r) => r.g).filter((g) => g !== null && g !== undefined);
  return { up, down, median: median(gs), withGap: gs.length, depth: depthN ? Math.round(depth) : null, depthN };
}

/** Series from snapshots (oldest first) plus the live board as the last point. Depth only exists in snapshots
 *  taken after it was added to the collector, so its series may be shorter; nothing is back-filled. */
export function kpiSeries(snaps, board, at) {
  const pts = snaps.map((s) => ({ t: s.t, ...kpiOf(s.rows) }));
  const liveRows = board.filter((r) => r.pool).map((r) => ({ s: r.symbol, g: r.gapBps, u: r.pool.usdg }));
  const live = { t: at, ...kpiOf(liveRows) };
  const all = [...pts, live];
  const ser = (fn) => all.map((p) => [p.t, fn(p)]).filter(([, v]) => v !== null && v !== undefined);
  return {
    now: live,
    series: {
      up: ser((p) => p.up?.g ?? null),
      down: ser((p) => p.down?.g ?? null),
      median: ser((p) => p.median),
      depth: ser((p) => p.depth),
    },
    since: snaps[0]?.t ?? null,
    snapshots: snaps.length,
  };
}
