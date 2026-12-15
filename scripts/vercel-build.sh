#!/usr/bin/env bash
set -euo pipefail

if [ "${VERCEL_ENV:-}" = "production" ]; then
  npx prisma migrate resolve --rolled-back 202612090003_star_schema 2>/dev/null || true

  migration_status="$(npx prisma migrate status 2>&1 || true)"
  printf '%s\n' "$migration_status"
  if printf '%s\n' "$migration_status" | grep -Fq '202612150001_word_curated_schema' \
    && printf '%s\n' "$migration_status" | grep -Eqi 'failed|failure'; then
    npx prisma db execute --file prisma/migrations/202612150001_word_curated_schema/rollback-partial.sql
    npx prisma migrate resolve --rolled-back 202612150001_word_curated_schema
  fi

  npx prisma migrate deploy
fi

npm run build
