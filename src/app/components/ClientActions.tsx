import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import type { Client } from '@/types/client';
import { tasksRepository } from '@/services/tasksRepository';
import { demosRepository } from '@/services/demosRepository';
import { quotationsRepository } from '@/services/quotationsRepository';
import { defaultQuote, expiry, usePreference } from './SalesControls';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Calendar, Clipboard, Phone, FileText } from 'lucide-react';

export function ClientActions({ client }: { client: Client }) {
  const { user } = useAuth();
  const pref = usePreference('quotes', defaultQuote);
  const [action, setAction] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const company = client.nama_entitas;
  const contact = client.nama_pic || company;
  const proposal = action === 'Generate Proposal';
  const demo = action === 'Book Demo';
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        [company, client.nama_pic, client.email_resmi, client.nomor_telepon].filter(Boolean).join('\n'),
      );
      setStatus('Kontak disalin.');
    } catch {
      setStatus('Tidak dapat menyalin. Periksa izin clipboard browser.');
    }
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = new FormData(e.currentTarget);
    const product = String(fields.get('product') || '').trim();
    const when = String(fields.get('when') || '');
    const date = new Date(when);
    const amount = Number(fields.get('amount'));
    if (!proposal && !(date.getTime() > Date.now())) return setStatus('Pilih jadwal yang akan datang.');
    if ((proposal || demo) && !product) return setStatus('Nama produk wajib diisi.');
    if (proposal && (!Number.isSafeInteger(amount) || amount <= 0))
      return setStatus('Masukkan harga yang valid.');
    setBusy(true);
    setStatus('');
    try {
      if (proposal) {
        const r = await quotationsRepository.create({
          clientId: client.id,
          clientCompany: company,
          clientName: contact,
          clientEmail: client.email_resmi || null,
          quoteNumber: pref.saved.prefix + '-' + Date.now(),
          validUntil: expiry(pref.saved.days),
          status: 'draft',
          items: [{ productName: product, quantity: 1, unitPrice: amount }],
        });
        if (!r.success || !r.data) throw Error(r.error || 'Gagal membuat penawaran.');
        setStatus('Draf ' + r.data.quoteNumber + ' tersimpan di Quotation Management.');
      } else if (demo) {
        const r = await demosRepository.create({
          title: 'Demo ' + product + ' – ' + company,
          date,
          time: when.slice(11, 16),
          leadName: contact,
          company,
          clientName: contact,
          product,
          presenter: user?.name || '',
          duration: 60,
          status: 'scheduled',
        });
        if (!r.success) throw Error(r.error || 'Gagal menyimpan demo.');
        setStatus('Demo tersimpan untuk ' + company + '.');
      } else {
        const r = await tasksRepository.create({
          title: 'Follow-up – ' + company,
          description: String(fields.get('note') || ''),
          assignedTo: user?.name || '',
          dueDate: date.toISOString(),
          type: 'call',
          relatedTo: company,
        });
        if (!r.success) throw Error(r.error || 'Gagal menyimpan tugas.');
        setStatus('Tindak lanjut tersimpan di Task Management.');
      }
      setAction('');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Gagal menyimpan.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {(
        [
          ['Schedule Follow-up', Phone],
          ['Book Demo', Calendar],
          ['Generate Proposal', FileText],
          ['Copy Data', Clipboard],
        ] as const
      ).map(([label, Icon]) => (
        <Button
          key={label}
          variant="outline"
          className="h-16 justify-start gap-2"
          disabled={busy}
          onClick={() => {
            if (label === 'Copy Data') return copy();
            setAction(label);
            setStatus('');
          }}
        >
          <Icon size={18} />
          {label}
        </Button>
      ))}
      {action && (
        <form
          key={action}
          onSubmit={submit}
          className="col-span-full space-y-3 rounded-xl bg-white p-4 border"
        >
          <strong>
            {action} · {company}
          </strong>
          {!proposal && (
            <label className="block">
              Jadwal lokal{demo ? ' · 60 menit' : ''}
              <Input name="when" required type="datetime-local" />
            </label>
          )}
          {demo || proposal ? (
            <label className="block">
              Produk atau layanan
              <Input required name="product" defaultValue={client.paket_aktif || ''} />
            </label>
          ) : (
            <label className="block">
              Catatan
              <Input name="note" />
            </label>
          )}
          {proposal && (
            <label className="block">
              Harga untuk 1 unit (Rp)
              <Input required name="amount" min="1" max="999999999999" type="number" />
            </label>
          )}
          <div className="flex gap-3">
            <Button type="submit" disabled={busy || (proposal && !pref.ready)}>
              {proposal ? 'Simpan draf' : 'Simpan jadwal'}
            </Button>
            <Button variant="outline" type="button" disabled={busy} onClick={() => setAction('')}>
              Batal
            </Button>
          </div>
        </form>
      )}
      <p role="status" className="col-span-full text-sm">
        {status || (proposal ? pref.message : '')}
      </p>
    </>
  );
}
