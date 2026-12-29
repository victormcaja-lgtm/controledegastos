import {
  addMonths,
  daysInMonth,
  formatMoney,
  isoDateFromMonthDay,
  monthLabel,
  monthRefFromISODate,
  monthsBetween,
  type Cashflow,
  type CashflowDay,
  type CashflowEvent,
  type CashflowMonth,
  type MonthRef,
  type CurrentMonthSummary,
  type FinancialStatus,
  type OverdueBill,
  type PendingIncome,
  type PendingPayment,
} from '@grana/shared';

/**
 * Serviço de domínio do SALDO FUTURO. Função pura: entra dado bruto, sai o rio
 * de dinheiro dia a dia. Nada de banco aqui.
 *
 * Regras (as mesmas de `docs/PLANO-SALDO-FUTURO.md`):
 *  • `openingBalanceCents` é o saldo no INÍCIO do dia `openingDate`; tudo antes
 *    dessa data já está embutido nele e é ignorado.
 *  • Até hoje vale o que aconteceu: lançamentos, contas pagas (no dia da baixa),
 *    entradas fixas e faturas (consideradas recebidas/pagas no dia).
 *  • Depois de hoje é previsão: entradas fixas, contas a vencer, faturas e o
 *    gasto médio diário.
 *  • Conta vencida e sem baixa é ATRASADA: entra como saída pendente hoje e
 *    continua lá, dia após dia, até ser paga ou dispensada ("não vou pagar").
 *  • Não existe "fechar o mês": o saldo de 31/10 é o ponto de partida de 01/11.
 */

export interface CashflowInput {
  /** YYYY-MM-DD */
  today: string;
  openingDate: string;
  openingBalanceCents: number;
  transactions: Array<{
    id: string;
    date: string;
    type: 'INCOME' | 'EXPENSE';
    amountCents: number;
    label: string;
  }>;
  incomes: Array<{ id: string; name: string; amountCents: number; receiptDay: number }>;
  /** "Recebi" já dados: entrada fixa + competência. O lançamento em si está em `transactions`. */
  incomeReceipts?: Array<{ incomeId: string; month: MonthRef }>;
  /**
   * Entradas que vencem ANTES desta data contam como recebidas sem "Recebi"
   * (comportamento antigo). Ausente = todas contam como recebidas.
   */
  incomesConfirmedSince?: string;
  /** Só contas ativas. */
  bills: BillScheduleInput[];
  billPayments: BillPaymentInput[];
  cardInvoices: Array<{
    cardId: string;
    cardName: string;
    month: MonthRef;
    dueDate: string;
    totalCents: number;
  }>;
  goalDeposits: Array<{ goalId: string; goalName: string; date: string; amountCents: number }>;
  dailyAverageCents: number;
  /** Eventos hipotéticos (compra simulada). */
  extraEvents?: Array<{ date: string; label: string; amountCents: number }>;
  /** Termômetro: folga mínima (% das entradas do mês) para ficar verde. Padrão 20. */
  comfortMarginPercent?: number;
}

export interface BillScheduleInput {
  id: string;
  name: string;
  amountCents: number;
  dueDay: number;
  startMonth: MonthRef;
  totalInstallments: number | null;
}

export interface BillPaymentInput {
  billId: string;
  month: MonthRef;
  status: 'PAID' | 'WAIVED';
  amountCents: number;
  /** Dia em que a baixa foi feita. */
  paidOn: string;
}

/* ───────────────────────────── Datas ISO ────────────────────────────── */

const DAY_MS = 86_400_000;

export function addDaysISO(iso: string, amount: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + amount * DAY_MS).toISOString().slice(0, 10);
}

export function diffDaysISO(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function lastDayOfMonthISO(iso: string): string {
  const month = monthRefFromISODate(iso);
  return isoDateFromMonthDay(month, daysInMonth(month));
}

export function formatShortDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function maxISO(...values: string[]): string {
  return values.reduce((a, b) => (b > a ? b : a));
}

/* ──────────────────────────── Contas fixas ──────────────────────────── */

function billLabel(bill: BillScheduleInput, month: MonthRef): string {
  if (bill.totalInstallments === null) return bill.name;
  return `${bill.name} ${monthsBetween(bill.startMonth, month) + 1}/${bill.totalInstallments}`;
}

/** Competências em que a conta vigora, a partir de `fromMonth` até `toMonth`. */
function billMonths(bill: BillScheduleInput, fromMonth: MonthRef, toMonth: MonthRef): MonthRef[] {
  const months: MonthRef[] = [];
  let month = bill.startMonth > fromMonth ? bill.startMonth : fromMonth;
  while (month <= toMonth) {
    if (bill.totalInstallments !== null) {
      const number = monthsBetween(bill.startMonth, month) + 1;
      if (number > bill.totalInstallments) break;
    }
    months.push(month);
    month = addMonths(month, 1);
  }
  return months;
}

function paymentKey(billId: string, month: MonthRef): string {
  return `${billId}|${month}`;
}

/**
 * Contas vencidas (vencimento antes de hoje e a partir do saldo inicial) que
 * não têm baixa nem dispensa. As mais antigas primeiro.
 */
export function findOverdueBills(input: {
  today: string;
  openingDate: string;
  bills: BillScheduleInput[];
  billPayments: BillPaymentInput[];
}): OverdueBill[] {
  const settled = new Set(input.billPayments.map((p) => paymentKey(p.billId, p.month)));
  const overdue: OverdueBill[] = [];
  const openingMonth = monthRefFromISODate(input.openingDate);
  const currentMonth = monthRefFromISODate(input.today);

  for (const bill of input.bills) {
    for (const month of billMonths(bill, openingMonth, currentMonth)) {
      const dueDate = isoDateFromMonthDay(month, bill.dueDay);
      if (dueDate < input.openingDate || dueDate >= input.today) continue;
      if (settled.has(paymentKey(bill.id, month))) continue;
      overdue.push({
        billId: bill.id,
        name: bill.name,
        month,
        dueDate,
        amountCents: bill.amountCents,
        daysLate: diffDaysISO(dueDate, input.today),
        installmentNumber:
          bill.totalInstallments === null ? null : monthsBetween(bill.startMonth, month) + 1,
        totalInstallments: bill.totalInstallments,
      });
    }
  }

  return overdue.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}

/* ──────────────────────── Entradas fixas ("Recebi") ─────────────────── */

/**
 * Entradas fixas que ainda esperam "Recebi" até o fim do mês corrente: as
 * atrasadas (já deviam ter caído) e as que vencem até o último dia do mês.
 * Só contam as que vencem a partir do saldo inicial e da data de corte.
 */
export function findPendingIncomes(input: {
  today: string;
  openingDate: string;
  incomes: CashflowInput['incomes'];
  incomeReceipts?: CashflowInput['incomeReceipts'];
  incomesConfirmedSince?: string;
}): PendingIncome[] {
  if (!input.incomesConfirmedSince) return [];
  const since =
    input.incomesConfirmedSince > input.openingDate
      ? input.incomesConfirmedSince
      : input.openingDate;
  const receipts = new Set(
    (input.incomeReceipts ?? []).map((receipt) => paymentKey(receipt.incomeId, receipt.month)),
  );
  const lastDay = lastDayOfMonthISO(input.today);
  const pending: PendingIncome[] = [];

  for (
    let month = monthRefFromISODate(since);
    month <= monthRefFromISODate(input.today);
    month = addMonths(month, 1)
  ) {
    for (const income of input.incomes) {
      const date = isoDateFromMonthDay(month, income.receiptDay);
      if (date < since || date > lastDay) continue;
      if (receipts.has(paymentKey(income.id, month))) continue;
      pending.push({
        incomeId: income.id,
        name: income.name,
        month,
        dueDate: date,
        amountCents: income.amountCents,
        late: date < input.today,
      });
    }
  }

  return pending.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}

/* ─────────────────────────────── Projeção ───────────────────────────── */

export function projectCashFlow(input: CashflowInput, from: string, to: string): Cashflow {
  const { today, openingDate } = input;
  // Vai até o fim do mês de `to` (e do mês corrente) para o resumo mensal fechar.
  const end = maxISO(lastDayOfMonthISO(to), lastDayOfMonthISO(today), today);
  const openingMonth = monthRefFromISODate(openingDate);
  const endMonth = monthRefFromISODate(end);

  const eventsByDate = new Map<string, CashflowEvent[]>();
  const add = (date: string, event: CashflowEvent) => {
    if (date < openingDate || date > end) return;
    const bucket = eventsByDate.get(date);
    if (bucket) bucket.push(event);
    else eventsByDate.set(date, [event]);
  };

  for (const transaction of input.transactions) {
    add(transaction.date, {
      kind: 'TRANSACTION',
      label: transaction.label,
      amountCents:
        transaction.type === 'INCOME' ? transaction.amountCents : -transaction.amountCents,
      projected: transaction.date > today,
      refId: transaction.id,
      month: null,
    });
  }

  const pendingIncomes = findPendingIncomes(input);
  const pendingKeys = new Set(pendingIncomes.map((item) => paymentKey(item.incomeId, item.month)));
  const receipts = new Set(
    (input.incomeReceipts ?? []).map((receipt) => paymentKey(receipt.incomeId, receipt.month)),
  );
  const confirmedSince = input.incomesConfirmedSince ?? '9999-12-31';

  for (let month = openingMonth; month <= endMonth; month = addMonths(month, 1)) {
    for (const income of input.incomes) {
      const date = isoDateFromMonthDay(month, income.receiptDay);
      const key = paymentKey(income.id, month);
      // Confirmada: o lançamento do "Recebi" já entra como TRANSACTION.
      if (receipts.has(key)) continue;

      const late = pendingKeys.has(key) && date < today;
      add(late ? today : date, {
        kind: late ? 'INCOME_PENDING' : 'INCOME',
        label: late ? `${income.name} · a receber desde ${formatShortDate(date)}` : income.name,
        amountCents: income.amountCents,
        // Antes da data de corte, conta como recebida no dia (como sempre foi).
        projected: date < confirmedSince ? date > today : true,
        refId: income.id,
        month,
      });
    }
  }

  const payments = new Map(input.billPayments.map((p) => [paymentKey(p.billId, p.month), p]));
  const overdueBills = findOverdueBills(input);
  const overdueKeys = new Set(overdueBills.map((bill) => paymentKey(bill.billId, bill.month)));

  for (const bill of input.bills) {
    for (const month of billMonths(bill, openingMonth, endMonth)) {
      const dueDate = isoDateFromMonthDay(month, bill.dueDay);
      const payment = payments.get(paymentKey(bill.id, month));
      // Sem baixa, conta que venceu antes do saldo inicial já está embutida
      // nele. Com baixa, vale a data do pagamento: pagou depois do saldo
      // inicial, o dinheiro saiu depois — desconta.
      if (payment ? payment.paidOn < openingDate : dueDate < openingDate) continue;

      const label = billLabel(bill, month);

      if (payment) {
        if (payment.status === 'WAIVED') continue;
        add(payment.paidOn, {
          kind: 'BILL',
          label,
          amountCents: -payment.amountCents,
          projected: payment.paidOn > today,
          refId: bill.id,
          month,
        });
      } else if (overdueKeys.has(paymentKey(bill.id, month))) {
        add(today, {
          kind: 'BILL_OVERDUE',
          label: `${label} · atrasada desde ${formatShortDate(dueDate)}`,
          amountCents: -bill.amountCents,
          projected: true,
          refId: bill.id,
          month,
        });
      } else {
        add(dueDate, {
          kind: 'BILL',
          label,
          amountCents: -bill.amountCents,
          projected: true,
          refId: bill.id,
          month,
        });
      }
    }
  }

  for (const invoice of input.cardInvoices) {
    if (invoice.totalCents === 0) continue;
    add(invoice.dueDate, {
      kind: 'CARD_INVOICE',
      label: `Fatura ${invoice.cardName}`,
      amountCents: -invoice.totalCents,
      projected: invoice.dueDate >= today,
      refId: invoice.cardId,
      month: invoice.month,
    });
  }

  for (const deposit of input.goalDeposits) {
    add(deposit.date, {
      kind: 'GOAL_DEPOSIT',
      label: `Guardado em ${deposit.goalName}`,
      amountCents: -deposit.amountCents,
      projected: deposit.date > today,
      refId: deposit.goalId,
      month: null,
    });
  }

  for (const extra of input.extraEvents ?? []) {
    add(extra.date, {
      kind: 'SIMULATION',
      label: extra.label,
      amountCents: -extra.amountCents,
      projected: true,
      refId: null,
      month: null,
    });
  }

  if (input.dailyAverageCents > 0) {
    for (
      let date = addDaysISO(maxISO(today, addDaysISO(openingDate, -1)), 1);
      date <= end;
      date = addDaysISO(date, 1)
    ) {
      add(date, {
        kind: 'DAILY_AVERAGE',
        label: 'Gasto médio do dia',
        amountCents: -input.dailyAverageCents,
        projected: true,
        refId: null,
        month: null,
      });
    }
  }

  /* ── Caminha dia a dia acumulando o saldo ── */
  const allDays: CashflowDay[] = [];
  let balance = input.openingBalanceCents;
  let todayBalance = today < openingDate ? input.openingBalanceCents : 0;

  for (let date = openingDate; date <= end; date = addDaysISO(date, 1)) {
    const events = eventsByDate.get(date) ?? [];
    let inCents = 0;
    let outCents = 0;
    let realDelta = 0;
    for (const event of events) {
      if (event.amountCents >= 0) inCents += event.amountCents;
      else outCents -= event.amountCents;
      if (!event.projected) realDelta += event.amountCents;
    }

    if (date === today) todayBalance = balance + realDelta;
    balance += inCents - outCents;

    allDays.push({
      date,
      inCents,
      outCents,
      balanceCents: balance,
      projected: date > today,
      events,
    });
  }

  const visible = allDays.filter((day) => day.date >= from && day.date <= to);
  const ahead = allDays.filter((day) => day.date >= today && day.date <= to);

  const lowestDay = ahead.reduce<CashflowDay | null>(
    (lowest, day) => (lowest === null || day.balanceCents < lowest.balanceCents ? day : lowest),
    null,
  );
  const firstNegative = ahead.find((day) => day.balanceCents < 0) ?? null;
  const endOfMonthDay = allDays.find((day) => day.date === lastDayOfMonthISO(today));
  const margin = input.comfortMarginPercent ?? DEFAULT_COMFORT_MARGIN;
  const currentMonth = summarizeCurrentMonth({
    days: allDays,
    today,
    todayBalanceCents: todayBalance,
    overdueBills,
    comfortMarginPercent: margin,
    realized: realizedInMonth(input),
  });
  const months = summarizeMonths(allDays, input.openingBalanceCents, from, to, today, margin).map(
    (month) =>
      month.month === currentMonth.month ? { ...month, status: currentMonth.status } : month,
  );

  return {
    configured: true,
    today,
    openingDate,
    from,
    to,
    todayBalanceCents: todayBalance,
    endOfMonthCents: endOfMonthDay?.balanceCents ?? balance,
    lowest: lowestDay ? { date: lowestDay.date, balanceCents: lowestDay.balanceCents } : null,
    firstNegativeDate: firstNegative?.date ?? null,
    dailyAverageCents: input.dailyAverageCents,
    overdueBills,
    pendingIncomes,
    days: visible,
    months,
    currentMonth,
  };
}

/* ───────────────────── Painel: o mês corrente e o termômetro ────────── */

/**
 * Entradas, saídas e guardado que JÁ aconteceram no mês corrente, do dia 1 até
 * hoje — inclusive antes do saldo inicial, para bater com o extrato do mês.
 * Mesmas regras do saldo: conta paga no dia da baixa, fatura e entrada fixa
 * presumida no dia em que vencem (até ontem), lançamentos até hoje.
 */
export function realizedInMonth(input: CashflowInput): {
  incomeCents: number;
  expenseCents: number;
  savedCents: number;
} {
  const { today } = input;
  const month = monthRefFromISODate(today);
  const first = `${month}-01`;
  const inRange = (date: string) => date >= first && date <= today;
  const receipts = new Set(
    (input.incomeReceipts ?? []).map((receipt) => paymentKey(receipt.incomeId, receipt.month)),
  );
  const confirmedSince = input.incomesConfirmedSince ?? '9999-12-31';

  let incomeCents = 0;
  let expenseCents = 0;
  let savedCents = 0;

  for (const transaction of input.transactions) {
    if (!inRange(transaction.date)) continue;
    if (transaction.type === 'INCOME') incomeCents += transaction.amountCents;
    else expenseCents += transaction.amountCents;
  }
  for (const payment of input.billPayments) {
    if (payment.status === 'PAID' && inRange(payment.paidOn)) expenseCents += payment.amountCents;
  }
  for (const invoice of input.cardInvoices) {
    if (invoice.dueDate >= first && invoice.dueDate < today) expenseCents += invoice.totalCents;
  }
  for (const deposit of input.goalDeposits) {
    if (inRange(deposit.date)) savedCents += deposit.amountCents;
  }
  for (const income of input.incomes) {
    const date = isoDateFromMonthDay(month, income.receiptDay);
    // Presumida recebida (antes da data de corte) e já no passado, sem "Recebi".
    if (date < confirmedSince && date <= today && !receipts.has(paymentKey(income.id, month))) {
      incomeCents += income.amountCents;
    }
  }

  return { incomeCents, expenseCents, savedCents };
}

export const DEFAULT_COMFORT_MARGIN = 20;

/** Saídas que são compromisso (não a projeção do gasto médio nem simulação). */
const OBLIGATION_KINDS = new Set<CashflowEvent['kind']>([
  'BILL',
  'BILL_OVERDUE',
  'CARD_INVOICE',
  'TRANSACTION',
  'GOAL_DEPOSIT',
]);

/**
 * Termômetro: vermelho quando o dinheiro não cobre o que está previsto
 * (folga negativa ou saldo previsto abaixo de zero em algum dia); amarelo
 * quando cobre com pouca margem; verde quando sobra dinheiro livre.
 */
export function thermometer(input: {
  freeCents: number;
  lowestCents: number;
  incomeBaseCents: number;
  comfortMarginPercent: number;
}): FinancialStatus {
  if (input.freeCents < 0 || input.lowestCents < 0) return 'RED';
  const comfort = Math.round((input.incomeBaseCents * input.comfortMarginPercent) / 100);
  return input.freeCents < comfort ? 'YELLOW' : 'GREEN';
}

/**
 * O que a tela inicial mostra, com as regras do plano:
 *  • folga = saldo de hoje + receitas previstas − obrigações até o fim do mês
 *    (contas, atrasadas, faturas, lançamentos agendados; SEM o gasto médio);
 *  • disponível por dia = folga ÷ dias restantes, contando hoje;
 *  • fechamento = saldo previsto no último dia (COM o gasto médio).
 */
export function summarizeCurrentMonth(input: {
  days: CashflowDay[];
  today: string;
  todayBalanceCents: number;
  overdueBills: OverdueBill[];
  comfortMarginPercent: number;
  /**
   * O que já aconteceu no mês inteiro, inclusive antes do saldo inicial (que só
   * corta o SALDO, não o extrato do mês). Ausente = só os dias projetados.
   */
  realized?: { incomeCents: number; expenseCents: number; savedCents: number };
}): CurrentMonthSummary {
  const { today } = input;
  const month = monthRefFromISODate(today);
  const lastDay = lastDayOfMonthISO(today);
  const inMonth = input.days.filter((day) => monthRefFromISODate(day.date) === month);

  let incomeCents = 0;
  let expenseCents = 0;
  let savedCents = 0;
  let expectedIncomeCents = 0;
  let obligationsCents = 0;
  const pending: PendingPayment[] = input.overdueBills.map((bill) => ({
    kind: 'BILL',
    refId: bill.billId,
    month: bill.month,
    name:
      bill.totalInstallments === null
        ? bill.name
        : `${bill.name} ${bill.installmentNumber}/${bill.totalInstallments}`,
    dueDate: bill.dueDate,
    amountCents: bill.amountCents,
    late: true,
  }));

  for (const day of inMonth) {
    for (const event of day.events) {
      if (!event.projected) {
        if (event.kind === 'GOAL_DEPOSIT') savedCents -= event.amountCents;
        else if (event.amountCents >= 0) incomeCents += event.amountCents;
        else expenseCents -= event.amountCents;
        continue;
      }
      if (day.date < today) continue;
      if (event.amountCents > 0 && event.kind !== 'SIMULATION') {
        expectedIncomeCents += event.amountCents;
      } else if (event.amountCents < 0 && OBLIGATION_KINDS.has(event.kind)) {
        obligationsCents -= event.amountCents;
        if (event.kind === 'BILL' || event.kind === 'CARD_INVOICE') {
          pending.push({
            kind: event.kind,
            refId: event.refId ?? '',
            month: event.month ?? month,
            name: event.label,
            dueDate: day.date,
            amountCents: -event.amountCents,
            late: false,
          });
        }
      }
    }
  }
  // Atrasadas já estão nos eventos de hoje como BILL_OVERDUE (somadas acima).

  if (input.realized) ({ incomeCents, expenseCents, savedCents } = input.realized);

  const freeCents = input.todayBalanceCents + expectedIncomeCents - obligationsCents;
  const daysLeft = diffDaysISO(today, lastDay) + 1;
  const ahead = inMonth.filter((day) => day.date >= today);
  const lowestCents = Math.min(...ahead.map((day) => day.balanceCents), input.todayBalanceCents);
  const closingCents = inMonth.at(-1)?.balanceCents ?? input.todayBalanceCents;

  return {
    month,
    label: monthLabel(month),
    incomeCents,
    expenseCents,
    savedCents,
    expectedIncomeCents,
    obligationsCents,
    freeCents,
    daysLeft,
    dailyAllowanceCents: Math.max(0, Math.floor(freeCents / daysLeft)),
    closingCents,
    status: thermometer({
      freeCents,
      lowestCents,
      incomeBaseCents: incomeCents + expectedIncomeCents,
      comfortMarginPercent: input.comfortMarginPercent,
    }),
    pendingPayments: pending.sort((a, b) =>
      a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0,
    ),
  };
}

/** Resultado de cada mês que toca o intervalo pedido. */
export function summarizeMonths(
  days: CashflowDay[],
  openingBalanceCents: number,
  from: string,
  to: string,
  today: string,
  comfortMarginPercent: number = DEFAULT_COMFORT_MARGIN,
): CashflowMonth[] {
  const fromMonth = monthRefFromISODate(from);
  const toMonth = monthRefFromISODate(to);
  const currentMonth = monthRefFromISODate(today);

  const byMonth = new Map<MonthRef, CashflowMonth>();
  let previousBalance = openingBalanceCents;

  for (const day of days) {
    const month = monthRefFromISODate(day.date);
    let summary = byMonth.get(month);
    if (!summary) {
      summary = {
        month,
        label: monthLabel(month),
        openingCents: previousBalance,
        inCents: 0,
        outCents: 0,
        savedCents: 0,
        resultCents: 0,
        closingCents: previousBalance,
        closed: month < currentMonth,
        pendingCents: 0,
        lowestCents: previousBalance,
        status: 'GREEN',
      };
      byMonth.set(month, summary);
    }

    for (const event of day.events) {
      if (event.kind === 'GOAL_DEPOSIT') summary.savedCents -= event.amountCents;
      else if (event.amountCents >= 0) summary.inCents += event.amountCents;
      else summary.outCents -= event.amountCents;
      if (
        event.projected &&
        (event.kind === 'BILL' || event.kind === 'BILL_OVERDUE' || event.kind === 'CARD_INVOICE')
      ) {
        summary.pendingCents -= event.amountCents;
      }
    }
    summary.resultCents = summary.inCents - summary.outCents;
    summary.closingCents = day.balanceCents;
    summary.lowestCents = Math.min(summary.lowestCents, day.balanceCents);
    // Previsão do mês: vermelho se o saldo fica abaixo de zero em algum dia;
    // amarelo se o mês consome quase tudo o que entra (ou mais, usando reserva).
    summary.status =
      summary.lowestCents < 0
        ? 'RED'
        : summary.resultCents < Math.round((summary.inCents * comfortMarginPercent) / 100)
          ? 'YELLOW'
          : 'GREEN';
    previousBalance = day.balanceCents;
  }

  return [...byMonth.values()].filter((m) => m.month >= fromMonth && m.month <= toMonth);
}

/* ─────────────────────────── Posso comprar? ─────────────────────────── */

export function buildVerdict(
  before: Cashflow,
  after: Cashflow,
): { verdict: string; fits: boolean } {
  const fits = after.firstNegativeDate === null;
  const lowestBefore = before.lowest?.balanceCents ?? before.todayBalanceCents;
  const lowestAfter = after.lowest;

  if (!lowestAfter) {
    return { verdict: 'Não há dias à frente no intervalo para comparar.', fits };
  }

  const drop = `Seu menor saldo vai de ${formatMoney(lowestBefore)} para ${formatMoney(
    lowestAfter.balanceCents,
  )} em ${formatShortDate(lowestAfter.date)}.`;

  if (!fits) {
    const alreadyNegative = before.firstNegativeDate !== null;
    return {
      verdict: alreadyNegative
        ? `${drop} Seu saldo já fica negativo sem essa compra — ela aumenta o buraco.`
        : `${drop} Atenção: com essa compra o saldo fica negativo em ${formatShortDate(
            after.firstNegativeDate!,
          )}.`,
      fits,
    };
  }

  return { verdict: `${drop} Cabe no seu saldo.`, fits };
}
