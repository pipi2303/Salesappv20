#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
sudo -v
app_node() { sudo -n docker compose exec -T app node -e "$1"; }
app_node '
const db = new (require("@prisma/client").PrismaClient)();
(async () => {
  const users = await db.user.findMany({select:{email:true,role:true,isActive:true},orderBy:{email:"asc"}});
  if (!users.length) console.log("Belum ada akun. Gunakan check-login.sh untuk membuat admin pertama.");
  else console.table(users);
  if (!users.some(u=>u.isActive)) process.exitCode=2;
})().catch(()=>{console.error("Gagal membaca akun.");process.exitCode=1}).finally(()=>db.$disconnect())'
IFS= read -rp 'Email akun aktif yang akan direset: ' email
[[ -n "$email" ]] || exit 1
IFS= read -rsp 'Password baru CRM: ' pass1; echo
IFS= read -rsp 'Ulangi password baru: ' pass2; echo
[[ "$pass1" == "$pass2" ]] || { echo 'Password tidak sama. Tidak ada perubahan.'; exit 1; }
sudo -v
printf '%s\n%s' "$email" "$pass1" | app_node '
const db = new (require("@prisma/client").PrismaClient)();
const bcrypt = require("bcryptjs");
const [raw,pw] = require("fs").readFileSync(0,"utf8").split("\n");
const email=raw.trim().toLowerCase();
(async () => {
  if (pw.length<8 || Buffer.byteLength(pw)>72) {
    console.error("Password minimal 8 karakter, maksimal 72 byte.");process.exitCode=1;return;
  }
  const u=await db.user.findUnique({where:{email},select:{id:true,isActive:true,updatedAt:true}});
  if (!u?.isActive) { console.error("Akun tidak ditemukan atau nonaktif.");process.exitCode=1;return; }
  const passwordHash=await bcrypt.hash(pw,12);
  const n=await db.$transaction(async tx=>{
    const saved=await tx.user.update({where:{id:u.id,email,isActive:true,updatedAt:u.updatedAt},data:{passwordHash},select:{passwordHash:true}});
    if (!await bcrypt.compare(pw,saved.passwordHash)) throw Error();
    const sessions=await tx.session.updateMany({where:{userId:u.id,revokedAt:null},data:{revokedAt:new Date()}});
    await tx.auditLogEntry.create({data:{action:"password.reset.cli",entityType:"User",entityId:u.id}});
    return sessions.count;
  });
  console.log("Password berhasil direset dan diverifikasi. Sesi dicabut:",n);
})().catch(()=>{console.error("Reset gagal. Periksa koneksi dan status akun.");process.exitCode=1}).finally(()=>db.$disconnect())'
