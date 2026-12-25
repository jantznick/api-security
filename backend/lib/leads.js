/**
 * What comes in through the contact form. It is saved under the person who wrote (lib/crm.js), and
 * the owner gets an email at once: LEADS_NOTIFY_EMAIL, or else ADMIN_EMAIL. The company's own tools
 * read it from /api/company; this app never calls them.
 *
 * Everything here was typed by a stranger, under an address nobody has checked.
 */
import prisma from './prisma.js';
import { getAdminEmail } from './admin.js';
import { personUrl } from './crm.js';
import { line, text } from './plainText.js';
import { sendLeadEmail } from '../services/email/resend.js';

/** What a browser takes as an address. No commas or brackets, so it can't be read as two addresses. */
const EMAIL = /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d-]+(\.[a-z\d-]+)+$/i;
const LINK = /https?:\/\/|www\./i;
const SOURCES = ['billing', 'marketing', 'contact', 'landing', 'other'];
/** Nobody types a name, email and message this fast. */
const MIN_FILL_MS = 2000;

/** Resend's free plan sends 100 emails a day, and sign-in codes need them more. */
export const EMAILS_A_DAY = 30;

/** Returns { lead }, { error } for the person to fix, or { spam: true }. */
export function parseLead(body = {}) {
  // Hidden from people by the form; bots that fill every field fill this too.
  if (line(body.website)) return { spam: true };

  const name = line(body.name);
  const email = line(body.email).toLowerCase();
  const company = line(body.company) || null;
  const message = text(body.message) || null;
  const planSlug = line(body.planSlug).toLowerCase().slice(0, 60) || null;
  const source = line(body.source).toLowerCase() || 'billing';

  if (!name || name.length > 200) return { error: 'Name is required' };
  if (!EMAIL.test(email) || email.length > 320) return { error: 'A valid email is required' };
  if (company && company.length > 200) return { error: 'Company is too long' };
  if (message && message.length > 5000) return { error: 'Message is too long' };
  if (LINK.test(name) || LINK.test(company || '')) {
    return { error: 'Please leave links out of the name and company' };
  }
  if ((message?.match(/https?:\/\//gi) || []).length > 3) {
    return { error: 'Please keep it to three links or fewer' };
  }
  if (body.elapsedMs !== undefined && !(Number(body.elapsedMs) >= MIN_FILL_MS)) {
    return { error: 'That was quick. Please press Send again.' };
  }
  return {
    lead: { name, email, company, message, planSlug, source: SOURCES.includes(source) ? source : 'other' },
  };
}

/** Save it, unless the same person sent the same thing in the last day (double click, retry). */
export async function saveLead(lead) {
  const select = { id: true, createdAt: true };
  const dayAgo = new Date(Date.now() - 24 * 60 * 60_000);
  const same = await prisma.contactLead.findFirst({
    where: { email: lead.email, message: lead.message, createdAt: { gt: dayAgo } },
    select,
  });
  if (same) return same;

  const now = new Date();
  // The name stays as it was first given: anyone can write under someone else's address.
  const person = await prisma.leadPerson.upsert({
    where: { email: lead.email },
    create: { email: lead.email, name: lead.name, company: lead.company, lastMessageAt: now },
    update: { lastMessageAt: now },
  });
  if (person.status === 'lost') {
    await prisma.leadPerson.update({
      where: { id: person.id },
      data: {
        status: 'new',
        lostReason: null,
        notes: { create: { author: 'API Glimpse', text: `Wrote again. Was lost: ${person.lostReason}` } },
      },
    });
  }
  const saved = await prisma.contactLead.create({ data: { ...lead, personId: person.id }, select });
  notify(lead, person.id, dayAgo).catch((err) => {
    console.error('Lead email failed (the message is saved):', err.message);
  });
  return saved;
}

async function notify(lead, personId, dayAgo) {
  const to = process.env.LEADS_NOTIFY_EMAIL?.trim() || getAdminEmail();
  if (!to) return;
  const today = await prisma.contactLead.count({ where: { createdAt: { gt: dayAgo } } });
  if (today > EMAILS_A_DAY) {
    console.warn('Lead email not sent: the limit for a day is reached (the message is saved)');
    return;
  }
  const sent = await sendLeadEmail({ to, lead, url: personUrl(personId), last: today === EMAILS_A_DAY });
  if (sent.skipped) console.warn('Lead email not sent: no email provider (the message is saved)');
}
