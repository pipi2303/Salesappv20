// Feed to node via stdin inside the verified staging app or local integration DB.
const {PrismaClient}=require('@prisma/client');
const {randomBytes}=require('node:crypto');
const bcrypt=require('bcryptjs');
const db=new PrismaClient();
const key='DEMO-U1';
// The cost stays fixed when the selling price changes.
const marginAfterDiscount=(margin,discount)=>Number((100*(margin-discount)/(100-discount)).toFixed(2));
const day=n=>new Date(Date.now()+n*86400000);
const period=new Date(new Date().toISOString().slice(0,7)+'-01T00:00:00Z');
const teams=[
 ['Lintang Aruna','Jakarta','DKI Jakarta',-6.20,106.82],
 ['Bayu Senja','Bandung','Jawa Barat',-6.91,107.61],
 ['Nara Pertiwi','Surabaya','Jawa Timur',-7.26,112.75]
];
const catalog=[
 ['Klinik Awan','SIM Klinik',48000000,'CLOUD','YEARLY',['Pendaftaran','Kasir']],
 ['Lab Terpadu','LIS',85000000,'ON_PREMISE','ONE_TIME',['Hematologi','Validasi']],
 ['Stok Medika','Farmasi',3500000,'HYBRID','MONTHLY',['Pembelian','Stok']],
 ['Pemindai Resep','Perangkat',1800000,'USB 2D'],
 ['Printer Gelang','Perangkat',4500000,'Termal 300 dpi'],
 ['Tablet Registrasi','Perangkat',6500000,'Layar 11 inci']
];
// Customer, PIC, SKU index, quantity, stage, sales region
const cases=[
 ['Klinik Telaga Jingga','Sita',0,1,'CLOSED_WON',0],
 ['Lab Bintang Rona','Fajar',1,1,'CLOSED_WON',1],
 ['Apotek Awan Nilam','Dita',3,10,'CLOSED_WON',2],
 ['RS Puspa Terang','Mira',4,8,'NEGOTIATION',0],
 ['Klinik Aksa Biru','Iwan',5,6,'PROPOSAL',1],
 ['Apotek Lembah Sari','Nadia',2,12,'NEGOTIATION',2],
 ['Klinik Padi Ungu','Tama',0,1,'PROSPECTING',1],
 ['Lab Mutiara Fajar','Arum',1,1,'CLOSED_LOST',0],
 ['Apotek Nusa Rona','Sari',3,5,'PROPOSAL',2]
];
async function run(t) {
  await t.$executeRaw`SELECT pg_advisory_xact_lock(7021129)`;
  if(await t.client.findFirst({where:{id:{startsWith:key+'-client-'}}}) ||
     await t.auditLogEntry.findFirst({where:{entityId:key,action:'demo.import'}})){
    console.log('DEMO-U1 sudah diimpor. Tidak ada duplikasi.');return;
  }
  const add=(model,id,data)=>t[model].create({data:{id:key+'-'+model+'-'+id,...data}});
  const regions=[];
  for (const [i,[name,city,region,gpsLat,gpsLng]] of teams.entries()) {
    const email='demo-u1-sales'+i+'@example.invalid', owner='[DEMO] '+name;
    const rep=await add('salesRep',i,{name:owner,email,role:'Sales Representative'});
    // Distinct User and SalesRep IDs exercise real account mapping. No usable login.
    const u=await add('user',i,{name:owner,email,role:'SALES_REPRESENTATIVE',isActive:false,passwordHash:bcrypt.hashSync(randomBytes(32).toString('hex'),12)});
    await add('employee',i,{namaLengkap:owner,divisi:'Sales',jabatan:'Sales Representative',emailKantor:email,statusKaryawan:'Aktif'});
    const area=await add('territory',i,{name:'[DEMO] '+city,region,assignedTo:owner,coverage:70+i*8});
    const dist=await add('distributor',i,{code:key+'-D'+i,name:'[DEMO] Mitra '+city,address:city,gpsLat,gpsLng,salesRepId:u.id,status:'APPROVED'});
    const store=await add('store',i,{code:key+'-S'+i,name:'[DEMO] Gerai '+city,address:city,gpsLat,gpsLng,distributorId:dist.id,salesRepId:u.id,status:'APPROVED'});
    const actual=cases.filter(c=>c[5]===i&&c[4]==='CLOSED_WON').reduce((s,c)=>s+catalog[c[2]][2]*c[3],0);
    for(const [kind,ref] of [['rep',{salesRepId:rep.id}],['area',{territoryId:area.id}]])
      await add('performanceTarget',kind+i,{...ref,period,target:100000000,actual,forecast:actual+10000000});
    await add('commissionRecord',i,{salesRepId:rep.id,period,baseCommission:actual*.02,bonuses:0,totalCommission:actual*.02,deals:1,status:i===0?'APPROVED':'PENDING'});
    regions.push({owner,ownerId:u.id,territoryId:area.id,city,storeId:store.id,distributorId:dist.id});
  }
  const products=[];
  for(const [i,[label,category,price,spec,billingCycle,modules]] of catalog.entries()){
    const sold=cases.filter(c=>c[2]===i&&c[4]==='CLOSED_WON').reduce((n,c)=>n+c[3],0);
    products.push(await add('product',i,{sku:key+'-P'+i,name:'[DEMO] '+label,category,description:label+' untuk fasilitas kesehatan',price,stock:50-sold,sold,features:modules||[spec],
      ...(modules?{productType:'SOFTWARE',softwareAttrs:{create:{licenseTier:'Pro',deploymentType:spec,billingCycle,seatLimit:25,modules}}}:
      {productType:'PHYSICAL',physicalAttrs:{create:{unitOfMeasure:'unit',specification:spec}}})}));
  }
  for(const [i,[label,pic,sku,quantity,stage,r]] of cases.entries()){
    const {owner,ownerId,territoryId,city,storeId,distributorId}=regions[r];
    const product=products[sku], company='[DEMO] '+label, email='demo-u1-customer'+i+'@example.invalid';
    const unitPrice=Number(product.price),value=unitPrice*quantity, won=stage==='CLOSED_WON',lost=stage==='CLOSED_LOST',closed=won||lost;
    const status=won?'WON':lost?'LOST':'OPEN',salesFlow=sku>=3?'RETAIL':'PROJECT';
    const client=await add('client',i,{idCustomer:key+'-C'+i,namaEntitas:company,kategoriClient:label.split(' ')[0],owner,alamatLengkap:city,emailResmi:email,namaPic:pic,jabatanPic:'Kepala Operasional',status:'APPROVED',salesFlow,...(sku>=3?{storeId,distributorId}:{})});
    const clientId=client.id;
    const contact=await add('clientContact',i,{clientId,nama:pic,jabatan:'Kepala Operasional',email,influenceRole:'DECISION_MAKER'});
    await add('clientContact','tech'+i,{clientId,nama:'Tim TI '+city,jabatan:'Koordinator TI',reportsToId:contact.id,influenceRole:'TECHNICAL_ADVISOR'});
    await t.clientIntelligence.create({data:{clientId,profilBisnis:label+' di '+city,proyekBerjalan:product.name,sumberInformasi:'Simulasi internal'}});
    const source=['Referral','Website','Pameran'][i%3];
    const lead=await add('lead',i,{name:pic,company,email,source,value,territoryId,assignedTo:owner,status:closed?status:stage==='PROSPECTING'?'QUALIFIED':stage,createdAt:day(-24),lastContact:day(-2)});
    const title=company+' • '+product.name;
    const opp=await add('opportunity',i,{name:title,leadId:lead.id,clientId,clientName:company,contactPerson:pic,email,ownerId,ownerName:owner,territoryId,salesFlow,source,stage,status,totalValue:value,
      probability:won?100:lost?0:stage==='NEGOTIATION'?80:stage==='PROPOSAL'?50:20,createdAt:day(-20),createdDate:day(-20),closeDate:closed?day(0):day(12+i),actualCloseDate:closed?day(0):null,lossReason:lost?'Anggaran ditunda':null,nextFollowUpDate:closed?null:day(i%3)});
    const opportunityId=opp.id,line={productId:product.id,productName:product.name,quantity,unitPrice};
    await add('opportunityProduct',i,{...line,opportunityId,totalPrice:value});
    await add('opportunityActivity',i,{opportunityId,contactId:contact.id,type:'meeting',description:'Tinjauan kebutuhan '+product.name,createdBy:ownerId,createdAt:day(-10)});
    await add('clientCommunication',i,{clientId,contactId:contact.id,type:'MEETING',title,description:'Evaluasi '+quantity+' unit atau periode penagihan bersama '+pic,occurredAt:day(-10),createdById:ownerId});
    if(stage!=='PROSPECTING'){
      const q=await add('quotation',i,{quoteNumber:key+'-Q'+i,clientId,clientName:company,clientCompany:company,clientEmail:email,opportunityId,subtotal:value,totalAmount:value,validUntil:day(14),status:won?'APPROVED':lost?'REJECTED':'SENT',createdById:ownerId,createdAt:day(-7)});
      await add('quotationItem',i,{...line,quotationId:q.id,lineTotal:value});
    }
    if(won) await add('contract',i,{contractNumber:key+'-K'+i,clientId,clientName:company,company,opportunityId,product:product.name,value,startDate:day(0),endDate:day(365),signedBy:pic,salesPerson:owner,status:'ACTIVE'});
    if(stage==='NEGOTIATION'){
      const req=await add('discountApprovalRequest',i,{requestNumber:key+'-DISC'+i,clientName:company,opportunityId,productName:product.name,originalPrice:value,discountPercent:5,discountAmount:value*.05,finalPrice:value*.95,requestedById:ownerId,requestedByName:owner,reason:'Komitmen pembelian volume',originalMargin:30,proposedMargin:marginAfterDiscount(30,5),region:city,validUntil:day(7),currentApprover:'Sales Manager'});
      await add('discountApprovalStep',i,{requestId:req.id,level:1,approverName:'Manajer Demo',approverRole:'Sales Manager'});
    }
    if(!closed) await add('demo',i,{title,leadName:pic,company,clientName:company,date:day(1+i%3),time:'10:00',presenter:owner,product:product.name,attendees:[],resources:[]});
    await add('task',i,{title:(sku>=3?'Kunjungan ':'Telepon ')+company,type:sku>=3?'VISIT':'CALL',priority:closed?'LOW':'HIGH',status:closed?'COMPLETED':'TODO',assignedTo:owner,ownerId,opportunityId,storeId:sku>=3?storeId:null,dueDate:day(closed?-1:0),completedDate:closed?day(-1):null});
  }
  await t.auditLogEntry.create({data:{entityId:key,entityType:'Dataset',action:'demo.import'}});
  console.log('DEMO-U1: 6 SKU, 9 klien, 9 lead, 9 peluang, 8 penawaran, 3 kontrak, 2 diskon, 5 demo, 9 tugas.');
}
const url=new URL(process.env.DATABASE_URL);
if(!((process.env.DEMO_TARGET==='local' && url.hostname==='127.0.0.1') ||
    (process.env.DEMO_TARGET==='salesapp-unified' && url.hostname==='db' && url.pathname==='/crm')))
  throw Error('Gunakan runner staging atau QA lokal.');
async function alignDemo(t) {
  const account=await t.user.findFirst({where:{role:'SUPER_ADMIN',isActive:true},orderBy:{createdAt:'asc'},select:{id:true}});
  if(account)await t.workspaceItem.createMany({skipDuplicates:true,data:[
    {kind:'report',name:'Peluang penjualan alat kesehatan',topic:'opportunities'},
    {kind:'template',name:'Undangan demo Klinik Awan',content:'Mohon konfirmasi jadwal demo pendaftaran pasien dan kasir Klinik Awan.'},
    {kind:'draft',name:'Evaluasi Lab Bintang Rona',content:'Berikut agenda evaluasi Lab Terpadu untuk alur hematologi dan validasi hasil.'},
    {kind:'campaign',name:'Pelatihan Stok Medika',destination:'Apotek pengguna Stok Medika',content:'Sesi pelatihan mencakup pembelian dan pencatatan stok.'},
    {kind:'webhook',name:'Pembaruan panduan produk',topic:'knowledge.',destination:'https://crm.example.invalid/knowledge'}
  ].map((row,i)=>({...row,id:key+'-workspace-'+i,name:'[DEMO] '+row.name,ownerId:account.id}))});

  const articles=[
    ['Panduan Klinik Awan','Produk','document','Mulai demo Klinik Telaga Jingga dari pendaftaran pasien fiktif, lanjut ke kasir, lalu konfirmasi jumlah pengguna.'],
    ['Sales Playbook Klinik','Sales','document','Tanyakan jumlah cabang, cara penagihan, dan jadwal implementasi. Catat kebutuhan sebagai peluang sebelum menyusun penawaran.'],
    ['Menangani keberatan harga','Training','video','Materi latihan. Bandingkan biaya langganan dan implementasi sekali bayar untuk Lab Bintang Rona.'],
    ['Perbandingan LIS','Produk','document','Periksa dukungan hematologi dan validasi hasil saat mengevaluasi Lab Terpadu.'],
    ['Demo Best Practices','Training','video','Panduan rekaman simulasi demo Stok Medika. Tampilkan pembelian, stok dan laporan bulanan menggunakan data fiktif.'],
    ['FAQ diskon pelanggan','FAQ','faq','Diskon 15% pada contoh penawaran memerlukan persetujuan Sales Manager sebelum dikirim.']
  ];
  await t.knowledgeArticle.createMany({skipDuplicates:true,data:articles.map(([title,category,type,content],i)=>({
    id:key+'-kb-'+i,title:'[DEMO] '+title,category,type,content
  }))});
  if(await t.task.findUnique({where:{id:key+'-task-field'}}) ||
     await t.auditLogEntry.findFirst({where:{entityId:key,action:'demo.align'}})) return;
  for(const i of [3,5]){
    const id=key+'-discountApprovalRequest-'+i;
    const req=await t.discountApprovalRequest.findUnique({where:{id},include:{steps:true}});
    if(!req || req.status!=='PENDING' || Number(req.discountPercent)!==5 || req.approvalLevel!==1 ||
        req.steps.length!==1 || req.steps[0].action!=='PENDING' || req.steps[0].id!==key+'-discountApprovalStep-'+i) continue;
    const amount=Number(req.originalPrice)*0.15;
    await t.discountApprovalRequest.update({where:{id,updatedAt:req.updatedAt},data:{
      discountPercent:15,discountAmount:amount,finalPrice:Number(req.originalPrice)-amount,
      proposedMargin:marginAfterDiscount(Number(req.originalMargin),15),approvalLevel:2,steps:{
        update:{where:{id:req.steps[0].id},data:{action:'APPROVED',approverRole:'Sales Executive',approverName:req.requestedByName,decidedAt:req.requestedDate}},
        create:{level:2,approverRole:'Sales Manager',approverName:''}
      }
    }});
  }
  await t.employee.updateMany({where:{id:{in:teams.map((_,i)=>key+'-employee-'+i)},divisi:'Sales'},data:{divisi:'Sales & Marketing'}});
  const admin=await t.user.findFirst({where:{role:'SUPER_ADMIN',isActive:true},orderBy:{createdAt:'asc'},select:{id:true,name:true}});
  if(admin) await t.task.create({data:{id:key+'-task-field',title:'[DEMO] Cek lokasi Gerai Jakarta',type:'VISIT',
    dueDate:day(0),ownerId:admin.id,assignedTo:admin.name,storeId:key+'-store-0',opportunityId:key+'-opportunity-3'}});
  await t.auditLogEntry.create({data:{entityId:key,entityType:'Dataset',action:'demo.align'}});
  console.log('DEMO-U1: diskon 15% level 2, divisi Sales & Marketing dan kunjungan admin.');
}
db.$transaction(async t=>{await run(t);await alignDemo(t)},{timeout:30000}).catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.$disconnect());
