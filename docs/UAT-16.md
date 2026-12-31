# Fase 16 — Hierarki organisasi

Super Admin membuka Admin System → Pengguna. Buat Sales Manager aktif terlebih dahulu. Tambah atau edit Sales Executive dan Sales Representative, pilih Atasan langsung, lalu simpan. Kolom nama atasan di data karyawan tidak memberikan akses. Gunakan email akun yang sama untuk profil komisi, direktori karyawan, dan PIC wilayah.

- Setiap anggota punya maksimal satu atasan. Manajer melihat data sendiri dan anggota langsung yang aktif. Anggota tanpa atasan tidak masuk tim manajer mana pun.
- Pindahkan seluruh anggota termasuk yang nonaktif sebelum mengganti peran atau menonaktifkan manajer. Perubahan tercatat di audit. Akses diperiksa ulang setiap permintaan. Muat ulang halaman untuk memperbarui tampilan.
- Wilayah menentukan akses lead yang sudah memiliki wilayah. Lead tanpa wilayah mengikuti pembuat. Penugasan tugas dan peluang mengikuti pemilik. Toko dan distributor mengikuti PIC atau pengaju bila belum ada PIC. Master Data Admin tetap mengelola data induk.
- Diskon di atas 10% memerlukan atasan langsung atau Super Admin. Pengajuan manajer sendiri dan anggota tanpa atasan ditangani Super Admin. Tahap di atas 20% dan 30% tetap khusus Super Admin.
- Laporan baru dan terjadwal membaca susunan tim saat dijalankan. Riwayat agregat yang sudah dibuat tetap milik pembuat laporan. Demo lama tanpa ID pembuat hanya terlihat oleh Super Admin.

## Verifikasi

Jalankan `bash qa/test-scenarios.sh phase15` dengan Docker lokal. Periksa dua tim, penugasan dan penolakan akses langsung, wilayah, analitik, laporan, keputusan diskon, komisi, dan pemindahan anggota tanpa login ulang. `bash qa/test-scenarios.sh phase3` menguji juga sesi admin serta pembatasan data terkait.

Saat rilis, `deploy/v2/check-hierarchy.sh` menjalankan pengujian dua tim terhadap image kandidat di jaringan loopback terisolasi. PostgreSQL memakai tmpfs tanpa port publik dan tanpa koneksi ke database CRM. Jika pengujian gagal, hentikan rilis sebelum migrasi staging.
