import { toBusinessISODate, toISODate } from './dates.js';
import { money } from './money.js';
import { KIND_BY_TYPE, signedAmount } from './ledger.js';

const dateOrNull = (value) => (value ? toISODate(value) : null);

function formatQuantityInteger(value) {
  const str = String(value ?? '').trim();
  if (/^\d+$/.test(str)) return str;
  const numeric = Number(str);
  return Number.isFinite(numeric) ? String(Math.round(numeric)) : '0';
}

export function deliveryItemJson(item) {
  return {
    id: item.id,
    productId: item.productId ?? null,
    productName: item.productName,
    unit: item.unit ?? null,
    quantity: formatQuantityInteger(item.quantity),
    unitPrice: money(item.unitPrice),
    lineTotal: money(item.lineTotal),
    sortOrder: item.sortOrder,
    note: item.note ?? null,
  };
}

export function settlementJson(row) {
  if (!row) return null;
  return {
    id: row.id,
    entryId: row.entryId,
    paymentId: row.entryId,
    partnerId: row.partnerId,
    date: row.entry ? toISODate(row.entry.entryDate) : null,
    direction: row.direction,
    amount: money(row.amount),
    method: row.method,
    status: row.status,
    balanceAfter: money(row.balanceAfter),
    periodClosingId: row.periodClosingId ?? null,
    note: row.note ?? null,
    reference: row.reference ?? null,
    voidedAt: row.entry?.voidedAt ? toBusinessISODate(row.entry.voidedAt) : null,
    voidReason: row.entry?.voidReason ?? null,
    createdAt: row.createdAt,
  };
}

export function entryJson(row) {
  const signed = signedAmount(row.type, row.amount);
  return {
    id: row.id,
    partnerId: row.partnerId,
    type: row.type,
    kind: KIND_BY_TYPE[row.type],
    date: toISODate(row.entryDate),
    reference: row.reference ?? null,
    amount: money(row.amount),
    totalAmount: row.type === 'PRODUCT' ? money(row.amount) : undefined,
    signedAmount: money(signed),
    effect: signed > 0n ? 'INCREASE' : 'DECREASE',
    direction: row.type === 'SETTLE_IN'
      ? 'PARTNER_TO_DAD'
      : row.type === 'SETTLE_OUT' ? 'DAD_TO_PARTNER' : row.type,
    note: row.note ?? null,
    voidedAt: row.voidedAt ? toBusinessISODate(row.voidedAt) : null,
    voidReason: row.voidReason ?? null,
    deliveryItems: row.deliveryItems ? row.deliveryItems.map(deliveryItemJson) : undefined,
    settlement: row.settlement ? settlementJson({ ...row.settlement, entry: row }) : null,
    createdAt: row.createdAt,
  };
}

export function closingJson(row) {
  return {
    id: row.id,
    partnerId: row.partnerId,
    startDate: toISODate(row.periodStart),
    endDate: toISODate(row.periodEnd),
    closedAt: row.closedAt,
    status: row.status,
    note: row.note ?? null,
    openingBalance: money(row.openingBalance),
    totalLent: money(row.totalLent),
    totalDelivered: money(row.totalDelivered),
    totalReceived: money(row.totalReceived),
    totalPaidOut: money(row.totalPaidOut),
    settlementAmount: money(row.settlementAmount),
    closingBalance: money(row.closingBalance),
    snapshot: row.snapshot,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function dashboardJson(result) {
  return {
    partner: {
      id: result.partner.id,
      name: result.partner.name,
      openingBalance: money(result.partner.openingBalance),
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
  };
}

export function partnerJson(partner, balance, totals) {
  return {
    id: partner.id,
    name: partner.name,
    openingBalance: money(partner.openingBalance),
    balance: money(balance),
    direction: balance > 0n ? 'PARTNER_OWES_US' : balance < 0n ? 'WE_OWE_PARTNER' : 'SETTLED',
    totals: totals ? {
      totalLent: money(totals.totalLent),
      totalProductValue: money(totals.totalDelivered),
      receivedPayments: money(totals.totalReceived),
      outgoingPayments: money(totals.totalPaidOut),
    } : undefined,
    createdAt: partner.createdAt,
    updatedAt: partner.updatedAt,
  };
}

export { dateOrNull };
