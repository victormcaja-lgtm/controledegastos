import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../application/queries.dart';
import '../../core/css_color.dart';
import '../../core/dates.dart';
import '../../core/money.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../widgets.dart';

/// Onde estou gastando mais: distribuição do mês, ranking por grupo (com os
/// itens de Gastos fixos), comparação com o mês anterior e a média de 3 meses
/// e os aumentos que merecem atenção — espelho da tela Gastos do site.
class SpendingScreen extends ConsumerStatefulWidget {
  const SpendingScreen({super.key});

  @override
  ConsumerState<SpendingScreen> createState() => _SpendingScreenState();
}

class _SpendingScreenState extends ConsumerState<SpendingScreen> {
  String _month = currentMonthRef();

  @override
  Widget build(BuildContext context) {
    final report = ref.watch(spendingReportProvider(_month));
    final hideCents = watchHideCents(ref);
    Future<void> reload() => ref.refresh(spendingReportProvider(_month).future).then((_) {});

    return PageBody(
      onRefresh: reload,
      children: [
        MonthSwitcher(
          month: _month,
          onChange: (m) => setState(() => _month = m),
          subtitle:
              report.value == null ? null : '${formatMoney(report.value!.totalCents, hideCents: hideCents)} em gastos',
        ),
        AsyncBody<SpendingReport>(
          value: report,
          onRetry: reload,
          builder: (data) => data.groups.isEmpty
              ? const EmptyState(
                  title: 'Nenhum gasto neste mês',
                  description: 'Quando você lançar saídas, aqui aparece onde o dinheiro está indo.',
                )
              : _ReportView(data: data, hideCents: hideCents),
        ),
      ],
    );
  }
}

class _ReportView extends StatelessWidget {
  const _ReportView({required this.data, required this.hideCents});

  final SpendingReport data;
  final bool hideCents;

  @override
  Widget build(BuildContext context) {
    final delta = data.totalCents - data.previousTotalCents;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        GranaCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  SizedBox.square(
                    dimension: 100,
                    child: CustomPaint(
                      painter: _DonutPainter([
                        for (final g in data.groups)
                          if (g.totalCents > 0)
                            (share: g.totalCents / math.max(data.totalCents, 1), color: parseCssColor(g.color)),
                      ]),
                    ),
                  ),
                  const SizedBox(width: 18),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Total do mês', style: body(size: 12, color: GranaColors.muted)),
                        FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: Alignment.centerLeft,
                          child: MoneyText(
                            data.totalCents,
                            hideCents: hideCents,
                            style: display(size: 26, weight: FontWeight.w700, letterSpacing: -0.6),
                          ),
                        ),
                        if (data.previousTotalCents == 0)
                          Text('sem gastos no mês anterior', style: body(size: 12, color: GranaColors.muted))
                        else
                          Text(
                            '${delta > 0 ? '↑' : '↓'} ${formatMoney(delta.abs(), hideCents: hideCents)} vs. mês anterior',
                            style: body(size: 12, color: delta > 0 ? GranaColors.clay : GranaColors.green),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Text(data.summary, style: body(size: 12.5, color: GranaColors.soft, height: 1.45)),
            ],
          ),
        ),
        if (data.increases.isNotEmpty) ...[
          gap14,
          GranaCard(
            borderColor: GranaColors.clay.withValues(alpha: 0.4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const SectionHeader(title: 'Gastos subindo', aside: Text('vs. média de 3 meses')),
                for (final item in data.increases)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(item.name, style: body(size: 13, weight: FontWeight.w500)),
                        ),
                        Text(
                          '↑ ${formatMoney(item.deltaCents, hideCents: hideCents)}',
                          style: body(size: 13, color: GranaColors.clay),
                        ),
                        Text(
                          ' (média ${formatMoney(item.averageCents, hideCents: hideCents)})',
                          style: body(size: 12, color: GranaColors.muted),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        gap14,
        GranaCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SectionHeader(title: 'Ranking', aside: Text('vs. mês anterior')),
              for (final (index, group) in data.groups.indexed)
                _GroupRow(group: group, rank: index + 1, hideCents: hideCents, last: index == data.groups.length - 1),
            ],
          ),
        ),
        gap14,
        GranaCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SectionHeader(title: 'Últimos 6 meses'),
              const SizedBox(height: 10),
              _Trend(trend: data.trend),
            ],
          ),
        ),
      ],
    );
  }
}

String _deltaText(int current, int previous, bool hideCents) {
  final delta = current - previous;
  if (delta == 0 || previous == 0) return '';
  return '${delta > 0 ? '↑' : '↓'} ${formatMoney(delta.abs(), hideCents: hideCents)}';
}

class _GroupRow extends StatefulWidget {
  const _GroupRow({required this.group, required this.rank, required this.hideCents, required this.last});

  final SpendingItem group;
  final int rank;
  final bool hideCents;
  final bool last;

  @override
  State<_GroupRow> createState() => _GroupRowState();
}

class _GroupRowState extends State<_GroupRow> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final group = widget.group;
    final expandable = group.children.isNotEmpty;
    final delta = group.totalCents - group.previousCents;
    return ListRow(
      last: widget.last,
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Column(
        children: [
          InkWell(
            onTap: expandable ? () => setState(() => _open = !_open) : null,
            child: Row(
              children: [
                SizedBox(
                  width: 18,
                  child: Text(
                    '${widget.rank}',
                    style: body(size: 12, weight: FontWeight.w600, color: GranaColors.muted),
                  ),
                ),
                ColorDot(group.color),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(
                              text: group.name,
                              style: body(size: 14, weight: FontWeight.w500),
                            ),
                            if (expandable)
                              WidgetSpan(
                                alignment: PlaceholderAlignment.middle,
                                child: Icon(
                                  _open ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                                  size: 18,
                                  color: GranaColors.muted,
                                ),
                              ),
                            if (group.increased)
                              TextSpan(
                                text: '  subindo',
                                style: body(size: 11, weight: FontWeight.w600, color: GranaColors.clay),
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 5),
                      ProgressLine(percent: group.percent, height: 6, color: parseCssColor(group.color)),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    MoneyText(
                      group.totalCents,
                      hideCents: widget.hideCents,
                      style: display(size: 14, weight: FontWeight.w600),
                    ),
                    Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: '${group.percent}% ',
                            style: body(size: 11, color: GranaColors.muted),
                          ),
                          TextSpan(
                            text: _deltaText(group.totalCents, group.previousCents, widget.hideCents),
                            style: body(size: 11, color: delta > 0 ? GranaColors.clay : GranaColors.green),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          if (_open)
            Padding(
              padding: const EdgeInsets.only(left: 28, top: 8),
              child: Column(
                children: [
                  for (final child in group.children)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Row(
                        children: [
                          ColorDot(child.color, size: 8),
                          const SizedBox(width: 8),
                          Expanded(child: Text(child.name, style: body(size: 13))),
                          MoneyText(
                            child.totalCents,
                            hideCents: widget.hideCents,
                            style: body(size: 13, color: GranaColors.soft),
                          ),
                          const SizedBox(width: 6),
                          Text(
                            _deltaText(child.totalCents, child.previousCents, widget.hideCents),
                            style: body(
                              size: 11,
                              color: child.totalCents > child.previousCents ? GranaColors.clay : GranaColors.green,
                            ),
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

class _Trend extends StatelessWidget {
  const _Trend({required this.trend});

  final List<({String month, String label, int totalCents})> trend;

  @override
  Widget build(BuildContext context) {
    final max = trend.fold<int>(1, (a, b) => b.totalCents > a ? b.totalCents : a);
    return SizedBox(
      height: 110,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          for (final (index, item) in trend.indexed) ...[
            if (index > 0) const SizedBox(width: 8),
            Expanded(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  Text(
                    item.totalCents == 0 ? '—' : formatCompact(item.totalCents),
                    style: body(size: 10, color: GranaColors.muted),
                  ),
                  const SizedBox(height: 4),
                  Container(
                    height: math.max(4, item.totalCents / max * 64),
                    decoration: BoxDecoration(
                      color: index == trend.length - 1 ? GranaColors.ink : GranaColors.pebble,
                      borderRadius: BorderRadius.circular(6),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    item.label.toUpperCase(),
                    style: body(
                      size: 11,
                      weight: index == trend.length - 1 ? FontWeight.w600 : FontWeight.w400,
                      color: index == trend.length - 1 ? GranaColors.ink : GranaColors.muted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Rosca de distribuição: um arco por grupo, a partir das 12h.
class _DonutPainter extends CustomPainter {
  _DonutPainter(this.segments);

  final List<({double share, Color color})> segments;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 14.0;
    final rect = Offset.zero & size;
    final arc = rect.deflate(stroke / 2);
    canvas.drawArc(
      arc,
      0,
      math.pi * 2,
      false,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..color = GranaColors.lineSoft,
    );
    var start = -math.pi / 2;
    for (final segment in segments) {
      final sweep = segment.share * math.pi * 2;
      canvas.drawArc(
        arc,
        start,
        sweep,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..color = segment.color,
      );
      start += sweep;
    }
  }

  @override
  bool shouldRepaint(_DonutPainter oldDelegate) => oldDelegate.segments != segments;
}
