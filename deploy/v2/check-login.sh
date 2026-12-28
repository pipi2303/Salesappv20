#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
sudo -v
query() { sudo docker compose exec -T db psql -XAt -v ON_ERROR_STOP=1 -U postgres -d crm -c "$1"; }
count=$(query 'SELECT count(*) FROM users')
echo "Jumlah akun: $count"
if [[ "$count" != 0 ]]; then
  query "SELECT 'Admin aktif: ' || count(*) FROM users WHERE is_active AND role='SUPER_ADMIN'"
  query "SELECT 'Login terakhir: ' || a.action || ' | ' || CASE WHEN u.id IS NULL THEN 'email tidak terdaftar' WHEN NOT u.is_active THEN 'akun nonaktif' WHEN a.action='login.failed' THEN 'password tidak cocok' ELSE 'berhasil' END || ' | ' || a.created_at FROM audit_log_entries a LEFT JOIN users u ON (CASE WHEN a.action='login.failed' THEN u.email=a.entity_id ELSE u.id=a.actor_id END) WHERE a.action IN ('login.failed','login') ORDER BY a.created_at DESC LIMIT 3"
  echo 'Tidak ada perubahan akun.'
  exit 0
fi
echo 'Belum ada pengguna. Buat admin pertama untuk CRM ini.'
if [[ -t 0 ]]; then
  read -rp 'Email admin pertama (Enter untuk melewati): ' email
  if [[ -n "$email" ]]; then
    read -rsp 'Password baru (minimal 8 karakter): ' pass1; echo
    read -rsp 'Ulangi password: ' pass2; echo
    [[ "$pass1" == "$pass2" && ${#pass1} -ge 8 ]] || { echo 'Password tidak cocok atau terlalu pendek'; exit 1; }
    printf '%s\n%s' "$email" "$pass1" | sudo docker compose exec -T app node -e '
      const db = new (require("@prisma/client").PrismaClient)();
      const [email,password] = require("fs").readFileSync(0,"utf8").split("\n");
      (async () => {
        if (await db.user.count()) return console.log("Akun sudah ada, tidak ada perubahan.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error("Email tidak valid");
        await db.user.create({data:{email:email.toLowerCase(),name:"Administrator",role:"SUPER_ADMIN",passwordHash:require("bcryptjs").hashSync(password,12)}});
        console.log("Admin berhasil dibuat");
      })().finally(()=>db.$disconnect())'
  fi
fi
