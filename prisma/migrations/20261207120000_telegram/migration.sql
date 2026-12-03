-- Conta Cash.exe ligada a uma conversa no Telegram (bot @agiogato_bot).
-- O código de ligação é guardado só como hash e vale por pouco tempo.
CREATE TABLE IF NOT EXISTS "telegram_links" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "chat_id" BIGINT,
    "telegram_name" TEXT,
    "link_token_hash" TEXT,
    "link_token_expires_at" TIMESTAMP(3),
    "linked_at" TIMESTAMP(3),
    "reminders" BOOLEAN NOT NULL DEFAULT true,
    "last_reminder_on" TEXT,
    "pending" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "telegram_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "telegram_links_user_id_key" ON "telegram_links"("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "telegram_links_chat_id_key" ON "telegram_links"("chat_id");
CREATE UNIQUE INDEX IF NOT EXISTS "telegram_links_link_token_hash_key" ON "telegram_links"("link_token_hash");
DO $$ BEGIN
  ALTER TABLE "telegram_links" ADD CONSTRAINT "telegram_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
