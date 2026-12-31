# Fase 21 — Pilot staging

Domain pilot https://staging-salescrm.intramedika.co.id. Domain utama tetap pada aplikasi lama.

## Pendaftaran

Jalankan `bash pilot21.sh` di direktori deployment staging. Masukkan satu manajer baru dan satu sales baru yang berwenang, email kantor, wilayah baru, region, periode YYYY-MM serta target individu. Target wilayah opsional. Tinjau email dengan teliti karena kedua akun langsung aktif setelah SIMPAN. Bila sudah ada akun, karyawan, profil atau wilayah dengan identitas yang sama, hentikan dan tinjau relasi yang sudah ada. Jangan membuat email alternatif untuk melewati pemeriksaan.

Pembuatan akun dan relasi berlangsung dalam satu transaksi. Password awal acak tidak diberikan kepada siapa pun. Masing-masing peserta membuka Lupa Password di staging, menggunakan OTP sendiri, menetapkan password lalu login. Tidak ada undangan otomatis.

## Uji bisnis

| Peserta | Uji | Bukti yang dicatat |
|---|---|---|
| Sales | Login, periksa target bulan yang dipilih, buka wilayah, buat satu lead yang disetujui untuk pilot dan satu tugas | Nama modul, waktu, hasil |
| Manajer | Login, periksa lead dan tugas anggota, cocokkan KPI serta target bulan yang sama | Selisih atau lulus |
| Super Admin | Periksa atasan, akun aktif, profil komisi, wilayah dan jejak audit. Putuskan apakah data pilot dipertahankan | Keputusan dan penanggung jawab |

Jalankan `bash pilot21.sh --status` untuk membaca ringkasan tanpa mendaftarkan ulang. Ringkasan mengecek target bulan berjalan WIB. Target bulan depan baru dihitung pada bulan tersebut. Riwayat login bukan bukti persetujuan bisnis.

Jika terjadi salah penugasan, Super Admin segera menonaktifkan akun terkait dan meninjau jejak audit. Hindari pengiriman keluar, konfirmasi pembayaran dan data fiktif di staging. Sebelum pengalihan, ikuti UAT-20.md untuk backup final, verifikasi salinan luar VPS, persetujuan bisnis, pengalihan monitoring dan rencana kembali ke rute lama.
