import { downloadContract } from '@/utils/salesDocuments';
import React, { useState } from 'react';
import { X, Edit2, FileText, User, Building2, Calendar, DollarSign, CheckCircle, Clock, Download, Share2, TrendingUp, Shield, Bell, FileSignature, GitBranch, Activity, Target, Award, AlertTriangle, Send, ChevronDown, ChevronUp, Star } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader } from '@/app/components/ui/dialog';
import { Button } from '@/app/components/ui/button';
import { Badge } from '@/app/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/select';
import { Contract as ContractType } from '@/app/data/dummyData';
import { getEffectiveContractStatus } from '@/utils/formatters';
import { VisuallyHidden } from '@radix-ui/react-visually-hidden';
import { toast } from 'sonner';
import { getDaysUntilExpiry, calculateRiskScore, getRiskLevelBadge, getRiskLevelColor } from '@/app/components/ContractEnhancements';

interface ContractDetailViewProps {
  contract: ContractType | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: () => void;
}

export function ContractDetailView({ contract, isOpen, onClose, onEdit }: ContractDetailViewProps) {
  const [activeTab, setActiveTab] = useState('overview');

  if (!contract) return null;

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-emerald-500 text-white';
      case 'pending':
        return 'bg-amber-500 text-white';
      case 'draft':
        return 'bg-gray-500 text-white';
      case 'expired':
        return 'bg-red-500 text-white';
      case 'terminated':
        return 'bg-red-600 text-white';
      default:
        return 'bg-gray-500 text-white';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active':
        return <CheckCircle className="w-5 h-5" />;
      case 'pending':
        return <Clock className="w-5 h-5" />;
      case 'expired':
        return <AlertTriangle className="w-5 h-5" />;
      default:
        return <FileText className="w-5 h-5" />;
    }
  };

  const getDaysDifference = (start: Date, end: Date) => {
    const diffTime = end.getTime() - start.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };

  const daysRemaining = getDaysUntilExpiry(contract.endDate);
  const totalDays = getDaysDifference(contract.startDate, contract.endDate);
  const progressPercentage = totalDays <= 0 ? (daysRemaining <= 0 ? 100 : 0) : Math.max(0, Math.min(100, ((totalDays - daysRemaining) / totalDays) * 100));
  // FIX: kontrak dgn status 'active' tapi endDate sudah lewat ditampilkan sebagai 'expired'
  const effectiveStatus = getEffectiveContractStatus(contract.status, contract.endDate);
  const riskScore = calculateRiskScore(contract);
  const riskLevel = getRiskLevelBadge(riskScore);
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="!max-w-[1200px] w-full max-h-[calc(100%-2rem)] overflow-hidden p-0 gap-0 bg-white [&>button]:hidden">
        <VisuallyHidden>
          <DialogTitle>Detail Kontrak {contract.contractNumber}</DialogTitle>
          <DialogDescription>
            Informasi lengkap kontrak {contract.contractNumber} untuk {contract.clientName} dari {contract.company}
          </DialogDescription>
        </VisuallyHidden>
        
        {/* HEADER */}
        <div className="relative bg-[#013E37] text-white px-6 py-5">
          <button
            onClick={onClose}
            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors z-10"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center flex-shrink-0">
              <FileText className="w-7 h-7" />
            </div>
            <div className="flex-1">
              <h2 className="text-2xl font-bold mb-2">{contract.contractNumber}</h2>
              <div className="flex items-center gap-2 mb-3">
                <Badge className={getStatusColor(effectiveStatus)}>
                  <span className="flex items-center gap-1.5">
                    {getStatusIcon(effectiveStatus)}
                    {effectiveStatus.toUpperCase()}
                  </span>
                </Badge>
                {contract.product && (
                  <Badge className="bg-blue-500 text-white">
                    {contract.product}
                  </Badge>
                )}
                <Badge className={`${riskLevel.color} ml-2`}>
                  Risk Score: {riskScore}
                </Badge>
              </div>
              <p className="text-white/80 text-sm">
                <Building2 className="inline-block w-4 h-4 mr-1" />
                {contract.company} • {contract.clientName}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="bg-white/10 border-white/30 text-white hover:bg-white/20"
                onClick={() => {
                  downloadContract(contract);
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Unduh ringkasan PDF
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="bg-white/10 border-white/30 text-white hover:bg-white/20"
                onClick={onEdit}
              >
                <Edit2 className="w-4 h-4 mr-2" />
                Edit
              </Button>
            </div>
          </div>
        </div>

        {/* QUICK STATS */}
        <div className="bg-gradient-to-br from-[#EEF7F5] to-[#EEF7F5] px-6 py-5 grid grid-cols-4 gap-4 border-b border-[#013E37]/10">
          <Card className="bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center">
                  <DollarSign className="w-6 h-6 text-white" />
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Nilai Kontrak</p>
                  <p className="text-xl font-bold text-gray-900">
                    Rp {(contract.value / 1000000).toFixed(0)} Jt
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#013E37] to-[#025C52] flex items-center justify-center">
                  <Calendar className="w-6 h-6 text-white" />
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Durasi Kontrak</p>
                  <p className="text-xl font-bold text-gray-900">{Math.round(totalDays / 30)} bulan</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 rounded-xl bg-gradient-to-br flex items-center justify-center ${
                  daysRemaining > 30 ? 'from-emerald-500 to-green-600' : daysRemaining > 0 ? 'from-amber-500 to-orange-600' : 'from-red-500 to-red-600'
                }`}>
                  <Clock className="w-6 h-6 text-white" />
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Sisa Waktu</p>
                  <p className="text-xl font-bold text-gray-900">
                    {daysRemaining > 0 ? `${daysRemaining} hari` : 'Expired'}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 rounded-xl bg-gradient-to-br flex items-center justify-center ${getRiskLevelColor(riskScore)}`}>
                  <Shield className="w-6 h-6 text-white" />
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Risk Level</p>
                  <p className="text-xl font-bold text-gray-900">{riskLevel.text}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* PROGRESS BAR */}
        {contract.status === 'active' && (
          <div className="bg-gradient-to-br from-[#EEF7F5] to-[#EEF7F5] px-6 py-4 border-b border-[#013E37]/10">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-gray-700">Progress Kontrak</span>
              <span className="text-sm font-bold text-[#013E37]">{progressPercentage.toFixed(1)}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#013E37] to-[#013E37] transition-all duration-300 rounded-full"
                style={{ width: `${progressPercentage}%` }}
              />
            </div>
            <div className="flex justify-between mt-2 text-xs text-gray-600">
              <span>{contract.startDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              <span>{contract.endDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </div>
          </div>
        )}

        {/* TABS CONTENT */}
        <div className="overflow-y-auto max-h-[calc(90vh-380px)]">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="p-6">
            <TabsList className="h-14 bg-gray-100/50 p-1 flex overflow-x-auto no-scrollbar justify-start w-full">
              <TabsTrigger value="overview" className="flex flex-col gap-0.5 py-1.5 data-[state=active]:bg-[#013E37] data-[state=active]:shadow-sm data-[state=active]:text-white flex-1">
                <span className="font-bold text-sm">Overview</span>
                <span className="text-[10px] uppercase tracking-wider font-semibold opacity-60">RINGKASAN</span>
              </TabsTrigger>
              <TabsTrigger value="documents" className="flex flex-col gap-0.5 py-1.5 data-[state=active]:bg-[#013E37] data-[state=active]:shadow-sm data-[state=active]:text-white flex-1">
                <span className="font-bold text-sm">Documents</span>
                <span className="text-[10px] uppercase tracking-wider font-semibold opacity-60">ARSIP DIGITAL</span>
              </TabsTrigger>
            </TabsList>

            {/* OVERVIEW TAB */}
            <TabsContent value="overview" className="space-y-4 mt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Client Information */}
                <Card className="bg-gradient-to-br from-blue-50 to-[#EEF7F5] border-blue-200">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-blue-900">
                      <Building2 className="w-5 h-5" />
                      Informasi Client
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                      <div>
                        <p className="text-xs text-gray-600 mb-1">Nama Client</p>
                        <p className="font-semibold text-gray-900">{contract.clientName}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-600 mb-1">Nama Perusahaan</p>
                        <p className="font-semibold text-gray-900">{contract.company}</p>
                      </div>
                      <div className="col-span-2">
                        <p className="text-xs text-gray-600 mb-1">PIC Client</p>
                        <p className="font-semibold text-gray-900">{(contract as any).picClient || '—'}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Contract Details */}
                <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-green-200">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-green-900">
                      <FileText className="w-5 h-5" />
                      Detail Kontrak
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                      <div>
                        <p className="text-xs text-gray-600 mb-1">Nomor Kontrak</p>
                        <p className="font-semibold text-gray-900">{contract.contractNumber}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-600 mb-1">Produk/Layanan</p>
                        <p className="font-semibold text-gray-900">{contract.product || '-'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-600 mb-1">Signed By</p>
                        <p className="font-semibold text-gray-900">{contract.signedBy}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-600 mb-1">Sales Person</p>
                        <p className="font-semibold text-gray-900">{contract.salesPerson}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Timeline Dates */}
              <Card className="bg-gradient-to-br from-[#EEF7F5] to-pink-50 border-[#C3DDD9]">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-[#012D29]">
                    <Calendar className="w-5 h-5" />
                    Timeline
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <p className="text-xs text-gray-600 mb-1">Tanggal Mulai</p>
                      <p className="font-semibold text-gray-900">
                        {contract.startDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-600 mb-1">Tanggal Berakhir</p>
                      <p className="font-semibold text-gray-900">
                        {contract.endDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-600 mb-1">Total Durasi</p>
                      <p className="font-semibold text-gray-900">{totalDays} hari ({Math.round(totalDays / 30)} bulan)</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Estimasi risiko berdasarkan data kontrak */}
              <Card className="bg-gradient-to-br from-orange-50 to-red-50 border-orange-200">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-orange-900">
                    <Shield className="w-5 h-5" />
                    Estimasi risiko berdasarkan data kontrak
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-4 mb-4">
                    <div className={`h-16 w-16 rounded-xl bg-gradient-to-br ${getRiskLevelColor(riskScore)} flex items-center justify-center`}>
                      <span className="text-white font-bold text-2xl">{riskScore}</span>
                    </div>
                    <div className="flex-1">
                      <Badge className={`${riskLevel.color} mb-2`}>{riskLevel.text}</Badge>
                      <p className="text-sm text-gray-600">
                        {riskScore >= 61 && 'High risk contract requires immediate attention and mitigation plan.'}
                        {riskScore >= 31 && riskScore < 61 && 'Medium risk level, monitor closely for any changes.'}
                        {riskScore < 31 && 'Low risk profile, contract is in good standing.'}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

            </TabsContent>

            {/* DOCUMENTS TAB */}
            <TabsContent value="documents" className="space-y-4 mt-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <FileText className="w-5 h-5" />
                    Contract Documents
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="mb-3 text-sm">Ringkasan berisi data CRM. Dokumen asli bertanda tangan tidak tersedia di sini.</p>
                  <Button onClick={() => downloadContract(contract)}>Unduh ringkasan PDF</Button>
                </CardContent>
              </Card>
            </TabsContent>

          </Tabs>
        </div>

        {/* FOOTER ACTIONS */}
        <div className="border-t px-6 py-4 bg-gray-50 flex justify-between">
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => downloadContract(contract)}
            >
              <Download className="w-4 h-4 mr-2" />
              Unduh ringkasan PDF
            </Button>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button
              className="bg-gradient-to-r from-[#013E37] to-[#025C52] hover:from-[#013E37] hover:to-[#013E37]"
              onClick={onEdit}
            >
              <Edit2 className="w-4 h-4 mr-2" />
              Edit Contract
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}