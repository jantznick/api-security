/**
 * Read-only API for the company's own tools (lead alerts, weekly numbers). They call in from
 * outside with COMPANY_API_TOKEN; the app never calls them. Without the variable it is a 404.
 */
import crypto from 'crypto';
import express from 'express';
import prisma from '../lib/prisma.js';
import { funnelReport } from '../lib/funnel.js';
import { rateLimit } from '../lib/rateLimit.js';

const router = express.Router();

export function companyTokenOk(header, token) {
  if (!token || token.length < 32) return false;
  const a = crypto.createHash('sha256').update(String(header || '')).digest();
  const b = crypto.createHash('sha256').update(`Bearer ${token}`).digest();
  return crypto.timingSafeEqual(a, b);
}

router.use(rateLimit({ name: 'company', windowMs: 60_000, max: 30 }), (req, res, next) => {
  if (req.method === 'GET' && companyTokenOk(req.get('authorization'), process.env.COMPANY_API_TOKEN?.trim())) {
    res.set('Cache-Control', 'no-store');
    next();
    return;
  }
  res.status(404).json({ error: 'Not found' });
});

/** GET /api/company/leads?since=ISO — oldest first, from `since` on (inclusive). */
router.get('/leads', async (req, res) => {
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
      planSlug: true, source: true, createdAt: true,
    },
  });
  res.json({ leads });
});

/** GET /api/company/funnel?days=30 */
router.get('/funnel', async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  res.json(await funnelReport(days));
});

export default router;
