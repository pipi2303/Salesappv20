import type { Karyawan } from '@/types/karyawan';
import type { Result } from '@/types/result';
import { apiFetch } from './apiClient';

function fromApi(row: Record<string, unknown>): Karyawan {
  return Object.fromEntries(Object.entries(row).map(([key, value]) =>
    [key.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), value ?? '']
  )) as unknown as Karyawan;
}

function toApi(input: Partial<Karyawan>) {
  return JSON.stringify(Object.fromEntries(Object.entries(input)
    .filter(([key]) => !['id', 'created_at', 'updated_at'].includes(key))
    .map(([key, value]) => [key.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), value])));
}

async function one(path: string, options?: RequestInit): Promise<Result<Karyawan>> {
  const r = await apiFetch<Record<string, unknown>>(path, options);
  return r.success && r.data ? {success:true, data:fromApi(r.data)} : {success:false, error:r.error};
}

export const employeesRepository = {
  async getAll(): Promise<Result<Karyawan[]>> {
    const r = await apiFetch<Record<string, unknown>[]>('/api/employees');
    return r.success && r.data ? {success:true, data:r.data.map(fromApi)} : {success:false, error:r.error};
  },
  getById(id: string) { return one('/api/employees/' + id); },
  create(input: Partial<Karyawan>) { return one('/api/employees', {method:'POST', body:toApi(input)}); },
  update(id: string, input: Partial<Karyawan>) { return one('/api/employees/' + id, {method:'PUT', body:toApi(input)}); },
  remove(id: string) { return apiFetch<void>('/api/employees/' + id, {method:'DELETE'}); },
};
