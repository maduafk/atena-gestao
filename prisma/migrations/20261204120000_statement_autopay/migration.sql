-- Só acrescenta. Nenhuma tabela ou coluna existente é alterada ou apagada.

-- Configuração: marcar faturas vencidas como pagas sozinho (ligado por padrão)
ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "auto_pay_statements" BOOLEAN NOT NULL DEFAULT true;

-- Faturas que a pessoa disse que NÃO pagou: não são mais marcadas sozinhas
CREATE TABLE IF NOT EXISTS "statement_autopay_skips" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "card_id" UUID NOT NULL,
    "statement_month" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statement_autopay_skips_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "statement_autopay_skips_card_id_statement_month_key" ON "statement_autopay_skips"("card_id", "statement_month");
CREATE INDEX IF NOT EXISTS "statement_autopay_skips_user_id_idx" ON "statement_autopay_skips"("user_id");

ALTER TABLE "statement_autopay_skips" ADD CONSTRAINT "statement_autopay_skips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "statement_autopay_skips" ADD CONSTRAINT "statement_autopay_skips_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
