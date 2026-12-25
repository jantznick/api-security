import express from 'express';
import prisma from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/admin.js';
import { applyPlanToUser, ensureDefaultPlans, getPlanBySlug, listPlans } from '../lib/plans.js';
import { getAdminOverview, listAdminUsers } from '../lib/adminMetrics.js';
import {
  adminDeleteUser,
  adminRemoveMembership,
  adminUpdateMembership,
  getAdminUser,
} from '../lib/adminUsers.js';
import { addNote, deleteNote, deletePerson, exportPeople, getPerson, listPeople, updatePerson } from '../lib/crm.js';

const router = express.Router();

router.use(requireAuth, requireAdmin);

function serializePlan(plan) {
  return {
    id: plan.id,
    slug: plan.slug,
    name: plan.name,
    description: plan.description ?? null,
    endpointLimit: plan.endpointLimit,
    seatLimit: plan.seatLimit ?? null,
    slackAlerts: plan.slackAlerts,
    priceCentsMonthly: plan.priceCentsMonthly,
    stripePriceId: plan.stripePriceId,
    contactSales: Boolean(plan.contactSales),
    contactUrl: plan.contactUrl ?? null,
    active: plan.active,
    sortOrder: plan.sortOrder,
    updatedAt: plan.updatedAt,
  };
}

/** GET /api/admin/overview — SaaS owner KPIs, usage, revenue, recent users */
router.get('/overview', async (_req, res) => {
  try {
    const overview = await getAdminOverview();
    res.json(overview);
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Failed to load admin overview' });
  }
});

/** GET /api/admin/users — paginated user directory (?q=&plan=&limit=&offset=) */
router.get('/users', async (req, res) => {
  try {
    const result = await listAdminUsers({
      limit: req.query.limit,
      offset: req.query.offset,
      q: req.query.q,
      plan: req.query.plan,
    });
    res.json(result);
  } catch (error) {
    console.error('Admin list users error:', error);
    res.status(500).json({ error: 'Failed to list users' });
  }
});

/** GET /api/admin/users/:id — user detail + org memberships */
router.get('/users/:id', async (req, res) => {
  try {
    const userId = String(req.params.id || '').trim();
    const detail = await getAdminUser(userId);
    if (!detail) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: detail });
  } catch (error) {
    console.error('Admin get user error:', error);
    res.status(500).json({ error: 'Failed to load user' });
  }
});

/**
 * PATCH /api/admin/users/:id/memberships/:orgId
 * Body: { role } or { customRoleId }
 */
router.patch('/users/:id/memberships/:orgId', async (req, res) => {
  try {
    const userId = String(req.params.id || '').trim();
    const orgId = String(req.params.orgId || '').trim();
    const org = await adminUpdateMembership(userId, orgId, req.body || {});
    res.json({ org });
  } catch (error) {
    console.error('Admin update membership error:', error);
    const status = error.status || 500;
    res.status(status).json({
      error: error.message || 'Failed to update membership',
    });
  }
});

/** DELETE /api/admin/users/:id/memberships/:orgId — remove from team org */
router.delete('/users/:id/memberships/:orgId', async (req, res) => {
  try {
    const userId = String(req.params.id || '').trim();
    const orgId = String(req.params.orgId || '').trim();
    const result = await adminRemoveMembership(userId, orgId);
    res.json(result);
  } catch (error) {
    console.error('Admin remove membership error:', error);
    const status = error.status || 500;
    res.status(status).json({
      error: error.message || 'Failed to remove membership',
    });
  }
});

/** DELETE /api/admin/users/:id — delete account (safe guards for last owner / admin) */
router.delete('/users/:id', async (req, res) => {
  try {
    const userId = String(req.params.id || '').trim();
    const result = await adminDeleteUser(userId, {
      actorUserId: req.session.userId,
      actorEmail: req.adminUser?.email,
    });
    res.json(result);
  } catch (error) {
    console.error('Admin delete user error:', error);
    const status = error.status || 500;
    res.status(status).json({
      error: error.message || 'Failed to delete user',
      blockingOrgs: error.blockingOrgs || undefined,
    });
  }
});

/**
 * PUT /api/admin/users/:id/plan
 * Body: { planSlug }
 * Manually assign a plan (e.g. Enterprise after a sales conversation). Syncs project limits.
 */
router.put('/users/:id/plan', async (req, res) => {
  try {
    const userId = String(req.params.id || '').trim();
    const planSlug = String(req.body?.planSlug || '')
      .trim()
      .toLowerCase();
    if (!userId || !planSlug) {
      res.status(400).json({ error: 'user id and planSlug are required' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const known = await prisma.plan.findUnique({ where: { slug: planSlug } });
    if (!known && !['free', 'pro'].includes(planSlug)) {
      res.status(400).json({ error: `Unknown plan slug: ${planSlug}` });
      return;
    }

    const result = await applyPlanToUser(userId, planSlug);
    const plan = known || (await getPlanBySlug(planSlug));
    res.json({
      userId,
      email: user.email,
      planSlug: result.planSlug,
      endpointLimit: result.endpointLimit,
      seatLimit: result.seatLimit,
      organizationIds: result.organizationIds,
      plan: serializePlan(plan),
    });
  } catch (error) {
    console.error('Admin assign plan error:', error);
    res.status(500).json({ error: 'Failed to assign plan' });
  }
});

/** People who wrote to us through the contact form (lib/crm.js). */
const lead = (handler) => async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    await handler(req, res);
  } catch (error) {
    if (!error.status) console.error('Admin leads error:', error);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong' });
  }
};

/** GET /api/admin/leads?status=&today=YYYY-MM-DD */
router.get('/leads', lead(async (req, res) => {
  res.json(await listPeople({ status: req.query.status, today: req.query.today }));
}));

router.get('/leads.csv', lead(async (_req, res) => {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="api-glimpse-leads.csv"');
  res.send(await exportPeople());
}));

router.get('/leads/:id', lead(async (req, res) => {
  res.json({ person: await getPerson(req.params.id) });
}));

/** PATCH { status, lostReason } and/or { nextStep, nextStepOn } */
router.patch('/leads/:id', lead(async (req, res) => {
  res.json({ person: await updatePerson(req.params.id, req.body) });
}));

router.delete('/leads/:id', lead(async (req, res) => {
  await deletePerson(req.params.id);
  res.json({ ok: true });
}));

router.post('/leads/:id/notes', lead(async (req, res) => {
  const note = await addNote(req.params.id, { text: req.body.text, author: req.adminUser.email });
  res.status(201).json({ note });
}));

router.delete('/leads/:id/notes/:noteId', lead(async (req, res) => {
  await deleteNote(req.params.id, req.params.noteId);
  res.json({ ok: true });
}));

/** GET /api/admin/plans — all plans (including inactive) */
router.get('/plans', async (_req, res) => {
  try {
    const plans = await listPlans({ activeOnly: false });
    res.json({ plans: plans.map(serializePlan) });
  } catch (error) {
    console.error('Admin list plans error:', error);
    res.status(500).json({ error: 'Failed to list plans' });
  }
});

/**
 * PUT /api/admin/plans
 * Body: { plans: [{ id?, slug, name, description, endpointLimit, slackAlerts?, priceCentsMonthly,
 *   stripePriceId, contactSales, contactUrl, active, sortOrder }] }
 * Updates existing rows by id or slug; creates missing slugs.
 */
router.put('/plans', async (req, res) => {
  try {
    await ensureDefaultPlans();
    const incoming = Array.isArray(req.body?.plans) ? req.body.plans : null;
    if (!incoming) {
      res.status(400).json({ error: 'Body must include plans: []' });
      return;
    }

    const updated = [];
    for (const row of incoming) {
      const slug = String(row.slug || '')
        .trim()
        .toLowerCase();
      if (!slug) {
        res.status(400).json({ error: 'Each plan requires a slug' });
        return;
      }

      const name = String(row.name || slug).trim() || slug;
      const description =
        row.description === null || row.description === undefined || row.description === ''
          ? null
          : String(row.description).trim();

      const endpointLimit =
        row.endpointLimit === null || row.endpointLimit === '' || row.endpointLimit === undefined
          ? null
          : Number(row.endpointLimit);
      if (endpointLimit !== null && (!Number.isFinite(endpointLimit) || endpointLimit < 0)) {
        res.status(400).json({ error: `Invalid endpointLimit for plan ${slug}` });
        return;
      }

      const priceCentsMonthly = Number(row.priceCentsMonthly ?? 0);
      if (!Number.isFinite(priceCentsMonthly) || priceCentsMonthly < 0) {
        res.status(400).json({ error: `Invalid priceCentsMonthly for plan ${slug}` });
        return;
      }

      const contactSales = Boolean(row.contactSales);
      const stripePriceId = contactSales
        ? null
        : row.stripePriceId === null ||
            row.stripePriceId === undefined ||
            row.stripePriceId === ''
          ? null
          : String(row.stripePriceId).trim();

      const contactUrl =
        row.contactUrl === null || row.contactUrl === undefined || row.contactUrl === ''
          ? null
          : String(row.contactUrl).trim();

      const active = row.active !== false;
      const sortOrder = Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0;

      let seatLimit = undefined;
      if (row.seatLimit === null || row.seatLimit === '') {
        seatLimit = null;
      } else if (row.seatLimit !== undefined) {
        seatLimit = Number(row.seatLimit);
        if (!Number.isFinite(seatLimit) || seatLimit < 0) {
          res.status(400).json({ error: `Invalid seatLimit for plan ${slug}` });
          return;
        }
      }

      const data = {
        name,
        description,
        endpointLimit,
        priceCentsMonthly,
        stripePriceId,
        contactSales,
        contactUrl,
        active,
        sortOrder,
        ...(seatLimit !== undefined ? { seatLimit } : {}),
        ...(row.slackAlerts !== undefined ? { slackAlerts: Boolean(row.slackAlerts) } : {}),
      };

      let plan;
      if (row.id) {
        plan = await prisma.plan.update({
          where: { id: row.id },
          data: { ...data, slug },
        });
      } else {
        plan = await prisma.plan.upsert({
          where: { slug },
          create: { slug, ...data },
          update: data,
        });
      }
      updated.push(serializePlan(plan));
    }

    const plans = await listPlans({ activeOnly: false });
    res.json({ plans: plans.map(serializePlan), updated });
  } catch (error) {
    console.error('Admin update plans error:', error);
    res.status(500).json({ error: 'Failed to update plans' });
  }
});

export default router;
