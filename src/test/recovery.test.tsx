import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Login } from '../app/components/Login';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('pemulihan tanpa SMTP, konfirmasi password dan kembali ke login', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({success:true,enabled:false}) });
  vi.stubGlobal('fetch', fetcher);
  render(<Login onLogin={vi.fn()} />);
  fireEvent.click(screen.getByText('Lupa password?'));
  const fill = (label:string,value:string) => fireEvent.change(screen.getByLabelText(label),{target:{value}});
  fill('Email','user@example.invalid');
  fireEvent.click(screen.getByText('Lanjutkan'));
  await screen.findByText(/Minta kode pemulihan/);
  fill('Kode pemulihan','a'.repeat(32));
  fill('Password baru','Newpass1');
  fill('Konfirmasi password','Newpass2');
  fireEvent.click(screen.getByText('Simpan password'));
  expect(screen.getByRole('alert')).toHaveTextContent('belum cocok');
  expect(fetcher).toHaveBeenCalledTimes(1);
  fill('Konfirmasi password','Newpass1');
  fireEvent.click(screen.getByText('Simpan password'));
  await screen.findByText('Password berhasil diubah');
  expect(fetcher.mock.calls[1][0]).toBe('/api/auth/reset-password');
  fireEvent.click(screen.getByText('Kembali ke login'));
  expect(screen.getByDisplayValue('user@example.invalid')).toBeInTheDocument();
});
