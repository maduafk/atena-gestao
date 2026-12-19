-- Cofrinhos (metas de guardar dinheiro) e limite de gasto por categoria. Só acrescenta: nada existente muda.
CREATE TABLE IF NOT EXISTS "savings_goals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "emoji" TEXT NOT NULL DEFAULT '🐷',
    "target" DECIMAL(12,2),
    "deadline" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "savings_goals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "savings_goals_user_id_idx" ON "savings_goals"("user_id");

-- Valor positivo = guardou, negativo = tirou.
CREATE TABLE IF NOT EXISTS "savings_moves" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "savings_moves_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "savings_moves_user_id_idx" ON "savings_moves"("user_id");
CREATE INDEX IF NOT EXISTS "savings_moves_goal_id_idx" ON "savings_moves"("goal_id");

CREATE TABLE IF NOT EXISTS "category_limits" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "category_limits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "category_limits_user_id_category_key" ON "category_limits"("user_id", "category");

DO $$ BEGIN
  ALTER TABLE "savings_goals" ADD CONSTRAINT "savings_goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "savings_moves" ADD CONSTRAINT "savings_moves_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "savings_moves" ADD CONSTRAINT "savings_moves_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "savings_goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "category_limits" ADD CONSTRAINT "category_limits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Cartão pode ser de crédito, de débito ou os dois. Os que já existem continuam de crédito.
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'credit';

-- Em qual cartão foi o gasto no débito (vazio = Pix, boleto...). Apagar o cartão não apaga o gasto.
ALTER TABLE "debit_transactions" ADD COLUMN IF NOT EXISTS "card_id" UUID;
CREATE INDEX IF NOT EXISTS "debit_transactions_card_id_idx" ON "debit_transactions"("card_id");
DO $$ BEGIN
  ALTER TABLE "debit_transactions" ADD CONSTRAINT "debit_transactions_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
