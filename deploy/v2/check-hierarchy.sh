#!/usr/bin/env bash
# Run the candidate against a disposable, network-isolated PostgreSQL instance.
set -euo pipefail
cd "$(dirname "$0")/../.."
rev=$1
[[ "$rev" =~ ^[a-f0-9]{7,40}$ ]]
db=$(sudo -n docker run --rm -d --network none --cpus .5 --memory 384m \
  --tmpfs /var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=crm postgres:17-alpine)
trap 'sudo -n docker stop -t 3 "$db" >/dev/null' EXIT
for attempt in {1..45}; do
  if sudo -n docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d crm >/dev/null; then break; fi
  sleep 1
done
sudo -n docker run --rm --network "container:$db" --cpus 1 --memory 768m \
  -e DATABASE_URL=postgresql://postgres@127.0.0.1:5432/crm \
  -e DIRECT_URL=postgresql://postgres@127.0.0.1:5432/crm \
  -e DEMO_TARGET=local -e PORT=39872 -e HOST=127.0.0.1 \
  -v "$PWD/qa/phase15.cjs:/app/test-team.cjs:ro" --entrypoint sh -i "salesapp-unified:$rev" -se <<'TEST'
node_modules/.bin/prisma migrate deploy >/dev/null
node <<'SEED'
const p = new (require('@prisma/client').PrismaClient)();
p.user.create({data:{email:'qa@example.invalid',name:'QA',role:'SUPER_ADMIN',passwordHash:require('bcryptjs').hashSync('LocalOnly923',10)}}).then(()=>p.$disconnect())
SEED
node_modules/.bin/tsx server.ts &
pid=$!
node -e 'async function ready(){for(let i=0;i<60;i++){try{if((await fetch("http://127.0.0.1:39872/")).ok)return}catch{}await new Promise(r=>setTimeout(r,1000))}process.exit(1)}ready()'
node test-team.cjs
kill "$pid"
TEST
