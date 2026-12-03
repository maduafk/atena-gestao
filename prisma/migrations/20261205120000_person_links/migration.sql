-- Ligação entre uma pessoa das Cobranças e a conta Cash.exe dela (só leitura, ela aceita ou recusa).
CREATE TABLE IF NOT EXISTS "person_links" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "person_name" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "invited_email" TEXT NOT NULL,
    "linked_user_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMP(3),
    CONSTRAINT "person_links_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "person_links_owner_user_id_idx" ON "person_links"("owner_user_id");
CREATE INDEX IF NOT EXISTS "person_links_invited_email_idx" ON "person_links"("invited_email");
CREATE INDEX IF NOT EXISTS "person_links_linked_user_id_idx" ON "person_links"("linked_user_id");
DO $$ BEGIN
  ALTER TABLE "person_links" ADD CONSTRAINT "person_links_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "person_links" ADD CONSTRAINT "person_links_linked_user_id_fkey" FOREIGN KEY ("linked_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
