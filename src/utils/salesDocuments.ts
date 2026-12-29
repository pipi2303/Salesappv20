import type { Contract } from '@/app/data/dummyData';
import type { Quotation } from '@/services/quotationsRepository';
import { formatCurrencyFull as money, getEffectiveContractStatus } from './formatters';
import { brand } from '@/app/config/business';
import { toast } from 'sonner';

export function confirmMarkedSent(number: string) {
  return window.confirm(`Penawaran ${number} sudah Anda kirim ke pelanggan? Tindakan ini hanya mencatat status dan tidak mengirim email.`);
}

async function download(title: string, filename: string, rows: string[][], note: string) {
  try {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF();
    doc.setTextColor(1, 62, 55).setFontSize(11).text(brand, 15, 19);
    doc.setFontSize(20).text(title, 15, 32);
    doc.setFontSize(10).setTextColor(70).text(note, 15, 41);
    autoTable(doc, {
      startY: 49, margin: { left: 15, right: 15 },
      head: [['Keterangan', 'Rincian']], body: rows,
      headStyles: { fillColor: [1, 62, 55] },
      columnStyles: { 0: { cellWidth: 54, fontStyle: 'bold' } },
      styles: { cellPadding: 3, overflow: 'linebreak' },
    });
    await doc.save(filename.replace(/[^a-zA-Z0-9._-]/g, '-') + '.pdf', { returnPromise: true });
  } catch {
    toast.error('PDF gagal dibuat. Silakan coba lagi.');
  }
}

export function downloadContract(c: Contract) {
  return download('Ringkasan kontrak', 'Ringkasan-' + c.contractNumber, [
    ['Nomor kontrak', c.contractNumber], ['Perusahaan', c.company], ['Klien', c.clientName],
    ['Produk', c.product], ['Nilai kontrak', money(c.value)],
    ['Mulai', c.startDate.toLocaleDateString('id-ID')], ['Berakhir', c.endDate.toLocaleDateString('id-ID')],
    ['Status', getEffectiveContractStatus(c.status, c.endDate)], ['Sales', c.salesPerson || '-'],
    ['Penanda tangan', c.signedBy || '-'],
  ], 'Ringkasan data CRM ini tidak menggantikan dokumen asli yang ditandatangani.');
}

export function downloadQuotation(q: Quotation) {
  return download('Penawaran', q.quoteNumber, [
    ['Nomor penawaran', q.quoteNumber], ['Klien', q.clientName], ['Perusahaan', q.clientCompany || '-'],
    ['Berlaku hingga', q.validUntil?.toLocaleDateString('id-ID') || '-'],
    ...q.items.map((i, index) => [`Produk ${index + 1}`, `${i.productName}\n${i.quantity} x ${money(i.unitPrice)} | Diskon ${i.discountPercent}% | ${money(i.lineTotal)}`]),
    ['Subtotal', money(q.subtotal)], ['Diskon tambahan', q.additionalDiscountPercent + '%'],
    ['Total', money(q.totalAmount)],
  ], 'Harga dalam rupiah. Total sudah memperhitungkan diskon.');
}

export function downloadSalesSummary(stats: ReturnType<typeof import('./salesTotals').salesTotals> & {
  totalLeads: number; totalContracts: number;
}) {
  return download('Ringkasan penjualan', 'Ringkasan-penjualan', [
    ['Pendapatan', money(stats.totalRevenue)],
    ['Peluang terbuka', money(stats.pipelineValue)],
    ['Proposal', money(stats.upside)],
    ['Negosiasi', money(stats.strongUpside)],
    ['Proyeksi', money(stats.forecast)],
    ['Jumlah lead', String(stats.totalLeads)],
    ['Kontrak aktif', String(stats.totalContracts)],
    ['Rata-rata transaksi', money(stats.avgDealSize)],
  ], 'Semua periode | Data CRM tanpa grafik simulasi | ' + new Date().toLocaleDateString('id-ID', {timeZone:'Asia/Jakarta'}));
}
