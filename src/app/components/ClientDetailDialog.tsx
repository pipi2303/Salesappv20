import {ClientActions} from './ClientActions';
import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/app/components/ui/dialog';
import { Button } from '@/app/components/ui/button';
import { Badge } from '@/app/components/ui/badge';
import {
  X, Check, Mail, Phone, MapPin, Calendar, Briefcase, 
  Shield, Building2, FileText, Hospital, Users, Package,
  Sparkles, Target, Lightbulb, Clipboard, MessageSquare, Send, ChevronDown, ChevronUp,
  Percent, Clock, AlertCircle, Network, Brain
} from 'lucide-react';
import { ClientOrgTreePanel } from '@/app/components/ClientOrgTreePanel';
import { ClientIntelligencePanel } from '@/app/components/ClientIntelligencePanel';
import { ClientCommunicationsPanel } from '@/app/components/ClientCommunicationsPanel';

import type { Client } from '@/types/client';

interface ClientDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: Client | null;
  onEdit: () => void;
}

export function ClientDetailDialog({ open, onOpenChange, client, onEdit }: ClientDetailDialogProps) {
  const [expandedSections, setExpandedSections] = useState({
    informasiDasar: true,  // Default open
    profilingTeknis: false,
    pengambilKeputusan: false,
    produkLangganan: false,
    dokumentasiLegal: false,
    orgTree: false,
    customerIntelligence: false,
  });
  if (!client) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="!max-w-[1100px] w-full max-h-[calc(100%-2rem)] overflow-hidden p-0 flex flex-col [&>button]:hidden">
          {/* Hidden Accessibility Headers */}
          <DialogHeader className="sr-only">
            <DialogTitle>{client.nama_entitas} - Detail Client</DialogTitle>
            <DialogDescription>
              Informasi lengkap client termasuk data entitas, profiling teknis, decision maker, subscription, dan legal
            </DialogDescription>
          </DialogHeader>

          {/* Gradient Header */}
          <div className="relative bg-[#013E37] px-5 py-3 text-white flex-shrink-0">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-4">
                <div className="relative">
                  <div className="h-16 w-16 rounded-xl bg-white shadow-lg flex items-center justify-center">
                    <span className="text-2xl font-bold bg-gradient-to-br from-[#013E37] to-[#025C52] bg-clip-text text-transparent">
                      {client.nama_entitas?.charAt(0) || 'C'}
                    </span>
                  </div>
                  <div className="absolute -bottom-1 -right-1 h-6 w-6 rounded-full bg-green-500 border-2 border-white flex items-center justify-center">
                    <Check className="h-3 w-3 text-white" />
                  </div>
                </div>
                <div className="text-white">
                  <h2 className="text-xl font-bold mb-0.5">{client.nama_entitas}</h2>
                  <p className="text-white/70 text-sm mb-2">{client.kategori_client}</p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className="bg-white/20 hover:bg-white/30 text-white border-white/30 text-xs">
                      {client.paket_aktif || 'No Package'}
                    </Badge>
                    <Badge className={`${client.status_kontrak === 'Active' ? 'bg-green-500/90' : client.status_kontrak === 'Expired' ? 'bg-red-500/90' : 'bg-yellow-500/90'} text-white border-0 text-xs`}>
                      {client.status_kontrak || 'No Status'}
                    </Badge>
                    <Badge className="bg-white/20 hover:bg-white/30 text-white border-white/30 text-xs">
                      {client.status_hubungan || 'No Relation'}
                    </Badge>
                  </div>
                </div>
              </div>
              <button
                onClick={() => onOpenChange(false)}
                className="w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Content */}
          <div className="px-6 py-4 space-y-5 overflow-y-auto flex-1">
            {/* Quick Info Cards */}
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-gradient-to-br bg-[#EEF7F5] rounded-lg p-4 border border-blue-100">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-blue-600 flex items-center justify-center flex-shrink-0">
                    <Clipboard className="h-5 w-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-gray-500">ID Client</p>
                    <p className="font-bold text-gray-900 truncate">{client.id_customer || '-'}</p>
                  </div>
                </div>
              </div>

              <div className="bg-gradient-to-br from-emerald-50 to-[#EEF7F5] rounded-lg p-4 border border-emerald-100">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-emerald-600 flex items-center justify-center flex-shrink-0">
                    <Phone className="h-5 w-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-gray-500">Nomor Telepon</p>
                    <p className="font-bold text-gray-900 truncate">{client.nomor_telepon || '-'}</p>
                  </div>
                </div>
              </div>

              <div className="bg-gradient-to-br from-[#EEF7F5] to-pink-50 rounded-lg p-4 border border-[#DFF0EC]">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-[#013E37] flex items-center justify-center flex-shrink-0">
                    <Users className="h-5 w-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-gray-500">Vendor Sebelumnya</p>
                    <p className="font-bold text-gray-900 truncate">{client.vendor_sebelumnya || '-'}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Informasi Dasar */}
            <div className="bg-gradient-to-br from-emerald-50 to-[#EEF7F5] rounded-xl p-6 border border-emerald-100">
              <div className="flex items-center gap-3 mb-5">
                <div className="h-10 w-10 rounded-lg bg-emerald-600 flex items-center justify-center">
                  <Building2 className="h-5 w-5 text-white" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-gray-900 leading-none">Informasi Dasar</h3>
                  <p className="text-[10px] text-emerald-700 mt-1 uppercase tracking-wider font-semibold opacity-70">IDENTITAS & DATA KONTAK UTAMA</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Clipboard className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">ID Client</p>
                      <p className="font-semibold text-gray-900">{client.id_customer || '-'}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Hospital className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Kategori Client</p>
                      <p className="font-semibold text-gray-900">{client.kategori_client}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Building2 className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Nama Entitas</p>
                      <p className="font-semibold text-gray-900">{client.nama_entitas}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Users className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Pemilik</p>
                      <p className="font-semibold text-gray-900">{client.owner || '-'}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Mail className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Email Resmi</p>
                      <p className="font-semibold text-gray-900 break-all">{client.email_resmi || '-'}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Hospital className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Sektor Kepemilikan</p>
                      <p className="font-semibold text-gray-900">{(client as any).sektor_client || '-'}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Alamat Penagihan (Billing)</p>
                      <p className="font-semibold text-gray-900">
                        {(client as any).alamat_penagihan || client.alamat_lengkap || '-'}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Alamat Kunjungan / Pengiriman</p>
                      <p className="font-semibold text-gray-900">
                        {(client as any).alamat_pengiriman || client.alamat_lengkap || '-'}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Koordinat GPS</p>
                      <p className="font-semibold text-gray-900">{client.koordinat_gps || '-'}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Phone className="h-5 w-5 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-500 mb-1">Nomor Telepon</p>
                      <p className="font-semibold text-gray-900">{client.nomor_telepon || '-'}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Riwayat Pengadaan (renamed from "Profiling Teknis & Regulasi" --
                Fase 1 item 5, unify Client data model, 23 Sep 2026: the
                healthcare/BPJS-only fields this section showed (ID
                SatuSehat, ID Faskes BPJS, Status Akreditasi, Volume
                Pasien, Jumlah Tempat Tidur) were removed -- no relevant
                equivalent. Only vendor_sebelumnya (renamed from
                sistem_lama) survives, since it's a real, generic signal
                (who supplied this client before the current supplier) that also now
                feeds AILeadScoring's competition-level factor. */}
            <div className="bg-gradient-to-br from-blue-50 to-[#EEF7F5] rounded-xl border border-blue-100 overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedSections(prev => ({ ...prev, profilingTeknis: !prev.profilingTeknis }))}
                className="w-full flex items-center justify-between px-6 py-4 hover:bg-blue-100/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-blue-600 flex items-center justify-center">
                    <Briefcase className="h-5 w-5 text-white" />
                  </div>
                  <div className="text-left">
                    <h3 className="text-xl font-bold text-gray-900 leading-none">Riwayat Pengadaan</h3>
                    <p className="text-[10px] text-blue-700 mt-1 uppercase tracking-wider font-semibold opacity-70">VENDOR / DISTRIBUTOR SEBELUMNYA</p>
                  </div>
                </div>
                {expandedSections.profilingTeknis ? (
                  <ChevronUp className="h-5 w-5 text-blue-600" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-blue-600" />
                )}
              </button>
              
              {expandedSections.profilingTeknis && (
                <div className="px-6 pb-6 pt-2">
                  <div className="bg-white rounded-lg p-4">
                    <div className="flex items-start gap-3">
                      <Briefcase className="h-5 w-5 text-blue-600 mt-0.5" />
                      <div>
                        <p className="text-sm text-gray-500 mb-1">Vendor/Distributor Sebelumnya</p>
                        <p className="font-semibold text-gray-900">{client.vendor_sebelumnya || '-'}</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Data Pengambil Keputusan */}
            <div className="bg-gradient-to-br from-[#EEF7F5] to-pink-50 rounded-xl border border-[#DFF0EC] overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedSections(prev => ({ ...prev, pengambilKeputusan: !prev.pengambilKeputusan }))}
                className="w-full flex items-center justify-between px-6 py-4 hover:bg-[#DFF0EC]/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-[#013E37] flex items-center justify-center">
                    <Users className="h-5 w-5 text-white" />
                  </div>
                  <div className="text-left">
                    <h3 className="text-xl font-bold text-gray-900 leading-none">Data Pengambil Keputusan</h3>
                    <p className="text-[10px] text-[#013E37] mt-1 uppercase tracking-wider font-semibold opacity-70">PROFIL PIC & STATUS RELASI BISNIS</p>
                  </div>
                </div>
                {expandedSections.pengambilKeputusan ? (
                  <ChevronUp className="h-5 w-5 text-[#013E37]" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-[#013E37]" />
                )}
              </button>
              
              {expandedSections.pengambilKeputusan && (
                <div className="px-6 pb-6 pt-2">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Users className="h-5 w-5 text-[#013E37] mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Nama PIC</p>
                          <p className="font-semibold text-gray-900">{client.nama_pic || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Briefcase className="h-5 w-5 text-[#013E37] mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Jabatan PIC</p>
                          <p className="font-semibold text-gray-900">{client.jabatan_pic || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Phone className="h-5 w-5 text-[#013E37] mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">WhatsApp PIC</p>
                          <p className="font-semibold text-gray-900">{client.whatsapp_pic || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Shield className="h-5 w-5 text-[#013E37] mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Status Hubungan</p>
                          <Badge variant={client.status_hubungan === 'Hot' ? 'default' : 'secondary'} className="mt-1">
                            {client.status_hubungan || '-'}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Organisation Tree / Influence Map -- Bab 16.5 (24 Sep 2026) */}
            <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-xl border border-indigo-100 overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedSections(prev => ({ ...prev, orgTree: !prev.orgTree }))}
                className="w-full flex items-center justify-between px-6 py-4 hover:bg-indigo-100/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-indigo-600 flex items-center justify-center">
                    <Network className="h-5 w-5 text-white" />
                  </div>
                  <div className="text-left">
                    <h3 className="text-xl font-bold text-gray-900 leading-none">Organisation Tree & Influence Map</h3>
                    <p className="text-[10px] text-indigo-700 mt-1 uppercase tracking-wider font-semibold opacity-70">STRUKTUR, PERAN, DAN KEDEKATAN HUBUNGAN</p>
                  </div>
                </div>
                {expandedSections.orgTree ? (
                  <ChevronUp className="h-5 w-5 text-indigo-600" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-indigo-600" />
                )}
              </button>

              {expandedSections.orgTree && client && (
                <div className="px-6 pb-6 pt-2">
                  <ClientOrgTreePanel clientId={client.id} />
                </div>
              )}
            </div>

            {/* Customer Intelligence -- Bab 16.5 (24 Sep 2026) */}
            <div className="bg-gradient-to-br from-cyan-50 to-teal-50 rounded-xl border border-cyan-100 overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedSections(prev => ({ ...prev, customerIntelligence: !prev.customerIntelligence }))}
                className="w-full flex items-center justify-between px-6 py-4 hover:bg-cyan-100/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-cyan-700 flex items-center justify-center">
                    <Brain className="h-5 w-5 text-white" />
                  </div>
                  <div className="text-left">
                    <h3 className="text-xl font-bold text-gray-900 leading-none">Customer Intelligence</h3>
                    <p className="text-[10px] text-cyan-700 mt-1 uppercase tracking-wider font-semibold opacity-70">INFORMASI INTERNAL & EKSTERNAL CALON CUSTOMER</p>
                  </div>
                </div>
                {expandedSections.customerIntelligence ? (
                  <ChevronUp className="h-5 w-5 text-cyan-700" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-cyan-700" />
                )}
              </button>

              {expandedSections.customerIntelligence && client && (
                <div className="px-6 pb-6 pt-2">
                  <ClientIntelligencePanel clientId={client.id} client={client} />
                </div>
              )}
            </div>

            {/* Status Produk & Langganan */}
            <div className="bg-gradient-to-br from-orange-50 to-amber-50 rounded-xl border border-orange-100 overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedSections(prev => ({ ...prev, produkLangganan: !prev.produkLangganan }))}
                className="w-full flex items-center justify-between px-6 py-4 hover:bg-orange-100/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-orange-600 flex items-center justify-center">
                    <Package className="h-5 w-5 text-white" />
                  </div>
                  <div className="text-left">
                    <h3 className="text-xl font-bold text-gray-900 leading-none">Status Produk & Langganan</h3>
                    <p className="text-[10px] text-orange-700 mt-1 uppercase tracking-wider font-semibold opacity-70">DETAIL PAKET & KONTRAK LANGGANAN</p>
                  </div>
                </div>
                {expandedSections.produkLangganan ? (
                  <ChevronUp className="h-5 w-5 text-orange-600" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-orange-600" />
                )}
              </button>
              
              {expandedSections.produkLangganan && (
                <div className="px-6 pb-6 pt-2">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Package className="h-5 w-5 text-orange-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Paket Aktif</p>
                          <p className="font-semibold text-gray-900">{client.paket_aktif || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Briefcase className="h-5 w-5 text-orange-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Modul Tambahan</p>
                          <p className="font-semibold text-gray-900">{client.modul_tambahan || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Shield className="h-5 w-5 text-orange-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Status Subscription</p>
                          <Badge variant="outline" className="mt-1">
                            {client.status_subscription || '-'}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Shield className="h-5 w-5 text-orange-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Status Kontrak</p>
                          <Badge variant={client.status_kontrak === 'Active' ? 'default' : 'secondary'} className="mt-1">
                            {client.status_kontrak || '-'}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <FileText className="h-5 w-5 text-orange-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Total Nilai Kontrak (ACV)</p>
                          <p className="font-semibold text-gray-900">{client.total_nilai_kontrak || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Calendar className="h-5 w-5 text-orange-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Tanggal Mulai Langganan</p>
                          <p className="font-semibold text-gray-900">{client.tanggal_mulai_langganan || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Calendar className="h-5 w-5 text-orange-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Tanggal Habis Kontrak</p>
                          <p className="font-semibold text-gray-900">{client.tanggal_habis_kontrak || '-'}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <section className="rounded-xl border p-5">
              <h3 className="font-semibold">Diskon klien</h3>
              <p>{client.discount ?? 0}% · {client.discount_approval_status || 'Belum ada pengajuan'}</p>
              <p className="text-sm text-gray-600">Buka Edit Data untuk mengelola pengajuan diskon.</p>
            </section>

            {/* Dokumentasi Legal & Compliance */}
            <div className="bg-gradient-to-br from-red-50 to-rose-50 rounded-xl border border-red-100 overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedSections(prev => ({ ...prev, dokumentasiLegal: !prev.dokumentasiLegal }))}
                className="w-full flex items-center justify-between px-6 py-4 hover:bg-red-100/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-red-600 flex items-center justify-center">
                    <FileText className="h-5 w-5 text-white" />
                  </div>
                  <div className="text-left">
                    <h3 className="text-xl font-bold text-gray-900 leading-none">Dokumentasi Legal & Compliance</h3>
                    <p className="text-[10px] text-red-700 mt-1 uppercase tracking-wider font-semibold opacity-70">VERIFIKASI NPWP & ADMINISTRASI KONTRAK</p>
                  </div>
                </div>
                {expandedSections.dokumentasiLegal ? (
                  <ChevronUp className="h-5 w-5 text-red-600" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-red-600" />
                )}
              </button>
              
              {expandedSections.dokumentasiLegal && (
                <div className="px-6 pb-6 pt-2">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <FileText className="h-5 w-5 text-red-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">File Kontrak Digital</p>
                          <p className="font-semibold text-gray-900 break-all">{client.file_kontrak_digital || '-'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Shield className="h-5 w-5 text-red-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">Status E-Sign</p>
                          <Badge variant={client.status_esign === 'Verified' ? 'default' : 'secondary'} className="mt-1">
                            {client.status_esign || '-'}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <FileText className="h-5 w-5 text-red-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-500 mb-1">NPWP</p>
                          <p className="font-semibold text-gray-900">{client.npwp || '-'}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Komunikasi -- Bab 16.5 lanjutan (24 Sep 2026): diekstrak ke ClientCommunicationsPanel */}
            <ClientCommunicationsPanel clientId={client.id} />

            <section className="rounded-xl border p-5 space-y-3">
              <h3 className="font-semibold">Tindakan klien</h3>
              <ClientActions key={client.id} client={client}/>
            </section>
          </div>

          {/* Footer Actions */}
          <div className="flex justify-end gap-2.5 px-6 py-3 border-t bg-white flex-shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="min-w-20 h-8 text-sm font-medium border-gray-300 hover:bg-gray-50"
            >
              Cancel
            </Button>
            <Button
              onClick={onEdit}
              className="min-w-28 h-8 text-sm font-semibold bg-[#013E37] hover:bg-[#025C52] text-white shadow-md transition-colors"
            >
              <Building2 className="w-4 h-4 mr-2" />
              Edit Data
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}