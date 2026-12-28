import { clsx } from 'clsx';
import type { FinancialStatus } from '@grana/shared';

export const STATUS_COPY: Record<
  FinancialStatus,
  { title: string; description: string; text: string; dot: string; soft: string }
> = {
  GREEN: {
    title: 'Dinheiro rendendo',
    description: 'Depois de todas as contas do mês ainda sobra dinheiro livre.',
    text: 'text-green',
    dot: 'bg-green',
    soft: 'bg-green/10',
  },
  YELLOW: {
    title: 'Contas em dia',
    description: 'Dá para pagar tudo, mas sobra pouca margem. Vá com calma.',
    text: 'text-amber',
    dot: 'bg-amber',
    soft: 'bg-amber/10',
  },
  RED: {
    title: 'Saldo negativo',
    description: 'O que está previsto para sair passa do dinheiro disponível.',
    text: 'text-clay',
    dot: 'bg-clay',
    soft: 'bg-clay/10',
  },
};

const ORDER: FinancialStatus[] = ['RED', 'YELLOW', 'GREEN'];

/** Termômetro em três faixas; a ativa fica acesa. */
export function ThermometerBar({ status }: { status: FinancialStatus }) {
  return (
    <div
      role="img"
      aria-label={`Termômetro financeiro: ${STATUS_COPY[status].title}`}
      className="flex gap-1"
    >
      {ORDER.map((item) => (
        <span
          key={item}
          aria-hidden
          className={clsx(
            'h-2 flex-1 rounded-full transition-colors',
            item === status ? STATUS_COPY[item].dot : 'bg-line-soft',
          )}
        />
      ))}
    </div>
  );
}

/** Bolinha colorida com o nome da situação (usada nas listas de meses). */
export function StatusBadge({ status }: { status: FinancialStatus }) {
  const copy = STATUS_COPY[status];
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold',
        copy.soft,
        copy.text,
      )}
    >
      <span aria-hidden className={clsx('size-1.5 rounded-full', copy.dot)} />
      {copy.title}
    </span>
  );
}
