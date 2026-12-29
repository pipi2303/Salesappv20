import { useRef, useState } from 'react';
import { Button } from './ui/button';
import { defaultBrand, usePreference } from './SalesControls';

export function BrandSettings() {
  const pref = usePreference('branding', defaultBrand);
  const { value, change } = pref;
  const color = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  async function choose(image?: File) {
    if (!image) return;
    if (image.size > 2097152 || !['image/png', 'image/svg+xml'].includes(image.type)) {
      pref.setMessage('Pilih PNG atau SVG maksimal 2 MB.');
      return;
    }
    setReading(true);
    const url = URL.createObjectURL(image);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      const ratio = 256 / Math.max(img.width, img.height);
      canvas.width = Math.max(1, Math.round(img.width * ratio));
      canvas.height = Math.max(1, Math.round(img.height * ratio));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      change({ logo: canvas.toDataURL('image/png') });
    } catch {
      pref.setMessage('Logo gagal dibaca. Periksa file gambar.');
    } finally {
      URL.revokeObjectURL(url);
      setReading(false);
    }
  }
  const rgb = value.color
    .slice(1)
    .match(/../g)!
    .map((pair) => parseInt(pair, 16));
  const light = rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114 > 150000;
  return (
    <fieldset
      disabled={!pref.ready || pref.saving || reading}
      className="max-w-2xl rounded-xl border bg-white p-6 space-y-5"
    >
      <h3 className="font-bold text-xl">Tampilan aplikasi</h3>
      <p className="text-sm">Berlaku untuk semua pengguna setelah memuat ulang aplikasi.</p>
      <div className="flex items-center gap-3 rounded-xl p-4" style={{ backgroundColor: value.color }}>
        <img
          className="bg-white rounded-lg w-12 h-12 object-contain"
          alt="Pratinjau logo"
          src={value.logo || '/logo-sales-crm.png'}
        />
        <span className="text-white font-semibold">Sales & CRM</span>
      </div>
      <div className="flex gap-3 items-center flex-wrap">
        <input
          aria-label="Warna header"
          type="color"
          ref={color}
          value={value.color}
          onChange={(e) => change({ color: e.target.value })}
        />
        <span>{value.color}</span>
        <Button variant="outline" onClick={() => color.current?.click()}>
          Ubah Warna
        </Button>
        <input
          hidden
          type="file"
          accept="image/png,image/svg+xml"
          ref={file}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button variant="outline" onClick={() => file.current?.click()}>
          Pilih File
        </Button>
      </div>
      <p className="text-xs">Logo PNG atau SVG maksimal 2 MB. Gambar disimpan sebagai PNG.</p>
      <label className="block">
        <input type="checkbox" checked={value.dark} onChange={(e) => change({ dark: e.target.checked })} />{' '}
        Dark Mode Otomatis · ikuti tema sistem
      </label>
      <label className="block">
        <input
          type="checkbox"
          checked={value.compact}
          onChange={(e) => change({ compact: e.target.checked })}
        />{' '}
        Compact View · rapatkan baris tabel
      </label>
      <div className="flex gap-3 flex-wrap">
        <Button variant="outline" onClick={() => change(defaultBrand)}>
          Reset Default
        </Button>
        <Button disabled={light} onClick={pref.save}>
          Simpan Semua Pengaturan
        </Button>
      </div>
      <p role="status">{light ? 'Pilih warna lebih gelap agar teks putih tetap terbaca.' : pref.message}</p>
    </fieldset>
  );
}
