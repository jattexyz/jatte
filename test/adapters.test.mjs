// Data adapters: V3 math against v3-core reference values, pool quoting on a synthetic pool, Chainlink close search
// on a fake feed, Hyperliquid parsing, NYSE session state. No network.
import test from "node:test";
import assert from "node:assert/strict";
import { getSqrtRatioAtTick, simulateExactIn, sqrtToPrice, Q96, MIN_TICK, MAX_TICK, getAmount0Delta, getAmount1Delta } from "../server/v3math.mjs";
import { quote } from "../server/pools.mjs";
import { readClose } from "../server/chainlink.mjs";
import { parseCtxs } from "../server/hl.mjs";
import { marketState, lastClosedSession, nextSession, sessionFor } from "../server/session.mjs";
import { encodeFunctionResult, decodeFunctionData } from "viem";
import { FEED_ABI } from "../server/chainlink.mjs";

test("TickMath reference values", () => {
  assert.equal(getSqrtRatioAtTick(0), Q96);
  assert.equal(getSqrtRatioAtTick(MIN_TICK), 4295128739n);
  assert.equal(getSqrtRatioAtTick(MAX_TICK), 1461446703485210103287273052203988822378723970342n);
  // 1.0001^(tick/2) within float precision
  for (const t of [-50000, -1, 1, 60, 23028, 200000]) {
    const f = Number(getSqrtRatioAtTick(t)) / 2 ** 96;
    assert.ok(Math.abs(f / Math.sqrt(1.0001 ** t) - 1) < 1e-9, `tick ${t}`);
  }
});

test("single range swap matches the closed form", () => {
  // L = 1e18, price 1 (tick 0), no fee: dy in -> dx out = L*(1/sqrtA - 1/sqrtB)
  const L = 10n ** 18n;
  const pool = { sqrtPriceX96: Q96, tick: 0, liquidity: L, fee: 0, ticks: [[-887220, L.toString()], [887220, (-L).toString()]] };
  const r = simulateExactIn(pool, false, 10n ** 15n);
  const sqrtB = Number(r.sqrtAfter) / 2 ** 96;
  const expectOut = 1e18 * (1 - 1 / sqrtB);
  assert.ok(Math.abs(Number(r.amountOut) / expectOut - 1) < 1e-9);
  assert.equal(r.partial, false);
  // with a 0.3% fee the output drops by ~0.3%
  const rf = simulateExactIn({ ...pool, fee: 3000 }, false, 10n ** 15n);
  assert.ok(Math.abs(Number(rf.amountOut) / Number(r.amountOut) - 0.997) < 1e-4);
  assert.ok(getAmount0Delta(Q96, Q96 * 2n, L, true) > 0n && getAmount1Delta(Q96, Q96 * 2n, L, false) === L);
});

test("swap crosses into a range with no liquidity and reports partial", () => {
  const L = 10n ** 12n;
  const pool = { sqrtPriceX96: Q96, tick: 0, liquidity: L, fee: 500, ticks: [[-60, L.toString()], [60, (-L).toString()]], range: [-15360, 15360] };
  const r = simulateExactIn(pool, false, 10n ** 18n);
  assert.equal(r.partial, true);
  assert.ok(r.crossed >= 1);
});

test("quote on a synthetic stock/USDG pool", () => {
  // stock (18 dec) is token0, USDG (6 dec) token1, price 100 USDG per stock => raw price 100e6/1e18 = 1e-10
  const raw = 1e-10;
  const sqrt = BigInt(Math.round(Math.sqrt(raw) * 2 ** 96));
  const tick = Math.floor(Math.log(raw) / Math.log(1.0001));
  const L = 10n ** 17n;
  const pool = {
    stockIs0: true, decimals: 18, fee: 3000, sqrtPriceX96: sqrt, tick, liquidity: L,
    ticks: [[tick - 6000 - (tick % 60), L.toString()], [tick + 6000 - (tick % 60), (-L).toString()]], range: [MIN_TICK, MAX_TICK],
    mid: sqrtToPrice(sqrt, 18, 6),
  };
  assert.ok(Math.abs(pool.mid - 100) < 1e-6);
  const b = quote(pool, "buy", 1000), s = quote(pool, "sell", 1000);
  assert.ok(b.price > 100 && s.price < 100);
  // virtual USDG reserve = L * sqrtP = 1e6 USDG: $1k moves the average price ~10 bps, plus the 30 bps fee
  assert.ok(Math.abs(b.costBps - 40) < 0.5, `buy cost ${b.costBps}`);
  assert.ok(Math.abs(b.feeBps - 30) < 1e-9);
  assert.ok(Math.abs(b.tokens * b.price - 1000) < 1e-6);
});

test("Chainlink close = last round at or before the close", async () => {
  const phase = 1n << 64n;
  const rounds = [[1, 9000, 1000], [2, 9100, 2000], [3, 9200, 2990], [4, 9300, 4000], [5, 9400, 5000]]; // agg, answer, updatedAt
  const rpcFn = async (method, [{ data }]) => {
    const { functionName, args } = decodeFunctionData({ abi: FEED_ABI, data });
    const pick = functionName === "latestRoundData" ? rounds.at(-1) : rounds.find((r) => phase + BigInt(r[0]) === args[0]);
    if (!pick) throw new Error("no round");
    return encodeFunctionResult({ abi: FEED_ABI, functionName, result: [phase + BigInt(pick[0]), BigInt(pick[1]) * 10n ** 6n, BigInt(pick[2]), BigInt(pick[2]), phase + BigInt(pick[0])] });
  };
  const c = await readClose({ address: "0x0000000000000000000000000000000000000001", decimals: 8 }, 3000, rpcFn);
  assert.equal(c.price, 92);
  assert.equal(c.updatedAt, 2990);
  assert.equal(c.ageAtClose, 10);
  assert.equal(c.stale, false);
  assert.equal(await readClose({ address: "0x0000000000000000000000000000000000000001", decimals: 8 }, 500, rpcFn), null);
});

test("Hyperliquid metaAndAssetCtxs parsing", () => {
  const out = parseCtxs([{ universe: [{ name: "xyz:TSLA" }, { name: "xyz:OLD", isDelisted: true }] }, [{ markPx: "353.5", oraclePx: "353.4", midPx: null, funding: "0.00001", openInterest: "10", dayNtlVlm: "5", prevDayPx: "350" }, { markPx: "1" }]]);
  assert.deepEqual(Object.keys(out), ["TSLA"]);
  assert.equal(out.TSLA.mark, 353.5);
  assert.equal(out.TSLA.mid, null);
  assert.equal(out.TSLA.coin, "xyz:TSLA");
});

const T = (iso) => Math.floor(Date.parse(iso) / 1000);
test("NYSE session state in UTC", () => {
  assert.equal(marketState(T("2026-12-10T15:00:00Z")).state, "open"); // Thu 10:00 NY
  assert.equal(marketState(T("2026-12-10T12:00:00Z")).state, "pre-market");
  assert.equal(marketState(T("2026-12-10T22:00:00Z")).state, "after-hours");
  assert.equal(marketState(T("2026-12-11T03:00:00Z")).state, "overnight");
  assert.equal(marketState(T("2026-12-12T15:00:00Z")).state, "weekend"); // Sat
  assert.equal(marketState(T("2026-12-25T15:00:00Z")).state, "holiday");
  const fri = marketState(T("2026-12-12T03:00:00Z")); // Fri 22:00 NY -> weekend night
  assert.equal(fri.state, "weekend");
  assert.equal(fri.lastClose, T("2026-12-11T21:00:00Z"));
  assert.equal(fri.nextOpen, T("2026-12-14T14:30:00Z"));
  // summer time: 16:00 NY = 20:00 UTC
  assert.equal(sessionFor("2026-07-01").close, T("2026-07-01T20:00:00Z"));
  // early close on Christmas Eve, 13:00 NY
  assert.equal(sessionFor("2026-12-24").close, T("2026-12-24T18:00:00Z"));
  assert.equal(lastClosedSession(T("2026-12-26T12:00:00Z")).date, "2026-12-24");
  assert.equal(nextSession(T("2026-12-24T20:00:00Z")).date, "2026-12-28");
  assert.equal(marketState(T("2026-12-25T03:00:00Z")).state, "holiday");
});
