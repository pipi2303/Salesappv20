import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';

export const defaultBrand = { color: '#013E37', logo: '', dark: false, compact: false };
export const defaultQuote = { days: 30, prefix: 'QTN' };
export function usePreference<T>(scope: 'branding' | 'quotes', initial: T) {
  const { user } = useAuth();
  const token = user?.accessToken;
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [message, setMessage] = useState('');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const url = '/api/preferences/' + scope;
  useEffect(() => {
    let active = true;
    if (!token) return;
    setReady(false);
    fetch(url, { headers: { Authorization: 'Bearer ' + token } })
      .then((r) => r.json())
      .then((r) => {
        if (!r.success) throw Error();
        if (active) {
          setValue(r.data ?? initial);
          setSaved(r.data ?? initial);
          setReady(true);
        }
      })
      .catch(() => {
        if (active) setMessage('Gagal memuat pengaturan. Muat ulang halaman.');
      });
    const receive = (event: Event) => {
      const next = (event as CustomEvent<T>).detail;
      setValue(next);
      setSaved(next);
    };
    window.addEventListener(url, receive);
    return () => {
      active = false;
      window.removeEventListener(url, receive);
    };
  }, [url, token, initial]);
  async function save() {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
      });
      const r = await res.json();
      if (!r.success) throw Error(r.error || 'Gagal menyimpan pengaturan.');
      window.dispatchEvent(new CustomEvent(url, { detail: r.data }));
      setMessage('Pengaturan tersimpan.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  }
  return {
    value,
    saved,
    ready,
    saving,
    message,
    save,
    setMessage,
    change: (changes: Partial<T>) => {
      setValue((old) => ({ ...old, ...changes }));
      setMessage('Perubahan belum disimpan.');
    },
  };
}

export function QuoteFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <select
      aria-label="Filter status penawaran"
      className="rounded-lg border bg-white px-2 h-10 text-sm"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Filter · Semua status</option>
      {['draft', 'sent', 'approved', 'rejected', 'expired', 'cancelled'].map((s) => (
        <option key={s} value={s}>
          {s.toUpperCase()}
        </option>
      ))}
    </select>
  );
}

export function csv(name: string, headers: string[], rows: unknown[][]) {
  function cell(value: unknown) {
    const s = String(value ?? '');
    const safe = typeof value === 'string' && /^\s*[=+@-]/.test(s) ? "'" + s : s;
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  const text = [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }));
  a.download = name + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function expiry(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}
