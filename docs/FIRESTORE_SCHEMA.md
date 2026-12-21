# WONG MIT v2 - Firestore Schema

## Prinsip

- Firebase Authentication mengelola kredensial. Firestore menyimpan profil, role, data sekolah, dan data domain.
- Satu deployment/sekolah menggunakan satu Firebase project/database, mengikuti isolasi deployment v1. Tidak perlu `tenantId` pada setiap dokumen untuk model ini.
- Gunakan ID lama yang stabil saat migrasi. Simpan referensi sebagai ID biasa agar query sederhana; validasi referensi dilakukan aplikasi dan Security Rules sejauh memungkinkan.
- Nama field di bawah adalah rancangan v2, bukan klaim bahwa header yang sama sudah ada di sheet v1. Kolom sumber yang belum terpetakan harus disimpan sementara di `legacy` atau dipetakan setelah audit.
- Timestamp disimpan sebagai Firestore `Timestamp`; tanggal kalender sekolah disimpan sebagai string ISO `YYYY-MM-DD` bila tidak mewakili waktu absolut.

## Koleksi Inti

### `users/{uid}`

Satu dokumen per Firebase Auth UID. Dokumen ini menjadi sumber role aplikasi.

| Field | Tipe | Keterangan |
| --- | --- | --- |
| `username` | string | Username tanpa suffix email, unik setelah normalisasi. |
| `role` | string | `Admin`, `Kepala Sekolah`, `Wali Kelas`, atau `Guru Mapel`. Hanya admin/provisioning tepercaya yang boleh mengubah. |
| `isActive` | boolean | Harus `true` agar akun memperoleh akses aplikasi. |
| `teacherId` | string/null | Referensi `teachers/{teacherId}` untuk akun guru. |
| `displayName` | string | Nama tampilan. |
| `createdAt`, `updatedAt` | Timestamp | Metadata lifecycle. |

Jangan menyimpan password, token, atau credential di dokumen ini. Jangan menyediakan client-side self-registration dengan role bebas. Akun Admin pertama dibuat melalui Firebase Console atau proses administratif tepercaya.

### `settings/{documentId}`

Satu dokumen per kelompok konfigurasi, sehingga layar hanya membaca bagian yang dibutuhkan.

| Document ID | Field yang direncanakan |
| --- | --- |
| `app` | `name`, `tagline`, `logoUrl`, `faviconUrl`, `version` |
| `school` | `name`, `principalName`, `logoUrl` |
| `academic` | `academicYear`, `semester`, `holidays` |
| `system` | `maintenanceMode`, pengaturan sistem lain yang disetujui |

Nilai legacy yang belum dikenal dapat ditempatkan pada map `legacy` selama transisi. Field aplikasi dan sekolah tetap terpisah. Hak baca pre-login perlu diputuskan saat implementasi Login; rules awal di `firestore.rules` mensyaratkan autentikasi.

### Koleksi master

Dokumen master menggunakan ID entitas yang stabil; field rinci harus dicocokkan dengan header legacy yang telah diaudit.

| Koleksi | Field v2 minimum yang direncanakan | Relasi/query utama |
| --- | --- | --- |
| `teachers/{teacherId}` | `name`, `status`, `legacy` | ID Guru lama; akun melalui `users.teacherId`. |
| `students/{studentId}` | `name`, `classId`, `academicYear`, `status`, `legacy` | Query berdasarkan `classId` dan `academicYear`. |
| `classes/{classId}` | `name`, `homeroomTeacherId`, `status`, `academicYear`, `legacy` | `homeroomTeacherId` merujuk Guru. |
| `subjects/{subjectId}` | `name`, `status`, `legacy` | ID Mapel lama. |
| `teachingAssignments/{assignmentId}` | `teacherId`, `classId`, `subjectId`, `days`, `academicYear`, `status`, `legacy` | Filter per guru/kelas/tahun ajaran. `days` hanya berupa daftar hari sesuai kontrak aplikasi. |

`legacy` bersifat sementara untuk mempertahankan field yang belum dipetakan; jangan menjadikan map tersebut sebagai kontrak permanen tanpa review.

### `attendance/{attendanceId}/records/{studentId}`

Sesi absensi satu kelas/mapel/tanggal. Penyimpanan per siswa mencegah satu dokumen mendekati batas ukuran Firestore saat kelas atau riwayat bertambah.

Dokumen sesi `attendance/{attendanceId}`:

| Field | Tipe | Keterangan |
| --- | --- | --- |
| `date` | string | Tanggal sekolah `YYYY-MM-DD`. |
| `classId`, `subjectId`, `teacherId` | string | Referensi master. |
| `academicYear` | string | Tahun ajaran saat sesi berlangsung. |
| `createdBy`, `updatedBy` | string | Auth UID pelaku. |
| `createdAt`, `updatedAt` | Timestamp | Metadata. |
| `legacy` | map | Field lama yang belum dipetakan. |

Dokumen record `records/{studentId}`:

| Field | Tipe | Keterangan |
| --- | --- | --- |
| `studentId` | string | Sama dengan ID dokumen. |
| `status` | string | Nilai status mengikuti hasil audit format v1. |
| `note` | string/null | Keterangan bila ada. |
| `updatedAt` | Timestamp | Waktu perubahan terakhir. |

ID sesi harus deterministik atau memuat ID sumber yang tervalidasi agar impor ulang tidak menggandakan absensi. Jika laporan membutuhkan pembacaan lintas subkoleksi dalam skala besar, pertimbangkan koleksi `attendanceRecords` teratas atau ringkasan teragregasi setelah query nyata diukur; jangan menambah salinan tanpa kebutuhan teruji.

### `extracurriculars/{extracurricularId}`

Dokumen master kegiatan ekstrakurikuler, terpisah dari jadwal dan absensi KBM.

| Field | Tipe | Keterangan |
| --- | --- | --- |
| `name`, `description` | string | Nama dan deskripsi kegiatan. |
| `coachUid`, `coachName` | string | Auth UID pembina dan nama tampilan yang disimpan untuk histori. |
| `memberIds` | array<string> | ID dokumen siswa aktif yang menjadi anggota. |
| `isActive` | boolean | Status kegiatan; penghapusan dari UI menonaktifkan master agar riwayat tidak hilang. |
| `createdByUid`, `createdByName` | string | Pembuat dokumen. |
| `createdAt`, `updatedAt` | Timestamp | Metadata perubahan. |

Admin dapat menetapkan pembina. Guru hanya membuat kegiatan dengan dirinya sebagai pembina; pembina atau admin dapat mengelola anggota dan master.

### `extracurricularAttendance/{sessionId}`

Satu dokumen per kegiatan dan tanggal (`YYYY-MM-DD__{extracurricularId}`). Data ini tidak menggunakan koleksi `attendance` KBM.

| Field | Tipe | Keterangan |
| --- | --- | --- |
| `extracurricularId`, `extracurricularName` | string | Referensi kegiatan dan nama saat sesi disimpan. |
| `date` | string | Tanggal sesi `YYYY-MM-DD`. |
| `records` | map | Peta `{ studentId: 'H'|'S'|'I'|'A' }`. |
| `notes` | string | Catatan umum sesi. |
| `submittedByUid`, `submittedByName` | string | UID dan nama penginput untuk histori. |
| `createdAt`, `updatedAt` | Timestamp | Metadata sesi. |

Pembina kegiatan atau admin dapat mencatat, merevisi, dan menghapus sesi. Semua pengguna aktif dapat membaca untuk kebutuhan pemantauan dan rekap.

### `activityLogs/{logId}`

Log arsip dengan `actorUid`, `action`, `entityType`, `entityId`, `createdAt`, dan `legacy`. Log browser tidak dapat dianggap bukti audit tepercaya karena klien dapat dimodifikasi. Aturan awal membatasi akses; produksi memerlukan penulisan dari backend tepercaya untuk audit yang otoritatif.

## Ruang Modul Ekstensi

Koleksi berikut hanya reservasi desain; belum termasuk kontrak data aktif:

- `ocrCorrections/{correctionId}`: referensi sumber, hasil OCR, koreksi, status review, dan metadata proses. Simpan file/binary di penyimpanan file, bukan Firestore.
- `assessments/{assessmentId}` dan `assessmentResults/{resultId}`: definisi formatif/sumatif dipisah dari hasil siswa. Walau v1 tidak mencakup nilai, modul ini diminta sebagai arah ekspansi v2 dan memerlukan desain terpisah.
- `digitalLibrary/{bookId}`: metadata buku, kategori/mapel, URL atau ID Google Drive, dan status publikasi; PDF tetap di Drive.
- `homework/{homeworkId}` dan `reminders/{reminderId}`: PR, relasi kelas/mapel/jadwal, tenggat, status, dan jadwal pengingat. Mekanisme notifikasi belum ditentukan.

Koleksi ekstensi lain tetap tertutup oleh default-deny rules sampai aturan akses dan validasi domainnya ditinjau. `extracurriculars` dan `extracurricularAttendance` memiliki aturan akses khusus seperti dijelaskan di atas.

## Query dan Indeks

Rancangan query utama:

- Daftar siswa: `students` filter `classId` + `academicYear`, urut nama, pagination.
- Jadwal guru: `teachingAssignments` filter `teacherId` + `academicYear` (opsional hari/status).
- Absensi per kelas/periode: `attendance` filter `classId` + `date` rentang, lalu baca records yang diperlukan.
- Rekap ekstrakurikuler: `extracurricularAttendance` filter `date` rentang, lalu saring `extracurricularId`; data status anggota tersimpan di map `records`.
- Pustaka dan PR: tentukan query berdasarkan kelas/mapel/status/tanggal saat modul dirancang.

Indeks komposit dibuat hanya berdasarkan query yang benar-benar digunakan dan pesan kebutuhan indeks Firebase. Hindari `get()` berulang untuk setiap item dalam daftar; ambil data yang dibutuhkan secara batch/query, dan cache hanya di memori selama sesi bila aman.

## Aturan Retensi dan Konsistensi

- Firestore merupakan sumber data utama v2 setelah cutover yang disetujui.
- Rekap adalah data turunan, bukan sumber kebenaran. Backup JSON harus dapat memuat semua koleksi yang disepakati; ekspor XLSX/PDF adalah arsip laporan terpilih.
- Hindari duplikasi profil antar dokumen. Denormalisasi ringan hanya untuk kebutuhan query yang terbukti dan harus memiliki proses pembaruan/rekonsiliasi.
- Data absensi, nilai masa depan, dan arsip tahun ajaran memerlukan kebijakan retensi serta perubahan/perpindahan tahun ajaran yang ditetapkan sebelum implementasi.
