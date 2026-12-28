import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../application/queries.dart';
import '../../application/session.dart';
import '../../core/categories.dart';
import '../../core/dates.dart';
import '../../core/money.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../widgets.dart';

/// Extrato: lançamentos do mês por dia. Filtros Entradas, Saídas e por grupo
/// (Gastos fixos inclui os itens). Tocar num lançamento abre a edição.
class ListScreen extends ConsumerStatefulWidget {
  const ListScreen({super.key});

  @override
  ConsumerState<ListScreen> createState() => _ListScreenState();
}

class _ListScreenState extends ConsumerState<ListScreen> {
  String _month = currentMonthRef();

  /// 'ALL', 'INCOME', 'EXPENSE' ou o id de um grupo.
  String _filter = 'ALL';

  Future<void> _delete(String id) async {
    final confirmed = await confirmDialog(
      context,
      title: 'Apagar este lançamento?',
      description: 'Ele sai do saldo e dos relatórios. Não dá para desfazer.',
      confirmLabel: 'Apagar',
      destructive: true,
    );
    if (!confirmed) return;
    try {
      await ref.read(granaApiProvider).deleteTransaction(id);
      if (!mounted) return;
      showToast(context, 'Lançamento apagado');
      ref.invalidateMoney();
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para apagar.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final query = (month: _month, categoryId: null);
    final page = ref.watch(transactionsProvider(query));
    final categories = ref.watch(categoriesProvider).value ?? const <Category>[];
    final groups = groupCategories(categories, 'EXPENSE');
    final hideCents = watchHideCents(ref);
    Future<void> reload() => ref.refresh(transactionsProvider(query).future).then((_) {});

    final selectedGroup = groups.where((g) => g.category.id == _filter).firstOrNull;
    final groupIds = selectedGroup == null
        ? null
        : {selectedGroup.category.id, for (final child in selectedGroup.children) child.id};
    bool keep(Transaction item) => switch (_filter) {
          'ALL' => true,
          'INCOME' || 'EXPENSE' => item.type == _filter,
          _ => groupIds?.contains(item.category.id) ?? false,
        };

    final items = page.value?.items ?? const <Transaction>[];
    final totalIn = items.where((i) => i.isIncome).fold<int>(0, (sum, i) => sum + i.amountCents);
    final totalOut = items.where((i) => !i.isIncome).fold<int>(0, (sum, i) => sum + i.amountCents);

    return PageBody(
      onRefresh: reload,
      children: [
        MonthSwitcher(
          month: _month,
          onChange: (m) => setState(() => _month = m),
          subtitle: page.value == null
              ? null
              : 'entrou ${formatMoney(totalIn, hideCents: hideCents)} · saiu ${formatMoney(totalOut, hideCents: hideCents)}',
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final (value, label) in [('ALL', 'Todos'), ('INCOME', 'Entradas'), ('EXPENSE', 'Saídas')])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: GranaChip(
                    label: label,
                    selected: _filter == value,
                    onTap: () => setState(() => _filter = value),
                  ),
                ),
              for (final group in groups)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: GranaChip(
                    label: group.category.name,
                    dotColor: group.category.color,
                    selected: _filter == group.category.id,
                    onTap: () => setState(() => _filter = group.category.id),
                  ),
                ),
            ],
          ),
        ),
        gap14,
        AsyncBody<TransactionsPage>(
          value: page,
          onRetry: reload,
          builder: (data) {
            final days = [
              for (final day in data.groups)
                if (day.items.where(keep).isNotEmpty) (label: day.label, items: day.items.where(keep).toList()),
            ];
            if (days.isEmpty) {
              return const EmptyState(
                title: 'Nada lançado por aqui',
                description: 'Quando você registrar uma saída ou uma entrada, ela aparece nesta lista.',
              );
            }
            return Column(
              children: [
                for (final day in days)
                  GranaCard(
                    margin: const EdgeInsets.only(bottom: 14),
                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            Expanded(child: Text(day.label, style: display(size: 14))),
                            MoneyText(
                              day.items.fold<int>(0, (sum, i) => sum + (i.isIncome ? i.amountCents : -i.amountCents)),
                              hideCents: hideCents,
                              signed: true,
                              style: body(size: 12, color: GranaColors.muted),
                            ),
                          ],
                        ),
                        for (var i = 0; i < day.items.length; i++)
                          _TransactionRow(
                            item: day.items[i],
                            path: categoryPath(day.items[i].category, categories),
                            hideCents: hideCents,
                            last: i == day.items.length - 1,
                            onEdit: () => context.push('/lancar?editar=${day.items[i].id}'),
                            onDelete: () => _delete(day.items[i].id),
                          ),
                      ],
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

class _TransactionRow extends StatelessWidget {
  const _TransactionRow({
    required this.item,
    required this.path,
    required this.hideCents,
    required this.last,
    required this.onEdit,
    required this.onDelete,
  });

  final Transaction item;
  final String path;
  final bool hideCents;
  final bool last;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final title = item.note != null && item.note!.isNotEmpty ? item.note! : item.category.name;
    return ListRow(
      last: last,
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          ColorDot(item.category.color),
          const SizedBox(width: 12),
          Expanded(
            child: Semantics(
              button: true,
              label: 'Editar $title',
              child: InkWell(
                onTap: onEdit,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      overflow: TextOverflow.ellipsis,
                      style: body(weight: FontWeight.w500),
                    ),
                    Text(
                      path,
                      overflow: TextOverflow.ellipsis,
                      style: body(size: 11.5, color: GranaColors.muted),
                    ),
                  ],
                ),
              ),
            ),
          ),
          MoneyText(
            item.isIncome ? item.amountCents : -item.amountCents,
            hideCents: hideCents,
            signed: true,
            style: display(color: item.isIncome ? GranaColors.green : GranaColors.ink),
          ),
          DeleteIconButton(tooltip: 'Apagar $title', onPressed: onDelete),
        ],
      ),
    );
  }
}
