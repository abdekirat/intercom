FROM node:22-alpine AS base
ENV CI=true
RUN apk add --no-cache openssl && npm install -g pnpm@11.5.2
WORKDIR /app

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/api/prisma apps/api/prisma
COPY apps/web/package.json apps/web/
COPY apps/print-agent/package.json apps/print-agent/

RUN pnpm install --frozen-lockfile --filter @intercom/shared... --filter @intercom/api...

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @intercom/shared build \
  && pnpm --filter @intercom/api db:generate \
  && pnpm --filter @intercom/api build

EXPOSE 4000
CMD ["sh", "-c", "pnpm --filter @intercom/api db:push && if [ \"$AUTO_SEED\" = \"true\" ]; then pnpm --filter @intercom/api db:seed; fi && node apps/api/dist/index.js"]
