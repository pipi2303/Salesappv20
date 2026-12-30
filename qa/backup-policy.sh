#!/usr/bin/env bash
# Exercise the actual PostgreSQL image without network access or mounted host data.
set -euo pipefail
cd "$(dirname "$0")/.."
id=$(docker run --rm --network none --tmpfs /var/lib/postgresql/data --memory=256m -d -e POSTGRES_DB=crm -e POSTGRES_USER=crm -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" postgres:17-alpine)
trap 'docker stop "$id" >/dev/null' EXIT
for i in {1..45}; do
  docker exec "$id" pg_isready -h 127.0.0.1 -U crm -d crm >/dev/null && break
  sleep 1
done
docker exec "$id" sh -ec 'mkdir /backups /photos; echo test >/photos/sample'
docker exec -i "$id" psql -X -U crm -d crm -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE audit_log_entries (created_at timestamp(3));
INSERT INTO audit_log_entries VALUES
 ((now() AT TIME ZONE 'UTC') - interval '3 months 1 day'),
 ((now() AT TIME ZONE 'UTC') - interval '3 months' + interval '1 day'),(now() AT TIME ZONE 'UTC');
SQL
sed -e 's/-h db/-h 127.0.0.1/g' -e 's/  sleep 300/  exit "$result"/' -e "s/to_char(now() AT TIME ZONE 'Asia\/Jakarta','YYYYMMDDHH24MI')/'202612300900'/" deploy/v2/backup.sh |
  docker exec -i "$id" sh -c 'cat > /backup.sh'
docker exec "$id" sh -ec '
  export PGPASSWORD="$POSTGRES_PASSWORD"
  sh /backup.sh
  sh /backup.sh
  test "$(psql -At -U crm -d crm -c "select count(*) from audit_log_entries")" = 2
  test "$(cat /backups/.crm-month)" = 202612
  test "$(cat /backups/.crm-audit-day)" = 20261230
  test "$(tar -Oxzf /backups/crm-monthly-202612.tgz ./sample)" = test
  createdb -U crm restoretest
  pg_restore -e -U crm -d restoretest /backups/crm-monthly-202612.dump
  test "$(psql -At -U crm -d restoretest -c "select count(*) from audit_log_entries")" = 3
  echo "PASS real backup, photo, PostgreSQL restore, three-month audit cutoff and markers"
'
