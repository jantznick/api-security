import { agoWords, dateWords, dayWords, timeWords } from './when.js';

const TIMES = { date: dateWords, time: timeWords, day: dayWords };

/** "**9 calls** since {date:2026-12-14T…}" -> [{ text: '9 calls', bold: true }, { text: ' since 14 December' }] */
export function parts(text, now) {
  const filled = String(text || '').replace(/\{(date|time|day):([^}]+)\}/g, (_, kind, iso) => TIMES[kind](iso, now));
  return filled
    .split('**')
    .map((piece, i) => ({ text: piece, bold: i % 2 === 1 }))
    .filter((piece) => piece.text);
}

/** "214 times, last 5 minutes ago" */
export function seenText({ times, lastSeenAt }, now) {
  const last = agoWords(lastSeenAt, now);
  if (times <= 1) return `Seen once, ${last}`;
  if (times === 2) return `Seen twice, last ${last}`;
  return `${times.toLocaleString('en-US')} times, last ${last}`;
}

/** After "I fixed this": it was seen again. */
export function stillText(times) {
  return `Still happening: ${times === 1 ? 'once' : times === 2 ? 'twice' : `${times.toLocaleString('en-US')} times`} since you marked it.`;
}

const DAY = 24 * 60 * 60 * 1000;

/** Without traffic there is no proof of anything. Empty when there is traffic. */
export function notCalledText({ status, markedAt, endpoint }, now = new Date()) {
  if (!['open', 'checking'].includes(status)) return '';
  const last = new Date(endpoint.lastSeenAt);
  const old = now - last > DAY;
  if (!old && !(status === 'checking' && last < new Date(markedAt))) return '';
  return `Not called since ${old ? dateWords(last, now) : timeWords(last, now)}, so we can’t tell.`;
}
