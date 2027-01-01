import express from 'express';
import prisma from '../lib/prisma.js';
import { requireApiKey } from '../middleware/apiKey.js';
import { mergeSchemas, signInWentMissing } from '@apiglimpse/shared';
import { addDailyCounts, dropOldCounts, happenedAt } from '../lib/dailyCounts.js';
import { addUnchecked, addUnmatched, onlyNotFound } from '../lib/notEndpoints.js';
import { updateFindings } from '../lib/findings.js';
import { noteProgress } from '../lib/progress.js';
import { assertPublicDestination } from '../lib/outboundUrl.js';

const router = express.Router();

router.use(requireApiKey);

/**
 * Prefer per-service limit (Stripe → Service.endpointLimit).
 * Fall back to env ENDPOINT_LIMIT. 0 / null / unset = unlimited.
 */
function resolveEndpointLimit(service) {
  const fromService = service?.endpointLimit;
  if (fromService !== undefined && fromService !== null) {
    const n = Number(fromService);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
    return 0;
  }
  const raw = process.env.ENDPOINT_LIMIT;
  if (raw === undefined || raw === null || raw === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Fire-and-forget generic webhook (SF2). Never throws. */
async function fireWebhook(url, payload) {
  if (!url) return;
  try {
    await assertPublicDestination(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      redirect: 'manual',
    });
    clearTimeout(timer);
  } catch {
    /* fail-open */
  }
}

async function recordEvent(service, endpointId, type, payload) {
  const event = await prisma.inventoryEvent.create({
    data: {
      serviceId: service.id,
      endpointId: endpointId || null,
      type,
      payload: payload || {},
    },
  });

  const webhookUrl = service.webhookUrl || service.project?.webhookUrl || null;
  if (webhookUrl) {
    void fireWebhook(webhookUrl, {
      type: event.type,
      id: event.id,
      serviceId: service.id,
      endpointId: event.endpointId,
      payload: event.payload,
      createdAt: event.createdAt.toISOString(),
    });
  }
  return event;
}

/**
 * Tell once when an endpoint that always had a sign-in starts to answer without one. A catalog that
 * both visitors and members use is not that. While it lasts it is the same news, not new news.
 */
async function reportMissingSignIn(service, endpoint, delta) {
  if (!(delta.answers || []).some((a) => a?.signIn === 'none' && a.ok > 0)) return;
  const answers = await prisma.endpointAnswerDay.findMany({ where: { endpointId: endpoint.id } });
  const since = signInWentMissing(answers, service.signInRulesAt);
  if (!since) return;
  const told = await prisma.inventoryEvent.findFirst({
    where: { endpointId: endpoint.id, type: 'auth.regressed', createdAt: { gte: since } },
    select: { id: true },
  });
  if (told) return;
  await recordEvent(service, endpoint.id, 'auth.regressed', {
    method: endpoint.method,
    pathTemplate: endpoint.pathTemplate,
    since: since.toISOString(),
    previousAuthModes: [...new Set(answers.filter((a) => a.signIn !== 'none' && a.ok > 0).map((a) => a.signIn))],
    observedAuthModes: ['none'],
  });
}

/**
 * Idempotent upsert of endpoint inventory + signals + optional topology edges.
 * Body: {
 *   endpoints: [...],
 *   edges?: [{ callerKey, callerLabel, method, pathTemplate, hitCount, lastSeenAt }],
 *   unmatched?: [{ status, count, lastSeenAt }],
 *   hello?: true    a connector started
 * }
 * Always 200 once it is handled. What the plan has no room for is counted in skippedNew; sending it
 * again would not help.
 */
router.post('/upsert', async (req, res) => {
  try {
    const service = req.service || req.project;
    const serviceId = service.id;
    const endpoints = Array.isArray(req.body?.endpoints) ? req.body.endpoints : [];
    const edges = Array.isArray(req.body?.edges) ? req.body.edges : [];
    const unmatched = Array.isArray(req.body?.unmatched) ? req.body.unmatched : [];
    const limit = resolveEndpointLimit(service);

    // Load project webhook for SF2 if relation available
    let serviceWithProject = service;
    if (!service.project) {
      try {
        serviceWithProject = await prisma.service.findUnique({
          where: { id: serviceId },
          include: { project: { select: { webhookUrl: true } } },
        });
      } catch {
        serviceWithProject = service;
      }
    }

    if (endpoints.length + edges.length + unmatched.length === 0) {
      if (req.body?.hello) await noteProgress(service, {});
      res.json({ upserted: 0, skippedNew: 0, edgesUpserted: 0 });
      return;
    }

    await dropOldCounts();

    let upserted = 0;
    let skippedNew = 0;
    let edgesUpserted = 0;
    let currentCount = null;

    async function loadCount() {
      if (currentCount === null) {
        currentCount = await prisma.endpoint.count({ where: { serviceId } });
      }
      return currentCount;
    }

    for (const { status, count, lastSeenAt } of unmatched) {
      await addUnmatched(serviceId, String(status), count, happenedAt(lastSeenAt));
    }

    for (const delta of endpoints) {
      const method = String(delta.method || '').toUpperCase();
      const pathTemplate = String(delta.pathTemplate || '');
      if (!method || !pathTemplate) continue;

      const existing = await prisma.endpoint.findUnique({
        where: {
          serviceId_method_pathTemplate: { serviceId, method, pathTemplate },
        },
        include: { signals: { select: { type: true, fieldPath: true, category: true } } },
      });

      if (!existing && onlyNotFound(delta.statusCodes)) {
        for (const [status, times] of Object.entries(delta.statusCodes)) {
          await addUnmatched(serviceId, status, times, happenedAt(delta.lastSeenAt));
        }
        continue;
      }

      if (!existing && limit > 0) {
        const count = await loadCount();
        if (count >= limit) {
          skippedNew += 1;
          await addUnchecked(serviceId, method, pathTemplate, happenedAt(delta.lastSeenAt));
          continue;
        }
      }

      const lastSeenAt = delta.lastSeenAt ? new Date(delta.lastSeenAt) : new Date();
      const firstSeenAt = delta.firstSeenAt ? new Date(delta.firstSeenAt) : lastSeenAt;
      const hitInc = Number(delta.hitCount) || 1;

      const mergedStatus = {
        ...((existing?.statusCodes && typeof existing.statusCodes === 'object'
          ? existing.statusCodes
          : {}) || {}),
      };
      for (const [code, count] of Object.entries(delta.statusCodes || {})) {
        mergedStatus[code] = (mergedStatus[code] || 0) + Number(count || 0);
      }

      const prevAuth = Array.isArray(existing?.authModes) ? existing.authModes : [];
      const deltaAuth = Array.isArray(delta.authModes) ? delta.authModes : [];
      const authModes = [...new Set([...prevAuth, ...deltaAuth])];

      const prevCt = Array.isArray(existing?.contentTypes) ? existing.contentTypes : [];
      const contentTypes = [...new Set([...prevCt, ...(delta.contentTypes || [])])];

      // A field seen once stays, also when this batch didn't have it.
      const requestSchema = mergeSchemas([existing?.requestSchema, delta.requestSchema]);
      const responseSchema = mergeSchemas([existing?.responseSchema, delta.responseSchema]);

      const endpoint = await prisma.endpoint.upsert({
        where: {
          serviceId_method_pathTemplate: { serviceId, method, pathTemplate },
        },
        create: {
          serviceId,
          method,
          pathTemplate,
          hitCount: hitInc,
          authModes,
          statusCodes: mergedStatus,
          contentTypes,
          requestSchema,
          responseSchema,
          firstSeenAt,
          lastSeenAt,
        },
        update: {
          hitCount: { increment: hitInc },
          authModes,
          statusCodes: mergedStatus,
          contentTypes,
          requestSchema,
          responseSchema,
          lastSeenAt,
        },
      });

      if (!existing) {
        if (currentCount !== null) currentCount += 1;
        await prisma.uncheckedEndpoint.deleteMany({ where: { serviceId, method, pathTemplate } });
        await recordEvent(serviceWithProject, endpoint.id, 'endpoint.discovered', {
          method,
          pathTemplate,
        });
      }

      const countedAt = happenedAt(delta.lastSeenAt);
      await addDailyCounts(endpoint.id, delta, countedAt);
      await updateFindings(service, endpoint, delta, countedAt);
      await reportMissingSignIn(serviceWithProject, endpoint, delta);

      const existingSignalKeys = new Set(
        (existing?.signals || []).map((s) => `${s.type}|${s.fieldPath}|${s.category}`),
      );

      for (const signal of delta.signals || []) {
        const type = String(signal.type || 'sensitive_field');
        const fieldPath = String(signal.fieldPath || '');
        const category = String(signal.category || 'unknown');
        if (!fieldPath) continue;

        const sigKey = `${type}|${fieldPath}|${category}`;
        const isNew = !existingSignalKeys.has(sigKey);

        await prisma.signal.upsert({
          where: {
            endpointId_type_fieldPath_category: {
              endpointId: endpoint.id,
              type,
              fieldPath,
              category,
            },
          },
          create: {
            endpointId: endpoint.id,
            type,
            fieldPath,
            category,
            severity: String(signal.severity || 'info'),
            lastSeenAt,
            metadata: signal.metadata ?? undefined,
          },
          update: {
            severity: String(signal.severity || 'info'),
            lastSeenAt,
            metadata: signal.metadata ?? undefined,
          },
        });

        if (isNew && type === 'sensitive_field') {
          existingSignalKeys.add(sigKey);
          await recordEvent(serviceWithProject, endpoint.id, 'signal.appeared', {
            method,
            pathTemplate,
            type,
            fieldPath,
            category,
            severity: String(signal.severity || 'info'),
          });
        }
      }

      upserted += 1;
    }

    // Calls to pages that don't exist, or that the plan has no room for, are not on the map either.
    const known = new Set(
      (edges.length
        ? await prisma.endpoint.findMany({
            where: { serviceId, pathTemplate: { in: [...new Set(edges.map((e) => String(e.pathTemplate || '')))] } },
            select: { method: true, pathTemplate: true },
          })
        : []
      ).map((e) => `${e.method} ${e.pathTemplate}`),
    );
    for (const edge of edges) {
      const method = String(edge.method || '').toUpperCase();
      const pathTemplate = String(edge.pathTemplate || '');
      const callerKey = String(edge.callerKey || '').trim();
      const callerLabel = String(edge.callerLabel || edge.callerName || callerKey).trim();
      if (!callerKey || !known.has(`${method} ${pathTemplate}`)) continue;
      // Connectors fall back to their own service name when a caller gives none.
      if (callerKey === `svc:${String(service.name).toLowerCase()}`) continue;
      const hitInc = Number(edge.hitCount) || 1;
      const lastSeenAt = edge.lastSeenAt ? new Date(edge.lastSeenAt) : new Date();

      await prisma.trafficEdge.upsert({
        where: {
          serviceId_callerKey_method_pathTemplate: {
            serviceId,
            callerKey,
            method,
            pathTemplate,
          },
        },
        create: {
          serviceId,
          callerKey,
          callerLabel,
          method,
          pathTemplate,
          hitCount: hitInc,
          lastSeenAt,
        },
        update: {
          callerLabel,
          hitCount: { increment: hitInc },
          lastSeenAt,
        },
      });
      edgesUpserted += 1;
    }

    if (endpoints.length + unmatched.length) {
      await noteProgress(service, { endpoints: upserted + skippedNew > 0, anything: true });
    }

    res.json({
      upserted,
      skippedNew,
      edgesUpserted,
      endpointLimit: limit || null,
    });
  } catch (error) {
    console.error('Inventory upsert error:', error);
    res.status(500).json({ error: 'Failed to upsert inventory' });
  }
});

export default router;
