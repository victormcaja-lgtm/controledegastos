import { useState } from 'react';
import { clsx } from 'clsx';
import {
  addMonths,
  currentMonthRef,
  formatCompact,
  monthNameShort,
  type CashflowMonth,
} from '@grana/shared';
import { Card } from '@/components/atoms/Card';
import { EmptyState } from '@/components/atoms/EmptyState';
import { Money } from '@/components/atoms/Money';
import { Spinner } from '@/components/atoms/Spinner';
import { SaveLeftover } from '@/components/organisms/SaveLeftover';
import { STATUS_COPY, StatusBadge } from '@/components/organisms/Thermometer';
import { useCashflow, useSettings } from '@/application/hooks/queries';
import { lastDayOfMonthISO } from '@/application/dates';

const MONTHS_BACK = 2;
const MONTHS_AHEAD = 9;

/**
 * Previsão mensal: como cada mês fecha — do mês retrasado até 9 meses à
 * frente. As barras mostram o saldo no fim de cada mês, pintadas pela
 * situação, para enxergar de longe os meses apertados.
 */
export function ForecastPage() {
  const current = currentMonthRef();
  const from = `${addMonths(current, -MONTHS_BACK)}-01`;
  const to = lastDayOfMonthISO(`${addMonths(current, MONTHS_AHEAD)}-01`);
  const { data, isPending } = useCashflow(from, to);
  const { data: settings } = useSettings();
  const hideCents = settings?.roundCents ?? false;
  const [selected, setSelected] = useState(current);

  if (isPending) return <Spinner />;
  if (!data?.configured) {
    return (
      <EmptyState
        title="Informe seu saldo primeiro"
        description="Na tela inicial, diga quanto você tem hoje na conta para ver a previsão dos meses."
      />
    );
  }

  const months = data.months;
  const tight = months.filter((month) => month.month >= current && month.status !== 'GREEN');
  const detail = months.find((month) => month.month === selected) ?? months[0];

  return (
    <div className="px-5 pt-[22px] pb-6">
      <h1 className="font-display text-[22px] font-bold tracking-[-0.02em]">Previsão</h1>
      <p className="mt-1 mb-4 text-[13px] text-soft">
        Como cada mês deve fechar, com as entradas, contas e o seu gasto médio.
      </p>

      <Card>
        <MonthsChart months={months} selected={selected} current={current} onSelect={setSelected} />
        <p
          className={clsx(
            'mt-3 text-[12.5px] leading-relaxed',
            tight.some((month) => month.status === 'RED') ? 'text-clay' : 'text-soft',
          )}
        >
          {tightMessage(tight)}
        </p>
      </Card>

      {detail && <MonthDetail month={detail} current={current} hideCents={hideCents} />}

      <div className="mt-3.5 flex flex-col gap-2">
        {months.map((month) => (
          <button
            key={month.month}
            type="button"
            onClick={() => setSelected(month.month)}
            aria-pressed={month.month === selected}
            className={clsx(
              'flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors',
              month.month === selected ? 'border-ink bg-card' : 'border-line bg-card/70',
            )}
          >
            <span
              aria-hidden
              className={clsx('size-2.5 shrink-0 rounded-full', STATUS_COPY[month.status].dot)}
            />
            <span className="flex-1 text-sm font-medium">
              {month.label}
              {month.month === current && (
                <span className="ml-1.5 text-[11px] text-muted">atual</span>
              )}
            </span>
            <Money
              cents={month.closingCents}
              hideCents={hideCents}
              className={clsx(
                'font-display text-[14px] font-semibold',
                month.closingCents < 0 && 'text-clay',
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Atenção em março e abril" ou, para muitos meses, "a partir de janeiro". */
function tightMessage(tight: CashflowMonth[]): string {
  if (tight.length === 0) return 'Nenhum mês apertado pela frente. 👏';
  const names = tight.map((month) => month.label.split(' ')[0]!.toLowerCase());
  const when =
    names.length > 3
      ? `a partir de ${names[0]}`
      : names.length === 1
        ? `em ${names[0]}`
        : `em ${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
  const red = tight.filter((month) => month.status === 'RED');
  return red.length > 0
    ? `Atenção ${when}: em algum dia o saldo previsto fica negativo.`
    : `Atenção ${when}: dá para pagar tudo, mas sobra pouca margem.`;
}

function MonthsChart({
  months,
  selected,
  current,
  onSelect,
}: {
  months: CashflowMonth[];
  selected: string;
  current: string;
  onSelect: (month: string) => void;
}) {
  const height = 120;
  const max = Math.max(...months.map((month) => month.closingCents), 1);
  const min = Math.min(...months.map((month) => month.closingCents), 0);
  const span = max - min || 1;
  const zero = (max / span) * height;

  return (
    <div>
      <div className="relative flex items-stretch gap-1.5" style={{ height }}>
        {min < 0 && (
          <span
            aria-hidden
            className="absolute inset-x-0 border-t border-dashed border-clay/60"
            style={{ top: zero }}
          />
        )}
        {months.map((month) => {
          const barHeight = Math.max(3, (Math.abs(month.closingCents) / span) * height);
          const positive = month.closingCents >= 0;
          return (
            <button
              key={month.month}
              type="button"
              onClick={() => onSelect(month.month)}
              aria-label={`${month.label}: ${STATUS_COPY[month.status].title}`}
              className="relative flex-1"
            >
              <span
                aria-hidden
                className={clsx(
                  'absolute inset-x-0 rounded-md transition-opacity',
                  STATUS_COPY[month.status].dot,
                  month.month === selected ? 'opacity-100' : 'opacity-55',
                  month.month < current && 'opacity-30',
                )}
                style={
                  positive
                    ? { top: zero - barHeight, height: barHeight }
                    : { top: zero, height: barHeight }
                }
              />
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex gap-1.5" aria-hidden>
        {months.map((month) => (
          <span
            key={month.month}
            className={clsx(
              'flex-1 text-center text-[10px] uppercase',
              month.month === selected ? 'font-semibold text-ink' : 'text-muted',
            )}
          >
            {monthNameShort(month.month)}
          </span>
        ))}
      </div>
      <p className="sr-only">
        Saldo no fim de cada mês:{' '}
        {months.map((month) => `${month.label} R$ ${formatCompact(month.closingCents)}`).join('; ')}
      </p>
    </div>
  );
}

function MonthDetail({
  month,
  current,
  hideCents,
}: {
  month: CashflowMonth;
  current: string;
  hideCents: boolean;
}) {
  const [saveOpen, setSaveOpen] = useState(false);
  const kind = month.closed ? 'fechado' : month.month === current ? 'em andamento' : 'previsto';
  const leftover = Math.max(0, month.resultCents - month.savedCents);
  const canSave = month.month <= current && leftover > 0;

  return (
    <Card className="mt-3.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-[16px] font-semibold">
          {month.label} <span className="text-[12px] font-normal text-muted">· {kind}</span>
        </h2>
        <StatusBadge status={month.status} />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-y-2 text-[13px]">
        <dt className="text-muted">Começa com</dt>
        <dd className="text-right">
          <Money cents={month.openingCents} hideCents={hideCents} />
        </dd>
        <dt className="text-muted">Receitas</dt>
        <dd className="text-right text-green">
          <Money cents={month.inCents} hideCents={hideCents} signed />
        </dd>
        <dt className="text-muted">Despesas</dt>
        <dd className="text-right">
          <Money cents={-month.outCents} hideCents={hideCents} signed />
        </dd>
        {month.pendingCents > 0 && (
          <>
            <dt className="text-muted">· contas a pagar</dt>
            <dd className="text-right text-soft">
              <Money cents={month.pendingCents} hideCents={hideCents} />
            </dd>
          </>
        )}
        {month.savedCents > 0 && (
          <>
            <dt className="text-muted">Guardado em metas</dt>
            <dd className="text-right">
              <Money cents={-month.savedCents} hideCents={hideCents} signed />
            </dd>
          </>
        )}
        <dt className="border-t border-line-soft pt-2 font-medium">Saldo projetado</dt>
        <dd
          className={clsx(
            'border-t border-line-soft pt-2 text-right font-display font-semibold',
            month.closingCents < 0 && 'text-clay',
          )}
        >
          <Money cents={month.closingCents} hideCents={hideCents} />
        </dd>
      </dl>

      {month.lowestCents < 0 && (
        <p className="mt-2 text-[12px] text-clay">
          Em algum dia do mês o saldo previsto fica em{' '}
          <Money cents={month.lowestCents} hideCents={hideCents} />.
        </p>
      )}

      {canSave && (
        <>
          <button
            type="button"
            onClick={() => setSaveOpen((open) => !open)}
            className="mt-3 text-[13px] font-medium text-green"
          >
            {saveOpen ? 'fechar' : 'guardar a sobra numa meta'}
          </button>
          {saveOpen && <SaveLeftover suggested={leftover} onDone={() => setSaveOpen(false)} />}
        </>
      )}
    </Card>
  );
}
