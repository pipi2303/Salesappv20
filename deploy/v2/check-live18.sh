#!/usr/bin/env bash
# Run as the deployment account, never as root. Only aggregate results are saved.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
exec 9>.phase2.lock
flock -n 9 || { echo 'Deployment sedang berlangsung'; exit 1; }
sudo -v
log=".release-18$(date -u +%Y%m%d%H%M%S).log"
audit(){
  echo "Pemeriksaan staging Fase 18 $(date -u +%FT%TZ)"
  python3 verify-isolation.py
  test "$(sudo -n docker inspect -f '{{.Config.Image}}' salesapp-unified)" = salesapp-unified:291618a
  sudo -n docker exec salesapp-unified node -e '
    const e=process.env, u=new URL(e.DATABASE_URL)
    if(e.NODE_ENV!=="production" || u.hostname!=="db" || u.pathname!=="/crm" ||
      e.SMTP_HOST!=="smtp.gmail.com" || e.SMTP_PORT!=="587" || !e.SMTP_USER || !e.SMTP_PASS) process.exit(1)'
  echo 'Konfigurasi aplikasi, database dan SMTP tersedia'
  python3 -B crm_ops.py preview
  echo 'Data staging saat ini'
  db(){ sudo -n docker compose -p salesapp-unified -f compose.yaml exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U crm -d crm; }
  db < check-ready17.sql
  db <<'SQL'
BEGIN READ ONLY;
SELECT 'Super Admin aktif',count(*) FROM users WHERE is_active AND role='SUPER_ADMIN';
SELECT 'Sesi aktif akun nonaktif',count(*) FROM sessions s JOIN users u ON u.id=s.user_id
 WHERE NOT u.is_active AND s.revoked_at IS NULL AND s.expires_at>now() AT TIME ZONE 'UTC';
SELECT 'Migrasi belum selesai',count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL;
SELECT 'Selisih pencatatan nilai kontrak',count(*) FROM contracts c JOIN opportunities o ON c.opportunity_id=o.id WHERE c.value<>o.total_value;
COMMIT;
SQL
  # Select the latest complete scheduled pair and the independent pre-release snapshot.
  pair=$(python3 -B - <<'PY'
from pathlib import Path
import re
def valid(f):
    return f.is_file() and not f.is_symlink() and f.stat().st_size>0
files=[p for p in Path('backups').glob('crm-*.dump') if re.fullmatch(r'crm-(monthly-\d{6}|\d{8}-\d{6})\.dump',p.name) and valid(p) and valid(p.with_suffix('.tgz'))]
if not files: raise SystemExit('Pasangan backup database dan foto belum ditemukan')
print(max(files,key=lambda p:p.stat().st_mtime))
PY
)
  echo "Backup terjadwal $pair"
  sudo -n cat -- "${pair%.dump}.tgz" | tar -tzf - >/dev/null
  echo 'Arsip foto dapat dibaca'
  sudo -n cat -- "$pair" | bash restore18.sh --sudo
  snap=backups/before-291618a-20261231-023722.dump
  test -f "$snap" && test ! -L "$snap" || exit 1
  echo "Backup sebelum rilis $snap"
  bash restore18.sh --sudo < "$snap"
  echo 'Pemeriksaan teknis selesai. Tinjau indikator data sebelum keputusan produksi.'
}
audit | tee "$log"
