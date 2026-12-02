-- Só acrescenta. Nenhuma tabela ou coluna existente é alterada ou apagada.

-- A cor do cartão está no schema mas nunca teve migration (foi criada direto no banco).
-- Se a coluna já existe, isto não faz nada; em banco novo, cria.
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "color" TEXT NOT NULL DEFAULT '#3d8585';

-- AlterTable: identificador do lançamento no arquivo do banco (evita importar duas vezes)
ALTER TABLE "card_purchases" ADD COLUMN IF NOT EXISTS "external_id" TEXT;
ALTER TABLE "debit_transactions" ADD COLUMN IF NOT EXISTS "external_id" TEXT;
ALTER TABLE "income_transactions" ADD COLUMN IF NOT EXISTS "external_id" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "person_payment_plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "person_name" TEXT NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'monthly',
    "weekday" INTEGER NOT NULL DEFAULT 3,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_payment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "person_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "person_name" TEXT NOT NULL,
    "statement_month" DATE NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "card_purchases_user_id_external_id_idx" ON "card_purchases"("user_id", "external_id");
CREATE INDEX IF NOT EXISTS "debit_transactions_user_id_external_id_idx" ON "debit_transactions"("user_id", "external_id");
CREATE INDEX IF NOT EXISTS "income_transactions_user_id_external_id_idx" ON "income_transactions"("user_id", "external_id");
CREATE UNIQUE INDEX IF NOT EXISTS "person_payment_plans_user_id_person_name_key" ON "person_payment_plans"("user_id", "person_name");
CREATE INDEX IF NOT EXISTS "person_payment_plans_user_id_idx" ON "person_payment_plans"("user_id");
CREATE INDEX IF NOT EXISTS "person_payments_user_id_idx" ON "person_payments"("user_id");
CREATE INDEX IF NOT EXISTS "person_payments_user_id_person_name_statement_month_idx" ON "person_payments"("user_id", "person_name", "statement_month");

-- AddForeignKey
ALTER TABLE "person_payment_plans" ADD CONSTRAINT "person_payment_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "person_payments" ADD CONSTRAINT "person_payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
