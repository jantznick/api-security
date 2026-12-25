import prisma from './prisma.js';

const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
const RESULTS = ['ok', 'refused', 'other', 'errors'];
const SIDES = ['notSignedIn', 'signedIn', 'unsure', 'inErrors'];

const count = (n) => Math.max(0, Math.floor(Number(n) || 0));
const midnight = (at) => new Date(Math.floor(at.getTime() / DAY) * DAY);
const counts = (row, names) => Object.fromEntries(names.map((name) => [name, count(row?.[name])]));
const increments = (values) => Object.fromEntries(Object.entries(values).map(([name, increment]) => [name, { increment }]));

/** Add one batch to today's rows. The database does the adding, so batches can overlap. */
export async function addDailyCounts(endpointId, delta, now = new Date()) {
  const day = midnight(now);
  for (const answer of Array.isArray(delta.answers) ? delta.answers : []) {
    const signIn = String(answer?.signIn || 'unsure');
    const seen = counts(answer, RESULTS);
    const times = {
      ...(seen.ok ? { lastOkAt: now } : {}),
      ...(seen.refused ? { lastRefusedAt: now } : {}),
    };
    const where = { endpointId_day_signIn: { endpointId, day, signIn } };
    await prisma.endpointAnswerDay.upsert({
      where,
      create: { endpointId, day, signIn, ...seen, ...times, ...(seen.ok ? { firstOkAt: now } : {}) },
      update: { ...increments(seen), ...times },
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
  const today = midnight(now).getTime();
  if (lastCleanup === today) return;
  lastCleanup = today;
  const day = { lt: new Date(today - KEEP_DAYS * DAY) };
  await prisma.endpointAnswerDay.deleteMany({ where: { day } });
  await prisma.endpointFieldDay.deleteMany({ where: { day } });
}
