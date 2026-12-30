#!/usr/bin/env bash
# Pipe a trusted CRM custom-format backup on stdin. No network or persistent data volume.
set -euo pipefail
id=$(docker run -d --rm --network none --log-driver none --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" -e POSTGRES_DB=crm_f11_sandbox postgres:17-alpine)
trap 'docker stop "$id" >/dev/null' EXIT
for i in {1..45}; do
  if docker exec "$id" pg_isready -h 127.0.0.1 -U postgres -d crm_f11_sandbox >/dev/null; then break; fi
  sleep 1
done
docker exec -i "$id" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d crm_f11_sandbox 2>/dev/null || { echo 'Restore failed'; exit 1; }
docker exec -i "$id" psql -X -v ON_ERROR_STOP=1 -U postgres -d crm_f11_sandbox -qAt < "$(dirname "$0")/rehearse11.sql"
