import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { clsx } from 'clsx';
import { formatMoney, type CategoryDTO, type EntryType, type TransactionDTO } from '@grana/shared';
import { Button } from '@/components/atoms/Button';
import { Chip } from '@/components/atoms/Chip';
import { Input } from '@/components/atoms/Input';
import { Spinner } from '@/components/atoms/Spinner';
import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { Keypad } from '@/components/organisms/Keypad';
import {
  useCards,
  useCategories,
  useCreateCardPurchase,
  useCreateCategory,
  useCreateTransaction,
  useDeleteTransaction,
  useTransaction,
  useUpdateTransaction,
} from '@/application/hooks/queries';
import { groupCategories } from '@/application/categories';
import { addDaysISO, localTodayISO } from '@/application/dates';
import { features } from '@/config/env';
import { useToast } from '@/application/toast/ToastProvider';
import { ApiRequestError } from '@/infra/http/api-client';

/**
 * Lançar (e editar) uma movimentação: tipo, valor, categoria, descrição e data.
 *
 * O valor é digitado em CENTAVOS ("1250" vira R$ 12,50) — sem vírgula, sem
 * ponto, sem teclado do sistema atrapalhando. Categorias com itens (Gastos
 * fixos → Seguro, Internet...) abrem uma segunda linha com os itens.
 */
export function AddEntryPage() {
  const [params] = useSearchParams();
  const editingId = params.get('editar');
  const { data: categories, isPending } = useCategories();
  const { data: editing, isPending: loadingEditing } = useTransaction(editingId);

  if (isPending || !categories || (editingId && loadingEditing)) return <Spinner />;

  const category = editing ? categories.find((item) => item.id === editing.category.id) : undefined;
  const initial: EntryInitial = editing
    ? {
        type: editing.type,
        digits: String(editing.amountCents),
        note: editing.note ?? '',
        date: editing.occurredOn,
        topId: category?.parentId ?? editing.category.id,
        leafId: category?.parentId ? category.id : null,
      }
    : {
        type: 'EXPENSE',
        digits: '',
        note: '',
        date: localTodayISO(),
        topId: null,
        leafId: null,
      };

  return (
    <EntryForm
      key={editing?.id ?? 'novo'}
      editingId={editingId}
      editing={editing}
      categories={categories}
      initial={initial}
    />
  );
}

interface EntryInitial {
  type: EntryType;
  digits: string;
  note: string;
  date: string;
  topId: string | null;
  leafId: string | null;
}

function EntryForm({
  editingId,
  editing,
  categories,
  initial,
}: {
  editingId: string | null;
  editing: TransactionDTO | undefined;
  categories: CategoryDTO[];
  initial: EntryInitial;
}) {
  const navigate = useNavigate();
  const today = localTodayISO();
  const { show, showError } = useToast();
  const createTransaction = useCreateTransaction();
  const updateTransaction = useUpdateTransaction();
  const deleteTransaction = useDeleteTransaction();
  const createCategory = useCreateCategory();
  const createPurchase = useCreateCardPurchase();
  const { data: cards } = useCards();
  const activeCards =
    features.saldoFuturo && !editingId ? (cards ?? []).filter((card) => card.active) : [];

  const [type, setType] = useState<EntryType>(initial.type);
  const [digits, setDigits] = useState(initial.digits);
  const [note, setNote] = useState(initial.note);
  const [date, setDate] = useState(initial.date);
  /** Categoria escolhida por tipo: grupo de topo e, se ele tiver itens, o item. */
  const [topId, setTopId] = useState<Record<EntryType, string | null>>({
    EXPENSE: null,
    INCOME: null,
    [initial.type]: initial.topId,
  });
  const [leafId, setLeafId] = useState<string | null>(initial.leafId);
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  /** `null` = saiu da conta; senão, o id do cartão. */
  const [cardId, setCardId] = useState<string | null>(null);
  const [installments, setInstallments] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const payingWithCard = type === 'EXPENSE' && cardId !== null;

  const groups = useMemo(() => {
    const list = categories;
    // A categoria do lançamento editado pode estar arquivada (fora da lista): mantém-na escolhível.
    const missing =
      editing && !list.some((item) => item.id === editing.category.id)
        ? [{ ...editing.category, isSystem: false, archivedAt: null, parentId: null }]
        : [];
    return groupCategories([...list, ...missing], type, editing?.category.id);
  }, [categories, type, editing]);
  const top = groups.find((group) => group.category.id === topId[type]) ?? groups[0];
  const hasChildren = (top?.children.length ?? 0) > 0;
  const leaf = hasChildren ? top!.children.find((child) => child.id === leafId) : undefined;
  const selectedCategory = hasChildren ? leaf : top?.category;
  const cents = Number.parseInt(digits || '0', 10);

  function press(key: string) {
    setDigits((current) => {
      if (key === 'del') return current.slice(0, -1);
      if (current.length >= 8) return current;
      return (current + key).replace(/^0+(?=\d)/, '');
    });
  }

  function chooseTop(id: string) {
    setTopId((current) => ({ ...current, [type]: id }));
    setLeafId(null);
  }

  async function handleCreateCategory() {
    const name = newCategoryName.trim();
    if (name.length < 2) {
      showError('Dê um nome de pelo menos 2 letras.');
      return;
    }
    try {
      const created = await createCategory.mutateAsync({
        name,
        kind: type,
        ...(hasChildren && top ? { parentId: top.category.id } : {}),
      });
      if (created.parentId) setLeafId(created.id);
      else chooseTop(created.id);
      setNewCategoryOpen(false);
      setNewCategoryName('');
      show(`Categoria ${created.name} criada`);
    } catch (error) {
      showError(error instanceof ApiRequestError ? error.message : 'Não deu para criar.');
    }
  }

  async function save() {
    if (!cents) {
      showError('Digite um valor primeiro.');
      return;
    }
    if (!selectedCategory) {
      showError(
        hasChildren ? `Escolha um item de ${top!.category.name}.` : 'Escolha uma categoria.',
      );
      return;
    }
    const description = note.trim();
    if (!description) {
      showError('Escreva uma descrição curta, por exemplo "almoço".');
      return;
    }

    try {
      if (editingId) {
        await updateTransaction.mutateAsync({
          id: editingId,
          data: {
            type,
            amountCents: cents,
            categoryId: selectedCategory.id,
            occurredOn: date,
            note: description,
          },
        });
        show('Lançamento atualizado');
        navigate(-1);
        return;
      }
      if (payingWithCard) {
        // No cartão, o dinheiro sai na fatura — não vira lançamento do dia.
        await createPurchase.mutateAsync({
          cardId,
          data: {
            amountCents: cents,
            installments,
            purchasedOn: date,
            categoryId: selectedCategory.id,
            note: description,
          },
        });
        show(
          `Compra de ${formatMoney(cents)} no cartão${installments > 1 ? ` em ${installments}x` : ''} salva`,
        );
        navigate('/');
        return;
      }
      await createTransaction.mutateAsync({
        type,
        amountCents: cents,
        categoryId: selectedCategory.id,
        occurredOn: date,
        note: description,
      });
      show(`${type === 'INCOME' ? 'Entrada' : 'Saída'} de ${formatMoney(cents)} salva`);
      navigate('/');
    } catch (error) {
      showError(error instanceof ApiRequestError ? error.message : 'Não deu para salvar.');
    }
  }

  const saving =
    createTransaction.isPending || createPurchase.isPending || updateTransaction.isPending;

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex items-center justify-between px-5 pt-5">
        <button type="button" onClick={() => navigate(-1)} className="text-sm text-muted">
          Cancelar
        </button>

        <div
          role="tablist"
          aria-label="Tipo de movimentação"
          className="flex rounded-xl bg-chip p-[3px]"
        >
          {(
            [
              ['EXPENSE', 'Saída'],
              ['INCOME', 'Entrada'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              role="tab"
              aria-selected={type === value}
              type="button"
              onClick={() => {
                setType(value);
                setLeafId(null);
              }}
              className={clsx(
                'rounded-[10px] px-4 py-[7px] text-[13px] font-semibold transition-colors',
                type === value ? 'bg-card text-ink' : 'text-muted',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {editingId ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="w-[52px] text-right text-sm text-clay"
          >
            Excluir
          </button>
        ) : (
          <span className="w-[52px]" />
        )}
      </div>

      <div className="px-5 pt-6 pb-2 text-center">
        <p className="text-[13px] text-muted">
          {type === 'INCOME' ? 'Quanto entrou' : 'Quanto saiu'}
          {selectedCategory ? ` · ${selectedCategory.name}` : ''}
        </p>
        <p
          className={clsx(
            'mt-1 font-display text-[52px] leading-tight font-bold tracking-[-0.04em] tabular',
            type === 'INCOME' ? 'text-green' : 'text-ink',
          )}
        >
          {formatMoney(cents)}
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-2 px-4">
        {groups.map((group) => (
          <Chip
            key={group.category.id}
            label={group.children.length ? `${group.category.name} ▾` : group.category.name}
            dotColor={group.category.color}
            selected={group.category.id === top?.category.id}
            onClick={() => chooseTop(group.category.id)}
          />
        ))}
      </div>

      {hasChildren && (
        <div className="mx-4 mt-2.5 rounded-2xl bg-line-soft p-2.5">
          <p className="mb-1.5 px-1 text-[11.5px] font-medium text-muted">{top!.category.name}</p>
          <div className="flex flex-wrap gap-2">
            {top!.children.map((child) => (
              <Chip
                key={child.id}
                label={child.name}
                dotColor={child.color}
                selected={child.id === leafId}
                onClick={() => setLeafId(child.id)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-center px-4 pt-2">
        <button
          type="button"
          onClick={() => setNewCategoryOpen((open) => !open)}
          className="text-[12.5px] font-medium text-green"
        >
          {newCategoryOpen
            ? 'fechar'
            : hasChildren
              ? `+ novo item em ${top!.category.name}`
              : '+ nova categoria'}
        </button>
      </div>

      {newCategoryOpen && (
        <div className="flex gap-2 px-5 pt-2">
          <Input
            value={newCategoryName}
            onChange={(event) => setNewCategoryName(event.target.value)}
            placeholder="Nome"
            aria-label="Nome da nova categoria"
            maxLength={60}
          />
          <Button loading={createCategory.isPending} onClick={() => void handleCreateCategory()}>
            Criar
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2.5 px-5 pt-3">
        <Input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Descrição (ex.: almoço, gasolina)"
          maxLength={140}
          aria-label="Descrição"
        />
        <div className="flex items-center gap-2">
          <Chip label="Hoje" selected={date === today} onClick={() => setDate(today)} />
          <Chip
            label="Ontem"
            selected={date === addDaysISO(today, -1)}
            onClick={() => setDate(addDaysISO(today, -1))}
          />
          <Input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value || today)}
            aria-label="Data"
            className="h-10 flex-1"
          />
        </div>
      </div>

      {type === 'EXPENSE' && activeCards.length > 0 && (
        <div className="px-5 pt-3">
          <p className="mb-1.5 text-[12px] font-medium text-muted">Pagou com</p>
          <div className="flex flex-wrap items-center gap-2">
            <Chip label="Conta / Pix" selected={cardId === null} onClick={() => setCardId(null)} />
            {activeCards.map((card) => (
              <Chip
                key={card.id}
                label={card.name}
                selected={cardId === card.id}
                onClick={() => setCardId(card.id)}
              />
            ))}
            {payingWithCard && (
              <label className="ml-auto flex items-center gap-2 text-[13px] text-soft">
                Parcelas
                <Input
                  type="number"
                  min={1}
                  max={48}
                  value={installments}
                  onChange={(event) =>
                    setInstallments(Math.min(48, Math.max(1, Number(event.target.value) || 1)))
                  }
                  className="h-9 w-16"
                />
              </label>
            )}
          </div>
        </div>
      )}

      <Keypad onPress={press} />

      <div className="mt-auto px-4 pt-3 pb-4">
        <Button size="lg" fullWidth disabled={!cents} loading={saving} onClick={() => void save()}>
          {!cents
            ? 'Digite o valor'
            : editingId
              ? 'Salvar alterações'
              : `Salvar ${formatMoney(cents)}`}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Excluir este lançamento?"
        description="Ele sai do saldo e dos relatórios. Não dá para desfazer."
        confirmLabel="Excluir"
        destructive
        loading={deleteTransaction.isPending}
        onConfirm={async () => {
          if (!editingId) return;
          await deleteTransaction.mutateAsync(editingId);
          setConfirmDelete(false);
          show('Lançamento excluído');
          navigate(-1);
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
