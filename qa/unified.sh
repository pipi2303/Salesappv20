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
# Exercise the upgrade from the first workspace release with an existing report.
mkdir -p "$sandbox/prior/migrations"
cp prisma/schema.prisma "$sandbox/prior/"
for m in prisma/migrations/20*; do
  [[ "$(basename "$m")" < 20261229040000 ]] && cp -R "$m" "$sandbox/prior/migrations/"
done
node_modules/.bin/prisma migrate deploy --schema "$sandbox/prior/schema.prisma" >/dev/null
docker exec -i "$id" psql -U crm -d crm -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO users(id,email,password_hash,name,role,is_active,updated_at)
VALUES ('fixture','prior@example.invalid','disabled','QA','SUPER_ADMIN',false,now());
INSERT INTO workspace_items(id,"ownerId",kind,name,topic,"lastRun",result,"updatedAt")
VALUES ('prior','fixture','report','Previous report','tasks',now(),'[{"status":"TODO","count":8}]',now());
SQL
node_modules/.bin/prisma migrate deploy >/dev/null
test "$(docker exec "$id" psql -U crm -d crm -Atc "SELECT result->0->>'count' FROM report_runs WHERE id='existing-prior'")" = 8
echo "PASS prior report preserved"
for db in legacy current; do
 docker exec "$id" createdb -U postgres -O crm "$db"
 tmp="$sandbox/$db"
 mkdir -p "$tmp/migrations"
 cp prisma/schema.prisma "$tmp"
 cp -R prisma/migrations/2026092[01]* "$tmp/migrations/"
 if [ "$db" = current ]; then
   for m in prisma/migrations/2026092[3-9]* prisma/migrations/20261228*; do [[ "$m" = *preserve_legacy ]] || cp -R "$m" "$tmp/migrations/"; done
 fi
 url="${DATABASE_URL%/*}/$db"
 DIRECT_URL="$url" DATABASE_URL="$url" node_modules/.bin/prisma migrate deploy --schema "$tmp/schema.prisma" >/dev/null
 sql="INSERT INTO products(id,sku,name,category,price,updated_at) VALUES ('p','A','A','Test',10,now());"
 if [ "$db" = legacy ]; then
 sql="INSERT INTO products(id,sku,name,category,price,updated_at,product_type) VALUES ('p','A','A','Test',10,now(),'software'); INSERT INTO product_software_attrs(product_id,license_tier,billing_cycle,seat_limit,deployment_type) VALUES ('p','Pro','yearly',20,'cloud');"
 fi
 docker exec "$id" psql -U crm -d "$db" -v ON_ERROR_STOP=1 -c "$sql"
 DIRECT_URL="$url" DATABASE_URL="$url" node_modules/.bin/prisma migrate deploy >/dev/null
 result=$(docker exec "$id" psql -U crm -d "$db" -Atc "select product_type,license_tier,billing_cycle,seat_limit,deployment_type from products left join product_software_attrs on id=product_id where id='p'")
 echo "$db $result"
 if [ "$db" = legacy ]; then test "$result" = 'software|Pro|yearly|20|cloud'; else test "$result" = 'physical||||'; fi
done
node -e 'const p=new(require("@prisma/client").PrismaClient)(); p.user.create({data:{email:"test@example.invalid",name:"Test",role:"SUPER_ADMIN",passwordHash:require("bcryptjs").hashSync("testpass",10)}}).then(()=>p.$disconnect())'
HOST=127.0.0.1 SMTP_HOST= SMTP_USER= SMTP_PASS= PORT=39871 node_modules/.bin/tsx server.ts >"$sandbox/server.log" 2>&1 &
pid=$!

curl --retry 12 --retry-connrefused --retry-delay 1 -fs -o /dev/null -w 'Home %{http_code}\n' http://127.0.0.1:39871/
kill -0 "$pid"
node --import tsx --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
const db=new PrismaClient();
const email='test@example.invalid', password='Test1234';
async function post(action,fields,status,token=''){
const res=await fetch('http://127.0.0.1:39871/api/auth/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({email,...fields})})
assert.equal(res.status,status,action+' '+res.status);return res.json()}
const {data:{token}}=await post('login',{password:'testpass'},200)
const products = async (body,id='',expected=201)=>{
 const r=await fetch('http://127.0.0.1:39871/api/products'+id,{method:id?'PUT':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)})
 const result=await r.json()
 assert.equal(r.status,expected,JSON.stringify(result)); return result.data
}
const base={sku:'A',name:'Product',category:'CRM',price:10}
const attrs={licenseTier:'Pro',billingCycle:'YEARLY',modules:['CRM'],seatLimit:5,deploymentType:'CLOUD'}
const sw=await products({...base,productType:'SOFTWARE',softwareAttrs:attrs})
assert.equal(sw.softwareAttrs.seatLimit,5)
const update=await products({softwareAttrs:{...attrs,seatLimit:null}},'/'+sw.id,200)
assert.equal(update.softwareAttrs.seatLimit,null)
await products({productType:'PHYSICAL'},'/'+sw.id,400)
const ph=await products({...base,sku:'B',physicalAttrs:{unitOfMeasure:'pcs'}})
assert.equal(ph.productType,'PHYSICAL')
console.log('Catalog API passed')
await post('issue-code',{},403)
assert.equal((await post('forgot-password',{},202)).enabled,false)
const issue=async()=> (await post('issue-code',{},200,token)).code
const {issueCode}=await import('./lib/recovery.ts')
const first=await issueCode(email)
assert.match(first,/^[0-9]{6}$/)
assert.equal(await issueCode(email),null)
await db.passwordReset.updateMany({data:{issuedAt:new Date(Date.now()-60_000)}})
const results=await Promise.all([issueCode(email),issueCode(email)])
assert.equal(results.filter(Boolean).length,1)
const old=results.find(Boolean)
assert.notEqual(old,first)
await post('reset-password',{code:first,password},400)
console.log('OTP resend and replacement passed')
await db.passwordReset.updateMany({data:{issuedAt:new Date(0)}})
await post('reset-password',{code:old,password},400)
const limited=await issue()
assert.match(limited,/^[0-9]{6}$/)
const wrong=limited==='000000'?'000001':'000000'
for(let i=0;i<5;i++) await post('reset-password',{code:wrong,password},400)
await post('reset-password',{code:limited,password},400)
const code=await issue()
assert.match(code,/^[0-9]{6}$/)
await post('reset-password',{code,password:'Test123'},400)
await post('reset-password',{code,password,email:'other@example.invalid'},400)
await post('reset-password',{code,password},200)
await post('reset-password',{code,password},400)
await post('issue-code',{},403,token)
await post('login',{password:'testpass'},401)
await post('login',{password},200)
console.log('Recovery integration passed')
JS
