import { brand } from '@/app/config/business';
import React, { useState, useEffect } from 'react';
import { TrendingUp, Users, Target, DollarSign, Calendar, FileText, Award, Activity, RefreshCw, CheckCircle2, Database } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import { StatCard, type StatCardData } from '@/app/components/ui/stat-card';
import { Button } from '@/app/components/ui/button';
import { AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import {
  CHART_COLORS, CHART_PRIMARY, CHART_GRID, CHART_MUTED_TEXT,
  CHART_TOOLTIP_STYLE, BAR_RADIUS_UP, AREA_GRADIENT_STOPS,
} from '@/styles/chartTheme';
import { salesTotals } from '@/utils/salesTotals';
import { apiFetch } from '@/services/apiClient';
import { demosRepository } from '@/services/demosRepository';
import { contractsRepository } from '@/services/contractsRepository';
import { leadsRepository } from '@/services/leadsRepository';
import { opportunitiesRepository } from '@/services/opportunitiesRepository';
import { tasksRepository } from '@/services/tasksRepository';
import { toast } from 'sonner';
import { formatCurrency, formatNumber } from '@/utils/formatters';

import { loadAllDummyData } from '@/utils/loadAllDummyData';

import { useIsMobile } from './ui/use-mobile';

export function Home() {
  const mobile = useIsMobile();
  const chartTip = mobile ? { position: { x: 0 }, wrapperStyle: { maxWidth: '100%' } } : {};
  const [loading, setLoading] = useState(true);
  const [salesData, setSalesData] = useState<{month:string;value:number}[]>([]);
  const [leadSourceData, setLeadSources] = useState<{name:string;value:number}[]>([]);
  const [performanceData, setPerformance] = useState<{name:string;target:number;achievement:number}[]>([]);
  const [stats, setStats] = useState({
    totalSales: 0,
    activeLeads: 0,
    demosScheduled: 0,
    conversionRate: 0,
    totalRevenue: 0,
    pipelineValue: 0,
    upside: 0,
    strongUpside: 0,
    forecast: 0,
  });
  const [recentActivities, setRecentActivities] = useState<any[]>([]);
  // Bab 39 (24 Sep 2026): satu-satunya tombol "Load Dummy Data" di
  // seluruh app -- sebelumnya tersebar di SalesTeam/SalesRepresentative/
  // TerritoryManagement/LeadManagement (tombol) + CommissionCalculator
  // (auto-seed diam-diam). Lihat src/utils/loadAllDummyData.ts.
  const [loadingDummyData, setLoadingDummyData] = useState(false);
  const [bab13Loading, setBab13Loading] = useState(true);
  const [bab13, setBab13] = useState({
    revenueMTD: 0,
    revenueYTD: 0,
    winRate: 0,
    wonCount: 0,
    lostCount: 0,
    visitCompliance: 0,
    visitCompliantCount: 0,
    visitDueCount: 0,
  });

  useEffect(() => {

    fetchDashboardData();
    fetchBab13Stats();
  }, []);

  // Bab 13 -- Revenue MTD/YTD, Win Rate, Kepatuhan Visit Toko. Dihitung
  // langsung dari data Opportunity/Task nyata (Fase A/B seed data,
  // prisma/seed.ts), bukan dari PerformanceTarget.actual (field itu
  // diisi manual lewat form Territory, bukan hasil agregasi -- lihat
  // MEMORY.md bagian Fase A). Fetch & loading state terpisah dari
  // fetchDashboardData (berbasis Lead) supaya kegagalan salah satu
  // tidak menjatuhkan yang lain.
  const handleLoadDummyData = async () => {
    setLoadingDummyData(true);
    try {
      const result = await loadAllDummyData();
      const parts = [
        result.clients > 0 && `${result.clients} client`,
        result.employees > 0 && `${result.employees} karyawan`,
        result.territories > 0 && `${result.territories} wilayah`,
        result.leads > 0 && `${result.leads} lead`,
        result.salesReps > 0 && `${result.salesReps} sales rep`,
        result.commissions > 0 && `${result.commissions} komisi`,
        result.quotations > 0 && `${result.quotations} quotation`,
        result.contracts > 0 && `${result.contracts} contract`,
        result.opportunities > 0 && `${result.opportunities} opportunity`,
        result.discountApprovals > 0 && `${result.discountApprovals} pengajuan diskon`,
        result.tasks > 0 && `${result.tasks} task`,
      ].filter(Boolean).join(', ');
      if (parts) toast.success(`Data contoh berhasil dimuat: ${parts}`);
      if (result.errors.length > 0) {
        console.error('loadAllDummyData errors:', result.errors);
        toast.error(`${result.errors.length} item gagal dimuat -- lihat console untuk detail`);
      }
      if (!parts && result.errors.length === 0) {
        toast.info('Tidak ada data contoh baru yang dimuat');
      }
    } catch (error: any) {
      console.error('Error loading all dummy data:', error);
      toast.error(`Gagal memuat data contoh: ${error.message}`);
    } finally {
      setLoadingDummyData(false);
      fetchDashboardData();
      fetchBab13Stats();
    }
  };

  const fetchBab13Stats = async () => {
    try {
      setBab13Loading(true);
      const [oppsResult, tasksResult] = await Promise.all([
        opportunitiesRepository.getAll(),
        tasksRepository.getAll(),
      ]);

      const now = new Date();
      const currentMonth = now.getMonth();
      const currentYear = now.getFullYear();

      let revenueMTD = 0;
      let revenueYTD = 0;
      let wonCount = 0;
      let lostCount = 0;

      if (oppsResult.success && oppsResult.data) {
        for (const opp of oppsResult.data) {
          if (opp.status === 'won') wonCount += 1;
          if (opp.status === 'lost') lostCount += 1;

          if (opp.status === 'won' && opp.actualCloseDate) {
            const closed = new Date(opp.actualCloseDate);
            if (closed.getFullYear() === currentYear) {
              revenueYTD += opp.totalValue || 0;
              if (closed.getMonth() === currentMonth) {
                revenueMTD += opp.totalValue || 0;
              }
            }
          }
        }
      }
      const winRate = wonCount + lostCount > 0 ? (wonCount / (wonCount + lostCount)) * 100 : 0;

      let visitCompliantCount = 0;
      let visitDueCount = 0;
      if (tasksResult.success && tasksResult.data) {
        for (const task of tasksResult.data) {
          if (task.type !== 'visit') continue;
          if (!task.dueDate || new Date(task.dueDate) > now) continue; // belum jatuh tempo, jangan dihitung
          visitDueCount += 1;
          if (task.checkInAt) visitCompliantCount += 1;
        }
      }
      const visitCompliance = visitDueCount > 0 ? (visitCompliantCount / visitDueCount) * 100 : 0;

      setBab13({
        revenueMTD,
        revenueYTD,
        winRate,
        wonCount,
        lostCount,
        visitCompliance,
        visitCompliantCount,
        visitDueCount,
      });
    } catch (error: any) {
      console.error('Error fetching Bab 13 stats:', error);
    } finally {
      setBab13Loading(false);
    }
  };

  const fetchDashboardData = async () => {
    try {
      setLoading(true);

      const [leadsResult, demosResult, contracts, deals, analytics, ranking] = await Promise.all([
        leadsRepository.getAll(), demosRepository.getAll(), contractsRepository.getAll(),
        opportunitiesRepository.getAll(),
        apiFetch<{monthly:{month:string;revenue:number}[];bySource:{name:string;leads:number}[]}>('/api/analytics'),
        apiFetch<{entries:{employee_name:string;quota:number;actual_revenue:number}[]}>('/api/leaderboard'),
      ]);
      if (!leadsResult.data || !deals.data || !contracts.data) throw Error('Transaksi tidak tersedia');
      setSalesData((analytics.data?.monthly ?? []).map(m => ({month:m.month,value:m.revenue})));
      setLeadSources((analytics.data?.bySource ?? []).map(s => ({name:s.name,value:s.leads})));
      setPerformance((ranking.data?.entries ?? []).map(r => ({name:r.employee_name,target:r.quota/1e6,achievement:r.actual_revenue/1e6})));
      const totals = salesTotals(deals.data);
      if (leadsResult.success) {
        const leads = leadsResult.data;
        const activeLeads = leads.filter(l => !l.hasOpportunity && !['won','lost'].includes(l.status)).length;
        const totalSales = contracts.data.filter(c => c.status === 'active').reduce((sum,c) => sum + c.value,0);
        setStats(prev => ({...prev, ...totals, activeLeads, totalSales}));

        // Generate recent activities from leads
        const activities = leads.slice(0, 4).map((lead: any) => ({
          user: lead.assignedTo || 'System',
          action: `Updated lead - ${lead.name} (${lead.status})`,
          time: getTimeAgo(lead.updatedAt || lead.createdAt),
          value: lead.value ? formatCurrency(lead.value) : '',
        }));
        setRecentActivities(activities);
      }

      if (demosResult.success && demosResult.data) {
        const demos = demosResult.data;
        const upcomingDemos = demos.filter((d: any) => 
          d.status === 'scheduled' || d.status === 'confirmed'
        ).length;
        
        setStats(prev => ({ ...prev, demosScheduled: upcomingDemos }));
      }

    } catch (error: any) {
      console.error('Error fetching dashboard data:', error);
      toast.error('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  const getTimeAgo = (dateString: string) => {
    if (!dateString) return 'baru saja';
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    
    if (diffMins < 60) return `${diffMins} menit lalu`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours} jam lalu`;
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays} hari lalu`;
  };

  // Bab 55: bentuk data disederhanakan ke StatCardData (label/value/sub/icon/
  // color/bg) supaya bisa langsung dipakai StatCard -- gradient lama (color/
  // textColor) tidak diperlukan lagi karena desain baru pakai badge solid.
  const statsDisplay: StatCardData[] = [
    {
      label: 'Kontrak Aktif',
      value: formatCurrency(stats.totalSales),
      sub: 'Nilai kontrak aktif',
      icon: DollarSign,
      color: 'text-green-600',
      bg: 'bg-green-50',
    },
    {
      label: 'Active Leads',
      value: formatNumber(stats.activeLeads),
      sub: 'Belum memiliki peluang',
      icon: Users,
      color: 'text-blue-600',
      bg: 'bg-blue-50',
    },
    {
      label: 'Meeting & Demo Scheduled',
      value: formatNumber(stats.demosScheduled),
      sub: 'Terjadwal',
      icon: Calendar,
      color: 'text-green-600',
      bg: 'bg-green-50',
    },
    {
      label: 'Total Revenue',
      value: formatCurrency(stats.totalRevenue),
      sub: 'Peluang menang · semua periode',
      icon: DollarSign,
      color: 'text-emerald-600',
      bg: 'bg-emerald-50',
    },
    // Row 2 starts here
    {
      label: 'Pipeline Value',
      value: formatCurrency(stats.pipelineValue),
      sub: 'Semua peluang terbuka',
      icon: TrendingUp,
      color: 'text-[#013E37]',
      bg: 'bg-[#EEF7F5]',
    },
    {
      label: 'Upside',
      value: formatCurrency(stats.upside),
      sub: 'Tahap proposal',
      icon: TrendingUp,
      color: 'text-cyan-600',
      bg: 'bg-cyan-50',
    },
    {
      label: 'Strong Upside',
      value: formatCurrency(stats.strongUpside),
      sub: 'Tahap negosiasi',
      icon: TrendingUp,
      color: 'text-[#013E37]',
      bg: 'bg-[#EEF7F5]',
    },
    {
      label: 'Forecast',
      value: formatCurrency(stats.forecast),
      sub: 'Menang + pipeline tertimbang',
      icon: Target,
      color: 'text-[#013E37]',
      bg: 'bg-[#EEF7F5]',
    },
  ];

  const COLORS = CHART_COLORS;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#013E37]"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#013E37]">
            Dashboard {brand}
          </h1>
          <p className="text-gray-600 mt-1">Selamat datang kembali! Berikut ringkasan aktivitas sales Anda hari ini.</p>
        </div>
        <div className="flex items-center gap-2">
          {import.meta.env.DEV && <Button
            variant="outline"
            onClick={handleLoadDummyData}
            disabled={loadingDummyData}
            className="flex items-center gap-2"
          >
            <Database className="w-4 h-4" />
            {loadingDummyData ? 'Memuat...' : 'Load Dummy Data'}
          </Button>}
          <Button
            variant="outline"
            onClick={fetchDashboardData}
            className="flex items-center gap-2"
            aria-label="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Stats Grid - 2 Rows: 4 cards + 4 cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {statsDisplay.map((stat, index) => (
          <StatCard key={stat.label} stat={stat} index={index} />
        ))}
      </div>

      {/* Bab 13 -- Revenue MTD/YTD, Win Rate, Kepatuhan Visit Toko (data nyata dari Opportunity/Task) */}
      <Card className="hover:shadow-lg transition-shadow border-[#013E37]/20">
        <CardContent className="pt-6">
          {bab13Loading ? (
            <div className="flex items-center justify-center h-20">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#013E37]"></div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard index={0} stat={{ label: 'Revenue MTD', value: formatCurrency(bab13.revenueMTD), sub: 'Bulan berjalan, deal WON', icon: DollarSign, color: 'text-emerald-600', bg: 'bg-emerald-50' }} />
              <StatCard index={1} stat={{ label: 'Revenue YTD', value: formatCurrency(bab13.revenueYTD), sub: 'Tahun berjalan, deal WON', icon: DollarSign, color: 'text-[#013E37]', bg: 'bg-[#EEF7F5]' }} />
              <StatCard index={2} stat={{ label: 'Win Rate', value: `${bab13.winRate.toFixed(1)}%`, sub: `${bab13.wonCount} won / ${bab13.lostCount} lost`, icon: TrendingUp, color: 'text-blue-600', bg: 'bg-blue-50' }} />
              <StatCard index={3} stat={{ label: 'Kepatuhan Visit Toko', value: `${bab13.visitCompliance.toFixed(1)}%`, sub: `${bab13.visitCompliantCount} check-in / ${bab13.visitDueCount} jadwal`, icon: CheckCircle2, color: 'text-amber-600', bg: 'bg-amber-50' }} />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sales Trend */}
        <Card className="hover:shadow-lg transition-shadow">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[#013E37]" />
              Trend Penjualan (Juta Rupiah)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={salesData}>
                <defs>
                  <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_PRIMARY} stopOpacity={AREA_GRADIENT_STOPS.from} />
                    <stop offset="95%" stopColor={CHART_PRIMARY} stopOpacity={AREA_GRADIENT_STOPS.to} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
                <XAxis dataKey="month" stroke={CHART_MUTED_TEXT} tick={{ fontSize: 12, fill: CHART_MUTED_TEXT }} axisLine={false} tickLine={false} />
                <YAxis stroke={CHART_MUTED_TEXT} tick={{ fontSize: 12, fill: CHART_MUTED_TEXT }} axisLine={false} tickLine={false} />
                <Tooltip {...chartTip} contentStyle={CHART_TOOLTIP_STYLE} />
                <Area type="monotone" dataKey="value" stroke={CHART_PRIMARY} strokeWidth={2} fillOpacity={1} fill="url(#colorValue)" />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Lead Sources */}
        <Card className="hover:shadow-lg transition-shadow">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#013E37]" />
              Sumber Lead
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={leadSourceData}
                  cx="50%"
                  cy="50%"
                  labelLine={false}
                  label={mobile ? false : ({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  outerRadius={mobile ? '70%' : 100}
                  fill="#8884d8"
                  dataKey="value"
                >
                  {leadSourceData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                {mobile && <Legend />}
                <Tooltip {...chartTip} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Performance Chart */}
      <Card className="hover:shadow-lg transition-shadow">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#013E37]" />
            Kinerja tim bulan ini (juta rupiah)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={performanceData}>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
              <XAxis dataKey="name" stroke={CHART_MUTED_TEXT} tick={{ fontSize: 12, fill: CHART_MUTED_TEXT }} axisLine={false} tickLine={false} />
              <YAxis stroke={CHART_MUTED_TEXT} tick={{ fontSize: 12, fill: CHART_MUTED_TEXT }} axisLine={false} tickLine={false} />
              <Tooltip {...chartTip} contentStyle={CHART_TOOLTIP_STYLE} cursor={{ fill: 'var(--muted)', opacity: 0.4 }} />
              <Legend />
              <Bar dataKey="target" fill="var(--border)" name="Target" radius={BAR_RADIUS_UP} />
              <Bar dataKey="achievement" fill={CHART_PRIMARY} name="Achievement" radius={BAR_RADIUS_UP} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Recent Activities */}
      <Card className="hover:shadow-lg transition-shadow">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#013E37]" />
            Aktivitas Terbaru
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {recentActivities.map((activity, index) => (
              <div key={index} className="flex items-start gap-4 p-4 rounded-lg bg-gray-50 hover:bg-[#EEF7F5] transition-colors cursor-pointer">
                <div className="h-10 w-10 rounded-full bg-[#013E37] flex items-center justify-center text-white font-semibold">
                  {activity.user.split(' ').map((n: string) => n[0]).join('')}
                </div>
                <div className="flex-1">
                  <p className="font-medium text-gray-900">{activity.user}</p>
                  <p className="text-sm text-gray-600">{activity.action}</p>
                  <p className="text-xs text-gray-500 mt-1">{activity.time}</p>
                </div>
                {activity.value && (
                  <div className="text-right">
                    <p className="font-semibold text-green-600">{activity.value}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
