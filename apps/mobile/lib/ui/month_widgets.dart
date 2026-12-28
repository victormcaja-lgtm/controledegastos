import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../application/queries.dart';
import '../application/session.dart';
import '../core/dates.dart';
import '../core/money.dart';
import '../core/theme.dart';
import '../data/models.dart';
import 'widgets.dart';

/// Termômetro financeiro — os mesmos textos e cores do site
/// (`apps/web/src/components/organisms/Thermometer.tsx`).
typedef StatusCopy = ({String title, String description, Color color});

StatusCopy statusCopy(String status) => switch (status) {
      'RED' => (
          title: 'Saldo negativo',
          description: 'O que está previsto para sair passa do dinheiro disponível.',
          color: GranaColors.clay,
        ),
      'YELLOW' => (
          title: 'Contas em dia',
          description: 'Dá para pagar tudo, mas sobra pouca margem. Vá com calma.',
          color: GranaColors.amber,
        ),
      _ => (
          title: 'Dinheiro rendendo',
          description: 'Depois de todas as contas do mês ainda sobra dinheiro livre.',
          color: GranaColors.green,
        ),
    };

/// Três faixas; a da situação atual fica acesa.
class ThermometerBar extends StatelessWidget {
  const ThermometerBar({super.key, required this.status});

  final String status;

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Termômetro financeiro: ${statusCopy(status).title}',
        child: Row(
          children: [
            for (final (index, item) in ['RED', 'YELLOW', 'GREEN'].indexed) ...[
              if (index > 0) const SizedBox(width: 4),
              Expanded(
                child: Container(
                  height: 8,
                  decoration: BoxDecoration(
                    color: item == status ? statusCopy(item).color : GranaColors.lineSoft,
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
              ),
            ],
          ],
        ),
      );
}

class StatusBadge extends StatelessWidget {
  const StatusBadge({super.key, required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final copy = statusCopy(status);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: copy.color.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(color: copy.color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 5),
          Text(
            copy.title,
            style: body(size: 11, weight: FontWeight.w600, color: copy.color),
          ),
        ],
      ),
    );
  }
}

/// Contas e faturas até o fim do mês. Conta fixa recebe baixa com um toque.
class PendingPaymentsCard extends ConsumerStatefulWidget {
  const PendingPaymentsCard({super.key, required this.payments, required this.today, required this.hideCents});

  final List<PendingPayment> payments;
  final String today;
  final bool hideCents;

  @override
  ConsumerState<PendingPaymentsCard> createState() => _PendingPaymentsCardState();
}

class _PendingPaymentsCardState extends ConsumerState<PendingPaymentsCard> {
  String? _busy;

  Future<void> _pay(PendingPayment payment) async {
    setState(() => _busy = payment.refId);
    try {
      await ref.read(granaApiProvider).setBillPayment(payment.refId, month: payment.month, paid: true);
      if (!mounted) return;
      showToast(context, '${payment.name} paga');
      ref.invalidateMoney();
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para dar baixa.');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final payments = widget.payments;
    final total = payments.fold<int>(0, (sum, item) => sum + item.amountCents);
    final late = payments.where((item) => item.late).length;
    return GranaCard(
      borderColor: late > 0 ? GranaColors.clay.withValues(alpha: 0.4) : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SectionHeader(
            title: 'Contas pendentes',
            aside: LinkText('ver contas', size: 12, onTap: () => context.go('/contas')),
          ),
          if (payments.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text('Tudo pago até o fim do mês.', style: body(size: 13, color: GranaColors.muted)),
            )
          else ...[
            const SizedBox(height: 4),
            Text(
              '${formatMoney(total, hideCents: widget.hideCents)} até o fim do mês'
              '${late > 0 ? ' · $late atrasada${late == 1 ? '' : 's'} (conta não paga acumula)' : ''}',
              style: body(size: 12.5, color: GranaColors.soft),
            ),
            for (var i = 0; i < payments.length; i++)
              ListRow(
                last: i == payments.length - 1,
                child: Row(
                  children: [
                    DateBadge(
                      day: payments[i].dueDate.substring(8, 10),
                      month: monthNameShort(payments[i].dueDate.substring(0, 7)),
                      alert: payments[i].late,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            payments[i].name,
                            overflow: TextOverflow.ellipsis,
                            style: body(size: 14, weight: FontWeight.w500),
                          ),
                          Text(
                            payments[i].late
                                ? 'atrasada desde ${shortDate(payments[i].dueDate)}'
                                : '${payments[i].kind == 'CARD_INVOICE' ? 'fatura · ' : ''}vence ${dayLabel(payments[i].dueDate, widget.today).toLowerCase()}',
                            style: body(size: 11.5, color: payments[i].late ? GranaColors.clay : GranaColors.muted),
                          ),
                        ],
                      ),
                    ),
                    MoneyText(
                      payments[i].amountCents,
                      hideCents: widget.hideCents,
                      style: display(size: 14, weight: FontWeight.w600),
                    ),
                    if (payments[i].kind == 'BILL') ...[
                      const SizedBox(width: 8),
                      GranaButton(
                        label: 'Paguei',
                        size: ButtonSize.sm,
                        variant: payments[i].late ? ButtonVariant.primary : ButtonVariant.secondary,
                        loading: _busy == payments[i].refId,
                        onPressed: () => _pay(payments[i]),
                      ),
                    ],
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}

/// Entradas fixas esperando "Recebi". Até confirmar, são previsão: contam no
/// fechamento do mês, mas não no saldo de hoje.
class PendingIncomesCard extends ConsumerStatefulWidget {
  const PendingIncomesCard({super.key, required this.incomes, required this.hideCents});

  final List<PendingIncome> incomes;
  final bool hideCents;

  @override
  ConsumerState<PendingIncomesCard> createState() => _PendingIncomesCardState();
}

class _PendingIncomesCardState extends ConsumerState<PendingIncomesCard> {
  final _custom = TextEditingController();
  String? _customFor;
  String? _busy;

  @override
  void dispose() {
    _custom.dispose();
    super.dispose();
  }

  String _key(PendingIncome income) => '${income.incomeId}|${income.month}';

  Future<void> _receive(PendingIncome income, {int? amountCents}) async {
    setState(() => _busy = _key(income));
    try {
      await ref
          .read(granaApiProvider)
          .confirmIncome(income.incomeId, month: income.month, receivedOn: localTodayISO(), amountCents: amountCents);
      if (!mounted) return;
      showToast(context, '${income.name} recebido');
      _custom.clear();
      setState(() => _customFor = null);
      ref.invalidateMoney();
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para confirmar.');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final incomes = widget.incomes;
    return GranaCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SectionHeader(title: 'A receber'),
          const SizedBox(height: 4),
          Text(
            'Confirme quando cair: até lá, a entrada é só previsão.',
            style: body(size: 12.5, color: GranaColors.soft),
          ),
          for (var i = 0; i < incomes.length; i++)
            ListRow(
              last: i == incomes.length - 1,
              child: Column(
                children: [
                  Row(
                    children: [
                      DateBadge(day: incomes[i].dueDate.substring(8, 10), month: monthNameShort(incomes[i].month)),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(incomes[i].name, style: body(size: 14, weight: FontWeight.w500)),
                            Text(
                              incomes[i].late
                                  ? 'devia ter caído em ${shortDate(incomes[i].dueDate)}'
                                  : 'previsto para ${shortDate(incomes[i].dueDate)}',
                              style: body(size: 11.5, color: incomes[i].late ? GranaColors.clay : GranaColors.muted),
                            ),
                          ],
                        ),
                      ),
                      MoneyText(
                        incomes[i].amountCents,
                        hideCents: widget.hideCents,
                        signed: true,
                        style: display(size: 15, weight: FontWeight.w600, color: GranaColors.green),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      GranaButton(
                        label: 'Recebi ${formatMoney(incomes[i].amountCents, hideCents: widget.hideCents)}',
                        size: ButtonSize.sm,
                        loading: _busy == _key(incomes[i]),
                        onPressed: () => _receive(incomes[i]),
                      ),
                      const SizedBox(width: 8),
                      GranaButton(
                        label: 'Outro valor',
                        size: ButtonSize.sm,
                        variant: ButtonVariant.secondary,
                        onPressed: () =>
                            setState(() => _customFor = _customFor == _key(incomes[i]) ? null : _key(incomes[i])),
                      ),
                    ],
                  ),
                  if (_customFor == _key(incomes[i]))
                    Padding(
                      padding: const EdgeInsets.only(top: 10),
                      child: Row(
                        children: [
                          Expanded(
                            child: GranaInput(
                              controller: _custom,
                              hint: 'Valor recebido (R\$)',
                              keyboard: const TextInputType.numberWithOptions(decimal: true),
                            ),
                          ),
                          const SizedBox(width: 8),
                          GranaButton(
                            label: 'Salvar',
                            onPressed: () {
                              final cents = parseBRLToCents(_custom.text);
                              if (cents == null || cents <= 0) {
                                showToast(context, 'Informe o valor que caiu.', error: true);
                                return;
                              }
                              _receive(incomes[i], amountCents: cents);
                            },
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
