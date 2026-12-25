/**
 * One service: read, change, delete, and its API keys. Mounted at
 *   /api/projects/:projectId/services/:serviceId
 *   /api/services/:serviceId   (old bookmarks: service UUID = old project UUID)
 */

import express from 'express';
import { MEMBER, serializeService, serviceFor, withKeyMakers } from '../lib/access.js';
import { generateApiKey } from '../lib/apiKeys.js';
import { apiKeySelect } from '../lib/orgs.js';
import prisma from '../lib/prisma.js';
import { normalizeWebhookUrl } from '../lib/webhookInput.js';
import { requireAuth } from '../middleware/auth.js';

export const serviceRoutes = express.Router({ mergeParams: true });

serviceRoutes.get('/', async (req, res) => {
  try {
    const found = await serviceFor(req, res, MEMBER);
    if (!found) return;
    const service = await withKeyMakers(found.service, found.membership);
    res.json({ service: serializeService(service, found.membership) });
  } catch (error) {
    console.error('Get service error:', error);
    res.status(500).json({ error: 'Failed to get service' });
  }
});

/**
 * PATCH
 * Body: {
 *   name?: string,
 *   webhookUrl?: string | null,
 *   protectEnabled?: boolean,
 *   protectMode?: 'observe' | 'block',
 *   protectRule?: 'deny_unauth_sensitive' | null
 * }
 */
serviceRoutes.patch('/', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'service.manage');
    if (!found) return;
    const { service, membership } = found;

    const data = {};
    let bumpProtectVersion = false;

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

    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'protectEnabled')) {
      data.protectEnabled = Boolean(req.body.protectEnabled);
      bumpProtectVersion = true;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'protectMode')) {
      const mode = String(req.body.protectMode || '').toLowerCase();
      if (mode !== 'observe' && mode !== 'block') {
        return res.status(400).json({ error: 'protectMode must be observe or block' });
      }
      data.protectMode = mode;
      bumpProtectVersion = true;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'protectRule')) {
      const rule = req.body.protectRule;
      if (rule !== null && rule !== undefined && rule !== '' && rule !== 'deny_unauth_sensitive') {
        return res.status(400).json({
          error: 'protectRule must be null or deny_unauth_sensitive',
        });
      }
      data.protectRule = rule ? 'deny_unauth_sensitive' : null;
      bumpProtectVersion = true;
    }

    if (bumpProtectVersion) {
      data.protectVersion = { increment: 1 };
    }

    const updated = Object.keys(data).length
      ? await prisma.service.update({
          where: { id: service.id },
          data,
          include: {
            apiKeys: { orderBy: { createdAt: 'desc' }, select: apiKeySelect },
            project: { select: { id: true, name: true, organizationId: true } },
            _count: { select: { endpoints: true } },
          },
        })
      : service;

    res.json({ service: serializeService(await withKeyMakers(updated, membership), membership) });
  } catch (error) {
    console.error('Update service error:', error);
    res.status(500).json({ error: 'Failed to update service' });
  }
});

serviceRoutes.delete('/', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'service.manage');
    if (!found) return;
    await prisma.service.delete({ where: { id: found.service.id } });
    res.status(204).send();
  } catch (error) {
    console.error('Delete service error:', error);
    res.status(500).json({ error: 'Failed to delete service' });
  }
});

serviceRoutes.post('/api-keys', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'service.manage_keys');
    if (!found) return;

    const key = generateApiKey();
    const apiKey = await prisma.apiKey.create({
      data: {
        serviceId: found.service.id,
        name: String(req.body?.name || 'default').trim() || 'default',
        keyHash: key.hash,
        keyPrefix: key.prefix,
        createdById: req.session.userId,
      },
      select: apiKeySelect,
    });

    res.status(201).json({ apiKey, rawKey: key.raw });
  } catch (error) {
    console.error('Create API key error:', error);
    res.status(500).json({ error: 'Failed to create API key' });
  }
});

serviceRoutes.post('/api-keys/:keyId/revoke', async (req, res) => {
  try {
    const found = await serviceFor(req, res, 'service.manage_keys');
    if (!found) return;

    const existing = await prisma.apiKey.findFirst({
      where: { id: req.params.keyId, serviceId: found.service.id },
      select: apiKeySelect,
    });
    if (!existing) {
      return res.status(404).json({ error: 'API key not found' });
    }
    if (existing.revokedAt) {
      return res.json({ apiKey: existing });
    }

    const apiKey = await prisma.apiKey.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
      select: apiKeySelect,
    });
    res.json({ apiKey });
  } catch (error) {
    console.error('Revoke API key error:', error);
    res.status(500).json({ error: 'Failed to revoke API key' });
  }
});

const router = express.Router();
router.use(requireAuth);
router.use('/:serviceId', serviceRoutes);

export default router;
