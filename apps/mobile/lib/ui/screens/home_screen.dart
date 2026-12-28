import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../application/queries.dart';
import '../../application/session.dart';
import '../../core/dates.dart';
import '../../core/money.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../../core/css_color.dart';
import '../month_widgets.dart';
import '../widgets.dart';

/// Tela inicial: responde, nesta ordem, "estou tranquilo?", "quanto posso
/// gastar hoje?", "quanto tenho?", "como fecho o mês?", "o que falta pagar?" e
/// "onde estou gastando mais?" — espelho da Home do site.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final today = localTodayISO();
    final range = (from: '${today.substring(0, 7)}-01', to: lastDayOfMonthISO(today));
    final cashflow = ref.watch(cashflowProvider(range));
    final spending = ref.watch(spendingReportProvider(today.substring(0, 7)));
    final hideCents = watchHideCents(ref);

    Future<void> reload() async {
      ref.invalidate(settingsProvider);
      ref.invalidate(spendingReportProvider);
      return ref.refresh(cashflowProvider(range).future).then((_) {});
    }

    return PageBody(
      onRefresh: reload,
      children: [
        AsyncBody<Cashflow>(
          value: cashflow,
          onRetry: reload,
          builder: (data) => data.configured && data.currentMonth != null
              ? _MonthView(
                  data: data,
                  month: data.currentMonth!,
                  today: today,
                  monthEnd: range.to,
                  top: [
                    for (final item in spending.value?.groups ?? const <SpendingItem>[])
                      if (item.totalCents > 0) item,
                  ].take(3).toList(),
                  hideCents: hideCents,
                )
              : _OpeningBalanceForm(today: today),
        ),
      ],
    );
  }
}

class _MonthView extends StatelessWidget {
  const _MonthView({
    required this.data,
    required this.month,
    required this.today,
    required this.monthEnd,
    required this.top,
    required this.hideCents,
  });

  final Cashflow data;
  final CurrentMonthSummary month;
  final String today;
  final String monthEnd;
  final List<SpendingItem> top;
  final bool hideCents;

  @override
  Widget build(BuildContext context) {
    final copy = statusCopy(month.status);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        PageTitle(
          month.label,
          trailing: OutlinedButton.icon(
            onPressed: () => context.go('/mais'),
            icon: const Icon(Icons.menu_rounded, size: 18, color: GranaColors.soft),
            label: Text(
              'Mais',
              style: body(size: 13, weight: FontWeight.w500, color: GranaColors.soft),
            ),
            style: OutlinedButton.styleFrom(
              backgroundColor: GranaColors.card,
              side: const BorderSide(color: GranaColors.line),
              shape: const StadiumBorder(),
            ),
          ),
        ),
        GranaCard(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 22),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      copy.title,
                      style: display(size: 15, weight: FontWeight.w600, color: copy.color),
                    ),
                  ),
                  Text('termômetro', style: body(size: 12, color: GranaColors.muted)),
                ],
              ),
              const SizedBox(height: 8),
              ThermometerBar(status: month.status),
              const SizedBox(height: 8),
              Text(copy.description, style: body(size: 12.5, color: GranaColors.soft, height: 1.45)),
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Divider(height: 1, color: GranaColors.lineSoft),
              ),
              Text(
                'VOCÊ PODE GASTAR',
                style: body(size: 11.5, weight: FontWeight.w600, color: GranaColors.muted),
              ),
              const SizedBox(height: 2),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  children: [
                    MoneyText(
                      month.dailyAllowanceCents,
                      hideCents: hideCents,
                      style: display(
                        size: 40,
                        weight: FontWeight.w700,
                        letterSpacing: -1.2,
                        color: month.dailyAllowanceCents == 0 ? GranaColors.clay : GranaColors.ink,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      'por dia',
                      style: display(size: 18, weight: FontWeight.w600, color: GranaColors.soft),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 4),
              Text(
                '${month.daysLeft == 1 ? 'hoje é o último dia do mês' : 'até ${shortDate(monthEnd)} · faltam ${month.daysLeft} dias'}'
                '${month.freeCents > 0 ? ' · livre no mês: ${formatMoney(month.freeCents, hideCents: hideCents)}' : ''}',
                style: body(size: 12.5, color: GranaColors.muted),
              ),
            ],
          ),
        ),
        gap14,
        Row(
          children: [
            _Stat(label: 'Saldo atual', cents: data.todayBalanceCents, hideCents: hideCents),
            const SizedBox(width: 12),
            _Stat(label: 'Fecha o mês com', cents: month.closingCents, hideCents: hideCents, hint: 'previsto'),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            _Stat(
              label: 'Entrou no mês',
              cents: month.incomeCents,
              hideCents: hideCents,
              income: true,
              hint: month.expectedIncomeCents > 0
                  ? '+ ${formatMoney(month.expectedIncomeCents, hideCents: hideCents)} previsto'
                  : null,
            ),
            const SizedBox(width: 12),
            _Stat(
              label: 'Saiu no mês',
              cents: month.expenseCents,
              hideCents: hideCents,
              hint: month.obligationsCents > 0
                  ? '+ ${formatMoney(month.obligationsCents, hideCents: hideCents)} a pagar'
                  : null,
            ),
          ],
        ),
        gap14,
        PendingPaymentsCard(payments: month.pendingPayments, today: today, hideCents: hideCents),
        if (data.pendingIncomes.isNotEmpty) ...[
          gap14,
          PendingIncomesCard(incomes: data.pendingIncomes, hideCents: hideCents),
        ],
        gap14,
        GranaCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SectionHeader(
                title: 'Onde mais gastei',
                aside: LinkText('ver tudo', size: 12, onTap: () => context.go('/gastos')),
              ),
              if (top.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Text('Nenhum gasto lançado neste mês ainda.', style: body(size: 13, color: GranaColors.muted)),
                )
              else
                for (final item in top)
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(item.name, style: body(size: 13, weight: FontWeight.w500)),
                            ),
                            Text(
                              '${formatMoney(item.totalCents, hideCents: hideCents)} · ${item.percent}%',
                              style: body(size: 13, color: GranaColors.soft),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        ProgressLine(
                          percent: (item.totalCents / top.first.totalCents * 100).round().clamp(3, 100),
                          height: 6,
                          color: parseCssColor(item.color),
                        ),
                      ],
                    ),
                  ),
            ],
          ),
        ),
        if (data.dailyAverageCents > 0) ...[
          const SizedBox(height: 14),
          Text(
            'O fechamento previsto já desconta um gasto médio de '
            '${formatMoney(data.dailyAverageCents, hideCents: hideCents)} por dia.',
            style: body(size: 12, color: GranaColors.muted, height: 1.45),
          ),
        ],
      ],
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.cents, required this.hideCents, this.hint, this.income = false});

  final String label;
  final int cents;
  final bool hideCents;
  final String? hint;
  final bool income;

  @override
  Widget build(BuildContext context) => Expanded(
        child: GranaCard(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: body(size: 12, color: GranaColors.muted)),
              const SizedBox(height: 3),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: MoneyText(
                  cents,
                  hideCents: hideCents,
                  style: display(
                    size: 19,
                    weight: FontWeight.w600,
                    letterSpacing: -0.4,
                    color: cents < 0
                        ? GranaColors.clay
                        : income
                            ? GranaColors.green
                            : GranaColors.ink,
                  ),
                ),
              ),
              if (hint != null) Text(hint!, style: body(size: 11, color: GranaColors.muted)),
            ],
          ),
        ),
      );
}

class _OpeningBalanceForm extends ConsumerStatefulWidget {
  const _OpeningBalanceForm({required this.today});

  final String today;

  @override
  ConsumerState<_OpeningBalanceForm> createState() => _OpeningBalanceFormState();
}

class _OpeningBalanceFormState extends ConsumerState<_OpeningBalanceForm> {
  final _value = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _value.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final cents = parseBRLToCents(_value.text);
    if (cents == null) {
      showToast(context, 'Digite quanto você tem na conta, por exemplo 1.250,00.', error: true);
      return;
    }
    setState(() => _busy = true);
    try {
      await ref.read(granaApiProvider).updateSettings({'openingBalanceCents': cents, 'openingDate': widget.today});
      if (!mounted) return;
      showToast(context, 'Pronto! Seu saldo futuro está ligado.');
      ref
        ..invalidate(settingsProvider)
        ..invalidateMoney();
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para salvar.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => GranaCard(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 22),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Quanto você tem hoje na conta?',
                style: display(size: 22, weight: FontWeight.w700, letterSpacing: -0.4)),
            gap8,
            Text(
              'A partir desse número o Grana mostra seu saldo dia a dia: o que já aconteceu e o que vem por aí '
              '(salário, contas, faturas). O que sobrar num mês passa para o seguinte, e conta não paga fica '
              'acumulando até você pagar.',
              style: body(size: 13, color: GranaColors.soft, height: 1.5),
            ),
            const SizedBox(height: 20),
            LabeledField(
              label: 'Saldo atual (R\$)',
              hint: 'Some suas contas correntes. Se estiver no cheque especial, use o sinal de menos.',
              child: GranaInput(
                controller: _value,
                hint: '1.250,00',
                keyboard: GranaInput.money,
                autofocus: true,
                onSubmitted: (_) => _save(),
              ),
            ),
            gap12,
            GranaButton(label: 'Começar', size: ButtonSize.lg, fullWidth: true, loading: _busy, onPressed: _save),
            gap12,
            Text(
              'Lançamentos e contas de hoje em diante entram na conta. O que venceu antes de hoje já está dentro desse saldo.',
              style: body(size: 11.5, color: GranaColors.muted, height: 1.45),
            ),
          ],
        ),
      );
}
