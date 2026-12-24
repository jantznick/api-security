import express from 'express';
import { countFunnel, funnelEnabled } from '../lib/funnel.js';
import { rateLimit } from '../lib/rateLimit.js';

const router = express.Router();
const limit = rateLimit({ name: 'funnel', windowMs: 60_000, max: 30 });

/** POST /api/funnel { event, page, source?, campaign? } — adds one to a daily total. */
router.post('/', limit, async (req, res) => {
  if (funnelEnabled()) {
    await countFunnel(req.body).catch((err) => console.error('Funnel count failed:', err.message));
  }
  res.status(204).end();
});

export default router;
