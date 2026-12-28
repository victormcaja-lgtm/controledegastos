import {
  addMonths,
  formatMoney,
  monthLabel,
  monthNameShort,
  percentOf,
  type MonthRef,
  type SpendingItem,
  type SpendingReport,
} from '@grana/shared';

/**
 * "Onde estou gastando mais": ranking por grupo (Gastos fixos soma Seguro,
 * Internet...) e por categoria, com a comparação que muda comportamento — o mês
 * anterior e a média dos 3 meses anteriores. Função pura.
 */

export interface CategoryInfo {
  id: string;
  name: string;
  color: string;
  parentId: string | null;
}

/** Total gasto por categoria (id → centavos) em cada mês. */
export type TotalsByMonth = Map<MonthRef, Map<string, number>>;

/** Aumento relevante: 20% acima da média E pelo menos R$ 20 a mais. */
export const INCREASE_RATIO = 1.2;
export const INCREASE_MIN_CENTS = 2_000;
export const AVERAGE_MONTHS = 3;
export const TREND_MONTHS = 6;

function sumOf(map: Map<string, number> | undefined, ids: string[]): number {
  if (!map) return 0;
  return ids.reduce((sum, id) => sum + (map.get(id) ?? 0), 0);
}

function compare(
  totals: TotalsByMonth,
  month: MonthRef,
  ids: string[],
): Pick<
  SpendingItem,
  'totalCents' | 'previousCents' | 'averageCents' | 'deltaCents' | 'increased'
> {
  const totalCents = sumOf(totals.get(month), ids);
  const previousCents = sumOf(totals.get(addMonths(month, -1)), ids);
  const history = Array.from({ length: AVERAGE_MONTHS }, (_, index) =>
    sumOf(totals.get(addMonths(month, -(index + 1))), ids),
  );
  const hasHistory = history.some((value) => value > 0);
  const averageCents = hasHistory
    ? Math.round(history.reduce((sum, value) => sum + value, 0) / AVERAGE_MONTHS)
    : null;
  const deltaCents = averageCents === null ? null : totalCents - averageCents;
  const increased =
    averageCents !== null &&
    totalCents > averageCents * INCREASE_RATIO &&
    totalCents - averageCents >= INCREASE_MIN_CENTS;
  return { totalCents, previousCents, averageCents, deltaCents, increased };
}

export function buildSpendingReport(input: {
  month: MonthRef;
  categories: CategoryInfo[];
  totals: TotalsByMonth;
}): SpendingReport {
  const { month, categories, totals } = input;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const topOf = (id: string) => {
    const category = byId.get(id);
    return category?.parentId && byId.has(category.parentId) ? category.parentId : id;
  };

  // Toda categoria que teve gasto em algum mês da janela aparece no ranking.
  const touched = new Set<string>();
  for (const map of totals.values()) for (const [id, cents] of map) if (cents > 0) touched.add(id);

  const groupIds = [...new Set([...touched].map(topOf))];
  const current = totals.get(month);
  const monthTotal = [...(current?.values() ?? [])].reduce((sum, cents) => sum + cents, 0);

  const toItem = (id: string, ids: string[]): SpendingItem => {
    const category = byId.get(id);
    const comparison = compare(totals, month, ids);
    return {
      categoryId: id,
      name: category?.name ?? 'Sem categoria',
      color: category?.color ?? 'oklch(0.62 0.02 90)',
      percent: percentOf(comparison.totalCents, Math.max(monthTotal, 1)),
      ...comparison,
      children: [],
    };
  };

  const groups = groupIds
    .map((groupId) => {
      const childIds = [...touched].filter((id) => id !== groupId && topOf(id) === groupId);
      const item = toItem(groupId, [groupId, ...childIds]);
      item.children = childIds
        .map((childId) => toItem(childId, [childId]))
        .filter((child) => child.totalCents > 0 || child.previousCents > 0)
        .sort((a, b) => b.totalCents - a.totalCents);
      return item;
    })
    .filter((group) => group.totalCents > 0 || group.previousCents > 0)
    .sort((a, b) => b.totalCents - a.totalCents || b.previousCents - a.previousCents);

  // Aumentos: no nível em que a pessoa age (o item, quando o grupo tem itens).
  const increases = groups
    .flatMap((group) => (group.children.length > 0 ? group.children : [group]))
    .filter((item) => item.increased)
    .sort((a, b) => (b.deltaCents ?? 0) - (a.deltaCents ?? 0))
    .map((item) => ({
      categoryId: item.categoryId,
      name: item.name,
      totalCents: item.totalCents,
      averageCents: item.averageCents ?? 0,
      deltaCents: item.deltaCents ?? 0,
    }));

  const allIds = [...touched];
  const total = compare(totals, month, allIds);

  const trend = Array.from({ length: TREND_MONTHS }, (_, index) => {
    const ref = addMonths(month, index - (TREND_MONTHS - 1));
    return { month: ref, label: monthNameShort(ref), totalCents: sumOf(totals.get(ref), allIds) };
  });

  return {
    month,
    monthLabel: monthLabel(month),
    totalCents: total.totalCents,
    previousTotalCents: total.previousCents,
    averageTotalCents: total.averageCents,
    groups,
    increases,
    trend,
    summary: summarize(total.totalCents, total.averageCents, increases),
  };
}

function summarize(
  totalCents: number,
  averageCents: number | null,
  increases: SpendingReport['increases'],
): string {
  if (totalCents === 0) return 'Nenhum gasto neste mês ainda.';
  if (averageCents === null) return 'Ainda não há meses anteriores para comparar.';
  const top = increases[0];
  if (top) {
    return `${top.name} está ${formatMoney(top.deltaCents)} acima da sua média de ${AVERAGE_MONTHS} meses.`;
  }
  const delta = totalCents - averageCents;
  if (delta <= 0) {
    return `Você está gastando ${formatMoney(-delta)} a menos que a sua média de ${AVERAGE_MONTHS} meses.`;
  }
  return `Seus gastos estão ${formatMoney(delta)} acima da média, sem nenhuma categoria disparando.`;
}
