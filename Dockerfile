# Imagem do Cash.exe para rodar no servidor próprio (ver deploy/README.md)
FROM node:20-bookworm-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
# O build não acessa o banco nem usa o segredo: valores de mentira só para o build passar.
# Os de verdade vêm do deploy/.env quando o app roda.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    AUTH_SECRET=somente-para-o-build-nao-e-usado-em-producao-0000 \
    npm run build

FROM base AS run
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app ./
USER node
EXPOSE 3000
# Aplica as migrações novas (só adicionam, nunca apagam) e sobe o app.
CMD ["sh", "-c", "npx prisma migrate deploy && npx next start -H 0.0.0.0 -p 3000"]
