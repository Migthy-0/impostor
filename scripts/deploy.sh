#!/usr/bin/env bash
# Deploy the PWA to Vercel (production, prebuilt locally).
#
# The dist bundle needs the Supabase URL and publishable key at build time; the
# project already has them as Vercel env vars, so `vercel pull` provides them.
set -euo pipefail
cd "$(dirname "$0")/.."

npx -y vercel@latest pull --yes --environment production
npx -y vercel@latest build --yes --environment production
npx -y vercel@latest deploy --prebuilt --prod --yes
