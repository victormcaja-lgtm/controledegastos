import type { CategoryDTO, CategoryKind } from '@grana/shared';

export interface CategoryGroup {
  category: CategoryDTO;
  /** Itens do grupo (ex.: Gastos fixos → Seguro, Internet). Vazio = categoria simples. */
  children: CategoryDTO[];
}

/**
 * Categorias ativas de um tipo, em dois níveis, na ordem em que a API devolve.
 * `keepId` mantém visível uma categoria arquivada (a do lançamento sendo editado).
 */
export function groupCategories(
  categories: CategoryDTO[],
  kind: CategoryKind,
  keepId?: string,
): CategoryGroup[] {
  const active = categories.filter(
    (category) => category.kind === kind && (!category.archivedAt || category.id === keepId),
  );
  const ids = new Set(active.map((category) => category.id));
  return active
    .filter((category) => category.parentId === null || !ids.has(category.parentId))
    .map((category) => ({
      category,
      children: active.filter((child) => child.parentId === category.id),
    }));
}

/** "Gastos fixos · Seguro" para um item; só o nome para categoria simples. */
export function categoryPath(
  category: Pick<CategoryDTO, 'id' | 'name'>,
  all: CategoryDTO[],
): string {
  const full = all.find((item) => item.id === category.id);
  const parent = full?.parentId ? all.find((item) => item.id === full.parentId) : undefined;
  return parent ? `${parent.name} · ${category.name}` : category.name;
}
