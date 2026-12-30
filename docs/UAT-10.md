# Fase 10 — Sales Monitoring & CRM

30 Desember 2026 WIB · Staging 815fda6 · Kandidat perbaikan fase 10

## Keputusan

Lanjutkan aktivasi staging dan validasi master. Tunda penggunaan produksi sampai pemilik proses menerima alur dengan akun dan data perusahaan. Perubahan fase 10 tidak menambah migrasi database.

## Bukti pengujian

- Staging melalui HTTPS, sesi Super Admin. Navigasi 24 halaman tanpa kegagalan, akses mail, reports dan hooks berhasil. Pada lebar 390 piksel, Email Communication Hub, Custom Report Builder dan Knowledge Base tidak melebar keluar area konten. Pengujian memblokir permintaan penulisan selain login dan logout.
- Waktu satu sampel pembacaan staging dalam milidetik. Lead 461, peluang 487, penawaran 2650, kontrak 2649, leaderboard 450, analytics 471, komisi 101 dan tugas 102. Penawaran serta kontrak diminta bersamaan. Ulangi saat jam kerja untuk menentukan apakah keterlambatan berulang.
- Lokal, build 815fda6, database PostgreSQL sementara. Navigasi Super Admin 24 halaman dan masing-masing empat role lain 22 halaman. Total 112 kombinasi, nol kegagalan. Sebanyak 48 perpindahan tab berhasil. Pemeriksaan luapan horizontal pada 24 halaman di 1440, 768 dan 390 piksel lulus. Ini simulasi viewport Chrome.
- Lokal, 120 permintaan baca. Median 17 ms, persentil 95 sebesar 84 ms, maksimum 214 ms. Tidak mewakili kapasitas VPS.
- Transaksi dari lead sampai kontrak, penolakan, eskalasi dan pencabutan persetujuan diskon, KPI, komisi serta empat laporan lulus. Diskon 15% dari Rp85 juta menghasilkan Rp72.250.000. Ekspor PDF, CSV, GPS simulasi, riwayat laporan, kontrol akses dan empat pintasan klien juga lulus.
- Kandidat fase 10, database terpisah. Tambah, baca, ubah, baca ulang, hapus dan verifikasi 404 lulus untuk produk, klien, kontak, komunikasi, wilayah, sales, distributor, gerai, tugas, demo, peluang, penawaran dan kontrak. Uji OTP enam digit, jeda 60 detik, kedaluwarsa 15 menit, penggantian kode, batas delapan karakter, pemakaian ulang, sesi lama serta login baru lulus. Waktu diuji dengan mengatur tanggal data uji. Tidak ada email yang dikirim.
- Pemeriksaan operasi VPS menemukan jadwal 30 menit, ringkasan harian dan penanda bulanan serta pembersihan audit. Pengiriman ringkasan dan eksekusi backup bulan depan belum diamati.

## Perbaikan dan verifikasi setelah aktivasi

1. Di Lead Management, pastikan hapus per baris dan Clear All hanya terlihat untuk Super Admin dan Sales Manager. Jangan menghapus data staging untuk pemeriksaan ini. Uji lokal kelima role lulus.
2. Di CPQ, coba nama produk dengan spasi tambahan dan pencarian tanpa hasil. Buka Propose sebelum serta sesudah memilih produk. Tombol aktif setelah produk dipilih. Kartu 12 template dan kolaborasi dihapus. Uji lokal lulus.
3. Uji lama diskon gabungan kini memeriksa persetujuan manajer sebelum status terkirim.
4. Validasi akun operasional dan data master pada fase 11. UAT ini tidak mencakup seluruh kombinasi tombol, pengiriman email eksternal, API AI atau webhook nyata.

## Pengulangan lokal

Gunakan build yang sesuai, Docker, Playwright, Chrome dan pdftotext. Jalankan bash qa/test-scenarios.sh dengan masing-masing argumen audit, phase5, phase9, phase2, phase3, dan phase10. Gunakan node qa/staging-read.cjs untuk pemeriksaan staging dengan login interaktif.
