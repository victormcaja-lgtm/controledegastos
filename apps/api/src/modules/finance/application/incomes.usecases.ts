import {
  monthStart,
  type ConfirmIncomeRequest,
  type CreateIncomeRequest,
  type IncomeDTO,
  type TransactionDTO,
  type UpdateIncomeRequest,
} from '@grana/shared';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { FIXED_INCOME_CATEGORY } from '../domain/default-categories.js';
import type { CategoryRepository, IncomeRepository, TransactionRepository } from '../domain/ports.js';
import { toIncomeDTO, toTransactionDTO } from '../infra/finance.mappers.js';

export class ListIncomesUseCase {
  constructor(private readonly incomes: IncomeRepository) {}

  async execute(userId: string): Promise<IncomeDTO[]> {
    return (await this.incomes.listAll(userId)).map(toIncomeDTO);
  }
}

export class CreateIncomeUseCase {
  constructor(private readonly incomes: IncomeRepository) {}

  async execute(userId: string, data: CreateIncomeRequest): Promise<IncomeDTO> {
    return toIncomeDTO(await this.incomes.create({ userId, ...data }));
  }
}

export class UpdateIncomeUseCase {
  constructor(private readonly incomes: IncomeRepository) {}

  async execute(userId: string, id: string, data: UpdateIncomeRequest): Promise<IncomeDTO> {
    const income = await this.incomes.findById(userId, id);
    if (!income) throw new NotFoundError('Entrada');
    return toIncomeDTO(await this.incomes.update(userId, id, data));
  }
}

export class DeleteIncomeUseCase {
  constructor(private readonly incomes: IncomeRepository) {}

  async execute(userId: string, id: string): Promise<void> {
    const income = await this.incomes.findById(userId, id);
    if (!income) throw new NotFoundError('Entrada');
    await this.incomes.delete(userId, id);
  }
}

/**
 * "Recebi": confirma a entrada fixa de uma competência criando o lançamento
 * de verdade (na categoria "Entrada fixa"). A partir daí ela deixa de ser
 * prevista. Desfazer = apagar o lançamento. Confirmar duas vezes não duplica.
 */
export class ConfirmIncomeUseCase {
  constructor(
    private readonly incomes: IncomeRepository,
    private readonly transactions: TransactionRepository,
    private readonly categories: CategoryRepository,
  ) {}

  async execute(
    userId: string,
    incomeId: string,
    data: ConfirmIncomeRequest,
    today: string,
  ): Promise<TransactionDTO> {
    const income = await this.incomes.findById(userId, incomeId);
    if (!income) throw new NotFoundError('Entrada');

    const month = monthStart(data.month);
    if (await this.transactions.findIncomeReceipt(userId, incomeId, month)) {
      throw new ConflictError('Esta entrada já foi marcada como recebida neste mês.');
    }

    const category =
      (await this.categories.findByName(userId, FIXED_INCOME_CATEGORY, 'INCOME')) ??
      (await this.categories.listByUser(userId)).find((item) => item.kind === 'INCOME');
    if (!category) {
      throw new BusinessRuleError('Crie uma categoria de entrada para registrar o recebimento.');
    }

    const created = await this.transactions.create({
      userId,
      categoryId: category.id,
      type: 'INCOME',
      amountCents: data.amountCents ?? income.amountCents,
      occurredOn: new Date(`${data.receivedOn ?? today}T00:00:00.000Z`),
      note: income.name,
      incomeId,
      incomeMonth: month,
    });
    return toTransactionDTO(created);
  }
}
