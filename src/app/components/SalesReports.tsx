import { useState, useEffect } from 'react';
import { Download } from 'lucide-react';
import { Button } from './ui/button';
import { AdvancedAnalytics } from './AdvancedAnalytics';
import { SalesKPICards } from './SalesKPICards';
import { getEffectiveContractStatus } from '@/utils/formatters';
import { downloadSalesSummary } from '@/utils/salesDocuments';
import { salesTotals } from '@/utils/salesTotals';
import { opportunitiesRepository } from '@/services/opportunitiesRepository';
import { contractsRepository } from '@/services/contractsRepository';
import { leadsRepository } from '@/services/leadsRepository';

export function SalesReports() {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [stats, setStats] = useState({
    totalRevenue: 0,
    totalLeads: 0,
    totalContracts: 0,
    avgDealSize: 0,
    pipelineValue: 0,
    upside: 0,
    strongUpside: 0,
    forecast: 0
  });

  useEffect(() => {
    fetchReportsData();
  }, []);

  const fetchReportsData = async () => {
    try {
      setLoading(true);
      setFailed(false);
      const [leadsResult, contractsResult, deals] = await Promise.all([
        leadsRepository.getAll(),
        contractsRepository.getAll(),
        opportunitiesRepository.getAll(),
      ]);

      if (!leadsResult.success || !leadsResult.data || !contractsResult.success || !contractsResult.data || !deals.success || !deals.data) {
        throw Error('Data laporan belum lengkap');
      }
      const activeContracts = contractsResult.data.filter(c =>
        getEffectiveContractStatus(c.status, c.endDate) === 'active');
      setStats({
        ...salesTotals(deals.data),
        totalLeads: leadsResult.data.length,
        totalContracts: activeContracts.length,
      });
    } catch (error: any) {
      console.error('Error fetching reports data:', error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  if (failed) return <div role="alert">Data laporan belum lengkap. <Button onClick={fetchReportsData}>Coba lagi</Button></div>;
  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#013E37]"></div></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3 justify-between items-start">
        <div>
          <h1 className="text-2xl font-bold text-[#013E37]">Sales Reports</h1>
          <p className="text-gray-600 mt-1">Ringkasan CRM untuk semua periode</p>
        </div>
        <Button onClick={() => downloadSalesSummary(stats)} className="bg-[#013E37] hover:bg-[#025C52]"><Download className="h-4 w-4 mr-2" />Export PDF</Button>
      </div>

      <SalesKPICards stats={stats} />
      <p className="text-sm text-gray-600">PDF mencakup ringkasan semua periode di atas. Filter berikut hanya berlaku untuk analisis di bawah.</p>
      <AdvancedAnalytics embedded />
    </div>
  );
}
