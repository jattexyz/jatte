// Last regular-session close of each stock from the Chainlink stock feeds on Robinhood Chain (list verified in
// the clapper project, config/chainlink-feeds.json). The close is the last round with updatedAt <= the 16:00 New York
// close (13:00 on early-close days); a round older than MAX_AGE before the close is reported as stale, not used.
import fs from "node:fs";
import { encodeFunctionData, decodeFunctionResult } from "viem";
import { findRoundAt } from "./rounds.mjs";

export const FEED_ABI = [
  { type: "function", name: "latestRoundData", stateMutability: "view", inputs: [], outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }] },
  { type: "function", name: "getRoundData", stateMutability: "view", inputs: [{ type: "uint80" }], outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }] },
  { type: "function", name: "phaseAggregators", stateMutability: "view", inputs: [{ type: "uint16" }], outputs: [{ type: "address" }] },
];
export const FEEDS = JSON.parse(fs.readFileSync(new URL("../config/chainlink-feeds.json", import.meta.url), "utf8")).feeds;
export const feedFor = (symbol) => FEEDS.find((f) => f.symbol === symbol && f.hours === "us_equities") || null;
export const MAX_AGE = 8 * 3600; // feeds update on deviation + heartbeat: a quiet stock can have its last round hours before the close

export function feedReader(address, rpcFn) {
  const call = async (functionName, args = []) => decodeFunctionResult({
    abi: FEED_ABI, functionName,
    data: await rpcFn("eth_call", [{ to: address, data: encodeFunctionData({ abi: FEED_ABI, functionName, args }) }, "latest"]),
  });
  const shape = ([roundId, answer, , updatedAt]) => ({ roundId: BigInt(roundId), answer: BigInt(answer), updatedAt: Number(updatedAt) });
  return {
    latest: async () => shape(await call("latestRoundData")),
    round: async (rid) => {
      try { const r = shape(await call("getRoundData", [rid])); return r.updatedAt === 0 ? null : r; } catch { return null; }
    },
    prevPhaseLatest: async () => null,
  };
}

/** { price, updatedAt, roundId, closeAt, ageAtClose, stale } for the close at `closeAt` (UTC seconds). */
export async function readClose(feed, closeAt, rpcFn) {
  const r = feedReader(feed.address, rpcFn);
  const round = await findRoundAt(r, closeAt);
  if (!round) return null;
  const ageAtClose = closeAt - round.updatedAt;
  return { price: Number(round.answer) / 10 ** feed.decimals, updatedAt: round.updatedAt, roundId: round.roundId.toString(), closeAt, ageAtClose, stale: ageAtClose > MAX_AGE, feed: feed.address };
}

export async function readLatest(feed, rpcFn) {
  const r = await feedReader(feed.address, rpcFn).latest();
  return { price: Number(r.answer) / 10 ** feed.decimals, updatedAt: r.updatedAt, roundId: r.roundId.toString() };
}
