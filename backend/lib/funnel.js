/**
 * Which ads and links bring sign-ups, without following anyone: one counter per day, event,
 * landing page, source and campaign. No cookie, visitor id, IP address, user agent or click id
 * is stored, and the browser sends nothing when Do Not Track or Global Privacy Control is on.
 * Off unless FUNNEL_TRACKING=on.
 */
import prisma from './prisma.js';
import { totalsSince } from './totals.js';

export const FUNNEL_EVENTS = ['view', 'sign_up', 'contact'];
/** Made-up campaign names can't grow the table past this many rows a day. */
const MAX_ROWS_PER_DAY = 300;

export const funnelEnabled = () => process.env.FUNNEL_TRACKING === 'on';

export function cleanLabel(value, fallback) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return fallback;
  return /^[a-z0-9][a-z0-9_.-]{0,59}$/.test(v) ? v : 'other';
}

/** Returns the counter to add to, or null when the event isn't one we count. */
export function funnelKey(body = {}, now = new Date()) {
  if (!FUNNEL_EVENTS.includes(body.event)) return null;
  const page = String(body.page || '');
  return {
    day: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
    event: body.event,
    page: /^\/[a-z0-9/-]{0,60}$/.test(page) ? page : 'other',
    source: cleanLabel(body.source, 'direct'),
    campaign: cleanLabel(body.campaign, 'none'),
  };
}

export async function countFunnel(body) {
  let key = funnelKey(body);
  if (!key) return false;
  const known = await prisma.funnelDay.findUnique({
    where: { day_event_page_source_campaign: key },
    select: { count: true },
  });
  if (!known && (await prisma.funnelDay.count({ where: { day: key.day } })) >= MAX_ROWS_PER_DAY) {
    key = { ...key, page: 'other', source: 'other', campaign: 'other' };
  }
  await prisma.funnelDay.upsert({
    where: { day_event_page_source_campaign: key },
    create: { ...key, count: 1 },
    update: { count: { increment: 1 } },
  });
  return true;
}

/** Totals since a day, by event, source, campaign and page. */
export async function funnelReport(days = 30) {
  const since = new Date(Date.now() - days * 24 * 60 * 60_000);
  const [rows, accounts, activated, totals] = await Promise.all([
    prisma.funnelDay.groupBy({
      by: ['source', 'campaign', 'page', 'event'],
      where: { day: { gte: since } },
      _sum: { count: true },
    }),
    prisma.user.count({ where: { createdAt: { gte: since } } }),
    // New accounts whose connector has sent at least one endpoint: the sign-up that matters.
    prisma.user.count({
      where: {
        createdAt: { gte: since },
        memberships: {
          some: {
            organization: {
              isPersonal: true,
              projects: { some: { services: { some: { endpoints: { some: {} } } } } },
            },
          },
        },
      },
    }),
    totalsSince(since),
  ]);
  const by = new Map();
  for (const r of rows) {
    const k = [r.source, r.campaign, r.page].join('|');
    const row = by.get(k) || { source: r.source, campaign: r.campaign, page: r.page, view: 0, sign_up: 0, contact: 0 };
    row[r.event] = r._sum.count || 0;
    by.set(k, row);
  }
  return {
    enabled: funnelEnabled(),
    days,
    rows: [...by.values()].sort((a, b) => b.view - a.view),
    accounts,
    activated,
    totals,
  };
}
