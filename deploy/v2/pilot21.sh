#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
sudo -v
exec 9>.phase2.lock
flock -n 9 || exit 1
python3 verify-isolation.py
test "$(sudo -n docker inspect -f '{{.Config.Image}}' salesapp-unified)" = 'salesapp-unified:291618a'
sudo -n docker exec salesapp-unified node -e 'const e=process.env;if(!e.SMTP_PASS||!e.SMTP_USER||e.SMTP_HOST!=="smtp.gmail.com"||new URL(e.DATABASE_URL).hostname!=="db")process.exit(1)'
if [[ ${1:-} != --status ]]; then
python3 - <<'PY'
import json,sys,subprocess
tty=sys.stderr
keyboard=open('/dev/tty','r')
def ask(label):
    print(label,end=' > ',file=tty,flush=True)
    answer=keyboard.readline().strip()
    if not answer: sys.exit('Batal. Data belum disimpan.')
    return answer
data={}
for key,label in [('manager','Nama Sales Manager'),('managerEmail','Email kantor manajer'),('sales','Nama sales'),('salesEmail','Email kantor sales'),('role','Peran sales (1 Executive, 2 Representative)'),('area','Nama wilayah baru'),('region','Region'),('period','Bulan target WIB (YYYY-MM)'),('target','Target individu dalam rupiah tanpa pemisah')]:
    data[key]=ask(label)
if data['role'] not in ('1','2') or not data['target'].isascii() or not data['target'].isdigit(): sys.exit('Periksa peran dan target.')
data['role']={'1':'SALES_EXECUTIVE','2':'SALES_REPRESENTATIVE'}[data['role']]
data['target']=int(data['target'])
regional=ask('Target wilayah dalam rupiah atau - bila belum ada')
if regional!='-':
    if not regional.isascii() or not regional.isdigit(): sys.exit('Periksa target wilayah.')
    data['areaTarget']=int(regional)
print('STAGING saja. Tinjau penugasan dan pastikan kedua email benar.',file=tty)
for key,value in data.items(): print(key,value,file=tty)
if ask('Ketik SIMPAN untuk membuat akun aktif, lainnya batal')!='SIMPAN': sys.exit('Batal.')
subprocess.run(['sudo','-v'],check=True)
cmd=['sudo','-n','docker','exec','-i','salesapp-unified','node','-e',open('pilot21.cjs').read()]
sys.exit(subprocess.run(cmd,input=json.dumps(data),text=True).returncode)
PY
echo 'Masing-masing peserta menggunakan Lupa Password di staging. Jangan bagikan OTP.'
fi
log=".release-21$(date -u +%Y%m%d%H%M%S).log"
sudo -n docker compose -p salesapp-unified -f compose.yaml exec -T db psql -XqAt -v ON_ERROR_STOP=1 -U crm -d crm <pilot20.sql | tee "$log"
