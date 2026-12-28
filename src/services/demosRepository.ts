// Demos repository — same apiFetch pattern as leadsRepository.ts.
// Replaces api.ts's localStorage-only demosApi with real calls to
// GET/POST/PUT/DELETE /api/demos backed by the Prisma Demo model.
import type { Demo } from '@/app/data/dummyData';
import type { Result } from '@/types/result';

function getAuthToken(): string | undefined {
  try {
    const raw = localStorage.getItem('salesMonitorUser');
    if (!raw) return undefined;
    return JSON.parse(raw)?.accessToken;
  } catch {
    return undefined;
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<Result<T>> {
  try {
    const token = getAuthToken();
    const res = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
    const body = res.status === 204 ? { success: true } : await res.json();
    if (!res.ok) {
      if (res.status === 401) return { success: false, error: 'Sesi login tidak valid. Silakan login kembali.' };
      return { success: false, error: body.error ?? 'Terjadi kesalahan pada server' };
    }
    return body as Result<T>;
  } catch (err) {
    console.error(`demosRepository: request failed (${path}):`, err);
    return { success: false, error: 'Tidak dapat terhubung ke server.' };
  }
}

function fromApi(row: any): Demo {
  return {
    ...row,
    date: new Date(row.date),
    reviewDate: row.reviewDate ? new Date(row.reviewDate) : undefined,
  };
}

export const demosRepository = {
  async getAll(): Promise<Result<Demo[]>> {
    const res = await apiFetch<any[]>('/api/demos');
    if (!res.success || !res.data) return res as Result<Demo[]>;
    return { success: true, data: res.data.map(fromApi) };
  },

  async create(demo: Partial<Demo>): Promise<Result<Demo>> {
    const res = await apiFetch<any>('/api/demos', {
      method: 'POST',
      body: JSON.stringify({ ...demo, date: demo.date instanceof Date ? demo.date.toISOString() : demo.date }),
    });
    if (!res.success || !res.data) return res as Result<Demo>;
    return { success: true, data: fromApi(res.data) };
  },

  async update(id: string, demo: Partial<Demo>): Promise<Result<Demo>> {
    const res = await apiFetch<any>(`/api/demos/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...demo, date: demo.date instanceof Date ? demo.date.toISOString() : demo.date }),
    });
    if (!res.success || !res.data) return res as Result<Demo>;
    return { success: true, data: fromApi(res.data) };
  },

  async remove(id: string): Promise<Result<void>> {
    return apiFetch<void>(`/api/demos/${id}`, { method: 'DELETE' });
  },
};
