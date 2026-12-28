import { clsx } from 'clsx';
import { monthNameShort, type PendingPayment } from '@grana/shared';
import { Button } from '@/components/atoms/Button';
import { Money } from '@/components/atoms/Money';
import { useSettleBill } from '@/application/hooks/queries';
import { useToast } from '@/application/toast/ToastProvider';
import { dayLabel, shortDate } from '@/application/dates';
import { ApiRequestError } from '@/infra/http/api-client';

export interface PendingPaymentsListProps {
  payments: PendingPayment[];
  today: string;
  hideCents?: boolean;
}

/** Contas e faturas até o fim do mês. Conta fixa recebe baixa com um toque. */
export function PendingPaymentsList({
  payments,
  today,
  hideCents = false,
}: PendingPaymentsListProps) {
  const { show, showError } = useToast();
  const settle = useSettleBill();

  async function pay(payment: PendingPayment) {
    try {
      await settle.mutateAsync({ id: payment.refId, month: payment.month });
      show(`${payment.name} paga`);
    } catch (error) {
      showError(error instanceof ApiRequestError ? error.message : 'Não deu para dar baixa.');
    }
  }

  return (
    <ul className="mt-1">
      {payments.map((payment) => (
        <li
          key={`${payment.kind}-${payment.refId}-${payment.month}`}
          className="flex items-center gap-3 border-b border-line-soft py-2.5 last:border-0"
        >
          <div
            className={clsx(
              'flex size-10 shrink-0 flex-col items-center justify-center rounded-xl',
              payment.late ? 'bg-clay/15 text-clay' : 'bg-line-soft',
            )}
          >
            <span className="font-display text-sm leading-none font-bold">
              {payment.dueDate.slice(8, 10)}
            </span>
            <span className="text-[9px] uppercase">
              {monthNameShort(payment.dueDate.slice(0, 7))}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{payment.name}</p>
            <p className={clsx('text-[11.5px]', payment.late ? 'text-clay' : 'text-muted')}>
              {payment.late
                ? `atrasada desde ${shortDate(payment.dueDate)}`
                : payment.kind === 'CARD_INVOICE'
                  ? `fatura · vence ${dayLabel(payment.dueDate, today).toLowerCase()}`
                  : `vence ${dayLabel(payment.dueDate, today).toLowerCase()}`}
            </p>
          </div>
          <Money
            cents={payment.amountCents}
            hideCents={hideCents}
            className="font-display text-[14px] font-semibold"
          />
          {payment.kind === 'BILL' && (
            <Button
              size="sm"
              variant={payment.late ? 'primary' : 'secondary'}
              loading={settle.isPending && settle.variables?.id === payment.refId}
              onClick={() => void pay(payment)}
            >
              Paguei
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
