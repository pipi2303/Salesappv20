# Fase 12 — Kesiapan operasional tanpa data demo

Tanggal 30 Desember 2026 WIB. Pengujian lokal memakai versi aplikasi fase 10, Chrome headless dan PostgreSQL sementara dengan migrasi baru serta satu Super Admin uji. Tidak ada data dari VPS dalam pengujian ini.

## Hasil

- 17 daftar API mengembalikan daftar kosong. Analytics menampilkan 12 bulan dengan target dan pendapatan nol. Nilai pipeline dan pendapatan leaderboard nol.
- 24 halaman Super Admin terbuka tanpa kegagalan navigasi, galat halaman atau respons HTTP API 4xx/5xx yang teramati. Pemeriksaan teks utama tidak menemukan DEMO-U1, [DEMO], NaN atau Infinity.
- Distributor dan gerai pertama serta klien dan kontak pertama dibuat melalui API. ID induk sesuai setelah pembacaan ulang.
- Jalankan ulang dengan bash qa/test-scenarios.sh phase12 dari akar proyek setelah build. Docker, Chrome dan modul Playwright diperlukan. Jika Playwright tersedia terpisah, atur NODE_PATH ke direktori node_modules yang memuatnya.

## Keputusan

Tunda penggunaan produksi. Hasil ini tidak mencakup semua tombol, akun operasional, data resmi atau hasil penghapusan di staging. Konfigurasi staging masih menunjuk ke 815fda6. Aktivasi bb1368b membutuhkan sudo interaktif. Periksa versi dan kesehatan setelah aktivasi, ulangi simulasi fase 11 pada backup baru, dan tinjau daftar kandidat dengan pemilik data sebelum menghapus apa pun. Setelah data resmi tersedia, cocokkan laporan dan uji alur penawaran sampai kontrak dengan perwakilan pengguna.

## Verifikasi setelah aktivasi, 30 Desember 2026

Log rilis mencatat Staging OK bb1368b pukul 12.10 WIB. Compose menunjuk ke bb1368b. Aset index-DlkNJks4.js cocok di skrip rilis, port lokal 3181 dan HTTPS staging. GET /api/clients tanpa sesi menghasilkan 401. Pemeriksaan langsung status Docker memerlukan sudo interaktif. Penanda generik .unified-release masih memuat 5ef83f7, sehingga jangan gunakan penanda itu untuk menentukan versi aktif.

Backup sebelum aktivasi before-bb1368b-20261230-050809.dump berhasil dipulihkan secara terisolasi. Simulasi menemukan 171 kandidat, 72 baris lain identik, 4 akun dan 35 entri audit setelah rollback. Dua selisih biaya tersirat pada permintaan diskon tetap ada. Belum ada penghapusan staging. Verifikasi kembali kondisi data terkini sebelum eksekusi.
