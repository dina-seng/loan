import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './db.js';
import { addDays, assertRange, dateWhere, parseDate, toISODate } from './dates.js';
import { AppError, badRequest, conflict, notFound } from './errors.js';
import { lineTotalFromScaled, money, parseAmount, parseQuantity } from './money.js';
import { audit, jsonSafe } from './audit.js';

/**
 * The sign each entry type contributes to its partner's mutual balance.
 * Positive means the partner owes us more; negative means we owe the partner more.
 * This is the ONLY place where financial direction is defined.
 */
export const TYPE_EFFECT = Object.freeze({
  LEND: 1n,
  PRODUCT: -1n,
  SETTLE_IN: -1n,
  SETTLE_OUT: 1n,
});

/** User-facing grouping used by the unified transaction list. */
export const KIND_BY_TYPE = Object.freeze({
  LEND: 'LENDING',
  PRODUCT: 'DELIVERY',
  SETTLE_IN: 'PAYMENT',
  SETTLE_OUT: 'PAYMENT',
});

export const ENTRY_INCLUDE = Object.freeze({
  deliveryItems: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
  settlement: true,
});

/** Exact signed value of one entry. */
export function signedAmount(type, amount) {
  return BigInt(amount) * TYPE_EFFECT[type];
}

/**
 * THE balance function. Every balance in the app (dashboard, partner list,
 * history, statements and settle) is produced here and nowhere else.
 */
export function computeBalance(entries = [], openingBalance = 0n) {
  return entries.reduce((total, entry) => total + signedAmount(entry.type, entry.amount), BigInt(openingBalance));
}

/** Pure period totals used by the dashboard, statements and closing snapshots. */
export function summarize(entries = []) {
  const totals = { totalLent: 0n, totalDelivered: 0n, totalReceived: 0n, totalPaidOut: 0n, count: 0 };
  for (const entry of entries) {
    if (entry.voidedAt) continue;
    totals.count += 1;
    switch (entry.type) {
      case 'LEND': totals.totalLent += BigInt(entry.amount); break;
      case 'PRODUCT': totals.totalDelivered += BigInt(entry.amount); break;
      case 'SETTLE_IN': totals.totalReceived += BigInt(entry.amount); break;
      case 'SETTLE_OUT': totals.totalPaidOut += BigInt(entry.amount); break;
      default: break;
    }
  }
  return totals;
}

/** Aggregate SQL groupBy rows (`by: ['type']`) into exact BigInt ledger totals. */
export function totalsFromGroups(groups = []) {
  const totals = { totalLent: 0n, totalDelivered: 0n, totalReceived: 0n, totalPaidOut: 0n, count: 0 };
  for (const group of groups) {
    const sum = BigInt(group._sum?.amount ?? 0n);
    const count = group._count?._all ?? 0;
    totals.count += count;
    switch (group.type) {
      case 'LEND': totals.totalLent += sum; break;
      case 'PRODUCT': totals.totalDelivered += sum; break;
      case 'SETTLE_IN': totals.totalReceived += sum; break;
      case 'SETTLE_OUT': totals.totalPaidOut += sum; break;
      default: break;
    }
  }
  return totals;
}

/** Exact net balance from SQL-aggregated totals plus carried-forward opening balance. */
export function balanceFromTotals(totals, openingBalance = 0n) {
  return BigInt(openingBalance)
    + totals.totalLent
    + totals.totalPaidOut
    - totals.totalDelivered
    - totals.totalReceived;
}

export function balanceDirection(balance) {
  if (balance > 0n) return 'PARTNER_OWES_US';
  if (balance < 0n) return 'WE_OWE_PARTNER';
  return 'SETTLED';
}

/** Non-voided entries for one partner, oldest first. */
export async function fetchEntries({
  partnerId,
  includeVoided = false,
  from,
  to,
  type,
  search,
  withDetails = false,
  client = prisma,
} = {}) {
  return client.entry.findMany({
    where: {
      ...(partnerId ? { partnerId } : {}),
      ...(includeVoided ? {} : { voidedAt: null }),
      ...dateWhere('entryDate', from, to),
      ...(type ? { type } : {}),
      ...(search ? {
        OR: [
          { note: { contains: search, mode: 'insensitive' } },
          { reference: { contains: search, mode: 'insensitive' } },
          { deliveryItems: { some: { productName: { contains: search, mode: 'insensitive' } } } },
        ],
      } : {}),
    },
    orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    ...(withDetails ? { include: ENTRY_INCLUDE } : {}),
  });
}

export async function getPartner(partnerId, client = prisma) {
  const partner = await client.partner.findUnique({ where: { id: partnerId } });
  if (!partner) throw notFound();
  return partner;
}

/** The one balance lookup used by the dashboard, partner list and settle. */
export async function getPartnerBalance(partnerId, client = prisma, { partner: preloadedPartner } = {}) {
  const [partner, groups] = await Promise.all([
    preloadedPartner ? Promise.resolve(preloadedPartner) : getPartner(partnerId, client),
    client.entry.groupBy({
      by: ['type'],
      where: { partnerId, voidedAt: null },
      _sum: { amount: true },
      _count: { _all: true },
    }),
  ]);
  return balanceFromTotals(totalsFromGroups(groups), partner.openingBalance);
}

/** Period totals plus the current balance using SQL aggregation. */
export async function getPartnerSummary(partnerId, { from, to, client = prisma, partner: preloadedPartner } = {}) {
  const hasRange = Boolean(from || to);
  const [partner, allGroups, periodGroups] = await Promise.all([
    preloadedPartner ? Promise.resolve(preloadedPartner) : getPartner(partnerId, client),
    client.entry.groupBy({
      by: ['type'],
      where: { partnerId, voidedAt: null },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    hasRange
      ? client.entry.groupBy({
        by: ['type'],
        where: { partnerId, voidedAt: null, ...dateWhere('entryDate', from, to) },
        _sum: { amount: true },
        _count: { _all: true },
      })
      : Promise.resolve(null),
  ]);
  const allTotals = totalsFromGroups(allGroups);
  return {
    balance: balanceFromTotals(allTotals, partner.openingBalance),
    totals: periodGroups ? totalsFromGroups(periodGroups) : allTotals,
  };
}

/** All partners with their current balance, aggregated in PostgreSQL. */
export async function listPartnerBalances(client = prisma) {
  const [partners, groups] = await Promise.all([
    client.partner.findMany({ orderBy: { name: 'asc' } }),
    client.entry.groupBy({
      by: ['partnerId', 'type'],
      where: { voidedAt: null },
      _sum: { amount: true },
      _count: { _all: true },
    }),
  ]);
  const grouped = new Map();
  for (const row of groups) {
    if (!grouped.has(row.partnerId)) grouped.set(row.partnerId, []);
    grouped.get(row.partnerId).push(row);
  }
  return partners.map((partner) => {
    const totals = totalsFromGroups(grouped.get(partner.id) || []);
    return {
      partner,
      balance: balanceFromTotals(totals, partner.openingBalance),
      totals,
    };
  });
}

/**
 * Serialize financial writes for one partner. Called inside the same database
 * transaction as the balance read, so two concurrent settles/payments cannot
 * both use the same starting balance.
 */
export async function lockPartner(tx, partnerId) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${partnerId}))`;
}

/** Reject writes inside an actively closed period for this partner only. */
export async function assertNotClosed(date, client = prisma, partnerId) {
  const target = date instanceof Date ? date : parseDate(date);
  const closed = await client.periodClosing.findFirst({
    where: {
      partnerId,
      status: 'ACTIVE',
      periodStart: { lte: target },
      periodEnd: { gte: target },
    },
    select: { id: true, periodStart: true, periodEnd: true },
  });
  if (closed) {
    const lastClosedDate = toISODate(closed.periodEnd);
    const earliestAllowedDate = toISODate(addDays(closed.periodEnd, 1));
    throw conflict(
      'PERIOD_CLOSED',
      { closingId: closed.id, lastClosedDate, earliestAllowedDate },
      `កាលបរិច្ឆេទនេះស្ថិតក្នុងកំឡុងពេលដែលបានបិទហើយ។ ថ្ងៃបិទចុងក្រោយ ${lastClosedDate}។ ថ្ងៃដំបូងដែលអាចបញ្ចូលបាន ${earliestAllowedDate}។`,
    );
  }
  return closed;
}

export async function latestActiveClosing(client = prisma, partnerId) {
  return client.periodClosing.findFirst({
    where: { partnerId, status: 'ACTIVE' },
    orderBy: { periodEnd: 'desc' },
  });
}

/** Earliest date a new entry may use, after the latest active closing. */
export async function getFirstOpenDate(partnerId, client = prisma) {
  const latest = await latestActiveClosing(client, partnerId);
  if (!latest) return null;
  return toISODate(addDays(latest.periodEnd, 1));
}

/**
 * Active unsettled cycle for the main dashboard.
 * Tracks ONLY transactions created after the most recent full settlement or
 * active period closing (plus any carried-forward opening balance).
 * If the net balance is 0 or was fully cleared by a settlement, all 3 summary
 * cards immediately reset to 0.
 */
export async function getActiveDashboard(partnerId, client = prisma, { partner: preloadedPartner } = {}) {
  const [partner, overallGroups, latestClosing, recentEntries] = await Promise.all([
    preloadedPartner ? Promise.resolve(preloadedPartner) : getPartner(partnerId, client),
    client.entry.groupBy({
      by: ['type'],
      where: { partnerId, voidedAt: null },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    latestActiveClosing(client, partnerId),
    client.entry.findMany({
      where: { partnerId, voidedAt: null },
      orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: 8,
      include: ENTRY_INCLUDE,
    }),
  ]);

  const overallBalance = balanceFromTotals(totalsFromGroups(overallGroups), partner.openingBalance);
  const firstOpenDate = latestClosing ? toISODate(addDays(latestClosing.periodEnd, 1)) : null;
  const closedPeriod = latestClosing ? {
    startDate: toISODate(latestClosing.periodStart),
    endDate: toISODate(latestClosing.periodEnd),
  } : null;

  // If the overall balance is 0 (or settled), active unsettled amounts are strictly 0.
  if (overallBalance === 0n) {
    return {
      partner,
      balance: 0n,
      direction: 'SETTLED',
      totals: {
        totalLent: 0n,
        totalDelivered: 0n,
        totalProductValue: 0n,
        totalReceived: 0n,
        receivedPayments: 0n,
        totalPaidOut: 0n,
        outgoingPayments: 0n,
        count: 0,
        transactionCount: 0,
      },
      netFlow: 0n,
      firstOpenDate,
      closedPeriod,
      recentEntries,
    };
  }

  // Fetch only lightweight candidate entries after the latest active closing.
  const candidateEntries = await client.entry.findMany({
    where: {
      partnerId,
      voidedAt: null,
      ...(latestClosing ? { entryDate: { gt: latestClosing.periodEnd } } : {}),
    },
    orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: {
      type: true,
      amount: true,
      settlement: { select: { status: true, balanceAfter: true } },
    },
  });

  // Find the index of the most recent full settlement or settlement that cleared the balance to 0:
  let lastFullSettlementIndex = -1;
  for (let i = 0; i < candidateEntries.length; i++) {
    const entry = candidateEntries[i];
    if (
      entry.settlement &&
      (entry.settlement.status === 'FULL' || BigInt(entry.settlement.balanceAfter) === 0n)
    ) {
      lastFullSettlementIndex = i;
    }
  }

  const activeEntries = lastFullSettlementIndex !== -1
    ? candidateEntries.slice(lastFullSettlementIndex + 1)
    : candidateEntries;

  const activeTotals = summarize(activeEntries);

  return {
    partner,
    balance: overallBalance,
    direction: balanceDirection(overallBalance),
    totals: {
      totalLent: activeTotals.totalLent,
      totalProductValue: activeTotals.totalDelivered,
      receivedPayments: activeTotals.totalReceived,
      outgoingPayments: activeTotals.totalPaidOut,
      transactionCount: activeTotals.count,
    },
    netFlow: activeTotals.totalLent + activeTotals.totalPaidOut - activeTotals.totalDelivered - activeTotals.totalReceived,
    firstOpenDate,
    closedPeriod,
    recentEntries,
  };
}

/** Server-computed monthly subtotals — the browser never adds money itself. */
export function monthlyTotals(entries = []) {
  const months = new Map();
  for (const entry of entries) {
    const key = toISODate(entry.entryDate).slice(0, 7);
    if (!months.has(key)) months.set(key, { month: key, ...summarize([]) });
    const bucket = months.get(key);
    if (!entry.voidedAt) {
      bucket.count += 1;
      switch (entry.type) {
        case 'LEND': bucket.totalLent += BigInt(entry.amount); break;
        case 'PRODUCT': bucket.totalDelivered += BigInt(entry.amount); break;
        case 'SETTLE_IN': bucket.totalReceived += BigInt(entry.amount); break;
        case 'SETTLE_OUT': bucket.totalPaidOut += BigInt(entry.amount); break;
        default: break;
      }
    }
  }
  return [...months.values()].reverse();
}

/** Compute a settlement preview for any custom [start, end] period of one partner. */
export async function buildPeriodPreview(startValue, endValue, {
  client = prisma,
  partnerId,
  openingBalance = 0n,
  withDetails = false,
} = {}) {
  const { startDate, endDate } = assertRange(startValue, endValue);
  const startISO = toISODate(startDate);
  const endISO = toISODate(endDate);

  const [beforeGroups, periodEntries, previousClosing] = await Promise.all([
    client.entry.groupBy({
      by: ['type'],
      where: { partnerId, voidedAt: null, entryDate: { lt: startDate } },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    fetchEntries({ partnerId, from: startISO, to: endISO, withDetails, client }),
    client.periodClosing.findFirst({
      where: { partnerId, status: 'ACTIVE', periodEnd: { lt: startDate } },
      orderBy: { periodEnd: 'desc' },
      select: { id: true, closingBalance: true },
    }),
  ]);

  const totals = summarize(periodEntries);
  const signedSum = totals.totalLent + totals.totalPaidOut - totals.totalDelivered - totals.totalReceived;
  const opening = balanceFromTotals(totalsFromGroups(beforeGroups), openingBalance);
  const settlementAmount = totals.totalReceived - totals.totalPaidOut;

  return {
    partnerId,
    periodStart: startDate,
    periodEnd: endDate,
    startDate: startISO,
    endDate: endISO,
    openingBalance: opening,
    previousClosingId: previousClosing?.id || null,
    previousClosingBalance: previousClosing?.closingBalance ?? null,
    totalLent: totals.totalLent,
    totalDelivered: totals.totalDelivered,
    totalReceived: totals.totalReceived,
    totalPaidOut: totals.totalPaidOut,
    settlementAmount,
    netBeforeSettlement: opening + signedSum,
    closingBalance: opening + signedSum,
    transactionCount: totals.count,
    entries: periodEntries,
  };
}

/** Convert a preview (bigints) into a JSON-safe snapshot stored on a closing. */
export function previewToSnapshot(preview) {
  return {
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
    generatedAt: new Date().toISOString(),
  };
}

function isUniqueViolation(error) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function existingEntry(id, partnerId, client = prisma) {
  const row = await client.entry.findUnique({ where: { id }, include: ENTRY_INCLUDE });
  if (!row) return null;
  if (row.partnerId !== partnerId) {
    throw conflict('CONFLICT', undefined, 'លេខសម្គាល់ប្រតិបត្តិការនេះត្រូវបានប្រើរួចហើយ');
  }
  return row;
}

/**
 * A repeated browser-generated id means the request was already handled.
 * The existing row is returned instead of writing a second row.
 */
async function runIdempotent({ id, partnerId, fn }) {
  if (id) {
    const existing = await existingEntry(id, partnerId);
    if (existing) return { row: existing, created: false };
  }
  try {
    return await fn();
  } catch (error) {
    if (id && isUniqueViolation(error)) {
      const existing = await existingEntry(id, partnerId);
      if (existing) return { row: existing, created: false };
    }
    throw error;
  }
}

function auditShape(row) {
  return {
    id: row.id,
    partnerId: row.partnerId,
    type: row.type,
    date: toISODate(row.entryDate),
    amount: row.amount.toString(),
    note: row.note ?? null,
    reference: row.reference ?? null,
  };
}

/** Create one LEND/PRODUCT entry without delivery lines (legacy /entries route). */
export async function createEntry({ id, partnerId, type, date, amount, note, reference, userId }) {
  const entryId = id || randomUUID();
  return runIdempotent({
    id,
    partnerId,
    fn: async () => prisma.$transaction(async (tx) => {
      await lockPartner(tx, partnerId);
      await getPartner(partnerId, tx);
      await assertNotClosed(date, tx, partnerId);
      const row = await tx.entry.create({
        data: {
          id: entryId,
          partnerId,
          type,
          entryDate: date,
          amount,
          note: note ?? null,
          reference: reference ?? null,
          createdById: userId,
        },
        include: ENTRY_INCLUDE,
      });
      await audit(userId, 'ENTRY_CREATE', 'Entry', row.id, {
        after: jsonSafe(auditShape(row)),
        partnerId,
      }, tx);
      return { row, created: true };
    }),
  });
}

/** Create one PRODUCT entry with server-computed multi-line delivery items. */
export async function createDelivery({ id, partnerId, date, note, reference, items, userId }) {
  const entryId = id || randomUUID();
  return runIdempotent({
    id,
    partnerId,
    fn: async () => prisma.$transaction(async (tx) => {
      await lockPartner(tx, partnerId);
      await getPartner(partnerId, tx);
      await assertNotClosed(date, tx, partnerId);

      const computed = [];
      for (const [index, item] of items.entries()) {
        let product = null;
        if (item.productId) {
          product = await tx.product.findFirst({ where: { id: item.productId, isActive: true } });
          if (!product) throw badRequest('PRODUCT_NOT_FOUND', { [`items.${index}.productId`]: 'រកមិនឃើញទំនិញនេះទេ' });
        }
        const quantity = parseQuantity(item.quantity, `items.${index}.quantity`);
        if (quantity.scaled % 1000n !== 0n) {
          throw badRequest('VALIDATION_ERROR', { [`items.${index}.quantity`]: 'សូមបញ្ចូលបរិមាណជាលេខគត់' });
        }
        const rawLineTotal = item.lineTotal ?? item.amount ?? null;
        let unitPrice;
        let lineTotal;
        if (rawLineTotal !== null && rawLineTotal !== undefined) {
          lineTotal = parseAmount(rawLineTotal, { field: `items.${index}.lineTotal`, allowZero: true });
          unitPrice = item.unitPrice !== undefined && item.unitPrice !== null
            ? parseAmount(item.unitPrice, { field: `items.${index}.unitPrice`, allowZero: true })
            : 0n;
        } else {
          unitPrice = item.unitPrice !== undefined && item.unitPrice !== null
            ? parseAmount(item.unitPrice, { field: `items.${index}.unitPrice`, allowZero: true })
            : (product?.defaultUnitPrice == null ? null : BigInt(product.defaultUnitPrice));
          if (unitPrice === null) {
            throw badRequest('VALIDATION_ERROR', { [`items.${index}.lineTotal`]: 'សូមបញ្ចូលប្រាក់នៃទំនិញ' });
          }
          lineTotal = lineTotalFromScaled(quantity.scaled, unitPrice);
        }
        const productName = product?.name || String(item.productName || '').trim() || 'ទំនិញ';
        computed.push({
          productId: product?.id ?? null,
          productName,
          unit: product?.unit ?? item.unit ?? null,
          quantity: (quantity.scaled / 1000n).toString(),
          unitPrice,
          lineTotal,
          sortOrder: index,
          note: item.note ?? null,
        });
      }

      const totalAmount = computed.reduce((sum, item) => sum + item.lineTotal, 0n);
      if (totalAmount <= 0n) {
        throw badRequest('VALIDATION_ERROR', { items: 'តម្លៃទំនិញសរុបត្រូវធំជាង ០' });
      }

      const row = await tx.entry.create({
        data: {
          id: entryId,
          partnerId,
          type: 'PRODUCT',
          entryDate: date,
          amount: totalAmount,
          note: note ?? null,
          reference: reference ?? null,
          createdById: userId,
          deliveryItems: { create: computed },
        },
        include: ENTRY_INCLUDE,
      });
      await audit(userId, 'DELIVERY_CREATE', 'Entry', row.id, {
        after: jsonSafe({ ...auditShape(row), items: computed.map((item) => ({ ...item, unitPrice: item.unitPrice.toString(), lineTotal: item.lineTotal.toString() })) }),
        partnerId,
      }, tx);
      return { row, created: true };
    }),
  });
}

/**
 * Create a SETTLE_IN / SETTLE_OUT entry plus its payment detail.
 * `fullBalance` clears the exact outstanding balance; otherwise `amount` is a
 * partial payment and the residual carries forward.
 */
export async function createSettlement({
  id,
  partnerId,
  date,
  amount = null,
  direction = null,
  method = 'cash',
  note = null,
  reference = null,
  periodClosingId = null,
  userId,
  fullBalance = false,
}) {
  const entryId = id || randomUUID();
  return runIdempotent({
    id,
    partnerId,
    fn: async () => prisma.$transaction(async (tx) => {
      await lockPartner(tx, partnerId);
      const partner = await getPartner(partnerId, tx);
      await assertNotClosed(date, tx, partnerId);

      const balanceBefore = await getPartnerBalance(partnerId, tx, { partner });

      let settledAmount = amount;
      if (fullBalance) {
        if (balanceBefore === 0n) throw new AppError('NOTHING_TO_SETTLE', 409);
        settledAmount = balanceBefore > 0n ? balanceBefore : -balanceBefore;
      }
      if (settledAmount == null || settledAmount <= 0n) {
        throw badRequest('VALIDATION_ERROR', { amount: 'តម្លៃត្រូវធំជាង ០' });
      }

      let settledDirection = direction;
      if (!settledDirection) {
        if (balanceBefore === 0n) {
          throw badRequest('VALIDATION_ERROR', { direction: 'សូមជ្រើសរើសទិសដៅទូទាត់' });
        }
        settledDirection = balanceBefore > 0n ? 'PARTNER_TO_DAD' : 'DAD_TO_PARTNER';
      }
      if (settledDirection !== 'PARTNER_TO_DAD' && settledDirection !== 'DAD_TO_PARTNER') {
        throw badRequest('VALIDATION_ERROR', { direction: 'ទិសដៅទូទាត់មិនត្រឹមត្រូវ' });
      }

      if (periodClosingId) {
        const closing = await tx.periodClosing.findFirst({ where: { id: periodClosingId, partnerId } });
        if (!closing) throw notFound();
      }

      const type = settledDirection === 'PARTNER_TO_DAD' ? 'SETTLE_IN' : 'SETTLE_OUT';
      const balanceAfter = balanceBefore + signedAmount(type, settledAmount);
      const status = balanceAfter === 0n ? 'FULL' : 'PARTIAL';

      const row = await tx.entry.create({
        data: {
          id: entryId,
          partnerId,
          type,
          entryDate: date,
          amount: settledAmount,
          note: note ?? null,
          reference: reference ?? null,
          createdById: userId,
          settlement: {
            create: {
              partnerId,
              direction: settledDirection,
              amount: settledAmount,
              method,
              status,
              balanceAfter,
              periodClosingId: periodClosingId ?? null,
              note: note ?? null,
              reference: reference ?? null,
            },
          },
        },
        include: ENTRY_INCLUDE,
      });

      await audit(userId, 'SETTLEMENT_CREATE', 'Settlement', row.settlement.id, {
        after: jsonSafe({ ...auditShape(row), direction: settledDirection, status, balanceAfter: balanceAfter.toString() }),
        metadata: { balanceBefore: balanceBefore.toString(), balanceAfter: balanceAfter.toString() },
        partnerId,
      }, tx);
      return { row, created: true, balanceBefore, balanceAfter };
    }),
  });
}

/** Clear a partner's balance with ONE entry for its full amount. */
export async function settlePartner({ partnerId, id, date, note, userId }) {
  return createSettlement({ partnerId, id, date, note, userId, fullBalance: true });
}

/** Soft-delete an entry and record who voided it and why. */
export async function voidEntry({ partnerId, id, reason, userId }) {
  return prisma.$transaction(async (tx) => {
    await lockPartner(tx, partnerId);
    const row = await tx.entry.findFirst({ where: { id, partnerId }, include: ENTRY_INCLUDE });
    if (!row || row.voidedAt) throw notFound();
    await assertNotClosed(row.entryDate, tx, partnerId);
    const updated = await tx.entry.update({
      where: { id: row.id },
      data: { voidedAt: new Date(), voidedById: userId, voidReason: reason ?? null },
      include: ENTRY_INCLUDE,
    });
    await audit(userId, 'ENTRY_VOID', 'Entry', row.id, {
      before: jsonSafe(auditShape(row)),
      after: jsonSafe({ ...auditShape(updated), voidedAt: updated.voidedAt, voidReason: updated.voidReason }),
      metadata: { reason: reason ?? null },
      partnerId,
    }, tx);
    return updated;
  });
}
