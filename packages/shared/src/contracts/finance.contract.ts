import { z } from 'zod';
import { categoryKindSchema, entryTypeSchema } from '../enums.js';
import {
  centsOrZeroSchema,
  centsSchema,
  colorSchema,
  dayOfMonthSchema,
  idSchema,
  isoDateSchema,
  monthRefSchema,
  nameSchema,
  noteSchema,
  paginationQuerySchema,
} from '../primitives.js';

/* ───────────────────────────── Categorias ───────────────────────────── */

export const categorySchema = z.object({
  id: idSchema,
  name: z.string(),
  color: z.string(),
  kind: categoryKindSchema,
  isSystem: z.boolean(),
  archivedAt: z.string().nullable(),
  /** Grupo ao qual a categoria pertence (ex.: Seguro → Gastos fixos); `null` = topo. */
  parentId: z.string().nullable(),
});
export type CategoryDTO = z.infer<typeof categorySchema>;

export const createCategoryRequestSchema = z.object({
  name: nameSchema,
  color: colorSchema.optional(),
  kind: categoryKindSchema.default('EXPENSE'),
  /** Cria a categoria dentro de um grupo (só dois níveis). */
  parentId: idSchema.optional(),
});
export type CreateCategoryRequest = z.infer<typeof createCategoryRequestSchema>;

export const updateCategoryRequestSchema = z
  .object({
    name: nameSchema.optional(),
    color: colorSchema.optional(),
    archived: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nada para atualizar.');
export type UpdateCategoryRequest = z.infer<typeof updateCategoryRequestSchema>;

/* ──────────────────────────── Lançamentos ───────────────────────────── */

export const transactionSchema = z.object({
  id: idSchema,
  type: entryTypeSchema,
  amountCents: z.number().int(),
  occurredOn: z.string(),
  note: z.string().nullable(),
  category: categorySchema.pick({ id: true, name: true, color: true, kind: true }),
  createdAt: z.string(),
});
export type TransactionDTO = z.infer<typeof transactionSchema>;

export const createTransactionRequestSchema = z.object({
  type: entryTypeSchema,
  amountCents: centsSchema,
  categoryId: idSchema,
  occurredOn: isoDateSchema,
  note: noteSchema.optional(),
});
export type CreateTransactionRequest = z.infer<typeof createTransactionRequestSchema>;

export const updateTransactionRequestSchema = z
  .object({
    type: entryTypeSchema.optional(),
    amountCents: centsSchema.optional(),
    categoryId: idSchema.optional(),
    occurredOn: isoDateSchema.optional(),
    note: noteSchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nada para atualizar.');
export type UpdateTransactionRequest = z.infer<typeof updateTransactionRequestSchema>;

export const listTransactionsQuerySchema = paginationQuerySchema.extend({
  month: monthRefSchema.optional(),
  categoryId: idSchema.optional(),
  type: entryTypeSchema.optional(),
  search: z.string().trim().max(80).optional(),
});
export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;

/** Lançamentos agrupados por dia — formato que a tela "Lista" consome. */
export const transactionDayGroupSchema = z.object({
  date: z.string(),
  label: z.string(),
  totalCents: z.number().int(),
  items: z.array(transactionSchema),
});
export type TransactionDayGroup = z.infer<typeof transactionDayGroupSchema>;

/** Recomeçar do zero: apaga o financeiro da conta. A palavra digitada evita o clique acidental. */
export const RESET_FINANCE_CONFIRMATION = 'APAGAR';
export const resetFinanceRequestSchema = z.object({
  confirm: z.literal(RESET_FINANCE_CONFIRMATION, {
    error: `Digite ${RESET_FINANCE_CONFIRMATION} para confirmar.`,
  }),
});
export type ResetFinanceRequest = z.infer<typeof resetFinanceRequestSchema>;

/* ─────────────────────────── Contas fixas ───────────────────────────── */

export const billSchema = z.object({
  id: idSchema,
  name: z.string(),
  amountCents: z.number().int(),
  dueDay: z.number().int(),
  active: z.boolean(),
  category: categorySchema.pick({ id: true, name: true, color: true, kind: true }),
  /** Status da competência consultada. */
  paid: z.boolean(),
  /** "Não vou pagar": a competência foi dispensada (negociada, cancelada...). */
  waived: z.boolean(),
  paidAt: z.string().nullable(),
  dueDate: z.string(),
  /** `null` = conta recorrente sem fim definido (aluguel, assinatura...). */
  totalInstallments: z.number().int().nullable(),
  /** Parcela vigente na competência consultada (1-based); `null` se não tem prazo. */
  installmentNumber: z.number().int().nullable(),
});
export type BillDTO = z.infer<typeof billSchema>;

const totalInstallmentsSchema = z.number().int().min(1).max(600).nullable().optional();

export const createBillRequestSchema = z.object({
  name: nameSchema,
  categoryId: idSchema,
  amountCents: centsSchema,
  dueDay: dayOfMonthSchema,
  /** Quantas vezes a conta se repete a partir de agora. Vazio = recorrente sem fim. */
  totalInstallments: totalInstallmentsSchema,
});
export type CreateBillRequest = z.infer<typeof createBillRequestSchema>;

export const updateBillRequestSchema = z
  .object({
    name: nameSchema.optional(),
    categoryId: idSchema.optional(),
    amountCents: centsSchema.optional(),
    dueDay: dayOfMonthSchema.optional(),
    active: z.boolean().optional(),
    totalInstallments: totalInstallmentsSchema,
  })
  .refine((data) => Object.keys(data).length > 0, 'Nada para atualizar.');
export type UpdateBillRequest = z.infer<typeof updateBillRequestSchema>;

export const billMonthQuerySchema = z.object({ month: monthRefSchema.optional() });

export const setBillPaymentRequestSchema = z.object({
  month: monthRefSchema,
  paid: z.boolean(),
  /** `true` = "não vou pagar": tira a competência da projeção sem mexer no saldo. */
  waived: z.boolean().optional(),
  /** Valor efetivamente pago (ex.: com juros de atraso). Padrão: o valor da conta. */
  amountCents: centsSchema.optional(),
});
export type SetBillPaymentRequest = z.infer<typeof setBillPaymentRequestSchema>;

/* ───────────────────────────── Entradas ─────────────────────────────── */

export const incomeSchema = z.object({
  id: idSchema,
  name: z.string(),
  amountCents: z.number().int(),
  receiptDay: z.number().int(),
  active: z.boolean(),
});
export type IncomeDTO = z.infer<typeof incomeSchema>;

export const createIncomeRequestSchema = z.object({
  name: nameSchema,
  amountCents: centsSchema,
  receiptDay: dayOfMonthSchema,
});
export type CreateIncomeRequest = z.infer<typeof createIncomeRequestSchema>;

export const updateIncomeRequestSchema = z
  .object({
    name: nameSchema.optional(),
    amountCents: centsSchema.optional(),
    receiptDay: dayOfMonthSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nada para atualizar.');
export type UpdateIncomeRequest = z.infer<typeof updateIncomeRequestSchema>;

/* ───────────────────────── Dívidas / parcelas ───────────────────────── */

export const debtSchema = z.object({
  id: idSchema,
  name: z.string(),
  installmentCents: z.number().int(),
  paidInstallments: z.number().int(),
  totalInstallments: z.number().int(),
  remainingInstallments: z.number().int(),
  remainingCents: z.number().int(),
  progressPercent: z.number().int(),
  settled: z.boolean(),
});
export type DebtDTO = z.infer<typeof debtSchema>;

export const createDebtRequestSchema = z
  .object({
    name: nameSchema,
    installmentCents: centsSchema,
    totalInstallments: z.number().int().min(1).max(600),
    paidInstallments: z.number().int().min(0).max(600).default(0),
  })
  .refine((data) => data.paidInstallments <= data.totalInstallments, {
    path: ['paidInstallments'],
    message: 'Parcelas pagas não podem passar do total.',
  });
export type CreateDebtRequest = z.infer<typeof createDebtRequestSchema>;

export const updateDebtRequestSchema = z
  .object({
    name: nameSchema.optional(),
    installmentCents: centsSchema.optional(),
    totalInstallments: z.number().int().min(1).max(600).optional(),
    paidInstallments: z.number().int().min(0).max(600).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nada para atualizar.');
export type UpdateDebtRequest = z.infer<typeof updateDebtRequestSchema>;

/** Transforma o que falta de uma dívida numa conta fixa com prazo (entra no saldo futuro). */
export const convertDebtRequestSchema = z.object({
  categoryId: idSchema,
  dueDay: dayOfMonthSchema,
});
export type ConvertDebtRequest = z.infer<typeof convertDebtRequestSchema>;

export const debtProjectionSchema = z.object({
  month: z.string(),
  label: z.string(),
  totalCents: z.number().int(),
});
export type DebtProjection = z.infer<typeof debtProjectionSchema>;

export const debtOverviewSchema = z.object({
  debts: z.array(debtSchema),
  monthlyTotalCents: z.number().int(),
  projection: z.array(debtProjectionSchema),
  note: z.string(),
});
export type DebtOverview = z.infer<typeof debtOverviewSchema>;

/* ────────────────────────────── Metas ───────────────────────────────── */

export const goalDepositSchema = z.object({
  id: idSchema,
  amountCents: z.number().int(),
  createdAt: z.string(),
});

export const goalSchema = z.object({
  id: idSchema,
  name: z.string(),
  targetCents: z.number().int(),
  savedCents: z.number().int(),
  remainingCents: z.number().int(),
  progressPercent: z.number().int(),
  achieved: z.boolean(),
  featured: z.boolean(),
  deposits: z.array(goalDepositSchema),
});
export type GoalDTO = z.infer<typeof goalSchema>;

export const createGoalRequestSchema = z.object({
  name: nameSchema,
  targetCents: centsSchema,
  savedCents: centsOrZeroSchema.default(0),
  featured: z.boolean().default(false),
});
export type CreateGoalRequest = z.infer<typeof createGoalRequestSchema>;

export const updateGoalRequestSchema = z
  .object({
    name: nameSchema.optional(),
    targetCents: centsSchema.optional(),
    savedCents: centsOrZeroSchema.optional(),
    featured: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nada para atualizar.');
export type UpdateGoalRequest = z.infer<typeof updateGoalRequestSchema>;

export const createGoalDepositRequestSchema = z.object({ amountCents: centsSchema });
export type CreateGoalDepositRequest = z.infer<typeof createGoalDepositRequestSchema>;

/* ───────────────────────────── Ajustes ──────────────────────────────── */

export const settingsSchema = z.object({
  overspendAlerts: z.boolean(),
  weeklySummary: z.boolean(),
  roundCents: z.boolean(),
  autoDarkMode: z.boolean(),
  showDailyAllowance: z.boolean(),
  /** Saldo na conta no início do dia `openingDate` — ponto de partida do saldo futuro. */
  openingBalanceCents: z.number().int(),
  /** `null` = saldo futuro ainda não configurado. */
  openingDate: z.string().nullable(),
  /** Gasto médio diário definido pelo usuário; `null` = calcular pelo histórico. */
  dailyBudgetCents: z.number().int().nullable(),
  /** Termômetro: folga mínima (em % das entradas do mês) para ficar verde. */
  comfortMarginPercent: z.number().int(),
});
export type SettingsDTO = z.infer<typeof settingsSchema>;

/** Só as preferências liga/desliga — usadas pelos toggles da tela de Ajustes. */
export type BooleanSettingKey =
  'overspendAlerts' | 'weeklySummary' | 'roundCents' | 'autoDarkMode' | 'showDailyAllowance';

export const updateSettingsRequestSchema = z
  .object({
    overspendAlerts: z.boolean().optional(),
    weeklySummary: z.boolean().optional(),
    roundCents: z.boolean().optional(),
    autoDarkMode: z.boolean().optional(),
    showDailyAllowance: z.boolean().optional(),
    // Saldo pode ser negativo (cheque especial).
    openingBalanceCents: z
      .number()
      .int('O valor deve estar em centavos (número inteiro).')
      .min(-10_000_000_000)
      .max(10_000_000_000)
      .optional(),
    openingDate: isoDateSchema.nullable().optional(),
    dailyBudgetCents: centsOrZeroSchema.nullable().optional(),
    comfortMarginPercent: z.number().int().min(0).max(100).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Nada para atualizar.');
export type UpdateSettingsRequest = z.infer<typeof updateSettingsRequestSchema>;

/* ──────────────────────────── Dashboard ─────────────────────────────── */

export const weekBarSchema = z.object({
  index: z.number().int(),
  label: z.string(),
  totalCents: z.number().int(),
  heightPercent: z.number().int(),
  current: z.boolean(),
});

export const upcomingBillSchema = z.object({
  id: idSchema,
  name: z.string(),
  amountCents: z.number().int(),
  dueDay: z.number().int(),
  dueDate: z.string(),
  whenLabel: z.string(),
});

export const dashboardSummarySchema = z.object({
  month: z.string(),
  monthLabel: z.string(),
  isCurrentMonth: z.boolean(),
  incomeCents: z.number().int(),
  billsTotalCents: z.number().int(),
  billsPaidCents: z.number().int(),
  billsDueCents: z.number().int(),
  variableSpentCents: z.number().int(),
  spentCents: z.number().int(),
  leftoverCents: z.number().int(),
  dailyAllowanceCents: z.number().int(),
  daysLeft: z.number().int(),
  bars: z.object({
    spentPercent: z.number().int(),
    duePercent: z.number().int(),
    leftoverPercent: z.number().int(),
  }),
  weeks: z.array(weekBarSchema),
  weekNote: z.string(),
  upcomingBills: z.array(upcomingBillSchema),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

export const categoryReportItemSchema = z.object({
  categoryId: idSchema.nullable(),
  name: z.string(),
  color: z.string(),
  totalCents: z.number().int(),
  percent: z.number().int(),
  relativeWidth: z.number().int(),
});

export const categoryReportSchema = z.object({
  month: z.string(),
  monthLabel: z.string(),
  totalCents: z.number().int(),
  items: z.array(categoryReportItemSchema),
  comparison: z.string(),
});
export type CategoryReport = z.infer<typeof categoryReportSchema>;

export const calendarDaySchema = z.object({
  day: z.number().int().nullable(),
  isToday: z.boolean(),
  hasBill: z.boolean(),
  allPaid: z.boolean(),
});

export const billsOverviewSchema = z.object({
  month: z.string(),
  monthLabel: z.string(),
  bills: z.array(billSchema),
  paidCents: z.number().int(),
  dueCents: z.number().int(),
  calendar: z.array(calendarDaySchema),
});
export type BillsOverview = z.infer<typeof billsOverviewSchema>;

/* ─────────────────────── Onde estou gastando mais ───────────────────── */

export const spendingQuerySchema = z.object({ month: monthRefSchema.optional() });

const spendingItemBase = z.object({
  categoryId: z.string(),
  name: z.string(),
  color: z.string(),
  totalCents: z.number().int(),
  /** Percentual do total do mês. */
  percent: z.number().int(),
  previousCents: z.number().int(),
  /** Média dos 3 meses anteriores; `null` sem histórico. */
  averageCents: z.number().int().nullable(),
  /** Mês atual − média. */
  deltaCents: z.number().int().nullable(),
  /** Mais de 20% e pelo menos R$ 20 acima da média. */
  increased: z.boolean(),
});

/** Um grupo (ou categoria simples) com os itens dele. */
export const spendingItemSchema = spendingItemBase.extend({
  children: z.array(spendingItemBase),
});
export type SpendingItem = z.infer<typeof spendingItemSchema>;

export const spendingReportSchema = z.object({
  month: z.string(),
  monthLabel: z.string(),
  totalCents: z.number().int(),
  previousTotalCents: z.number().int(),
  averageTotalCents: z.number().int().nullable(),
  /** Ranking por grupo, do maior para o menor. */
  groups: z.array(spendingItemSchema),
  /** Categorias acima da média, do maior aumento para o menor. */
  increases: z.array(
    z.object({
      categoryId: z.string(),
      name: z.string(),
      totalCents: z.number().int(),
      averageCents: z.number().int(),
      deltaCents: z.number().int(),
    }),
  ),
  /** Total gasto nos últimos 6 meses (o último é o mês consultado). */
  trend: z.array(z.object({ month: z.string(), label: z.string(), totalCents: z.number().int() })),
  summary: z.string(),
});
export type SpendingReport = z.infer<typeof spendingReportSchema>;
