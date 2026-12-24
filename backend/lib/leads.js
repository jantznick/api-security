/**
 * Contact-form leads. The company side reads them from GET /api/company/leads (it asks this
 * app; this app never calls it). LEADS_NOTIFY_EMAIL also sends each one by email at once.
 */
import prisma from './prisma.js';
import { sendLeadEmail } from '../services/email/resend.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK = /https?:\/\/|www\./i;
const SOURCES = ['billing', 'marketing', 'contact', 'landing', 'other'];
/** Nobody types a name, email and message this fast. */
const MIN_FILL_MS = 2000;

const line = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
const text = (v) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim();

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
  const same = await prisma.contactLead.findFirst({
    where: {
      email: lead.email,
      message: lead.message,
      createdAt: { gt: new Date(Date.now() - 24 * 60 * 60_000) },
    },
    select,
  });
  if (same) return same;

  const saved = await prisma.contactLead.create({ data: lead, select });
  const to = process.env.LEADS_NOTIFY_EMAIL?.trim();
  if (to) {
    sendLeadEmail({ to, lead }).catch((err) => {
      console.error('Lead email failed (the lead is saved):', err.message);
    });
  }
  return saved;
}
