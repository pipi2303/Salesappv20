import {csv} from './SalesControls';
import {BrandSettings} from './BrandSettings';
import { brand } from '@/app/config/business';
import { IssueCode } from './PasswordRecovery';
import React, { useState, useEffect } from 'react';
import { Shield, Users as UsersIcon, Key, FileText, Plus, Search, Edit2, Trash2, Eye, UserPlus, Settings, Activity, Lock, Unlock, RefreshCw, Palette, Globe, Server, Database, BellRing, Smartphone, Cloud, ChevronRight, CheckCircle2, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/app/components/ui/card';
import { StatCard, type StatCardData } from '@/app/components/ui/stat-card';
import { Button } from '@/app/components/ui/button';
import { Input } from '@/app/components/ui/input';
import { Badge } from '@/app/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/app/components/ui/dialog';
import { Label } from '@/app/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/select';
import { Switch } from '@/app/components/ui/switch';
import { useConfirm } from '@/app/components/ui/confirm-dialog';
import type { AppUser, UserRole } from '@/types/user';
import type { AuditLogEntry as RawAuditLogEntry } from '@/types/auditLog';
import { usersRepository } from '@/services/usersRepository';
import { auditLogRepository } from '@/services/auditLogRepository';
import { useAuth } from '@/app/contexts/AuthContext';
import { toast } from 'sonner';

// Bab 10 gap #4 (23 Sep 2026): the real login Role enum
// (prisma/schema.prisma), paired with the human-readable label
// AuthContext.tsx's ROLE_LABELS already uses elsewhere in this app.
const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
  { value: 'SALES_MANAGER', label: 'Sales Manager' },
  { value: 'SALES_EXECUTIVE', label: 'Sales Executive' },
  { value: 'SALES_REPRESENTATIVE', label: 'Sales Representative' },
  { value: 'MASTER_DATA_ADMIN', label: 'Master Data Admin' },
];
function roleLabel(role: string): string {
  return ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role;
}

interface Role {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  userCount: number;
  color: string;
}

// Bab 10 #3 (23 Sep 2026): this used to have an `ipAddress` field and a
// `status` fabricated from nothing (the dummy array below just typed one
// in per row) -- neither is data this app actually captures (no
// per-request IP logging, and every real entry logAudit() writes IS a
// completed action, there's no in-between "warning" state). `status`
// here is instead DERIVED from the action label (reject -> warning,
// login.failed -> failed, everything else -> success), and `ipAddress`
// is dropped entirely rather than showing a fake one.
interface AuditLog {
  id: string;
  user: string;
  action: string;
  resource: string;
  timestamp: Date;
  status: 'success' | 'failed' | 'warning';
  details?: string;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'login': 'Login berhasil',
  'login.failed': 'Login gagal',
  'logout': 'Logout',
  'distributor.approve': 'Approve distributor',
  'distributor.reject': 'Reject distributor',
  'store.approve': 'Approve toko',
  'store.reject': 'Reject toko',
  'client.approve': 'Approve client',
  'client.reject': 'Reject client',
  'discount.approve': 'Approve diskon',
  'discount.reject': 'Reject diskon',
  'discount.counter-offer': 'Counter-offer diskon',
  'user.role': 'Perubahan role',
  'user.rename': 'Perubahan nama',
  'user.password_reset': 'Reset password oleh admin',
  'user.sessions_revoked': 'Pencabutan sesi',
  'recovery.issue': 'Pembuatan kode pemulihan',
  'recovery.complete': 'Pemulihan password selesai',
  'user.create': 'Buat pengguna baru',
  'user.deactivate': 'Nonaktifkan pengguna',
  'user.activate': 'Aktifkan pengguna',
};

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  User: 'Auth & Pengguna',
  Distributor: 'Distributor',
  Store: 'Toko',
  Client: 'Client',
  DiscountApprovalRequest: 'Discount Approval',
};

function auditStatusForAction(action: string): 'success' | 'failed' | 'warning' {
  if (action.endsWith('.failed')) return 'failed';
  if (action.endsWith('.reject')) return 'warning';
  return 'success';
}

function auditDetails(entry: RawAuditLogEntry): string | undefined {
  const after = entry.afterJson as Record<string, unknown> | null;
  if (entry.action === 'user.role') return `${entry.entityId} · ${entry.beforeJson?.role} → ${after?.role}`;
  if (entry.action === 'user.sessions_revoked') return `${entry.entityId} · ${after?.count} sesi`;
  if (entry.action.startsWith('user.') || entry.action.startsWith('recovery.')) return entry.entityId;
  const note = after?.rejectionNote ?? after?.comment;
  return typeof note === 'string' && note.trim() ? note : undefined;
}

function toAuditLog(entry: RawAuditLogEntry): AuditLog {
  return {
    id: entry.id,
    user:
      entry.actor?.name ||
      entry.actor?.email ||
      (entry.action === 'login.failed' ? entry.entityId : 'Sistem'),
    action: AUDIT_ACTION_LABELS[entry.action] ?? entry.action,
    resource: AUDIT_ENTITY_LABELS[entry.entityType] ?? entry.entityType,
    timestamp: new Date(entry.createdAt),
    status: auditStatusForAction(entry.action),
    details: auditDetails(entry),
  };
}

const emptyUserForm = { managerId: '', name: '', email: '', role: '' as UserRole | '', password: '', isActive: true };

type PermissionRoles = UserRole[] | 'all';

interface ModulePermission {
  module: string;
  actions: { label: string; roles: PermissionRoles }[];
}

// Bab 10 #3 (23 Sep 2026): this replaces a 24-switch grid of made-up
// permission labels (Math.random() decided which were "on") with the
// REAL authorization rules this app enforces, read by hand off every
// requireRole()/requireAuth() call in api/handler.ts. There is no
// generic Permission model here -- authorization is hardcoded per
// endpoint -- so this table is a manually-kept mirror of that code, not
// a live query against it; if a future PR changes a requireRole() call,
// this table needs a matching edit (flagged in MEMORY.md).
const MODULE_PERMISSIONS: ModulePermission[] = [
  { module: 'Distributor', actions: [
    { label: 'Ajukan baru & edit data', roles: 'all' },
    { label: 'Approve / reject pengajuan', roles: ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'] },
    { label: 'Hapus', roles: ['SUPER_ADMIN', 'MASTER_DATA_ADMIN'] },
  ] },
  { module: 'Toko', actions: [
    { label: 'Ajukan baru & edit data', roles: 'all' },
    { label: 'Approve / reject pengajuan', roles: ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'] },
    { label: 'Hapus', roles: ['SUPER_ADMIN', 'MASTER_DATA_ADMIN'] },
  ] },
  { module: 'Client', actions: [
    { label: 'Putuskan diskon profil klien di atas 20%', roles: ['SUPER_ADMIN'] },
    { label: 'Lihat semua klien', roles: ['SUPER_ADMIN','MASTER_DATA_ADMIN'] },
    { label: 'Ajukan dan edit klien yang dapat diakses', roles: 'all' },
    { label: 'Approve / reject pengajuan', roles: ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'] },
    { label: 'Hapus', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
  ] },
  { module: 'Lead', actions: [
    { label: 'Lihat wilayah dan lead tim', roles: ['SUPER_ADMIN','SALES_MANAGER'] },
    { label: 'Buat & edit data', roles: 'all' },
    { label: 'Hapus', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
  ] },
  { module: 'Opportunity', actions: [
    { label: 'Buat data', roles: 'all' },
    { label: 'Edit dan catat aktivitas sendiri', roles: 'all' },
    { label: 'Edit data tim & hapus', roles: ['SUPER_ADMIN','SALES_MANAGER'] },
  ] },
  { module: 'Penawaran', actions: [
    { label: 'Buat dan edit penawaran sendiri', roles: 'all' },
    { label: 'Edit data tim & hapus', roles: ['SUPER_ADMIN','SALES_MANAGER'] },
  ] },
  { module: 'Produk', actions: [
    { label: 'Buat & edit data', roles: ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'] },
    { label: 'Hapus', roles: ['SUPER_ADMIN', 'MASTER_DATA_ADMIN'] },
  ] },
  { module: 'Sales Rep', actions: [
    { label: 'Buat, edit & hapus sales tanpa komisi atau target', roles: ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'] },
    { label: 'Ubah email sales', roles: ['SUPER_ADMIN'] },
  ] },
  { module: 'Target Kinerja (KPI)', actions: [
    { label: 'Buat & edit target non-individu', roles: 'all' },
    { label: 'Kelola target individu & hapus target', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
  ] },
  { module: 'Kontrak', actions: [
    { label: 'Buat dan edit kontrak sendiri', roles: 'all' },
    { label: 'Kelola kontrak tim dan hapus', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
  ] },
  { module: 'Komisi', actions: [
    { label: 'Lihat komisi pribadi', roles: ['SUPER_ADMIN','SALES_MANAGER','SALES_EXECUTIVE','SALES_REPRESENTATIVE'] },
    { label: 'Lihat tim, ekspor dan konfirmasi pembayaran', roles: ['SUPER_ADMIN','SALES_MANAGER'] },
    { label: 'Buat data', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
    { label: 'Hapus', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
  ] },
  { module: 'Tugas (Task)', actions: [
    { label: 'Buat, edit & check-in tugas sendiri', roles: 'all' },
    { label: 'Edit, check-in tim & hapus', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
  ] },
  { module: 'Wilayah (Territory)', actions: [
    { label: 'Buat, edit & hapus data', roles: ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'] },
  ] },
  { module: 'Discount Approval', actions: [
    { label: 'Ajukan diskon', roles: 'all' },
    { label: 'Persetujuan tahap 2 untuk diskon di atas 10%', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
    { label: 'Persetujuan lanjutan di atas 20% dan 30%', roles: ['SUPER_ADMIN'] },
    { label: 'Hapus pengajuan', roles: ['SUPER_ADMIN', 'SALES_MANAGER'] },
  ] },
  { module: 'Manajemen Pengguna', actions: [
    { label: 'Lihat daftar pengguna', roles: ['SUPER_ADMIN','SALES_MANAGER','MASTER_DATA_ADMIN'] },
    { label: 'Buat, edit & nonaktifkan user', roles: ['SUPER_ADMIN'] },
  ] },
  { module: 'Audit Log', actions: [
    { label: 'Lihat audit log', roles: ['SUPER_ADMIN'] },
  ] },
];

function roleCan(roles: PermissionRoles, role: UserRole): boolean {
  return roles === 'all' || roles.includes(role);
}

export function AdminSystem() {
  const { user, logout } = useAuth();
  const confirm = useConfirm();
  const [activeTab, setActiveTab] = useState('users');
  const [users, setUsers] = useState<AppUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isUserDialogOpen, setIsUserDialogOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [formError,setFormError] = useState('');
  const lastAdmin = selectedUser?.isActive && selectedUser.role === 'SUPER_ADMIN' &&
    users.filter(u=>u.isActive && u.role==='SUPER_ADMIN').length === 1;
  const [userFormData, setUserFormData] = useState(emptyUserForm);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);

  useEffect(() => {
    fetchAdminData();
  }, []);

  // Bab 10 #3 (23 Sep 2026): both users and audit logs now come from
  // real endpoints -- /api/users (Bab 10 #4, done earlier) and
  // /api/audit-logs (this round's targeted instrumentation: login/
  // logout, every approve/reject decision, and user create/deactivate/
  // activate -- see logAudit() in api/handler.ts). This is NOT full
  // instrumentation of every mutation in the app, by deliberate scope
  // decision -- see MEMORY.md.
  const fetchAdminData = async () => {
    try {
      setLoading(true);
      const [usersResult, auditResult] = await Promise.all([
        usersRepository.getAll(),
        auditLogRepository.getRecent(),
      ]);
      if (usersResult.success) {
        setUsers(usersResult.data || []);
      } else {
        toast.error(usersResult.error || 'Gagal memuat daftar pengguna');
      }

      if (auditResult.success) {
        setVisible(10); setMore(auditResult.data?.length===100); setLogError('');
        setAuditLogs((auditResult.data || []).map(toAuditLog));
      } else {
        toast.error(auditResult.error || 'Gagal memuat audit log');
      }
    } catch (error) {
      console.error('Error loading admin data:', error);
      toast.error('Gagal memuat data administrasi');
    } finally {
      setLoading(false);
    }
  };

  const openCreateUser = () => {
    setSelectedUser(null);
    setUserFormData(emptyUserForm);
    setFormError('');
    setIsUserDialogOpen(true);
  };

  const openEditUser = (u: AppUser) => {
    setSelectedUser(u);
    setUserFormData({ managerId: u.managerId ?? "", name: u.name, email: u.email, role: u.role, password: '', isActive: u.isActive });
    setFormError('');
    setIsUserDialogOpen(true);
  };

  const handleSubmitUser = async () => {
    if (!userFormData.name.trim() || !userFormData.email.trim() || !userFormData.role) {
      setFormError('Nama, email, dan role wajib diisi');
      return;
    }
    if (!selectedUser && userFormData.password.length < 8) {
      setFormError('Password minimal 8 karakter');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      const result = selectedUser
        ? await usersRepository.update(selectedUser.id, {
            name: userFormData.name,
            role: userFormData.role as UserRole,
            managerId: userFormData.managerId || null,
            ...(userFormData.password ? { password: userFormData.password } : {}),
          })
        : await usersRepository.create({
            name: userFormData.name,
            email: userFormData.email,
            role: userFormData.role as UserRole,
            managerId: userFormData.managerId || null,
            password: userFormData.password,
          });
      if (result.success) {
        toast.success(selectedUser ? 'Pengguna berhasil diperbarui' : 'Pengguna baru berhasil ditambahkan');
        setIsUserDialogOpen(false);
        setSelectedUser(null);
        setUserFormData(emptyUserForm);
        if (selectedUser && selectedUser.id === user?.id &&
            (userFormData.password || selectedUser.role !== userFormData.role)) {
          await logout();
          return;
        }
        fetchAdminData();
      } else {
        setFormError(result.error || 'Gagal menyimpan pengguna');
      }
    } finally {
      setSaving(false);
    }
  };

  // No DELETE on /api/users by design (see api/handler.ts's handleUsers
  // header) -- toggling isActive is how an account gets disabled/
  // re-enabled without destroying its audit trail.
  const handleToggleActive = async (u: AppUser) => {
    const action = u.isActive ? 'menonaktifkan' : 'mengaktifkan kembali';
    if (!(await confirm(`Apakah Anda yakin ingin ${action} akun "${u.name}"?`, { variant: u.isActive ? 'destructive' : 'default', confirmText: u.isActive ? 'Nonaktifkan' : 'Aktifkan' }))) return;
    const result = await usersRepository.update(u.id, { isActive: !u.isActive });
    if (result.success) {
      toast.success(u.isActive ? 'Akun dinonaktifkan' : 'Akun diaktifkan kembali');
      fetchAdminData();
    } else {
      toast.error(result.error || 'Gagal mengubah status akun');
    }
  };

  // Roles & Permissions tab: role list is illustrative (this app has no
  // generic Permission model -- authorization is enforced per-endpoint via
  // requireRole() in api/handler.ts, not a configurable matrix), but the
  // 5 roles and their user counts are the real login Role enum + real
  // counts from the users just fetched above.
  const roles: Role[] = [
    { id: 'SUPER_ADMIN', name: 'Super Admin', description: 'Akses penuh ke seluruh sistem dan konfigurasi global.', permissions: ['all'], userCount: users.filter(u => u.role === 'SUPER_ADMIN').length, color: 'bg-red-500' },
    { id: 'SALES_MANAGER', name: 'Sales Manager', description: 'Kelola tim, lihat laporan tim, dan setujui diskon/approval data.', permissions: ['view_reports', 'manage_team', 'approve_discounts'], userCount: users.filter(u => u.role === 'SALES_MANAGER').length, color: 'bg-[#013E37]' },
    { id: 'SALES_EXECUTIVE', name: 'Sales Executive', description: 'Kelola lead dan opportunity pribadi, buat penawaran harga.', permissions: ['manage_leads', 'create_quotes'], userCount: users.filter(u => u.role === 'SALES_EXECUTIVE').length, color: 'bg-blue-500' },
    { id: 'SALES_REPRESENTATIVE', name: 'Sales Representative', description: 'Kunjungan lapangan, check-in toko/distributor, input lead retail.', permissions: ['manage_leads', 'field_visits'], userCount: users.filter(u => u.role === 'SALES_REPRESENTATIVE').length, color: 'bg-sky-500' },
    { id: 'MASTER_DATA_ADMIN', name: 'Master Data Admin', description: 'Kelola data master (produk, wilayah, distributor/toko) dan approval terkait.', permissions: ['manage_master_data', 'approve_records'], userCount: users.filter(u => u.role === 'MASTER_DATA_ADMIN').length, color: 'bg-amber-500' },
  ];

  const [status,setStatus]=useState('');
  const [visible,setVisible]=useState(10);
  const [more,setMore]=useState(true);
  const [paging,setPaging]=useState(false);
  const [logError,setLogError]=useState('');
  async function nextLogs(){
    if(visible<auditLogs.length){setVisible(n=>n+10);return}
    setPaging(true);
    setLogError('');
    const result=await auditLogRepository.getRecent(auditLogs[auditLogs.length-1]?.id);
    if(result.success && result.data){
      setMore(result.data.length===100);
      setAuditLogs(prev=>prev.concat(result.data!.map(toAuditLog)));
      setVisible(n=>n+10);
    } else setLogError('Log tidak dapat dimuat.');
    setPaging(false);
  }
  const filteredUsers = users.filter(u => (!status || String(u.isActive)===status) && (
    u.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    u.email.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'success': return <CheckCircle2 className="h-4 w-4 text-green-500" />;
      case 'failed': return <AlertCircle className="h-4 w-4 text-red-500" />;
      case 'warning': return <Activity className="h-4 w-4 text-amber-500" />;
      default: return null;
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] gap-4">
        <div className="relative">
          <div className="h-16 w-16 rounded-full border-4 border-gray-200 border-t-[#013E37] animate-spin"></div>
          <Shield className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-[#013E37]" />
        </div>
        <p className="text-gray-500 font-medium animate-pulse">Menyiapkan Sistem Administrasi...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      {/* Premium Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-2 border-b border-gray-100">
        <div>
          <h1 className="text-2xl font-bold text-[#013E37]">
            Admin Control Center
          </h1>
          <p className="text-sm font-medium text-gray-500 mt-2 uppercase tracking-[0.2em] flex items-center gap-2">
            <Server className="h-4 w-4" /> Management & Security Monitoring
          </p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" className="gap-2 border-gray-200" onClick={fetchAdminData}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
          <Button className="bg-[#013E37] hover:bg-[#025C52] text-white shadow-lg shadow-emerald-900/20 gap-2" onClick={openCreateUser}>
            <UserPlus className="h-4 w-4" /> Tambah User Baru
          </Button>
        </div>
      </div>

      {/* Stats Dashboard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {([
          { label: 'Total Pengguna', value: users.length, icon: UsersIcon, color: 'text-blue-600', bg: 'bg-blue-50' },
          { label: 'User Aktif', value: users.filter(u => u.isActive).length, icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-50' },
          { label: 'System Health', value: '99.9%', icon: Activity, color: 'text-amber-600', bg: 'bg-amber-50' },
          { label: 'Audit Log 24h', value: auditLogs.filter((l) => Date.now() - l.timestamp.getTime() < 86400000).length, icon: FileText, color: 'text-[#013E37]', bg: 'bg-[#EEF7F5]' },
        ] as StatCardData[]).map((stat, i) => (
          <StatCard key={stat.label} stat={stat} index={i} />
        ))}
      </div>

      {/* Main Tabs System */}
      <Tabs defaultValue="users" className="w-full space-y-6" onValueChange={setActiveTab}>
        <TabsList className="w-full h-auto p-1 bg-gray-100/50 backdrop-blur-sm rounded-xl border border-gray-200 grid grid-cols-2 lg:grid-cols-4 gap-1">
          <TabsTrigger 
            value="users" 
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-2.5 flex flex-col items-center justify-center text-center transition-all duration-300 min-h-[72px]"
          >
            <div className="flex flex-col items-center justify-center h-full">
              <div className="font-bold text-[10px] sm:text-[11px] uppercase tracking-tight leading-[1.1] mb-1 whitespace-normal">
                User Management
              </div>
              <div className="text-[9px] text-gray-400 font-medium uppercase tracking-widest leading-none opacity-80">
                Kelola Akses Pengguna
              </div>
            </div>
          </TabsTrigger>
          <TabsTrigger 
            value="roles" 
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-2.5 flex flex-col items-center justify-center text-center transition-all duration-300 min-h-[72px]"
          >
            <div className="flex flex-col items-center justify-center h-full">
              <div className="font-bold text-[10px] sm:text-[11px] uppercase tracking-tight leading-[1.1] mb-1 whitespace-normal">
                Roles & Permissions
              </div>
              <div className="text-[9px] text-gray-400 font-medium uppercase tracking-widest leading-none opacity-80">
                Atur Otorisasi Sistem
              </div>
            </div>
          </TabsTrigger>
          <TabsTrigger 
            value="security" 
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-2.5 flex flex-col items-center justify-center text-center transition-all duration-300 min-h-[72px]"
          >
            <div className="flex flex-col items-center justify-center h-full">
              <div className="font-bold text-[10px] sm:text-[11px] uppercase tracking-tight leading-[1.1] mb-1 whitespace-normal">
                Audit & Security
              </div>
              <div className="text-[9px] text-gray-400 font-medium uppercase tracking-widest leading-none opacity-80">
                Monitoring Aktivitas
              </div>
            </div>
          </TabsTrigger>
          <TabsTrigger 
            value="settings" 
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-2.5 flex flex-col items-center justify-center text-center transition-all duration-300 min-h-[72px]"
          >
            <div className="flex flex-col items-center justify-center h-full">
              <div className="font-bold text-[10px] sm:text-[11px] uppercase tracking-tight leading-[1.1] mb-1 whitespace-normal">
                System Settings
              </div>
              <div className="text-[9px] text-gray-400 font-medium uppercase tracking-widest leading-none opacity-80">
                Konfigurasi Global
              </div>
            </div>
          </TabsTrigger>
        </TabsList>

        {/* User Management Content */}
        <TabsContent value="users" className="space-y-4 outline-none">
          <div className="flex flex-col md:flex-row justify-between gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input 
                placeholder="Cari berdasarkan nama atau email..." 
                className="pl-10 h-11 border-gray-200 focus:ring-[#013E37]" 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button disabled={!filteredUsers.length} onClick={()=>csv('pengguna',['Nama','Email','Role','Status'],filteredUsers.map(u=>[u.name,u.email,u.role,u.isActive?'Aktif':'Non-aktif']))} variant="outline" className="h-11 border-gray-200">Export CSV</Button>
              <select aria-label="Filter Status" className="rounded-lg border px-2 text-sm bg-white" value={status} onChange={e=>setStatus(e.target.value)}>
                <option value="">Filter Status</option><option value="true">Aktif</option><option value="false">Non-aktif</option>
              </select>
            </div>
          </div>

          <Card className="border-none shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="px-6 py-4 text-[11px] font-bold text-gray-400 uppercase tracking-widest">Pengguna</th>
                    <th className="px-6 py-4 text-[11px] font-bold text-gray-400 uppercase tracking-widest">Role</th>
                    <th className="px-6 py-4 text-[11px] font-bold text-gray-400 uppercase tracking-widest">Status</th>
                    <th className="px-6 py-4 text-[11px] font-bold text-gray-400 uppercase tracking-widest">Login Terakhir</th>
                    <th className="px-6 py-4 text-[11px] font-bold text-gray-400 uppercase tracking-widest text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-gray-50/50 transition-colors group">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-gradient-to-br from-[#013E37] to-[#02847c] flex items-center justify-center text-white font-bold text-sm">
                            {u.name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-semibold text-gray-900">{u.name}</p>
                            {['SALES_EXECUTIVE','SALES_REPRESENTATIVE'].includes(u.role) &&
                              <p className="text-xs text-gray-600">Atasan · {users.find(m=>m.id===u.managerId)?.name ?? 'Tanpa atasan'}</p>}
                            <p className="text-xs text-gray-500">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <Badge variant="outline" className="border-gray-200 font-medium text-gray-700 bg-white">
                          {roleLabel(u.role)}
                        </Badge>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <div className={`h-2 w-2 rounded-full ${u.isActive ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : 'bg-gray-300'}`}></div>
                          <span className={`text-sm font-medium ${u.isActive ? 'text-emerald-700' : 'text-gray-500'}`}>
                            {u.isActive ? 'Aktif' : 'Non-aktif'}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                          : 'Belum pernah login'}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex justify-end gap-1">
                          {u.isActive && user?.role === 'Super Admin' && user.accessToken && <IssueCode email={u.email} token={user.accessToken} />}
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-gray-400 hover:text-[#013E37]" onClick={() => openEditUser(u)} title="Edit pengguna">
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className={`h-8 w-8 text-gray-400 ${u.isActive ? 'hover:text-red-500' : 'hover:text-emerald-600'}`}
                            onClick={() => handleToggleActive(u)}
                            disabled={u.id === user?.id}
                            title={u.id === user?.id ? 'Tidak bisa menonaktifkan akun sendiri' : (u.isActive ? 'Nonaktifkan' : 'Aktifkan')}
                          >
                            {u.isActive ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredUsers.length === 0 && (
              <div className="py-20 text-center">
                <Search className="h-12 w-12 text-gray-200 mx-auto mb-3" />
                <p className="text-gray-400 font-medium">Tidak ada pengguna ditemukan</p>
              </div>
            )}
          </Card>
        </TabsContent>

        {/* Roles Content */}
        <TabsContent value="roles" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-4">
              <h3 className="text-sm font-black text-gray-400 uppercase tracking-widest px-2">Role List</h3>
              {roles.map((role) => (
                <Card 
                  key={role.id} 
                  className={`cursor-pointer transition-all border-l-4 ${selectedRole?.id === role.id ? 'border-[#013E37] shadow-md ring-1 ring-emerald-100' : 'border-transparent hover:border-gray-200 shadow-sm'}`}
                  onClick={() => setSelectedRole(role)}
                >
                  <CardContent className="p-4">
                    <div className="flex justify-between items-start mb-2">
                      <h4 className="font-bold text-gray-900">{role.name}</h4>
                      <Badge className={`${role.color} text-white border-none text-[10px]`}>{role.userCount} Users</Badge>
                    </div>
                    <p className="text-xs text-gray-500 leading-relaxed line-clamp-2">{role.description}</p>
                  </CardContent>
                </Card>
              ))}
              <p className="text-[11px] text-gray-400 px-2 leading-relaxed">
                5 role di atas adalah seluruh role login yang ada (bukan model yang bisa ditambah bebas) --
                lihat Role enum di skema database.
              </p>
            </div>

            <div className="lg:col-span-8">
              <Card className="border-none shadow-sm h-full">
                <CardHeader className="border-b border-gray-50">
                  <div className="flex justify-between items-center">
                    <div>
                      <CardTitle className="text-xl text-[#013E37]">{selectedRole ? `Izin Akses: ${selectedRole.name}` : 'Pilih Role'}</CardTitle>
                      <CardDescription>
                        Tampilan read-only -- mencerminkan aturan otorisasi yang benar-benar berlaku di backend
                        (requireRole() di api/handler.ts), bukan pengaturan yang bisa diubah dari sini.
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-6">
                  {selectedRole ? (
                    <div className="space-y-3">
                      {MODULE_PERMISSIONS.map((mod) => (
                        <div key={mod.module} className="p-4 bg-gray-50 rounded-xl">
                          <h5 className="text-[11px] font-black text-[#013E37] uppercase tracking-[0.2em] mb-3">{mod.module}</h5>
                          <div className="space-y-2">
                            {mod.actions.map((act) => {
                              const allowed = roleCan(act.roles, selectedRole.id as UserRole);
                              return (
                                <div key={act.label} className="flex items-center justify-between gap-4 py-1.5 border-b border-gray-100 last:border-b-0">
                                  <span className="text-sm text-gray-700">{act.label}</span>
                                  {allowed ? (
                                    <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600">
                                      <CheckCircle2 className="h-4 w-4" /> Diizinkan
                                    </span>
                                  ) : (
                                    <span className="text-xs font-medium text-gray-300">Tidak diizinkan</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-24 text-center">
                      <div className="h-20 w-20 rounded-full bg-gray-50 flex items-center justify-center mb-4">
                        <Shield className="h-10 w-10 text-gray-200" />
                      </div>
                      <p className="text-gray-400 font-medium">Pilih role dari daftar di samping untuk melihat atau mengubah izin akses</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* Audit Content */}
        <TabsContent value="security" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="border-none shadow-sm bg-[#013E37] text-white">
              <CardContent className="p-6">
                <div className="flex justify-between items-center mb-4">
                  <div className="h-10 w-10 rounded-xl bg-white/20 flex items-center justify-center">
                    <Shield className="h-5 w-5" />
                  </div>
                  <Badge className="bg-white/20 text-white border-none">Secure</Badge>
                </div>
                <h4 className="text-xl font-bold">Keamanan Sistem</h4>
                <p className="text-xs text-white/60 mt-1">Status enkripsi TLS 1.3 Aktif</p>
              </CardContent>
            </Card>
            <Card className="border-none shadow-sm">
              <CardContent className="p-6">
                <div className="flex justify-between items-center mb-4">
                  <div className="h-10 w-10 rounded-xl bg-blue-50 flex items-center justify-center">
                    <Globe className="h-5 w-5 text-blue-500" />
                  </div>
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Web Traffic</span>
                </div>
                <h4 className="text-xl font-bold text-gray-800">Global API</h4>
                <p className="text-xs text-gray-500 mt-1">Rata-rata respons 120ms</p>
              </CardContent>
            </Card>
            <Card className="border-none shadow-sm">
              <CardContent className="p-6">
                <div className="flex justify-between items-center mb-4">
                  <div className="h-10 w-10 rounded-xl bg-[#EEF7F5] flex items-center justify-center">
                    <Database className="h-5 w-5 text-[#EEF7F5]0" />
                  </div>
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Backups</span>
                </div>
                <h4 className="text-xl font-bold text-gray-800">Auto Backup</h4>
                <p className="text-xs text-gray-500 mt-1">Terakhir: Hari ini, 03:00 AM</p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-none shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-xl text-gray-800">System Activity Logs</CardTitle>
                <CardDescription>Unduhan berisi {Math.min(visible,auditLogs.length)} log yang ditampilkan. {logError}</CardDescription>
              </div>
              <Button disabled={!auditLogs.length} onClick={()=>csv('audit',['Waktu UTC','Pengguna','Aksi','Modul','Status','Akun terdampak'],auditLogs.slice(0,visible).map(l=>[l.timestamp.toISOString(),l.user,l.action,l.resource,l.status,l.resource==='Auth & Pengguna'?l.details:'']))} variant="outline" className="gap-2">
                <FileText className="h-4 w-4" /> Download Logs
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <div className="divide-y divide-gray-50">
                {auditLogs.slice(0,visible).map((log) => (
                  <div key={log.id} className="p-4 hover:bg-gray-50/50 transition-all group flex items-start gap-4">
                    <div className="mt-1">{getStatusIcon(log.status)}</div>
                    <div className="flex-1">
                      <div className="flex justify-between items-start mb-1">
                        <p className="text-sm font-bold text-gray-800">{log.action}</p>
                        <span className="text-[10px] font-medium text-gray-400">
                          {log.timestamp.toLocaleDateString('id-ID')} • {log.timestamp.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-xs text-gray-600">
                        Oleh <span className="font-semibold text-[#013E37]">{log.user}</span> di modul <span className="font-semibold">{log.resource}</span>
                      </p>
                      {log.details && (
                        <p className="text-[11px] text-gray-500 mt-2 p-2 bg-gray-50 rounded border border-gray-100 italic">
                          "{log.details}"
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <Badge variant="outline" className="text-[9px] border-gray-100 bg-white text-gray-400">
                        {log.resource}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-4 bg-gray-50/50 flex justify-center">
                <Button disabled={paging || (!more && visible>=auditLogs.length)} onClick={nextLogs} variant="ghost" size="sm" className="text-xs font-bold text-gray-500 hover:text-[#013E37] gap-1">
                  {paging?'Memuat…':(!more && visible>=auditLogs.length)?'Semua log ditampilkan':'Lihat Log Lainnya'} <ChevronRight className="h-3 w-3" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="settings"><BrandSettings /></TabsContent>
      </Tabs>

      {/* User Dialog -- Bab 10 gap #4: now a real create/edit form wired to
          /api/users via usersRepository, not a decorative form that just
          closed itself and showed a fake toast. */}
      <Dialog open={isUserDialogOpen} onOpenChange={(open) => { setIsUserDialogOpen(open); if (!open) { setSelectedUser(null); setUserFormData(emptyUserForm); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-2xl text-[#013E37]">{selectedUser ? 'Edit Pengguna' : 'Tambah Pengguna Baru'}</DialogTitle>
            <DialogDescription>
              {selectedUser ? 'Perbarui data pengguna ini.' : `Tambahkan anggota tim ke ${brand}.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="name">Nama Lengkap</Label>
              <Input
                id="name"
                placeholder="Contoh: John Doe"
                className="h-11 border-gray-200"
                value={userFormData.name}
                onChange={(e) => setUserFormData(prev => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email Institusi</Label>
              <Input
                id="email"
                type="email"
                placeholder="nama@intramedika.co.id"
                className="h-11 border-gray-200"
                value={userFormData.email}
                onChange={(e) => setUserFormData(prev => ({ ...prev, email: e.target.value }))}
                disabled={!!selectedUser}
              />
              {selectedUser && <p className="text-[11px] text-gray-400">Email tidak dapat diubah setelah akun dibuat.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="role">Role Sistem</Label>
              <Select disabled={!!lastAdmin} value={userFormData.role} onValueChange={(val) => setUserFormData(prev => ({ ...prev, managerId: "", role: val as UserRole }))}>
                <SelectTrigger className="h-11 border-gray-200">
                  <SelectValue placeholder="Pilih Role" />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map(r => (
                    <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              {lastAdmin && <p className="text-sm">Role Super Admin aktif terakhir harus dipertahankan.</p>}
              {['SALES_EXECUTIVE','SALES_REPRESENTATIVE'].includes(userFormData.role) && (
                <div className="space-y-2 mb-4">
                  <Label htmlFor="managerId">Atasan langsung</Label>
                  <select id="managerId" className="w-full rounded-md border bg-white p-2" value={userFormData.managerId}
                    onChange={e=>setUserFormData({...userFormData,managerId:e.target.value})}>
                    <option value="">Tanpa atasan — persetujuan oleh Super Admin</option>
                    {users.filter(m=>m.isActive && m.role==='SALES_MANAGER' && m.id!==selectedUser?.id)
                      .map(m=><option key={m.id} value={m.id}>{m.name} ({m.email})</option>)}
                  </select>
                </div>
              )}
              {selectedUser && <p className="text-sm">Mengubah role atau password akan mengakhiri semua sesi akun ini.</p>}
              <Label htmlFor="password">{selectedUser ? 'Reset Password (opsional)' : 'Password Awal'}</Label>
              <Input
                id="password"
                type="password"
                placeholder={selectedUser ? 'Kosongkan jika tidak diubah' : 'Minimal 8 karakter'}
                className="h-11 border-gray-200"
                value={userFormData.password}
                onChange={(e) => setUserFormData(prev => ({ ...prev, password: e.target.value }))}
              />
            </div>
          </div>
          {formError && <p role="alert" className="text-red-700 text-sm">{formError}</p>}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsUserDialogOpen(false)}>Batalkan</Button>
            <Button className="bg-[#013E37] hover:bg-[#025C52]" onClick={handleSubmitUser} disabled={saving}>
              {selectedUser ? 'Simpan Perubahan' : 'Konfirmasi & Simpan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
