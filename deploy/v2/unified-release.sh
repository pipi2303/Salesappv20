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
  for path in employees knowledge 'workspace?scope=reports'; do
    test "$(curl --max-time 10 -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:3181/api/$path")" = 401
  done
}
if [[ "$current" == "salesapp-unified:$rev" ]]; then
  check
  note "Staging OK $rev · sudah aktif"
  exit 0
fi
cp compose.yaml "$previous"
sed -e "s|context: .*|context: $root|" -e "s|image: salesapp-unified:.*|image: salesapp-unified:$rev|" "$previous" > "$next"
compose "$next" config --quiet
stage '2/7 · Build image gabungan Fase 1–3, batas 20 menit'
pulse
sudo -n timeout -k 30 1200 docker compose --progress plain -p salesapp-unified -f "$next" build app
stop_pulse
stage '3/7 · Verifikasi ulang sudo dan backup PostgreSQL'
sudo -v
cmp compose.yaml "$previous"
python3 verify-isolation.py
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
stage '6/7 · Verifikasi tabel riwayat dan data laporan lama'
test "$(compose "$next" exec -T db psql -U crm -d crm -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM workspace_items w WHERE w.kind='report' AND w.\"lastRun\" IS NOT NULL AND jsonb_typeof(w.result)='array' AND NOT EXISTS (SELECT 1 FROM report_runs r WHERE r.\"itemId\"=w.id)")" = 0
if [[ "$current" == salesapp-unified:670efb5 || "$current" == salesapp-unified:d088218 ]]; then
  stage '6/7 · Sinkronisasi data contoh untuk instalasi awal'
  pulse
  sudo -n timeout -k 10 90 docker compose -p salesapp-unified -f "$next" exec -T -e DEMO_TARGET=salesapp-unified app node --input-type=commonjs < "$root/qa/scenarios.cjs"
  stop_pulse
fi
stage '7/7 · Periksa aplikasi dan simpan konfigurasi'
check
cp "$next" compose.yaml.next
mv compose.yaml.next compose.yaml
switched=0
note "Staging OK $rev · Fase 1–3"
