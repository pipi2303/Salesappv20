#!/usr/bin/env bash
# Run from the active staging deployment. Only the backup service is recreated.
set -euo pipefail
cd "$HOME/salesapp-unified/deploy/v2"
umask 077
exec 9>.phase2.lock
flock -n 9 || { echo 'Rilis CRM masih berjalan. Tunggu hingga selesai.'; exit 1; }
recipient=${1:?Berikan email penerima ringkasan harian CRM}
[[ "$recipient" = --monitor || "$recipient" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+$ ]]
test "$(date +%z)" = +0000
systemctl is-active --quiet cron
test -d backups
test ! -L backups
test -s backup.sh
test -s ops-next/backup.sh
sh -n ops-next/backup.sh
grep -q '^name: salesapp-unified$' compose.yaml
compose(){ sudo -n docker compose -p salesapp-unified -f compose.yaml "$@"; }
if [[ "$recipient" != --monitor ]]; then
sudo -v
compose config --quiet
cid=$(compose ps -q backup)
test -n "$cid"
test "$(sudo -n docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")" = salesapp-unified
fi
tmp=$(mktemp -d)
trap 'rm -f "$tmp"/{old,new,err,original}; rmdir "$tmp"' EXIT
if ! LC_ALL=C crontab -l > "$tmp/old" 2>"$tmp/err"; then
  grep -q '^no crontab for ' "$tmp/err" || { cat "$tmp/err"; exit 1; }
fi
python3 - "$tmp/old" "$tmp/new" "$recipient" <<'PY'
from pathlib import Path
import sys
text=Path(sys.argv[1]).read_text()
start='# BEGIN salesapp-unified ops'
end='# END salesapp-unified ops'
if text.count(start)!=text.count(end) or text.count(start)>1:
    raise SystemExit('Blok cron CRM tidak valid')
if start in text:
    a,b=text.index(start),text.index(end)
    if b<a: raise SystemExit('Urutan cron tidak valid')
    text=text[:a]+text[b+len(end):]
text=text.rstrip()+'\n'+start+'\n'
for when,job in [('0,30 * * * *','check'),('20 20 * * *','prune'),('0 1 * * *','digest')]:
    if job=='digest' and sys.argv[3]=='--monitor' and not Path('.crm-ops/recipient').is_file():
        continue
    text+=when+' /usr/bin/python3 "$HOME/salesapp-unified/deploy/v2/crm_ops.py" '+job+' >/dev/null 2>&1\n'
Path(sys.argv[2]).write_text(text+end+'\n')
PY
install -m 700 ops-next/crm_ops.py crm_ops.py
mkdir -p .crm-ops
chmod 700 .crm-ops
if [[ "$recipient" = --monitor ]]; then
  python3 crm_ops.py check
  crontab "$tmp/new"
  python3 crm_ops.py prune
  python3 crm_ops.py preview
  echo 'CRM MONITOR OK'
  exit 0
fi
python3 crm_ops.py validate
printf '%s\n' "$recipient" > .crm-ops/recipient
# Count the already validated daily pair in the cutover month once.
if [[ ! -e backups/.crm-month ]]; then
  python3 - <<'PY'
from pathlib import Path
from datetime import datetime,timedelta,timezone
tz=timezone(timedelta(hours=7))
month=datetime.now(tz).strftime('%Y%m')
for f in Path('backups').glob('crm-????????-??????.dump'):
    photo=f.with_suffix('.tgz')
    if f.is_file() and f.stat().st_size and photo.is_file() and photo.stat().st_size and datetime.fromtimestamp(f.stat().st_mtime,tz).strftime('%Y%m')==month:
        Path('backups/.crm-month').write_text(month+'\n')
        break
PY
fi
cp backup.sh "$tmp/original"
restore(){
  echo 'Pemasangan gagal. Memulihkan skrip backup sebelumnya.'
  install -m 700 "$tmp/original" backup.sh
  compose up -d --force-recreate --no-deps backup
}
install -m 700 ops-next/backup.sh backup.sh.next
mv backup.sh.next backup.sh
if ! compose up -d --force-recreate --no-deps backup || ! compose exec -T backup sh -ec 'grep -q crm-monthly /backup.sh; pg_isready -h db -U crm -d crm'; then
  restore
  exit 1
fi
if ! crontab "$tmp/new"; then restore; exit 1; fi
python3 crm_ops.py check
python3 crm_ops.py prune
python3 crm_ops.py preview
echo 'CRM OPS OK · WIB · backup tanggal 1 02.00 · cek 30 menit · ringkasan 08.00 · retensi 3 bulan'
