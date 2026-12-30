# Fase 13 — Persiapan data resmi

Pada 30 Desember 2026, login interaktif Super Admin di HTTPS staging berhasil. Pemeriksaan dengan node qa/staging-read.cjs --phase13 menemukan satu pengguna dan 17 daftar kosong. Pipeline, target dan pendapatan bulanan selama 12 bulan serta pendapatan leaderboard bernilai nol. Navigasi 24 halaman lulus. Pada simulasi lebar 390 piksel, Email Communication Hub, Custom Report Builder dan Knowledge Base tidak meluap secara horizontal. Pengujian membatasi permintaan ke GET dan HEAD serta login dan logout. Pengiriman email dan webhook tidak diuji.

## Pemeriksaan lokal

Simpan berkas terisi di luar Git. Gunakan Python 3 dengan openpyxl untuk Excel atau pustaka standar untuk folder CSV. Nama sheet dan kolom mengikuti templat fase 11. Jangan memasukkan password atau OTP.

```sh
python3 qa/master13.py "$FILE_XLSX" --team-only
python3 qa/master13.py "$FILE_XLSX"
python3 qa/master13.py "$FOLDER_CSV"
python3 -B qa/test_master13.py
```

Pemeriksaan lengkap menandai kelompok kosong untuk ditinjau. Bila bisnis tidak memakai kelompok tertentu, catat pengecualian tanpa mengisi baris fiktif. Pemeriksaan tim dapat berjalan sendiri. Hasil menampilkan jumlah dan lokasi temuan tanpa nilai isian. Akses Super Admin selalu membutuhkan tinjauan terpisah. Validator tidak mengimpor data dan belum membandingkan dengan akun yang sudah ada.

Kedua templat masih kosong. Setelah data resmi tersedia, cocokkan email dengan akun aktif, sepakati hak akses dan penugasan, validasi atribut katalog, lalu lakukan uji transaksi pada salinan terisolasi sebelum memasukkan data di staging.
