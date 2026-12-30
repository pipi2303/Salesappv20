#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
id=$(docker run -d --rm --tmpfs /var/lib/postgresql/data -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=$(openssl rand -hex 24) -e CRM_PASSWORD=$(openssl rand -hex 24) -e POSTGRES_DB=crm -v "$PWD/deploy/v2/init.sh:/docker-entrypoint-initdb.d/10-crm.sh:ro" postgres:17-alpine)
sandbox=$(mktemp -d)
cleanup() {
  if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; fi
  docker stop "$id" >/dev/null
  rm -rf -- "$sandbox"
}
trap cleanup EXIT
for i in {1..40}; do docker exec "$id" pg_isready -h 127.0.0.1 -U crm -d crm >/dev/null && break; sleep 1; done
export DATABASE_URL="postgresql://crm:$(docker exec "$id" printenv CRM_PASSWORD)@$(docker port "$id" 5432)/crm"
export DIRECT_URL="$DATABASE_URL"
node_modules/.bin/prisma migrate deploy >/dev/null
export DEMO_TARGET=local
node -e 'const p=new(require("@prisma/client").PrismaClient)(); p.user.create({data:{email:"qa@example.invalid",name:"QA",role:"SUPER_ADMIN",passwordHash:require("bcryptjs").hashSync("LocalOnly923",10)}}).then(()=>p.$disconnect())'
if [[ "${1:-}" != phase12 && "${1:-}" != phase15 ]]; then
  node qa/scenarios.cjs
  node qa/scenarios.cjs
  node_modules/.bin/tsx qa/schedule.cjs
fi
port=39872
if [[ "${1:-}" == phase10 ]]; then port=39873; fi
HOST=127.0.0.1 CRM_WEBHOOK_URL= CRM_WEBHOOK_SECRET= SMTP_HOST= SMTP_PASS= SMTP_USER= GEMINI_API_KEY= PORT="$port" node_modules/.bin/tsx server.ts >"$sandbox/server.log" 2>&1 &
pid=$!
for attempt in {1..90}; do
  kill -0 "$pid" || { tail -12 "$sandbox/server.log"; exit 1; }
  if curl --max-time 4 -fs -o /dev/null "http://127.0.0.1:$port/"; then break; fi
  if [[ "$attempt" == 90 ]]; then tail -12 "$sandbox/server.log"; exit 1; fi
  sleep 1
done
kill -0 "$pid"
if [[ "${1:-}" == phase10 ]]; then
  node_modules/.bin/tsx qa/phase10.cjs
  node qa/phase10-ui.cjs
elif [[ "${1:-}" == phase12 ]]; then
  node qa/phase12.cjs
elif [[ "${1:-}" == phase15 ]]; then
  node qa/phase15.cjs
elif [[ "${1:-}" == phase9 ]]; then
  node qa/phase1.cjs
  node qa/phase8.cjs
elif [[ "${1:-}" == phase8 ]]; then
  node qa/phase8.cjs
elif [[ "${1:-}" == phase1 ]]; then
  node qa/phase1.cjs
elif [[ "${1:-}" == phase2 ]]; then
  node qa/phase2.cjs
elif [[ "${1:-}" == phase3 ]]; then
  node qa/phase3.cjs
elif [[ "${1:-}" == phase5 ]]; then
  node qa/phase5.cjs
else
  node qa/audit.cjs
fi
