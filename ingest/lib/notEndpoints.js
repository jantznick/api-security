import { count, dayOf } from './dailyCounts.js';
import prisma from './prisma.js';

/** Bots try thousands of addresses; the number on screen doesn't need more than this. */
const MAX_UNCHECKED = 1000;

/** "Not found" and "not allowed" are all it ever said: no sign that there is an endpoint. */
export const onlyNotFound = (statusCodes) => {
  const codes = Object.keys(statusCodes || {});
  return codes.length > 0 && codes.every((code) => code === '404' || code === '405');
};

/** Requests without an endpoint: one total per service, day and status. "lost": nobody looked at them. */
export async function addUnmatched(serviceId, status, times, at) {
  if (!/^([1-5]\d\d|lost)$/.test(status) || !count(times)) return;
  const day = dayOf(at);
  await prisma.unmatchedDay.upsert({
    where: { serviceId_day_status: { serviceId, day, status } },
    create: { serviceId, day, status, count: count(times) },
    update: { count: { increment: count(times) } },
  });
}

/** Called, but over the plan's limit. Remembered by name, so the number on screen is real. */
export async function addUnchecked(serviceId, method, pathTemplate, lastSeenAt) {
  const { count: known } = await prisma.uncheckedEndpoint.updateMany({
    where: { serviceId, method, pathTemplate },
    data: { lastSeenAt },
  });
  if (known || (await prisma.uncheckedEndpoint.count({ where: { serviceId } })) >= MAX_UNCHECKED) return;
  await prisma.uncheckedEndpoint.createMany({ data: { serviceId, method, pathTemplate, lastSeenAt }, skipDuplicates: true });
}
