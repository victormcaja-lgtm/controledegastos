import {
  addMonths,
  currentMonthRef,
  monthsBetween,
  toMonthRef,
  type MonthRef,
  type SpendingReport,
} from '@grana/shared';
import { isBillFinished } from '../domain/budget.calculator.js';
import { installmentsOf } from '../domain/card.calculator.js';
import {
  AVERAGE_MONTHS,
  TREND_MONTHS,
  buildSpendingReport,
  type TotalsByMonth,
} from '../domain/spending.calculator.js';
import type {
  BillRepository,
  CardRepository,
  CategoryRepository,
  TransactionRepository,
} from '../domain/ports.js';
import { toISODate } from '../infra/finance.mappers.js';

/**
 * Onde estou gastando: soma, por categoria e por mês, os gastos lançados, as
 * contas fixas da competência (menos as dispensadas) e as parcelas de cartão
 * que vencem no mês — a mesma base do relatório por categoria.
 */
export class GetSpendingReportUseCase {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly bills: BillRepository,
    private readonly cards: CardRepository,
    private readonly categories: CategoryRepository,
  ) {}

  async execute(userId: string, month: MonthRef = currentMonthRef()): Promise<SpendingReport> {
    const window = Math.max(TREND_MONTHS, AVERAGE_MONTHS + 1);
    const months = Array.from({ length: window }, (_, index) =>
      addMonths(month, index - (window - 1)),
    );

    const [categories, bills, payments, cards, purchases, ...monthly] = await Promise.all([
      this.categories.listByUser(userId, { includeArchived: true }),
      this.bills.listActive(userId),
      this.bills.paymentsSince(userId, months[0]!),
      this.cards.listByUser(userId),
      this.cards.listPurchases(userId),
      ...months.map((ref) => this.transactions.listForMonth(userId, ref)),
    ]);

    const waived = new Set(
      payments.filter((p) => p.status === 'WAIVED').map((p) => `${p.billId}|${p.month}`),
    );
    const cardById = new Map(cards.map((card) => [card.id, card]));
    const totals: TotalsByMonth = new Map(months.map((ref) => [ref, new Map<string, number>()]));
    const add = (ref: MonthRef, categoryId: string, cents: number) => {
      const map = totals.get(ref);
      if (!map) return;
      map.set(categoryId, (map.get(categoryId) ?? 0) + cents);
    };

    months.forEach((ref, index) => {
      for (const transaction of monthly[index]!) {
        if (transaction.type === 'EXPENSE')
          add(ref, transaction.category.id, transaction.amountCents);
      }
      for (const bill of bills) {
        const schedule = {
          startMonth: toMonthRef(bill.startMonth),
          totalInstallments: bill.totalInstallments,
        };
        if (monthsBetween(schedule.startMonth, ref) < 0 || isBillFinished(schedule, ref)) continue;
        if (waived.has(`${bill.id}|${ref}`)) continue;
        add(ref, bill.category.id, bill.amountCents);
      }
    });

    for (const purchase of purchases) {
      const card = cardById.get(purchase.cardId);
      if (!card) continue;
      for (const installment of installmentsOf(card, {
        id: purchase.id,
        amountCents: purchase.amountCents,
        installments: purchase.installments,
        purchasedOn: toISODate(purchase.purchasedOn),
      })) {
        add(installment.dueDate.slice(0, 7), purchase.category.id, installment.amountCents);
      }
    }

    return buildSpendingReport({
      month,
      categories: categories.map((category) => ({
        id: category.id,
        name: category.name,
        color: category.color,
        parentId: category.parentId,
      })),
      totals,
    });
  }
}
