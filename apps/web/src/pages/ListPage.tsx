import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatMoney } from '@grana/shared';
import { categoryPath, groupCategories } from '@/application/categories';
import { Money } from '@/components/atoms/Money';
import { Chip } from '@/components/atoms/Chip';
import { Spinner } from '@/components/atoms/Spinner';
import { EmptyState } from '@/components/atoms/EmptyState';
import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { MonthSwitcher } from '@/components/molecules/MonthSwitcher';
import {
  useCategories,
  useDeleteTransaction,
  useSettings,
  useTransactions,
} from '@/application/hooks/queries';
import { useMonth } from '@/application/month/useMonth';
import { useToast } from '@/application/toast/ToastProvider';

export function ListPage() {
  const navigate = useNavigate();
  const { month, setMonth } = useMonth();
  /** 'ALL', 'INCOME', 'EXPENSE' ou o id de um grupo (que inclui os itens dele). */
  const [filter, setFilter] = useState<string>('ALL');
  const [toDelete, setToDelete] = useState<string | null>(null);

  const { show } = useToast();
  const { data: categories } = useCategories();
  const { data: settings } = useSettings();
  const { data, isPending } = useTransactions({ month, perPage: 100 });
  const remove = useDeleteTransaction();

  const hideCents = settings?.roundCents ?? false;
  const expenseGroups = useMemo(() => groupCategories(categories ?? [], 'EXPENSE'), [categories]);

  // Filtro no aparelho: um grupo (Gastos fixos) precisa incluir os itens dele.
  const days = useMemo(() => {
    const groupIds = (() => {
      const group = expenseGroups.find((item) => item.category.id === filter);
      return group
        ? new Set([group.category.id, ...group.children.map((child) => child.id)])
        : null;
    })();
    return (data?.groups ?? [])
      .map((day) => {
        const items = day.items.filter((item) =>
          filter === 'ALL'
            ? true
            : filter === 'INCOME' || filter === 'EXPENSE'
              ? item.type === filter
              : (groupIds?.has(item.category.id) ?? false),
        );
        const net = items.reduce(
          (sum, item) => sum + (item.type === 'INCOME' ? item.amountCents : -item.amountCents),
          0,
        );
        return { ...day, items, net };
      })
      .filter((day) => day.items.length > 0);
  }, [data, filter, expenseGroups]);

  const totals = (data?.items ?? []).reduce(
    (sum, item) =>
      item.type === 'INCOME'
        ? { ...sum, in: sum.in + item.amountCents }
        : { ...sum, out: sum.out + item.amountCents },
    { in: 0, out: 0 },
  );

  async function confirmDelete() {
    if (!toDelete) return;
    await remove.mutateAsync(toDelete);
    setToDelete(null);
    show('Lançamento apagado');
  }

  return (
    <div className="px-5 pt-[22px] pb-6">
      <MonthSwitcher
        month={month}
        onChange={setMonth}
        subtitle={
          data
            ? `entrou ${formatMoney(totals.in, { hideCents })} · saiu ${formatMoney(totals.out, { hideCents })}`
            : undefined
        }
      />

      <div className="no-scrollbar -mx-5 mb-3.5 flex gap-2 overflow-x-auto px-5 pb-1">
        <Chip label="Todos" selected={filter === 'ALL'} onClick={() => setFilter('ALL')} />
        <Chip label="Entradas" selected={filter === 'INCOME'} onClick={() => setFilter('INCOME')} />
        <Chip label="Saídas" selected={filter === 'EXPENSE'} onClick={() => setFilter('EXPENSE')} />
        {expenseGroups.map((group) => (
          <Chip
            key={group.category.id}
            label={group.category.name}
            dotColor={group.category.color}
            selected={filter === group.category.id}
            onClick={() => setFilter(group.category.id)}
          />
        ))}
      </div>

      {isPending ? (
        <Spinner />
      ) : days.length === 0 ? (
        <EmptyState
          title="Nada lançado por aqui"
          description="Quando você registrar um gasto ou uma entrada, ele aparece nesta lista."
        />
      ) : (
        <div className="flex flex-col gap-3.5">
          {days.map((group) => (
            <section
              key={group.date}
              className="rounded-[22px] border border-line bg-card px-5 py-4"
            >
              <header className="flex items-baseline justify-between">
                <h2 className="font-display text-sm font-semibold">{group.label}</h2>
                <Money
                  cents={group.net}
                  hideCents={hideCents}
                  signed
                  className="text-xs text-muted"
                />
              </header>

              <ul className="mt-1">
                {group.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-3 border-b border-line-soft py-2.5 last:border-0"
                  >
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: item.category.color }}
                    />
                    <button
                      type="button"
                      onClick={() => navigate(`/lancar?editar=${item.id}`)}
                      aria-label={`Editar ${item.note ?? item.category.name}`}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-sm font-medium">
                        {item.note ?? item.category.name}
                      </p>
                      <p className="truncate text-[11.5px] text-muted">
                        {categoryPath(item.category, categories ?? [])}
                      </p>
                    </button>
                    <Money
                      cents={item.type === 'INCOME' ? item.amountCents : -item.amountCents}
                      hideCents={hideCents}
                      signed
                      className={`font-display text-[15px] font-semibold ${
                        item.type === 'INCOME' ? 'text-green' : 'text-ink'
                      }`}
                    />
                    <button
                      type="button"
                      aria-label={`Apagar lançamento de ${item.category.name}`}
                      onClick={() => setToDelete(item.id)}
                      className="px-1 text-muted transition-colors hover:text-clay"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        title="Apagar este lançamento?"
        description="Ele sai do mês e dos relatórios. Não dá para desfazer."
        confirmLabel="Apagar"
        destructive
        loading={remove.isPending}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
