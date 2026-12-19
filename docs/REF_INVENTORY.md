# Inventaris Referensi WONG MIT v1

Dokumen ini dibuat hanya dari daftar nama file, ukuran byte, dan jumlah baris pada `_ref/`. Isi kode referensi tidak dibaca.

## Ringkasan

- Lokasi referensi: `_ref/apps-script/`
- Jumlah file: 38
- Total ukuran: 593.433 byte
- Total baris: 31.526
- Catatan struktur: `_ref/` saat ini tidak memuat root `index.html` v1. Pada proyek lama, `index.html` di luar `apps-script` berfungsi sebagai framing/iframe; inti UI berada pada `_ref/apps-script/index.html`.

## Daftar File

| File | Ukuran | Baris | Modul/panduan migrasi |
| --- | ---: | ---: | --- |
| `.clasp.json` | 276 B | 16 | Konfigurasi deployment Apps Script; jangan disalin ke WONG MIT v2. |
| `appsscript.json` | 204 B | 10 | Manifest Apps Script; hanya sebagai catatan batasan platform lama. |
| `Absensi.js` | 10.384 B | 745 | Backend/domain Absensi; petakan alur ke Firestore dan modul JS v2. |
| `Auth.js` | 4.776 B | 314 | Auth/session/role lama; ganti dengan Firebase Auth + profil `users/{uid}`. |
| `Calendar.js` | 4.460 B | 270 | Kalender, hari libur, dan konteks absensi; jadikan utility v2 terpisah. |
| `Code.js` | 7.613 B | 425 | Orkestrator/shared boundary lama; audit fungsi sebelum pemisahan modul. |
| `Dashboard.js` | 9.589 B | 623 | Backend Dashboard; migrasikan query dan ringkasan ke Firestore. |
| `Export.js` | 1.117 B | 95 | Utility export lama; rancang ulang untuk browser/Firestore. |
| `Guru.js` | 2.620 B | 171 | CRUD Guru; petakan ke koleksi `teachers`. |
| `GuruMengajar.js` | 13.884 B | 1.211 | Jadwal guru mengajar; petakan ke `teachingAssignments`. |
| `Import.js` | 1.510 B | 155 | Import lama; jadikan alur import v2 yang terpisah dan tervalidasi. |
| `index.html` | 89.845 B | 5.437 | Shell SPA lama; inti UI lama berada di file ini, bukan root framing. |
| `js_absensi.html` | 49.503 B | 2.045 | Frontend Absensi; referensi perilaku dan UX, bukan salinan GAS. |
| `js_dashboard.html` | 17.843 B | 688 | Frontend Dashboard; referensi komponen dan alur render. |
| `js_guru.html` | 10.686 B | 448 | Frontend CRUD Guru. |
| `js_gurumengajar.html` | 33.975 B | 1.624 | Frontend jadwal guru mengajar. |
| `js_import.html` | 4.758 B | 280 | Frontend import. |
| `js_kelas.html` | 9.615 B | 433 | Frontend CRUD Kelas. |
| `js_mapel.html` | 27.628 B | 1.439 | Frontend CRUD Mata Pelajaran. |
| `js_pengaturan.html` | 62.049 B | 3.128 | Frontend Pengaturan; pisahkan identitas aplikasi/sekolah/sistem. |
| `js_rekap.html` | 29.214 B | 1.173 | Frontend Rekap; gunakan sebagai referensi UX/filter. |
| `js_siswa.html` | 56.738 B | 2.498 | Frontend CRUD/import/export Siswa. |
| `Kelas.js` | 3.137 B | 214 | CRUD Kelas; petakan ke koleksi `classes`. |
| `Mapel.js` | 6.553 B | 587 | CRUD Mata Pelajaran; petakan ke koleksi `subjects`. |
| `MasterData.js` | 3.022 B | 163 | Shared master data lama; rancang query Firestore terarah. |
| `page_absensi.html` | 7.107 B | 426 | View Absensi; referensi struktur section. |
| `page_dashboard.html` | 3.743 B | 184 | View Dashboard. |
| `page_guru.html` | 4.038 B | 216 | View Guru. |
| `page_gurumengajar.html` | 18.229 B | 939 | View jadwal guru mengajar. |
| `page_kelas.html` | 2.834 B | 163 | View Kelas. |
| `page_login.html` | 1.872 B | 78 | View login lama; jangan menyalin alur GAS/session. |
| `page_pengaturan.html` | 6.281 B | 368 | View Pengaturan. |
| `page_rekap.html` | 30.123 B | 1.174 | View Rekap. |
| `page_siswa.html` | 9.128 B | 411 | View Siswa. |
| `Pengaturan.js` | 9.358 B | 605 | Backend Pengaturan; petakan ke `settings/{documentId}`. |
| `Rekap.js` | 17.658 B | 1.332 | Backend Rekap; rancang ulang sebagai query/aggregate Firestore. |
| `Sistem.js` | 8.793 B | 424 | Sistem/maintenance; audit kebutuhan backend tepercaya. |
| `Siswa.js` | 13.270 B | 1.014 | CRUD/import/export Siswa; petakan ke koleksi `students`. |

## Panduan Migrasi Per Modul

1. **Autentikasi dan role:** gunakan `Auth.js` serta `page_login.html` hanya sebagai referensi alur lama. WONG MIT v2 memakai Firebase Auth dan `users/{uid}`.
2. **Dashboard:** baca `Dashboard.js`, `js_dashboard.html`, dan `page_dashboard.html` untuk perilaku UI; pertahankan query Firestore terarah.
3. **Absensi:** baca `Absensi.js`, `js_absensi.html`, dan `page_absensi.html`; jangan menyalin boundary GAS.
4. **Guru/Kelas/Mapel/Siswa:** gunakan pasangan `*.js`, `js_*.html`, dan `page_*.html` sebagai referensi domain; petakan ke koleksi Firestore yang sudah disetujui.
5. **Guru Mengajar:** gunakan `GuruMengajar.js`, `js_gurumengajar.html`, dan `page_gurumengajar.html` untuk jadwal dan validasi.
6. **Rekap:** gunakan `Rekap.js`, `js_rekap.html`, dan `page_rekap.html` untuk filter/UX; rekap tetap data turunan.
7. **Pengaturan:** gunakan `Pengaturan.js`, `js_pengaturan.html`, dan `page_pengaturan.html` untuk kebutuhan UI, lalu pisahkan konfigurasi aplikasi, sekolah, akademik, dan sistem.
8. **Import/export:** gunakan `Import.js`, `js_import.html`, dan `Export.js` sebagai referensi fitur; implementasi browser/Firestore perlu desain baru.
9. **Shared infrastructure:** `Code.js`, `MasterData.js`, `Calendar.js`, dan `Sistem.js` harus dipetakan ke utility/modul v2, bukan disalin satu-ke-satu.

## Batas Dokumen

- Inventaris ini tidak membuktikan isi, dependensi, atau urutan fungsi dalam file.
- Sebelum migrasi modul, baca hanya file yang relevan dan buat audit terarah per modul.
- `_ref/` sudah dikecualikan dari Git melalui `/_ref/` pada `.gitignore`.
