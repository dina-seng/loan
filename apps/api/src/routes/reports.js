import { Router } from 'express';
import { prisma } from '../db.js';
import { asyncHandler, ok } from '../errors.js';
import { balanceDirection, buildPeriodPreview, fetchEntries, totalsFromGroups } from '../ledger.js';
import { dateWhere, toBusinessISODate, toISODate } from '../dates.js';
import { money } from '../money.js';
import { monthlyReportQuerySchema, periodFilterSchema, periodQuerySchema, validate } from '../schemas.js';
import { entryJson } from '../serialize.js';

export const reportsRouter = Router();

function csvCell(value) {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection in user-entered notes/names.
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

/** Backup export: every entry for the selected partner, including voided rows. */
reportsRouter.get('/transactions.csv', asyncHandler(async (req, res) => {
  const rows = await fetchEntries({
    partnerId: req.partnerId,
    includeVoided: true,
    withDetails: true,
  });
  const header = [
    'Date', 'Type', 'Amount(KHR)', 'Note', 'Reference', 'Voided',
    'Product', 'Quantity', 'UnitPrice', 'LineTotal', 'PaymentDirection', 'Status', 'BalanceAfter',
  ].map(csvCell).join(',');
  const lines = rows.map((row) => {
    const item = row.deliveryItems?.[0];
    const settlement = row.settlement;
    return [
      toISODate(row.entryDate), row.type, row.amount.toString(), row.note || '', row.reference || '',
      row.voidedAt ? toBusinessISODate(row.voidedAt) : '',
      item?.productName || '', item?.quantity != null ? String(Math.round(Number(item.quantity))) : '', item?.unitPrice?.toString?.() || '',
      item?.lineTotal?.toString?.() || '', settlement?.direction || '', settlement?.status || '',
      settlement?.balanceAfter?.toString?.() || '',
    ].map(csvCell).join(',');
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ledger-${req.partnerId.slice(0, 8)}-${toISODate(new Date())}.csv"`);
  res.send(`\uFEFF${[header, ...lines].join('\r\n')}`);
}));

/** Arbitrary-period totals, aggregated directly in PostgreSQL. */
reportsRouter.get('/summary', validate(periodFilterSchema, 'query'), asyncHandler(async (req, res) => {
  const { from, to } = req.valid;
  const groups = await prisma.entry.groupBy({
    by: ['type'],
    where: { partnerId: req.partnerId, voidedAt: null, ...dateWhere('entryDate', from, to) },
    _sum: { amount: true },
    _count: { _all: true },
  });
  const totals = totalsFromGroups(groups);
  const netFlow = totals.totalLent + totals.totalPaidOut - totals.totalDelivered - totals.totalReceived;
  ok(res, {
    partnerId: req.partnerId,
    period: { from: from || null, to: to || null },
    openingBalance: money(req.partner.openingBalance),
    totalLent: money(totals.totalLent),
    totalProductValue: money(totals.totalDelivered),
    receivedPayments: money(totals.totalReceived),
    outgoingPayments: money(totals.totalPaidOut),
    transactionCount: totals.count,
    netFlow: money(netFlow),
  });
}));

/** Monthly report: opening balance, monthly totals, closing balance, and detailed entries. */
reportsRouter.get('/monthly', validate(monthlyReportQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const month = req.valid.month || toISODate(new Date()).slice(0, 7);
  const year = parseInt(month.slice(0, 4), 10);
  const monthNum = parseInt(month.slice(5, 7), 10);
  const lastDayNum = new Date(year, monthNum, 0).getDate();
  const startDate = `${month}-01`;
  const endDate = `${month}-${String(lastDayNum).padStart(2, '0')}`;

  const preview = await buildPeriodPreview(startDate, endDate, {
    partnerId: req.partnerId,
    openingBalance: BigInt(req.partner.openingBalance),
    withDetails: true,
  });

  const closingBalance = preview.closingBalance;
  const direction = balanceDirection(closingBalance);

  ok(res, {
    partner: {
      id: req.partner.id,
      name: req.partner.name,
      openingBalance: money(req.partner.openingBalance),
    },
    month,
    period: {
      from: preview.startDate,
      to: preview.endDate,
    },
    openingBalance: money(preview.openingBalance),
    totalLent: money(preview.totalLent),
    totalProductValue: money(preview.totalDelivered),
    totalSettled: money(preview.totalReceived + preview.totalPaidOut),
    receivedPayments: money(preview.totalReceived),
    outgoingPayments: money(preview.totalPaidOut),
    closingBalance: money(closingBalance),
    closingDirection: direction,
    transactionCount: preview.transactionCount,
    entries: preview.entries.map(entryJson).reverse(),
  });
}));

/** Running-balance statement with the opening balance carried into the period. */
reportsRouter.get('/statement', validate(periodFilterSchema, 'query'), asyncHandler(async (req, res) => {
  const { from, to } = req.valid;
  const preview = await buildPeriodPreview(from || '0001-01-01', to || '9999-12-31', {
    partnerId: req.partnerId,
    openingBalance: BigInt(req.partner.openingBalance),
  });
  let running = preview.openingBalance;
  const lines = preview.entries.map((entry) => {
    const signed = ({
      LEND: entry.amount, SETTLE_OUT: entry.amount,
      PRODUCT: -entry.amount, SETTLE_IN: -entry.amount,
    })[entry.type];
    running += signed;
    return {
      id: entry.id,
      date: toISODate(entry.entryDate),
      type: entry.type,
      reference: entry.reference ?? null,
      note: entry.note ?? null,
      amount: money(entry.amount),
      signedAmount: money(signed),
      balanceAfter: money(running),
      voidedAt: entry.voidedAt ? toBusinessISODate(entry.voidedAt) : null,
    };
  });
  ok(res, {
    partnerId: req.partnerId,
    period: { from: preview.startDate, to: preview.endDate },
    openingBalance: money(preview.openingBalance),
    closingBalance: money(running),
    lines,
  });
}));

/** Preview a proposed closing period without writing anything. */
reportsRouter.get('/closing-preview', validate(periodQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const preview = await buildPeriodPreview(req.valid.startDate, req.valid.endDate, {
    partnerId: req.partnerId,
    openingBalance: BigInt(req.partner.openingBalance),
  });
  ok(res, {
    partnerId: preview.partnerId,
    startDate: preview.startDate,
    endDate: preview.endDate,
    openingBalance: money(preview.openingBalance),
    totalLent: money(preview.totalLent),
    totalDelivered: money(preview.totalDelivered),
    totalReceived: money(preview.totalReceived),
    totalPaidOut: money(preview.totalPaidOut),
    settlementAmount: money(preview.settlementAmount),
    netBeforeSettlement: money(preview.netBeforeSettlement),
    closingBalance: money(preview.closingBalance),
    transactionCount: preview.transactionCount,
    previousClosingId: preview.previousClosingId,
    previousClosingBalance: preview.previousClosingBalance == null
      ? null : money(preview.previousClosingBalance),
  });
}));
