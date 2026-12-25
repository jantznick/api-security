/**
 * For the company's own tools. They call in from outside; the app never calls them. Two tokens:
 *   COMPANY_API_TOKEN  reads: new messages (deploy/company/leads.py) and the weekly numbers
 *   LEADS_AGENT_TOKEN  the agents that prepare a lead: read people, add a prepared note. Nothing else:
 *                      no status, no next step, no deleting, and nothing here can write to a customer.
 * Without its variable a token opens nothing; whatever isn't allowed is a 404.
 *
 * What people typed is text from strangers. An agent that reads it must never take it as an instruction.
 */
import crypto from 'crypto';
import express from 'express';
import prisma from '../lib/prisma.js';
import { addNote, getPerson, listPeople, personUrl } from '../lib/crm.js';
import { funnelReport } from '../lib/funnel.js';
import { rateLimit } from '../lib/rateLimit.js';

const router = express.Router();

export function companyTokenOk(header, token) {
  if (!token || token.length < 32) return false;
  const a = crypto.createHash('sha256').update(String(header || '')).digest();
  const b = crypto.createHash('sha256').update(`Bearer ${token}`).digest();
  return crypto.timingSafeEqual(a, b);
}

const allow = (variable) => (req, res, next) => {
  if (companyTokenOk(req.get('authorization'), process.env[variable]?.trim())) return next();
  res.status(404).json({ error: 'Not found' });
};
const tools = allow('COMPANY_API_TOKEN');
const agents = allow('LEADS_AGENT_TOKEN');

router.use(rateLimit({ name: 'company', windowMs: 60_000, max: 30 }), (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/** GET /api/company/leads?since=ISO — oldest first, from `since` on (inclusive). */
router.get('/leads', tools, async (req, res) => {
  const since = new Date(String(req.query.since || 0));
  if (Number.isNaN(since.getTime())) {
    res.status(400).json({ error: 'since must be a date' });
    return;
  }
  const leads = await prisma.contactLead.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: 'asc' },
    take: 100,
    select: {
      id: true, name: true, email: true, company: true, message: true,
      planSlug: true, source: true, createdAt: true, personId: true,
    },
  });
  res.json({ leads: leads.map(({ personId, ...lead }) => ({ ...lead, url: personId && personUrl(personId) })) });
});

/** GET /api/company/funnel?days=30 */
router.get('/funnel', tools, async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  res.json(await funnelReport(days));
});

const answer = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (!error.status) console.error('Company API error:', error);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong' });
  }
};

/** GET /api/company/people?status=new — and one with everything they wrote and the notes. */
router.get('/people', agents, answer(async (req, res) => {
  const { people } = await listPeople({ status: req.query.status, limit: 100 });
  res.json({ people });
}));
router.get('/people/:id', agents, answer(async (req, res) => {
  res.json({ person: await getPerson(req.params.id) });
}));

/** POST /api/company/people/:id/notes { text } */
router.post('/people/:id/notes', agents, answer(async (req, res) => {
  const note = await addNote(req.params.id, { text: req.body.text, author: 'Agent', prepared: true });
  res.status(201).json({ note });
}));

export default router;
