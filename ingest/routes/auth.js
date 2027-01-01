import express from 'express';
import { requireApiKey } from '../middleware/apiKey.js';

const router = express.Router();

/**
 * Validate API key and return service identity.
 */
router.get('/introspect', requireApiKey, (req, res) => {
  const service = req.service || req.project;
  res.json({
    serviceId: service.id,
    serviceName: service.name,
    /** @deprecated alias */
    projectId: service.id,
    projectName: service.name,
    apiKeyId: req.apiKeyId,
    signInRules: service.signInRules ?? null,
  });
});

export default router;
