# Fase 15 — Konfigurasi organisasi dan komisi

Jalankan python3 qa/master13.py "$FILE_XLSX" --organization untuk memeriksa Tim dan Wilayah saja. Bisa juga memakai direktori CSV. Cocokkan setiap nama atasan sales dengan satu Sales Manager. Tinjau manual jika ada nama sama atau jalur pelaporan khusus. Pemeriksaan ini tidak membuat akun dan tidak mengubah akses.

Nama atasan adalah informasi karyawan. Kedua Sales Manager dalam pengujian lokal dapat membaca lead yang sama. Konfirmasikan cakupan akses sebelum memberikan role Sales Manager. Sales Executive dan Sales Representative tetap setara.

## Urutan konfigurasi

1. Cocokkan email di daftar resmi dengan akun aktif. Hindari membuat ulang akun yang sudah ada. Berikan hak Super Admin hanya setelah persetujuan tersendiri.
2. Super Admin membuat akun dan profil karyawan. Gunakan email kantor yang sama pada profil sales untuk komisi. Jangan menyimpan password atau OTP di lembar kerja.
3. Tetapkan email akun aktif sebagai PIC wilayah. Pastikan akses lead berpindah saat PIC diganti. Tinjau penugasan peluang dan tugas tersendiri.
4. Periksa agregat melalui node qa/staging-read.cjs --phase15 dengan login manual Super Admin. Pencocokan email hanya pemeriksaan awal. Verifikasi hak akses memakai akun masing-masing.
5. Jalankan bash qa/test-scenarios.sh phase15 untuk uji lokal. Pengujian memakai database baru tanpa data perusahaan. Tidak ada email atau transfer dana.

## Hasil uji lokal

Lulus untuk enam akun pada lima role, pembuatan karyawan, profil sales, pergantian PIC, persetujuan diskon 25%, isolasi komisi, penolakan tanggal tidak valid, dan proses pembayaran. Komisi baru harus PENDING. Nominal dan jumlah transaksi harus disesuaikan sebelum persetujuan. Tanggal pembayaran hanya bisa ditulis ketika status berganti dari APPROVED menjadi PAID. Manajer atau Super Admin dapat menjalankan kedua tahap tersebut.
