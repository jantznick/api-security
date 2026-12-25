import prisma from './prisma.js';

/** What we count, in this order in the report. first_* : once per organization. */
export const FIRST_STEPS = ['sign_up', 'first_hello', 'first_request', 'first_finding'];

/** Languages people can say they use on "Connect your app". */
export const LANGUAGES = ['python', 'go', 'java', 'dotnet', 'php', 'ruby', 'other'];

/** Add one to a total of today. Nothing about who. Never stops what it counts. */
export async function countTotal(event, now = new Date()) {
  const day = new Date(now.toISOString().slice(0, 10));
  try {
    await prisma.dailyTotal.upsert({
      where: { day_event: { day, event } },
      create: { day, event, count: 1 },
      update: { count: { increment: 1 } },
    });
  } catch (err) {
    console.error('Count failed:', err.message);
  }
}

/** { sign_up: 3, first_hello: 2, … } since a day; the first steps are always in it. */
export async function totalsSince(day) {
  const rows = await prisma.dailyTotal.groupBy({ by: ['event'], where: { day: { gte: day } }, _sum: { count: true } });
  return Object.fromEntries([
    ...FIRST_STEPS.map((event) => [event, 0]),
    ...rows.map((row) => [row.event, row._sum.count ?? 0]),
  ]);
}
