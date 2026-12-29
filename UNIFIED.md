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

## Rilis gabungan Fase 1–3

Gunakan satu image aplikasi dari feature/crm-unified. Migrasi Prisma dijalankan oleh entrypoint. Database staging yang sudah menjalankan Fase 2 tetap memakai volume yang sama. Tidak diperlukan reset atau pengulangan rilis terdahulu.

- Custom Report Builder menyimpan konfigurasi dan riwayat hasil per akun. Detail menampilkan 30 hasil terbaru dengan unduhan CSV per eksekusi. Hasil sebelumnya tetap tersedia saat sumber laporan diubah. Menghapus laporan juga menghapus seluruh riwayatnya. Laporan mengelompokkan seluruh lead, peluang, atau tugas berdasarkan status. Ringkasan dapat diunduh sebagai CSV. Jadwal harian, Senin, atau tanggal satu bulan berikutnya mengikuti pukul 08.00 WIB. Server memeriksa antrean setiap menit, maksimal 20 laporan per putaran. Jika layanan terhenti, jadwal yang terlewat dijalankan sekali setelah layanan aktif.
- Email Communication Hub menyimpan draf, template, rencana kampanye, dan riwayat per akun. Pengiriman individual memerlukan SMTP dengan TLS dan konfirmasi pengguna. Riwayat menunjukkan penerimaan SMTP, bukan konfirmasi penerimaan oleh pelanggan. Tidak ada sinkronisasi kotak masuk atau pengiriman massal.
- Integration Hub khusus Super Admin menyimpan URL dan topik per akun. Pratinjau memakai maksimal 10 peristiwa aktual dan hanya berisi metadata. URL tidak dipanggil. JSON bisa diunduh untuk pemeriksaan.
- Data contoh ditambahkan ke akun Super Admin aktif paling awal dengan ID tetap. Tidak ada pengiriman eksternal selama impor.

### Aktivasi staging

Jalankan unified-release.sh dari direktori compose staging yang sudah disiapkan, setelah mengunggah arsip rilis dan manifest .unified-release yang memuat revisi pendek dan path aset utama. Diperlukan verify-isolation.py, Docker Compose, sudo interaktif, flock dan timeout. Script memeriksa isolasi sebelum build, mencadangkan PostgreSQL, mengganti service app saja, memvalidasi aset dan autentikasi melalui loopback, lalu memeriksa riwayat. Untuk peningkatan dari cb4a141, data contoh tidak diimpor ulang. Jika pemeriksaan pascaaktivasi gagal, script mencoba mengembalikan image sebelumnya. Tabel tambahan tidak dihapus. Catatan tahapan tersimpan dalam .release-REV.log.

Jangan menjalankan skrip fase lama bersamaan dengan skrip gabungan. Jika prompt sudo muncul setelah build, masukkan sandi pada terminal yang sama. Versi aplikasi dan seluruh data staging menggunakan project salesapp-unified.

## Fase 4 · Staging

Integration Hub dan Admin System hanya muncul bagi Super Admin. Uji qa/test-scenarios.sh memeriksa 24 halaman Super Admin dan 22 halaman untuk setiap peran lain. Uji seluler memakai lebar 390 piksel. Untuk pemeriksaan staging, jalankan node qa/staging-read.cjs dari root proyek dengan Playwright dan Chrome tersedia. Masuk sebagai Super Admin di jendela Chrome sementara. Uji membatasi permintaan ke domain staging, hanya mengizinkan baca serta login dan logout, dan tidak menyimpan profil pengguna.

Aplikasi dibatasi 1 CPU dan 1536 MiB, PostgreSQL 0,5 CPU dan 1024 MiB, backup 0,25 CPU dan 256 MiB. Limit ini berlaku selama container berjalan. Docker build masih memakai resource host. Rilis membandingkan konfigurasi aktif dengan konfigurasi baru dan memeriksa memori sebelum membatasi database serta backup tanpa restart. Jika pemulihan aplikasi diperlukan, perubahan batas yang sudah diterapkan ke container pendamping tetap berlaku.

### Integrasi pilihan

Simpan konfigurasi rahasia hanya dalam .env staging di VPS. SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS dan SMTP_FROM mengatur pengiriman email. Pengiriman per pesan memerlukan konfirmasi. Status konfigurasi tidak menjamin penerimaan oleh tujuan.

Pengiriman webhook manual memerlukan CRM_WEBHOOK_URL dengan URL HTTPS lengkap tanpa token dan CRM_WEBHOOK_SECRET minimal 32 karakter. Jika salah satunya kosong, mode pratinjau tetap tersedia. Setelah perubahan .env, terapkan kembali konfigurasi service app. Hanya Super Admin yang dapat mengirim metadata pratinjau ke URL yang sama persis setelah konfirmasi. Pengalihan URL ditolak. Penerima harus memverifikasi X-CRM-Signature (sha256= diikuti HMAC SHA-256 heksadesimal dari X-CRM-Timestamp, titik, lalu isi mentah), membatasi umur timestamp dalam detik, dan memakai Idempotency-Key untuk deduplikasi. Tidak ada pengiriman otomatis atau pengulangan saat respons tidak pasti.
