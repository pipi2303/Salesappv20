#!/usr/bin/env bash
# Does not modify either database or Caddy. Keep each project's recovery pair distinct.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
exec 9>.phase2.lock
flock -n 9 || { echo 'Rilis lain berjalan'; exit 1; }
sudo -v
stamp=$(date -u +%Y%m%d-%H%M%S)
log=".release-20${stamp/-/}.log"
exec > >(tee "$log") 2>&1
echo "Pilot CRM $stamp UTC"
python3 verify-isolation.py
d(){ sudo -n docker "$@"; }
service(){
  local id
  id=$(d ps -q --filter "label=com.docker.compose.project=$1" --filter "label=com.docker.compose.service=$2")
  [[ "$id" =~ ^[a-f0-9]{12}$ ]] || return 1
  [[ $(d inspect -f '{{.Config.Image}}' "$id") == postgres:17-alpine ]] || return 1
  echo "$id"
}
test "$(d inspect -f '{{.Config.Image}}' salesapp-unified)" = salesapp-unified:291618a
test "$(d inspect -f '{{.Config.Image}}' sales-crm-v2)" = sales-crm-onduline:596d02ef-recovery
db=$(service salesapp-unified db)
for input in pilot20.sql check-ready17.sql; do
  d exec -i -e PGOPTIONS="-c default_transaction_read_only=on" "$db" psql -XqAt -v ON_ERROR_STOP=1 -U crm -d crm < "$input"
done
python3 -B crm_ops.py validate
test -d backups && test ! -L backups || exit 1
for project in sales-crm-v2 salesapp-unified; do
  echo "Backup dan uji restore $project"
  database=$(service "$project" db)
  photos=$(service "$project" backup)
  base="backups/before-pilot20-$project-$stamp"
  test ! -e "$base.dump" && test ! -e "$base.tgz" || exit 1
  d exec "$database" pg_dump -U postgres -Fc crm > "$base.dump.tmp"
  d exec "$photos" tar -czf - -C /photos . > "$base.tgz.tmp"
  tar -tzf "$base.tgz.tmp" >/dev/null
  bash restore18.sh --sudo < "$base.dump.tmp"
  mv "$base.dump.tmp" "$base.dump"
  mv "$base.tgz.tmp" "$base.tgz"
  sha256sum "$base.dump" "$base.tgz"
done
echo 'Pilot teknis selesai. Domain tetap. Persetujuan UAT diperiksa terpisah.'
