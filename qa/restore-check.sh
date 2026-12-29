#!/usr/bin/env bash
# Pipe a trusted CRM custom-format backup on stdin. No network or persistent data volume.
set -euo pipefail
id=$(docker run -d --rm --network none --log-driver none --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" -e POSTGRES_DB=crm postgres:17-alpine)
trap 'docker stop "$id" >/dev/null' EXIT
for i in {1..45}; do
  if docker exec "$id" pg_isready -h 127.0.0.1 -U postgres -d crm >/dev/null; then break; fi
  sleep 1
done
docker exec -i "$id" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d crm 2>/dev/null || { echo 'Restore failed'; exit 1; }
docker exec -i "$id" psql -X -v ON_ERROR_STOP=1 -U postgres -d crm -At <<'SQL'
BEGIN READ ONLY;
SELECT 'tables',count(*) FROM pg_tables WHERE schemaname='public';
SELECT 'active accounts',role,count(*) FROM users WHERE is_active GROUP BY role;
SELECT 'contracts, invalid period/value, linked amount mismatch, unlinked',count(*),
 count(*) FILTER(WHERE end_date<start_date OR value<0),
 count(*) FILTER(WHERE c.value<>o.total_value),
 count(*) FILTER(WHERE c.opportunity_id IS NULL)
 FROM contracts c LEFT JOIN opportunities o ON o.id=c.opportunity_id;
SELECT 'quotes, invalid totals, item sum mismatch, unlinked',count(*),
 count(*) FILTER(WHERE abs(total_amount-round(subtotal*(100-additional_discount_percent)/100,2))>0.01 OR total_amount<0),
 count(*) FILTER(WHERE abs(subtotal-coalesce(lines,0))>0.01),
 count(*) FILTER(WHERE opportunity_id IS NULL)
 FROM quotations LEFT JOIN (SELECT quotation_id,sum(line_total) lines FROM quotation_items GROUP BY quotation_id) x ON x.quotation_id=id;
SELECT 'commission rows, mismatches',count(*),count(*) FILTER(WHERE base_commission+bonuses<>total_commission) FROM commission_records;
SELECT 'invalid constraints',count(*) FROM pg_constraint WHERE NOT convalidated;
SELECT format('SELECT %L, count(*), count(*) FILTER (WHERE id::text LIKE %L) FROM public.%I',
  table_name,'DEMO-U1-%',table_name)
FROM information_schema.columns WHERE table_schema='public' AND column_name='id'
 AND table_name NOT IN ('_prisma_migrations','sessions','password_resets') ORDER BY table_name
\gexec
COMMIT;
SQL
