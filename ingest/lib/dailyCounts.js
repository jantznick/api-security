import { joinStretches } from '@apiglimpse/shared';
import prisma from './prisma.js';

const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
const RESULTS = ['ok', 'refused', 'other', 'errors', 'unread', 'partly'];
const SIDES = ['notSignedIn', 'signedIn', 'unsure', 'inErrors'];

export const count = (n) => Math.max(0, Math.floor(Number(n) || 0));
export const dayOf = (at) => new Date(Math.floor(at.getTime() / DAY) * DAY);
const counts = (row, names) => Object.fromEntries(names.map((name) => [name, count(row?.[name])]));
const increments = (values) => Object.fromEntries(Object.entries(values).map(([name, increment]) => [name, { increment }]));

/** When a count happened: it may have waited in the collector over midnight. Nonsense counts as now. */
export function happenedAt(lastSeenAt, now = new Date()) {
  const at = new Date(lastSeenAt ?? NaN);
  return at <= now && now - at < 4 * DAY ? at : now;
}

/** What this batch adds to the turns, and how it ends: see turns.js. */
async function turnsOf(endpointId, signIn, { stretch }) {
  if (!stretch) return {};
  const last = await prisma.endpointAnswerDay.findFirst({
    where: { endpointId, signIn, OR: [{ ok: { gt: 0 } }, { refused: { gt: 0 } }] },
    orderBy: { day: 'desc' },
  });
  const gotIn = last && (last.ok > 0 || (await prisma.endpointAnswerDay.count({ where: { endpointId, signIn, ok: { gt: 0 } } })) > 0);
  const before = last && { turns: 0, ok: gotIn ? 1 : 0, startsRefused: false, endsRefused: last.endsRefused };
  const now = { turns: count(stretch.turns), ok: count(stretch.ok), startsRefused: Boolean(stretch.startsRefused), endsRefused: Boolean(stretch.endsRefused) };
  const { turns, endsRefused } = joinStretches(before, now);
  return { turns, endsRefused };
}

/** Add one batch to the rows of its day. The database does the adding, so batches can overlap. */
export async function addDailyCounts(endpointId, delta, now = happenedAt(delta.lastSeenAt)) {
  const day = dayOf(now);
  for (const answer of Array.isArray(delta.answers) ? delta.answers : []) {
    const signIn = String(answer?.signIn || 'unsure');
    const seen = counts(answer, RESULTS);
    const times = {
      ...(seen.ok ? { lastOkAt: now } : {}),
      ...(seen.refused ? { lastRefusedAt: now } : {}),
    };
    const where = { endpointId_day_signIn: { endpointId, day, signIn } };
    const { turns = 0, ...end } = await turnsOf(endpointId, signIn, answer);
    await prisma.endpointAnswerDay.upsert({
      where,
      create: { endpointId, day, signIn, ...seen, turns, ...end, ...times, ...(seen.ok ? { firstOkAt: now } : {}) },
      update: { ...increments({ ...seen, turns }), ...end, ...times },
    });
    if (seen.ok) {
      await prisma.endpointAnswerDay.updateMany({ where: { endpointId, day, signIn, firstOkAt: null }, data: { firstOkAt: now } });
    }
  }
  for (const field of Array.isArray(delta.fields) ? delta.fields : []) {
    const fieldPath = String(field?.fieldPath || '');
    const category = String(field?.category || '');
    if (!fieldPath || !category) continue;
    const seen = counts(field, SIDES);
    await prisma.endpointFieldDay.upsert({
      where: { endpointId_day_fieldPath_category: { endpointId, day, fieldPath, category } },
      create: { endpointId, day, fieldPath, category, byValue: Boolean(field.byValue), ...seen, lastAt: now },
      update: { ...increments(seen), ...(field.byValue ? { byValue: true } : {}), lastAt: now },
    });
  }
}

let lastCleanup = 0;

/** Once a day, with the first batch: drop rows older than 30 days. */
export async function dropOldCounts(now = new Date()) {
  const today = dayOf(now).getTime();
  if (lastCleanup === today) return;
  lastCleanup = today;
  const day = { lt: new Date(today - KEEP_DAYS * DAY) };
  await prisma.endpointAnswerDay.deleteMany({ where: { day } });
  await prisma.endpointFieldDay.deleteMany({ where: { day } });
  await prisma.unmatchedDay.deleteMany({ where: { day } });
  await prisma.uncheckedEndpoint.deleteMany({ where: { lastSeenAt: day } });
}
