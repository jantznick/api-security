/**
 * Following up on people who wrote to us: the Leads tab of /admin. One person per email address.
 * Only the contact form makes a person; signing up doesn't (the Privacy page promises that).
 */
import prisma from './prisma.js';
import { appBaseUrl } from './appUrl.js';
import { toCsv } from './csv.js';
import { line, text } from './plainText.js';

export const STATUSES = ['new', 'contacted', 'call_booked', 'trial', 'won', 'lost'];
const MAX_TEXT = 5000;
const MAX_LINE = 300;
/** Notes from agents per person, so a loop can't fill the page. */
export const MAX_PREPARED = 20;

export const personUrl = (id) => `${appBaseUrl()}/admin/leads/${id}`;

const day = (date) => date?.toISOString().slice(0, 10) ?? null;
const problem = (error, status = 400) => Object.assign(new Error(error), { status });

/** A real calendar day as YYYY-MM-DD, or null. */
export function parseDay(value) {
  if (!/^20\d\d-\d\d-\d\d$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && day(date) === value ? date : null;
}

/** What to change, from the request. Throws what the person at the screen has to fix. */
export function parseChange(body = {}) {
  const data = {};
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) throw problem('Unknown status');
    data.status = body.status;
    data.lostReason = body.status === 'lost' ? line(body.lostReason) : null;
    if (body.status === 'lost' && !data.lostReason) throw problem('Say why it was lost');
    if (data.lostReason?.length > MAX_LINE) throw problem('The reason is too long');
  }
  if (body.nextStep !== undefined) {
    data.nextStep = line(body.nextStep) || null;
    data.nextStepOn = data.nextStep ? parseDay(line(body.nextStepOn)) : null;
    if (data.nextStep?.length > MAX_LINE) throw problem('The next step is too long');
    if (data.nextStep && !data.nextStepOn) throw problem('A next step needs a date');
  }
  if (!Object.keys(data).length) throw problem('Nothing to change');
  return data;
}

function parseNote(value) {
  const note = text(value);
  if (!note) throw problem('The note is empty');
  if (note.length > MAX_TEXT) throw problem('The note is too long');
  return note;
}

/** overdue | today | null */
export const dueState = (nextStepOn, today) =>
  !nextStepOn || nextStepOn > today ? null : nextStepOn < today ? 'overdue' : 'today';

/** Overdue first (longest ago on top), then today, then new, then the rest by newest message; won and lost last. */
export function sortPeople(people) {
  const group = (p) => {
    if (p.due) return p.due === 'overdue' ? 0 : 1;
    if (p.status === 'new') return 2;
    return ['won', 'lost'].includes(p.status) ? 4 : 3;
  };
  return [...people].sort(
    (a, b) =>
      group(a) - group(b) ||
      (group(a) === 0 && a.nextStepOn.localeCompare(b.nextStepOn)) ||
      new Date(b.lastMessageAt) - new Date(a.lastMessageAt),
  );
}

const personOut = (p) => ({
  id: p.id,
  email: p.email,
  name: p.name,
  company: p.company,
  status: p.status,
  lostReason: p.lostReason,
  nextStep: p.nextStep,
  nextStepOn: day(p.nextStepOn),
  lastMessageAt: p.lastMessageAt,
  createdAt: p.createdAt,
});

/** `today` is the day it is for the person looking, the server runs on UTC. */
export async function listPeople({ status, today, limit = 500 } = {}) {
  const on = parseDay(String(today || '')) ? today : day(new Date());
  const open = { OR: [{ status: 'new' }, { nextStepOn: { lte: parseDay(on) } }] };
  const [people, groups, waiting] = await Promise.all([
    prisma.leadPerson.findMany({
      where: STATUSES.includes(status) ? { status } : {},
      // With a date first, so nothing due falls off a long list.
      orderBy: [{ nextStepOn: { sort: 'asc', nulls: 'last' } }, { lastMessageAt: 'desc' }],
      take: limit,
      include: {
        messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { message: true, planSlug: true } },
        _count: { select: { messages: true } },
      },
    }),
    prisma.leadPerson.groupBy({ by: ['status'], _count: true }),
    prisma.leadPerson.count({ where: open }),
  ]);
  const counts = Object.fromEntries(STATUSES.map((s) => [s, groups.find((g) => g.status === s)?._count ?? 0]));
  return {
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    counts,
    /** New, or with a next step that is due: what the number on the tab says. */
    waiting,
    people: sortPeople(
      people.map((p) => ({
        ...personOut(p),
        due: dueState(day(p.nextStepOn), on),
        planSlug: p.messages[0]?.planSlug ?? null,
        lastMessage: p.messages[0]?.message?.slice(0, 200) ?? null,
        messageCount: p._count.messages,
      })),
    ),
  };
}

export async function getPerson(id) {
  const p = await prisma.leadPerson.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'desc' } }, notes: { orderBy: { createdAt: 'desc' } } },
  });
  if (!p) throw problem('Not found', 404);
  const account = await prisma.user.findUnique({ where: { email: p.email }, select: { id: true, createdAt: true } });
  return {
    ...personOut(p),
    messages: p.messages.map((m) => ({
      id: m.id,
      name: m.name,
      company: m.company,
      message: m.message,
      planSlug: m.planSlug,
      source: m.source,
      createdAt: m.createdAt,
      /** Sent from the account with this address. Otherwise nobody checked that it is theirs. */
      signedIn: Boolean(account && m.userId === account.id),
    })),
    notes: p.notes.map(({ personId, ...note }) => note),
    account: account && { since: account.createdAt },
  };
}

export async function updatePerson(id, body) {
  const data = parseChange(body);
  const { count } = await prisma.leadPerson.updateMany({ where: { id }, data });
  if (!count) throw problem('Not found', 404);
  return getPerson(id);
}

export async function addNote(personId, { text: typed, author, prepared = false }) {
  const note = parseNote(typed);
  if (!(await prisma.leadPerson.count({ where: { id: personId } }))) throw problem('Not found', 404);
  if (prepared && (await prisma.leadNote.count({ where: { personId, prepared: true } })) >= MAX_PREPARED) {
    throw problem(`There are already ${MAX_PREPARED} prepared notes`, 409);
  }
  return prisma.leadNote.create({
    data: { personId, author, prepared, text: note },
    select: { id: true, author: true, prepared: true, text: true, createdAt: true },
  });
}

export async function deleteNote(personId, id) {
  const { count } = await prisma.leadNote.deleteMany({ where: { id, personId } });
  if (!count) throw problem('Not found', 404);
}

/** Everything we have about someone because they wrote to us. Their account, if any, is not touched. */
export async function deletePerson(id) {
  const person = await prisma.leadPerson.findUnique({ where: { id }, select: { email: true } });
  if (!person) throw problem('Not found', 404);
  await prisma.$transaction([
    // By address too: a message saved by an older version has no person yet.
    prisma.contactLead.deleteMany({ where: { OR: [{ personId: id }, { email: { equals: person.email, mode: 'insensitive' } }] } }),
    prisma.leadPerson.delete({ where: { id } }), // the notes go with it
  ]);
}

export async function exportPeople() {
  const people = await prisma.leadPerson.findMany({
    orderBy: { createdAt: 'asc' },
    include: { messages: { orderBy: { createdAt: 'asc' } }, notes: { orderBy: { createdAt: 'asc' } } },
  });
  return toCsv([
    ['Email', 'Name', 'Company', 'Status', 'Lost because', 'Next step', 'Next step on', 'First wrote', 'Last wrote', 'Plan', 'Messages', 'Notes'],
    ...people.map((p) => [
      p.email,
      p.name,
      p.company,
      p.status.replace('_', ' '),
      p.lostReason,
      p.nextStep,
      day(p.nextStepOn),
      day(p.createdAt),
      day(p.lastMessageAt),
      [...new Set(p.messages.map((m) => m.planSlug).filter(Boolean))].join(' '),
      p.messages.map((m) => `${day(m.createdAt)}: ${m.message ?? '(empty)'}`).join(' | '),
      p.notes.map((n) => `${day(n.createdAt)} ${n.author}: ${n.text}`).join(' | '),
    ]),
  ]);
}

/** On start: gives messages from before this page, or saved by an older version, their person. */
export async function linkMessages() {
  await prisma.$transaction([
    prisma.$executeRaw`
      INSERT INTO "LeadPerson" (id, email, name, company, "lastMessageAt", "createdAt")
      SELECT DISTINCT ON (lower(email)) gen_random_uuid()::text, lower(email), name, company,
             max("createdAt") OVER (PARTITION BY lower(email)), "createdAt"
      FROM "ContactLead" WHERE "personId" IS NULL
      ORDER BY lower(email), "createdAt"
      ON CONFLICT (email) DO UPDATE SET "lastMessageAt" = greatest("LeadPerson"."lastMessageAt", excluded."lastMessageAt")`,
    prisma.$executeRaw`
      UPDATE "ContactLead" m SET "personId" = p.id FROM "LeadPerson" p
      WHERE m."personId" IS NULL AND p.email = lower(m.email)`,
  ]);
}
