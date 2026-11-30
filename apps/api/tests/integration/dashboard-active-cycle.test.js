import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/db.js';
import { hashPassword } from '../../src/auth.js';

const app = createApp();
let agent;
let partner;

const withPartner = (partnerId) => ({ 'X-Partner-Id': partnerId });

async function clean() {
  await prisma.session.deleteMany();
  await prisma.settlement.deleteMany();
  await prisma.periodClosing.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.entry.deleteMany();
  await prisma.partner.deleteMany();
  await prisma.user.deleteMany();
}

beforeAll(async () => {
  if (!process.env.DATABASE_URL?.includes('test')) {
    throw new Error('Integration tests require TEST_DATABASE_URL pointing at a separate test database.');
  }
  await clean();
  partner = await prisma.partner.create({ data: { name: 'ដៃគូតេស្ត' } });
  await prisma.user.create({
    data: { username: 'dad', passwordHash: await hashPassword('test-pass-123'), displayName: 'ប៉ា' },
  });
  agent = request.agent(app);
  expect((await agent.post('/api/v1/auth/login').send({ username: 'dad', password: 'test-pass-123' })).status).toBe(200);
});

afterAll(async () => {
  await clean();
  await prisma.$disconnect();
});

describe('Dashboard Active Cycle vs Reports History Separation', () => {
  it('resets dashboard summary cards to 0 after full settlement, while reports preserves historical totals', async () => {
    // 1. Initial dashboard is 0
    const initialDash = (await agent.get('/api/v1/dashboard').set(withPartner(partner.id))).body.data;
    expect(initialDash.balance).toBe('0');
    expect(initialDash.direction).toBe('SETTLED');
    expect(initialDash.totals.totalLent).toBe('0');
    expect(initialDash.totals.totalProductValue).toBe('0');

    // 2. Record lending (៛33,333) and product delivery (៛1,344)
    const lendRes = await agent.post('/api/v1/entries')
      .set(withPartner(partner.id))
      .send({ id: randomUUID(), type: 'LEND', date: '2026-11-05', amount: '33333' });
    expect(lendRes.status).toBe(201);

    const deliveryRes = await agent.post('/api/v1/entries')
      .set(withPartner(partner.id))
      .send({ id: randomUUID(), type: 'PRODUCT', date: '2026-11-06', amount: '1344' });
    expect(deliveryRes.status).toBe(201);

    // 3. Verify all 3 dashboard summary cards are updated
    // Net balance: 33,333 - 1,344 = 31,989
    const activeDash = (await agent.get('/api/v1/dashboard').set(withPartner(partner.id))).body.data;
    expect(activeDash.balance).toBe('31989');
    expect(activeDash.direction).toBe('PARTNER_OWES_US');
    expect(activeDash.totals.totalLent).toBe('33333');
    expect(activeDash.totals.totalProductValue).toBe('1344');

    // 4. Record a full settlement (ការទូទាត់)
    const settleRes = await agent.post(`/api/v1/partners/${partner.id}/settle`)
      .send({ id: randomUUID(), date: '2026-11-10' });
    expect(settleRes.status).toBe(201);
    expect(settleRes.body.data.amount).toBe('31989');

    // 5. Verify all 3 summary numbers on the Main Dashboard immediately reset to ៛0
    const settledDash = (await agent.get('/api/v1/dashboard').set(withPartner(partner.id))).body.data;
    expect(settledDash.balance).toBe('0');
    expect(settledDash.direction).toBe('SETTLED');
    expect(settledDash.totals.totalLent).toBe('0');
    expect(settledDash.totals.totalProductValue).toBe('0');

    // 6. Querying the History/Reports endpoint for the same date range still shows full historical totals (៛33,333 and ៛1,344)
    const reportRes = (await agent.get('/api/v1/reports/summary?from=2026-11-01&to=2026-11-30')
      .set(withPartner(partner.id))).body.data;
    expect(reportRes.totalLent).toBe('33333');
    expect(reportRes.totalProductValue).toBe('1344');
    expect(reportRes.receivedPayments).toBe('31989');
    expect(reportRes.transactionCount).toBe(3);

    // 7. Verify new lending added after settlement accumulates only new unsettled amounts
    const nextLend = await agent.post('/api/v1/entries')
      .set(withPartner(partner.id))
      .send({ id: randomUUID(), type: 'LEND', date: '2026-11-15', amount: '50000' });
    expect(nextLend.status).toBe(201);

    const nextDash = (await agent.get('/api/v1/dashboard').set(withPartner(partner.id))).body.data;
    expect(nextDash.balance).toBe('50000');
    expect(nextDash.direction).toBe('PARTNER_OWES_US');
    expect(nextDash.totals.totalLent).toBe('50000');
    expect(nextDash.totals.totalProductValue).toBe('0');
  });
});
