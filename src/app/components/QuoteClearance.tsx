import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { quotationsRepository, type Quotation } from '@/services/quotationsRepository';
import { opportunitiesRepository } from '@/services/opportunitiesRepository';
import { Button } from './ui/button';

export function QuoteClearance({quote:q, editable, onChange}:{
  quote:Quotation; editable:boolean; onChange:(next:Quotation)=>void;
}) {
  const [busy,setBusy]=useState(false);
  const [choices,setChoices]=useState<{id:string;name:string}[]>([]);
  const [error,setError]=useState('');
  const approval=q.discountApproval;
  const canRequest=editable && q.status==='draft' && q.discountBlocked &&
    (approval?.status!=='PENDING'||q.approvalExpired);
  const canLink=editable && q.status==='draft' && !q.opportunityId && !approval;
  useEffect(()=>{
    if(!canLink) return;
    let active=true;
    opportunitiesRepository.getAll().then(r=>{
      if(!active)return;
      const matches=(r.data||[]).filter(o=>o.status==='open' &&
        [q.clientName,q.clientCompany].some(n=>n?.trim().toLowerCase()===o.clientName.trim().toLowerCase()));
      setChoices(matches);
      setError(!r.success?'Gagal memuat peluang.':!matches.length?'Belum ada peluang terbuka dengan nama klien yang sama. Periksa nama perusahaan.':'');
    });
    return ()=>{active=false};
  },[q,canLink]);
  if(!q.discountBlocked && !approval && !canLink) return null;
  const labels:Record<string,string>={PENDING:'Menunggu persetujuan',APPROVED:'Disetujui',REJECTED:'Ditolak',COUNTER_OFFER:'Penawaran balik'};
  const style='block w-full mt-1 border bg-white rounded-md p-2 text-gray-900';
  return <section className="space-y-2 rounded-lg border bg-slate-50 p-3 text-sm text-slate-800 break-words">
    {q.discountBlocked||approval ? <>
    <strong>Persetujuan diskon</strong>
    <p>Diskon tertinggi {q.peakDiscount}%</p>
    <p>{approval?.requestNumber} {q.approvalExpired?'Kedaluwarsa':approval?labels[approval.status]:'Belum diajukan'}</p>
    {approval?.conditions && <p>Syarat persetujuan — {approval.conditions}</p>}
    {q.discountBlocked && <p>Pengiriman dan PDF final terkunci hingga diskon disetujui.</p>}
    </> : <strong>Hubungkan peluang (opsional)</strong>}
    {(canRequest||canLink) && <form className="space-y-2" onSubmit={async e=>{
      e.preventDefault();
      const data=new FormData(e.currentTarget);
      setBusy(true);
      const r=!canRequest ? await quotationsRepository.update(q.id,{opportunityId:String(data.get('opportunityId'))})
        : await quotationsRepository.requestDiscount(q,Number(data.get('hpp')),String(data.get('reason')),String(data.get('opportunityId')||''));
      setBusy(false);
      if(!r.success||!r.data) return toast.error(r.error||'Gagal mengajukan diskon');
      onChange(r.data);
      toast.success(canRequest?'Pengajuan tersimpan di Discount Approval.':'Peluang terhubung.');
    }}>
      {!q.opportunityId && <label className="block">Peluang klien
        <select className={style} name="opportunityId" required defaultValue="">
          <option value="">Pilih peluang</option>
          {choices.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
        </select>{error}
      </label>}
      {canRequest && <><label className="block">HPP total (Rp)<input className={style} required type="number" min="0.01" step="0.01" name="hpp"/></label>
      <label className="block">Alasan diskon<input className={style} required name="reason"/></label></>}
      <Button type="submit" disabled={busy||(!q.opportunityId&&!choices.length)}>{canRequest?'Ajukan diskon':'Hubungkan peluang'}</Button>
    </form>}
    <Button variant="outline" disabled={busy} onClick={async()=>{
      setBusy(true);
      const r=await quotationsRepository.getById(q.id);
      setBusy(false);
      if(r.success&&r.data) onChange(r.data); else toast.error(r.error||'Gagal memperbarui data');
    }}>Perbarui status</Button>
  </section>;
}
