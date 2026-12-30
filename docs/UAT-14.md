# Fase 14 — Hak akses penjualan

Kebijakan kandidat untuk staging. Sales Manager dan Super Admin melihat transaksi tim. Sales Executive dan Sales Representative tetap setara sampai pembagian kerja resmi tersedia. Master Data Admin mengelola master klien dan wilayah tanpa hak melihat komisi tim.

## Penugasan

- Buat akun aktif lebih dulu. Isi PIC wilayah dengan email akun aktif. Sistem menyimpan ID pada saat penugasan. Nama biasa hanya menjadi label dan tidak memberikan akses. Setelah perpindahan wilayah, akses lead mengikuti PIC baru.
- Lead tanpa wilayah mengikuti ID pembuat. Peluang dan tugas memakai ID pemilik masing-masing. Pemindahan PIC wilayah tidak mengalihkan peluang dan tugas lama.
- Sales melihat klien yang diajukan sendiri atau yang memiliki peluang atas namanya. Ini mencakup kontak, komunikasi dan informasi klien. Pemilik atau yayasan pada formulir bukan identitas login.
- Penawaran mengikuti pembuat, pengajuan diskon mengikuti pemohon. Kontrak terkait peluang mengikuti pemilik peluang. Kontrak tanpa peluang mengikuti pembuat. Jika data lama belum punya identitas terkait, manajer dan Super Admin tetap bisa meninjaunya.
- Komisi pribadi mengikuti kecocokan email akun dan sales. Perubahan email sales dibatasi pada manajer dan Super Admin. Profil sales dengan komisi atau target tidak bisa dihapus langsung.
- Diskon penawaran hingga 10% otomatis. Di atas 10% memerlukan tahap 2 oleh manajer atau Super Admin. Di atas 20% dilanjutkan ke Super Admin, dan di atas 30% ada tahap tambahan Super Admin. Diskon profil klien terpisah. Nilai di atas 20% hanya aktif setelah Super Admin menyetujui persentase yang diajukan.
- Ekspor karyawan tersedia bagi Super Admin, ekspor klien bagi pengelola master dan manajer, ekspor komisi bagi manajer dan Super Admin. Pembatasan tombol tidak bisa mencegah pengguna menyalin data yang memang dapat dilihat. Harga katalog, leaderboard dan direktori ringkas tetap dibagikan kepada pengguna yang masuk.

## Penerapan

Migrasi 20261230060000_sales_access menambah empat kolom opsional. Tidak ada penugasan otomatis berdasarkan nama, penghapusan atau impor akun. Tinjau PIC lama dan ajukan kembali diskon profil lama yang masih menunggu tanpa nilai permintaan. Periksa cakupan laporan tersimpan sebelum membagikan hasil historis.

Jalankan bash qa/test-scenarios.sh phase3 untuk uji kepemilikan, pengalihan PIC, relasi, peran, komisi dan persetujuan. Gunakan PostgreSQL sementara dengan Chrome dan Playwright. Setelah aktivasi staging, periksa versi, kesehatan, login dan daftar akun lewat node qa/staging-read.cjs --phase13. Jangan mengisi staging dengan akun uji.

## Hasil lokal 30 Desember 2026

Build b58ebef dan TypeScript lulus. Pengujian phase3, phase10, phase9, phase5 dan audit lulus setelah Docker lokal kembali tersedia dan pengujian membedakan target tim dari target pribadi. Pemeriksaan mencakup 112 kombinasi navigasi role dan halaman, 24 halaman Super Admin pada lebar 1440, 768 dan 390 piksel, 120 pembacaan API, OTP, transfer PIC, persetujuan diskon profil klien, kontrak, komisi, ekspor CSV dan riwayat laporan. Staging memerlukan aktivasi tersendiri. Pengujian tidak mencakup pengiriman eksternal, seluruh kombinasi data lama atau setiap tombol.
