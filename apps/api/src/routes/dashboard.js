import { Router } from 'express';
import { asyncHandler, ok } from '../errors.js';
import { getActiveDashboard } from '../ledger.js';
import { dashboardJson } from '../serialize.js';

export const dashboardRouter = Router();

/**
 * Main Dashboard endpoint: strictly tracks the current active (unsettled) cycle
 * since the last full settlement / period closing.
 */
dashboardRouter.get('/', asyncHandler(async (req, res) => {
  const result = await getActiveDashboard(req.partnerId, undefined, { partner: req.partner });
  ok(res, dashboardJson(result));
}));
