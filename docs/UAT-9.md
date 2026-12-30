# Fase 9 — Penawaran, persetujuan diskon dan kontrak

## Alur pengguna

1. Buat peluang di CRM. Gunakan nama perusahaan yang sama di peluang dan penawaran. Buka detail draft di Quotation Management atau Configure, Propose & Quote.
2. Jika belum terhubung, pilih peluang terbuka. Untuk diskon yang memerlukan keputusan, masukkan HPP total seluruh barang dan alasan, lalu pilih **Ajukan diskon**. Pengajuan dari menu Discount Approval yang dibuat terpisah tidak membuka pengiriman penawaran.
3. Aturan mengikuti diskon efektif tertinggi di antara baris produk. Misalnya diskon item 10% dan tambahan 10% menyisakan 90% × 90% = 81% harga awal. Diskon efektifnya 19%. Ringkasan nominal dan margin dihitung dari total transaksi. HPP diisi manual dan tidak ditambahkan sebagai kolom tersendiri.
4. Sampai 10% tidak perlu persetujuan tambahan. Di atas 10% perlu Sales Manager atau Super Admin. Di atas 20% dan di atas 30% masing-masing menambah satu tahap Super Admin sesuai aturan yang sudah ada. Di Discount Approval, periksa nomor penawaran, rincian, alasan dan margin.
5. Setelah diputuskan, pilih **Perbarui status** di detail. Selama keputusan tertunda, perubahan draft terkunci. Penolakan, penawaran balik atau kedaluwarsa tidak membuka pengiriman. Perubahan isi draft membatalkan tautan persetujuan sebelumnya. Gunakan duplikasi bila penawaran sudah terkirim dan membutuhkan revisi.
6. Setelah diizinkan, unduh PDF dan kirim secara manual. Tombol **Tandai sudah dikirim** mencatat status. Persetujuan klien dicatat terpisah melalui **Approve Quote** di CPQ. Untuk peluang terhubung, konfirmasi ini mengganti daftar produk dan nilai peluang dengan harga bersih transaksi. Peluang tetap terbuka sampai sales mencatat alasan penutupan.
7. Pada pembuatan kontrak, pilih penawaran yang sudah disetujui. Periksa pelanggan, nilai, tanggal dan produk. Kontrak mandiri tetap tersedia. Komisi dihitung dari komisi dasar ditambah bonus per sales dan periode. Tidak ada asumsi persentase komisi penjualan baru.

## Batas pengujian

- Gunakan database Docker lokal sementara untuk menjalankan bash qa/test-scenarios.sh phase8 (integrasi), phase1 (browser) dan phase3 (role). Jalankan satu per satu. Jangan gunakan data produksi.
- Periksa bahwa draft 15% tidak bisa dikirim, penolakan dan persetujuan sebagian tetap mengunci, perubahan harga memerlukan persetujuan baru, dan persetujuan penawaran menyelaraskan nilai peluang dan produk. Bandingkan kontrak dengan laporan bulanan, tim, wilayah dan produk.
- Berkas yang sudah pernah diunduh, proposal lokal terpisah dan email di luar CRM tidak dapat dikendalikan oleh status penawaran. Data lama tidak disetujui secara retroaktif. Tinjau penawaran lama yang memiliki diskon tinggi secara terpisah.
- Setelah aktivasi, cek versi staging, kesehatan layanan dan jalankan pemeriksaan navigasi masuk. Gunakan master bisnis terverifikasi sebelum produksi.
