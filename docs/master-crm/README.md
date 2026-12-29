# Persiapan data master Sales Monitoring & CRM

Delapan CSV ini adalah lembar pengumpulan data untuk ditinjau sebelum pemetaan ID ke CRM. Aplikasi belum mengimpor paket ini secara otomatis. Isi salinan di lokasi internal yang terlindungi. Jangan masukkan password, OTP, nomor rekening, atau data personal yang tidak diperlukan. Simpan file terisi di luar Git.

## Urutan pengisian

1. Tim. Gunakan email kantor unik untuk mencocokkan akun, karyawan, dan sales. Tandai salesRep dengan YA atau TIDAK. Role yang tersedia adalah SALES_MANAGER, SALES_REPRESENTATIVE, SALES_EXECUTIVE, MASTER_DATA_ADMIN dan SUPER_ADMIN. Tinjau terpisah setiap permintaan akses Super Admin.
2. Wilayah. Pakai penamaan konsisten dan email sales dari daftar tim.
3. Produk. SKU harus unik. Gunakan SOFTWARE atau PHYSICAL. Harga dan stok dalam angka tanpa pemisah ribuan. Lengkapi atribut perangkat atau lisensi di katalog sebelum penawaran pertama.
4. Distributor dan gerai. Pakai kode unik sebagai teks agar angka nol di depan tetap ada. Cocokkan kode distributor sebelum membuat gerai.
5. Klien dan kontak. Gunakan ID pelanggan unik. Pilih PROJECT atau RETAIL. Untuk RETAIL periksa pasangan distributor dan gerai. Hubungkan PIC ke ID pelanggan yang sama.
6. Target. Gunakan tanggal pertama setiap bulan dalam format YYYY-MM-01. Isi satu acuan per baris dari emailSales, sku, atau territoryName. Hindari duplikasi acuan dan periode.

## Pemeriksaan sebelum pembersihan

Backup sebelum 9570a1c tanggal 29 Desember 2026 memuat 3 sales, 3 karyawan, 3 wilayah, 6 produk, 3 distributor, 3 gerai, 9 klien, 18 kontak dan 6 target dengan ID DEMO-U1. Terdapat juga 9 lead, 9 peluang, 8 penawaran, 3 kontrak, 3 komisi, 10 tugas, 5 demo dan 2 permintaan diskon bertanda sama. Ini daftar kandidat dari snapshot, bukan daftar penghapusan.

Periksa ulang snapshot terbaru. Telusuri relasi, termasuk 9 catatan client_intelligence dan 2 langkah persetujuan tambahan yang tidak berawalan DEMO-U1. Tinjau juga 6 artikel, 5 item sesi kerja dan 3 akun demo nonaktif. Pertahankan akun aktif, konfigurasi, audit log dan data operasional. Jangan menghapus berdasarkan nama atau awalan ID saja.

Sebelum penghapusan, cocokkan daftar ID dan dependensi dengan pemilik data, pastikan backup baru bisa dipulihkan, lalu minta persetujuan atas daftar final. Uji pada salinan terpisah dahulu. Verifikasi kembali jumlah data, login dan laporan sebelum promosi.
