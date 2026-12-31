#!/usr/bin/env bash
# Only the two CRM stacks. No copies of business records or account identifiers.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
exec 9>.phase2.lock
flock -n 9 || exit 1
sudo -v
python3 verify-isolation.py
docker_read(){ sudo -n docker "$@"; }
database(){
  local project=$1 id
  id=$(docker_read ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=db)
  [[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || { echo "Periksa layanan db $project" >&2; return 1; }
  test "$(docker_read inspect -f '{{.Config.Image}}' "$id")" = postgres:17-alpine || return 1
  printf '%s' "$id"
}
old=$(database sales-crm-v2)
new=$(database salesapp-unified)
test "$old" != "$new"
report=".release-19$(date -u +%Y%m%d%H%M%S).log"
for id in "$old" "$new"; do
  if [[ "$id" == "$old" ]]; then echo 'CRM lama sales-crm-v2'; else echo 'CRM baru salesapp-unified'; fi | tee -a "$report"
  docker_read exec -i -e PGOPTIONS="-c default_transaction_read_only=on" "$id" psql -X -qAt -v ON_ERROR_STOP=1 -U crm -d crm < inventory19.sql | tee -a "$report"
done
echo 'Inventaris selesai tanpa impor atau perubahan database.' | tee -a "$report"
