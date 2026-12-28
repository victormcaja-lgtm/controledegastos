import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../application/queries.dart';
import '../../application/session.dart';
import '../../core/dates.dart';
import '../../core/money.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../month_widgets.dart';
import '../widgets.dart';

const _monthsBack = 2;
const _monthsAhead = 9;

/// Previsão mensal: como cada mês fecha, do mês retrasado até 9 meses à
/// frente. As barras mostram o saldo no fim de cada mês, pintadas pela
/// situação, para enxergar de longe os meses apertados.
class ForecastScreen extends ConsumerStatefulWidget {
  const ForecastScreen({super.key});

  @override
  ConsumerState<ForecastScreen> createState() => _ForecastScreenState();
}

class _ForecastScreenState extends ConsumerState<ForecastScreen> {
  String _selected = currentMonthRef();

  @override
  Widget build(BuildContext context) {
    final current = currentMonthRef();
    final range = (
      from: '${addMonths(current, -_monthsBack)}-01',
      to: lastDayOfMonthISO('${addMonths(current, _monthsAhead)}-01'),
    );
    final cashflow = ref.watch(cashflowProvider(range));
    final hideCents = watchHideCents(ref);
    Future<void> reload() => ref.refresh(cashflowProvider(range).future).then((_) {});

    return PageBody(
      onRefresh: reload,
      children: [
        const PageTitle('Previsão'),
        Text(
          'Como cada mês deve fechar, com as entradas, contas e o seu gasto médio.',
          style: body(size: 13, color: GranaColors.soft),
        ),
        gap14,
        AsyncBody<Cashflow>(
          value: cashflow,
          onRetry: reload,
          builder: (data) {
            if (!data.configured) {
              return const EmptyState(
                title: 'Informe seu saldo primeiro',
                description: 'Na tela inicial, diga quanto você tem hoje na conta para ver a previsão dos meses.',
              );
            }
            final months = data.months;
            final tight = months.where((m) => m.month.compareTo(current) >= 0 && m.status != 'GREEN').toList();
            final detail = months.where((m) => m.month == _selected).firstOrNull ?? months.firstOrNull;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                GranaCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _MonthsChart(
                        months: months,
                        selected: _selected,
                        current: current,
                        onSelect: (month) => setState(() => _selected = month),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        _tightMessage(tight),
                        style: body(
                          size: 12.5,
                          color: tight.any((m) => m.status == 'RED') ? GranaColors.clay : GranaColors.soft,
                        ),
                      ),
                    ],
                  ),
                ),
                if (detail != null) ...[
                  gap14,
                  _MonthDetail(key: ValueKey(detail.month), month: detail, current: current, hideCents: hideCents),
                ],
                gap14,
                for (final month in months)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Material(
                      color: GranaColors.card,
                      borderRadius: BorderRadius.circular(16),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(16),
                        onTap: () => setState(() => _selected = month.month),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: month.month == _selected ? GranaColors.ink : GranaColors.line),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 10,
                                height: 10,
                                decoration: BoxDecoration(
                                  color: statusCopy(month.status).color,
                                  shape: BoxShape.circle,
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  month.month == current ? '${month.label} · atual' : month.label,
                                  style: body(size: 14, weight: FontWeight.w500),
                                ),
                              ),
                              MoneyText(
                                month.closingCents,
                                hideCents: hideCents,
                                style: display(
                                  size: 14,
                                  weight: FontWeight.w600,
                                  color: month.closingCents < 0 ? GranaColors.clay : GranaColors.ink,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// "Atenção em março e abril" ou, para muitos meses, "a partir de janeiro".
String _tightMessage(List<CashflowMonth> tight) {
  if (tight.isEmpty) return 'Nenhum mês apertado pela frente. 👏';
  final names = [for (final m in tight) m.label.split(' ').first.toLowerCase()];
  final when = names.length > 3
      ? 'a partir de ${names.first}'
      : names.length == 1
          ? 'em ${names.first}'
          : 'em ${names.sublist(0, names.length - 1).join(', ')} e ${names.last}';
  return tight.any((m) => m.status == 'RED')
      ? 'Atenção $when: em algum dia o saldo previsto fica negativo.'
      : 'Atenção $when: dá para pagar tudo, mas sobra pouca margem.';
}

class _MonthsChart extends StatelessWidget {
  const _MonthsChart({required this.months, required this.selected, required this.current, required this.onSelect});

  final List<CashflowMonth> months;
  final String selected;
  final String current;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    const height = 120.0;
    final values = [for (final m in months) m.closingCents];
    final max = values.fold<int>(1, (a, b) => b > a ? b : a);
    final min = values.fold<int>(0, (a, b) => b < a ? b : a);
    final span = (max - min) == 0 ? 1 : max - min;
    final zero = max / span * height;

    return Column(
      children: [
        SizedBox(
          height: height,
          child: Stack(
            children: [
              if (min < 0)
                Positioned(
                  top: zero,
                  left: 0,
                  right: 0,
                  child: Container(height: 1, color: GranaColors.clay.withValues(alpha: 0.6)),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final (index, month) in months.indexed) ...[
                    if (index > 0) const SizedBox(width: 6),
                    Expanded(
                      child: Semantics(
                        button: true,
                        label: '${month.label}: ${statusCopy(month.status).title}',
                        child: GestureDetector(
                          onTap: () => onSelect(month.month),
                          child: Stack(
                            children: [
                              Positioned(
                                left: 0,
                                right: 0,
                                top: month.closingCents >= 0
                                    ? zero - (month.closingCents.abs() / span * height).clamp(3, height)
                                    : zero,
                                height: (month.closingCents.abs() / span * height).clamp(3, height),
                                child: Opacity(
                                  opacity: month.month == selected
                                      ? 1
                                      : month.month.compareTo(current) < 0
                                          ? 0.3
                                          : 0.55,
                                  child: Container(
                                    decoration: BoxDecoration(
                                      color: statusCopy(month.status).color,
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            for (final (index, month) in months.indexed) ...[
              if (index > 0) const SizedBox(width: 6),
              Expanded(
                child: Text(
                  monthNameShort(month.month).toUpperCase(),
                  textAlign: TextAlign.center,
                  style: body(
                    size: 9.5,
                    weight: month.month == selected ? FontWeight.w600 : FontWeight.w400,
                    color: month.month == selected ? GranaColors.ink : GranaColors.muted,
                  ),
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }
}

class _MonthDetail extends StatefulWidget {
  const _MonthDetail({super.key, required this.month, required this.current, required this.hideCents});

  final CashflowMonth month;
  final String current;
  final bool hideCents;

  @override
  State<_MonthDetail> createState() => _MonthDetailState();
}

class _MonthDetailState extends State<_MonthDetail> {
  bool _saveOpen = false;

  @override
  Widget build(BuildContext context) {
    final month = widget.month;
    final hideCents = widget.hideCents;
    final kind = month.closed
        ? 'fechado'
        : month.month == widget.current
            ? 'em andamento'
            : 'previsto';
    final leftover = (month.resultCents - month.savedCents).clamp(0, 1 << 62);
    final canSave = month.month.compareTo(widget.current) <= 0 && leftover > 0;

    Widget line(String label, int cents, {Color? color, bool signed = false, bool strong = false}) => Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  label,
                  style: body(
                    size: 13,
                    color: strong ? GranaColors.ink : GranaColors.muted,
                    weight: strong ? FontWeight.w500 : FontWeight.w400,
                  ),
                ),
              ),
              MoneyText(
                cents,
                hideCents: hideCents,
                signed: signed,
                style: strong
                    ? display(size: 14, weight: FontWeight.w600, color: color ?? GranaColors.ink)
                    : body(size: 13, color: color ?? GranaColors.ink),
              ),
            ],
          ),
        );

    return GranaCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: month.label,
                        style: display(size: 16, weight: FontWeight.w600),
                      ),
                      TextSpan(
                        text: ' · $kind',
                        style: body(size: 12, color: GranaColors.muted),
                      ),
                    ],
                  ),
                ),
              ),
              StatusBadge(status: month.status),
            ],
          ),
          line('Começa com', month.openingCents),
          line('Receitas', month.inCents, color: GranaColors.green, signed: true),
          line('Despesas', -month.outCents, signed: true),
          if (month.pendingCents > 0) line('· contas a pagar', month.pendingCents, color: GranaColors.soft),
          if (month.savedCents > 0) line('Guardado em metas', -month.savedCents, signed: true),
          const Padding(
            padding: EdgeInsets.only(top: 8),
            child: Divider(height: 1, color: GranaColors.lineSoft),
          ),
          line(
            'Saldo projetado',
            month.closingCents,
            strong: true,
            color: month.closingCents < 0 ? GranaColors.clay : null,
          ),
          if (month.lowestCents < 0)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                'Em algum dia do mês o saldo previsto fica em ${formatMoney(month.lowestCents, hideCents: hideCents)}.',
                style: body(size: 12, color: GranaColors.clay),
              ),
            ),
          if (canSave) ...[
            const SizedBox(height: 6),
            LinkText(
              _saveOpen ? 'fechar' : 'guardar a sobra numa meta',
              onTap: () => setState(() => _saveOpen = !_saveOpen),
            ),
            if (_saveOpen) _SaveLeftover(suggested: leftover, onDone: () => setState(() => _saveOpen = false)),
          ],
        ],
      ),
    );
  }
}

class _SaveLeftover extends ConsumerStatefulWidget {
  const _SaveLeftover({required this.suggested, required this.onDone});

  final int suggested;
  final VoidCallback onDone;

  @override
  ConsumerState<_SaveLeftover> createState() => _SaveLeftoverState();
}

class _SaveLeftoverState extends ConsumerState<_SaveLeftover> {
  late final _value = TextEditingController(text: centsToInput(widget.suggested));
  String? _goalId;
  bool _busy = false;

  @override
  void dispose() {
    _value.dispose();
    super.dispose();
  }

  Future<void> _save(String? goalId) async {
    final cents = parseBRLToCents(_value.text);
    if (cents == null || cents <= 0 || goalId == null) {
      showToast(context, 'Escolha a meta e o valor.', error: true);
      return;
    }
    setState(() => _busy = true);
    try {
      await ref.read(granaApiProvider).depositToGoal(goalId, cents);
      if (!mounted) return;
      showToast(context, '${formatMoney(cents)} guardados');
      ref.invalidateMoney();
      widget.onDone();
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para guardar.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final goals = ref.watch(goalsProvider).value;
    if (goals != null && goals.isEmpty) {
      return Padding(
        padding: const EdgeInsets.only(top: 8),
        child: Wrap(
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text('Crie uma meta em ', style: body(size: 13, color: GranaColors.soft)),
            LinkText('Guardar', onTap: () => context.go('/guardar')),
            Text(' para mandar a sobra para lá.', style: body(size: 13, color: GranaColors.soft)),
          ],
        ),
      );
    }
    final selected = _goalId ?? goals?.firstOrNull?.id;

    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Column(
        children: [
          GranaSelect<String>(
            value: selected,
            items: [for (final goal in goals ?? const <Goal>[]) (goal.id, goal.name)],
            onChanged: (id) => setState(() => _goalId = id),
          ),
          gap8,
          Row(
            children: [
              Expanded(
                child: GranaInput(controller: _value, keyboard: GranaInput.money),
              ),
              const SizedBox(width: 8),
              GranaButton(label: 'Guardar', loading: _busy, onPressed: () => _save(selected)),
            ],
          ),
        ],
      ),
    );
  }
}
