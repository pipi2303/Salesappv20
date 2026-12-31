# Pra-go-live Sales Monitoring & CRM

**Keputusan 31 Desember 2026 — Tunda pengalihan domain.** Pemeriksaan staging pukul 09.57 WIB menemukan satu Super Admin aktif dan nol sales aktif. Belum ada bukti penerimaan pengguna bisnis. CRM lama tetap melayani domain utama.

## Bukti dan batas pemeriksaan

| Pemeriksaan | Hasil |
|---|---|
| Isolasi Docker | Aplikasi, jaringan, port dan volume staging terpisah. |
| Kesehatan data staging | Tidak ada migrasi tertunda, sesi aktif akun nonaktif atau selisih nilai kontrak yang terdeteksi. Nol sales membuat validasi tim riil belum dapat dilakukan. |
| Arsip rutin 30 Desember 00.33 WIB | Restore terisolasi berhasil, 37 tabel dan 3 komisi. Arsip foto terbaca. |
| Arsip sebelum Fase 17 pada 31 Desember 09.42 WIB | Restore terisolasi berhasil, 37 tabel dan 0 komisi. |
| Keterbatasan | Kedua arsip berasal dari staging. Keduanya tidak membuktikan pemulihan produksi lama. Perbedaan jumlah komisi perlu ditinjau terhadap pembersihan data uji. |

## Inventaris 31 Desember 2026 pukul 10.28 WIB

Log `.release-1920261231032841.log` selesai. CRM lama dan staging masing-masing memiliki satu Super Admin aktif dan nol akun nonaktif. Semua tabel bisnis yang diperiksa kosong. Lima kolom relasi yang diperiksa tersedia di staging dan belum ada di CRM lama. Identitas kedua admin tidak dibandingkan.

Tidak ada transaksi atau data master dalam cakupan ini yang perlu diimpor. Pertahankan akun staging dan periksa login serta pemulihannya. Konfirmasikan apakah ada sumber di luar kedua database, termasuk spreadsheet dan data yang tersimpan di browser. Mulai dengan tim percontohan dan ulangi inventaris saat penghentian input sebelum pengalihan. Jika ada data masuk, tinjau selisih terlebih dahulu.

## Urutan kerja

1. Jalankan inventaris agregat kedua CRM. Gunakan kolom ID DEMO-U1 sebagai petunjuk saja. Relasi turunan dan data tanpa penanda juga perlu diperiksa. Jangan menghapus atau memindahkan data otomatis.
2. Pemilik bisnis menentukan sumber utama untuk tim, wilayah, katalog, pelanggan, transaksi aktif dan riwayat. Catat untuk tiap kelompok apakah akan dipindahkan, diarsipkan atau dibuat dari data resmi. Jangan impor password, OTP, sesi atau token.
3. Cocokkan email kantor unik dengan karyawan dan profil komisi. Hubungkan atasan menggunakan ID akun aktif. Wilayah perlu PIC aktif. Tetapkan pemilik lead, kontrak dan demo yang belum memiliki relasi. Data tanpa pemilik yang jelas harus ditinjau sebelum migrasi.
4. Bila memakai Master-CRM.xlsx, isi salinan internal sheet Tim dan Wilayah, lalu Target dengan tanggal 1 bulan berlaku. Periksa dengan `python3 -B qa/master13.py "/lokasi/Master-CRM.xlsx" --organization`. Pemeriksaan nama atasan di file hanya untuk menyaring ambiguitas. Periksa ID akun saat memasukkan data. Jangan mengirim kredensial atau memasukkan file terisi ke Git.
5. Uji migrasi di salinan terisolasi. Rekonsiliasi jumlah per kelompok, nilai transaksi, komisi dan tautan foto. Uji pemulihan backup terkini CRM lama dan pastikan salinan luar VPS tersedia sebelum pergantian.
6. Jalankan uji penerimaan bersama perwakilan tim. Gunakan staging dengan data yang disetujui. Hindari pengiriman ke pelanggan atau pembayaran nyata. Catat hasil per skenario tanpa data pribadi.

## Lembar penerimaan

Isi hasil dengan Lulus, Gagal, Belum diuji atau Tidak berlaku disertai alasan. Catat penanggung jawab, tanggal dan referensi bukti internal.

| Peran | Skenario | Hasil yang diharapkan | Hasil dan bukti |
|---|---|---|---|
| Super Admin | Periksa penugasan dua tim | Atasan, profil, wilayah dan target sesuai daftar resmi | Belum diuji |
| Admin Data Master | Periksa pelanggan, produk dan target wilayah | Tidak ada duplikasi. Target bulan WIB benar. Tidak dapat membaca komisi | Belum diuji |
| Sales Representative | Buka tugas, kunjungan dan tindak lanjut | Foto sesuai kunjungan. Tidak muncul data tim lain | Belum diuji |
| Sales Executive | Telusuri lead sampai kontrak | Nilai bersih konsisten. Diskon di atas batas menunggu persetujuan | Belum diuji |
| Sales Manager | Periksa KPI, diskon dan komisi | Hanya data tim sendiri. Komisi pribadi tidak bisa diproses sendiri | Belum diuji |
| Pemilik bisnis | Cocokkan data lama dan hasil simulasi | Semua perbedaan telah dijelaskan dan disetujui | Belum diuji |

## Keputusan akhir

Sebelum pengalihan, catat jadwal penghentian input, backup final kedua sistem, penanggung jawab DNS/proksi, pembaruan monitoring dan rencana kembali ke rute lama. Bila saldo berbeda atau akses lintas tim terdeteksi, hentikan pengalihan. Rekonsiliasi transaksi yang sudah masuk sebelum memulihkan rute.

Pemilik bisnis ______ · Pengelola VPS ______ · Tanggal ______ · Keputusan ______
