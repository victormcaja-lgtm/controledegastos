import { describe, expect, it } from 'vitest';
import { buildSpendingReport, type TotalsByMonth } from './spending.calculator.js';

const categories = [
  { id: 'comida', name: 'Comida', color: '#1', parentId: null },
  { id: 'fixos', name: 'Gastos fixos', color: '#2', parentId: null },
  { id: 'seguro', name: 'Seguro', color: '#3', parentId: 'fixos' },
  { id: 'internet', name: 'Internet', color: '#4', parentId: 'fixos' },
  { id: 'transporte', name: 'Transporte', color: '#5', parentId: null },
];

function totals(entries: Record<string, Record<string, number>>): TotalsByMonth {
  return new Map(
    Object.entries(entries).map(([month, values]) => [month, new Map(Object.entries(values))]),
  );
}

describe('buildSpendingReport', () => {
  const data = totals({
    '2026-09': { comida: 50_000, seguro: 20_000, internet: 10_000, transporte: 10_000 },
    '2026-10': { comida: 50_000, seguro: 20_000, internet: 10_000, transporte: 10_000 },
    '2026-11': { comida: 50_000, seguro: 20_000, internet: 10_000, transporte: 10_000 },
    '2026-12': { comida: 90_000, seguro: 20_000, internet: 10_000, transporte: 9_000 },
  });

  it('ranqueia por grupo somando os itens e calcula o percentual do mês', () => {
    const report = buildSpendingReport({ month: '2026-12', categories, totals: data });
    expect(report.totalCents).toBe(129_000);
    expect(report.groups.map((g) => [g.name, g.totalCents, g.percent])).toEqual([
      ['Comida', 90_000, 70],
      ['Gastos fixos', 30_000, 23],
      ['Transporte', 9_000, 7],
    ]);
    expect(report.groups[1]!.children.map((c) => c.name)).toEqual(['Seguro', 'Internet']);
  });

  it('compara com o mês anterior e a média de 3 meses e aponta o aumento', () => {
    const report = buildSpendingReport({ month: '2026-12', categories, totals: data });
    const comida = report.groups[0]!;
    expect(comida).toMatchObject({
      previousCents: 50_000,
      averageCents: 50_000,
      deltaCents: 40_000,
      increased: true,
    });
    expect(report.groups[2]!.increased).toBe(false);
    expect(report.increases).toEqual([
      {
        categoryId: 'comida',
        name: 'Comida',
        totalCents: 90_000,
        averageCents: 50_000,
        deltaCents: 40_000,
      },
    ]);
    expect(report.summary).toContain('Comida');
    expect(report.averageTotalCents).toBe(90_000);
  });

  it('não aponta aumento pequeno (menos de R$ 20) nem sem histórico', () => {
    const small = buildSpendingReport({
      month: '2026-12',
      categories,
      totals: totals({
        '2026-09': { transporte: 8_000 },
        '2026-10': { transporte: 8_000 },
        '2026-11': { transporte: 8_000 },
        '2026-12': { transporte: 9_000 },
      }),
    });
    expect(small.groups[0]!.increased).toBe(false);

    const fresh = buildSpendingReport({
      month: '2026-12',
      categories,
      totals: totals({ '2026-12': { comida: 10_000 } }),
    });
    expect(fresh.groups[0]).toMatchObject({ averageCents: null, increased: false });
    expect(fresh.summary).toBe('Ainda não há meses anteriores para comparar.');
  });

  it('traz a tendência dos últimos 6 meses', () => {
    const report = buildSpendingReport({ month: '2026-12', categories, totals: data });
    expect(report.trend.map((t) => t.month)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(report.trend.at(-1)!.totalCents).toBe(129_000);
  });
});
