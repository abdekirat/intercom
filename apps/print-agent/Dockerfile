FROM node:22-alpine AS base
ENV CI=true
RUN npm install -g pnpm@11.5.2
WORKDIR /app

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/print-agent/package.json apps/print-agent/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile --filter @intercom/shared... --filter @intercom/print-agent...

COPY packages/shared packages/shared
COPY apps/print-agent apps/print-agent

RUN pnpm --filter @intercom/shared build \
  && pnpm --filter @intercom/print-agent build

CMD ["node", "apps/print-agent/dist/index.js"]
