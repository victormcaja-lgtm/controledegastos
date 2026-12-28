import type { CategoryKind } from '@grana/shared';

export interface DefaultCategory {
  name: string;
  color: string;
  kind: CategoryKind;
  /** Itens do grupo (ex.: Gastos fixos → Seguro, Internet...). */
  children?: Array<{ name: string; color: string }>;
}

/**
 * Categorias criadas junto com a conta (e ao recomeçar do zero). São marcadas
 * como `isSystem` — o usuário pode renomear e arquivar, mas não excluir, porque
 * lançamentos antigos apontam para elas e um relatório sem categoria é um
 * relatório quebrado.
 */
export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { name: 'Entrada fixa', color: 'oklch(0.62 0.10 160)', kind: 'INCOME' },
  { name: 'Entrada variável', color: 'oklch(0.62 0.10 120)', kind: 'INCOME' },
  { name: 'Comida', color: 'oklch(0.62 0.10 145)', kind: 'EXPENSE' },
  { name: 'Transporte', color: 'oklch(0.62 0.10 70)', kind: 'EXPENSE' },
  {
    name: 'Gastos fixos',
    color: 'oklch(0.62 0.10 250)',
    kind: 'EXPENSE',
    children: [
      { name: 'Seguro', color: 'oklch(0.62 0.10 200)' },
      { name: 'Internet', color: 'oklch(0.62 0.10 300)' },
      { name: 'Ração Brida', color: 'oklch(0.62 0.10 330)' },
      { name: 'Ração Quitinha', color: 'oklch(0.62 0.10 20)' },
      { name: 'Outras despesas', color: 'oklch(0.62 0.10 90)' },
    ],
  },
  { name: 'Juros / empréstimos', color: 'oklch(0.62 0.10 40)', kind: 'EXPENSE' },
];

/** Nome da categoria em que o "Recebi" de uma entrada fixa é lançado. */
export const FIXED_INCOME_CATEGORY = 'Entrada fixa';
