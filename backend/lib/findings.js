/**
 * Findings as people see them. The ingest server makes, closes and reopens them (ingest/lib/findings.js);
 * here they are read, accepted and marked as fixed.
 */
import { CHECKS, byHarm, visibleFindings } from '@apiglimpse/shared';
import { fixCode, howToTry } from './fixCode.js';
import prisma from './prisma.js';
import { countTotal } from './totals.js';

const DAY = 24 * 60 * 60 * 1000;
const RANK = { high: 3, medium: 2, low: 1 };

/** Why someone accepts a finding, in the words on the page. */
export const ACCEPT_REASONS = {
  public: 'Meant to be public',
  protected: 'Protected somewhere else (gateway, private network)',
  known: 'We know, and we live with it',
  wrong: 'This finding is wrong',
};
const NOTE_LENGTH = 500;

const CLOSES = {
  data_without_sign_in: 'when a caller without sign-in is refused, or after 20 good answers over at least a day',
  old_version: 'when nobody has used the old version for 7 days while the new one is in use',
  secret_in_answer: 'after 20 answers without the field, over at least a day',
  error_details: 'after 5 errors without the details, or 2 weeks with traffic and none of them',
};
CLOSES.sign_in_sometimes_missing = CLOSES.data_without_sign_in;
CLOSES.change_without_sign_in = CLOSES.data_without_sign_in;

/** Where others are refused all along, one more refusal proves nothing by itself. */
const CLOSES_AFTER_BUTTON =
  'when a caller without sign-in is refused after you press "I fixed this", or after 20 good answers over at least a day';

const isOpen = ({ status }) => status === 'open' || status === 'checking';

/** Worst first, then what does most harm, then newest, without what another finding already says. */
export const inOrder = (findings) =>
  visibleFindings(findings).sort((a, b) => byHarm(a, b) || b.openedAt - a.openedAt);

/** Open findings, worst first. */
export const openFindings = (findings) => inOrder(findings).filter(isOpen);

/** An accepted finding opens again when its end date has passed. Without a service: all of them. */
export async function reopenExpired(serviceId, now = new Date()) {
  const expired = await prisma.finding.findMany({
    where: { ...(serviceId ? { serviceId } : {}), status: 'accepted', acceptUntil: { lte: now } },
    select: { id: true },
  });
  for (const { id } of expired) await change(id, 'accepted', { status: 'open', openedAt: now, timesOpened: { increment: 1 } }, { at: now });
}

const NOT_ACCEPTED = { acceptReason: null, acceptNote: null, acceptUntil: null, acceptedKinds: [] };

/** Change the status if it is still what we think it is, and keep who and when. */
async function change(id, from, data, by) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.finding.updateMany({
      where: { id, status: from },
      data: { ...(from === 'accepted' ? NOT_ACCEPTED : {}), ...data },
    });
    if (count) await tx.findingChange.create({ data: { findingId: id, from, to: data.status, ...by } });
    return count > 0;
  });
}

const inList = ({ id, endpointId, check, status, severity, title, times, firstSeenAt, lastSeenAt, fixedAt, acceptReason, acceptUntil }) => ({
  id, endpointId, check, status, severity, title, times, firstSeenAt, lastSeenAt, fixedAt,
  acceptReason: ACCEPT_REASONS[acceptReason] ?? null, acceptUntil,
});

export async function listFindings(service) {
  await reopenExpired(service.id);
  const all = inOrder(await prisma.finding.findMany({ where: { serviceId: service.id } }));
  const count = (test) => all.filter(test).length;
  const open = (severity) => count((f) => isOpen(f) && f.severity === severity);
  return {
    findings: all.map(inList),
    open: { high: open('high'), medium: open('medium'), low: open('low') },
    fixed: count((f) => f.status === 'fixed'),
    accepted: count((f) => f.status === 'accepted'),
    checks: Object.values(CHECKS),
  };
}

/** "in the last 7 days" was true when the problem was last seen. */
export const upTo = (text, lastSeenAt, now = new Date()) =>
  now - lastSeenAt < DAY ? text : text.replace(/in the last 7 days/gi, (words) => `${words[0]}n the 7 days up to {date:${lastSeenAt.toISOString()}}`);

/** One finding with its proof, the fix and what happened to it; null when it isn't there. */
export async function findingDetail(service, id, now = new Date()) {
  await reopenExpired(service.id, now);
  const finding = await prisma.finding.findFirst({
    where: { id, serviceId: service.id },
    include: {
      endpoint: { select: { method: true, pathTemplate: true, lastSeenAt: true } },
      changes: { orderBy: { at: 'desc' }, take: 50 },
    },
  });
  if (!finding) return null;
  const people = await prisma.user.findMany({
    where: { id: { in: finding.changes.map((c) => c.userId).filter(Boolean) } },
    select: { id: true, displayName: true, email: true },
  });
  const nameOf = (userId) => {
    const user = people.find((one) => one.id === userId);
    return userId ? user?.displayName || user?.email || 'Someone who left' : null;
  };
  const { why, proof, fix, kinds, openedAt, timesOpened, markedAt, badSinceMark, acceptNote, endpoint } = finding;
  return {
    ...inList(finding),
    why, fix, openedAt, timesOpened, markedAt, badSinceMark, acceptNote,
    proof: upTo(proof, finding.lastSeenAt, now),
    endpoint,
    closes: finding.alsoRefuses && CLOSES[finding.check] === CLOSES.data_without_sign_in ? CLOSES_AFTER_BUTTON : CLOSES[finding.check],
    code: fixCode({ check: finding.check, kinds }, endpoint),
    tryIt: howToTry(finding, endpoint),
    framework: service.framework ?? null,
    reasons: Object.entries(ACCEPT_REASONS).map(([value, label]) => ({ value, label })),
    changes: finding.changes.map(({ at, from, to, userId, reason, note, until }) => ({
      at, from, to, by: nameOf(userId), reason: ACCEPT_REASONS[reason] ?? null, note, until,
    })),
  };
}

/** What someone may do: from which status to which. */
const STEPS = { checking: ['open'], accepted: ['open', 'checking'], open: ['checking', 'accepted'] };

/**
 * "I fixed this", "Accept" and back.
 * @returns {Promise<{ error?: string, status?: number }>} empty when it worked
 */
export async function setFindingStatus(service, id, userId, body, now = new Date()) {
  const to = String(body?.status || '');
  if (!STEPS[to]) return { status: 400, error: 'Unknown status' };
  const finding = await prisma.finding.findFirst({ where: { id, serviceId: service.id } });
  if (!finding) return { status: 404, error: 'Finding not found' };
  if (!STEPS[to].includes(finding.status)) return { status: 409, error: 'This finding changed in the meantime. Reload the page.' };

  const by = { at: now, userId };
  let data = { status: to };
  if (to === 'checking') {
    data = { ...data, markedAt: now, badSinceMark: 0, cleanRefused: 0, cleanAnswers: 0, cleanFrom: null };
  }
  if (to === 'accepted') {
    const reason = String(body.reason || '');
    if (!Object.hasOwn(ACCEPT_REASONS, reason)) return { status: 400, error: 'Pick a reason' };
    const note = String(body.note ?? '').trim().slice(0, NOTE_LENGTH) || null;
    const until = body.until ? new Date(body.until) : null;
    if (until && !(until > now)) return { status: 400, error: 'Pick an end date in the future' };
    data = { ...data, acceptReason: reason, acceptNote: note, acceptUntil: until, acceptedKinds: finding.kinds };
    Object.assign(by, { reason, note, until });
  }
  if (to === 'open') data = { ...data, markedAt: null, badSinceMark: 0 };
  if (!(await change(id, finding.status, data, by))) return { status: 409, error: 'This finding changed in the meantime. Reload the page.' };
  if (to === 'accepted') await countTotal(`accepted:${data.acceptReason}`);
  return {};
}

/** For the evidence pack: the rating per endpoint, worst first. "low" only means that nothing was found. */
export function posture(endpoints) {
  const rated = endpoints.map((endpoint) => {
    const findings = openFindings(endpoint.findings || []);
    return {
      id: endpoint.id, method: endpoint.method, pathTemplate: endpoint.pathTemplate,
      severity: findings[0]?.severity ?? 'low',
      reasons: findings.length ? findings.map((f) => f.title) : ['Nothing found'],
    };
  }).sort((a, b) => RANK[b.severity] - RANK[a.severity] || a.pathTemplate.localeCompare(b.pathTemplate) || a.method.localeCompare(b.method));
  const count = (severity) => rated.filter((e) => e.severity === severity).length;
  return { score: rated[0]?.severity ?? 'low', highCount: count('high'), mediumCount: count('medium'), lowCount: count('low'), endpoints: rated };
}
