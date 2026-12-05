#!/bin/sh
set -e

if [ -z "$DATABASE_URL" ]; then
  DATABASE_URL=$(node -e '
    const u = encodeURIComponent(process.env.POSTGRES_USER || "intercom");
    const p = encodeURIComponent(process.env.POSTGRES_PASSWORD || "intercom_dev_pg");
    const h = process.env.DB_HOST || "intercom-db";
    const port = process.env.DB_PORT || "5432";
    const db = encodeURIComponent(process.env.POSTGRES_DB || "intercom");
    process.stdout.write(`postgresql://${u}:${p}@${h}:${port}/${db}?schema=public`);
  ')
  export DATABASE_URL
fi

pnpm --filter @intercom/api db:push

if [ "$AUTO_SEED" = "true" ]; then
  pnpm --filter @intercom/api db:seed
fi

exec node apps/api/dist/index.js
