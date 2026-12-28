import '../data/models.dart';

/// Categoria de topo e os itens dela (ex.: Gastos fixos → Seguro, Internet).
typedef CategoryGroup = ({Category category, List<Category> children});

/// Categorias ativas de um tipo em dois níveis — espelho de
/// `apps/web/src/application/categories.ts`. `keepId` mantém visível uma
/// categoria arquivada (a do lançamento sendo editado).
List<CategoryGroup> groupCategories(List<Category> all, String kind, {String? keepId}) {
  final active = all.where((c) => c.kind == kind && (!c.archived || c.id == keepId)).toList();
  final ids = {for (final c in active) c.id};
  return [
    for (final category in active)
      if (category.parentId == null || !ids.contains(category.parentId))
        (category: category, children: active.where((c) => c.parentId == category.id).toList()),
  ];
}

/// "Gastos fixos · Seguro" para um item; só o nome para categoria simples.
String categoryPath(CategoryRef category, List<Category> all) {
  final full = all.where((c) => c.id == category.id).firstOrNull;
  final parent = full?.parentId == null ? null : all.where((c) => c.id == full!.parentId).firstOrNull;
  return parent == null ? category.name : '${parent.name} · ${category.name}';
}
