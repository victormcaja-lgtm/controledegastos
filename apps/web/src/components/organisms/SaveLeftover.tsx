import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatMoney, parseBRLToCents } from '@grana/shared';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { useDepositToGoal, useGoals } from '@/application/hooks/queries';
import { useToast } from '@/application/toast/ToastProvider';
import { ApiRequestError } from '@/infra/http/api-client';

/** Manda parte da sobra para uma meta — o valor sai do saldo e entra no guardado. */
export function SaveLeftover({ suggested, onDone }: { suggested: number; onDone: () => void }) {
  const { show, showError } = useToast();
  const { data: goals } = useGoals();
  const deposit = useDepositToGoal();
  const [goalId, setGoalId] = useState('');
  const [value, setValue] = useState((suggested / 100).toFixed(2).replace('.', ','));

  if (goals && goals.length === 0) {
    return (
      <p className="mt-2 text-[13px] text-soft">
        Crie uma meta em{' '}
        <Link to="/guardar" className="text-green hover:underline">
          Guardar
        </Link>{' '}
        para mandar a sobra para lá.
      </p>
    );
  }

  const selected = goalId || goals?.[0]?.id || '';

  return (
    <form
      className="mt-3 flex flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        const cents = parseBRLToCents(value);
        if (!cents || cents <= 0 || !selected) {
          showError('Escolha a meta e o valor.');
          return;
        }
        try {
          await deposit.mutateAsync({ id: selected, amountCents: cents });
          show(`${formatMoney(cents)} guardados`);
          onDone();
        } catch (error) {
          showError(error instanceof ApiRequestError ? error.message : 'Não deu para guardar.');
        }
      }}
    >
      <select
        aria-label="Meta"
        value={selected}
        onChange={(event) => setGoalId(event.target.value)}
        className="h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"
      >
        {(goals ?? []).map((goal) => (
          <option key={goal.id} value={goal.id}>
            {goal.name}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <Input
          inputMode="decimal"
          aria-label="Valor a guardar"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" loading={deposit.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}
