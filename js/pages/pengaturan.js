import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

const BACKUP_COLLECTIONS = [
  "settings",
  "users",
  "teachers",
  "classes",
  "subjects",
  "teachingAssignments",
  "students",
  "attendance",
  "extracurriculars",
  "extracurricularAttendance"
];

const DEFAULT_APP_LOGO = "./assets/logo-aplikasi.png";
const DEFAULT_FAVICON = "./assets/favicon.png";
const DEFAULT_SCHOOL_LOGO = "./assets/logo-sekolah.png";

async function compressUploadedImage(file, maxDimension) {
  const allowedTypes = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
  if (!file || !allowedTypes.includes(file.type)) {
    throw new Error("Pilih file PNG, JPEG, WebP, atau SVG yang valid.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("File gambar tidak dapat dibaca."));
      image.src = objectUrl;
    });
    const sourceWidth = image.naturalWidth || maxDimension;
    const sourceHeight = image.naturalHeight || maxDimension;
    const scale = Math.min(1, maxDimension / sourceWidth, maxDimension / sourceHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Browser tidak dapat memproses gambar.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Gambar gagal dikompresi.")), "image/png");
    });
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Gambar gagal dikonversi."));
      reader.onerror = () => reject(new Error("Gambar gagal dibaca."));
      reader.readAsDataURL(blob);
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
const OPTIONAL_BACKUP_COLLECTIONS = new Set(["extracurriculars", "extracurricularAttendance"]);
const PROMOTION_SKIP = "__skip__";
const PROMOTION_GRADUATE = "__graduate__";
const PROMOTION_BATCH_SIZE = 450;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function firestoreValue(value) {
  if (value?.toDate instanceof Function) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(firestoreValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, firestoreValue(item)]));
  }
  return value;
}

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderPengaturan(profile) {
  const isAdmin = profile.role === "admin";
  return `
    <section class="master-page" aria-labelledby="pengaturanTitle">
      <div class="master-page-header">
        <div><h1 id="pengaturanTitle" class="page-title">Pengaturan</h1><p class="page-description">Kelola akademik, identitas madrasah, sistem, dan pergantian tahun ajaran.</p></div>
        <span id="pengaturanAccessLabel" class="master-count">${isAdmin ? "Akses Admin" : "Mode Baca"}</span>
      </div>

      <div id="settingsMenu" class="settings-menu-grid">
        <button class="settings-menu-card" type="button" data-settings-menu="academic"><span class="settings-menu-icon" aria-hidden="true">◷</span><span class="settings-menu-content"><strong>Akademik</strong><small id="settingsAcademicSummary">Tahun Ajaran · Semester · Hari Libur</small></span><span class="settings-menu-arrow" aria-hidden="true">›</span></button>
        <button class="settings-menu-card" type="button" data-settings-menu="school"><span class="settings-menu-icon" aria-hidden="true">⌂</span><span class="settings-menu-content"><strong>Sekolah</strong><small id="settingsSchoolSummary">Nama Madrasah · Kepala Madrasah</small></span><span class="settings-menu-arrow" aria-hidden="true">›</span></button>
        <button class="settings-menu-card" type="button" data-settings-menu="system"><span class="settings-menu-icon" aria-hidden="true">⚙</span><span class="settings-menu-content"><strong>Sistem</strong><small id="settingsSystemSummary">Nama Aplikasi · Tagline · Versi · Maintenance</small></span><span class="settings-menu-arrow" aria-hidden="true">›</span></button>
        <button class="settings-menu-card ${isAdmin ? "" : "is-restricted"}" type="button" data-settings-menu="promotion" ${isAdmin ? "" : "disabled"}><span class="settings-menu-icon" aria-hidden="true">⇧</span><span class="settings-menu-content"><strong>Kenaikan &amp; Kelulusan</strong><small>Pergantian tahun ajaran dan arsip data siswa${isAdmin ? "" : " · Khusus admin"}</small></span><span class="settings-menu-arrow" aria-hidden="true">›</span></button>
      </div>

      <div id="settingsDetail" class="settings-detail" hidden>
        <div class="settings-detail-header"><button id="settingsBackButton" class="master-secondary-button" type="button">← Kembali</button><div><p class="page-eyebrow">PENGATURAN</p><h2 id="settingsDetailTitle" class="page-title"></h2></div></div>
        <section class="settings-panel" data-settings-panel="academic" hidden>
          <article class="settings-card">
            <div class="settings-card-header"><span aria-hidden="true">◷</span><div><h2>Akademik</h2><p>Tahun ajaran, semester, dan hari libur.</p></div></div>
            <form id="academicSettingsForm" class="settings-form">
              <label class="master-field"><span>Tahun Ajaran</span><input id="academicYear" name="academicYear" type="text" maxlength="20" placeholder="Contoh: 2026/2027" ${isAdmin ? "" : "readonly"}></label>
              <label class="master-field"><span>Semester</span><select id="academicSemester" name="academicSemester" ${isAdmin ? "" : "disabled"}><option value="Ganjil">Ganjil</option><option value="Genap">Genap</option></select></label>
              <fieldset class="settings-holiday-fieldset"><legend>Hari Libur</legend><div id="academicHolidays">${["Ahad", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"].map((day) => `<label><input type="checkbox" name="academicHolidays" value="${day}" ${isAdmin ? "" : "disabled"}> ${day}</label>`).join("")}</div></fieldset>
              ${isAdmin ? '<p id="academicFormStatus" class="settings-form-status" role="status" aria-live="polite"></p><button id="academicSaveButton" class="master-primary-button" type="submit">Simpan Akademik</button>' : ""}
            </form>
          </article>
        </section>

        <section class="settings-panel" data-settings-panel="school" hidden>
          <article class="settings-card">
            <div class="settings-card-header"><span aria-hidden="true">⌂</span><div><h2>Sekolah</h2><p>Identitas resmi dan logo lokal madrasah.</p></div></div>
            <form id="schoolSettingsForm" class="settings-form">
              <div class="settings-logo-upload"><img id="schoolLogoPreview" src="${DEFAULT_SCHOOL_LOGO}" alt="Pratinjau logo sekolah"><div><label class="master-field"><span>Logo Sekolah</span><input id="schoolLogoFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" ${isAdmin ? "" : "disabled"}></label><button id="schoolLogoResetButton" class="master-secondary-button" type="button" ${isAdmin ? "" : "disabled"}>Reset ke Default</button></div></div>
              <label class="master-field"><span>Alamat Lengkap Sekolah</span><textarea id="schoolAddress" name="address" rows="2" maxlength="300" ${isAdmin ? "" : "readonly"}></textarea></label>
              <label class="master-field"><span>Nama Madrasah</span><input id="schoolName" name="schoolName" type="text" maxlength="120" ${isAdmin ? "" : "readonly"}></label>
              <label class="master-field"><span>Nama Kepala Madrasah</span><input id="headmasterName" name="headmasterName" type="text" maxlength="120" ${isAdmin ? "" : "readonly"}></label>
              <label class="master-field"><span>NIP Kepala Madrasah</span><input id="principalNip" name="principalNip" type="text" maxlength="30" ${isAdmin ? "" : "readonly"}></label>
              <div class="settings-school-authentication-grid">
                <div class="settings-school-image-upload">
                  <div><strong>TTD Kepala Madrasah</strong><img id="headmasterSignaturePreview" class="settings-school-auth-preview" alt="Pratinjau TTD kepala madrasah" hidden></div>
                  <label class="master-field"><span>Upload TTD</span><input id="headmasterSignatureFile" type="file" accept="image/png,image/jpeg,image/webp" ${isAdmin ? "" : "disabled"}></label>
                  <button id="headmasterSignatureResetButton" class="master-secondary-button" type="button" ${isAdmin ? "" : "disabled"}>Reset</button>
                </div>
                <div class="settings-school-image-upload">
                  <div><strong>Stempel Madrasah</strong><img id="schoolStampPreview" class="settings-school-auth-preview" alt="Pratinjau stempel madrasah" hidden></div>
                  <label class="master-field"><span>Upload Stempel</span><input id="schoolStampFile" type="file" accept="image/png,image/jpeg,image/webp" ${isAdmin ? "" : "disabled"}></label>
                  <button id="schoolStampResetButton" class="master-secondary-button" type="button" ${isAdmin ? "" : "disabled"}>Reset</button>
                </div>
              </div>
              ${isAdmin ? '<p id="schoolFormStatus" class="settings-form-status" role="status" aria-live="polite"></p><button id="schoolSaveButton" class="master-primary-button" type="submit">Simpan Identitas</button>' : ""}
            </form>
          </article>
        </section>

        <section class="settings-panel" data-settings-panel="system" hidden>
          <article class="settings-card">
            <div class="settings-card-header"><span aria-hidden="true">⚙</span><div><h2>Sistem</h2><p>Identitas aplikasi dan status layanan.</p></div></div>
            <form id="systemSettingsForm" class="settings-form">
              <div class="settings-logo-pair">
                <div class="settings-logo-upload"><img id="appLogoPreview" src="${DEFAULT_APP_LOGO}" alt="Pratinjau logo aplikasi"><div><label class="master-field"><span>Logo Aplikasi</span><input id="appLogoFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" ${isAdmin ? "" : "disabled"}></label><button id="appLogoResetButton" class="master-secondary-button" type="button" ${isAdmin ? "" : "disabled"}>Reset ke Default</button></div></div>
                <div class="settings-logo-upload settings-logo-upload--favicon"><img id="faviconPreview" src="${DEFAULT_FAVICON}" alt="Pratinjau favicon"><div><label class="master-field"><span>Favicon</span><input id="faviconFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" ${isAdmin ? "" : "disabled"}></label><button id="faviconResetButton" class="master-secondary-button" type="button" ${isAdmin ? "" : "disabled"}>Reset ke Default</button></div></div>
              </div>
              ${isAdmin ? '<div class="settings-watermark-control"><label class="settings-maintenance-toggle"><span><strong>Tampilkan watermark logo di latar belakang</strong><small>Gunakan logo tipis di area konten utama.</small></span><input id="systemWatermarkEnabled" name="watermarkEnabled" type="checkbox" checked><span class="settings-toggle-state" data-on="Aktif" data-off="Nonaktif"></span></label><label class="master-field"><span>Sumber logo watermark</span><select id="systemWatermarkSource" name="watermarkSource"><option value="sekolah">Logo Sekolah</option><option value="aplikasi">Logo Aplikasi</option></select></label></div>' : ""}
              <label class="master-field"><span>Nama Aplikasi</span><input id="systemAppName" name="appName" type="text" maxlength="100" ${isAdmin ? "" : "readonly"}></label>
              <label class="master-field"><span>Tagline Aplikasi</span><textarea id="systemTagline" name="tagline" rows="2" maxlength="160" ${isAdmin ? "" : "readonly"}></textarea></label>
              <label class="master-field"><span>Versi Aplikasi</span><input id="systemVersion" name="version" type="text" maxlength="30" ${isAdmin ? "" : "readonly"}></label>
              <label class="settings-maintenance-toggle"><span><strong>Mode Maintenance</strong><small>Nonaktifkan layanan sementara untuk pemeliharaan.</small></span><input id="systemMaintenance" name="maintenanceMode" type="checkbox" ${isAdmin ? "" : "disabled"}><span class="settings-toggle-state" data-on="Aktif" data-off="Nonaktif"></span></label>
              ${isAdmin ? '<p id="systemFormStatus" class="settings-form-status" role="status" aria-live="polite"></p><button id="systemSaveButton" class="master-primary-button" type="submit">Simpan Sistem</button>' : ""}
            </form>
          </article>
          ${isAdmin ? '<article class="settings-card settings-card--backup"><div class="settings-card-header"><span aria-hidden="true">⇩</span><div><h2>Backup &amp; Restore</h2><p>Ekspor atau pulihkan snapshot Firestore dan subkoleksi records.</p></div></div><div class="settings-backup-copy"><p>Backup mencakup settings, users, teachers, classes, subjects, teachingAssignments, students, attendance, extracurriculars, extracurricularAttendance, dan subkoleksi records.</p><p>Restore menimpa dokumen dengan ID yang sama; data lain yang tidak ada di file tetap dibiarkan.</p></div><div class="settings-backup-buttons"><button id="backupJsonButton" class="master-primary-button" type="button">Export Backup JSON</button><button id="restoreBackupPickButton" class="master-secondary-button" type="button">Restore Backup (.json)</button><button id="backupInspectButton" class="master-secondary-button" type="button">Lihat Isi File Backup (.json)</button><input id="restoreBackupFile" type="file" accept=".json,application/json" hidden><input id="backupInspectFile" type="file" accept=".json,application/json" hidden></div><p id="restoreBackupStatus" class="settings-form-status" role="status" aria-live="polite"></p><section id="restoreBackupPreview" class="settings-backup-summary" aria-live="polite" hidden></section><button id="restoreBackupExecuteButton" class="master-primary-button" type="button" disabled>Pulihkan Data (Restore)</button></article>' : ""}
        </section>

        <section class="settings-panel" data-settings-panel="promotion" hidden>
          ${isAdmin ? '<article class="settings-card settings-promotion-card"><div class="settings-card-header"><span aria-hidden="true">⇧</span><div><h2>Kenaikan &amp; Kelulusan</h2><p>Pergantian tahun ajaran dan arsip data siswa.</p></div></div><p class="settings-promotion-notice">Proses ini mengubah kelas atau status siswa. Unduh arsip terlebih dahulu, lalu periksa pemetaan sebelum melanjutkan.</p><div class="settings-promotion-toolbar"><button id="promotionReloadButton" class="master-secondary-button" type="button">Muat Preview</button><span id="promotionYearLabel" class="master-count"></span></div><h3>Pemetaan Kelas</h3><div id="promotionClassMappings" class="settings-promotion-mappings"><p class="settings-empty">Muat preview untuk melihat kelas aktif.</p></div><h3>Penyesuaian Siswa</h3><p class="settings-promotion-help">Tujuan siswa dapat disesuaikan untuk tinggal kelas atau berpindah kelas paralel. Pilihan “Lewati” tidak mengubah data.</p><div class="settings-promotion-filters"><label><span>Cari nama atau NISN</span><input id="promotionStudentSearch" type="search" placeholder="Ketik nama atau NISN"></label><label><span>Kelas asal</span><select id="promotionSourceClassFilter"><option value="">Semua Kelas</option></select></label></div><div id="promotionStudentMappings" class="settings-promotion-students"><p class="settings-empty">Belum ada data preview.</p></div><p id="promotionSummary" class="settings-promotion-summary" aria-live="polite">Naik: 0 · Lulus: 0 · Dilewati: 0</p><div class="settings-backup-actions"><button id="promotionBackupButton" class="master-primary-button" type="button">1. Download Backup Arsip (.json)</button><span id="promotionBackupStatus" class="settings-backup-status" role="status" aria-live="polite">Backup belum diunduh</span><button id="promotionExecuteButton" class="master-primary-button" type="button" disabled>2. Jalankan Kenaikan &amp; Kelulusan</button></div><div class="settings-backup-inspector"><input id="promotionBackupFile" type="file" accept=".json,application/json" hidden><button id="promotionBackupInspectButton" class="master-secondary-button" type="button">Lihat Isi File Backup (.json)</button><section id="promotionBackupSummary" class="settings-backup-summary" aria-live="polite" hidden></section><button id="promotionRestoreExecuteButton" class="master-primary-button" type="button" disabled>Pulihkan Data (Restore)</button></div><p id="promotionStatus" class="settings-form-status" role="status" aria-live="polite"></p></article>' : '<article class="settings-card"><p>Menu ini khusus admin.</p></article>'}
        </section>
      </div>
      <p id="pengaturanStatus" class="master-status" role="status" aria-live="polite"></p>
    </section>`;
}
export function initPengaturan(profile) {
  const isAdmin = profile.role === "admin";
  const statusLabel = document.querySelector("#pengaturanStatus");
  const academicFormStatus = document.querySelector("#academicFormStatus");
  const schoolFormStatus = document.querySelector("#schoolFormStatus");
  const systemFormStatus = document.querySelector("#systemFormStatus");
  const academicForm = document.querySelector("#academicSettingsForm");
  const schoolForm = document.querySelector("#schoolSettingsForm");
  const systemForm = document.querySelector("#systemSettingsForm");
  const academicYearInput = document.querySelector("#academicYear");
  const academicSemesterInput = document.querySelector("#academicSemester");
  const academicHolidayInputs = [...document.querySelectorAll("#academicHolidays input")];
  const schoolNameInput = document.querySelector("#schoolName");
  const schoolAddressInput = document.querySelector("#schoolAddress");
  const headmasterNameInput = document.querySelector("#headmasterName");
  const principalNipInput = document.querySelector("#principalNip");
  const schoolLogoFile = document.querySelector("#schoolLogoFile");
  const schoolLogoPreview = document.querySelector("#schoolLogoPreview");
  const schoolLogoResetButton = document.querySelector("#schoolLogoResetButton");
  const headmasterSignatureFile = document.querySelector("#headmasterSignatureFile");
  const headmasterSignaturePreview = document.querySelector("#headmasterSignaturePreview");
  const headmasterSignatureResetButton = document.querySelector("#headmasterSignatureResetButton");
  const schoolStampFile = document.querySelector("#schoolStampFile");
  const schoolStampPreview = document.querySelector("#schoolStampPreview");
  const schoolStampResetButton = document.querySelector("#schoolStampResetButton");
  const appLogoFile = document.querySelector("#appLogoFile");
  const appLogoPreview = document.querySelector("#appLogoPreview");
  const appLogoResetButton = document.querySelector("#appLogoResetButton");
  const faviconFile = document.querySelector("#faviconFile");
  const faviconPreview = document.querySelector("#faviconPreview");
  const faviconResetButton = document.querySelector("#faviconResetButton");
  const systemAppNameInput = document.querySelector("#systemAppName");
  const systemTaglineInput = document.querySelector("#systemTagline");
  const systemVersionInput = document.querySelector("#systemVersion");
  const systemMaintenanceInput = document.querySelector("#systemMaintenance");
  const systemWatermarkEnabledInput = document.querySelector("#systemWatermarkEnabled");
  const systemWatermarkSourceInput = document.querySelector("#systemWatermarkSource");
  const backupButton = document.querySelector("#backupJsonButton");
  const backupInspectButton = document.querySelector("#backupInspectButton");
  const backupInspectFile = document.querySelector("#backupInspectFile");
  const restoreBackupPickButton = document.querySelector("#restoreBackupPickButton");
  const restoreBackupFile = document.querySelector("#restoreBackupFile");
  const restoreBackupStatus = document.querySelector("#restoreBackupStatus");
  const restoreBackupPreview = document.querySelector("#restoreBackupPreview");
  const restoreBackupExecuteButton = document.querySelector("#restoreBackupExecuteButton");
  const settingsMenu = document.querySelector("#settingsMenu");
  const settingsDetail = document.querySelector("#settingsDetail");
  const settingsDetailTitle = document.querySelector("#settingsDetailTitle");
  const promotionStatus = document.querySelector("#promotionStatus");
  const promotionClassMappings = document.querySelector("#promotionClassMappings");
  const promotionStudentMappings = document.querySelector("#promotionStudentMappings");
  const promotionSummary = document.querySelector("#promotionSummary");
  const promotionExecuteButton = document.querySelector("#promotionExecuteButton");
  const promotionBackupButton = document.querySelector("#promotionBackupButton");
  const promotionBackupStatus = document.querySelector("#promotionBackupStatus");
  const promotionBackupFile = document.querySelector("#promotionBackupFile");
  const promotionBackupSummary = document.querySelector("#promotionBackupSummary");
  const promotionRestoreExecuteButton = document.querySelector("#promotionRestoreExecuteButton");
  const promotionStudentSearch = document.querySelector("#promotionStudentSearch");
  const promotionSourceClassFilter = document.querySelector("#promotionSourceClassFilter");
  const promotionYearLabel = document.querySelector("#promotionYearLabel");
  let activeClasses = [];
  let promotionStudents = [];
  let promotionLoaded = false;
  let currentAcademicYear = "";
  let nextAcademicYear = "";
  let classTargets = new Map();
  let studentTargets = new Map();
  let manuallySelectedStudents = new Set();
  let backupDownloaded = false;
  let downloadedBackupName = "";
  let pendingRestoreBackup = null;
  let pendingRestoreFilename = "";
  let academicSettings = {};
  let schoolSettings = {};
  let systemSettings = {};
  let schoolLogoDataUrl = "";
  let headmasterSignatureDataUrl = "";
  let schoolStampDataUrl = "";
  let appLogoDataUrl = "";
  let faviconDataUrl = "";

  function updateImagePreview(element, dataUrl, defaultUrl) {
    if (!element) return;
    element.src = dataUrl || defaultUrl;
    element.hidden = !dataUrl && !defaultUrl;
  }

  function bindImageUpload(input, preview, maxDimension, onChange, formStatus) {
    input?.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await compressUploadedImage(file, maxDimension);
        onChange(dataUrl);
        updateImagePreview(preview, dataUrl, "");
        setFormStatus(formStatus, "Pratinjau gambar siap. Tekan tombol simpan untuk menerapkan perubahan.");
      } catch (error) {
        input.value = "";
        setFormStatus(formStatus, error.message || "Gambar gagal diproses.", true);
      }
    });
  }

  bindImageUpload(schoolLogoFile, schoolLogoPreview, 256, (value) => { schoolLogoDataUrl = value; }, schoolFormStatus);
  bindImageUpload(headmasterSignatureFile, headmasterSignaturePreview, 512, (value) => { headmasterSignatureDataUrl = value; }, schoolFormStatus);
  bindImageUpload(schoolStampFile, schoolStampPreview, 512, (value) => { schoolStampDataUrl = value; }, schoolFormStatus);
  bindImageUpload(appLogoFile, appLogoPreview, 256, (value) => { appLogoDataUrl = value; }, systemFormStatus);
  bindImageUpload(faviconFile, faviconPreview, 64, (value) => { faviconDataUrl = value; }, systemFormStatus);
  schoolLogoResetButton?.addEventListener("click", () => {
    schoolLogoDataUrl = "";
    schoolLogoFile.value = "";
    updateImagePreview(schoolLogoPreview, "", DEFAULT_SCHOOL_LOGO);
    setFormStatus(schoolFormStatus, "Logo sekolah akan kembali ke default setelah disimpan.");
  });
  headmasterSignatureResetButton?.addEventListener("click", () => {
    headmasterSignatureDataUrl = "";
    headmasterSignatureFile.value = "";
    updateImagePreview(headmasterSignaturePreview, "", "");
    setFormStatus(schoolFormStatus, "TTD akan dihapus setelah disimpan.");
  });
  schoolStampResetButton?.addEventListener("click", () => {
    schoolStampDataUrl = "";
    schoolStampFile.value = "";
    updateImagePreview(schoolStampPreview, "", "");
    setFormStatus(schoolFormStatus, "Stempel akan dihapus setelah disimpan.");
  });
  appLogoResetButton?.addEventListener("click", () => {
    appLogoDataUrl = "";
    appLogoFile.value = "";
    updateImagePreview(appLogoPreview, "", DEFAULT_APP_LOGO);
    setFormStatus(systemFormStatus, "Logo aplikasi akan kembali ke default setelah disimpan.");
  });
  faviconResetButton?.addEventListener("click", () => {
    faviconDataUrl = "";
    faviconFile.value = "";
    updateImagePreview(faviconPreview, "", DEFAULT_FAVICON);
    setFormStatus(systemFormStatus, "Favicon akan kembali ke default setelah disimpan.");
  });

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function setFormStatus(element, message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("is-error", isError);
  }

  function firestoreErrorMessage(error, fallback) {
    if (error?.code === "permission-denied") return "Akses ditolak Firestore. Pastikan akun Admin aktif dan rules sudah dipublikasikan.";
    if (error?.code === "unavailable") return "Firestore sedang tidak tersedia. Periksa koneksi internet.";
    return error?.message ? `${fallback} (${error.message})` : fallback;
  }

  function updateMenuSummaries(academic = {}, school = {}, system = {}) {
    const holidays = Array.isArray(academic.holidays) ? academic.holidays : String(academic.holidays || "").split(",").filter(Boolean);
    document.querySelector("#settingsAcademicSummary").textContent = `${academic.academicYear || "Tahun ajaran belum diatur"} · Semester ${academic.semester || "Ganjil"} · ${holidays.length} hari libur`;
    document.querySelector("#settingsSchoolSummary").textContent = `${school.name || "Nama madrasah belum diatur"} · ${school.headmasterName || school.principalName || "Kepala madrasah belum diatur"}`;
    document.querySelector("#settingsSystemSummary").textContent = `${system.appName || "WONG MIT"} · ${system.tagline || "Sistem Informasi Madrasah"} · v${system.version || "2.0"} · Maintenance ${system.maintenanceMode ? "Aktif" : "Nonaktif"}`;
  }

  function updateWatermarkSourceAvailability() {
    if (systemWatermarkSourceInput) systemWatermarkSourceInput.disabled = !systemWatermarkEnabledInput?.checked;
  }

  async function loadSettings() {
    setStatus("Memuat pengaturan...");
    try {
      const [academicSnapshot, schoolSnapshot, systemSnapshot] = await Promise.all([
        getDoc(doc(db, "settings", "academic")),
        getDoc(doc(db, "settings", "school")),
        getDoc(doc(db, "settings", "system"))
      ]);
      const academic = academicSnapshot.exists() ? academicSnapshot.data() : {};
      const school = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      const system = systemSnapshot.exists() ? systemSnapshot.data() : {};
      academicSettings = academic;
      schoolSettings = school;
      systemSettings = system;
      currentAcademicYear = academic.academicYear || "";
      academicYearInput.value = currentAcademicYear;
      academicSemesterInput.value = academic.semester || "Ganjil";
      const holidays = Array.isArray(academic.holidays)
        ? academic.holidays
        : String(academic.holidays || "").split(",").map((item) => item.trim()).filter(Boolean);
      academicHolidayInputs.forEach((input) => { input.checked = holidays.includes(input.value); });
      schoolNameInput.value = school.name || "";
      schoolAddressInput.value = school.address || "";
      headmasterNameInput.value = school.headmasterName || school.principalName || "";
      principalNipInput.value = school.principalNip || "";
      schoolLogoDataUrl = school.schoolLogoDataUrl || "";
      headmasterSignatureDataUrl = school.headmasterSignatureDataUrl || "";
      schoolStampDataUrl = school.schoolStampDataUrl || "";
      appLogoDataUrl = system.appLogoDataUrl || "";
      faviconDataUrl = system.faviconDataUrl || "";
      updateImagePreview(schoolLogoPreview, schoolLogoDataUrl, DEFAULT_SCHOOL_LOGO);
      updateImagePreview(headmasterSignaturePreview, headmasterSignatureDataUrl, "");
      updateImagePreview(schoolStampPreview, schoolStampDataUrl, "");
      updateImagePreview(appLogoPreview, appLogoDataUrl, DEFAULT_APP_LOGO);
      updateImagePreview(faviconPreview, faviconDataUrl, DEFAULT_FAVICON);
      systemAppNameInput.value = system.appName || "WONG MIT";
      systemTaglineInput.value = system.tagline || "Sistem Informasi Madrasah";
      systemVersionInput.value = system.version || "2.0";
      systemMaintenanceInput.checked = system.maintenanceMode === true;
      if (systemWatermarkEnabledInput) systemWatermarkEnabledInput.checked = system.watermarkEnabled !== false;
      if (systemWatermarkSourceInput) systemWatermarkSourceInput.value = system.watermarkSource === "aplikasi" ? "aplikasi" : "sekolah";
      updateWatermarkSourceAvailability();
      updateMenuSummaries(academic, school, system);
      setStatus("");
    } catch (error) {
      setStatus("Pengaturan gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  function showSettingsDetail(menuKey) {
    if (menuKey === "promotion" && !isAdmin) return;
    const panel = [...settingsDetail.querySelectorAll("[data-settings-panel]")].find((item) => item.dataset.settingsPanel === menuKey);
    if (!panel) return;
    settingsMenu.hidden = true;
    settingsDetail.hidden = false;
    [...settingsDetail.querySelectorAll("[data-settings-panel]")].forEach((item) => { item.hidden = item !== panel; });
    settingsDetailTitle.textContent = [...settingsMenu.querySelectorAll("[data-settings-menu]")].find((item) => item.dataset.settingsMenu === menuKey)?.querySelector("strong")?.textContent || "Pengaturan";
    if (menuKey === "promotion" && isAdmin && !promotionLoaded) loadPromotionPreview();
  }

  function nextAcademicYearValue(year) {
    const match = String(year || "").match(/^(\d{4})\s*[/\-]\s*(\d{4})$/);
    if (!match || Number(match[2]) !== Number(match[1]) + 1) return "";
    return `${Number(match[1]) + 1}/${Number(match[2]) + 1}`;
  }

  function automaticTarget(classItem) {
    const match = classItem.name.match(/(\d+)\s*([A-Za-z]*)$/);
    if (!match) return PROMOTION_SKIP;
    const grade = Number(match[1]);
    if (grade === 6) return PROMOTION_GRADUATE;
    const target = activeClasses.find((item) => {
      const targetMatch = item.name.match(/(\d+)\s*([A-Za-z]*)$/);
      return targetMatch
        && Number(targetMatch[1]) === grade + 1
        && targetMatch[2].toLocaleLowerCase("id") === match[2].toLocaleLowerCase("id");
    });
    return target?.id || PROMOTION_SKIP;
  }

  function promotionTargetOptions(selectedValue) {
    return `${activeClasses.map((item) => `<option value="${escapeHtml(item.id)}" ${selectedValue === item.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}<option value="${PROMOTION_GRADUATE}" ${selectedValue === PROMOTION_GRADUATE ? "selected" : ""}>Lulus</option><option value="${PROMOTION_SKIP}" ${selectedValue === PROMOTION_SKIP ? "selected" : ""}>Lewati / tetap</option>`;
  }

  function renderPromotionStudents() {
    const query = promotionStudentSearch.value.trim().toLocaleLowerCase("id");
    const sourceClass = promotionSourceClassFilter.value;
    const visibleStudents = promotionStudents.filter((student) => {
      const matchesQuery = !query || `${student.name} ${student.nisn}`.toLocaleLowerCase("id").includes(query);
      return matchesQuery && (!sourceClass || student.classId === sourceClass);
    });
    if (!promotionStudents.length) {
      promotionStudentMappings.innerHTML = '<p class="settings-empty">Tidak ada siswa aktif pada tahun ajaran ini.</p>';
      return;
    }
    if (!visibleStudents.length) {
      promotionStudentMappings.innerHTML = '<p class="settings-empty">Tidak ada siswa yang cocok dengan filter.</p>';
      return;
    }
    promotionStudentMappings.innerHTML = `<div class="settings-promotion-student-header"><span>Siswa</span><span>Kelas asal</span><span>Tujuan</span></div>${visibleStudents.map((student) => {
      if (!studentTargets.has(student.id)) studentTargets.set(student.id, classTargets.get(student.classId) || PROMOTION_SKIP);
      const isCurrentYear = !student.academicYear || !currentAcademicYear || student.academicYear === currentAcademicYear;
      const locked = !isCurrentYear || !classTargets.has(student.classId);
      const selected = locked ? PROMOTION_SKIP : studentTargets.get(student.id);
      const reason = !isCurrentYear ? `Tahun ajaran ${student.academicYear} berbeda` : !classTargets.has(student.classId) ? "Kelas tidak aktif / tidak ditemukan" : "";
      return `<div class="settings-promotion-student-row"><span><strong>${escapeHtml(student.name || student.id)}</strong><small>${escapeHtml(reason || student.nisn || "")}</small></span><span>${escapeHtml(activeClasses.find((item) => item.id === student.classId)?.name || student.className || student.classId || "-")}</span><select data-promotion-student="${escapeHtml(student.id)}" data-source-class="${escapeHtml(student.classId)}" data-manual="false" ${locked ? "disabled" : ""}>${promotionTargetOptions(selected)}</select></div>`;
    }).join("")}`;
    promotionStudentMappings.querySelectorAll("select[data-promotion-student]").forEach((select) => {
      select.addEventListener("change", () => {
        studentTargets.set(select.dataset.promotionStudent, select.value);
        manuallySelectedStudents.add(select.dataset.promotionStudent);
        updatePromotionSummary();
      });
    });
  }

  function promotionCounts() {
    let promoted = 0;
    let graduated = 0;
    let skipped = 0;
    const choices = new Map(promotionStudents.map((student) => {
      const isCurrentYear = !student.academicYear || !currentAcademicYear || student.academicYear === currentAcademicYear;
      const target = isCurrentYear && classTargets.has(student.classId)
        ? studentTargets.get(student.id) || classTargets.get(student.classId) || PROMOTION_SKIP
        : PROMOTION_SKIP;
      return [student.id, target];
    }));
    promotionStudents.forEach((student) => {
      const target = choices.get(student.id) || PROMOTION_SKIP;
      if (target === PROMOTION_SKIP || !activeClasses.some((item) => item.id === target) && target !== PROMOTION_GRADUATE) skipped += 1;
      else if (target === PROMOTION_GRADUATE) graduated += 1;
      else promoted += 1;
    });
    return { promoted, graduated, skipped, choices };
  }

  function updatePromotionSummary() {
    const counts = promotionCounts();
    promotionSummary.textContent = `Naik: ${counts.promoted} · Lulus: ${counts.graduated} · Dilewati: ${counts.skipped}`;
    promotionExecuteButton.disabled = !backupDownloaded || !promotionLoaded || !nextAcademicYear || counts.promoted + counts.graduated === 0;
  }

  function renderPromotionPreview() {
    classTargets = new Map(activeClasses.map((item) => [item.id, automaticTarget(item)]));
    const previousClassFilter = promotionSourceClassFilter.value;
    promotionSourceClassFilter.innerHTML = `<option value="">Semua Kelas</option>${activeClasses.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}`;
    if (activeClasses.some((item) => item.id === previousClassFilter)) promotionSourceClassFilter.value = previousClassFilter;
    promotionStudents.forEach((student) => {
      if (!studentTargets.has(student.id) || !manuallySelectedStudents.has(student.id)) studentTargets.set(student.id, classTargets.get(student.classId) || PROMOTION_SKIP);
    });
    promotionClassMappings.innerHTML = activeClasses.length
      ? activeClasses.map((item) => `<label class="settings-promotion-class-row"><strong>${escapeHtml(item.name)}</strong><span aria-hidden="true">→</span><select data-promotion-class="${escapeHtml(item.id)}">${promotionTargetOptions(classTargets.get(item.id))}</select></label>`).join("")
      : '<p class="settings-empty">Belum ada kelas aktif.</p>';
    renderPromotionStudents();
    promotionLoaded = true;
    updatePromotionSummary();
    updatePromotionBackupState(false);
  }

  async function loadPromotionPreview() {
    if (!isAdmin) return;
    const reloadButton = document.querySelector("#promotionReloadButton");
    reloadButton.disabled = true;
    reloadButton.textContent = "Memuat...";
    updatePromotionBackupState(false);
    setFormStatus(promotionStatus, "Memuat kelas dan siswa aktif...");
    try {
      const [classSnapshot, studentSnapshot, academicSnapshot] = await Promise.all([
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "students")),
        getDoc(doc(db, "settings", "academic"))
      ]);
      activeClasses = classSnapshot.docs.map((item) => ({ id: item.id, name: item.data().name || item.id, status: item.data().status || "Aktif" })).filter((item) => item.status === "Aktif").sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true, sensitivity: "base" }));
      const academic = academicSnapshot.exists() ? academicSnapshot.data() : {};
      currentAcademicYear = academic.academicYear || currentAcademicYear;
      nextAcademicYear = nextAcademicYearValue(currentAcademicYear);
      promotionStudents = studentSnapshot.docs.map((snapshot) => ({
        id: snapshot.id,
        name: snapshot.data().name || snapshot.id,
        nisn: snapshot.data().nisn || "",
        classId: snapshot.data().classId || "",
        className: snapshot.data().className || "",
        academicYear: snapshot.data().academicYear || "",
        status: snapshot.data().status || "Aktif"
      })).filter((item) => item.status === "Aktif").sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
      studentTargets = new Map();
      manuallySelectedStudents = new Set();
      promotionYearLabel.textContent = currentAcademicYear ? `${currentAcademicYear} → ${nextAcademicYear || "Tahun ajaran berikutnya"}` : "Tahun ajaran belum diatur";
      renderPromotionPreview();
      setFormStatus(promotionStatus, nextAcademicYear ? "Preview siap. Periksa pemetaan kelas dan siswa." : "Format Tahun Ajaran harus seperti 2026/2027 sebelum proses dapat dijalankan.", !nextAcademicYear);
    } catch (error) {
      promotionLoaded = false;
      promotionExecuteButton.disabled = true;
      setFormStatus(promotionStatus, firestoreErrorMessage(error, "Preview kenaikan gagal dimuat."), true);
      console.error(error);
    } finally {
      reloadButton.disabled = false;
      reloadButton.textContent = "Muat Preview";
    }
  }

  async function createBackupData() {
    const backup = { format: "wongmit-v2-firestore-backup", version: 1, exportedAt: new Date().toISOString(), collections: {} };
    for (const collectionName of BACKUP_COLLECTIONS) {
      const snapshot = await getDocs(collection(db, collectionName));
      backup.collections[collectionName] = {};
      snapshot.forEach((documentSnapshot) => {
        backup.collections[collectionName][documentSnapshot.id] = firestoreValue(documentSnapshot.data());
      });
      if (collectionName === "attendance") {
        backup.collections.attendanceRecords = {};
        for (const attendanceDoc of snapshot.docs) {
          const recordsSnapshot = await getDocs(collection(db, "attendance", attendanceDoc.id, "records"));
          backup.collections.attendanceRecords[attendanceDoc.id] = {};
          recordsSnapshot.forEach((recordDoc) => {
            backup.collections.attendanceRecords[attendanceDoc.id][recordDoc.id] = firestoreValue(recordDoc.data());
          });
        }
      }
    }
    return backup;
  }

  function updatePromotionBackupState(isReady, filename = "") {
    backupDownloaded = isReady;
    downloadedBackupName = isReady ? filename : "";
    promotionBackupStatus.textContent = isReady ? `✓ Backup sudah diunduh: ${filename}` : "Backup belum diunduh";
    promotionBackupStatus.classList.toggle("is-ready", isReady);
    const counts = promotionCounts();
    promotionExecuteButton.disabled = !backupDownloaded || !promotionLoaded || !nextAcademicYear || counts.promoted + counts.graduated === 0;
  }

  async function downloadPromotionBackup() {
    if (!isAdmin) return;
    promotionBackupButton.disabled = true;
    promotionBackupButton.textContent = "Menyiapkan arsip...";
    setFormStatus(promotionStatus, "Membuat snapshot lengkap database...");
    try {
      const backup = await createBackupData();
      const filename = `WONGMIT_ARSIP_SEBELUM_KENAIKAN_${localDateString()}_${Date.now()}.json`;
      downloadJson(backup, filename);
      updatePromotionBackupState(true, filename);
      setFormStatus(promotionStatus, "Backup arsip berhasil dibuat dan unduhan telah dimulai.");
    } catch (error) {
      updatePromotionBackupState(false);
      setFormStatus(promotionStatus, firestoreErrorMessage(error, "Backup arsip gagal dibuat."), true);
      console.error(error);
    } finally {
      promotionBackupButton.disabled = false;
      promotionBackupButton.textContent = "1. Download Backup Arsip (.json)";
    }
  }

  function validateRestoreBackup(backup) {
    if (!backup || backup.format !== "wongmit-v2-firestore-backup" || backup.version !== 1) {
      throw new Error("Format backup bukan arsip WONG MIT yang didukung.");
    }
    const collections = backup.collections;
    if (!collections || typeof collections !== "object" || Array.isArray(collections)) {
      throw new Error("Struktur koleksi di dalam backup tidak valid.");
    }
    const normalizedCollections = { ...collections };
    for (const name of BACKUP_COLLECTIONS) {
      let documents = collections[name];
      if (documents === undefined && OPTIONAL_BACKUP_COLLECTIONS.has(name)) {
        documents = {};
        normalizedCollections[name] = documents;
      }
      if (!documents || typeof documents !== "object" || Array.isArray(documents)) {
        throw new Error(`Data koleksi ${name} tidak ada atau tidak valid.`);
      }
      for (const [id, data] of Object.entries(documents)) {
        if (!id || id.includes("/") || !data || typeof data !== "object" || Array.isArray(data)) {
          throw new Error(`Ada dokumen yang tidak valid pada koleksi ${name}.`);
        }
      }
    }
    const records = collections.attendanceRecords ?? {};
    if (!records || typeof records !== "object" || Array.isArray(records)) {
      throw new Error("Data subkoleksi attendance/records tidak valid.");
    }
    for (const [attendanceId, studentRecords] of Object.entries(records)) {
      if (!attendanceId || attendanceId.includes("/") || !studentRecords || typeof studentRecords !== "object" || Array.isArray(studentRecords)) {
        throw new Error("Ada data sesi attendance/records yang tidak valid.");
      }
      for (const [studentId, data] of Object.entries(studentRecords)) {
        if (!studentId || studentId.includes("/") || !data || typeof data !== "object" || Array.isArray(data)) {
          throw new Error("Ada dokumen yang tidak valid pada subkoleksi attendance/records.");
        }
      }
    }
    return { ...backup, collections: { ...normalizedCollections, attendanceRecords: records } };
  }

  function restoreBackupSummaryHtml(backup, filename) {
    const collections = backup.collections;
    const settingsDocs = collections.settings;
    const academicYear = settingsDocs.academic?.academicYear || "Tidak tercantum";
    const exportedAt = backup.exportedAt
      ? new Date(backup.exportedAt).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })
      : "Tidak tercantum";
    const collectionCounts = BACKUP_COLLECTIONS.map((name) => `<li><span>${escapeHtml(name)}</span><strong>${Object.keys(collections[name]).length}</strong></li>`);
    const recordCount = Object.values(collections.attendanceRecords).reduce((total, records) => total + Object.keys(records).length, 0);
    collectionCounts.push(`<li><span>attendance / records</span><strong>${recordCount}</strong></li>`);
    return `<h4>Preview Restore · ${escapeHtml(filename)}</h4><p><strong>Tanggal backup:</strong> ${escapeHtml(exportedAt)}</p><p><strong>Tahun ajaran:</strong> ${escapeHtml(academicYear)}</p><ul>${collectionCounts.join("")}</ul>`;
  }

  function showRestorePreview(target, backup, filename) {
    pendingRestoreBackup = backup;
    pendingRestoreFilename = filename;
    const html = restoreBackupSummaryHtml(backup, filename);
    [restoreBackupPreview, promotionBackupSummary].forEach((panel) => {
      if (panel) {
        panel.innerHTML = html;
        panel.hidden = true;
      }
    });
    const activePanel = target === "promotion" ? promotionBackupSummary : restoreBackupPreview;
    if (activePanel) activePanel.hidden = false;
    restoreBackupExecuteButton.disabled = target !== "system";
    promotionRestoreExecuteButton.disabled = target !== "promotion";
    if (restoreBackupStatus) restoreBackupStatus.textContent = `Backup valid: ${filename}`;
    if (promotionStatus && target === "promotion") setFormStatus(promotionStatus, `Backup valid: ${filename}. Preview siap untuk restore.`);
  }

  function inspectBackupFile(file, target = "promotion") {
    if (!file) return;
    pendingRestoreBackup = null;
    pendingRestoreFilename = "";
    restoreBackupExecuteButton.disabled = true;
    promotionRestoreExecuteButton.disabled = true;
    [restoreBackupPreview, promotionBackupSummary].forEach((panel) => { if (panel) panel.hidden = true; });
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const backup = validateRestoreBackup(JSON.parse(String(reader.result || "")));
        showRestorePreview(target, backup, file.name);
      } catch (error) {
        const message = error instanceof SyntaxError
          ? "File bukan JSON yang valid. Database tidak diubah."
          : `${error.message || "File backup tidak valid."} Database tidak diubah.`;
        if (restoreBackupStatus) restoreBackupStatus.textContent = message;
        const activePanel = target === "promotion" ? promotionBackupSummary : restoreBackupPreview;
        if (activePanel) {
          activePanel.textContent = message;
          activePanel.hidden = false;
        }
        if (promotionStatus && target === "promotion") setFormStatus(promotionStatus, message, true);
      }
    };
    reader.onerror = () => {
      const message = "File backup tidak dapat dibaca. Database tidak diubah.";
      if (restoreBackupStatus) restoreBackupStatus.textContent = message;
      const activePanel = target === "promotion" ? promotionBackupSummary : restoreBackupPreview;
      if (activePanel) {
        activePanel.textContent = message;
        activePanel.hidden = false;
      }
    };
    reader.readAsText(file);
  }

  async function restoreBackup() {
    if (!isAdmin || !pendingRestoreBackup) return;
    const collections = pendingRestoreBackup.collections;
    const restoringAdmin = collections.users[profile.uid];
    if (restoringAdmin && (String(restoringAdmin.role || "").toLowerCase() !== "admin" || restoringAdmin.isActive !== true)) {
      if (restoreBackupStatus) restoreBackupStatus.textContent = "Restore dibatalkan: isi backup akan menonaktifkan atau mengubah role akun admin yang sedang digunakan.";
      return;
    }
    const operations = [];
    for (const name of BACKUP_COLLECTIONS) {
      for (const [id, data] of Object.entries(collections[name])) {
        operations.push({ ref: doc(db, name, id), data, isCurrentAdmin: name === "users" && id === profile.uid });
      }
    }
    for (const [attendanceId, records] of Object.entries(collections.attendanceRecords)) {
      for (const [studentId, data] of Object.entries(records)) {
        operations.push({ ref: doc(db, "attendance", attendanceId, "records", studentId), data, isCurrentAdmin: false });
      }
    }
    operations.sort((a, b) => Number(a.isCurrentAdmin) - Number(b.isCurrentAdmin));
    const summary = `${operations.length} dokumen termasuk subkoleksi records akan dipulihkan dari ${pendingRestoreFilename}.`;
    const confirmed = window.confirm(`${summary}\n\nDokumen dengan ID yang sama akan ditimpa sesuai isi backup. Dokumen yang tidak ada di backup tidak dihapus. Lanjutkan?`);
    if (!confirmed) return;
    const typed = window.prompt("Konfirmasi akhir: ketik RESTORE untuk memulai pemulihan.");
    if (typed?.trim() !== "RESTORE") {
      if (restoreBackupStatus) restoreBackupStatus.textContent = "Restore dibatalkan. Tidak ada data yang diubah.";
      if (promotionStatus) setFormStatus(promotionStatus, "Restore dibatalkan. Tidak ada data yang diubah.");
      return;
    }

    restoreBackupExecuteButton.disabled = true;
    promotionRestoreExecuteButton.disabled = true;
    restoreBackupPickButton.disabled = true;
    if (restoreBackupStatus) restoreBackupStatus.textContent = `Memulihkan 0 dari ${operations.length} dokumen...`;
    if (promotionStatus) setFormStatus(promotionStatus, `Memulihkan 0 dari ${operations.length} dokumen...`);
    let restored = 0;
    try {
      for (let offset = 0; offset < operations.length; offset += 400) {
        const chunk = operations.slice(offset, offset + 400);
        const batch = writeBatch(db);
        chunk.forEach(({ ref, data }) => batch.set(ref, data));
        await batch.commit();
        restored += chunk.length;
        const progress = `Memulihkan ${restored} dari ${operations.length} dokumen...`;
        if (restoreBackupStatus) restoreBackupStatus.textContent = progress;
        if (promotionStatus) setFormStatus(promotionStatus, progress);
      }
      pendingRestoreBackup = null;
      pendingRestoreFilename = "";
      restoreBackupExecuteButton.disabled = true;
      promotionRestoreExecuteButton.disabled = true;
      await loadSettings();
      if (promotionLoaded) await loadPromotionPreview();
      const result = `Restore selesai: ${restored} dokumen dipulihkan. Data tampilan telah dimuat ulang.`;
      if (restoreBackupStatus) restoreBackupStatus.textContent = result;
      if (promotionStatus) setFormStatus(promotionStatus, result);
    } catch (error) {
      const message = `Restore berhenti setelah ${restored} dari ${operations.length} dokumen. ${firestoreErrorMessage(error, "Pemulihan gagal.")}`;
      if (restoreBackupStatus) restoreBackupStatus.textContent = message;
      if (promotionStatus) setFormStatus(promotionStatus, message, true);
      console.error(error);
    } finally {
      restoreBackupPickButton.disabled = false;
    }
  }

  async function exportBackup() {
    if (!isAdmin || !backupButton) return;
    backupButton.disabled = true;
    backupButton.textContent = "Menyiapkan Backup...";
    try {
      const backup = await createBackupData();
      downloadJson(backup, `WONGMIT_BACKUP_${localDateString()}_${Date.now()}.json`);
      setStatus("Backup JSON berhasil dibuat.");
    } catch (error) {
      setStatus(firestoreErrorMessage(error, "Backup JSON gagal dibuat."), true);
      console.error(error);
    } finally {
      backupButton.disabled = false;
      backupButton.textContent = "Export Backup JSON";
    }
  }

  async function saveAcademic(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const academicYear = academicYearInput.value.trim();
    if (!academicYear) return setFormStatus(academicFormStatus, "Tahun Ajaran wajib diisi.", true);
    const button = document.querySelector("#academicSaveButton");
    button.disabled = true;
    button.textContent = "Menyimpan...";
    setFormStatus(academicFormStatus, "Menyimpan pengaturan akademik...");
    try {
      await setDoc(doc(db, "settings", "academic"), {
        academicYear,
        semester: academicSemesterInput.value,
        holidays: academicHolidayInputs.filter((input) => input.checked).map((input) => input.value),
        updatedAt: serverTimestamp()
      }, { merge: true });
      currentAcademicYear = academicYear;
      academicSettings = { ...academicSettings, academicYear, semester: academicSemesterInput.value, holidays: academicHolidayInputs.filter((input) => input.checked).map((input) => input.value) };
      setStatus("Pengaturan akademik berhasil disimpan.");
      setFormStatus(academicFormStatus, "Pengaturan akademik berhasil disimpan.");
      updateMenuSummaries(academicSettings, schoolSettings, systemSettings);
    } catch (error) {
      const message = firestoreErrorMessage(error, "Pengaturan akademik gagal disimpan.");
      setStatus(message, true);
      setFormStatus(academicFormStatus, message, true);
      console.error(error);
    } finally {
      button.disabled = false;
      button.textContent = "Simpan Akademik";
    }
  }

  async function saveSchool(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const name = document.querySelector("#schoolSettingsForm #schoolName")?.value.trim() || "";
    if (!name) return setFormStatus(schoolFormStatus, "Nama madrasah wajib diisi.", true);
    const button = document.querySelector("#schoolSaveButton");
    button.disabled = true;
    button.textContent = "Menyimpan...";
    setFormStatus(schoolFormStatus, "Menyimpan identitas madrasah...");
    const school = {
      name,
      address: schoolAddressInput.value.trim(),
      headmasterName: headmasterNameInput.value.trim(),
      principalName: headmasterNameInput.value.trim(),
      principalNip: document.querySelector("#schoolSettingsForm #principalNip")?.value.trim() || "",
      schoolLogoDataUrl,
      headmasterSignatureDataUrl,
      schoolStampDataUrl
    };
    try {
      await setDoc(doc(db, "settings", "school"), { ...school, updatedAt: serverTimestamp() }, { merge: true });
      schoolSettings = { ...schoolSettings, ...school };
      window.dispatchEvent(new CustomEvent("wongmit:school-settings-updated", { detail: school }));
      setStatus("Identitas madrasah berhasil disimpan.");
      setFormStatus(schoolFormStatus, "Identitas madrasah berhasil disimpan.");
      updateMenuSummaries(academicSettings, schoolSettings, systemSettings);
    } catch (error) {
      const message = firestoreErrorMessage(error, "Identitas madrasah gagal disimpan.");
      setStatus(message, true);
      setFormStatus(schoolFormStatus, message, true);
      console.error(error);
    } finally {
      button.disabled = false;
      button.textContent = "Simpan Identitas";
    }
  }

  async function saveSystem(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const appName = systemAppNameInput.value.trim();
    if (!appName) return setFormStatus(systemFormStatus, "Nama aplikasi wajib diisi.", true);
    const button = document.querySelector("#systemSaveButton");
    button.disabled = true;
    button.textContent = "Menyimpan...";
    setFormStatus(systemFormStatus, "Menyimpan pengaturan sistem...");
    const system = {
      appName,
      tagline: systemTaglineInput.value.trim(),
      version: systemVersionInput.value.trim(),
      maintenanceMode: systemMaintenanceInput.checked,
      appLogoDataUrl,
      faviconDataUrl,
      watermarkEnabled: systemWatermarkEnabledInput?.checked !== false,
      watermarkSource: systemWatermarkSourceInput?.value === "aplikasi" ? "aplikasi" : "sekolah"
    };
    try {
      await setDoc(doc(db, "settings", "system"), { ...system, updatedAt: serverTimestamp() }, { merge: true });
      systemSettings = { ...systemSettings, ...system };
      window.dispatchEvent(new CustomEvent("wongmit:system-settings-updated", { detail: system }));
      setStatus("Pengaturan sistem berhasil disimpan.");
      setFormStatus(systemFormStatus, "Pengaturan sistem berhasil disimpan.");
      updateMenuSummaries(academicSettings, schoolSettings, systemSettings);
    } catch (error) {
      const message = firestoreErrorMessage(error, "Pengaturan sistem gagal disimpan.");
      setStatus(message, true);
      setFormStatus(systemFormStatus, message, true);
      console.error(error);
    } finally {
      button.disabled = false;
      button.textContent = "Simpan Sistem";
    }
  }

  async function executePromotion() {
    if (!isAdmin || !promotionLoaded) return;
    if (!backupDownloaded) return setFormStatus(promotionStatus, "Unduh backup arsip terlebih dahulu sebelum menjalankan proses.", true);
    if (!nextAcademicYear) return setFormStatus(promotionStatus, "Perbaiki Tahun Ajaran ke format YYYY/YYYY terlebih dahulu.", true);
    const preview = promotionCounts();
    if (!preview.promoted && !preview.graduated) return setFormStatus(promotionStatus, "Tidak ada siswa yang dipilih untuk diproses.", true);
    const previewSummary = `Preview: naik kelas ${preview.promoted}, lulus ${preview.graduated}, dilewati ${preview.skipped} siswa. Tahun ajaran berikutnya: ${nextAcademicYear}.`;
    if (!window.confirm(`${previewSummary}\n\nKonfirmasi 1 dari 2: lanjutkan pemeriksaan data dan proses?`)) return;

    promotionExecuteButton.disabled = true;
    promotionExecuteButton.textContent = "Memeriksa data...";
    let promoted = 0;
    let graduated = 0;
    let skipped = 0;
    let backupName = downloadedBackupName;
    try {
      const latestSnapshot = await getDocs(collection(db, "students"));
      const latestStudents = new Map(latestSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data()]));
      const operations = [];
      for (const student of promotionStudents) {
        const target = preview.choices.get(student.id) || PROMOTION_SKIP;
        if (target === PROMOTION_SKIP) { skipped += 1; continue; }
        const latest = latestStudents.get(student.id);
        if (!latest || (latest.status || "Aktif") !== "Aktif" || (latest.classId || "") !== student.classId || (latest.academicYear || "") !== student.academicYear) {
          skipped += 1;
          continue;
        }
        if (target === PROMOTION_GRADUATE) {
          operations.push({ id: student.id, type: "graduated", patch: { status: "Lulus", graduatedYear: currentAcademicYear, updatedAt: serverTimestamp() } });
        } else {
          const destination = activeClasses.find((item) => item.id === target);
          if (!destination) { skipped += 1; continue; }
          operations.push({ id: student.id, type: "promoted", patch: { classId: destination.id, className: destination.name, academicYear: nextAcademicYear, updatedAt: serverTimestamp() } });
        }
      }
      promoted = operations.filter((operation) => operation.type === "promoted").length;
      graduated = operations.filter((operation) => operation.type === "graduated").length;
      if (!operations.length) {
        setFormStatus(promotionStatus, `Tidak ada perubahan yang aman untuk diterapkan. Dilewati: ${skipped} siswa.`);
        return;
      }
      const executionSummary = `Akan naik kelas: ${promoted} siswa. Akan lulus: ${graduated} siswa. Dilewati: ${skipped} siswa. Tahun ajaran berikutnya: ${nextAcademicYear}.`;
      if (!window.confirm(`${executionSummary}\n\nKonfirmasi 2 dari 2: setuju menjalankan proses menggunakan backup ${backupName}?`)) {
        setFormStatus(promotionStatus, "Dibatalkan. Tidak ada data siswa yang diubah.");
        return;
      }

      promotionExecuteButton.textContent = "Memproses siswa...";
      setFormStatus(promotionStatus, `Backup ${backupName} siap. Menerapkan perubahan secara bertahap...`);
      promoted = 0;
      graduated = 0;
      for (let offset = 0; offset < operations.length; offset += PROMOTION_BATCH_SIZE) {
        const chunk = operations.slice(offset, offset + PROMOTION_BATCH_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((operation) => batch.update(doc(db, "students", operation.id), operation.patch));
        await batch.commit();
        promoted += chunk.filter((operation) => operation.type === "promoted").length;
        graduated += chunk.filter((operation) => operation.type === "graduated").length;
      }
      const result = `Selesai. Berhasil dinaikkan: ${promoted} · Diluluskan: ${graduated} · Dilewati: ${skipped}. Backup: ${backupName}`;
      setFormStatus(promotionStatus, result);
      setStatus("Kenaikan dan kelulusan berhasil diproses.");
      promotionLoaded = false;
      await loadPromotionPreview();
      if (promotionLoaded) setFormStatus(promotionStatus, result);
    } catch (error) {
      const partialResult = `Berhasil naik: ${promoted} · Lulus: ${graduated} · Dilewati: ${skipped}. ${backupName ? `Backup: ${backupName}. ` : ""}`;
      setFormStatus(promotionStatus, `${partialResult}${firestoreErrorMessage(error, "Proses kenaikan/kelulusan gagal. Batch yang sudah commit tidak dibatalkan.")}`, true);
      console.error(error);
    } finally {
      promotionExecuteButton.textContent = "2. Jalankan Kenaikan & Kelulusan";
      updatePromotionSummary();
    }
  }
  settingsMenu.querySelectorAll("[data-settings-menu]").forEach((button) => button.addEventListener("click", () => showSettingsDetail(button.dataset.settingsMenu)));
  document.querySelector("#settingsBackButton").addEventListener("click", () => {
    settingsDetail.hidden = true;
    settingsMenu.hidden = false;
  });
  document.querySelector("#promotionReloadButton")?.addEventListener("click", loadPromotionPreview);
  promotionClassMappings?.addEventListener("change", (event) => {
    const select = event.target.closest("select[data-promotion-class]");
    if (!select) return;
    classTargets.set(select.dataset.promotionClass, select.value);
    promotionStudents.forEach((student) => {
      if (student.classId === select.dataset.promotionClass && !manuallySelectedStudents.has(student.id)) studentTargets.set(student.id, select.value);
    });
    renderPromotionStudents();
    updatePromotionSummary();
  });
  promotionStudentSearch?.addEventListener("input", renderPromotionStudents);
  promotionSourceClassFilter?.addEventListener("change", renderPromotionStudents);
  promotionBackupButton?.addEventListener("click", downloadPromotionBackup);
  backupInspectButton?.addEventListener("click", () => backupInspectFile.click());
  backupInspectFile?.addEventListener("change", () => {
    const file = backupInspectFile.files?.[0];
    if (file) inspectBackupFile(file, "system-inspect");
    backupInspectFile.value = "";
  });
  document.querySelector("#promotionBackupInspectButton")?.addEventListener("click", () => promotionBackupFile.click());
  promotionBackupFile?.addEventListener("change", () => {
    const file = promotionBackupFile.files?.[0];
    if (file) inspectBackupFile(file);
    promotionBackupFile.value = "";
  });
  restoreBackupPickButton?.addEventListener("click", () => restoreBackupFile.click());
  restoreBackupFile?.addEventListener("change", () => {
    const file = restoreBackupFile.files?.[0];
    if (file) inspectBackupFile(file, "system");
    restoreBackupFile.value = "";
  });
  restoreBackupExecuteButton?.addEventListener("click", restoreBackup);
  promotionRestoreExecuteButton?.addEventListener("click", restoreBackup);
  promotionExecuteButton?.addEventListener("click", executePromotion);
  academicForm?.addEventListener("submit", saveAcademic);
  schoolForm?.addEventListener("submit", saveSchool);
  systemForm?.addEventListener("submit", saveSystem);
  systemMaintenanceInput?.addEventListener("change", () => systemMaintenanceInput.closest(".settings-maintenance-toggle")?.classList.toggle("is-enabled", systemMaintenanceInput.checked));
  systemWatermarkEnabledInput?.addEventListener("change", updateWatermarkSourceAvailability);
  backupButton?.addEventListener("click", exportBackup);
  loadSettings();
}
