import { useState } from 'react';
import { Link } from 'react-router-dom';
import { clsx } from 'clsx';
import { formatMoney, parseBRLToCents, type CurrentMonthSummary } from '@grana/shared';
import { Button } from '@/components/atoms/Button';
import { Card } from '@/components/atoms/Card';
import { Input } from '@/components/atoms/Input';
import { Money } from '@/components/atoms/Money';
import { Spinner } from '@/components/atoms/Spinner';
import { EmptyState } from '@/components/atoms/EmptyState';
import { FormField } from '@/components/molecules/FormField';
import { SectionHeader } from '@/components/molecules/SectionHeader';
import { PendingIncomesList } from '@/components/organisms/PendingIncomesList';
import { PendingPaymentsList } from '@/components/organisms/PendingPaymentsList';
import { STATUS_COPY, ThermometerBar } from '@/components/organisms/Thermometer';
import {
  useCashflow,
  useSpendingReport,
  useSettings,
  useUpdateSettings,
} from '@/application/hooks/queries';
import { useToast } from '@/application/toast/ToastProvider';
import { lastDayOfMonthISO, localTodayISO, shortDate } from '@/application/dates';
import { ApiRequestError } from '@/infra/http/api-client';

/**
 * Tela inicial: responde, nesta ordem, "estou tranquilo?", "quanto posso gastar
 * hoje?", "quanto tenho?", "como fecho o mês?", "o que falta pagar?" e "onde
 * estou gastando mais?". Sem gráfico e sem enfeite: a previsão detalhada fica
 * na tela Previsão.
 */
export function CashflowHomePage() {
  const today = localTodayISO();
  const from = `${today.slice(0, 7)}-01`;
  const to = lastDayOfMonthISO(today);

  const { data, isPending, isError } = useCashflow(from, to);
  const { data: settings } = useSettings();
  const { data: report } = useSpendingReport(today.slice(0, 7));
  const hideCents = settings?.roundCents ?? false;

  if (isPending) return <Spinner />;
  if (isError || !data) {
    return (
      <EmptyState
        title="Não deu para carregar"
        description="Verifique sua conexão e tente de novo."
      />
    );
  }

  if (!data.configured || !data.currentMonth) return <OpeningBalanceForm today={today} />;

  const month = data.currentMonth;
  const copy = STATUS_COPY[month.status];
  const topCategories = (report?.groups ?? []).filter((item) => item.totalCents > 0).slice(0, 3);

  return (
    <div className="px-5 pt-[22px] pb-6">
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="font-display text-[22px] font-bold tracking-[-0.02em]">{month.label}</h1>
        <Link
          to="/mais"
          className="rounded-full border border-line bg-card px-3 py-1.5 text-[13px] font-medium text-soft hover:bg-chip"
        >
          ☰ Mais
        </Link>
      </div>

      <Card padding="lg">
        <div className="flex items-center justify-between gap-3">
          <p className={clsx('font-display text-[15px] font-semibold', copy.text)}>{copy.title}</p>
          <span className="text-[12px] text-muted">termômetro</span>
        </div>
        <div className="mt-2">
          <ThermometerBar status={month.status} />
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-soft">{copy.description}</p>

        <div className="mt-5 border-t border-line-soft pt-4">
          <p className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">
            Você pode gastar
          </p>
          <p className="mt-0.5 font-display leading-tight font-bold tracking-[-0.03em]">
            <Money
              cents={month.dailyAllowanceCents}
              hideCents={hideCents}
              className={clsx('text-[42px]', month.dailyAllowanceCents === 0 && 'text-clay')}
            />{' '}
            <span className="text-[18px] text-soft">por dia</span>
          </p>
          <p className="mt-1 text-[12.5px] text-muted">
            {month.daysLeft === 1
              ? 'hoje é o último dia do mês'
              : `até ${shortDate(to)} · faltam ${month.daysLeft} dias`}
            {month.freeCents > 0
              ? ` · livre no mês: ${formatMoney(month.freeCents, { hideCents })}`
              : ''}
          </p>
        </div>
      </Card>

      <div className="mt-3.5 grid grid-cols-2 gap-3">
        <Stat label="Saldo atual" cents={data.todayBalanceCents} hideCents={hideCents} />
        <Stat
          label="Fecha o mês com"
          cents={month.closingCents}
          hideCents={hideCents}
          hint="previsto"
        />
        <Stat
          label="Entrou no mês"
          cents={month.incomeCents}
          hideCents={hideCents}
          tone="in"
          hint={
            month.expectedIncomeCents > 0
              ? `+ ${formatMoney(month.expectedIncomeCents, { hideCents })} previsto`
              : undefined
          }
        />
        <Stat
          label="Saiu no mês"
          cents={month.expenseCents}
          hideCents={hideCents}
          hint={
            month.obligationsCents > 0
              ? `+ ${formatMoney(month.obligationsCents, { hideCents })} a pagar`
              : undefined
          }
        />
      </div>

      <PendingCard month={month} today={today} hideCents={hideCents} />

      {data.pendingIncomes.length > 0 && (
        <Card className="mt-3.5">
          <SectionHeader title="A receber" />
          <PendingIncomesList incomes={data.pendingIncomes} hideCents={hideCents} />
        </Card>
      )}

      <Card className="mt-3.5">
        <SectionHeader
          title="Onde mais gastei"
          aside={
            <Link to="/gastos" className="text-green hover:underline">
              ver tudo
            </Link>
          }
        />
        {topCategories.length === 0 ? (
          <p className="py-3 text-[13px] text-muted">Nenhum gasto lançado neste mês ainda.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2.5">
            {topCategories.map((item) => (
              <li key={item.categoryId}>
                <div className="flex items-baseline justify-between text-[13px]">
                  <span className="font-medium">{item.name}</span>
                  <span className="text-soft">
                    <Money cents={item.totalCents} hideCents={hideCents} /> · {item.percent}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line-soft">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(3, (item.totalCents / topCategories[0]!.totalCents) * 100)}%`,
                      background: item.color,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data.dailyAverageCents > 0 && (
        <p className="mt-4 px-1 text-[12px] leading-relaxed text-muted">
          O fechamento previsto já desconta um gasto médio de{' '}
          {formatMoney(data.dailyAverageCents, { hideCents })} por dia.{' '}
          <Link to="/ajustes" className="text-green hover:underline">
            Ajustar
          </Link>
        </p>
      )}
    </div>
  );
}

function Stat({
  label,
  cents,
  hideCents,
  hint,
  tone,
}: {
  label: string;
  cents: number;
  hideCents: boolean;
  hint?: string | undefined;
  tone?: 'in';
}) {
  return (
    <Card padding="sm">
      <p className="text-xs text-muted">{label}</p>
      <Money
        cents={cents}
        hideCents={hideCents}
        className={clsx(
          'mt-[3px] block font-display text-[19px] font-semibold tracking-[-0.02em]',
          cents < 0 ? 'text-clay' : tone === 'in' ? 'text-green' : 'text-ink',
        )}
      />
      {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
    </Card>
  );
}

function PendingCard({
  month,
  today,
  hideCents,
}: {
  month: CurrentMonthSummary;
  today: string;
  hideCents: boolean;
}) {
  const total = month.pendingPayments.reduce((sum, item) => sum + item.amountCents, 0);
  const late = month.pendingPayments.filter((item) => item.late).length;
  return (
    <Card className={clsx('mt-3.5', late > 0 && 'border-clay/40')}>
      <SectionHeader
        title="Contas pendentes"
        aside={
          <Link to="/contas" className="text-green hover:underline">
            ver contas
          </Link>
        }
      />
      {month.pendingPayments.length === 0 ? (
        <p className="py-3 text-[13px] text-muted">Tudo pago até o fim do mês. 🎉</p>
      ) : (
        <>
          <p className="mt-1 text-[12.5px] text-soft">
            {formatMoney(total, { hideCents })} até o fim do mês
            {late > 0 ? ` · ${late} atrasada${late === 1 ? '' : 's'} (conta não paga acumula)` : ''}
          </p>
          <PendingPaymentsList
            payments={month.pendingPayments}
            today={today}
            hideCents={hideCents}
          />
        </>
      )}
    </Card>
  );
}

function OpeningBalanceForm({ today }: { today: string }) {
  const { show, showError } = useToast();
  const update = useUpdateSettings();
  const [value, setValue] = useState('');

  async function save() {
    const cents = parseBRLToCents(value);
    if (cents === null) {
      showError('Digite quanto você tem na conta, por exemplo 1.250,00.');
      return;
    }
    try {
      await update.mutateAsync({ openingBalanceCents: cents, openingDate: today });
      show('Pronto! Seu saldo futuro está ligado.');
    } catch (error) {
      showError(error instanceof ApiRequestError ? error.message : 'Não deu para salvar.');
    }
  }

  return (
    <div className="px-5 pt-[22px] pb-6">
      <Card padding="lg">
        <h1 className="font-display text-[22px] font-bold tracking-[-0.02em]">
          Quanto você tem hoje na conta?
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-soft">
          A partir desse número o Grana mostra seu saldo dia a dia: o que já aconteceu e o que vem
          por aí (salário, contas, faturas). O que sobrar num mês passa para o seguinte, e conta não
          paga fica acumulando até você pagar.
        </p>

        <form
          className="mt-5 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <FormField
            label="Saldo atual (R$)"
            hint="Some suas contas correntes. Se estiver no cheque especial, use o sinal de menos."
          >
            <Input
              inputMode="decimal"
              placeholder="1.250,00"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoFocus
            />
          </FormField>
          <Button type="submit" size="lg" fullWidth loading={update.isPending}>
            Começar
          </Button>
          <p className="text-[11.5px] leading-relaxed text-muted">
            Lançamentos e contas de hoje em diante entram na conta. O que venceu antes de hoje já
            está dentro desse saldo.
          </p>
        </form>
      </Card>
    </div>
  );
}
