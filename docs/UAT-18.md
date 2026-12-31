# Fase 18 — Keputusan penggunaan Sales Monitoring & CRM

Pemeriksaan 31 Desember 2026 WIB. Kandidat staging `291618a`. **Tunda pergantian domain utama** sampai data, pemulihan, dan persetujuan pengguna terkonfirmasi.

## Pemeriksaan teknis

- [x] HTTPS staging dan domain utama merespons 200. Staging menampilkan Sales Monitoring & CRM. Domain utama masih menampilkan Sales Monitoring Pro. Jangan anggap kedua database sama.
- [x] Akses tanpa sesi ke profil, pengguna, komisi, analitik dan audit staging melalui port internal mengembalikan 401.
- [x] Pengujian lokal lima peran dan dua tim mencakup penugasan, perpindahan tim, target, komisi, diskon, sesi dan OTP.
- [x] Uji lokal backup bulanan, arsip foto contoh, pemulihan PostgreSQL dan retensi tiga bulan. Pemeriksaan 30 menit tidak mengirim email. Ringkasan harian pukul 08.00 WIB tercatat dikirim oleh SMTP, penerimaan di kotak masuk belum dikonfirmasi.
- [ ] Jalankan `bash check-live18.sh` dari direktori deployment staging. Periksa isolasi, Super Admin aktif, sesi akun nonaktif, migrasi, selisih kontrak dan indikator Fase 17. Tinjau setiap pengecualian, termasuk akun tanpa atasan, profil atau wilayah. Nol sales berarti belum ada validasi tim riil.
- [ ] Pastikan ada dua hasil restore sukses dan arsip foto dapat dibaca. Uji menggunakan PostgreSQL sementara secara bergantian tanpa jaringan, port publik, atau volume aktif. Pemeriksaan tar tidak membuktikan semua foto cocok dengan kunjungan.
- [ ] Cocokkan periode backup dengan kebutuhan pemulihan. Desember memakai pasangan arsip sebelum perpindahan jadwal. Periksa pasangan Januari setelah 1 Januari pukul 02.00 WIB. Backup bulanan dapat kehilangan perubahan hampir sebulan. Pastikan tersedia salinan luar VPS sebelum bergantung pada pemulihan saat VPS hilang.

## Uji penerimaan tim

Gunakan akun masing-masing. Catat tanggal, peran, hasil dan bukti tanpa password atau OTP. Gunakan data resmi yang diizinkan. Hindari pengiriman email pelanggan dan pembayaran nyata saat simulasi.

| Penanggung jawab | Pemeriksaan | Hasil |
|---|---|---|
| Super Admin | Cocokkan akun aktif, karyawan, email profil komisi, atasan langsung, PIC wilayah dan target bulan WIB. | ☐ |
| Master Data Admin | Periksa data induk, duplikasi pelanggan serta target wilayah. Pastikan komisi tidak terlihat. | ☐ |
| Sales Representative | Periksa tugas, wilayah, kunjungan, foto dan tindak lanjut. Pastikan data tim lain tidak terlihat. | ☐ |
| Sales Executive | Telusuri lead, peluang, penawaran, persetujuan diskon dan kontrak. Cocokkan nilai bersih. | ☐ |
| Sales Manager | Cocokkan dashboard, KPI dan laporan dengan anggota langsung. Periksa pembatasan persetujuan komisi pribadi. | ☐ |
| Pemilik bisnis | Verifikasi saldo awal, jumlah pelanggan, peluang terbuka, kontrak, komisi dan penerimaan ringkasan harian. | ☐ |

## Sebelum pergantian domain

- [ ] Tentukan sumber data resmi dan aturan migrasi dari aplikasi lama. Catat jumlah dan nilai sebelum serta sesudah migrasi. Hentikan sementara penulisan pada waktu yang disepakati agar tidak terbentuk dua sumber data.
- [ ] Verifikasi cadangan terakhir database dan foto kedua sistem. Siapkan pemulihan sesi dan pembatalan token lama sebelum membuka hasil restore untuk pengguna.
- [ ] Dokumentasikan rute lama, penanggung jawab dan waktu pengembalian. Uji HTTPS, login, pembatasan peran, foto, dashboard, laporan dan monitoring eksternal setelah perpindahan. Pemantau Mac saat ini memeriksa staging dan bergantung pada Mac yang menyala.
- [ ] Bila ada akses lintas tim, selisih transaksi, gagal login atau gagal menyimpan, hentikan transaksi baru. Rekonsiliasi perubahan sebelum kembali ke rute lama. Jangan menimpa database yang menerima transaksi.
- [ ] Keputusan pemilik bisnis dan pengelola VPS dicatat sebelum perubahan domain.

Catatan keputusan — tanggal ______ · penanggung jawab ______ · lanjut / tunda ______ · kendala ______
