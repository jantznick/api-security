/**
 * Alerts of one service, mounted at .../services/:serviceId/alerts, and the off link of the emails,
 * mounted at /api/alerts (no sign-in). See lib/alerts.js.
 */
import express from 'express';
import { serviceFor } from '../lib/access.js';
import { alertSettings, emailAlertsByLink, removeSlack, setEmailAlerts, setSlackAlerts, testSlack } from '../lib/alerts.js';
import { rateLimit } from '../lib/rateLimit.js';

const answer = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (!error.status) console.error('Alerts error:', error.code ?? error.name);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong' });
  }
};

export const serviceAlertRoutes = express.Router({ mergeParams: true });

/** Loads the service, runs the change and answers with the settings as they are then. */
const change = (permission, handler) =>
  answer(async (req, res) => {
    const found = await serviceFor(req, res, permission);
    if (!found) return;
    const extra = await handler(found, req);
    res.json({ alerts: await alertSettings(found.service, found.membership), ...extra });
  });

serviceAlertRoutes.get('/', change('inventory.read', () => {}));

/** { userId, on } */
serviceAlertRoutes.put('/email', change('inventory.read', ({ service, membership }, { body }) =>
  setEmailAlerts(service, membership, String(body.userId || membership.userId), body.on === true)));

/** { address } saves one, { on } switches the saved one */
serviceAlertRoutes.put('/slack', change('service.manage', ({ service }, { body }) =>
  setSlackAlerts(service, body.address === undefined ? { on: body.on === true } : { address: body.address })));

serviceAlertRoutes.delete('/slack', change('service.manage', async ({ service }) => {
  await removeSlack(service);
}));

const limitTests = rateLimit({ name: 'slack-test', windowMs: 10 * 60_000, max: 10 });
serviceAlertRoutes.post('/slack/test', limitTests, change('service.manage', async ({ service }) => {
  const problem = await testSlack(service);
  return { ok: !problem, message: problem ?? 'Sent. Check your channel.' };
}));

const router = express.Router();
const limitLink = rateLimit({ name: 'alerts-off', windowMs: 15 * 60_000, max: 60 });

/**
 * POST /api/alerts/off { token, on? } — from our page, or ?token= from the mail program itself
 * (RFC 8058). Only POST: programs that check links open them, and that must not switch anything off.
 */
router.post('/off', limitLink, answer(async (req, res) => {
  res.json(await emailAlertsByLink(req.body.token ?? req.query.token, req.body.on === true));
}));

export default router;
