import { useEffect, useState, type ReactNode } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { useAuth } from '@/app/contexts/AuthContext';
import { apiFetch } from '@/services/apiClient';
import { performanceTargetsRepository as targets } from '@/services/performanceTargetsRepository';
import { toast } from 'sonner';

type Entry = {
  employee_id: string;
  employee_name: string;
  actual_revenue: number;
  quota: number;
  total_closings: number;
  targetId: string | null;
};
type Board = { entries: Entry[]; summary: { unmatchedRevenue: number; period: string } };
const rupiah = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
export function MonthlyKPI({ editor = false, children }: { editor?: boolean; children: ReactNode }) {
  const { user } = useAuth();
  const canEdit = editor && ['Super Admin', 'Sales Manager'].includes(user?.role ?? '');
  const [period, setPeriod] = useState(() => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7));
  const [demo, setDemo] = useState(false);
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setBoard(undefined);
    setError('');
    if (!period || demo) return;
    apiFetch<Board>('/api/leaderboard?period=' + encodeURIComponent(period)).then((r) => {
      if (!active) return;
      if (r.success && r.data) setBoard(r.data);
      else setError(r.error || 'Gagal memuat KPI');
    });
    return () => {
      active = false;
    };
  }, [period, revision, demo]);
  async function save(entry: Entry, target: number) {
    if (busy || !Number.isFinite(target) || target < 0) return;
    setBusy(true);
    const r = entry.targetId
      ? await targets.update(entry.targetId, { target })
      : await targets.create({ salesRepId: entry.employee_id, period: period + '-01', target });
    setBusy(false);
    if (!r.success) {
      toast.error(r.error);
      return;
    }
    toast.success('Target tersimpan');
    setRevision((x) => x + 1);
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h1 className="text-2xl font-bold text-[#013E37]">{editor ? 'KPI Target' : 'KPI Tracker'}</h1>
        <Button disabled={busy} variant="outline" onClick={() => setDemo(!demo)}>
          {demo ? 'Kembali ke data CRM' : 'Buka simulasi lokal'}
        </Button>
      </div>
      {demo ? (
        <>
          <p className="rounded-lg p-3 bg-amber-50 text-amber-900">
            Simulasi dengan data contoh. Perubahan di sini hanya berlaku di browser ini.
          </p>
          {children}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label>
              Bulan WIB
              <Input
                type="month"
                required
                disabled={busy}
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              />
            </label>
            <p className="text-sm text-gray-600">
              Transaksi menang berdasarkan tanggal penutupan dan target per sales rep.
            </p>
          </div>
          {error ? (
            <p role="alert">
              {error} <Button onClick={() => setRevision((x) => x + 1)}>Coba lagi</Button>
            </p>
          ) : !board || board.summary.period !== period ? (
            <p>{period ? 'Memuat KPI…' : 'Pilih bulan.'}</p>
          ) : (
            <>
              {board.summary.unmatchedRevenue !== 0 && (
                <p className="bg-amber-50 p-3">
                  Pendapatan tanpa profil sales yang cocok sebesar {rupiah(board.summary.unmatchedRevenue)}.
                </p>
              )}
              <div className="rounded-xl border overflow-x-auto bg-white">
                <table className="w-full text-sm text-left">
                  <thead className="bg-teal-50 text-teal-900">
                    <tr>
                      {[
                        'Sales Rep',
                        'Menang',
                        'Pendapatan',
                        'Target',
                        'Capaian',
                        ...(canEdit ? ['Target baru (Rp)'] : []),
                      ].map((h) => (
                        <th className="p-4" key={h}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {board.entries.map((e) => (
                      <tr key={e.employee_id} className="border-t">
                        <td className="p-4 font-semibold">{e.employee_name}</td>
                        <td className="p-4">{e.total_closings}</td>
                        <td className="p-4">{rupiah(e.actual_revenue)}</td>
                        <td className="p-4">{e.targetId ? rupiah(e.quota) : 'Belum ada'}</td>
                        <td className="p-4">
                          {e.quota ? Math.round((100 * e.actual_revenue) / e.quota) + '%' : '—'}
                        </td>
                        {canEdit && (
                          <td className="p-4">
                            <form
                              className="flex gap-2"
                              onSubmit={(ev) => {
                                ev.preventDefault();
                                save(e, Number(new FormData(ev.currentTarget).get('target')));
                              }}
                            >
                              <Input
                                className="min-w-32"
                                name="target"
                                aria-label={'Target ' + e.employee_name}
                                type="number"
                                min="0"
                                max="999999999999"
                                step="0.01"
                                required
                                defaultValue={e.quota}
                              />
                              <Button disabled={busy}>Simpan</Button>
                            </form>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!board.entries.length && <p className="p-5">Belum ada sales rep.</p>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
