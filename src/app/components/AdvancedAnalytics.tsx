import React, { useState, useEffect } from 'react';
import {
  Users,
  DollarSign,
  Target,
  ArrowUpRight,
  ArrowDownRight,
  ShoppingBag,
  Layers,
  Activity,
  Award,
  Eye,
  Lightbulb,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs';
import {
  BarChart,
  Bar,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Area,
  AreaChart,
  ComposedChart,
} from 'recharts';
import { CHART_COLORS, CHART_PRIMARY, CHART_GRID, CHART_STATUS } from '@/styles/chartTheme';

// ─── Color Palette ────────────────────────────────────────────────
const BRAND = CHART_PRIMARY;
const BRAND_LIGHT = 'var(--muted)';
const COLORS = CHART_COLORS;
const fmtPct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
const KPICard = ({
  title,
  value,
  sub,
  delta,
  icon: Icon,
  color,
  prefix = '',
  suffix = '',
}: {
  title: string;
  value: string | number;
  sub?: string;
  delta?: number;
  icon: React.ElementType;
  color: string;
  prefix?: string;
  suffix?: string;
}) => (
  <Card className="border-none shadow-sm hover:shadow-md transition-all bg-white group overflow-hidden relative">
    <div
      className="absolute top-0 right-0 p-3 opacity-10 group-hover:scale-110 transition-transform"
      style={{ color }}
    >
      <Icon size={64} />
    </div>
    <CardHeader className="pb-2">
      <CardTitle className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 flex items-center gap-2">
        <div className="p-1.5 rounded-lg" style={{ backgroundColor: `${color}18`, color }}>
          <Icon className="h-4 w-4" />
        </div>
        {title}
      </CardTitle>
    </CardHeader>
    <CardContent>
      <div className="text-2xl font-black text-gray-900">
        {prefix}
        {value}
        {suffix}
      </div>
      {sub && <p className="text-xs text-gray-500 font-medium mt-1 uppercase tracking-tighter">{sub}</p>}
      {delta !== undefined && (
        <div className="flex items-center gap-1 mt-2">
          {delta >= 0 ? (
            <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <ArrowDownRight className="h-3.5 w-3.5 text-red-500" />
          )}
          <span className={`text-xs font-semibold ${delta >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
            {fmtPct(delta)}
          </span>
          <span className="text-xs text-gray-400">vs periode lalu</span>
        </div>
      )}
    </CardContent>
  </Card>
);
const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow-xl p-3 text-xs">
      <p className="font-bold text-gray-700 mb-2">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} style={{ color: p.color }} className="flex gap-2">
          <span>{p.name}:</span>
          <span className="font-semibold">{p.value?.toLocaleString()}</span>
        </p>
      ))}
    </div>
  );
};
import { apiFetch } from '@/services/apiClient';
type Report = {
  monthly: {
    month: string;
    revenue: number;
    target: number;
    deals: number;
    leads: number;
    converted: number;
    conversion: number;
  }[];
  funnel: { stage: string; count: number }[];
  bySource: { name: string; value: number; leads: number; converted: number }[];
  byRegion: { region: string; deals: number; revenue: number }[];
  byTeam: { name: string; closed: number; lost: number; inProgress: number; revenue: number }[];
  products: { name: string; units: number; revenue: number }[];
  territories: { name: string; id: string }[];
  pipeline: number;
};
const money = (n: number) => 'Rp ' + Math.round(n * 1e6).toLocaleString('id-ID');
const pct = (v: number, total: number) =>
  total ? ((100 * v) / total).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%' : '—';
function Table({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead className="bg-teal-50 text-teal-900">
          <tr>
            {columns.map((c) => (
              <th key={c} className="p-4">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr className="border-t" key={i}>
              {row.map((v, j) => (
                <td className="p-4" key={j}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-5">Belum ada data untuk periode ini.</p>}
    </Card>
  );
}
export function AdvancedAnalytics({ embedded = false }: { embedded?: boolean } = {}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [months, setMonths] = useState('12');
  const [region, setRegion] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setReport(undefined);
    setError('');
    apiFetch<Report>('/api/analytics?' + new URLSearchParams({ months, territory: region })).then((r) => {
      if (!active) return;
      if (r.success && r.data) setReport(r.data);
      else setError(r.error || 'Data tidak tersedia');
    });
    return () => {
      active = false;
    };
  }, [months, region, refresh]);
  const reload = () => setRefresh((x) => x + 1);
  if (!report)
    return (
      <div role="status">
        {error || 'Memuat analitik…'}
        {error && <button onClick={reload}>Coba lagi</button>}
      </div>
    );
  const { monthly: liveMonthly, byRegion: liveRegion, byTeam: liveTeam, products } = report;
  const liveSource = report.bySource.map((s, i) => ({ ...s, color: COLORS[i % COLORS.length] }));
  const liveFunnel = report.funnel.map((f, i) => ({
    ...f,
    pct: report.funnel[0].count ? Math.round((100 * f.count) / report.funnel[0].count) : 0,
    color: COLORS[i % COLORS.length],
  }));
  const total = (key: 'revenue' | 'target' | 'deals' | 'leads' | 'converted') =>
    liveMonthly.reduce((sum, r) => sum + r[key], 0);
  const revenueTrendInsight = total('target')
    ? 'Pencapaian ' + pct(total('revenue'), total('target')) + ' dari target ' + money(total('target')) + '.'
    : 'Target belum ditetapkan.';
  const leadSourcesOverviewInsight = liveSource.length
    ? 'Sumber terbesar adalah ' + liveSource[0].name + ' dengan ' + liveSource[0].leads + ' lead.'
    : 'Belum ada lead.';
  const leadSourcesDetailInsight = leadSourcesOverviewInsight;
  const regionPerformanceInsight = liveRegion.length
    ? 'Pendapatan tertinggi di ' + liveRegion[0].region + ' sebesar ' + money(liveRegion[0].revenue) + '.'
    : 'Belum ada transaksi menang.';
  const dealStatusInsight =
    'Peluang menang dan kalah mengikuti tanggal penutupan. Peluang terbuka mengikuti status terkini.';
  const pipelineStageInsight =
    'Posisi terkini seluruh periode di wilayah terpilih. Persentase membandingkan jumlah peluang dengan jumlah lead.';
  const leadTrendInsight =
    total('converted') + ' dari ' + total('leads') + ' lead baru memiliki setidaknya satu peluang menang.';
  function exportReport() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ months, region, report }, null, 2)], { type: 'application/json' }),
    );
    link.download = 'analytics.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          {embedded ? <h2 className="text-xl font-bold text-[#013E37]">Analisis penjualan</h2> :
            <h1 className="text-2xl font-bold text-[#013E37]">Analytics</h1>}
          <p className="text-xs text-gray-500">
            Data CRM · Bulan kalender WIB hingga hari ini · Target {region ? 'wilayah' : 'sales rep'}
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-sm">
          <select
            className="rounded-lg border p-2"
            aria-label="Periode"
            value={months}
            onChange={(e) => setMonths(e.target.value)}
          >
            {[1, 3, 6, 12].map((n) => (
              <option key={n} value={n}>
                {n} bulan
              </option>
            ))}
          </select>
          <select
            className="rounded-lg border p-2"
            aria-label="Wilayah"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          >
            <option value="">Semua wilayah</option>
            {report.territories.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button onClick={exportReport}>Ekspor JSON</button>
          <button onClick={reload}>Perbarui</button>
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard title="Revenue" value={money(total('revenue'))} icon={DollarSign} color={BRAND} />
        <KPICard title="Deals Won" value={total('deals')} icon={Award} color="#2563eb" />
        <KPICard title="Lead baru" value={total('leads')} icon={Users} color="#7c3aed" />
        <KPICard
          title="Konversi lead baru"
          value={pct(total('converted'), total('leads'))}
          icon={Target}
          color="#b45309"
        />
      </div>
      {/* ── Tabs ───────────────────────────────────────────────── */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full h-auto p-1 bg-gray-100 rounded-xl border border-gray-200 grid grid-cols-3 lg:grid-cols-6 gap-0.5">
          {[
            { value: 'overview', label: 'Overview', icon: Eye },
            { value: 'revenue', label: 'Revenue', icon: DollarSign },
            { value: 'performance', label: 'Performance', icon: Award },
            { value: 'pipeline', label: 'Pipeline', icon: Layers },
            { value: 'leads', label: 'Leads', icon: Activity },
            { value: 'products', label: 'Produk', icon: ShoppingBag },
          ].map((tab) => (
            <TabsTrigger
              key={tab.value}
              aria-label={tab.label}
              value={tab.value}
              className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-2 flex items-center gap-1.5 transition-all text-xs font-semibold"
            >
              <tab.icon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{tab.label}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        {/* ── OVERVIEW ─────────────────────────────────────────── */}
        <TabsContent value="overview" className="mt-5 space-y-5">
          {/* Row 1: Revenue + Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Revenue Area Chart */}
            <Card className="lg:col-span-2 border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">
                  Revenue vs Target — {months} Bulan
                </CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-4">
                <ResponsiveContainer width="100%" height={230}>
                  <AreaChart data={liveMonthly} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={BRAND} stopOpacity={0.25} />
                        <stop offset="95%" stopColor={BRAND} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gradTarget" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={COLORS[2]} stopOpacity={0.15} />
                        <stop offset="95%" stopColor={COLORS[2]} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke={BRAND}
                      strokeWidth={2}
                      fill="url(#gradRevenue)"
                      name="Revenue (jt)"
                    />
                    <Area
                      type="monotone"
                      dataKey="target"
                      stroke={COLORS[2]}
                      strokeWidth={2}
                      fill="url(#gradTarget)"
                      name="Target (jt)"
                      strokeDasharray="5 4"
                    />
                  </AreaChart>
                </ResponsiveContainer>
                <div className="mt-3 bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
                  <Lightbulb className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700">
                      Insight
                    </p>
                    <p className="text-xs font-semibold text-gray-700 leading-relaxed">
                      {revenueTrendInsight}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Leads by Source Pie */}
            <Card className="border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">Sumber Leads</CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-4">
                <ResponsiveContainer width="100%" height={150}>
                  <PieChart>
                    <Pie data={liveSource} dataKey="value" innerRadius={40} outerRadius={65} paddingAngle={3}>
                      {liveSource.map((e, i) => (
                        <Cell key={i} fill={e.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: any) => `${v}%`} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-1.5 mt-2 px-2">
                  {liveSource.map((s, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5">
                        <div className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                        <span className="text-gray-600">{s.name}</span>
                      </div>
                      <span className="font-semibold text-gray-800">{s.value}%</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
                  <Lightbulb className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700">
                      Insight
                    </p>
                    <p className="text-xs font-semibold text-gray-700 leading-relaxed">
                      {leadSourcesOverviewInsight}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Row 2: Top Reps + Region Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Top Sales Reps */}
            <Card className="border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">Top Sales Representatives</CardTitle>
              </CardHeader>
              <CardContent className="px-5 pb-4">
                <div className="space-y-3">
                  {liveTeam.slice(0, 5).map((t, i) => (
                    <div key={i} className="flex justify-between text-sm">
                      <span>{t.name}</span>
                      <strong>{money(t.revenue)}</strong>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Regional Performance */}
            <Card className="border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">Performa per Wilayah</CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-4">
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart
                    data={liveRegion}
                    layout="vertical"
                    margin={{ top: 0, right: 60, left: 10, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis dataKey="region" type="category" tick={{ fontSize: 11 }} width={70} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="revenue" fill={BRAND} radius={[0, 4, 4, 0]} name="Revenue (jt)">
                      {liveRegion.map((_, i) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <div className="mt-3 bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
                  <Lightbulb className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700">
                      Insight
                    </p>
                    <p className="text-xs font-semibold text-gray-700 leading-relaxed">
                      {regionPerformanceInsight}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ── REVENUE ──────────────────────────────────────────── */}
        <TabsContent value="revenue" className="mt-5 space-y-5">
          <p>{revenueTrendInsight}</p>
          <Table
            columns={['Bulan', 'Pendapatan', 'Target', 'Pencapaian', 'Menang', 'Lead', 'Konversi']}
            rows={liveMonthly.map((m) => [
              m.month,
              money(m.revenue),
              m.target ? money(m.target) : '—',
              pct(m.revenue, m.target),
              m.deals,
              m.leads,
              pct(m.converted, m.leads),
            ])}
          />
        </TabsContent>

        {/* ── PERFORMANCE ──────────────────────────────────────── */}
        <TabsContent value="performance" className="mt-5 space-y-5">
          {/* Stacked Bar: Deals by Rep */}
          <Card className="border border-gray-100">
            <CardHeader className="pb-2 pt-4 px-5">
              <CardTitle className="text-sm font-bold text-gray-800">Deal Status per Sales Rep</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={liveTeam} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="closed"
                    stackId="a"
                    fill={CHART_STATUS.good}
                    name="Closed Won"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar dataKey="inProgress" stackId="a" fill={CHART_STATUS.warning} name="In Progress" />
                  <Bar
                    dataKey="lost"
                    stackId="a"
                    fill={CHART_STATUS.critical}
                    name="Lost"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
              <div className="mt-3 bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
                <Lightbulb className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700">Insight</p>
                  <p className="text-xs font-semibold text-gray-700 leading-relaxed">{dealStatusInsight}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Table
            columns={['Tim', 'Terbuka', 'Menang', 'Kalah', 'Win rate', 'Pendapatan']}
            rows={liveTeam.map((t) => [
              t.name,
              t.inProgress,
              t.closed,
              t.lost,
              pct(t.closed, t.closed + t.lost),
              money(t.revenue),
            ])}
          />
        </TabsContent>
        {/* ── PIPELINE ─────────────────────────────────────────── */}
        <TabsContent value="pipeline" className="mt-5 space-y-5">
          <p className="font-semibold">Pipeline terbuka · {money(report.pipeline)} · Seluruh periode</p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {liveFunnel.slice(1).map((row) => (
              <KPICard key={row.stage} title={row.stage} value={row.count} icon={Layers} color={row.color} />
            ))}
          </div>

          {/* Funnel + Pipeline Velocity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">
                  Tahap saat ini (% terhadap jumlah lead)
                </CardTitle>
              </CardHeader>
              <CardContent className="px-5 pb-4">
                <div className="space-y-3 mt-2">
                  {liveFunnel.map((stage, i) => (
                    <div key={stage.stage}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <div className="flex items-center gap-2">
                          <div
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: stage.color }}
                          />
                          <span className="font-semibold text-gray-700">{stage.stage}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-gray-500">
                            {stage.count.toLocaleString()} {i === 0 ? 'leads' : 'deals'}
                          </span>
                          <span className="font-bold text-gray-800" style={{ color: stage.color }}>
                            {stage.pct}%
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-gray-100 rounded-full h-7 overflow-hidden">
                        <div
                          className="h-full rounded-full flex items-center px-3 transition-all duration-700"
                          style={{ width: `${Math.min(100, stage.pct)}%`, backgroundColor: stage.color }}
                        >
                          <span className="text-white font-bold text-xs">{stage.count}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">Pipeline by Stage (Bar)</CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-4">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={liveFunnel} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                    <XAxis dataKey="stage" tick={{ fontSize: 9 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="count" name="Jumlah Deals" radius={[4, 4, 0, 0]}>
                      {liveFunnel.map((s, i) => (
                        <Cell key={i} fill={s.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <div className="mt-3 bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
                  <Lightbulb className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700">
                      Insight
                    </p>
                    <p className="text-xs font-semibold text-gray-700 leading-relaxed">
                      {pipelineStageInsight}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ── LEADS ────────────────────────────────────────────── */}
        <TabsContent value="leads" className="mt-5 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Lead Sources Donut */}
            <Card className="border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">Distribusi Sumber Leads</CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-4">
                <div className="flex gap-4">
                  <ResponsiveContainer width="55%" height={220}>
                    <PieChart>
                      <Pie
                        data={liveSource}
                        dataKey="value"
                        innerRadius={55}
                        outerRadius={90}
                        paddingAngle={3}
                      >
                        {liveSource.map((e, i) => (
                          <Cell key={i} fill={e.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v: any) => `${v}%`} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex-1 space-y-2 flex flex-col justify-center">
                    {liveSource.map((s, i) => (
                      <div key={i} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div
                            className="h-2.5 w-2.5 rounded-full flex-shrink-0"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="text-xs text-gray-600">{s.name}</span>
                        </div>
                        <div className="text-right">
                          <p className="text-xs font-bold text-gray-800">{s.leads}</p>
                          <p className="text-xs text-gray-400">{s.value}%</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-3 bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
                  <Lightbulb className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700">
                      Insight
                    </p>
                    <p className="text-xs font-semibold text-gray-700 leading-relaxed">
                      {leadSourcesDetailInsight}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Lead Trend */}
            <Card className="border border-gray-100">
              <CardHeader className="pb-2 pt-4 px-5">
                <CardTitle className="text-sm font-bold text-gray-800">
                  Tren Leads & Konversi Bulanan
                </CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-4">
                <ResponsiveContainer width="100%" height={220}>
                  <ComposedChart data={liveMonthly} margin={{ top: 5, right: 30, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
                    <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} domain={[20, 30]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      yAxisId="left"
                      dataKey="leads"
                      fill={COLORS[2]}
                      radius={[3, 3, 0, 0]}
                      name="Leads"
                      opacity={0.8}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="conversion"
                      stroke={COLORS[3]}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      name="Conv. %"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
                <div className="mt-3 bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-start gap-3">
                  <Lightbulb className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700">
                      Insight
                    </p>
                    <p className="text-xs font-semibold text-gray-700 leading-relaxed">{leadTrendInsight}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Table
            columns={['Sumber', 'Lead', 'Porsi', 'Menjadi pelanggan', 'Konversi']}
            rows={liveSource.map((s) => [
              s.name,
              s.leads,
              pct(s.leads, total('leads')),
              s.converted,
              pct(s.converted, s.leads),
            ])}
          />
        </TabsContent>
        <TabsContent value="products" className="mt-5 space-y-5">
          <p>
            Nilai produk pada peluang menang, berdasarkan rincian item sebelum penyesuaian tingkat transaksi.
          </p>
          {products.length > 0 && (
            <Card className="p-4">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={products.slice(0, 10)}>
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="revenue" name="Nilai (juta rupiah)" fill={BRAND} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          )}
          <Table
            columns={['Produk', 'Unit', 'Nilai item']}
            rows={products.map((p) => [p.name, p.units, money(p.revenue)])}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
