import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/shared/infra/database/prisma.js';
import { addMonths, currentMonthRef } from '@grana/shared';

/**
 * Reformulação — fase 1: categorias em grupo, edição de lançamento e
 * "recomeçar do zero". Usa um usuário novo para não depender do seed.
 */
let app: FastifyInstance;
let adminToken: string;
let adminId: string;
let userToken: string;
let userId: string;

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@grana.app';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'TrocaEssaSenha123';
const TODAY = new Date().toISOString().slice(0, 10);

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

type Category = { id: string; name: string; kind: string; parentId: string | null };

async function login(email: string, password: string) {
  return app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
}

async function categories(token = userToken): Promise<Category[]> {
  const response = await app.inject({
    method: 'GET',
    url: '/api/categories',
    headers: auth(token),
  });
  return response.json();
}

const byName = (list: Category[], name: string) => list.find((c) => c.name === name)!;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const admin = (await login(ADMIN_EMAIL, ADMIN_PASSWORD)).json();
  adminToken = admin.accessToken;
  adminId = admin.user.id;

  const email = `categorias-${Date.now()}@grana.app`;
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: auth(adminToken),
    payload: { name: 'Categorias', email, password: 'SenhaForte123', role: 'USER' },
  });
  userId = created.json().id;
  userToken = (await login(email, 'SenhaForte123')).json().accessToken;
});

afterAll(async () => {
  await app.inject({
    method: 'DELETE',
    url: `/api/admin/users/${userId}`,
    headers: auth(adminToken),
  });
  await app.close();
  await prisma.$disconnect();
});

describe('categorias padrão', () => {
  it('conta nova nasce com entradas, saídas e o grupo Gastos fixos', async () => {
    const list = await categories();
    const names = list.map((c) => c.name).sort();
    expect(names).toEqual(
      [
        'Comida',
        'Entrada fixa',
        'Entrada variável',
        'Gastos fixos',
        'Internet',
        'Juros / empréstimos',
        'Outras despesas',
        'Ração Brida',
        'Ração Quitinha',
        'Seguro',
        'Transporte',
      ].sort(),
    );

    const group = byName(list, 'Gastos fixos');
    const children = list.filter((c) => c.parentId === group.id).map((c) => c.name);
    expect(children.sort()).toEqual(
      ['Internet', 'Outras despesas', 'Ração Brida', 'Ração Quitinha', 'Seguro'].sort(),
    );
    expect(byName(list, 'Entrada fixa')).toMatchObject({ kind: 'INCOME', parentId: null });
  });

  it('cria item dentro de um grupo, mas não dentro de um item', async () => {
    const list = await categories();
    const group = byName(list, 'Gastos fixos');

    const created = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: auth(userToken),
      payload: { name: 'Academia', kind: 'EXPENSE', parentId: group.id },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().parentId).toBe(group.id);

    const nested = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: auth(userToken),
      payload: { name: 'Plano', kind: 'EXPENSE', parentId: byName(list, 'Seguro').id },
    });
    expect(nested.statusCode).toBe(422);

    const wrongKind = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: auth(userToken),
      payload: { name: 'Freela', kind: 'INCOME', parentId: group.id },
    });
    expect(wrongKind.statusCode).toBe(422);
  });
});

describe('lançamento', () => {
  it('busca, edita (inclusive o tipo) e recusa categoria do tipo errado', async () => {
    const list = await categories();
    const created = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      headers: auth(userToken),
      payload: {
        type: 'EXPENSE',
        amountCents: 4_500,
        categoryId: byName(list, 'Comida').id,
        occurredOn: TODAY,
        note: 'Almoço',
      },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/transactions/${id}`,
      headers: auth(userToken),
    });
    expect(fetched.json()).toMatchObject({ id, note: 'Almoço', amountCents: 4_500 });

    const mismatch = await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${id}`,
      headers: auth(userToken),
      payload: { type: 'INCOME' },
    });
    expect(mismatch.statusCode).toBe(422);

    const switched = await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${id}`,
      headers: auth(userToken),
      payload: {
        type: 'INCOME',
        categoryId: byName(list, 'Entrada variável').id,
        amountCents: 9_000,
        note: 'Venda',
      },
    });
    expect(switched.statusCode).toBe(200);
    expect(switched.json()).toMatchObject({
      type: 'INCOME',
      amountCents: 9_000,
      note: 'Venda',
      category: { name: 'Entrada variável' },
    });
  });
});

describe('recomeçar do zero', () => {
  it('exige a palavra de confirmação', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/finance/reset',
      headers: auth(userToken),
      payload: { confirm: 'apagar' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('apaga todo o financeiro da conta, recria as categorias e não toca em outra conta', async () => {
    const list = await categories();
    const seguro = byName(list, 'Seguro');

    await app.inject({
      method: 'POST',
      url: '/api/bills',
      headers: auth(userToken),
      payload: { name: 'Seguro do carro', categoryId: seguro.id, amountCents: 20_000, dueDay: 5 },
    });
    const card = await app.inject({
      method: 'POST',
      url: '/api/cards',
      headers: auth(userToken),
      payload: { name: 'Cartão', closingDay: 3, dueDay: 10 },
    });
    await app.inject({
      method: 'POST',
      url: `/api/cards/${card.json().id}/purchases`,
      headers: auth(userToken),
      payload: { amountCents: 3_000, purchasedOn: TODAY, categoryId: byName(list, 'Comida').id },
    });
    await app.inject({
      method: 'POST',
      url: '/api/incomes',
      headers: auth(userToken),
      payload: { name: 'Salário', amountCents: 500_000, receiptDay: 5 },
    });
    await app.inject({
      method: 'POST',
      url: '/api/goals',
      headers: auth(userToken),
      payload: { name: 'Reserva', targetCents: 100_000, savedCents: 0, featured: false },
    });
    await app.inject({
      method: 'POST',
      url: '/api/debts',
      headers: auth(userToken),
      payload: { name: 'Celular', installmentCents: 5_000, totalInstallments: 3 },
    });
    await app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: auth(userToken),
      payload: { openingBalanceCents: 100_000, openingDate: TODAY, roundCents: true },
    });

    const adminBefore = await prisma.transaction.count({ where: { userId: adminId } });

    const reset = await app.inject({
      method: 'POST',
      url: '/api/finance/reset',
      headers: auth(userToken),
      payload: { confirm: 'APAGAR' },
    });
    expect(reset.statusCode).toBe(204);

    const counts = await Promise.all([
      prisma.transaction.count({ where: { userId } }),
      prisma.bill.count({ where: { userId } }),
      prisma.card.count({ where: { userId } }),
      prisma.cardPurchase.count({ where: { userId } }),
      prisma.income.count({ where: { userId } }),
      prisma.goal.count({ where: { userId } }),
      prisma.debt.count({ where: { userId } }),
    ]);
    expect(counts).toEqual([0, 0, 0, 0, 0, 0, 0]);

    const after = await categories();
    expect(after).toHaveLength(11);
    expect(after.some((c) => c.name === 'Academia')).toBe(false);

    const settings = await app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: auth(userToken),
    });
    expect(settings.json()).toMatchObject({ openingDate: null, roundCents: false });

    // A sessão continua valendo e a outra conta não perdeu nada.
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(userToken) });
    expect(me.statusCode).toBe(200);
    expect(await prisma.transaction.count({ where: { userId: adminId } })).toBe(adminBefore);

    const dashboard = await app.inject({
      method: 'GET',
      url: `/api/dashboard?month=${currentMonthRef()}`,
      headers: auth(userToken),
    });
    expect(dashboard.json().incomeCents).toBe(0);
  });
});

describe('onde estou gastando', () => {
  it('agrupa Gastos fixos, compara com a média e aponta o aumento', async () => {
    const list = await categories();
    const month = currentMonthRef();
    const day = (ref: string) => `${ref}-01`;
    const post = (payload: object) =>
      app.inject({ method: 'POST', url: '/api/transactions', headers: auth(userToken), payload });

    for (const offset of [1, 2, 3]) {
      await post({
        type: 'EXPENSE',
        amountCents: 10_000,
        categoryId: byName(list, 'Comida').id,
        occurredOn: day(addMonths(month, -offset)),
        note: 'Mercado',
      });
    }
    await post({
      type: 'EXPENSE',
      amountCents: 30_000,
      categoryId: byName(list, 'Comida').id,
      occurredOn: day(month),
      note: 'Mercado',
    });
    await post({
      type: 'EXPENSE',
      amountCents: 5_000,
      categoryId: byName(list, 'Seguro').id,
      occurredOn: day(month),
      note: 'Seguro',
    });

    const response = await app.inject({
      method: 'GET',
      url: `/api/reports/spending?month=${month}`,
      headers: auth(userToken),
    });
    expect(response.statusCode).toBe(200);
    const report = response.json();
    expect(report.totalCents).toBe(35_000);
    expect(report.groups.map((g: { name: string }) => g.name)).toEqual(['Comida', 'Gastos fixos']);
    expect(report.groups[1].children[0]).toMatchObject({ name: 'Seguro', totalCents: 5_000 });
    expect(report.groups[0]).toMatchObject({ averageCents: 10_000, increased: true });
    expect(report.increases[0]).toMatchObject({ name: 'Comida', deltaCents: 20_000 });
    expect(report.trend).toHaveLength(6);
  });
});
