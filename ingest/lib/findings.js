import {
  CHECKS, FINDING_WINDOW_MS, countForCheck, newerVersion, nextFinding, runChecks, versionOf,
} from '@apiglimpse/shared';
import prisma from './prisma.js';
import { countTotal, firstTime } from './progress.js';

const NOTHING = { bad: 0, good: 0, refused: 0 };
/** Versions of one endpoint we look at: /v1/ to /v20/. */
const VERSIONS = Array.from({ length: 20 }, (_, i) => i + 1);

/** The newest 30 days of an endpoint, as the checks want them. */
async function withCounts(endpoint) {
  const [answers, fields, stored] = await Promise.all([
    prisma.endpointAnswerDay.findMany({ where: { endpointId: endpoint.id } }),
    prisma.endpointFieldDay.findMany({
      where: { endpointId: endpoint.id, day: { gt: new Date(Date.now() - FINDING_WINDOW_MS) } },
    }),
    prisma.endpoint.findUnique({ where: { id: endpoint.id }, select: { responseSchema: true } }),
  ]);
  return { id: endpoint.id, method: endpoint.method, pathTemplate: endpoint.pathTemplate, answers, fields, responseSchema: stored?.responseSchema };
}

/** The same endpoint under other version numbers: /v1/orders and /v2/orders. */
async function otherVersions(endpoint) {
  const own = versionOf(endpoint.pathTemplate);
  if (!own) return [];
  const paths = VERSIONS.filter((n) => n !== own.version).map(own.with);
  const found = await prisma.endpoint.findMany({
    where: { serviceId: endpoint.serviceId, method: endpoint.method, pathTemplate: { in: paths } },
    select: { id: true, method: true, pathTemplate: true, answerDays: true },
  });
  return found.map(({ answerDays, ...other }) => ({ ...other, answers: answerDays }));
}

/** Store a change, unless someone changed the status in the meantime. Then the next batch decides. */
async function store(row, { status, ...change }, at) {
  if (!Object.keys(change).length && !status) return;
  const { count } = await prisma.finding.updateMany({
    where: { id: row.id, status: row.status },
    data: { ...change, ...(status ? { status } : {}), ...(status === 'fixed' ? { fixedAt: at } : {}) },
  });
  if (!status || !count) return;
  await prisma.findingChange.create({ data: { findingId: row.id, at, from: row.status, to: status } });
  if (status === 'fixed') await countTotal('fixed', at);
}

/**
 * Bring the findings of one endpoint up to date with one batch: make new ones, close what is proven
 * fixed, open again what came back. Call it after the batch is in the daily counts.
 */
export async function updateFindings(service, endpoint, delta, at) {
  const batch = {
    method: endpoint.method,
    pathTemplate: endpoint.pathTemplate,
    answers: Array.isArray(delta.answers) ? delta.answers : [],
    fields: Array.isArray(delta.fields) ? delta.fields : [],
  };
  const siblings = await otherVersions(endpoint);
  const rows = await prisma.finding.findMany({ where: { endpointId: endpoint.id } });
  const counts = Object.fromEntries(Object.keys(CHECKS).map((check) => [check, countForCheck(check, batch)]));

  if (!siblings.length) counts.old_version = NOTHING;

  if (rows.length || Object.values(counts).some(({ bad }) => bad > 0)) {
    const full = await withCounts(endpoint);
    await apply(service, full, rows, counts, newerVersion(full, siblings, at), at);
  }

  // Traffic on /v2/orders also says something about /v1/orders.
  if (siblings.length && batch.answers.some((row) => row.ok > 0)) {
    const own = versionOf(endpoint.pathTemplate).version;
    const full = await withCounts(endpoint);
    for (const older of siblings.filter((other) => versionOf(other.pathTemplate).version < own)) {
      const known = await prisma.finding.findMany({ where: { endpointId: older.id, check: 'old_version' } });
      const newest = newerVersion(older, [full, ...siblings], at);
      await apply(service, { ...older, fields: [] }, known, { old_version: NOTHING }, newest, at);
    }
  }
}

const lastOk = (answers) => new Date(Math.max(...answers.map((row) => Number(row.lastOkAt))));

async function apply(service, endpoint, rows, counts, newer, at) {
  const found = new Map(runChecks(endpoint, at, newer).map((finding) => [finding.check, finding]));
  for (const [check, seen] of Object.entries(counts)) {
    if (check === 'old_version' && !newer) continue;
    const row = rows.find((known) => known.check === check);
    const finding = found.get(check);
    if (row) {
      await store(row, nextFinding(row, seen, { at, finding, newerInUse: Boolean(newer) }), at);
    } else if (finding && (seen.bad > 0 || check === 'old_version')) {
      await create(service, endpoint, finding, at);
    }
  }
}

async function create(service, endpoint, finding, at) {
  // An old version is also noticed when the new one is called, so its own last answer can be older.
  const lastSeenAt = finding.check === 'old_version' ? lastOk(endpoint.answers) : at;
  const open = endpoint.answers.filter((row) => row.signIn === 'none');
  const alsoRefuses = open.some((row) => row.lastRefusedAt && open.some((other) => other.firstOkAt && other.firstOkAt < row.lastRefusedAt));
  const { count } = await prisma.finding.createMany({
    data: [{ ...finding, serviceId: service.id, endpointId: endpoint.id, alsoRefuses, firstSeenAt: lastSeenAt, lastSeenAt, openedAt: at }],
    skipDuplicates: true,
  });
  if (!count) return;
  const made = await prisma.finding.findUnique({ where: { endpointId_check: { endpointId: endpoint.id, check: finding.check } } });
  await prisma.findingChange.create({ data: { findingId: made.id, at, to: 'open' } });
  await firstTime(service, 'firstFindingAt', 'first_finding', at);
}
