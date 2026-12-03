-- Modelo de cartão (imagem) escolhido pela pessoa. Só acrescenta: nada existente muda.
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "design" INTEGER;

-- Cada modelo só pode estar em um cartão da mesma pessoa (vazio pode repetir).
CREATE UNIQUE INDEX IF NOT EXISTS "cards_user_id_design_key" ON "cards"("user_id", "design");
