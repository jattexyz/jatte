import test from "node:test";
import assert from "node:assert/strict";
import { bps, gapRow, plan, sessionOutcome, isThin } from "../server/gap.mjs";

test("bps", () => {
  assert.equal(bps(101, 100).toFixed(6), "100.000000");
  assert.equal(bps(0, 100), null);
  assert.equal(bps(100, null), null);
});

test("gapRow: tags follow the perp", () => {
  const ride = gapRow({ pool: 102, close: 100, mark: 101.8 });
  assert.equal(ride.gapBps, 200);
  assert.equal(ride.perpGapBps, 180);
  assert.equal(ride.tag, "Ride");
  const fade = gapRow({ pool: 102, close: 100, mark: 100.2 });
  assert.equal(fade.tag, "Fade");
  const against = gapRow({ pool: 98, close: 100, mark: 101 });
  assert.equal(against.tag, "Fade");
  assert.equal(gapRow({ pool: 100.1, close: 100, mark: 100.1 }).tag, null, "under 25 bps: no tag");
  assert.equal(gapRow({ pool: 102, close: null, mark: 101 }).gapBps, null);
  assert.equal(gapRow({ pool: 102, close: 100, mark: null }).tag, "Fade");
});

const entryAt = (price, tokens, feeBps = 30, costBps = 30) => ({ price, tokens, feeBps, costBps });

test("plan: fade a rich pool earns the gap when the open lands at the close", () => {
  // pool 102, close 100: fade = sell 10 tokens at 101.7 now, buy back at the open
  const p = plan({ side: "fade", usd: 1017, pool: 102, close: 100, mark: 101, entry: entryAt(101.7, 10), exitCostBps: 0 });
  assert.equal(p.action, "sell");
  assert.ok(Math.abs(p.scenarios.closes.pnl - 17) < 1e-9);
  assert.ok(Math.abs(p.scenarios.perp.pnl - 7) < 1e-9);
  // stress: open at 104 (twice the gap) -> lose 23
  assert.ok(Math.abs(p.scenarios.worst.open - 104) < 1e-9);
  assert.ok(Math.abs(p.scenarios.worst.pnl + 23) < 1e-9);
});

test("plan: ride a rich pool loses the gap if it closes; exit cost counts", () => {
  const p = plan({ side: "ride", usd: 1023, pool: 102, close: 100, mark: 103, entry: entryAt(102.3, 10), exitCostBps: 100 });
  assert.equal(p.action, "buy");
  // sells at 100 * (1 - 1%) = 99 -> (99 - 102.3) * 10 = -33
  assert.ok(Math.abs(p.scenarios.closes.pnl + 33) < 1e-9);
  // open at the perp mark 103: exit 101.97 -> -3.3
  assert.ok(Math.abs(p.scenarios.perp.pnl + 3.3) < 1e-9);
  assert.ok(Math.abs(p.scenarios.worst.open - 98) < 1e-9);
  assert.ok(Math.abs(p.breakEvenOpen - 102.3 / 0.99) < 1e-9);
});

test("plan: cheap pool flips the direction", () => {
  const fade = plan({ side: "fade", usd: 980, pool: 98, close: 100, mark: 99, entry: entryAt(98.2, 10), exitCostBps: 0 });
  assert.equal(fade.action, "buy");
  assert.ok(Math.abs(fade.scenarios.closes.pnl - 18) < 1e-9);
  const ride = plan({ side: "ride", usd: 980, pool: 98, close: 100, mark: 99, entry: entryAt(97.8, 10), exitCostBps: 0 });
  assert.equal(ride.action, "sell");
  assert.ok(Math.abs(ride.scenarios.worst.open - 102) < 1e-9);
});

test("sessionOutcome", () => {
  assert.equal(sessionOutcome({ close: 100, preOpenPool: 102, open: 100.4 }).result, "closed");
  assert.equal(sessionOutcome({ close: 100, preOpenPool: 102, open: 101.5 }).result, "ran");
  assert.equal(sessionOutcome({ close: 100, preOpenPool: 102, open: 103 }).captured, 1.5);
  assert.equal(sessionOutcome({ close: 100, preOpenPool: 98, open: 99.2 }).result, "closed");
  assert.equal(sessionOutcome({ close: 100, preOpenPool: 100.05, open: 101 }).result, "flat");
});

test("isThin", () => {
  const ok = { partial: false, impactBps: 5 };
  assert.equal(isThin({ buy: ok, sell: ok, usdgBalance: 50000 }), false);
  assert.equal(isThin({ buy: ok, sell: ok, usdgBalance: 3000 }), true);
  assert.equal(isThin({ buy: { partial: true, impactBps: 0 }, sell: ok, usdgBalance: 50000 }), true);
  assert.equal(isThin({ buy: ok, sell: { partial: false, impactBps: 90 }, usdgBalance: 50000 }), true);
});
