// NYSE session state in UTC, from the NYSE calendar. Pure functions, no I/O.
// Regular session 09:30-16:00 New York, early close 13:00 on the listed days, pre-market from 04:00,
// after-hours to 20:00. Everything returned is UTC seconds; New York time is only used to find the edges.
import { zoneOffsetMinutes, nyDate, NYSE_HOLIDAYS } from "./schedule.mjs";

export { NYSE_HOLIDAYS };
export const NYSE_EARLY_CLOSES = new Set(["2026-11-27", "2026-12-24", "2027-11-26", "2027-12-23"]);
const DAY = 86400;

/** UTC seconds of hh:mm New York time on a New York calendar date (YYYY-MM-DD). */
export function nyTime(date, hh, mm = 0) {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh + 5, mm);
  const off = zoneOffsetMinutes(guess);
  return Math.floor((Date.UTC(y, m - 1, d, hh, mm) - off * 60000) / 1000);
}

const dow = (date) => new Date(date + "T12:00:00Z").getUTCDay();
export const addDays = (date, n) => new Date(Date.parse(date + "T12:00:00Z") + n * DAY * 1000).toISOString().slice(0, 10);
export const isWeekend = (date) => dow(date) === 0 || dow(date) === 6;
export const isHoliday = (date) => NYSE_HOLIDAYS.has(date);
export const isTradingDay = (date) => !isWeekend(date) && !isHoliday(date);

/** Open and close (UTC seconds) of the regular session on a trading day, or null. */
export function sessionFor(date) {
  if (!isTradingDay(date)) return null;
  return { date, open: nyTime(date, 9, 30), close: NYSE_EARLY_CLOSES.has(date) ? nyTime(date, 13) : nyTime(date, 16), early: NYSE_EARLY_CLOSES.has(date) };
}

/** Last regular session whose close is at or before `now`. */
export function lastClosedSession(now) {
  let date = nyDate(now);
  for (let i = 0; i < 15; i++, date = addDays(date, -1)) {
    const s = sessionFor(date);
    if (s && s.close <= now) return s;
  }
  throw new Error("no session in 15 days");
}

/** Next regular session whose open is after `now`. */
export function nextSession(now) {
  let date = nyDate(now);
  for (let i = 0; i < 15; i++, date = addDays(date, 1)) {
    const s = sessionFor(date);
    if (s && s.open > now) return s;
  }
  throw new Error("no session in 15 days");
}

/**
 * Market state at `now`: open | pre-market | after-hours | overnight | weekend | holiday.
 * `label` is the short public text ("NYSE closed, weekend").
 */
export function marketState(now) {
  const date = nyDate(now);
  const last = lastClosedSession(now);
  const next = nextSession(now);
  const today = sessionFor(date);
  let state;
  if (today && now >= today.open && now < today.close) state = "open";
  else if (isWeekend(date)) state = "weekend";
  else if (isHoliday(date)) state = "holiday";
  else if (today && now < today.open && now >= nyTime(date, 4)) state = "pre-market";
  else if (today && now >= today.close && now < nyTime(date, 20)) state = "after-hours";
  else state = "overnight";
  // a weekday night between two sessions that spans a holiday or weekend counts as that
  if (state === "overnight" && next.open - last.close > 1.5 * DAY) state = isHoliday(addDays(date, 1)) || isHoliday(date) ? "holiday" : "weekend";
  const label = state === "open" ? "NYSE open" : `NYSE closed, ${state}`;
  return { state, open: state === "open", label, lastClose: last.close, lastCloseDate: last.date, nextOpen: next.open, nextOpenDate: next.date, currentSession: state === "open" ? today : null };
}

export const fmtUtc = (sec) => new Date(sec * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
