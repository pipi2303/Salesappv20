import { useEffect, useState, type FormEvent } from 'react';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';

const field = 'block mt-2 w-full rounded-xl border border-gray-300 px-4 py-3 font-normal focus:ring-2 focus:ring-teal-700';
export function PasswordRecovery({ initialEmail, close }: { initialEmail: string; close: (email: string) => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState<'request' | 'email' | 'admin' | 'done'>('request');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [deadline, setDeadline] = useState(0);
  const [otp, setOtp] = useState('');
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (!left) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const request = !event || step === 'request';
    if (busy || (request && remaining > 0)) return;
    const fields = new FormData(event?.currentTarget);
    if (!request && fields.get('password') !== fields.get('confirm')) {
      setError('Konfirmasi password belum cocok.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch(request ? '/api/auth/forgot-password' : '/api/auth/reset-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: fields.get('code')?.toString().trim(), password: fields.get('password') }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) setError(result.error || 'Pemulihan gagal. Coba lagi.');
      else if (request && result.enabled) {
        setOtp('');
        setDeadline(Date.now() + 60_000);
        setRemaining(60);
        setStep('email');
      } else setStep(request ? 'admin' : 'done');
    } catch {
      setError('Server tidak dapat dihubungi. Coba lagi.');
    } finally { setBusy(false); }
  }
  return <section className="space-y-5">
    <h2 className="text-center text-2xl font-bold text-gray-900">
      {step === 'request' ? 'Lupa password?' : step === 'done' ? 'Password berhasil diubah' : 'Buat password baru'}
    </h2>
    <p role="status" className="text-sm text-gray-600">
      {step === 'request' && 'Masukkan email akun Anda untuk melihat langkah pemulihan.'}
      {step === 'email' && 'Jika akun aktif, periksa inbox dan folder spam untuk kode pemulihan. Kode berlaku 15 menit. Gunakan kode terbaru karena kode baru membatalkan kode sebelumnya.'}
      {step === 'admin' && 'Minta kode pemulihan kepada Super Admin melalui saluran pribadi. Kode berlaku 15 menit dan hanya dapat digunakan sekali.'}
      {step === 'done' && 'Semua sesi lama telah berakhir. Silakan masuk dengan password baru.'}
    </p>
    {step !== 'done' && <form onSubmit={submit} className="space-y-4 text-sm font-medium">
      <label className="block">Email<input className={field} type="email" autoComplete="username" required readOnly={busy || step !== 'request'} value={email} onChange={e => setEmail(e.target.value)} /></label>
      {step !== 'request' && <>
        <label className="block">Kode pemulihan<input className={field} autoComplete="one-time-code" name="code" value={otp} onChange={e => setOtp(e.target.value)} required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6 digit angka" /></label>
        {step === 'email' && <button type="button" disabled={busy || remaining > 0}
          onClick={() => submit()} className="text-sm font-semibold text-teal-800 hover:underline disabled:text-gray-500 disabled:no-underline">
          {remaining ? `Kirim ulang OTP dalam ${remaining} detik` : 'Kirim ulang OTP'}
        </button>}
        <p className="text-xs text-gray-600">Setiap kode hanya bisa dicoba 5 kali.</p>
        <label className="block">Password baru<input className={field} type="password" name="password" autoComplete="new-password" minLength={8} required /></label>
        <p className="text-xs text-gray-600">Minimal 8 karakter dengan huruf besar, huruf kecil, dan angka.</p>
        <label className="block">Konfirmasi password<input className={field} type="password" name="confirm" autoComplete="new-password" minLength={8} required /></label>
      </>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <Button disabled={busy} type="submit" className="w-full bg-[#013E37] text-white rounded-xl">{busy ? 'Memproses…' : step === 'request' ? 'Lanjutkan' : 'Simpan password'}</Button>
    </form>}
    <button type="button" disabled={busy} onClick={() => close(email)} className="w-full text-sm font-semibold text-[#013E37] hover:underline">Kembali ke login</button>
  </section>;
}

export function IssueCode({ email, token }: { email: string; token: string }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function issue() {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch('/api/auth/issue-code', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok || !data.code) throw Error();
      setCode(data.code);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={value => { if (!busy) { setOpen(value); setCode(''); setError(false); } }}>
    <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Kode pemulihan</Button>
    <DialogContent>
      <DialogHeader><DialogTitle>Pemulihan akun</DialogTitle>
        <DialogDescription>Verifikasi identitas pemilik {email} sebelum membagikan kode secara pribadi. Kode baru membatalkan kode sebelumnya dan berlaku 15 menit.</DialogDescription>
      </DialogHeader>
      {code ? <code className="select-all break-all rounded-lg bg-teal-50 p-3">{code}</code> :
        <Button onClick={issue} disabled={busy}>{busy ? 'Memproses…' : 'Buat kode sekali pakai'}</Button>}
      {error && <p role="alert">Kode gagal dibuat. Periksa akses dan status akun.</p>}
    </DialogContent>
  </Dialog>;
}
