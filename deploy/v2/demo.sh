#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
sudo -v
compose() { sudo -n docker compose -p salesapp-unified -f compose.yaml "$@"; }
test "$(compose port app 3000)" = 127.0.0.1:3181
test "$(sudo -n docker inspect "$(compose ps -q db)" --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')" = salesapp-unified_data
test "$(compose ps -q app)" = "$(sudo -n docker inspect -f '{{.Id}}' salesapp-unified)"
mkdir -p backups
dest="backups/crm-before-demo-$(date -u +%Y%m%d-%H%M%S).dump"
compose exec -T db pg_dump -U postgres -Fc crm > "$dest.tmp"
compose exec -T db pg_restore -l < "$dest.tmp" >/dev/null
mv "$dest.tmp" "$dest"
compose exec -T -e DEMO_TARGET=salesapp-unified app node --input-type=commonjs < ../../qa/scenarios.cjs
compose exec -T app node --input-type=commonjs <<'JS' > .demo-check.tmp
const {PrismaClient}=require('@prisma/client');
const p=new PrismaClient();
(async()=>{
 const where={id:{startsWith:'DEMO-U1-'}};
 const counts={};
 for (const m of ['product','client','lead','opportunity','quotation','contract','discountApprovalRequest','demo','task']) counts[m]=await p[m].count({where});
 counts.managerPending=await p.discountApprovalRequest.count({where:{...where,approvalLevel:2,status:'PENDING'}});
 counts.value=Number((await p.contract.aggregate({where,_sum:{value:true}}))._sum.value);
 console.log(JSON.stringify(counts));
})().finally(()=>p.$disconnect());
JS
mv .demo-check.tmp .demo-check
cat .demo-check
