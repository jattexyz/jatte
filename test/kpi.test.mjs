import { test } from "node:test";
import assert from "node:assert/strict";
import { median, kpiOf, kpiSeries } from "../server/kpi.mjs";

test("median ignores rows without a gap", () => {
  assert.equal(median([3, null, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([null]), null);
});
test("kpiOf picks the widest gap on each side and sums depth", () => {
  const k = kpiOf([{ s: "A", g: 120, u: 1000 }, { s: "B", g: -40, u: 500 }, { s: "C", g: -90, u: 10 }, { s: "D", g: null, u: 7 }]);
  assert.deepEqual(k.up, { s: "A", g: 120 });
  assert.deepEqual(k.down, { s: "C", g: -90 });
  assert.equal(k.median, -40);
  assert.equal(k.depth, 1517);
});
test("kpiSeries never back-fills depth into snapshots that lack it", () => {
  const snaps = [{ t: 1, rows: [{ s: "A", g: 10 }] }, { t: 2, rows: [{ s: "A", g: 20, u: 100 }] }];
  const r = kpiSeries(snaps, [{ symbol: "A", gapBps: 30, pool: { usdg: 110 } }], 3);
  assert.deepEqual(r.series.depth, [[2, 100], [3, 110]]);
  assert.deepEqual(r.series.up, [[1, 10], [2, 20], [3, 30]]);
  assert.equal(r.series.down.length, 0);
});
