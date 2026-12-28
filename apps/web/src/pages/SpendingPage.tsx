import { useState } from 'react';
import { clsx } from 'clsx';
import { formatMoney, type SpendingItem, type SpendingReport } from '@grana/shared';
import { Card } from '@/components/atoms/Card';
import { EmptyState } from '@/components/atoms/EmptyState';
import { Money } from '@/components/atoms/Money';
import { Spinner } from '@/components/atoms/Spinner';
import { MonthSwitcher } from '@/components/molecules/MonthSwitcher';
import { SectionHeader } from '@/components/molecules/SectionHeader';
import { useSettings, useSpendingReport } from '@/application/hooks/queries';
import { useMonth } from '@/application/month/useMonth';

/**
 * Onde estou gastando mais: distribuição do mês, ranking por grupo (com os
 * itens de Gastos fixos), comparação com o mês anterior e a média de 3 meses,
 * e os aumentos que merecem atenção.
 */
export function SpendingPage() {
  const { month, setMonth } = useMonth();
  const { data, isPending } = useSpendingReport(month);
  const { data: settings } = useSettings();
  const hideCents = settings?.roundCents ?? false;

  return (
    <div className="px-5 pt-[22px] pb-6">
      <MonthSwitcher
        month={month}
        onChange={setMonth}
        subtitle={data ? `${formatMoney(data.totalCents, { hideCents })} em gastos` : undefined}
      />

      {isPending || !data ? (
        <Spinner />
      ) : data.groups.length === 0 ? (
        <EmptyState
          title="Nenhum gasto neste mês"
          description="Quando você lançar saídas, aqui aparece onde o dinheiro está indo."
        />
      ) : (
        <>
          <Card>
            <div className="flex items-center gap-5">
              <Donut groups={data.groups} total={data.totalCents} />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-muted">Total do mês</p>
                <Money
                  cents={data.totalCents}
                  hideCents={hideCents}
                  className="block font-display text-[26px] font-bold tracking-[-0.02em]"
                />
                <Comparison report={data} hideCents={hideCents} />
              </div>
            </div>
            <p className="mt-4 text-[12.5px] leading-relaxed text-soft">{data.summary}</p>
          </Card>

          {data.increases.length > 0 && (
            <Card className="mt-3.5 border-clay/40">
              <SectionHeader title="Gastos subindo" aside="vs. média de 3 meses" />
              <ul className="mt-2 flex flex-col gap-2">
                {data.increases.map((item) => (
                  <li
                    key={item.categoryId}
                    className="flex items-baseline justify-between gap-3 text-[13px]"
                  >
                    <span className="font-medium">{item.name}</span>
                    <span className="text-clay">
                      ↑ {formatMoney(item.deltaCents, { hideCents })}
                      <span className="ml-1 text-muted">
                        (média {formatMoney(item.averageCents, { hideCents })})
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="mt-3.5">
            <SectionHeader title="Ranking" aside="vs. mês anterior" />
            <ul className="mt-2">
              {data.groups.map((group, index) => (
                <GroupRow
                  key={group.categoryId}
                  group={group}
                  rank={index + 1}
                  hideCents={hideCents}
                />
              ))}
            </ul>
          </Card>

          <Card className="mt-3.5">
            <SectionHeader title="Últimos 6 meses" />
            <Trend report={data} hideCents={hideCents} />
          </Card>
        </>
      )}
    </div>
  );
}

function Comparison({ report, hideCents }: { report: SpendingReport; hideCents: boolean }) {
  const delta = report.totalCents - report.previousTotalCents;
  if (report.previousTotalCents === 0) {
    return <p className="text-[12px] text-muted">sem gastos no mês anterior</p>;
  }
  return (
    <p className={clsx('text-[12px]', delta > 0 ? 'text-clay' : 'text-green')}>
      {delta > 0 ? '↑' : '↓'} {formatMoney(Math.abs(delta), { hideCents })}{' '}
      <span className="text-muted">vs. mês anterior</span>
    </p>
  );
}

/** Rosca de distribuição: um arco por grupo, na cor da categoria. */
function Donut({ groups, total }: { groups: SpendingItem[]; total: number }) {
  const radius = 15.9155; // circunferência = 100
  // Cada arco começa onde o anterior terminou (a partir das 12h).
  const segments = groups
    .filter((group) => group.totalCents > 0)
    .reduce<Array<{ group: SpendingItem; share: number; offset: number }>>((list, group) => {
      const share = (group.totalCents / Math.max(total, 1)) * 100;
      const previous = list.at(-1);
      const offset = previous ? previous.offset - previous.share : 25;
      return [...list, { group, share, offset }];
    }, []);

  return (
    <svg
      viewBox="0 0 42 42"
      className="size-[104px] shrink-0"
      role="img"
      aria-label="Distribuição dos gastos do mês por grupo"
    >
      <circle cx="21" cy="21" r={radius} fill="none" className="stroke-line-soft" strokeWidth="6" />
      {segments.map(({ group, share, offset }) => (
        <circle
          key={group.categoryId}
          cx="21"
          cy="21"
          r={radius}
          fill="none"
          stroke={group.color}
          strokeWidth="6"
          strokeDasharray={`${share} ${100 - share}`}
          strokeDashoffset={offset}
        >
          <title>
            {group.name}: {group.percent}%
          </title>
        </circle>
      ))}
    </svg>
  );
}

function Delta({
  item,
  hideCents,
}: {
  item: SpendingItem | SpendingItem['children'][number];
  hideCents: boolean;
}) {
  const delta = item.totalCents - item.previousCents;
  if (delta === 0 || item.previousCents === 0) return null;
  return (
    <span className={clsx('text-[11px]', delta > 0 ? 'text-clay' : 'text-green')}>
      {delta > 0 ? '↑' : '↓'} {formatMoney(Math.abs(delta), { hideCents })}
    </span>
  );
}

function GroupRow({
  group,
  rank,
  hideCents,
}: {
  group: SpendingItem;
  rank: number;
  hideCents: boolean;
}) {
  const [open, setOpen] = useState(false);
  const expandable = group.children.length > 0;
  return (
    <li className="border-b border-line-soft py-2.5 last:border-0">
      <button
        type="button"
        onClick={() => expandable && setOpen((value) => !value)}
        aria-expanded={expandable ? open : undefined}
        className="flex w-full items-center gap-3 text-left"
      >
        <span className="w-4 text-[12px] font-semibold text-muted">{rank}</span>
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-full"
          style={{ background: group.color }}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {group.name}
            {expandable && <span className="ml-1 text-muted">{open ? '▴' : '▾'}</span>}
            {group.increased && (
              <span className="ml-1.5 text-[11px] font-semibold text-clay">subindo</span>
            )}
          </span>
          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line-soft">
            <span
              className="block h-full rounded-full"
              style={{ width: `${group.percent}%`, background: group.color }}
            />
          </span>
        </span>
        <span className="text-right">
          <Money
            cents={group.totalCents}
            hideCents={hideCents}
            className="block font-display text-[14px] font-semibold"
          />
          <span className="text-[11px] text-muted">{group.percent}%</span>{' '}
          <Delta item={group} hideCents={hideCents} />
        </span>
      </button>
      {open && (
        <ul className="mt-2 ml-7 flex flex-col gap-1.5">
          {group.children.map((child) => (
            <li
              key={child.categoryId}
              className="flex items-center justify-between gap-3 text-[13px]"
            >
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={{ background: child.color }}
                />
                {child.name}
                {child.increased && (
                  <span className="text-[11px] font-semibold text-clay">subindo</span>
                )}
              </span>
              <span className="text-soft">
                <Money cents={child.totalCents} hideCents={hideCents} />{' '}
                <Delta item={child} hideCents={hideCents} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Trend({ report, hideCents }: { report: SpendingReport; hideCents: boolean }) {
  const max = Math.max(...report.trend.map((item) => item.totalCents), 1);
  return (
    <div className="mt-3 flex h-28 items-end gap-2">
      {report.trend.map((item, index) => {
        const last = index === report.trend.length - 1;
        return (
          <div
            key={item.month}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
          >
            <span className="text-[10px] text-muted">
              {item.totalCents
                ? formatMoney(item.totalCents, { hideCents: true, withSymbol: false })
                : '—'}
            </span>
            <div
              className={clsx('w-full rounded-md', last ? 'bg-ink' : 'bg-pebble')}
              style={{ height: `${Math.max(4, (item.totalCents / max) * 70)}px` }}
              aria-hidden
            />
            <span
              className={clsx(
                'text-[11px] uppercase',
                last ? 'font-semibold text-ink' : 'text-muted',
              )}
            >
              {item.label}
            </span>
          </div>
        );
      })}
      <p className="sr-only">
        Gastos por mês:{' '}
        {report.trend
          .map((item) => `${item.label} ${formatMoney(item.totalCents, { hideCents })}`)
          .join('; ')}
      </p>
    </div>
  );
}
