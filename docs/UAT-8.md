# Sales Monitoring & CRM — UAT fase 8

30 Desember 2026 WIB · Versi aplikasi 8a67ba3 · Staging Intramedika

**Keputusan sementara — tunda produksi.** Uji transaksi dilakukan di PostgreSQL lokal sementara dengan data contoh. Hasil tersebut belum membuktikan kelengkapan data bisnis maupun penerimaan oleh setiap pengguna.

## Hasil

| Area | Bukti dan batas pengujian |
| --- | --- |
| 8A Transaksi | Melalui API lokal, Sales Representative membuat lead dan klien, mengonversi lead sekali dan menerima 409 saat mengulang. Penawaran Lab Terpadu Rp85.000.000 mendapat diskon 15%. Sales Manager menyetujui Rp72.250.000. Penawaran, peluang menang dan kontrak aktif bernilai sama. Tanggal kontrak terbalik ditolak. |
| 8B Akses | Lima role diuji lokal. Pembatasan akun admin, tugas, aktivitas, perubahan penawaran dan akses komisi lulus. Sales ditolak saat memutuskan diskon 15%. Keputusan kedua ditolak. Pencabutan sesi dan OTP serta perlindungan admin terakhir lulus. |
| 8C Rekonsiliasi | Kenaikan laporan bulanan, tim, wilayah dan produk masing-masing Rp72.250.000. Ini empat tampilan transaksi yang sama. Tes mengirim harga bersih ke peluang secara eksplisit. |
| 8D Staging | Berkas utama HTTPS sama persis dengan build lokal. Workspace tanpa login mengembalikan 401. |
| 8D Pemulihan | Backup sebelum rilis 8a67ba3 tanggal 30 Desember 2026 pukul 07.06 WIB dipulihkan ke PostgreSQL 17 di Docker tanpa jaringan dengan volume sementara. 37 tabel publik, tidak ada constraint belum tervalidasi. Pengujian ini tidak mencakup pemulihan seluruh VPS. |

## Pemeriksaan backup

- Seluruh 6 produk, 9 klien, 9 lead, 9 peluang, 8 penawaran, 3 kontrak dan 6 target bertanda DEMO-U1. Satu akun aktif berperan Super Admin. Hitungan ini berasal dari backup sebelum rilis.
- Enam SKU terisi dengan harga positif. Delapan baris penawaran sesuai harga katalog dan jumlah setelah diskon. Seluruh subtotal dan total sesuai. Nilai tiga kontrak sesuai peluang. Tiga komisi cocok dengan komisi dasar ditambah bonus. Enam target dimulai tanggal satu tanpa nilai negatif.
- Dua pengajuan demo memiliki nominal diskon yang benar tetapi margin akhir tidak sesuai bila HPP tetap. Untuk harga awal 100 dan HPP 70, harga akhir 85 memberi margin 15/85 atau 17,65%. Data lama berisi 15%. Rumus generator lokal diperbaiki dan diuji pada dua contoh baru. Catatan lama tidak diubah.

## Syarat penerimaan operasional

1. Verifikasi alur persetujuan bersama pemilik proses. Formulir diskon belum mengirim ID peluang. Tes API memasukkannya secara eksplisit. Persetujuan diskon dan perubahan status penawaran dilakukan terpisah. Sebelum pengiriman, cocokkan nomor penawaran, peluang, produk, nominal dan keputusan manajer. Belum ada bukti bahwa aplikasi otomatis menahan penawaran yang belum disetujui.
2. Cocokkan HPP dengan sumber resmi karena HPP masih diisi manual. Putuskan koreksi dua contoh lama atau keluarkan saat pemisahan data demo.
3. Validasi delapan lembar di master-crm bersama pemilik data. Gunakan akun UAT per role dan cek wilayah serta kepemilikan dengan pengguna terkait. Jangan menghapus data berdasarkan awalan ID saja karena sebagian baris turunan menggunakan ID lain.
4. Gunakan basis produksi bersih dengan backup dan pemeriksaan ulang jumlah data. Jangan menyalin data demo ke produksi.

## Pengulangan

Dari cabang feature/crm-unified dengan dependensi dan build lokal tersedia, jalankan satu per satu. Pengujian browser memerlukan Playwright, Chrome dan pdftotext.

```sh
bash qa/test-scenarios.sh phase8
bash qa/test-scenarios.sh phase3
bash qa/test-scenarios.sh phase1
bash qa/test-scenarios.sh phase5
node qa/staging-read.cjs
```

Untuk memeriksa backup CRM tepercaya dalam format PostgreSQL custom, arahkan isinya ke stdin bash qa/restore-check.sh. Tinjau hasil agregat termasuk selisih margin. Keberhasilan restore saja tidak membuktikan bahwa semua nilai benar.

## Hasil tambahan

- Pemeriksaan staging dengan sesi pengguna berhenti setelah lima menit tanpa navigasi terdeteksi. Ulangi login interaktif untuk mengukur respons API setelah masuk dan memverifikasi menu staging.
- Dua uji lokal masing-masing 120 permintaan baca menghasilkan median 11 dan 36 ms, persentil ke-95 sebesar 65 dan 184 ms, maksimum 218 dan 858 ms. Ini tidak mengukur kapasitas VPS.
- Uji ulang PDF penawaran, kontrak dan katalog, harga dari katalog, margin tersimpan, serta pengingat kontrak lulus. Pemeriksaan navigasi pertama berhenti setelah 24 halaman Super Admin saat menunggu menu role berikutnya. Skrip kini memeriksa respons login tersendiri serta menunggu navigasi awal maksimal 30 detik.
- Delapan CSV master di repositori hanya berisi header. Harga dan target operasional belum dibandingkan dengan data perusahaan.
- Uji ulang lokal lulus. Login HTTP 200 dan navigasi 24 halaman untuk Super Admin, 22 halaman untuk masing-masing empat role lain, tanpa kegagalan. Pemeriksaan 24 halaman pada lebar 390 dan 1440 piksel lulus.
