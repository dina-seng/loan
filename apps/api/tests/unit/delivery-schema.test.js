import { describe, expect, it, vi } from 'vitest';
import { deliveryCreateSchema } from '../../src/schemas.js';
import { deliveryItemJson } from '../../src/serialize.js';

vi.mock('../../src/db.js', () => {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    partner: {
      findUnique: vi.fn().mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222', name: 'សុភី', openingBalance: 0n }),
    },
    periodClosing: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    product: {
      findFirst: vi.fn(),
    },
    entry: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }) => ({
        id: data.id,
        partnerId: data.partnerId,
        type: data.type,
        entryDate: data.entryDate,
        amount: data.amount,
        note: data.note,
        reference: data.reference,
        voidedAt: null,
        voidReason: null,
        createdAt: new Date(),
        deliveryItems: data.deliveryItems.create.map((item, idx) => ({
          id: `item-${idx}`,
          ...item,
        })),
        settlement: null,
      })),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    },
  };
  return {
    prisma: {
      $transaction: vi.fn(async (fn) => fn(tx)),
      entry: tx.entry,
    },
    __tx: tx,
  };
});

import { createDelivery } from '../../src/ledger.js';
import { parseDate } from '../../src/dates.js';
import { __tx } from '../../src/db.js';

describe('delivery schema & creation without productId/productName', () => {
  it('accepts delivery items without productId or productName', () => {
    const result = deliveryCreateSchema.safeParse({
      deliveryDate: '2026-12-01',
      note: 'ជ័រកៅស៊ូ',
      items: [{ quantity: '39', lineTotal: '45000' }],
    });
    expect(result.success).toBe(true);
  });

  it('creates a delivery using direct lineTotal without multiplying by quantity', async () => {
    const partnerId = '22222222-2222-4222-8222-222222222222';
    const userId = '33333333-3333-4333-8333-333333333333';
    const { row, created } = await createDelivery({
      partnerId,
      date: parseDate('2026-12-01'),
      note: 'ជ័រកៅស៊ូ',
      items: [{ quantity: '39', lineTotal: '45000' }],
      userId,
    });

    expect(created).toBe(true);
    expect(row.amount).toBe(45000n);
    expect(__tx.product.findFirst).not.toHaveBeenCalled();
    expect(row.deliveryItems[0]).toEqual(expect.objectContaining({
      productId: null,
      productName: 'ទំនិញ',
      quantity: '39',
      unitPrice: 0n,
      lineTotal: 45000n,
    }));
  });

  it('enforces positive integer quantities in deliveryCreateSchema', () => {
    for (const quantity of ['39', 39, '1,250', '៣៩']) {
      const result = deliveryCreateSchema.safeParse({
        deliveryDate: '2026-12-01',
        items: [{ quantity, lineTotal: '45000' }],
      });
      expect(result.success).toBe(true);
      expect(Number.isInteger(result.data.items[0].quantity)).toBe(true);
      expect(result.data.items[0].quantity).toBeGreaterThan(0);
    }

    for (const quantity of ['39.5', 39.5, '2.500', '0', 0, '-5', -5, '', 'abc', null, true]) {
      const result = deliveryCreateSchema.safeParse({
        deliveryDate: '2026-12-01',
        items: [{ quantity, lineTotal: '45000' }],
      });
      expect(result.success).toBe(false);
    }
  });

  it('rejects fractional quantities in createDelivery', async () => {
    const partnerId = '22222222-2222-4222-8222-222222222222';
    const userId = '33333333-3333-4333-8333-333333333333';
    await expect(createDelivery({
      partnerId,
      date: parseDate('2026-12-01'),
      items: [{ quantity: '39.5', lineTotal: '45000' }],
      userId,
    })).rejects.toThrow();
  });

  it('serializes Prisma Decimal quantities as whole integers without .000', () => {
    const fakeDecimal = { toFixed: () => '755.000', toString: () => '755' };
    expect(deliveryItemJson({
      id: 'i1',
      productName: 'ទំនិញ',
      quantity: fakeDecimal,
      unitPrice: 3600n,
      lineTotal: 2718000n,
      sortOrder: 0,
    }).quantity).toBe('755');

    expect(deliveryItemJson({
      id: 'i2',
      productName: 'ទំនិញ',
      quantity: '1250.000',
      unitPrice: 0n,
      lineTotal: 45000n,
      sortOrder: 0,
    }).quantity).toBe('1250');
  });
});
