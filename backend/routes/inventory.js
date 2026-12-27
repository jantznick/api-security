import express from 'express';
import prisma from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { buildEvidencePack } from '../lib/evidence.js';
import { buildOpenApiDocument } from '../lib/openapi.js';
import { serviceFor } from '../lib/access.js';
import { alertNotes } from '../lib/alerts.js';
import { membershipHasPermission } from '../lib/authz.js';
import { connectStatus } from '../lib/connect.js';
import { findingDetail, listFindings, openFindings, setFindingStatus } from '../lib/findings.js';
import { openEndpoints, setPublic } from '../lib/openEndpoints.js';

const router = express.Router();

router.use(requireAuth);

/** Older versions also stored "has an Authorization header" as a sensitive field. It is not one. */
const BODY_SIGNALS = { type: 'sensitive_field', NOT: { fieldPath: { startsWith: 'header.' } } };

const shortFinding = ({ id, severity, title }) => ({ id, severity, title });

function safeFilenameBase(name) {
  return (
    String(name || 'api')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'api'
  );
}

/** How far the app is with connecting, for the box on "Connect your app". */
router.get('/:serviceId/status', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const { service } = found;
    const [endpoints, unmatched, findings] = await Promise.all([
      prisma.endpoint.findMany({ where: { serviceId: service.id }, orderBy: { firstSeenAt: 'asc' } }),
      prisma.unmatchedDay.count({ where: { serviceId: service.id, status: { not: 'lost' } } }),
      prisma.finding.findMany({ where: { serviceId: service.id } }),
    ]);
    const [worst] = openFindings(findings);
    res.json(connectStatus(service, { endpoints, unmatched, finding: worst ? { id: worst.id, title: worst.title } : null }));
  } catch (error) {
    console.error('Connect status error:', error);
    res.status(500).json({ error: 'Failed to load the status' });
  }
});

/** What the lists leave out, and why: answers we couldn't read, pages that don't exist, and endpoints over the plan's limit. */
async function notListed(service, used) {
  const lastWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const total = (status) =>
    prisma.unmatchedDay.aggregate({ where: { serviceId: service.id, day: { gte: lastWeek }, status }, _sum: { count: true } });
  const [read, unmatched, lost, unchecked] = await Promise.all([
    prisma.endpointAnswerDay.aggregate({
      where: { endpoint: { serviceId: service.id }, day: { gte: lastWeek } },
      _sum: { ok: true, unread: true, partly: true },
    }),
    total({ not: 'lost' }),
    total('lost'),
    prisma.uncheckedEndpoint.count({ where: { serviceId: service.id, lastSeenAt: { gte: lastWeek } } }),
  ]);
  const limit = service.endpointLimit || null;
  const { ok, unread, partly } = read._sum;
  return {
    answers: { all: ok ?? 0, unread: unread ?? 0, partly: partly ?? 0 },
    unmatched: unmatched._sum.count ?? 0, lost: lost._sum.count ?? 0, limit, unchecked: limit && used >= limit ? unchecked : 0,
  };
}

router.get('/:serviceId/findings', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const { service } = found;
    const endpoints = service._count.endpoints;
    res.json({
      ...(await listFindings(service)),
      endpoints,
      openEndpoints: await openEndpoints(service),
      canManage: membershipHasPermission(found.membership, 'service.manage'),
      lastRequestAt: service.lastRequestAt,
      alertNotes: await alertNotes(service, found.membership),
      ...(await notListed(service, endpoints)),
    });
  } catch (error) {
    console.error('List findings error:', error);
    res.status(500).json({ error: 'Failed to load the findings' });
  }
});

router.get('/:serviceId/findings/:findingId', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const finding = await findingDetail(found.service, req.params.findingId);
    if (!finding) return res.status(404).json({ error: 'Finding not found' });
    const canManage = membershipHasPermission(found.membership, 'service.manage');
    res.json({ finding, canManage });
  } catch (error) {
    console.error('Get finding error:', error);
    res.status(500).json({ error: 'Failed to load the finding' });
  }
});

/** "I fixed this", "Accept" and back. */
router.post('/:serviceId/findings/:findingId/status', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'service.manage');
    if (!found) return;
    const { service } = found;
    const result = await setFindingStatus(service, req.params.findingId, req.session.userId, req.body);
    if (result.error) return res.status(result.status).json({ error: result.error });
    res.json({ finding: await findingDetail(service, req.params.findingId), canManage: true });
  } catch (error) {
    console.error('Change finding error:', error);
    res.status(500).json({ error: 'Failed to change the finding' });
  }
});

/** SF2 — drift events */
/** body: { public: true | false }: "Meant to be public" in the list of endpoints that answer without sign-in. */
router.put('/:serviceId/endpoints/:endpointId/public', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'service.manage');
    if (!found) return;
    if (typeof req.body?.public !== 'boolean') return res.status(400).json({ error: 'Say public: true or false' });
    const isThere = await setPublic(found.service, req.params.endpointId, req.session.userId, req.body.public);
    if (!isThere) return res.status(404).json({ error: 'Endpoint not found' });
    res.json({ openEndpoints: await openEndpoints(found.service) });
  } catch (error) {
    console.error('Mark endpoint error:', error);
    res.status(500).json({ error: 'Failed to save that' });
  }
});

router.get('/:serviceId/events', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const { service } = found;

    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const unreadOnly = String(req.query.unread || '') === '1';

    const events = await prisma.inventoryEvent.findMany({
      where: {
        serviceId: service.id,
        ...(unreadOnly ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    const unreadCount = await prisma.inventoryEvent.count({
      where: { serviceId: service.id, readAt: null },
    });
    res.json({ events, unreadCount });
  } catch (error) {
    console.error('List events error:', error);
    res.status(500).json({ error: 'Failed to list events' });
  }
});

router.post('/:serviceId/events/read', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const { service } = found;

    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const now = new Date();
    if (ids.length === 0) {
      await prisma.inventoryEvent.updateMany({
        where: { serviceId: service.id, readAt: null },
        data: { readAt: now },
      });
    } else {
      await prisma.inventoryEvent.updateMany({
        where: { serviceId: service.id, id: { in: ids }, readAt: null },
        data: { readAt: now },
      });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark events read error:', error);
    res.status(500).json({ error: 'Failed to mark events read' });
  }
});

/** SF3 — caller topology (explicit service names only) */
router.get('/:serviceId/topology', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const { service } = found;

    const edges = await prisma.trafficEdge.findMany({
      where: { serviceId: service.id },
      orderBy: [{ hitCount: 'desc' }, { lastSeenAt: 'desc' }],
      take: 500,
    });

    const callers = new Map();
    for (const e of edges) {
      const prev = callers.get(e.callerKey) || {
        key: e.callerKey,
        label: e.callerLabel,
        hitCount: 0,
        endpoints: [],
      };
      prev.hitCount += e.hitCount;
      prev.endpoints.push({
        method: e.method,
        pathTemplate: e.pathTemplate,
        hitCount: e.hitCount,
        lastSeenAt: e.lastSeenAt,
      });
      callers.set(e.callerKey, prev);
    }

    res.json({
      edges,
      callers: [...callers.values()],
      hint: 'Callers send X-Service-Name; list their names in API_SENSOR_CALLERS of the service they call.',
    });
  } catch (error) {
    console.error('Topology error:', error);
    res.status(500).json({ error: 'Failed to load topology' });
  }
});

router.get('/:serviceId/openapi', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.export');
    if (!found) return;
    const { service } = found;

    const endpoints = await prisma.endpoint.findMany({
      where: { serviceId: service.id },
      orderBy: [{ pathTemplate: 'asc' }, { method: 'asc' }],
    });

    const document = buildOpenApiDocument({
      project: service,
      service,
      endpoints,
    });
    const safeName = safeFilenameBase(service.name);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}-openapi.json"`,
    );
    res.json(document);
  } catch (error) {
    console.error('OpenAPI export error:', error);
    res.status(500).json({ error: 'Failed to export OpenAPI' });
  }
});

router.get('/:serviceId/evidence', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.export');
    if (!found) return;
    const { service } = found;

    const endpoints = await prisma.endpoint.findMany({
      where: { serviceId: service.id },
      orderBy: [{ pathTemplate: 'asc' }, { method: 'asc' }],
      include: {
        findings: true,
        signals: { where: BODY_SIGNALS, orderBy: [{ severity: 'asc' }, { fieldPath: 'asc' }] },
      },
    });

    const pack = buildEvidencePack({ service, endpoints });
    const safeName = safeFilenameBase(service.name);
    const day = String(pack.generatedAt || '').slice(0, 10) || 'export';

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}-evidence-${day}.json"`,
    );
    res.json(pack);
  } catch (error) {
    console.error('Evidence pack export error:', error);
    res.status(500).json({ error: 'Failed to export evidence pack' });
  }
});

router.get('/:serviceId/endpoints', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const { service } = found;

    const endpoints = await prisma.endpoint.findMany({
      where: { serviceId: service.id },
      orderBy: { lastSeenAt: 'desc' },
      include: {
        _count: { select: { signals: { where: BODY_SIGNALS } } },
        findings: true,
      },
    });

    res.json({
      endpoints: endpoints.map(({ findings, ...endpoint }) => ({ ...endpoint, findings: openFindings(findings).map(shortFinding) })),
      ...(await notListed(service, endpoints.length)),
    });
  } catch (error) {
    console.error('List endpoints error:', error);
    res.status(500).json({ error: 'Failed to list endpoints' });
  }
});

router.get('/:serviceId/endpoints/:endpointId', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'inventory.read');
    if (!found) return;
    const { service } = found;

    const endpoint = await prisma.endpoint.findFirst({
      where: { id: req.params.endpointId, serviceId: service.id },
      include: {
        signals: { where: BODY_SIGNALS, orderBy: [{ severity: 'asc' }, { fieldPath: 'asc' }] },
        findings: true,
      },
    });

    if (!endpoint) return res.status(404).json({ error: 'Endpoint not found' });
    res.json({ endpoint: { ...endpoint, findings: openFindings(endpoint.findings).map(shortFinding) } });
  } catch (error) {
    console.error('Get endpoint error:', error);
    res.status(500).json({ error: 'Failed to get endpoint' });
  }
});

export default router;
