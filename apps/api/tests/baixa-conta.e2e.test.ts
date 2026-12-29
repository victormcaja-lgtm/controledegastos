import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/shared/infra/database/prisma.js';

/**
 * Dar baixa numa conta fixa tem de descontar do saldo de hoje.
 *
 * O relógio é fixado às 23h30 de Brasília de 28/12 — já é 29/12 em UTC. É a
 * hora em que mais se lança conta paga, e a baixa não pode cair "amanhã".
 */
let app: FastifyInstance;
let adminToken: string;
let userToken: string;
let userId: string;
let categoryId: string;

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@grana.app';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'TrocaEssaSenha123';
const TODAY = '2026-12-28';

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

async function login(email: string, password: string) {
  return app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
}

async function cashflow() {
  const response = await app.inject({
    method: 'GET',
    url: `/api/cashflow?from=2026-12-01&to=2026-12-31&today=${TODAY}`,
    headers: auth(userToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json();
}

async function todayBalance() {
  return (await cashflow()).todayBalanceCents as number;
}

async function createBill(name: string, dueDay: number, amountCents: number) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/bills',
    headers: auth(userToken),
    payload: { name, amountCents, dueDay, categoryId },
  });
  expect(response.statusCode).toBe(201);
  return response.json().id as string;
}

async function pay(billId: string) {
  const response = await app.inject({
    method: 'PUT',
    url: `/api/bills/${billId}/payment`,
    headers: auth(userToken),
    payload: { month: '2026-12', paid: true },
  });
  expect(response.statusCode).toBe(200);
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T23:30:00-03:00') });
  app = await buildApp();
  await app.ready();
  adminToken = (await login(ADMIN_EMAIL, ADMIN_PASSWORD)).json().accessToken;

  const email = `baixa-${Date.now()}@grana.app`;
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: auth(adminToken),
    payload: { name: 'Baixa de Conta', email, password: 'SenhaForte123', role: 'USER' },
  });
  userId = created.json().id;
  userToken = (await login(email, 'SenhaForte123')).json().accessToken;

  const categories = await app.inject({
    method: 'GET',
    url: '/api/categories',
    headers: auth(userToken),
  });
  categoryId = categories.json().find((c: { kind: string }) => c.kind === 'EXPENSE').id;

  const settings = await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    headers: auth(userToken),
    payload: { openingBalanceCents: 100_000, openingDate: '2026-12-20', dailyBudgetCents: 0 },
  });
  expect(settings.statusCode).toBe(200);
});

afterAll(async () => {
  await app.inject({
    method: 'DELETE',
    url: `/api/admin/users/${userId}`,
    headers: auth(adminToken),
  });
  await app.close();
  await prisma.$disconnect();
  vi.useRealTimers();
});

describe('baixa de conta fixa e meta', () => {
  it('conta que vence hoje, paga às 23h30, desconta do saldo de hoje', async () => {
    const billId = await createBill('Internet', 28, 10_000);
    const before = await cashflow();
    expect(before.todayBalanceCents).toBe(100_000);
    expect(before.currentMonth).toMatchObject({ obligationsCents: 10_000, freeCents: 90_000 });
    expect(before.currentMonth.pendingPayments).toHaveLength(1);

    await pay(billId);

    // O dinheiro sai do saldo e a conta sai das pendentes; a folga não muda,
    // porque a conta já estava reservada antes da baixa.
    const after = await cashflow();
    expect(after.todayBalanceCents).toBe(90_000);
    expect(after.currentMonth).toMatchObject({
      expenseCents: 10_000,
      obligationsCents: 0,
      freeCents: 90_000,
    });
    expect(after.currentMonth.pendingPayments).toHaveLength(0);
  });

  it('conta que venceu antes do saldo inicial e foi paga agora desconta do saldo', async () => {
    const billId = await createBill('Seguro', 10, 20_000);
    expect(await todayBalance()).toBe(90_000);
    await pay(billId);
    expect(await todayBalance()).toBe(70_000);
  });

  it('dinheiro guardado em meta às 23h30 sai do saldo de hoje', async () => {
    const goal = await app.inject({
      method: 'POST',
      url: '/api/goals',
      headers: auth(userToken),
      payload: { name: 'Reserva', targetCents: 100_000, savedCents: 0, featured: false },
    });
    const deposit = await app.inject({
      method: 'POST',
      url: `/api/goals/${goal.json().id}/deposits`,
      headers: auth(userToken),
      payload: { amountCents: 5_000 },
    });
    expect(deposit.statusCode).toBeLessThan(300);
    expect(await todayBalance()).toBe(65_000);
  });
});
