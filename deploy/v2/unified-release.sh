#!/usr/bin/env bash
# Run from the active staging directory. The release archive stays separate.
set -Eeuo pipefail
cd "$(dirname "$0")"
umask 077
exec 9>.phase2.lock
flock -n 9 || { echo "Deploy Salesapp Unified lain masih berjalan."; exit 1; }
read -r rev bundle < .unified-release
[[ "$rev" =~ ^[a-f0-9]{7,40}$ && "$bundle" =~ ^assets/index-[a-zA-Z0-9_-]+\.js$ ]]
root="$HOME/salesapp-unified-$rev"
[[ -s "$root/qa/scenarios.cjs" && -s verify-isolation.py ]]
next="compose.$rev.yaml"
stamp=$(date -u +%Y%m%d-%H%M%S)
previous="compose.before-$rev-$stamp.yaml"
log=".release-$rev.log"
step='Persiapan'
heartbeat=''
switched=0
note(){ printf '[%s +%ss] %s\n' "$(date -u +%T)" "$SECONDS" "$*" | tee -a "$log"; }
stage(){ step="$*"; note "$step"; }
compose(){ sudo -n docker compose -p salesapp-unified -f "$@"; }
pulse(){
  local parent=$$
  (while sleep 15 && kill -0 "$parent" 2>/dev/null; do note "Masih berjalan · $step"; done) 9>&- &
  heartbeat=$!
}
stop_pulse(){
  if [[ -n "$heartbeat" ]]; then
    kill "$heartbeat" 2>/dev/null || true
    wait "$heartbeat" 2>/dev/null || true
    heartbeat=''
  fi
}
# Apply live limits only to the two existing containers in this verified project.
cap_service(){
  local svc=$1 cpu=$2 mib=$3 cid pid rel usage actual cap
  cid=$(compose "$next" ps -q "$svc")
  [[ -n "$cid" ]]
  test "$(sudo -n docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")" = salesapp-unified
  test "$(sudo -n docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$cid")" = "$svc"
  pid=$(sudo -n docker inspect -f '{{.State.Pid}}' "$cid")
  rel=$(awk -F: '$1=="0"{print $3}' "/proc/$pid/cgroup")
  [[ -n "$rel" && "$rel" != / ]]
  usage=$(cat "/sys/fs/cgroup$rel/memory.current")
  # Exclude reclaimable file cache when checking safety headroom.
  local cache
  cache=$(awk '$1=="inactive_file"{print $2}' "/sys/fs/cgroup$rel/memory.stat")
  [[ "$cache" =~ ^[0-9]+$ ]]
  usage=$((usage-cache))
  cap=$((mib*1024*1024))
  if ((usage*4 > cap*3)); then
    note "Mức dùng RAM của $svc quá cao để hạ giới hạn an toàn. Giữ cấu hình cũ."
    return 1
  fi
  if [[ "${4:-}" == preflight ]]; then return 0; fi
  actual=$(sudo -n docker inspect -f '{{.HostConfig.Memory}}' "$cid")
  if [[ "$svc" != app && "$actual" == 0 ]]; then
    sudo -n docker update --cpus "$cpu" --memory "${mib}m" --memory-swap "$((2*mib))m" "$cid" >/dev/null
  fi
  local nano
  nano=$(awk -v cpu="$cpu" 'BEGIN{printf "%.0f",cpu*1000000000}')
  test "$(sudo -n docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}}' "$cid")" = "$cap $nano"
  note "$svc · $cpu CPU · $mib MiB"
}
finish(){
  local rc=$?
  trap - EXIT INT TERM HUP
  set +e
  stop_pulse
  if ((rc)); then
    note "Gagal pada $step (kode $rc)"
    if ((switched)); then
      note 'Memulihkan aplikasi staging sebelumnya. Migrasi tambahan tetap tersimpan.'
      if compose "$previous" up -d --no-deps --wait --wait-timeout 180 app; then
        cp "$previous" compose.yaml
        note 'Aplikasi sebelumnya aktif kembali'
      else
        note 'Pemulihan gagal. Periksa docker compose ps app.'
      fi
    fi
  fi
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT TERM HUP
stage '1/7 · Verifikasi project, container, jaringan, dan volume CRM'
sudo -v
python3 verify-isolation.py
test "$(compose compose.yaml port app 3000)" = 127.0.0.1:3181
current=$(sudo -n docker inspect -f '{{.Config.Image}}' salesapp-unified)
[[ "$current" == salesapp-unified:* ]]
test "$(compose compose.yaml config --images | grep '^salesapp-unified:')" = "$current"
check(){
  test "$(sudo -n docker inspect -f '{{.Config.Image}}' salesapp-unified)" = "salesapp-unified:$rev"
  curl --max-time 10 -fsS http://127.0.0.1:3181/ | grep -F "$bundle" >/dev/null
  for path in employees knowledge preferences/branding preferences/quotes 'workspace?scope=reports'; do
    test "$(curl --max-time 10 -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:3181/api/$path")" = 401
  done
}
if [[ "$current" == "salesapp-unified:$rev" ]]; then
  check
  note "Staging OK $rev · sudah aktif"
  exit 0
fi
cp compose.yaml "$previous"
sed -e "s|context: .*|context: $root|" -e "s|image: salesapp-unified:.*|image: salesapp-unified:$rev|" "$root/deploy/v2/compose.yaml" > "$next"
# Abort on any unrelated change to the running stack, including its network and volumes.
python3 - "$previous" "$next" <<'PYCONFIG'
import json,subprocess,sys
def normalized(path):
    data=json.loads(subprocess.check_output(['docker','compose','-p','salesapp-unified','-f',path,'config','--format','json']))
    for svc in data['services'].values():
        for field in ('cpus','mem_limit'): svc.pop(field,None)
    app=data['services']['app']
    app.pop('image')
    app['build'].pop('context')
    args=app['build']['args']
    if args.get('VITE_CRM_NAME') in ('Salesapp Unified (Staging)', 'Salesapp'):
        args['VITE_CRM_NAME']='Sales Monitoring & CRM'
    for key in ('CRM_WEBHOOK_URL','CRM_WEBHOOK_SECRET'): app['environment'].pop(key,None)
    return data
if normalized(sys.argv[1])!=normalized(sys.argv[2]):
    raise SystemExit('Perubahan di luar rilis terdeteksi. Deploy dihentikan.')
PYCONFIG
compose "$next" config --quiet
stage '2/7 · Build image gabungan Fase 1–10, batas 20 menit'
pulse
sudo -n timeout -k 30 1200 docker compose --progress plain -p salesapp-unified -f "$next" build app
stop_pulse
stage '3/7 · Verifikasi ulang sudo dan backup PostgreSQL'
sudo -v
cmp compose.yaml "$previous"
python3 verify-isolation.py
cap_service backup 0.25 256 preflight
cap_service db 0.5 1024 preflight
mkdir -p backups
dest="backups/before-$rev-$stamp.dump"
pulse
sudo -n timeout -k 15 300 docker compose -p salesapp-unified -f "$next" exec -T db pg_dump -U postgres -Fc crm > "$dest.tmp"
compose "$next" exec -T db pg_restore -l < "$dest.tmp" >/dev/null
mv "$dest.tmp" "$dest"
stop_pulse
note "Backup $dest"
stage '4/7 · Migrasi dan pemeriksaan kesehatan app, batas 180 detik'
switched=1
pulse
compose "$next" up -d --no-deps --wait --wait-timeout 180 app
stop_pulse
stage '5/7 · Periksa versi, autentikasi dan isolasi'
check
python3 verify-isolation.py
stage '6/7 · Verifikasi relasi persetujuan diskon, pengaturan dan riwayat laporan'
compose "$next" exec -T db psql -U crm -d crm -At -v ON_ERROR_STOP=1 -c 'SELECT discount_approval_id FROM quotations LIMIT 0'
compose "$next" exec -T db psql -U crm -d crm -At -v ON_ERROR_STOP=1 -c 'SELECT key FROM ui_preferences LIMIT 0'
test "$(compose "$next" exec -T db psql -U crm -d crm -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM workspace_items w WHERE w.kind='report' AND w.\"lastRun\" IS NOT NULL AND jsonb_typeof(w.result)='array' AND NOT EXISTS (SELECT 1 FROM report_runs r WHERE r.\"itemId\"=w.id)")" = 0
if [[ "$current" == salesapp-unified:670efb5 || "$current" == salesapp-unified:d088218 ]]; then
  stage '6/7 · Sinkronisasi data contoh untuk instalasi awal'
  pulse
  sudo -n timeout -k 10 90 docker compose -p salesapp-unified -f "$next" exec -T -e DEMO_TARGET=salesapp-unified app node --input-type=commonjs < "$root/qa/scenarios.cjs"
  stop_pulse
fi
stage '7/7 · Periksa aplikasi dan simpan konfigurasi'
check
cap_service app 1 1536
cap_service backup 0.25 256
cap_service db 0.5 1024
python3 verify-isolation.py
cp "$next" compose.yaml.next
mv compose.yaml.next compose.yaml
switched=0
note "Staging OK $rev · Fase 1–10"
