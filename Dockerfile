# syntax=docker/dockerfile:1.7
# GRCWeb — imagens da aplicação e da migração
#
#   docker build -t grcweb:<versao> .                            (aplicação, Next.js standalone)
#   docker build --target migracao -t grcweb-migracao:<versao> . (prisma migrate deploy e seed)
#   docker compose up -d                                          (aplicação + PostgreSQL, ver compose.yaml)
#
# Imagem base fixada por digest; o Dependabot (docker) atualiza tag e digest juntos.

FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
# Sem scripts de instalação: nenhum pacote executa código durante o npm ci
RUN npm ci --ignore-scripts

FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone
COPY --from=dependencias /app/node_modules ./node_modules
COPY . .
# A geração do cliente e o build não conectam no banco; as variáveis só satisfazem a configuração.
RUN DATABASE_URL="postgresql://build@localhost/build" npx prisma generate \
 && DATABASE_URL="postgresql://build@localhost/build" npx next build

# ─── Migração do banco: roda como tarefa separada, nunca junto com a aplicação ───
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS migracao
WORKDIR /app
RUN apk upgrade --no-cache
COPY --from=dependencias --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
 && chown node:node /app
USER node
# Baixa os binários do Prisma e gera o cliente no build: a migração e o seed não dependem de internet ao rodar
RUN DATABASE_URL="postgresql://x@localhost/x" node_modules/.bin/prisma version > /dev/null \
 && DATABASE_URL="postgresql://x@localhost/x" node_modules/.bin/prisma generate > /dev/null
# Padrão: aplica as migrations. Primeiro administrador: node_modules/.bin/tsx prisma/seed.ts
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# ─── Aplicação (padrão: último estágio) ───
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS execucao
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/app/storage/uploads
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Evidências ficam num volume (ou troque pelo Azure Blob): monte /app/storage
RUN mkdir -p /app/storage/uploads && chown -R node:node /app/storage \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
 && apk upgrade --no-cache
USER node
VOLUME ["/app/storage"]
EXPOSE 3000
CMD ["node", "server.js"]
