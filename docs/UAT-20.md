# Fase 20 — Pilot dan pengalihan Sales Monitoring & CRM

## Urutan pelaksanaan

1. Super Admin masuk di https://staging-salescrm.intramedika.co.id. Periksa menu Admin System dan email pemulihan yang terdaftar. Bila perlu uji ulang pemulihan dengan akun sendiri, gunakan Lupa Password dan pastikan sesi lama berakhir. Jangan simpan OTP atau password di lembar penerimaan.
2. Gunakan satu manajer dan satu sales resmi sebagai pilot awal. Cocokkan email akun, karyawan dan profil komisi. Tetapkan atasan langsung berdasarkan akun, PIC wilayah dan target bulan berjalan WIB. Konfirmasi peran dan data dengan pemilik bisnis sebelum pembuatan akun. Untuk pengecualian wilayah atau target, catat alasan.
3. Jalankan pemeriksaan dengan satu perintah dari Terminal.

```sh
ssh -t -F ~/.ssh/kc74/config kc74 'cd ~/salesapp-unified/deploy/v2 && bash pilot20.sh'
```

Skrip memeriksa staging dan membuat dua pasang arsip terpisah dengan nama project dalam direktori cadangan terbatas. Retensi mengikuti kebijakan tiga bulan. Simulasi PostgreSQL tidak memakai jaringan atau volume aplikasi. Arsip foto diperiksa keterbacaannya. Hanya jumlah agregat, metadata arsip dan status yang diperlukan untuk tinjauan. Bukti login atau pemulihan di log bersifat historis. Ketiadaan log setelah retensi tidak membuktikan kegagalan login.

4. Catat hasil nyata di UAT-19.md. Pastikan pengguna bisa masuk dari perangkat kerja, menemukan data penugasan, menyimpan tindak lanjut, dan menyetujui diskon sesuai peran. Catat kendala dan bukti tanpa data pribadi. Periksa kesesuaian nilai dan batas komisi bersama manajer.
5. Jika hasil diterima, sepakati waktu penghentian input. Ulangi inventaris kedua database dan backup pada saat itu. Verifikasi salinan di luar VPS. Backup awal pilot bukan cadangan final jika terjadi perubahan data.

## Pengalihan dan pemulihan rute

- Sebelum perubahan, simpan konfigurasi Caddy dan pastikan konfigurasi aktif sama dengan file. Periksa ulang port 3081 dan 3181 serta versi aplikasi. Bila berbeda dari hasil inventaris, periksa penyebabnya terlebih dahulu.
- Setelah persetujuan bisnis, ubah hanya upstream salescrm.intramedika.co.id dari 127.0.0.1:3081 ke 127.0.0.1:3181. Validasi konfigurasi dan reload tanpa menghentikan layanan lain. Jangan menyalin database atau sesi dari CRM lama. Pastikan pengguna membuka ulang aplikasi dan login kembali.
- Uji dari luar VPS dengan HTTPS, login, API, laporan, foto dan menu peran. Arahkan pemeriksa eksternal Mac ke domain utama dan periksa versi aset, karena kedua aplikasi sama-sama dapat mengembalikan HTTP 200. Pemeriksaan internal tetap di 3181. Pertahankan pemeriksaan 30 menit dan ringkasan satu kali sehari.
- Bila akses lintas tim, kesalahan login atau selisih transaksi terdeteksi, hentikan input. Simpan bukti perubahan dan rekonsiliasi penulisan baru sebelum mengembalikan hanya upstream CRM ke 3081. Periksa HTTPS dan login lama. Jangan memulihkan dump ke database aktif secara otomatis.
- Pertahankan stack lama dan volumenya selama 30 hari sejak pengalihan yang berhasil. Tinjau pada hari ke-30 tanpa penghapusan otomatis.
