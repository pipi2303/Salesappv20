# Salesappv20 – CRM gabungan

Branch ini berangkat dari Salesappv20 a44b1c47. Aplikasi menggunakan React, Express dan Prisma dari Onduline 596d02ef serta pemulihan akun versi VPS. Perubahan lokal HMS/Supabase tidak termasuk.

## Pengujian terisolasi

Jalankan dari root repo dengan Node 20+, npm, OpenSSL dan Docker.

```sh
npm ci
npm run build
npm test
npx tsc --noEmit
bash qa/unified.sh
```

Uji integrasi menggunakan PostgreSQL 17 sementara dan aplikasi lokal di port 39871. Data uji meliputi lisensi software, produk fisik dan akun pengujian. Pengujian mencakup pemakaian ulang kode pemulihan dan pencabutan sesi. Jangan menjalankan seed demo di produksi.

## Konfigurasi

- Gunakan deploy/v2/compose.yaml untuk lingkungan uji terpisah. Nama proyek salesapp-unified, port loopback 3181 dan volume baru. Skrip start.sh di folder tersebut menyiapkan password database acak dan menawarkan pembuatan admin pertama. Gunakan akun yang berbeda dari produksi.
- VITE_CRM_NAME mengatur nama pada halaman login. VITE_CRM_INDUSTRY=software memilih software sebagai tipe awal produk baru. Nilai lainnya memilih fisik. Kedua jenis tetap tersedia.
- VITE_CRM_HIDE_MENUS menerima daftar ID menu dipisahkan koma, misalnya field-sales-mode,territory. Pengaturan ini hanya mengubah navigasi. Otorisasi API tetap berlaku. Build ulang setelah mengubah konfigurasi VITE.
- SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS dan SMTP_FROM bersifat opsional. Tanpa SMTP, Super Admin menerbitkan kode melalui Admin System. GEMINI_API_KEY diperlukan untuk AI.
- Backup lokal harian mencakup database dan foto. Buat salinan terenkripsi di luar host secara terpisah.

## Migrasi dan rilis

Pada skema lama, migrasi preserve_legacy menyalin lisensi sebelum migrasi historis yang menghapus tabel software. Migrasi restore_software mengembalikan atribut dan mempertahankan SKU fisik. Lima kolom khusus kesehatan yang terisi diarsipkan di legacy_client_health dan tidak tampil di aplikasi. Jalankan seluruh urutan migrasi dengan prisma migrate deploy. Jangan gunakan db push atau reset.

Sebelum promosi, uji pemulihan dump dan foto produksi di jaringan terisolasi, cocokkan total pelanggan, SKU, penawaran, kontrak serta pengguna, lalu uji izin tiap peran. Siapkan image dan backup pra-rilis untuk rollback. Jangan mengarahkan compose uji ke volume produksi. Workflow lama dapat menerbitkan image dan melakukan deploy saat main berubah. Verifikasi target Portainer, nama image, variabel lingkungan dan volume sebelum merge. Branch ini tidak mengubah deployment live.

## Fase 2 · Penyimpanan dan laporan

- Migrasi 20261229020000_knowledge menambah tabel knowledge_articles. Cadangan PostgreSQL mencakup lampiran. Halaman koleksi hanya memuat ringkasan. Detail konten diambil saat dibuka.
- Semua pengguna yang sudah masuk dapat membaca konten. Super Admin dan Sales Manager mengelola konten dan target bulanan per sales rep. PDF dan MP4 dibatasi 5 MiB per artikel. Tautan eksternal harus HTTPS.
- KPI Tracker, KPI Target dan Leaderboard menggunakan periode bulan WIB. Pencocokan sales rep memakai alamat email kerja yang unik. Transaksi tanpa profil yang cocok dicatat terpisah. Simulasi lokal tersedia lewat tombol terpisah. Data simulasi lama tidak diimpor ke PostgreSQL.
- Analytics menghitung pendapatan transaksi menang berdasarkan tanggal penutupan, sedangkan konversi menghitung lead baru dengan minimal satu peluang menang. Target semua wilayah menjumlahkan target sales rep. Filter satu wilayah memakai target wilayah itu saja. Pipeline terbuka dan posisi tahap menggambarkan kondisi saat ini untuk semua periode. Nilai produk berasal dari rincian item sehingga dapat berbeda dari total transaksi setelah penyesuaian.
- Template laporan kustom, kampanye email dan daftar integrasi masih berupa contoh. Grafik yang sebelumnya hanya menyajikan proyeksi, margin dan skor simulasi tidak digunakan dalam laporan aktual.

### Pengujian

Jalankan npm test, npm run build dan bash qa/unified.sh. Untuk pengujian browser gunakan bash qa/test-scenarios.sh dengan Playwright dan Chrome tersedia. Database Docker pengujian dibuat sementara. Pengujian membandingkan identitas data lintas sesi, memeriksa perubahan target, filter Analytics, izin pengelolaan konten, lampiran, serta pembacaan ulang artikel setelah halaman dimuat ulang. Pemeriksaan daftar lintas sesi tidak membuktikan seluruh fungsi tulis setiap modul.
