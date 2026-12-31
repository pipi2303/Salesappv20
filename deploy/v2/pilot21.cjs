// Runs inside the verified staging app. Personal data arrives only via stdin.
const { PrismaClient } = require('@prisma/client');
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = new PrismaClient();
class Invalid extends Error {}
function validate(x) {
  for (const k of ['manager','managerEmail','sales','salesEmail','area','region','period','role']) {
    if (typeof x[k] !== 'string' || !x[k].trim() || x[k].length>160 || /[\x00-\x1f]/.test(x[k])) throw new Invalid('Periksa kolom '+k);
    x[k]=x[k].trim();
  }
  for (const k of ['managerEmail','salesEmail']) {
    x[k]=x[k].toLowerCase();
    if (!/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(x[k])) throw new Invalid('Email tidak valid.');
  }
  if (x.managerEmail===x.salesEmail || !['SALES_EXECUTIVE','SALES_REPRESENTATIVE'].includes(x.role))
    throw new Invalid('Peran sales atau email tidak sesuai.');
  if (x.areaTarget!=null && (!Number.isSafeInteger(x.areaTarget) || x.areaTarget<1 || x.areaTarget>999999999999))
    throw new Invalid('Periksa target wilayah.');
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(x.period) || !Number.isSafeInteger(x.target) || x.target<1 || x.target>999999999999)
    throw new Invalid('Periksa periode dan target rupiah.');
}
async function main() {
  const x=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  validate(x);
  const hashes=await Promise.all([1,2].map(()=>bcrypt.hash(randomBytes(32).toString('hex'),12)));
  await db.$transaction(async tx=>{
    await tx.$executeRawUnsafe('LOCK TABLE users, employees, sales_reps, territories, performance_targets IN SHARE ROW EXCLUSIVE MODE');
    const emails=[x.managerEmail,x.salesEmail];
    if (await tx.user.count({where:{role:'SUPER_ADMIN',isActive:true}})<1) throw new Invalid('Super Admin aktif tidak ditemukan.');
    if (await tx.user.count({where:{email:{in:emails,mode:'insensitive'}}}) ||
        await tx.employee.count({where:{emailKantor:{in:emails,mode:'insensitive'}}}) ||
        await tx.salesRep.count({where:{email:{in:emails,mode:'insensitive'}}}) ||
        await tx.territory.count({where:{name:{equals:x.area,mode:'insensitive'}}}))
      throw new Invalid('Akun, karyawan, profil atau wilayah sudah ada. Tidak ada data yang ditimpa.');
    const manager=await tx.user.create({data:{name:x.manager,email:x.managerEmail,role:'SALES_MANAGER',passwordHash:hashes[0]}});
    const sales=await tx.user.create({data:{name:x.sales,email:x.salesEmail,role:x.role,managerId:manager.id,passwordHash:hashes[1]}});
    const title=x.role==='SALES_EXECUTIVE'?'Sales Executive':'Sales Representative';
    await tx.employee.createMany({data:[
      {namaLengkap:x.manager,emailKantor:manager.email,jabatan:'Sales Manager'},
      {namaLengkap:x.sales,emailKantor:sales.email,jabatan:title,namaAtasan:manager.name}
    ]});
    const rep=await tx.salesRep.create({data:{name:sales.name,email:sales.email,role:title}});
    const area=await tx.territory.create({data:{name:x.area,region:x.region,assignedUserId:sales.id,assignedTo:sales.email}});
    const period=new Date(x.period+'-01T00:00:00Z');
    const target=await tx.performanceTarget.create({data:{salesRepId:rep.id,period,target:x.target,actual:0}});
    const regional=x.areaTarget==null?null:await tx.performanceTarget.create({data:{territoryId:area.id,period,target:x.areaTarget,actual:0}});
    await tx.auditLogEntry.createMany({data:[manager,sales].map(u=>({
      action:'user.create',entityType:'User',entityId:u.id,
      afterJson:{source:'pilot21',role:u.role,managerId:u.managerId,...(u.id===sales.id?{territoryId:area.id,profileId:rep.id,targetId:target.id,regionalId:regional?.id??null}:{})}
    }))});
  },{timeout:15000});
  console.log(x.areaTarget==null?'Target wilayah belum diisi.':'Target wilayah tersimpan.');
  console.log('Pilot tersimpan. Dua akun, dua karyawan, satu profil sales, satu wilayah dan satu target individu.');
}
main().catch(e=>{ console.error(e instanceof Invalid?e.message:'Pendaftaran gagal. Periksa status sebelum mengulang.'); process.exitCode=1; }).finally(()=>db.$disconnect());
