FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/print-agent/package.json apps/print-agent/

RUN pnpm install --filter @intercom/shared... --filter @intercom/print-agent...

COPY packages/shared packages/shared
COPY apps/print-agent apps/print-agent

RUN pnpm --filter @intercom/shared build \
  && pnpm --filter @intercom/print-agent build

CMD ["node", "apps/print-agent/dist/index.js"]
