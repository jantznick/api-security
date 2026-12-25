import express from 'express';
import {
  MEMBER,
  projectFor,
  serializeProject,
  serializeService,
} from '../lib/access.js';
import prisma from '../lib/prisma.js';
import { generateApiKey } from '../lib/apiKeys.js';
import { whereToStart } from '../lib/connect.js';
import { LANGUAGES, countTotal } from '../lib/totals.js';
import { requireAuth } from '../middleware/auth.js';
import { membershipHasPermission } from '../lib/authz.js';
import { resolveOrgEndpointLimit } from '../lib/plans.js';
import {
  accessibleProject,
  accessibleService,
  apiKeySelect,
  ensureOrgDefaultProject,
  ensurePersonalOrg,
  getMembership,
  membershipsByOrg,
} from '../lib/orgs.js';
import { normalizeWebhookUrl } from '../lib/webhookInput.js';
import { rateLimit } from '../lib/rateLimit.js';
import { serviceRoutes } from './services.js';

const router = express.Router();

router.use(requireAuth);

const serviceListInclude = {
  apiKeys: {
    where: { revokedAt: null },
    select: apiKeySelect,
  },
  _count: { select: { endpoints: true } },
};

async function loadUserForOrg(userId) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      planSlug: true,
      stripeSubscriptionId: true,
    },
  });
}

/** Creates the service and, if the caller may manage keys, its first key. */
async function createServiceUnderProject(project, organization, name, membership) {
  const key = membershipHasPermission(membership, 'service.manage_keys') ? generateApiKey() : null;
  const endpointLimit = await resolveOrgEndpointLimit(organization);

  const service = await prisma.service.create({
    data: {
      name: String(name || '').trim() || 'Default service',
      projectId: project.id,
      endpointLimit,
      createdById: membership.userId,
      alertTargets: { create: { kind: 'email', userId: membership.userId } },
      ...(key
        ? {
            apiKeys: {
              create: {
                name: 'default',
                keyHash: key.hash,
                keyPrefix: key.prefix,
                createdById: membership.userId,
              },
            },
          }
        : {}),
    },
    include: {
      apiKeys: {
        where: { revokedAt: null },
        select: apiKeySelect,
      },
      project: { select: { id: true, name: true, organizationId: true } },
      _count: { select: { endpoints: true } },
    },
  });

  return { service: serializeService(service, membership), apiKey: key?.raw ?? null, project };
}

/** Resolve target org for create: explicit organizationId, else personal. */
async function resolveCreateOrganization(userId, organizationId) {
  const user = await loadUserForOrg(userId);
  if (!user) {
    return { error: { status: 401, message: 'Unauthorized' } };
  }

  if (organizationId) {
    const membership = await getMembership(organizationId, userId);
    if (!membership) {
      return { error: { status: 404, message: 'Organization not found' } };
    }
    const organization = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        name: true,
        slug: true,
        isPersonal: true,
        planSlug: true,
        endpointLimit: true,
        planAssignedAt: true,
      },
    });
    if (!organization) {
      return { error: { status: 404, message: 'Organization not found' } };
    }
    return { user, organization, membership };
  }

  const { organization } = await ensurePersonalOrg(user);
  const membership = await getMembership(organization.id, userId);
  return { user, organization, membership };
}

/**
 * GET /api/projects — list Projects across membership orgs (with nested services).
 */
router.get('/', async (req, res) => {
  try {
    const memberships = await membershipsByOrg(req.session.userId);
    const projects = await prisma.project.findMany({
      where: { organizationId: { in: [...memberships.keys()] } },
      orderBy: { createdAt: 'desc' },
      include: {
        organization: { select: { id: true, name: true, slug: true, isPersonal: true } },
        services: {
          orderBy: { createdAt: 'desc' },
          include: serviceListInclude,
        },
        _count: { select: { services: true } },
      },
    });
    res.json({
      projects: projects.map((p) => serializeProject(p, memberships.get(p.organizationId))),
    });
  } catch (error) {
    console.error('List projects error:', error);
    res.status(500).json({ error: 'Failed to list projects' });
  }
});

/** POST /api/projects/start { organizationId? } — where to go after signing in (lib/connect.js). */
router.post('/start', async (req, res) => {
  try {
    const user = await loadUserForOrg(req.session.userId);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    res.json(await whereToStart(user, req.body?.organizationId));
  } catch (error) {
    console.error('Start error:', error);
    res.status(500).json({ error: 'Failed to open your service' });
  }
});

/** POST /api/projects/uses { language } — "Something else?" on Connect your app. Only a total. */
router.post('/uses', rateLimit({ name: 'uses', windowMs: 60 * 60_000, max: 20 }), async (req, res) => {
  const { language } = req.body;
  if (!LANGUAGES.includes(language)) return res.status(400).json({ error: 'Unknown language' });
  await countTotal(`uses:${language}`);
  res.status(204).end();
});

/**
 * POST /api/projects — create a Project or Service.
 * Body: { name, organizationId?, projectId?, asService? }
 * - asService true (default): mint a Service (+ API key) under projectId, or the
 *   org's Default project when projectId omitted.
 * - asService false: create a grouping Project only in the org.
 * organizationId defaults to the caller's personal org when omitted.
 */
router.post('/', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim() || 'New project';
    const asService = Boolean(req.body?.asService ?? true);
    const organizationId =
      req.body?.organizationId != null ? String(req.body.organizationId).trim() : null;
    const projectId = req.body?.projectId != null ? String(req.body.projectId).trim() : null;

    const resolved = await resolveCreateOrganization(req.session.userId, organizationId);
    if (resolved.error) {
      return res.status(resolved.error.status).json({ error: resolved.error.message });
    }
    const { organization, membership } = resolved;

    if (asService) {
      if (!membershipHasPermission(membership, 'service.create')) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }

      let project;
      if (projectId) {
        project = await accessibleProject(projectId, req.session.userId);
        if (!project || project.organizationId !== organization.id) {
          return res.status(404).json({ error: 'Project not found' });
        }
      } else {
        project = await ensureOrgDefaultProject(organization.id);
      }

      const result = await createServiceUnderProject(project, organization, name, membership);
      return res.status(201).json({
        service: result.service,
        project: serializeProject(result.project, membership),
        /** Shown once — store in agent / middleware env */
        apiKey: result.apiKey,
        /** @deprecated transitional alias for clients expecting { project, apiKey } */
        legacyProject: result.service,
      });
    }

    if (!membershipHasPermission(membership, 'project.create')) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    const project = await prisma.project.create({
      data: {
        name,
        organizationId: organization.id,
      },
      include: {
        organization: { select: { id: true, name: true, slug: true, isPersonal: true } },
        services: true,
        _count: { select: { services: true } },
      },
    });
    res.status(201).json({ project: serializeProject(project, membership) });
  } catch (error) {
    console.error('Create project error:', error);
    res.status(500).json({ error: 'Failed to create project' });
  }
});

/**
 * GET /api/projects/:projectId — project detail with services.
 * Compatibility: if :projectId matches a Service id (legacy bookmark), return
 * { legacy: true, service } so clients can redirect.
 */
router.get('/:projectId', async (req, res) => {
  try {
    const project = await accessibleProject(req.params.projectId, req.session.userId);
    if (project) {
      const full = await prisma.project.findUnique({
        where: { id: project.id },
        include: {
          organization: { select: { id: true, name: true, slug: true, isPersonal: true } },
          services: {
            orderBy: { createdAt: 'desc' },
            include: serviceListInclude,
          },
          _count: { select: { services: true } },
        },
      });
      const membership = await getMembership(project.organizationId, req.session.userId);
      return res.json({ project: serializeProject(full, membership) });
    }

    // Legacy: old Project UUIDs are now Service ids
    const service = await accessibleService(req.params.projectId, req.session.userId);
    if (service) {
      const membership = await getMembership(service.project.organizationId, req.session.userId);
      const legacy = serializeService(service, membership);
      /** @deprecated project: use service — kept for transitional clients */
      return res.json({ legacy: true, service: legacy, project: legacy });
    }

    return res.status(404).json({ error: 'Project not found' });
  } catch (error) {
    console.error('Get project error:', error);
    res.status(500).json({ error: 'Failed to get project' });
  }
});

/**
 * PATCH /api/projects/:projectId — rename / webhook (project.manage).
 * Body: { name?, webhookUrl? }
 */
router.patch('/:projectId', async (req, res) => {
  try {
    const found = await projectFor(req, res, 'project.manage');
    if (!found) return;
    const { project, membership } = found;

    const data = {};
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'name')) {
      const name = String(req.body.name || '').trim();
      if (!name || name.length > 80) {
        return res.status(400).json({ error: 'Name is required (max 80 characters)' });
      }
      data.name = name;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'webhookUrl')) {
      const normalized = normalizeWebhookUrl(req.body.webhookUrl);
      if (normalized?.error) {
        return res.status(400).json({ error: normalized.error });
      }
      data.webhookUrl = normalized === undefined ? undefined : normalized.value ?? null;
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: 'No changes provided' });
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data,
      include: {
        organization: { select: { id: true, name: true, slug: true, isPersonal: true } },
        services: {
          orderBy: { createdAt: 'desc' },
          include: serviceListInclude,
        },
        _count: { select: { services: true } },
      },
    });

    res.json({ project: serializeProject(updated, membership) });
  } catch (error) {
    console.error('Patch project error:', error);
    res.status(500).json({ error: 'Failed to update project' });
  }
});

/**
 * DELETE /api/projects/:projectId — delete project and nested services (project.manage).
 */
router.delete('/:projectId', async (req, res) => {
  try {
    const found = await projectFor(req, res, 'project.manage');
    if (!found) return;
    await prisma.project.delete({ where: { id: found.project.id } });
    res.status(204).send();
  } catch (error) {
    console.error('Delete project error:', error);
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

/**
 * POST /api/projects/:projectId/services — create a Service (+ default API key).
 */
router.post('/:projectId/services', async (req, res) => {
  try {
    const found = await projectFor(req, res, 'service.create');
    if (!found) return;
    const { project, membership } = found;

    const name = String(req.body?.name || '').trim() || 'Default service';

    const org = await prisma.organization.findUnique({
      where: { id: project.organizationId },
      select: {
        id: true,
        planSlug: true,
        endpointLimit: true,
        planAssignedAt: true,
      },
    });
    const result = await createServiceUnderProject(project, org, name, membership);

    res.status(201).json({
      service: result.service,
      apiKey: result.apiKey,
    });
  } catch (error) {
    console.error('Create service error:', error);
    res.status(500).json({ error: 'Failed to create service' });
  }
});

/**
 * GET /api/projects/:projectId/services — list services in a project.
 */
router.get('/:projectId/services', async (req, res) => {
  try {
    const found = await projectFor(req, res, MEMBER);
    if (!found) return;
    const { project, membership } = found;

    const services = await prisma.service.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
      include: {
        ...serviceListInclude,
        project: { select: { id: true, name: true, organizationId: true } },
      },
    });

    res.json({ services: services.map((s) => serializeService(s, membership)) });
  } catch (error) {
    console.error('List services error:', error);
    res.status(500).json({ error: 'Failed to list services' });
  }
});

router.use('/:projectId/services/:serviceId', serviceRoutes);

export default router;
