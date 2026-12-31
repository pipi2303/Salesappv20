# Fase 17 — Validasi kesiapan operasional

## Pemeriksaan tanpa menulis data

Dari direktori deploy aktif, jalankan `bash check-ready17.sh`. Skrip memeriksa isolasi Docker dan menghitung indikator dalam satu transaksi PostgreSQL baca-saja. Periode memakai WIB. Hasil tidak mencantumkan identitas atau nominal komisi.

- Jika jumlah sales aktif nol, validasi tim riil masih menunggu pendaftaran. Nol temuan pada tabel kosong belum membuktikan kesiapan.
- Periksa satu karyawan dan satu profil sales untuk setiap email login sales. Perbedaan kapitalisasi dan spasi perlu ditinjau karena aplikasi mencocokkan email secara persis.
- Atasan kosong atau wilayah kosong bisa disengaja. Pastikan pengajuan anggota tanpa manajer ditangani Super Admin. Periksa PIC aktif dan kuota positif untuk wilayah yang digunakan.
- Periksa tanggal periode yang bukan tanggal 1 terhadap dokumen sumber. Hindari memindahkan periode otomatis karena dapat menimpa target yang sudah ada.
- Super Admin memproses komisi manajer. Manajer dapat membaca komisi sendiri dan memproses anggota langsung. Cocokkan jumlah komisi dengan komisi dasar ditambah bonus dan periksa tanggal pembayaran.

## Uji lokal

Gunakan database sementara dari `qa/test-scenarios.sh`. Jalankan skenario satu per satu.

| Skenario | Cakupan |
|---|---|
| phase15 | Dua tim, lima peran, target individu dan wilayah, dashboard, larangan memproses komisi sendiri, laporan, perpindahan anggota |
| phase8 | Lead sampai kontrak, diskon, komisi dan pendapatan |
| phase5 | 120 permintaan baca, navigasi lima peran dan tata letak 24 halaman |
| audit | API, pembatasan akses, tombol, pencarian, tab dan alur modul |

Rilis menguji dua tim di database sementara sebelum aktivasi. Setelah deployment, periksa keluaran audit agregat sebelum menyimpulkan kesiapan tim.
