import type { Prisma, PrismaClient } from '../../../shared/infra/database/client.js';
import type { UserWorkspaceProvisioner } from '../../identity/domain/ports.js';
import { DEFAULT_CATEGORIES } from '../domain/default-categories.js';

/**
 * Cria as categorias padrão (grupos primeiro, depois os itens de cada grupo).
 * Idempotente: categorias que já existem com o mesmo nome são mantidas.
 */
export async function createDefaultCategories(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.category.createMany({
    data: DEFAULT_CATEGORIES.map((category) => ({
      userId,
      name: category.name,
      color: category.color,
      kind: category.kind,
      isSystem: true,
    })),
    skipDuplicates: true,
  });

  for (const group of DEFAULT_CATEGORIES.filter((category) => category.children?.length)) {
    const parent = await tx.category.findFirst({
      where: { userId, name: group.name, kind: group.kind },
      select: { id: true },
    });
    if (!parent) continue;
    await tx.category.createMany({
      data: group.children!.map((child) => ({
        userId,
        name: child.name,
        color: child.color,
        kind: group.kind,
        isSystem: true,
        parentId: parent.id,
      })),
      skipDuplicates: true,
    });
  }
}

/**
 * Implementa a porta que Identidade declarou. É aqui que o contexto de Finanças
 * responde ao evento "um usuário foi criado" — sem que o módulo de usuários
 * precise saber o que é uma categoria.
 */
export class PrismaWorkspaceProvisioner implements UserWorkspaceProvisioner {
  constructor(private readonly db: PrismaClient) {}

  async provision(userId: string, options: { withDefaultCategories: boolean }): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.userSettings.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });

      if (!options.withDefaultCategories) return;
      await createDefaultCategories(tx, userId);
    });
  }
}

/**
 * Recomeçar do zero: apaga TODO o financeiro de UMA conta e recria as
 * categorias padrão, numa transação só (ou tudo, ou nada). O login, a sessão e a
 * auditoria não são tocados. A ordem respeita as chaves estrangeiras com
 * `Restrict` (lançamentos, contas e compras apontam para categorias).
 */
export class PrismaFinanceResetter {
  constructor(private readonly db: PrismaClient) {}

  async reset(userId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.cardPurchase.deleteMany({ where: { userId } });
      await tx.card.deleteMany({ where: { userId } });
      await tx.transaction.deleteMany({ where: { userId } });
      await tx.billPayment.deleteMany({ where: { userId } });
      await tx.bill.deleteMany({ where: { userId } });
      await tx.income.deleteMany({ where: { userId } });
      await tx.debt.deleteMany({ where: { userId } });
      await tx.goal.deleteMany({ where: { userId } });
      // Itens antes dos grupos não é preciso: o pai é `SetNull`.
      await tx.category.deleteMany({ where: { userId } });
      await tx.userSettings.deleteMany({ where: { userId } });

      await tx.userSettings.create({ data: { userId } });
      await createDefaultCategories(tx, userId);
    });
  }
}
