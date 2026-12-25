import { dayOf } from './dailyCounts.js';
import prisma from './prisma.js';

/** Add one to a total of today. Nothing about who. */
export async function countTotal(event, now = new Date()) {
  const day = dayOf(now);
  await prisma.dailyTotal.upsert({
    where: { day_event: { day, event } },
    create: { day, event, count: 1 },
    update: { count: { increment: 1 } },
  });
}

/** Set a "first time" once. The total goes up only for the first service of an organization. */
export async function firstTime(service, field, event, now) {
  if (service[field]) return;
  const { count } = await prisma.service.updateMany({ where: { id: service.id, [field]: null }, data: { [field]: now } });
  if (!count) return;
  const { project } = await prisma.service.findUnique({ where: { id: service.id }, select: { project: true } });
  const earlier = await prisma.service.count({
    where: { id: { not: service.id }, [field]: { not: null }, project: { organizationId: project.organizationId } },
  });
  if (!earlier) await countTotal(event, now);
}

/** How far this service is, for "Connect your app". */
export async function noteProgress(service, { endpoints, anything }, now = new Date()) {
  await firstTime(service, 'helloAt', 'first_hello', now);
  if (endpoints) await firstTime(service, 'firstRequestAt', 'first_request', now);
  if (anything) await prisma.service.update({ where: { id: service.id }, data: { lastRequestAt: now } });
}
