import React, { useState } from 'react';
import {
  Search,
  Book,
  FileText,
  Video,
  HelpCircle,
  Plus,
  Eye,
  Download,
} from 'lucide-react';
import { Button } from '@/app/components/ui/button';
import { Badge } from '@/app/components/ui/badge';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/app/components/ui/tabs';
import { Card } from '@/app/components/ui/card';
import { StatCard } from '@/app/components/ui/stat-card';
import { Input } from '@/app/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/app/components/ui/dialog';
import { toast } from 'sonner';

import { apiFetch } from '@/services/apiClient';
import { useAuth } from '@/app/contexts/AuthContext';
type Summary = {
  id: string;
  title: string;
  category: string;
  type: string;
  views: number;
  updatedAt: string;
};
type Article = Summary & {
  content: string;
  url: string | null;
  file: string | null;
};
const endpoint = '/api/knowledge';
const empty: Article = {
  id: '',
  title: '',
  category: 'Sales',
  type: 'document',
  views: 0,
  updatedAt: '',
  content: '',
  file: null,
  url: null,
};
function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
export function KnowledgeBase() {
  const { user } = useAuth();
  const manage = ['Super Admin', 'Sales Manager'].includes(user?.role ?? '');
  const [activeTab, setActiveTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [articles, setArticles] = useState<Summary[]>([]);
  const [status, setStatus] = useState('Memuat konten…');
  const [current, setCurrent] = useState<Article | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  React.useEffect(() => {
    let active = true;
    apiFetch<Summary[]>(endpoint).then((r) => {
      if (!active) return;
      if (!r.success || !r.data) {
        setStatus(r.error || 'Konten gagal dimuat');
        return;
      }
      setArticles(r.data);
      setStatus('');
    });
    return () => {
      active = false;
    };
  }, []);
  const query = searchQuery.trim().toLowerCase();
  const visibleArticles = articles.filter(
    (a) =>
      (activeTab === 'all' ||
        activeTab === a.type ||
        activeTab === a.type + 's') &&
      [a.title, a.category, a.type].some((x) =>
        x.toLowerCase().includes(query),
      ),
  );
  function create() {
    setEditing(true);
    setCurrent(empty);
  }
  async function open(id: string) {
    setBusy(true);
    const path = endpoint + '/' + id;
    const r = await apiFetch<Article>(path);
    if (!r.success || !r.data) {
      setBusy(false);
      toast.error(r.error);
      return;
    }
    setCurrent(r.data);
    setEditing(false);
    setBusy(false);
    const count = await apiFetch<{ views: number }>(path, { method: 'PATCH' });
    const views = count.data?.views;
    if (views != null)
      setArticles((prev) =>
        prev.map((a) => (a.id === id ? { ...a, views: Math.max(a.views, views) } : a)),
      );
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!current || busy) return;
    setBusy(true);
    const r = await apiFetch<Summary>(
      endpoint + (current.id ? '/' + current.id : ''),
      { method: current.id ? 'PUT' : 'POST', body: JSON.stringify(current) },
    );
    setBusy(false);
    const data = r.data;
    if (!r.success || !data) {
      toast.error(r.error);
      return;
    }
    setArticles((prev) => [data, ...prev.filter((a) => a.id !== data.id)]);
    setCurrent(null);
    setActiveTab('all');
    setSearchQuery('');
    toast.success('Konten tersimpan');
  }
  async function remove() {
    if (!current || !window.confirm('Hapus konten ini beserta lampirannya?'))
      return;
    setBusy(true);
    const r = await apiFetch(endpoint + '/' + current.id, { method: 'DELETE' });
    setBusy(false);
    if (!r.success) {
      toast.error(r.error);
      return;
    }
    setArticles((prev) => prev.filter((a) => a.id !== current.id));
    setCurrent(null);
  }
  function attach(file?: File) {
    if (!file || !current) return;
    if (file.size > 5242880) {
      toast.error('Maksimal 5 MB');
      return;
    }
    const reader = new FileReader();
    setBusy(true);
    reader.onload = () =>
      setCurrent({ ...current, file: String(reader.result).split(',')[1] });
    reader.onerror = () => toast.error('Gagal membaca lampiran');
    reader.onloadend = () => setBusy(false);
    reader.readAsDataURL(file);
  }
  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#013E37]">Knowledge Base</h1>
          <p className="text-sm text-gray-500">
            Dokumen, pelatihan, dan panduan tim penjualan
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={!articles.length}
            onClick={() =>
              download(
                new Blob([JSON.stringify(articles, null, 2)], {
                  type: 'application/json',
                }),
                'indeks-konten.json',
              )
            }
          >
            <Download /> Ekspor indeks
          </Button>
          {manage && (
            <Button disabled={busy || !!status} onClick={create}>
              <Plus />
              Tambah konten
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
        {(
          [
            { label: 'Konten', value: articles.length, icon: Book },
            {
              label: 'Dibaca',
              value: articles.reduce((n, a) => n + a.views, 0),
              icon: Eye,
            },
            {
              label: 'Video',
              value: articles.filter((a) => a.type === 'video').length,
              icon: Video,
            },
            {
              label: 'Kategori',
              value: new Set(articles.map((a) => a.category)).size,
              icon: FileText,
            },
          ]
        ).map((item, i) => (
          <StatCard
            key={item.label}
            stat={{
              ...item,
              sub: 'Seluruh koleksi',
              color: 'text-[#013E37]',
              bg: 'bg-[#EEF7F5]',
            }}
            index={i}
          />
        ))}
      </div>
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="space-y-6"
      >
        <TabsList className="w-full h-auto p-1 bg-gray-100/50 backdrop-blur-sm rounded-xl border border-gray-200 grid grid-cols-5">
          <TabsTrigger
            value="all"
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-3 flex flex-col gap-0.5"
          >
            <span className="font-bold text-sm uppercase tracking-tight">
              Semua
            </span>
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-widest group-data-[state=active]:text-white/70">
              Library
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="documents"
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-3 flex flex-col gap-0.5"
          >
            <span className="font-bold text-sm uppercase tracking-tight">
              Dokumen
            </span>
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-widest">
              PDF & Guides
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="videos"
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-3 flex flex-col gap-0.5"
          >
            <span className="font-bold text-sm uppercase tracking-tight">
              Video
            </span>
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-widest">
              Training
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="faq"
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-3 flex flex-col gap-0.5"
          >
            <span className="font-bold text-sm uppercase tracking-tight">
              FAQ
            </span>
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-widest">
              Solusi Cepat
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="upload"
            className="data-[state=active]:bg-[#013E37] data-[state=active]:text-white data-[state=active]:shadow-sm rounded-lg py-3 flex flex-col gap-0.5"
          >
            <span className="font-bold text-sm uppercase tracking-tight">
              Internal
            </span>
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-widest">
              Contributor
            </span>
          </TabsTrigger>
        </TabsList>

        {activeTab !== 'upload' && (
          <>
            <div className="flex flex-col sm:flex-row gap-4 items-center justify-between bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
              <div className="relative flex-1 w-full max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  aria-label="Cari konten"
                  placeholder="Cari judul, kategori, atau tipe..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 bg-gray-50 border-gray-200 focus:bg-white transition-all"
                />
              </div>
            </div>

            <p role="status" className="text-sm text-gray-600">
              {status ||
                (visibleArticles.length
                  ? visibleArticles.length + ' konten ditemukan'
                  : 'Tidak ada konten yang cocok.')}
            </p>
          </>
        )}

        {activeTab === 'upload' ? (
          <TabsContent value="upload">
            <Card className="p-6 space-y-3">
              <p>
                Super Admin dan Sales Manager dapat menambahkan artikel, tautan
                HTTPS, PDF atau video MP4 hingga 5 MB per konten.
              </p>
              {manage && (
                <Button disabled={busy || !!status} onClick={create}>
                  Buat konten
                </Button>
              )}
            </Card>
          </TabsContent>
        ) : (
          <TabsContent
            value={activeTab}
            className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
          >
            {visibleArticles.map((a) => (
              <button
                type="button"
                disabled={busy}
                key={a.id}
                onClick={() => open(a.id)}
                className="text-left rounded-xl bg-white p-5 space-y-4 border border-gray-200 hover:border-teal-700"
              >
                <div className="flex justify-between gap-2 text-teal-800">
                  {a.type === 'faq' ? (
                    <HelpCircle />
                  ) : a.type === 'video' ? (
                    <Video />
                  ) : (
                    <FileText />
                  )}
                  <Badge variant="outline">{a.category}</Badge>
                </div>
                <h3 className="font-bold break-words">{a.title}</h3>
                <div className="flex gap-2 text-xs text-gray-500">
                  <Eye size={14} />
                  {a.views} kali dibaca ·{' '}
                  {new Date(a.updatedAt).toLocaleDateString('id-ID')}
                </div>
              </button>
            ))}
          </TabsContent>
        )}
      </Tabs>
      <Dialog
        open={!!current}
        onOpenChange={(v) => {
          if (!v && !busy) setCurrent(null);
        }}
      >
        {current && (
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogTitle>
              {editing
                ? current.id
                  ? 'Edit konten'
                  : 'Tambah konten'
                : current.title}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? 'Isi teks atau tambahkan tautan atau lampiran. FAQ memerlukan jawaban tertulis.'
                : current.category}
            </DialogDescription>
            {editing ? (
              <form onSubmit={save}>
                <fieldset className="grid gap-4" disabled={busy}>
                  <label>
                    Judul
                    <Input
                      required
                      maxLength={160}
                      value={current.title}
                      onChange={(e) =>
                        setCurrent({ ...current, title: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Kategori
                    <Input
                      required
                      maxLength={80}
                      value={current.category}
                      onChange={(e) =>
                        setCurrent({ ...current, category: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Jenis
                    <select
                      className="block border p-2 rounded-md w-full"
                      value={current.type}
                      onChange={(e) =>
                        setCurrent({
                          ...current,
                          type: e.target.value,
                          file: null,
                        })
                      }
                    >
                      <option value="document">Dokumen</option>
                      <option value="video">Video</option>
                      <option value="faq">FAQ</option>
                    </select>
                  </label>
                  <label>
                    Isi
                    <textarea
                      className="block border p-2 w-full rounded-md"
                      rows={5}
                      required={current.type === 'faq'}
                      maxLength={30000}
                      value={current.content}
                      onChange={(e) =>
                        setCurrent({ ...current, content: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Tautan HTTPS
                    <Input
                      type="url"
                      value={current.url ?? ''}
                      onChange={(e) =>
                        setCurrent({ ...current, url: e.target.value })
                      }
                    />
                  </label>
                  {current.type !== 'faq' &&
                    (current.file ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setCurrent({ ...current, file: null })}
                      >
                        Lepas lampiran
                      </Button>
                    ) : (
                      <label>
                        Lampiran {current.type === 'video' ? 'MP4' : 'PDF'}{' '}
                        hingga 5 MB
                        <Input
                          key={current.type}
                          type="file"
                          accept={current.type === 'video' ? '.mp4' : '.pdf'}
                          onChange={(e) => {
                            attach(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    ))}
                  <Button type="submit">Simpan</Button>
                </fieldset>
              </form>
            ) : (
              <>
                <p className="whitespace-pre-wrap break-words">
                  {current.content}
                </p>
                {current.url && (
                  <a
                    className="text-teal-800 underline break-all"
                    href={current.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {current.url}
                  </a>
                )}
                {current.file && (
                  <Button
                    onClick={() =>
                      download(
                        new Blob([
                          Uint8Array.from(atob(current.file!), (c) =>
                            c.charCodeAt(0),
                          ),
                        ]),
                        current.title +
                          (current.type === 'video' ? '.mp4' : '.pdf'),
                      )
                    }
                  >
                    Unduh lampiran
                  </Button>
                )}
                {manage && (
                  <DialogFooter>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => setEditing(true)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={busy}
                      onClick={remove}
                    >
                      Hapus
                    </Button>
                  </DialogFooter>
                )}
              </>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
