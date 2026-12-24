/**
 * Which ad or link a visit came from, for daily totals only (backend/lib/funnel.js).
 * Nothing identifies the visitor: no cookie, no id, and the click id ad networks add to the
 * address (gclid and friends) is not read. The source is kept in this tab until it closes.
 * With Do Not Track or Global Privacy Control on, nothing is kept or sent.
 */
import { sendFunnel } from '../api/api';
import pageMeta from './pageMeta.json';

const KEY = 'ag_visit';

const optedOut = () =>
  navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';

function visit() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (saved) return saved;
  } catch {
    /* storage off: count it as a new visit */
  }
  const q = new URLSearchParams(window.location.search);
  const path = window.location.pathname;
  const first = {
    page: pageMeta[path] ? path : 'other',
    source: q.get('utm_source') || undefined,
    campaign: q.get('utm_campaign') || undefined,
  };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(first));
  } catch {
    /* fine */
  }
  return first;
}

function send(event) {
  if (optedOut()) return;
  sendFunnel({ event, ...visit() });
}

function visitStarted() {
  try {
    return sessionStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

let lastPath = null;
/** One view per visit, counted on the page it started on. */
export function trackView(path) {
  if (path === lastPath) return;
  const first = lastPath === null && !visitStarted();
  lastPath = path;
  if (first) send('view');
}

/** data: the sign-in response; an existing account signing in is not a sign-up. */
export function trackSignUp(data) {
  const created = data?.user?.createdAt;
  if (data && !(created && Date.now() - new Date(created).getTime() < 5 * 60_000)) return;
  send('sign_up');
}

export const trackContact = () => send('contact');
