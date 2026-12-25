/** Words and small checks for the Leads tab. */

export const STATUSES = [
  ['new', 'New'],
  ['contacted', 'Contacted'],
  ['call_booked', 'Call booked'],
  ['trial', 'Trial'],
  ['won', 'Won'],
  ['lost', 'Lost'],
];
export const statusWords = (id) => STATUSES.find(([key]) => key === id)?.[1] ?? id;

/** The day it is here, as YYYY-MM-DD (the server runs on UTC). */
export function localDay(now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** "28 December" from "2026-12-28": a day, not a moment, so no time zone may move it. */
export function daySaid(day, now = new Date()) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(y === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** A stranger chose the address: encoded, it can't add a copy, a subject or a text to the mail. */
export const mailTo = (email) => `mailto:${encodeURIComponent(email).replace(/%40/g, '@')}`;
