# WONG MIT v2 - Migration Plan

## Tujuan dan Batas

Dokumen ini memetakan sumber data spreadsheet WONG MIT v1 yang tercatat di `DATABASE.md` ke Cloud Firestore untuk WONG MIT v2. v2 menggunakan Firebase Authentication dan Firestore; Google Apps Script dan Spreadsheet tidak menjadi backend v2.

Ini adalah rancangan, bukan perintah untuk menyalin atau mengubah data produksi. Migrasi baru boleh dijalankan setelah inventaris header dan contoh data setiap sheet diverifikasi serta rencana disetujui. `DATABASE.md` hanya mendefinisikan pasangan `Key | Value` untuk `Pengaturan`; header rinci sheet lain belum tersedia di referensi tersebut.

## Pemetaan Sumber ke Tujuan

| Sheet v1 | Tujuan Firestore v2 | Strategi dan catatan |
| --- | --- | --- |
| `Pengaturan` | `settings/app`, `settings/school`, `settings/academic`, `settings/system` | Pecah konfigurasi berdasarkan ownership: identitas aplikasi, identitas sekolah, akademik, dan sistem. Pertahankan key/value dan nilai yang tidak dikenal dalam `legacy` saat migrasi; jangan satukan identitas aplikasi dengan identitas sekolah. |
| `Session` | Tidak dimigrasikan; Firebase Authentication | Sesi lama bersifat runtime dan digantikan oleh Firebase Auth. Jangan menyalin session ID/token lama menjadi kredensial v2. |
| `Guru` | `teachers/{teacherId}` serta identitas login terkait di `users/{uid}` | Pertahankan ID Guru sebagai ID dokumen jika valid dan unik. Pisahkan data profil guru dari kredensial dan role akun. Kaitkan akun melalui `users/{uid}.teacherId`. |
| `GuruMengajar` | `teachingAssignments/{assignmentId}` | Simpan setiap relasi guru-kelas-mapel-hari sebagai dokumen dengan ID stabil. Indeks/query berdasarkan tahun ajaran, guru, kelas, dan hari untuk menghindari scan semua relasi. |
| `Mapel` | `subjects/{subjectId}` | Pertahankan ID Mapel lama sebagai ID dokumen; verifikasi header dan format status dari sumber sebelum transformasi. |
| `Kelas` | `classes/{classId}` | Pertahankan ID Kelas. Referensi wali kelas menggunakan `teacherId`; jangan menanam salinan profil guru ke dokumen kelas. |
| `Siswa` | `students/{studentId}` | Pertahankan ID Siswa dan relasi `classId`. Sediakan query per kelas/tahun ajaran dan pagination untuk daftar besar. |
| `Absensi` | `attendance/{attendanceId}` dengan subkoleksi `records/{studentId}` | Dokumen sesi menyimpan tanggal, kelas, mapel, guru, dan metadata sesi; satu dokumen per siswa menyimpan status/keterangan. ID sesi deterministik atau ID lama mencegah duplikasi saat impor ulang. Agregat laporan disimpan terpisah hanya bila pengukuran membuktikan perlu. |
| `Log` | `activityLogs/{logId}` | Arsip log lama dibawa apa adanya dengan timestamp/aktor yang tersedia. Log yang dibuat dari browser bukan audit tepercaya; untuk audit kuat diperlukan backend tepercaya di luar hosting statis. |

### Data yang Belum Ada di Sheet v1

Fitur masa depan disiapkan sebagai domain terpisah, bukan dicampur ke data lama:

| Modul | Koleksi yang disiapkan | Bentuk awal |
| --- | --- | --- |
| Koreksi OCR | `ocrCorrections/{correctionId}` | Referensi absensi/dokumen, hasil OCR, koreksi manual, status review, dan metadata pemrosesan; hindari menyimpan gambar besar di Firestore. |
| Nilai Formatif/Sumatif | `assessments/{assessmentId}` dan `assessmentResults/{resultId}` | Pisahkan definisi penilaian dari hasil per siswa. Ini perluasan target v2 dan belum terdapat di DATABASE v1; bentuk field harus ditinjau sebelum implementasi. |
| Perpustakaan digital | `digitalLibrary/{bookId}` | Metadata PDF, mata pelajaran/kelas terkait, URL/ID Google Drive, dan metadata akses; file PDF tetap berada di Drive, bukan Firestore. |
| Pengingat PR | `homework/{homeworkId}` dan `reminders/{reminderId}` | PR terkait kelas/mapel/jadwal, tenggat, status, dan waktu pengingat; mekanisme notifikasi memerlukan keputusan teknis tersendiri. |

## Aturan Efisiensi Firestore

- Gunakan ID dokumen deterministik dari ID lama yang stabil. Operasi migrasi harus idempotent agar dapat diulang tanpa membuat duplikat.
- Impor menggunakan batch write dengan batas operasi Firestore, dibagi per kelompok dokumen; simpan checkpoint dan jumlah berhasil/gagal untuk resume.
- Gunakan query terarah dengan filter field yang digunakan layar (mis. `academicYear`, `classId`, `date`, `teacherId`) dan pagination. Hindari membaca seluruh koleksi untuk membangun dropdown atau laporan.
- Jangan membuat dokumen sesi Firebase atau menulis ulang konfigurasi yang tidak berubah. Update hanya field yang berubah; satukan perubahan kecil dalam batch saat memang satu aksi bisnis.
- Jangan mengandalkan counter global yang memerlukan write pada setiap record. Buat ringkasan/denormalisasi hanya untuk kebutuhan layar yang terukur, dan dokumentasikan sumber kebenaran serta cara rekonsiliasinya.
- Batasi listener realtime pada layar yang membutuhkannya dan hentikan listener saat halaman ditutup.
- Sediakan indeks komposit hanya untuk query yang benar-benar digunakan; tinjau biaya dan kebutuhan indeks setelah alur query ditetapkan.

## Tahapan Migrasi yang Diusulkan

1. Inventarisasi header, tipe nilai, ID, referensi silang, jumlah baris, duplikasi, dan sampel data seluruh sheet. `DATABASE.md` saat ini belum cukup untuk pemetaan kolom rinci.
2. Bekukan pemetaan field v1-v2 dan aturan konversi tanggal, boolean, status, ID, serta nilai kosong. Jangan mengubah makna data selama migrasi.
3. Siapkan Firebase Authentication dan buat dokumen `users/{uid}` secara terkontrol. Akun pertama ber-role Admin harus diprovisikan melalui Firebase Console/alat tepercaya sebelum kebijakan admin dipakai; jangan menyediakan pendaftaran Admin dari klien.
4. Jalankan migrasi uji pada proyek/data salinan, verifikasi jumlah dokumen, ID, referensi, dan sampel perhitungan absensi/laporan.
5. Jalankan migrasi final dengan checkpoint, lalu lakukan rekonsiliasi sumber dan tujuan sebelum v2 dijadikan sumber data operasional.
6. Arsipkan ekspor sumber lama secara terpisah dan lakukan cutover hanya setelah backup dapat dibaca serta pengguna menyetujui hasil validasi.

## Backup dan Arsip

Backup teknis JSON harus mencakup versi format, waktu ekspor, daftar koleksi, dan data dokumen; jangan memasukkan password, token, atau session credential. Ekspor XLSX/PDF adalah arsip laporan yang dibentuk dari query dan filter laporan, bukan sumber data utama. Karena aplikasi direncanakan berjalan sebagai frontend statis, ekspor dari browser tidak boleh dianggap sebagai backup tepercaya atau pengganti backup administratif Firestore.

## Risiko dan Prasyarat

- Header lengkap dan aturan ID sheet v1 belum tercatat pada `DATABASE.md`; jangan mulai transformasi data sebelum verifikasi.
- Firebase Web SDK di GitHub Pages berjalan di klien. Firestore Security Rules menjadi batas keamanan; Firebase config bukan secret, tetapi kredensial pengguna tidak boleh disimpan di dokumen atau log.
- Username login dipetakan ke Email/Password Firebase dengan suffix `@wongmit.local`; username harus dinormalisasi dan unik sebelum pembuatan akun. Jangan izinkan klien menetapkan role sendiri.
- Firestore rules awal hanya memeriksa autentikasi dan role dasar. Pembatasan berdasarkan kepemilikan guru/kelas dan validasi hubungan data perlu ditambahkan sebelum akses produksi.
- Tidak ada proses migrasi atau pembuatan halaman aplikasi yang dilakukan sebagai bagian dari dokumen ini.