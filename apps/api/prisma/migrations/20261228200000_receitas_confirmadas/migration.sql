-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "incomeId" TEXT,
ADD COLUMN     "incomeMonth" DATE;

-- AlterTable
ALTER TABLE "user_settings" ADD COLUMN     "comfortMarginPercent" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "incomesConfirmedSince" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE UNIQUE INDEX "transactions_incomeId_incomeMonth_key" ON "transactions"("incomeId", "incomeMonth");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_incomeId_fkey" FOREIGN KEY ("incomeId") REFERENCES "incomes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

