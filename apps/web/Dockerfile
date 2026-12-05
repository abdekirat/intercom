FROM node:22-alpine AS builder
ENV CI=true
RUN npm install -g pnpm@11.5.2
WORKDIR /app

ARG VITE_API_URL=""
ENV VITE_API_URL=$VITE_API_URL

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY apps/print-agent/package.json apps/print-agent/

RUN pnpm install --frozen-lockfile --filter @intercom/shared... --filter @intercom/web...

COPY packages/shared packages/shared
COPY apps/web apps/web

RUN pnpm --filter @intercom/shared build && pnpm --filter @intercom/web build

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
