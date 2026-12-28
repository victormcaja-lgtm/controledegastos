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

/// Lançar (e editar) uma movimentação: tipo, valor, categoria, descrição e
/// data. O valor é digitado em CENTAVOS ("1250" vira R$ 12,50) no teclado
/// próprio. Categorias com itens (Gastos fixos → Seguro, Internet...) abrem
/// uma segunda linha com os itens. `editingId` abre um lançamento existente.
class AddEntryScreen extends ConsumerWidget {
  const AddEntryScreen({super.key, this.editingId});

  final String? editingId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final categories = ref.watch(categoriesProvider);
    final editing = editingId == null ? null : ref.watch(transactionProvider(editingId!));

    Widget loading(AsyncValue<Object?> value, VoidCallback retry) =>
        AsyncBody(value: value, onRetry: retry, builder: (_) => const SizedBox());

    final Widget child;
    if (categories.value == null) {
      child = loading(categories, () => ref.invalidate(categoriesProvider));
    } else if (editing != null && editing.value == null) {
      child = loading(editing, () => ref.invalidate(transactionProvider(editingId!)));
    } else {
      child = _EntryForm(
        key: ValueKey(editing?.value?.id ?? 'novo'),
        categories: categories.value!,
        editing: editing?.value,
      );
    }
    return Scaffold(body: SafeArea(child: child));
  }
}

class _EntryForm extends ConsumerStatefulWidget {
  const _EntryForm({super.key, required this.categories, required this.editing});

  final List<Category> categories;
  final Transaction? editing;

  @override
  ConsumerState<_EntryForm> createState() => _EntryFormState();
}

class _EntryFormState extends ConsumerState<_EntryForm> {
  late String _type;
  late String _digits;
  late final TextEditingController _note;
  late String _date;
  final _newCategory = TextEditingController();

  /// Grupo de topo escolhido por tipo e, se ele tiver itens, o item.
  final Map<String, String?> _top = {'EXPENSE': null, 'INCOME': null};
  String? _leaf;
  bool _newCategoryOpen = false;
  bool _creatingCategory = false;
  bool _saving = false;

  /// `null` = saiu da conta; senão, o id do cartão.
  String? _cardId;
  int _installments = 1;

  Transaction? get _editing => widget.editing;
  int get _cents => int.parse(_digits.isEmpty ? '0' : _digits);
  bool get _payingWithCard => _editing == null && _type == 'EXPENSE' && _cardId != null;

  @override
  void initState() {
    super.initState();
    final editing = _editing;
    _type = editing?.type ?? 'EXPENSE';
    _digits = editing == null ? '' : '${editing.amountCents}';
    _note = TextEditingController(text: editing?.note ?? '');
    _date = editing?.occurredOn ?? localTodayISO();
    if (editing != null) {
      final category = widget.categories.where((c) => c.id == editing.category.id).firstOrNull;
      _top[editing.type] = category?.parentId ?? editing.category.id;
      _leaf = category?.parentId == null ? null : category!.id;
    }
  }

  @override
  void dispose() {
    _note.dispose();
    _newCategory.dispose();
    super.dispose();
  }

  List<CategoryGroup> get _groups {
    final editing = _editing;
    final all = [
      ...widget.categories,
      // A categoria do lançamento editado pode estar arquivada (fora da lista).
      if (editing != null && !widget.categories.any((c) => c.id == editing.category.id))
        Category(
          id: editing.category.id,
          name: editing.category.name,
          color: editing.category.color,
          kind: editing.category.kind,
          isSystem: false,
          archivedAt: null,
        ),
    ];
    return groupCategories(all, _type, keepId: editing?.category.id);
  }

  void _press(String key) {
    setState(() {
      if (key == 'del') {
        if (_digits.isNotEmpty) _digits = _digits.substring(0, _digits.length - 1);
      } else if (_digits.length < 8) {
        _digits = (_digits + key).replaceFirst(RegExp(r'^0+(?=\d)'), '');
      }
    });
  }

  Future<void> _createCategory(CategoryGroup? openGroup) async {
    final name = _newCategory.text.trim();
    if (name.length < 2) {
      showToast(context, 'Dê um nome de pelo menos 2 letras.', error: true);
      return;
    }
    setState(() => _creatingCategory = true);
    try {
      final created =
          await ref.read(granaApiProvider).createCategory(name: name, kind: _type, parentId: openGroup?.category.id);
      ref.invalidate(categoriesProvider);
      if (!mounted) return;
      setState(() {
        if (created.parentId != null) {
          _leaf = created.id;
        } else {
          _top[_type] = created.id;
          _leaf = null;
        }
        _newCategoryOpen = false;
        _newCategory.clear();
      });
      showToast(context, 'Categoria ${created.name} criada');
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para criar.');
    } finally {
      if (mounted) setState(() => _creatingCategory = false);
    }
  }

  Future<void> _save(CategoryGroup? top, Category? selected) async {
    final cents = _cents;
    if (cents == 0) {
      showToast(context, 'Digite um valor primeiro.', error: true);
      return;
    }
    if (selected == null) {
      final hasChildren = top != null && top.children.isNotEmpty;
      showToast(
        context,
        hasChildren ? 'Escolha um item de ${top.category.name}.' : 'Escolha uma categoria.',
        error: true,
      );
      return;
    }
    final description = _note.text.trim();
    if (description.isEmpty) {
      showToast(context, 'Escreva uma descrição curta, por exemplo "almoço".', error: true);
      return;
    }
    final api = ref.read(granaApiProvider);
    setState(() => _saving = true);
    try {
      final editing = _editing;
      if (editing != null) {
        await api.updateTransaction(
          editing.id,
          type: _type,
          amountCents: cents,
          categoryId: selected.id,
          occurredOn: _date,
          note: description,
        );
        if (!mounted) return;
        showToast(context, 'Lançamento atualizado');
      } else if (_payingWithCard) {
        // No cartão, o dinheiro sai na fatura — não vira lançamento do dia.
        await api.createCardPurchase(
          _cardId!,
          amountCents: cents,
          installments: _installments,
          purchasedOn: _date,
          categoryId: selected.id,
          note: description,
        );
        if (!mounted) return;
        showToast(
          context,
          'Compra de ${formatMoney(cents)} no cartão${_installments > 1 ? ' em ${_installments}x' : ''} salva',
        );
      } else {
        await api.createTransaction(
          type: _type,
          amountCents: cents,
          categoryId: selected.id,
          occurredOn: _date,
          note: description,
        );
        if (!mounted) return;
        showToast(context, '${_type == 'INCOME' ? 'Entrada' : 'Saída'} de ${formatMoney(cents)} salva');
      }
      ref.invalidateMoney();
      context.canPop() ? context.pop() : context.go('/');
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para salvar.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    final editing = _editing;
    if (editing == null) return;
    final ok = await confirmDialog(
      context,
      title: 'Excluir este lançamento?',
      description: 'Ele sai do saldo e dos relatórios. Não dá para desfazer.',
      confirmLabel: 'Excluir',
      destructive: true,
    );
    if (!ok || !mounted) return;
    try {
      await ref.read(granaApiProvider).deleteTransaction(editing.id);
      ref.invalidateMoney();
      if (!mounted) return;
      showToast(context, 'Lançamento excluído');
      context.canPop() ? context.pop() : context.go('/extrato');
    } catch (error) {
      if (mounted) showErrorToast(context, error, 'Não deu para excluir.');
    }
  }

  Future<void> _pickDate() async {
    final current = DateTime.parse(_date);
    final picked = await showDatePicker(
      context: context,
      initialDate: current,
      firstDate: DateTime(current.year - 5),
      lastDate: DateTime(current.year + 2),
      locale: const Locale('pt', 'BR'),
    );
    if (picked != null && mounted) setState(() => _date = localTodayISO(picked));
  }

  @override
  Widget build(BuildContext context) {
    final cards = ref.watch(cardsProvider).value ?? const <CreditCard>[];
    final activeCards = _editing == null ? cards.where((card) => card.active).toList() : const <CreditCard>[];
    final groups = _groups;
    final top = groups.where((g) => g.category.id == _top[_type]).firstOrNull ?? groups.firstOrNull;
    final hasChildren = top != null && top.children.isNotEmpty;
    final selected = hasChildren ? top.children.where((c) => c.id == _leaf).firstOrNull : top?.category;
    final cents = _cents;
    final today = localTodayISO();
    final yesterday = addDaysISO(today, -1);

    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.only(bottom: 8),
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 12, 8, 0),
                child: Row(
                  children: [
                    TextButton(
                      onPressed: () => context.canPop() ? context.pop() : context.go('/'),
                      child: Text('Cancelar', style: body(color: GranaColors.muted)),
                    ),
                    const Spacer(),
                    _TypeSwitch(
                      value: _type,
                      onChanged: (type) => setState(() {
                        _type = type;
                        _leaf = null;
                      }),
                    ),
                    const Spacer(),
                    SizedBox(
                      width: 76,
                      child: _editing == null
                          ? null
                          : TextButton(
                              onPressed: _delete,
                              child: Text('Excluir', style: body(color: GranaColors.clay)),
                            ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),
              Text(
                '${_type == 'INCOME' ? 'Quanto entrou' : 'Quanto saiu'}'
                '${selected == null ? '' : ' · ${selected.name}'}',
                textAlign: TextAlign.center,
                style: body(size: 13, color: GranaColors.muted),
              ),
              const SizedBox(height: 4),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    formatMoney(cents),
                    style: display(
                      size: 50,
                      weight: FontWeight.w700,
                      letterSpacing: -2,
                      color: _type == 'INCOME' ? GranaColors.green : GranaColors.ink,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Wrap(
                  alignment: WrapAlignment.center,
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final group in groups)
                      GranaChip(
                        label: group.children.isEmpty
                            ? group.category.name
                            : '${group.category.name} (${group.children.length})',
                        dotColor: group.category.color,
                        selected: group.category.id == top?.category.id,
                        onTap: () => setState(() {
                          _top[_type] = group.category.id;
                          _leaf = null;
                        }),
                      ),
                  ],
                ),
              ),
              if (hasChildren)
                Container(
                  margin: const EdgeInsets.fromLTRB(16, 10, 16, 0),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(color: GranaColors.lineSoft, borderRadius: BorderRadius.circular(16)),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        top.category.name,
                        style: body(size: 11.5, weight: FontWeight.w500, color: GranaColors.muted),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final child in top.children)
                            GranaChip(
                              label: child.name,
                              dotColor: child.color,
                              selected: child.id == _leaf,
                              onTap: () => setState(() => _leaf = child.id),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              Center(
                child: TextButton(
                  onPressed: () => setState(() => _newCategoryOpen = !_newCategoryOpen),
                  child: Text(
                    _newCategoryOpen
                        ? 'fechar'
                        : hasChildren
                            ? '+ novo item em ${top.category.name}'
                            : '+ nova categoria',
                    style: body(size: 12.5, weight: FontWeight.w500, color: GranaColors.green),
                  ),
                ),
              ),
              if (_newCategoryOpen)
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: GranaInput(controller: _newCategory, hint: 'Nome', maxLength: 60),
                      ),
                      const SizedBox(width: 8),
                      GranaButton(
                        label: 'Criar',
                        loading: _creatingCategory,
                        onPressed: () => _createCategory(hasChildren ? top : null),
                      ),
                    ],
                  ),
                ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
                child: GranaInput(controller: _note, hint: 'Descrição (ex.: almoço, gasolina)', maxLength: 140),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
                child: Row(
                  children: [
                    GranaChip(label: 'Hoje', selected: _date == today, onTap: () => setState(() => _date = today)),
                    const SizedBox(width: 8),
                    GranaChip(
                      label: 'Ontem',
                      selected: _date == yesterday,
                      onTap: () => setState(() => _date = yesterday),
                    ),
                    const SizedBox(width: 8),
                    GranaChip(
                      label: _date == today || _date == yesterday ? 'Outra data' : fullDate(_date),
                      selected: _date != today && _date != yesterday,
                      onTap: _pickDate,
                    ),
                  ],
                ),
              ),
              if (_type == 'EXPENSE' && activeCards.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Pagou com',
                        style: body(size: 12, weight: FontWeight.w500, color: GranaColors.muted),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          GranaChip(
                            label: 'Conta / Pix',
                            selected: _cardId == null,
                            onTap: () => setState(() => _cardId = null),
                          ),
                          for (final card in activeCards)
                            GranaChip(
                              label: card.name,
                              selected: _cardId == card.id,
                              onTap: () => setState(() => _cardId = card.id),
                            ),
                        ],
                      ),
                      if (_payingWithCard)
                        Padding(
                          padding: const EdgeInsets.only(top: 10),
                          child: _InstallmentsStepper(
                            value: _installments,
                            onChanged: (value) => setState(() => _installments = value),
                          ),
                        ),
                    ],
                  ),
                ),
              _Keypad(onPress: _press),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
          child: GranaButton(
            label: cents == 0
                ? 'Digite o valor'
                : _editing != null
                    ? 'Salvar alterações'
                    : 'Salvar ${formatMoney(cents)}',
            size: ButtonSize.lg,
            fullWidth: true,
            loading: _saving,
            onPressed: cents > 0 ? () => _save(top, selected) : null,
          ),
        ),
      ],
    );
  }
}

class _TypeSwitch extends StatelessWidget {
  const _TypeSwitch({required this.value, required this.onChanged});

  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(3),
        decoration: BoxDecoration(color: GranaColors.chip, borderRadius: BorderRadius.circular(12)),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (type, label) in [('EXPENSE', 'Saída'), ('INCOME', 'Entrada')])
              GestureDetector(
                onTap: () => onChanged(type),
                child: Semantics(
                  selected: value == type,
                  button: true,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 7),
                    decoration: BoxDecoration(
                      color: value == type ? GranaColors.card : Colors.transparent,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      label,
                      style: body(
                        size: 13,
                        weight: FontWeight.w600,
                        color: value == type ? GranaColors.ink : GranaColors.muted,
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
}

class _InstallmentsStepper extends StatelessWidget {
  const _InstallmentsStepper({required this.value, required this.onChanged});

  final int value;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) => Row(
        children: [
          Text('Parcelas', style: body(size: 13, color: GranaColors.soft)),
          const Spacer(),
          IconButton(
            tooltip: 'Menos parcelas',
            onPressed: value > 1 ? () => onChanged(value - 1) : null,
            icon: const Icon(Icons.remove_circle_outline),
          ),
          SizedBox(
            width: 36,
            child: Text('${value}x', textAlign: TextAlign.center, style: display()),
          ),
          IconButton(
            tooltip: 'Mais parcelas',
            onPressed: value < 48 ? () => onChanged(value + 1) : null,
            icon: const Icon(Icons.add_circle_outline),
          ),
        ],
      );
}

/// Teclado numérico do lançamento. Digita-se em centavos: "1250" = R$ 12,50.
class _Keypad extends StatelessWidget {
  const _Keypad({required this.onPress});

  final ValueChanged<String> onPress;

  static const _keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'];

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
        child: GridView.count(
          crossAxisCount: 3,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          childAspectRatio: 2.3,
          children: [
            for (final key in _keys)
              Material(
                color: GranaColors.card,
                borderRadius: BorderRadius.circular(16),
                child: InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap: () => onPress(key),
                  child: Center(
                    child: key == 'del'
                        ? const Icon(Icons.backspace_outlined, size: 20, semanticLabel: 'Apagar último dígito')
                        : Text(key, style: display(size: 20, weight: FontWeight.w500)),
                  ),
                ),
              ),
          ],
        ),
      );
}
