import { useState } from 'react';
import { formatMoney, monthNameShort, parseBRLToCents, type PendingIncome } from '@grana/shared';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { Money } from '@/components/atoms/Money';
import { useConfirmIncome } from '@/application/hooks/queries';
import { useToast } from '@/application/toast/ToastProvider';
import { localTodayISO, shortDate } from '@/application/dates';
import { ApiRequestError } from '@/infra/http/api-client';

export interface PendingIncomesListProps {
  incomes: PendingIncome[];
  hideCents?: boolean;
}

/**
 * Entradas fixas esperando "Recebi". Enquanto não confirmadas, são previsão:
 * contam no fechamento do mês, mas não no saldo de hoje.
 */
export function PendingIncomesList({ incomes, hideCents = false }: PendingIncomesListProps) {
  const { show, showError } = useToast();
  const confirm = useConfirmIncome();
  const [customFor, setCustomFor] = useState<string | null>(null);
  const [customValue, setCustomValue] = useState('');

  const keyOf = (income: PendingIncome) => `${income.incomeId}|${income.month}`;

  async function receive(income: PendingIncome, amountCents?: number) {
    try {
      await confirm.mutateAsync({
        id: income.incomeId,
        data: {
          month: income.month,
          receivedOn: localTodayISO(),
          ...(amountCents ? { amountCents } : {}),
        },
      });
      show(`${income.name} recebido`);
      setCustomFor(null);
      setCustomValue('');
    } catch (error) {
      showError(error instanceof ApiRequestError ? error.message : 'Não deu para confirmar.');
    }
  }

  return (
    <ul className="mt-1">
      {incomes.map((income) => {
        const key = keyOf(income);
        return (
          <li key={key} className="border-b border-line-soft py-3 last:border-0">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 flex-col items-center justify-center rounded-xl bg-mint/25 text-green">
                <span className="font-display text-sm leading-none font-bold">
                  {income.dueDate.slice(8, 10)}
                </span>
                <span className="text-[9px] uppercase">{monthNameShort(income.month)}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{income.name}</p>
                <p className={`text-[11.5px] ${income.late ? 'text-clay' : 'text-muted'}`}>
                  {income.late
                    ? `devia ter caído em ${shortDate(income.dueDate)}`
                    : `previsto para ${shortDate(income.dueDate)}`}
                </p>
              </div>
              <Money
                cents={income.amountCents}
                hideCents={hideCents}
                signed
                className="font-display text-[15px] font-semibold text-green"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button
                size="sm"
                loading={confirm.isPending && confirm.variables?.id === income.incomeId}
                onClick={() => void receive(income)}
              >
                Recebi {formatMoney(income.amountCents, { hideCents })}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCustomFor(customFor === key ? null : key)}
              >
                Outro valor
              </Button>
            </div>

            {customFor === key && (
              <form
                className="mt-2.5 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const cents = parseBRLToCents(customValue);
                  if (!cents || cents <= 0) {
                    showError('Informe o valor que caiu.');
                    return;
                  }
                  void receive(income, cents);
                }}
              >
                <Input
                  inputMode="decimal"
                  placeholder="Valor recebido (R$)"
                  aria-label={`Valor recebido de ${income.name}`}
                  value={customValue}
                  onChange={(event) => setCustomValue(event.target.value)}
                />
                <Button type="submit" loading={confirm.isPending}>
                  Salvar
                </Button>
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}
