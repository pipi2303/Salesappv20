#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")"
exec 9>.phase2.lock
flock -n 9 || { echo 'CRM sedang diperbarui'; exit 1; }
sudo -v
docker_crm(){ sudo -n docker "$@"; }
compose(){ docker_crm compose -p salesapp-unified -f compose.yaml "$@"; }
check_crm(){
  test "$(compose port app 3000)" = 127.0.0.1:3181
  test "$(docker_crm inspect -f '{{.Config.Image}} {{.State.Health.Status}}' "$(compose ps -q app)")" = 'salesapp-unified:bb1368b healthy'
  test "$(docker_crm inspect -f '{{.Config.Image}} {{.State.Health.Status}}' "$(compose ps -q db)")" = 'postgres:17-alpine healthy'
  curl -fsS --max-time 10 http://127.0.0.1:3181/ | grep -F 'assets/index-DlkNJks4.js' >/dev/null
  test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:3181/api/clients)" = 401
}
python3 verify-isolation.py
check_crm
mkdir -p backups
file="backups/before-cleanup11-$(date -u +%Y%m%d-%H%M%S).dump"
echo '1/3 Backup CRM'
compose exec -T db pg_dump -U postgres -Fc -d crm > "$file.tmp"
test -s "$file.tmp"
mv "$file.tmp" "$file"
echo "Backup $file"
echo '2/3 Uji restore dan simulasi'
id=$(docker_crm run -d --rm --network none --log-driver none --memory 384m --cpus 0.5 --tmpfs /var/lib/postgresql/data:size=192m -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" -e POSTGRES_DB=crm_f11_sandbox postgres:17-alpine)
trap 'docker_crm stop "$id" >/dev/null' EXIT
for i in {1..45}; do
  if docker_crm exec "$id" pg_isready -h 127.0.0.1 -U postgres -d crm_f11_sandbox >/dev/null; then break; fi
  sleep 1
done
docker_crm exec -i "$id" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d crm_f11_sandbox < "$file" 2>/dev/null || { echo 'Restore gagal'; exit 1; }
docker_crm exec -i "$id" psql -X -v ON_ERROR_STOP=1 -U postgres -d crm_f11_sandbox -qAt < cleanup11.sql | grep -x REHEARSED-171
docker_crm stop "$id" >/dev/null
trap - EXIT
check_crm
echo '3/3 Verifikasi ulang dan pembersihan CRM'
compose exec -T db psql -X -v ON_ERROR_STOP=1 -v apply=bb1368b-171 -U postgres -d crm -qAt < cleanup11.sql
check_crm
echo 'CRM OK setelah pembersihan'
