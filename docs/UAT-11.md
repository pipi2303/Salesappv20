# Fase 11 — Persiapan data master dan simulasi pembersihan

Pada 30 Desember 2026, backup before-815fda6-20261230-012920.dump berhasil dipulihkan ke PostgreSQL 17 tanpa jaringan. Backup mendahului rilis fase 9. Hasil ini tidak membuktikan kondisi database saat ini.

## Hasil simulasi

171 baris di 28 tabel masuk daftar tinjauan. Rincian ID ada di qa/rehearse11.sql.

- Tim dan wilayah mencakup 3 akun demo nonaktif, 3 karyawan, 3 sales dan 3 wilayah.
- Katalog mencakup 6 produk dan 6 baris atribut.
- Distribusi mencakup 3 distributor dan 3 gerai.
- Pelanggan mencakup 9 klien, 18 kontak, 9 catatan intelijen dan 9 komunikasi.
- Penjualan mencakup 9 lead, 9 peluang, 9 aktivitas, 9 baris produk peluang, 10 tugas dan 5 demo.
- Dokumen mencakup 8 penawaran, 8 rincian, 3 kontrak, 2 permintaan diskon dan 4 langkah persetujuan.
- Kinerja mencakup 6 target dan 3 komisi.
- Tinjau isi 6 artikel dan 5 item ruang kerja sebelum memutuskan apakah masih diperlukan.

Seluruh 68 baris lainnya identik setelah simulasi, termasuk Super Admin aktif dan 33 entri audit. ROLLBACK mengembalikan jumlah akun ke 4. Tidak ada perubahan di VPS. Dua permintaan diskon demo memiliki perbedaan biaya tersirat di atas 0,02 poin persentase pada pemeriksaan historis. Jangan jadikan data ini acuan harga resmi.

## Pengujian ulang

Dari akar repositori gunakan backup PostgreSQL format custom dari sumber tepercaya.

```sh
bash qa/restore-check.sh < "$BACKUP"
bash qa/rehearse11.sh < "$BACKUP"
```

Skrip kedua hanya untuk simulasi. Jika daftar berubah atau terjadi perubahan pada baris terlindungi, hentikan proses dan tinjau relasi. Kecocokan ID tidak menjamin isi baris masih sintetis. Periksa juga perubahan isi, referensi teks dan dependensi baru di luar foreign key.

## Sebelum perubahan staging

1. Periksa versi aktif dan buat backup baru. Ulangi kedua pengujian pada backup itu.
2. Ikuti docs/master-crm/README.md. Templat Excel memeriksa sebagian relasi dan duplikasi pada baris 6 sampai 105. Periksa manual kelengkapan, email, akses, atribut produk dan satuan nilai. Simpan data asli di luar Git.
3. Minta pemilik data menyetujui daftar akhir dan pengecualian. Jangan jalankan skrip simulasi pada database aktif.
4. Setelah perubahan yang disetujui, verifikasi login, hak akses, audit, katalog, laporan serta alur penawaran. Simpan backup pemulihan sesuai retensi.
