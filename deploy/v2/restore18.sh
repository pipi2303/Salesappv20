#!/usr/bin/env bash
# Input must be a trusted CRM custom-format pg_dump. No mounts or published ports.
set -euo pipefail
docker_cmd=(docker)
if [[ ${1:-} == --sudo ]]; then docker_cmd=(sudo -n docker); fi
run(){ "${docker_cmd[@]}" "$@"; }
id=$(run run --pull never --rm -d --network none --log-driver none --memory 512m --cpus 0.5 \
  --tmpfs /var/lib/postgresql/data:rw,size=320m -e POSTGRES_DB=crm_restore18 \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" postgres:17-alpine)
trap 'run stop -t 5 "$id" >/dev/null' EXIT
for attempt in {1..60}; do
  if run exec "$id" pg_isready -h 127.0.0.1 -U postgres -d crm_restore18 >/dev/null; then break; fi
  sleep 1
done
run exec -i "$id" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d crm_restore18 2>/dev/null ||
  { echo "Gagal memulihkan dump di container uji"; exit 1; }
run exec -i "$id" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d crm_restore18 <<'SQL'
BEGIN READ ONLY;
SELECT 'Tabel hasil restore',count(*) FROM pg_tables WHERE schemaname='public';
SELECT 'Akun aktif hasil restore',count(*) FROM users WHERE is_active;
SELECT 'Komisi hasil restore',count(*) FROM commission_records;
SELECT 'Sesi belum kedaluwarsa dalam arsip',count(*) FROM sessions
  WHERE revoked_at IS NULL AND expires_at > now() AT TIME ZONE 'UTC';
DO $$
BEGIN
 IF NOT EXISTS (SELECT FROM users WHERE is_active AND role='SUPER_ADMIN')
 OR EXISTS (SELECT FROM pg_constraint WHERE NOT convalidated AND connamespace='public'::regnamespace)
 OR EXISTS (SELECT FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL)
 THEN RAISE EXCEPTION 'Periksa admin aktif, constraint atau migrasi hasil restore'; END IF;
END $$;
COMMIT;
SQL
echo 'Restore PostgreSQL terisolasi OK'
