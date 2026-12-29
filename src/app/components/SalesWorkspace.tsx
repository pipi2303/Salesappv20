import { useState, useEffect } from 'react';
import { Plus, Search, FileBarChart, Mail, Plug, RefreshCw, Download, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';
import { useAuth } from '@/app/contexts/AuthContext';
import { apiFetch } from '@/services/apiClient';

const sections = {
  reports: {
    title: 'Custom Report Builder',
    icon: FileBarChart,
    kind: 'report',
    tabs: ['Semua', 'Terjadwal', 'Hasil'],
    note: 'Ringkasan status seluruh data CRM. Buka Detail untuk melihat riwayat dan mengunduh CSV. Jadwal berjalan pukul 08.00 WIB.',
  },
  mail: {
    title: 'Email Communication Hub',
    icon: Mail,
    kind: 'draft',
    tabs: ['Draf', 'Riwayat', 'Template', 'Kampanye', 'Statistik'],
    note: 'Draf dan riwayat pribadi. Kampanye disimpan sebagai rencana. Pengiriman dilakukan satu per satu melalui SMTP.',
  },
  hooks: {
    title: 'Integration Hub',
    icon: Plug,
    kind: 'webhook',
    tabs: ['Webhook', 'Pratinjau', 'Konfigurasi'],
    note: 'Pratinjau lokal berisi maksimal 10 peristiwa terbaru. Pengiriman memerlukan persetujuan pada detail pratinjau.',
  },
} as const;
const kinds = {
  draft: 'Draf',
  template: 'Template',
  campaign: 'Kampanye',
  webhook: 'Webhook',
  report: 'Laporan',
};
type Kind = keyof typeof kinds;
type Form = {
  id?: string;
  name: string;
  kind: Kind;
  topic: string;
  frequency: string;
  content: string;
  destination: string;
};
type Row = Form & {
  id: string;
  updatedAt: string;
  status: string;
  lastRun: string | null;
  nextRun: string | null;
  result: Record<string, string | number | null>[] | null;
};
const topics: Record<string, string> = {
  leads: 'Lead',
  opportunities: 'Peluang',
  tasks: 'Tugas',
  'knowledge.': 'Knowledge Base',
  'client.discount_approval.': 'Persetujuan diskon',
  'workspace.report': 'Pembuatan laporan',
};
const frequencies: Record<string, string> = {
  manual: 'Manual',
  daily: 'Setiap hari',
  weekly: 'Setiap Senin',
  monthly: 'Tanggal 1 setiap bulan',
};
const states: Record<string, string> = {
  sent: 'Diterima SMTP',
  sending: 'Sedang dikirim',
  unconfirmed: 'Belum terkonfirmasi',
};
const date = (s: string) =>
  new Date(s).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) +
  ' WIB';
const base = '/api/workspace';
function form(kind: Kind): Form {
  return {
    kind,
    name: '',
    topic: kind === 'report' ? 'opportunities' : kind === 'webhook' ? 'knowledge.' : '',
    frequency: 'manual',
    destination: '',
    content: '',
  };
}
function download(row: Row) {
  const csv = row.kind === 'report';
  const body = csv
    ? [
        'Status,Jumlah,Nilai IDR',
        ...(row.result || []).map((r) => [r.status, r.count, r.value].join(',')),
      ].join('\r\n')
    : JSON.stringify(row.result, null, 2);
  const a = document.createElement('a');
  a.download = row.name + (csv ? '.csv' : '.json');
  a.href = URL.createObjectURL(
    new Blob([body], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
type Snapshot = {
  id: string;
  name: string;
  source: string;
  topic: string;
  createdAt: string;
  result: Row['result'];
};
function ReportHistory({ item }: { item: Row }) {
  const [runs, setRuns] = useState<Snapshot[]>([]);
  const [status, setStatus] = useState('Memuat riwayat…');
  useEffect(() => {
    let active = true;
    apiFetch<{ runs: Snapshot[] }>(base + '/' + item.id + '?scope=history').then((r) => {
      if (!active) return;
      if (!r.data || !r.success) {
        setStatus(r.error || 'Riwayat tidak tersedia');
        return;
      }
      setRuns(r.data.runs);
      setStatus(r.data.runs.length ? '' : 'Belum ada riwayat.');
    });
    return () => {
      active = false;
    };
  }, [item.id, item.updatedAt]);
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">Riwayat laporan · {runs.length}</summary>
      {status ? (
        <p role="status">{status}</p>
      ) : (
        <div className="mt-2 max-h-56 overflow-y-auto">
          {runs.map((run) => (
            <div key={run.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm">
              <div className="min-w-0 break-words">
                <p>
                  {run.name} · {topics[run.topic]}
                </p>
                <p className="text-xs text-gray-600">
                  {date(run.createdAt)} ·{' '}
                  {run.source === 'scheduled'
                    ? 'Terjadwal'
                    : run.source === 'manual'
                      ? 'Manual'
                      : 'Hasil sebelumnya'}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download({
                    ...item,
                    name: run.name + '-' + run.createdAt.replace(/[:.]/g, '-'),
                    result: run.result,
                  })
                }
              >
                CSV
              </Button>
            </div>
          ))}
          {runs.length === 30 && <p>Menampilkan 30 hasil terbaru.</p>}
        </div>
      )}
    </details>
  );
}
export function SalesWorkspace({ scope }: { scope: keyof typeof sections }) {
  const { user } = useAuth();
  const config = sections[scope],
    Icon = config.icon;
  const allowed = scope !== 'hooks' || user?.role === 'Super Admin';
  const [tab, setTab] = useState<string>(config.tabs[0]);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Row[]>([]);
  const [hookUrl, setHookUrl] = useState<string>();
  const [smtp, setSmtp] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Form | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    setLoading(true);
    setError('');
    apiFetch<{ items: Row[]; smtp: boolean; hookUrl?: string }>(base + '?scope=' + scope).then((r) => {
      if (!active) return;
      setLoading(false);
      if (!r.success || !r.data) {
        setItems([]);
        setError(r.error || 'Gagal memuat data');
        return;
      }
      setItems(r.data.items);
      setSmtp(r.data.smtp);
      setHookUrl(r.data.hookUrl);
    });
    return () => {
      active = false;
    };
  }, [scope, revision, allowed, user?.id]);
  if (!allowed)
    return (
      <div className="p-6">
        <h1 className="text-xl font-bold">Integration Hub</h1>
        <p>Pengaturan webhook hanya tersedia untuk Super Admin.</p>
      </div>
    );
  function changeTab(value: string) {
    setTab(value);
    setQuery('');
  }
  const kind = tab === 'Template' ? 'template' : tab === 'Kampanye' ? 'campaign' : config.kind;
  const filtered = items.filter((i) => {
    if (
      ![i.name, i.destination, topics[i.topic] || '']
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
      return false;
    if (scope === 'reports')
      return tab === 'Semua' || (tab === 'Terjadwal' ? i.frequency !== 'manual' : !!i.lastRun);
    if (scope === 'hooks') return tab !== 'Pratinjau' || !!i.lastRun;
    return tab === 'Riwayat' ? i.status !== 'draft' : i.status === 'draft' && i.kind === kind;
  });
  async function mutate(method: string, id?: string, payload?: object) {
    if (busy) return;
    setBusy(true);
    const r = await apiFetch<Row>(base + (id ? '/' + id : ''), { method, body: JSON.stringify(payload) });
    setBusy(false);
    if (!r.success || !r.data) {
      toast.error(r.error || 'Gagal menyimpan');
      if (method === 'PATCH') setRevision((v) => v + 1);
      return;
    }
    setEdit(null);
    setDetail(null);
    if (method === 'DELETE') {
      setItems((old) => old.filter((i) => i.id !== id));
      toast.success('Data dihapus');
      return;
    }
    const data = r.data;
    setItems((old) => [data, ...old.filter((i) => i.id !== data.id)]);
    changeTab(scope === 'mail' ? (data.status === 'draft' ? kinds[data.kind] : 'Riwayat') : config.tabs[0]);
    if (payload && 'action' in payload && payload.action === 'deliver') {
      toast.success('Endpoint menerima webhook.');
      return;
    }
    if (method === 'PATCH') setDetail(data);
    toast.success(
      method === 'PATCH'
        ? data.status === 'sent'
          ? 'Pesan diterima SMTP'
          : 'Hasil tersimpan'
        : 'Perubahan tersimpan',
    );
  }
  const stats =
    scope === 'reports'
      ? [
          ['Laporan', items.length],
          ['Terjadwal', items.filter((i) => i.nextRun).length],
          ['Sudah dijalankan', items.filter((i) => i.lastRun).length],
        ]
      : scope === 'hooks'
        ? [
            ['Konfigurasi', items.length],
            ['Pernah dipratinjau', items.filter((i) => i.lastRun).length],
            ['Pengiriman luar', hookUrl ? 'Manual' : 'Nonaktif'],
          ]
        : [
            ['Draf', items.filter((i) => i.kind === 'draft' && i.status === 'draft').length],
            ['Diterima SMTP', items.filter((i) => i.status === 'sent').length],
            ['Kampanye', items.filter((i) => i.kind === 'campaign').length],
          ];
  const locked = busy || loading;
  return (
    <div className="space-y-6 pb-12">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="shrink-0 rounded-xl bg-[#013E37] p-3 text-white">
            <Icon />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#013E37] break-words">{config.title}</h1>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            aria-label="Muat ulang"
            disabled={locked}
            onClick={() => setRevision((x) => x + 1)}
          >
            <RefreshCw />
          </Button>
          <Button className="bg-[#013E37]" disabled={locked || !!error} onClick={() => setEdit(form(kind))}>
            <Plus />
            Tambah {kinds[kind]}
          </Button>
        </div>
      </header>
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {stats.map(([label, n]) => (
          <div key={label} className="min-w-0 rounded-xl border bg-white p-2 sm:p-5 break-words">
            <div className="text-sm text-gray-500">{label}</div>
            <strong className="text-lg sm:text-2xl text-teal-900">{loading || error ? '—' : n}</strong>
          </div>
        ))}
      </div>
      <p className="text-sm text-gray-600">
        {config.note}
        {!loading && !error && scope !== 'reports' && (
          <span className="mt-2 block rounded-lg bg-slate-50 border px-3 py-2" role="status">
            {scope === 'mail'
              ? smtp
                ? 'SMTP dikonfigurasi. Konfirmasi diperlukan untuk setiap pesan.'
                : 'SMTP belum dikonfigurasi. Anda tetap dapat menyimpan draf.'
              : hookUrl
                ? 'Pengiriman manual hanya untuk URL yang disetujui server.'
                : 'Mode pratinjau. Pengiriman webhook nonaktif.'}
          </span>
        )}
      </p>
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList className="h-auto max-w-full flex-wrap justify-start gap-1">
          {config.tabs.map((t) => (
            <TabsTrigger key={t} value={t}>
              {t}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {loading ? (
        <p role="status">Memuat data…</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : tab === 'Konfigurasi' ? (
        <div className="border rounded-xl p-5 bg-white space-y-3">
          <h2 className="font-semibold">Sumber peristiwa</h2>
          <p>
            Knowledge Base, persetujuan diskon klien, dan laporan. Pratinjau hanya mencakup ID, jenis
            aktivitas, objek, dan waktu.
          </p>
          <p>
            Gunakan URL HTTPS tanpa token, kata sandi, atau parameter. Pengiriman otomatis belum diaktifkan.
          </p>
        </div>
      ) : tab === 'Statistik' ? (
        <div className="p-5 bg-white border rounded-xl space-y-2">
          {Object.entries(states).map(([key, label]) => (
            <p key={key}>
              {label} · {items.filter((i) => i.status === key).length}
            </p>
          ))}
          <p>Penerimaan SMTP belum memastikan email sampai di kotak masuk.</p>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Search size={18} />
            <Input
              aria-label="Cari nama atau tujuan"
              className="max-w-md"
              placeholder="Cari nama atau tujuan..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <p role="status" className="text-sm text-gray-500">
            {filtered.length
              ? filtered.length + ' hasil'
              : query
                ? 'Tidak ada hasil pencarian.'
                : 'Belum ada data.'}
          </p>
          <div className="grid xl:grid-cols-2 gap-4">
            {filtered.map((i) => (
              <article key={i.id} className="rounded-xl border bg-white p-5 space-y-3 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold break-words min-w-0">{i.name}</h2>
                  <span className="bg-teal-50 text-teal-900 text-xs rounded-md px-2 py-1">
                    {states[i.status] || topics[i.topic] || kinds[i.kind]}
                  </span>
                </div>
                <p className="text-sm text-gray-600 break-all">
                  {i.kind === 'report' ? frequencies[i.frequency] : i.destination || i.content.slice(0, 100)}
                </p>
                <p className="text-xs text-gray-500">
                  {i.nextRun ? 'Jadwal berikutnya · ' + date(i.nextRun) : 'Diperbarui · ' + date(i.updatedAt)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setDetail(i)}>
                    Detail
                  </Button>
                  {(i.kind === 'report' || i.kind === 'webhook') && (
                    <Button
                      size="sm"
                      disabled={locked}
                      onClick={() =>
                        mutate('PATCH', i.id, { action: i.kind === 'report' ? 'run' : 'preview' })
                      }
                    >
                      {i.kind === 'report' ? 'Jalankan' : 'Pratinjau'}
                    </Button>
                  )}
                  {scope === 'mail' && i.kind !== 'draft' && (
                    <Button
                      size="sm"
                      onClick={() => setEdit({ ...form('draft'), name: i.name, content: i.content })}
                    >
                      Buat draf
                    </Button>
                  )}
                  {scope === 'mail' && i.kind === 'draft' && i.status === 'draft' && (
                    <Button
                      disabled={locked || !smtp || !i.destination || !i.content}
                      size="sm"
                      onClick={() => {
                        if (window.confirm('Kirim email “' + i.name + '” ke ' + i.destination + ' sekarang?'))
                          mutate('PATCH', i.id, { action: 'send', confirm: true, version: i.updatedAt });
                      }}
                    >
                      Kirim
                    </Button>
                  )}
                  {i.status === 'draft' && (
                    <>
                      <Button variant="outline" size="sm" disabled={locked} onClick={() => setEdit(i)}>
                        <Pencil />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-700"
                        disabled={locked}
                        onClick={() => {
                          if (window.confirm('Hapus ' + i.name + ' dan seluruh riwayatnya?'))
                            mutate('DELETE', i.id);
                        }}
                      >
                        <Trash2 />
                        Hapus
                      </Button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      <Dialog
        open={!!edit}
        onOpenChange={(v) => {
          if (!v && !busy) setEdit(null);
        }}
      >
        {edit && (
          <DialogContent className="max-h-[90vh] overflow-auto">
            <DialogTitle>
              {edit.id ? 'Edit' : 'Tambah'} {kinds[edit.kind]}
            </DialogTitle>
            <DialogDescription>Disimpan di akun CRM Anda.</DialogDescription>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const { name, kind, content, destination, frequency, topic } = edit;
                mutate(edit.id ? 'PUT' : 'POST', edit.id, {
                  name,
                  kind,
                  content,
                  destination,
                  frequency,
                  topic,
                });
              }}
            >
              <fieldset disabled={busy} className="grid gap-4">
                <label>
                  {edit.kind === 'draft' ? 'Subjek' : 'Nama'}
                  <Input
                    required
                    maxLength={160}
                    value={edit.name}
                    onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                  />
                </label>
                {scope !== 'mail' && (
                  <label>
                    Sumber
                    <select
                      className="block w-full rounded-md border p-2"
                      value={edit.topic}
                      onChange={(e) => setEdit({ ...edit, topic: e.target.value })}
                    >
                      {Object.entries(topics)
                        .filter(([t]) => t.includes('.') === (scope === 'hooks'))
                        .map(([v, label]) => (
                          <option value={v} key={v}>
                            {label}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {scope === 'reports' && (
                  <label>
                    Frekuensi
                    <select
                      className="block w-full rounded-md border p-2"
                      value={edit.frequency}
                      onChange={(e) => setEdit({ ...edit, frequency: e.target.value })}
                    >
                      {Object.entries(frequencies).map(([v, label]) => (
                        <option value={v} key={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {['draft', 'campaign', 'webhook'].includes(edit.kind) && (
                  <label>
                    {scope === 'hooks'
                      ? 'URL HTTPS tanpa token'
                      : edit.kind === 'campaign'
                        ? 'Segmen penerima'
                        : 'Penerima'}
                    <Input
                      required={scope === 'hooks'}
                      type={scope === 'hooks' ? 'url' : edit.kind === 'campaign' ? 'text' : 'email'}
                      maxLength={2048}
                      value={edit.destination}
                      onChange={(e) => setEdit({ ...edit, destination: e.target.value })}
                    />
                  </label>
                )}
                {scope === 'mail' && (
                  <label>
                    Isi pesan
                    <textarea
                      required={edit.kind !== 'draft'}
                      className="block w-full rounded-md border p-2"
                      maxLength={30000}
                      rows={6}
                      value={edit.content}
                      onChange={(e) => setEdit({ ...edit, content: e.target.value })}
                    />
                  </label>
                )}
                <DialogFooter>
                  <Button type="submit">Simpan</Button>
                </DialogFooter>
              </fieldset>
            </form>
          </DialogContent>
        )}
      </Dialog>
      <Dialog
        open={!!detail}
        onOpenChange={(v) => {
          if (!v) setDetail(null);
        }}
      >
        {detail && (
          <DialogContent className="max-h-[85dvh] overflow-auto min-w-0">
            <DialogTitle>{detail.name}</DialogTitle>
            <DialogDescription>
              {detail.lastRun
                ? 'Terakhir diproses · ' + date(detail.lastRun)
                : 'Diperbarui · ' + date(detail.updatedAt)}
            </DialogDescription>
            <p className="break-all">{detail.destination}</p>
            <p className="whitespace-pre-wrap break-words">{detail.content}</p>
            {detail.kind === 'report' && <ReportHistory item={detail} />}
            {detail.result && (
              <>
                {!detail.result.length ? (
                  <p>Belum ada data.</p>
                ) : scope === 'reports' ? (
                  <table className="text-left text-sm">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Jumlah</th>
                        <th>Nilai</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.result.map((r) => (
                        <tr key={String(r.status)}>
                          <td>{r.status}</td>
                          <td>{r.count}</td>
                          <td>{r.value === null ? '—' : 'Rp ' + Number(r.value).toLocaleString('id-ID')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <pre className="text-xs whitespace-pre-wrap break-all">
                    {JSON.stringify(detail.result, null, 2)}
                  </pre>
                )}
                {detail.kind === 'webhook' && detail.result.length > 0 && hookUrl === detail.destination && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Kirim ' +
                            detail.result!.length +
                            ' peristiwa yang ditampilkan ke ' +
                            detail.destination +
                            ' sekarang?',
                        )
                      )
                        mutate('PATCH', detail.id, {
                          action: 'deliver',
                          version: detail.updatedAt,
                          confirm: true,
                        });
                    }}
                  >
                    Kirim pratinjau
                  </Button>
                )}
                <Button onClick={() => download(detail)}>
                  <Download />
                  Unduh {scope === 'reports' ? 'CSV' : 'JSON'}
                </Button>
              </>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
