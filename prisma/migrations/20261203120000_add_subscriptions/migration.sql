-- Só acrescenta. Nenhuma tabela ou coluna existente é alterada ou apagada.

-- AlterTable: liga a cobrança gerada à assinatura que a criou
ALTER TABLE "card_purchases" ADD COLUMN IF NOT EXISTS "subscription_id" UUID;
ALTER TABLE "debit_transactions" ADD COLUMN IF NOT EXISTS "subscription_id" UUID;

-- CreateTable
CREATE TABLE IF NOT EXISTS "subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Assinaturas',
    "card_id" UUID,
    "billing_day" INTEGER NOT NULL,
    "start_month" DATE NOT NULL,
    "canceled_at" DATE,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "subscriptions_user_id_idx" ON "subscriptions"("user_id");
CREATE INDEX IF NOT EXISTS "card_purchases_subscription_id_idx" ON "card_purchases"("subscription_id");
CREATE INDEX IF NOT EXISTS "debit_transactions_subscription_id_idx" ON "debit_transactions"("subscription_id");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
