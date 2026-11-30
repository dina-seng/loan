import { Router } from 'express';
import { asyncHandler, ok } from '../errors.js';
import { getActiveDashboard } from '../ledger.js';
import { money } from '../money.js';
import { entryJson } from '../serialize.js';

export const dashboardRouter = Router();

/**
 * Main Dashboard endpoint: strictly tracks the current active (unsettled) cycle
 * since the last full settlement / period closing.
 */
dashboardRouter.get('/', asyncHandler(async (req, res) => {
  const result = await getActiveDashboard(req.partnerId);

  ok(res, {
    partner: {
      id: req.partner.id,
      name: req.partner.name,
      openingBalance: money(req.partner.openingBalance),
    },
    period: { from: null, to: null },
    balance: money(result.balance),
    direction: result.direction,
    totals: {
      totalLent: money(result.totals.totalLent ?? 0n),
      totalProductValue: money(result.totals.totalProductValue ?? result.totals.totalDelivered ?? 0n),
      receivedPayments: money(result.totals.receivedPayments ?? result.totals.totalReceived ?? 0n),
      outgoingPayments: money(result.totals.outgoingPayments ?? result.totals.totalPaidOut ?? 0n),
      transactionCount: result.totals.transactionCount ?? result.totals.count ?? 0,
    },
    netFlow: money(result.netFlow),
    firstOpenDate: result.firstOpenDate,
    closedPeriod: result.closedPeriod,
    recentEntries: result.recentEntries.map(entryJson),
  });
}));
