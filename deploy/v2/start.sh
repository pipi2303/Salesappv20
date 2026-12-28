#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
sudo -v
if [[ ! -f .env ]]; then
  admin=$(openssl rand -hex 32)
  pass=$(openssl rand -hex 32)
  (set -C; printf 'PG_ADMIN=%s\nCRM_PASSWORD=%s\n' "$admin" "$pass" >.env)
fi
mkdir -p backups
docker compose config --quiet
sudo docker compose up --build -d --wait --wait-timeout 180
sudo docker compose exec -T db psql -U postgres -d crm -c 'SELECT count(*) AS migrations FROM _prisma_migrations WHERE finished_at IS NOT NULL;'
curl -fsS -o /dev/null -w 'CRM HTTP %{http_code}\n' "http://$(sudo docker compose port app 3000)/"
if [[ -t 0 ]]; then
  read -rp 'Email admin pertama (Enter untuk melewati): ' email
  if [[ -n "$email" ]]; then
    IFS= read -rsp 'Password baru (minimal 8 karakter): ' pass1; echo
    IFS= read -rsp 'Ulangi password: ' pass2; echo
    [[ "$pass1" == "$pass2" && ${#pass1} -ge 8 ]] || { echo 'Password tidak cocok atau terlalu pendek'; exit 1; }
    sudo -v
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
