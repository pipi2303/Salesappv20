#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sudo -v
python3 verify-isolation.py
sudo -n docker compose -p salesapp-unified -f compose.yaml exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U crm -d crm <<'SQL'
BEGIN READ ONLY;
SELECT 'Akun aktif',role,count(*) FROM users WHERE is_active GROUP BY role ORDER BY role;
SELECT 'Akun nonaktif',count(*) FROM users WHERE NOT is_active;
SELECT 'Karyawan',count(*) FROM employees;
SELECT 'Profil sales',count(*) FROM sales_reps;
SELECT 'Wilayah',count(*) FROM territories;
SELECT 'Wilayah tanpa PIC aktif',count(*) FROM territories t WHERE NOT EXISTS
  (SELECT FROM users u WHERE u.is_active AND u.id=t.assigned_user_id);
SELECT 'Akun sales aktif tanpa profil komisi',count(*) FROM users u WHERE u.is_active
  AND u.role IN ('SALES_EXECUTIVE','SALES_REPRESENTATIVE')
  AND NOT EXISTS (SELECT FROM sales_reps r WHERE r.email=u.email);
SELECT 'Profil sales tanpa akun aktif',count(*) FROM sales_reps r WHERE NOT EXISTS
  (SELECT FROM users u WHERE u.is_active AND u.email=r.email);
SELECT 'Profil sales tanpa data karyawan',count(*) FROM sales_reps r WHERE NOT EXISTS
  (SELECT FROM employees e WHERE lower(trim(e.email_kantor))=lower(trim(r.email)));
COMMIT;
SQL
