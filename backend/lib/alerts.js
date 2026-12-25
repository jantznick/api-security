/**
 * Alerts to email and Slack (ticket 588): "Tell me when something new is open. Otherwise leave me alone."
 *
 * Once a minute the server looks who has something new to hear (sendDueAlerts), instead of sending from
 * the request that found it: messages wait to be bundled, and a slow Slack never slows the collector.
 *
 * Each target (one person's email, or the Slack channel) has its own memory of what it was told. A
 * message holds titles, counts, times and links: never a value from a request.
 */
import { byHarm, hasNumbers, plainText, visibleFindings } from '@apiglimpse/shared';
import { getAdminEmail } from './admin.js';
import { apiBaseUrl, appBaseUrl } from './appUrl.js';
import { membershipHasPermission } from './authz.js';
import { reopenExpired } from './findings.js';
import { resolveOrgSlackAlerts } from './plans.js';
import prisma from './prisma.js';
import { seal, signId, signedId, unseal } from './secretBox.js';
import { parseSlackAddress, sendToSlack, slackName, slackProblem, slackText } from './slack.js';
import { countTotal } from './totals.js';
import { isResendConfigured, sendAlertEmail, sendAlertNotice } from '../services/email/resend.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** After the first request the user is looking at the page. */
const QUIET_START = HOUR;
/** From the first new finding to the message, so ten at once are one message. */
const BUNDLE = 10 * MINUTE;
const MESSAGES_A_DAY = 3;
/** One finding that comes and goes. */
const SAME_FINDING_A_DAY = 2;
/** Resend's free plan sends 100 a day, and sign-in codes need them more. */
export const EMAILS_A_DAY = 70;
const SLACK_TRIES = 5;
const IN_ONE_MESSAGE = 10;
const OFF_LINK = 'alerts off';

const problem = (status, error) => Object.assign(new Error(error), { status });

/** High ones, and medium ones with a social security or card number. */
const worthTelling = ({ status, severity, kinds }) =>
  status === 'open' && (severity === 'high' || (severity === 'medium' && hasNumbers(kinds)));

/**
 * What to tell a target now, worst first; empty when there is nothing or it is too soon.
 * @param {{ since: Date, firstRequestAt: Date|null, findings: object[], told: { findingId: string, at: Date, before: Date|null }[],
 *   sent: Date[] }} known findings: all of the service; sent: messages to this target in the last day
 */
export function dueFindings({ since, firstRequestAt, findings, told, sent }, now = new Date()) {
  if (!firstRequestAt || now - firstRequestAt < QUIET_START) return [];
  const recent = sent.filter((at) => now - at < DAY);
  if (recent.length >= MESSAGES_A_DAY || recent.some((at) => now - at < HOUR)) return [];

  const last = new Map(told.map((row) => [row.findingId, row]));
  const due = visibleFindings(findings).filter((finding) => {
    if (!worthTelling(finding) || finding.openedAt < since) return false;
    const row = last.get(finding.id);
    if (!row) return true;
    // Told before: only when it was closed and opened again, and not too often.
    const today = [row.at, row.before].filter((at) => at && now - at < DAY).length;
    return finding.openedAt > row.at && today < SAME_FINDING_A_DAY;
  });
  const first = Math.min(...due.map((finding) => Number(finding.openedAt)));
  if (!due.length || now - first < BUNDLE) return [];
  return due.sort((a, b) => byHarm(a, b) || b.openedAt - a.openedAt);
}

/** "Seen 14 times, first on 25 December, 2:10 PM UTC." A server doesn't know the reader's time zone. */
function seenWords({ times, firstSeenAt, timesOpened }) {
  const count = times > 2 ? `Seen ${times.toLocaleString('en-US')} times` : times === 2 ? 'Seen twice' : 'Seen once';
  if (timesOpened > 1) return `It was closed and is open again. ${count}.`;
  return `${count}${times > 1 ? ', first' : ''} on ${plainText(`{time:${firstSeenAt.toISOString()}}`)} UTC.`;
}

const serviceUrl = (service) => `${appBaseUrl()}/projects/${service.projectId}/services/${service.id}`;
const settingsUrl = (service) => `${serviceUrl(service)}/settings#alerts`;

/** The same for email and Slack. */
function messageAbout(service, due) {
  const fresh = due.every((finding) => finding.timesOpened === 1) ? 'new ' : '';
  const high = due.every((finding) => finding.severity === 'high') ? 'high ' : '';
  return {
    service: service.name,
    headline: `${due.length} ${fresh}${high}finding${due.length === 1 ? '' : 's'}`,
    findings: due.slice(0, IN_ONE_MESSAGE).map((finding) => ({
      title: plainText(finding.title),
      seen: seenWords(finding),
      url: `${serviceUrl(service)}/findings/${finding.id}`,
    })),
    more: Math.max(0, due.length - IN_ONE_MESSAGE),
    listUrl: serviceUrl(service),
  };
}

function slackMessage({ service, headline, findings, more, listUrl }) {
  const one = ({ title, seen, url }) => `${slackText(title)}. ${seen} <${url}|See the fix>`;
  const name = slackName(service);
  if (findings.length === 1) return `${name}: ${one(findings[0])}`;
  return [
    `${name}: ${headline}`,
    ...findings.map((finding) => `• ${one(finding)}`),
    ...(more ? [`And ${more} more. <${listUrl}|Open the findings>`] : []),
  ].join('\n');
}

/** Emails left for alerts. All emails of today count, and alerts of the last 24 hours. */
async function emailsLeft(now) {
  const [today, alerts] = await Promise.all([
    prisma.dailyTotal.findUnique({ where: { day_event: { day: new Date(now.toISOString().slice(0, 10)), event: 'email' } } }),
    prisma.alertSent.count({ where: { kind: 'email', sentAt: { gt: new Date(now - DAY) } } }),
  ]);
  return EMAILS_A_DAY - Math.max(today?.count ?? 0, alerts);
}

let warnedOn = null;
/** Once a day, to the owner of this copy: alerts wait because the day's emails are used up. */
async function warnOwner(now) {
  const day = now.toISOString().slice(0, 10);
  if (warnedOn === day) return;
  warnedOn = day;
  console.warn(`Alert emails wait until tomorrow: ${EMAILS_A_DAY} emails were sent today`);
  const to = getAdminEmail();
  if (!to) return;
  await sendAlertNotice({
    to,
    title: 'API Glimpse: alert emails wait until tomorrow',
    message: `${EMAILS_A_DAY} emails were sent today. The rest is kept for sign-in codes. Alerts that wait go out when there is room again.`,
    url: `${appBaseUrl()}/admin`,
  }).catch((error) => console.error('Notice failed:', error.status ?? error.name));
}

const withService = {
  service: {
    select: {
      id: true, name: true, projectId: true, createdById: true, firstRequestAt: true,
      project: { select: { organizationId: true, organization: { select: { planSlug: true, slackAlerts: true } } } },
    },
  },
  user: { select: { id: true, email: true, emailVerifiedAt: true } },
};

/** Someone in the team who may read findings, or null. */
const reader = async (organizationId, userId) => {
  const member = await prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { customRole: { select: { permissions: true } } },
  });
  return member && membershipHasPermission(member, 'inventory.read') ? member : null;
};

/** Checked for every message, not only when it was switched on: people leave and plans change. */
async function mayGet(target) {
  const { project } = target.service;
  if (target.kind === 'slack') return resolveOrgSlackAlerts(project.organization);
  // An address nobody confirmed can be anyone's.
  return Boolean(isResendConfigured() && target.user?.emailVerifiedAt && (await reader(project.organizationId, target.userId)));
}

/** @returns {Promise<string|null>} null when it was sent, else what went wrong */
async function send(target, due) {
  const { service } = target;
  const message = messageAbout(service, due);
  if (target.kind === 'slack') {
    const address = unseal(target.address);
    return address ? sendToSlack(address, slackMessage(message)) : 'address';
  }
  const token = signId(OFF_LINK, target.id);
  try {
    await sendAlertEmail({
      to: target.user.email,
      ...message,
      why: service.createdById === target.userId
        ? `You get this because you connected ${service.name}.`
        : `You get this because you are in the team of ${service.name}.`,
      offUrl: `${appBaseUrl()}/alerts/off#${token}`,
      offApi: apiBaseUrl() && `${apiBaseUrl()}/alerts/off?token=${token}`,
      settingsUrl: settingsUrl(service),
    });
    return null;
  } catch (error) {
    // Not the message: it can hold the address of the person.
    return error.status ? String(error.status) : error.name === 'TimeoutError' ? 'timeout' : 'unreachable';
  }
}

async function noteSent(target, due, now) {
  const before = new Map(
    (await prisma.alertTold.findMany({ where: { targetId: target.id } })).map((row) => [row.findingId, row.at]),
  );
  await prisma.$transaction([
    prisma.alertSent.create({
      data: { serviceId: target.serviceId, targetId: target.id, kind: target.kind, sentAt: now, findingIds: due.map((f) => f.id) },
    }),
    ...due.map(({ id: findingId }) =>
      prisma.alertTold.upsert({
        where: { targetId_findingId: { targetId: target.id, findingId } },
        create: { targetId: target.id, findingId, at: now },
        update: { at: now, before: before.get(findingId) },
      }),
    ),
    prisma.alertTarget.updateMany({
      where: { id: target.id },
      data: { failures: 0, lastError: null, retryAt: null, busyUntil: null },
    }),
  ]);
  await countTotal('alert', now);
}

/** Try again after 10, 20, 40, … minutes. Slack stops after 5; email doesn't, its failures are ours. */
async function noteFailed(target, error, now) {
  const failures = target.failures + 1;
  const stop = target.kind === 'slack' && failures >= SLACK_TRIES;
  const wait = Math.min(10 * MINUTE * 2 ** (failures - 1), 6 * HOUR);
  await prisma.alertTarget.updateMany({
    where: { id: target.id },
    data: { failures, lastError: error, busyUntil: null, retryAt: new Date(Number(now) + wait), ...(stop ? { stoppedAt: now } : {}) },
  });
  console.warn(`Alert to ${target.kind} failed (${error}), ${failures} in a row`);
  if (stop) await tellSlackStopped(target, error);
}

/** One email, to those who get this service's alerts by email anyway. */
async function tellSlackStopped({ service }, error) {
  const others = await prisma.alertTarget.findMany({
    where: { serviceId: service.id, kind: 'email', on: true, stoppedAt: null },
    include: withService,
  });
  for (const other of others) {
    if (!(await mayGet(other)) || (await emailsLeft(new Date())) <= 0) continue;
    await sendAlertNotice({
      to: other.user.email,
      title: `${service.name}: alerts to Slack have stopped`,
      message: `${SLACK_TRIES} messages in a row didn’t arrive. ${slackProblem(error)} Your findings are not affected.`,
      url: settingsUrl(service),
    }).catch((failed) => console.error('Notice failed:', failed.status ?? failed.name));
  }
}

async function deliver(target, now) {
  if (!(await mayGet(target))) return;
  const [findings, told, sent] = await Promise.all([
    prisma.finding.findMany({ where: { serviceId: target.serviceId } }),
    prisma.alertTold.findMany({ where: { targetId: target.id } }),
    prisma.alertSent.findMany({ where: { targetId: target.id, sentAt: { gt: new Date(now - DAY) } }, select: { sentAt: true } }),
  ]);
  const { firstRequestAt } = target.service;
  const due = dueFindings({ since: target.since, firstRequestAt, findings, told, sent: sent.map((s) => s.sentAt) }, now);
  if (!due.length) {
    if (target.lastError === 'held') await prisma.alertTarget.updateMany({ where: { id: target.id }, data: { lastError: null } });
    return;
  }

  if (target.kind === 'email' && (await emailsLeft(now)) <= 0) {
    await prisma.alertTarget.updateMany({ where: { id: target.id }, data: { lastError: 'held' } });
    await warnOwner(now);
    return;
  }
  // Two copies of the server run for a moment during an update: only one gets past this.
  const { count } = await prisma.alertTarget.updateMany({
    where: { id: target.id, on: true, stoppedAt: null, OR: [{ busyUntil: null }, { busyUntil: { lt: now } }] },
    data: { busyUntil: new Date(Number(now) + 2 * MINUTE) },
  });
  if (!count) return;
  const error = await send(target, due);
  await (error ? noteFailed(target, error, now) : noteSent(target, due, now));
}

let running = false;
/** Everything that is due now. */
export async function sendDueAlerts(now = new Date()) {
  if (running) return;
  running = true;
  try {
    await reopenExpired(null, now);
    const targets = await prisma.alertTarget.findMany({
      where: {
        on: true,
        stoppedAt: null,
        AND: [
          { OR: [{ retryAt: null }, { retryAt: { lte: now } }] },
          { OR: [{ busyUntil: null }, { busyUntil: { lt: now } }] },
          { OR: [{ lastError: 'held' }, { service: { findings: { some: { status: 'open', severity: { in: ['high', 'medium'] } } } } }] },
        ],
      },
      orderBy: { createdAt: 'asc' },
      include: withService,
    });
    const one = (target) =>
      deliver(target, now).catch((error) => console.error(`Alert for ${target.id} failed:`, error.code ?? error.name));
    const slack = targets.filter((t) => t.kind === 'slack');
    await Promise.all([
      // One by one: they share the day's limit, and Resend takes two a second.
      (async () => {
        for (const target of targets.filter((t) => t.kind === 'email')) await one(target);
      })(),
      // A few at a time, so one slow answer doesn't hold up the rest.
      ...[0, 1, 2, 3].map(async () => {
        for (let target = slack.shift(); target; target = slack.shift()) await one(target);
      }),
    ]);
  } finally {
    running = false;
  }
}

export function startAlerts() {
  const timer = setInterval(() => {
    sendDueAlerts().catch((error) => console.error('Alerts failed:', error.code ?? error.name));
  }, MINUTE);
  timer.unref();
}

// ---------------------------------------------------------------------------------------------
// The settings card, and the off link

const slackId = (serviceId) => `slack:${serviceId}`;

/** Switched on now: only what is new from now on, or in the first hour, what is open after that hour. */
const sinceNow = (service, now = new Date()) =>
  !service.firstRequestAt || now - service.firstRequestAt < QUIET_START ? service.createdAt : now;

/** In words, for the card and the banner on the findings page; null when all is well. */
function targetNote(target) {
  if (!target?.on) return null;
  if (target.kind === 'slack') {
    if (target.stoppedAt) return `Alerts to Slack have stopped: ${SLACK_TRIES} messages in a row didn’t arrive. ${slackProblem(target.lastError)}`;
    return target.failures ? `The last alert didn’t reach Slack. We try again by ourselves. ${slackProblem(target.lastError)}` : null;
  }
  if (target.lastError === 'held') return 'We have sent all the emails we can for today. Your alert goes out when there is room again.';
  return target.failures ? 'The last alert email couldn’t be sent. That is our mistake, and we try again.' : null;
}

/** What someone in the team sees of the alerts of a service. A Slack address is a secret: only its end, only to managers. */
export async function alertSettings(service, membership) {
  const { organizationId } = service.project;
  const canManage = membershipHasPermission(membership, 'service.manage');
  const [targets, members, organization] = await Promise.all([
    prisma.alertTarget.findMany({ where: { serviceId: service.id } }),
    prisma.membership.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
      include: {
        customRole: { select: { permissions: true } },
        user: { select: { email: true, displayName: true, emailVerifiedAt: true } },
      },
    }),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { planSlug: true, slackAlerts: true } }),
  ]);
  const slack = targets.find((t) => t.kind === 'slack');
  return {
    canManage,
    email: {
      possible: isResendConfigured(),
      people: members
        .filter((m) => membershipHasPermission(m, 'inventory.read'))
        .map(({ userId, user }) => {
          const target = targets.find((t) => t.kind === 'email' && t.userId === userId);
          return {
            userId,
            name: user.displayName || user.email,
            email: user.email,
            me: userId === membership.userId,
            on: Boolean(target?.on),
            confirmed: Boolean(user.emailVerifiedAt),
            /** Their own choice: nobody else switches it on again. */
            stopped: Boolean(target?.stoppedAt),
            note: targetNote(target),
          };
        }),
    },
    slack: {
      inPlan: await resolveOrgSlackAlerts(organization),
      saved: slack ? { ...(canManage ? { hint: slack.hint } : {}), on: slack.on && !slack.stoppedAt, note: targetNote(slack) } : null,
    },
  };
}

/** For the banner on the findings page: what keeps this person or the team from hearing about something new. */
export async function alertNotes(service, membership) {
  const { email, slack } = await alertSettings(service, membership);
  const mine = email.people.find((p) => p.me);
  return [
    slack.inPlan ? slack.saved?.note : null,
    email.possible ? mine?.note : null,
    email.possible && mine?.on && !mine.confirmed ? 'Confirm your email address, and we tell you when something new is open.' : null,
  ].filter(Boolean);
}

/** Someone switches their own emails, or a manager switches a colleague's. */
export async function setEmailAlerts(service, membership, userId, on) {
  const mine = userId === membership.userId;
  if (!mine && !membershipHasPermission(membership, 'service.manage')) throw problem(403, 'Insufficient permissions');
  if (!(await reader(service.project.organizationId, userId))) throw problem(404, 'Not in this team');
  const where = { serviceId_kind_userId: { serviceId: service.id, kind: 'email', userId } };
  const known = await prisma.alertTarget.findUnique({ where });
  if (on && !mine && known?.stoppedAt) {
    throw problem(409, 'They switched these emails off themselves. Only they can switch them on again.');
  }
  await switchEmail(known, { service, userId, on, byThemselves: mine });
}

async function switchEmail(known, { service, userId, on, byThemselves }) {
  if (known ? known.on === on && !(byThemselves && !on && !known.stoppedAt) : !on && !byThemselves) return;
  const data = on
    ? { on: true, stoppedAt: null, since: sinceNow(service), failures: 0, lastError: null, retryAt: null }
    : { on: false, stoppedAt: byThemselves ? new Date() : null };
  await prisma.alertTarget.upsert({
    where: { serviceId_kind_userId: { serviceId: service.id, kind: 'email', userId } },
    create: { serviceId: service.id, kind: 'email', userId, ...data },
    update: data,
  });
}

/**
 * The link in the email, without signing in: this person, this service, nothing else.
 * @returns {Promise<{ service: string, on: boolean }>}
 */
export async function emailAlertsByLink(token, on) {
  const id = signedId(OFF_LINK, token);
  const target = id && (await prisma.alertTarget.findUnique({ where: { id }, include: { service: { include: { project: true } } } }));
  if (!target || target.kind !== 'email') throw problem(404, 'This link no longer works. You get no more emails from it.');
  const { service, userId } = target;
  if (on && !(await reader(service.project.organizationId, userId))) throw problem(404, 'You are no longer in this team.');
  await switchEmail(target, { service, userId, on, byThemselves: true });
  return { service: service.name, on };
}

const inPlan = async (service) =>
  resolveOrgSlackAlerts(
    await prisma.organization.findUnique({
      where: { id: service.project.organizationId },
      select: { planSlug: true, slackAlerts: true },
    }),
  );

/** Save an address, or switch the saved one off and on. */
export async function setSlackAlerts(service, { address, on }) {
  const id = slackId(service.id);
  if (address === undefined) {
    // Off always works, whatever the plan.
    if (on && !(await inPlan(service))) throw problem(403, 'Your plan has no alerts in Slack.');
    const known = await prisma.alertTarget.findUnique({ where: { id } });
    if (!known) throw problem(404, 'Paste an address first');
    if (Boolean(on) === (known.on && !known.stoppedAt)) return;
    await prisma.alertTarget.update({
      where: { id },
      data: on
        ? { on: true, stoppedAt: null, failures: 0, lastError: null, retryAt: null, since: sinceNow(service) }
        : { on: false },
    });
    return;
  }
  if (!(await inPlan(service))) throw problem(403, 'Your plan has no alerts in Slack.');
  const parsed = parseSlackAddress(address);
  if (parsed.error) throw problem(400, parsed.error);
  const data = {
    address: seal(parsed.address), hint: parsed.address.slice(-4),
    on: true, stoppedAt: null, failures: 0, lastError: null, retryAt: null,
  };
  await prisma.alertTarget.upsert({
    where: { id },
    create: { id, serviceId: service.id, kind: 'slack', since: sinceNow(service), ...data },
    update: data, // what the old address missed goes to the new one
  });
}

export const removeSlack = (service) => prisma.alertTarget.deleteMany({ where: { id: slackId(service.id) } });

/** @returns {Promise<string|null>} null when it arrived, else why not */
export async function testSlack(service) {
  if (!(await inPlan(service))) throw problem(403, 'Your plan has no alerts in Slack.');
  const target = await prisma.alertTarget.findUnique({ where: { id: slackId(service.id) } });
  if (!target) throw problem(404, 'Paste an address first');
  const address = unseal(target.address);
  const error = address
    ? await sendToSlack(address, `${slackName(service.name)}: this is a test from API Glimpse. New high findings will show up here. <${settingsUrl(service)}|Change alerts>`)
    : 'address';
  if (error) return slackProblem(error);
  // It works again: whatever stopped it is over. What is still open goes out with the next message.
  if (target.failures) {
    await prisma.alertTarget.update({ where: { id: target.id }, data: { failures: 0, lastError: null, retryAt: null, stoppedAt: null } });
  }
  return null;
}
