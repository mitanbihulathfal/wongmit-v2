# WONG MIT v2

Website Online Guru MI Tanbihul Athfal. Kerangka aplikasi statis berbasis HTML, Tailwind CSS CDN, JavaScript ES modules, Firebase Authentication, dan Cloud Firestore. Tidak memerlukan build step dan dapat di-host dari root GitHub Pages.

## Menjalankan

Buka `index.html` melalui server lokal statis atau deploy repository ke GitHub Pages. Firebase Authentication harus mengaktifkan provider Email/Password. Tambahkan domain GitHub Pages ke Authorized domains pada Firebase Authentication.

Login menerima username dan password. Aplikasi mengubah username menjadi `username@wongmit.local` sebelum autentikasi. Tidak ada pendaftaran akun dari aplikasi.

## Menyiapkan akun

Buat akun Email/Password di Firebase Authentication dengan email sintetis tersebut. Kemudian buat `users/{uid}` di Firestore menggunakan UID Firebase Auth dan field minimal:

```json
{
  "displayName": "Nama Guru",
  "role": "Guru Mapel",
  "isActive": true,
  "username": "60708585010",
  "teacherId": null
}
```

Role mengikuti `docs/FIRESTORE_SCHEMA.md`: `Admin`, `Kepala Sekolah`, `Wali Kelas`, atau `Guru Mapel`. Jangan memberikan role Admin melalui aplikasi klien. Gunakan `firestore.rules` dan tinjau kembali sebelum deployment produksi.

## Firebase config

Konfigurasi web Firebase untuk project `wongmit-app` sudah ditempatkan di `js/firebase-init.js`. Firebase Web config digunakan di browser dan bukan pengganti Firestore Security Rules. `FirebaseConfig.txt` sudah diabaikan Git; setelah memastikan aplikasi berjalan, hapus file catatan tersebut bila tidak lagi diperlukan.

## Cakupan saat ini

Login, pemulihan sesi Firebase, pemuatan profil Firestore, logout, shell responsif, serta placeholder Dashboard, Absensi, Rekap, dan Pengaturan. Logika domain absensi, rekap, dan pengaturan belum dibuat.