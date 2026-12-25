/** Times in words, in the reader's own time zone. */

const DAY = 24 * 60 * 60 * 1000;
const midnight = (at) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
const daysAgo = (at, now) => Math.round((midnight(now) - midnight(at)) / DAY);

/** "14 December", with the year when it is another one */
export function dateWords(value, now = new Date()) {
  const at = new Date(value);
  const year = at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' };
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...year });
}

/** "today", "yesterday" or "14 December" */
export function dayWords(value, now = new Date()) {
  const days = daysAgo(new Date(value), now);
  if (days === 0) return 'today';
  return days === 1 ? 'yesterday' : dateWords(value, now);
}

const clock = (value) => new Date(value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
/** "14 December, 3:20 PM" */
export const timeWords = (value, now) => `${dateWords(value, now)}, ${clock(value)}`;
/** "yesterday, 4:10 PM" */
export const dayTimeWords = (value, now) => `${dayWords(value, now)}, ${clock(value)}`;

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "14 December" */
export function agoWords(value, now = new Date()) {
  const minutes = Math.floor((now - new Date(value)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes === 1 ? 'a minute ago' : `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  return dayWords(value, now);
}
