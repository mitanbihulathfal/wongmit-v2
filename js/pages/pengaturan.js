import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc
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
  "attendance"
];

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
  URL.revokeObjectURL(url);
}

export function renderPengaturan(profile) {
  const isAdmin = profile.role === "admin";
  return `
    <section class="master-page" aria-labelledby="pengaturanTitle">
      <div class="master-page-header">
        <div><p class="page-eyebrow">PREFERENSI</p><h1 id="pengaturanTitle" class="page-title">Pengaturan</h1><p class="page-description">Kelola akademik dan identitas madrasah.</p></div>
        <span id="pengaturanAccessLabel" class="master-count">${isAdmin ? "Akses Admin" : "Mode Baca"}</span>
      </div>

      <div class="settings-grid">
        <article class="settings-card">
          <div class="settings-card-header"><span aria-hidden="true">▦</span><div><h2>Akademik</h2><p>Tahun ajaran, semester, dan hari libur.</p></div></div>
          <form id="academicSettingsForm" class="settings-form">
            <label class="master-field"><span>Tahun Ajaran</span><input id="academicYear" name="academicYear" type="text" maxlength="20" placeholder="Contoh: 2026/2027" ${isAdmin ? "" : "readonly"}></label>
            <label class="master-field"><span>Semester</span><select id="academicSemester" name="academicSemester" ${isAdmin ? "" : "disabled"}><option value="Ganjil">Ganjil</option><option value="Genap">Genap</option></select></label>
            <fieldset class="settings-holiday-fieldset"><legend>Hari Libur</legend><div id="academicHolidays">${["Ahad", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"].map((day) => `<label><input type="checkbox" name="academicHolidays" value="${day}" ${isAdmin ? "" : "disabled"}> ${day}</label>`).join("")}</div></fieldset>
            ${isAdmin ? '<p id="academicFormStatus" class="settings-form-status" role="status" aria-live="polite"></p><button id="academicSaveButton" class="master-primary-button" type="submit">Simpan Akademik</button>' : ""}
          </form>
        </article>

        <article class="settings-card">
          <div class="settings-card-header"><span aria-hidden="true">⌂</span><div><h2>Identitas Madrasah</h2><p>Nama, kepala madrasah, dan NIP.</p></div></div>
          <form id="schoolSettingsForm" class="settings-form">
            <label class="master-field"><span>Nama Madrasah</span><input id="schoolName" name="schoolName" type="text" maxlength="120" ${isAdmin ? "" : "readonly"}></label>
            <label class="master-field"><span>Kepala Madrasah</span><input id="principalName" name="principalName" type="text" maxlength="120" ${isAdmin ? "" : "readonly"}></label>
            <label class="master-field"><span>NIP Kepala Madrasah</span><input id="principalNip" name="principalNip" type="text" maxlength="30" ${isAdmin ? "" : "readonly"}></label>
            <label class="master-field"><span>Logo Sekolah (URL)</span><input id="schoolLogoUrl" name="schoolLogoUrl" type="url" placeholder="https://..." ${isAdmin ? "" : "readonly"}></label>
            ${isAdmin ? '<p id="schoolFormStatus" class="settings-form-status" role="status" aria-live="polite"></p><button id="schoolSaveButton" class="master-primary-button" type="submit">Simpan Identitas</button>' : ""}
          </form>
        </article>

        ${isAdmin ? `<article class="settings-card settings-card--backup">
          <div class="settings-card-header"><span aria-hidden="true">↓</span><div><h2>Backup Teknis</h2><p>Unduh seluruh koleksi utama dalam satu file JSON.</p></div></div>
          <div class="settings-backup-copy"><p>Backup mencakup settings, users, teachers, classes, subjects, teachingAssignments, students, attendance, dan subkoleksi records.</p><p>File tidak berisi password atau token Firebase Auth.</p></div>
          <button id="backupJsonButton" class="master-primary-button" type="button">Export Backup JSON</button>
        </article>` : ""}
      </div>
      <p id="pengaturanStatus" class="master-status" role="status" aria-live="polite"></p>
    </section>`;
}

export function initPengaturan(profile) {
  const isAdmin = profile.role === "admin";
  const statusLabel = document.querySelector("#pengaturanStatus");
  const academicFormStatus = document.querySelector("#academicFormStatus");
  const schoolFormStatus = document.querySelector("#schoolFormStatus");
  const academicForm = document.querySelector("#academicSettingsForm");
  const schoolForm = document.querySelector("#schoolSettingsForm");
  const academicYearInput = document.querySelector("#academicYear");
  const academicSemesterInput = document.querySelector("#academicSemester");
  const academicHolidayInputs = [...document.querySelectorAll("#academicHolidays input")];
  const schoolNameInput = document.querySelector("#schoolName");
  const principalNameInput = document.querySelector("#principalName");
  const principalNipInput = document.querySelector("#principalNip");
  const schoolLogoInput = document.querySelector("#schoolLogoUrl");
  const backupButton = document.querySelector("#backupJsonButton");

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
    if (error?.code === "permission-denied") {
      return "Akses ditolak Firestore. Pastikan akun Admin aktif dan rules sudah dipublikasikan.";
    }
    if (error?.code === "unavailable") {
      return "Firestore sedang tidak tersedia. Periksa koneksi internet.";
    }
    return error?.message ? `${fallback} (${error.message})` : fallback;
  }

  async function loadSettings() {
    setStatus("Memuat pengaturan...");
    try {
      const [academicSnapshot, schoolSnapshot] = await Promise.all([
        getDoc(doc(db, "settings", "academic")),
        getDoc(doc(db, "settings", "school"))
      ]);
      const academic = academicSnapshot.exists() ? academicSnapshot.data() : {};
      const school = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      academicYearInput.value = academic.academicYear || "";
      academicSemesterInput.value = academic.semester || "Ganjil";
      const holidays = Array.isArray(academic.holidays)
        ? academic.holidays
        : String(academic.holidays || "").split(",").map((item) => item.trim()).filter(Boolean);
      academicHolidayInputs.forEach((input) => { input.checked = holidays.includes(input.value); });
      schoolNameInput.value = school.name || "";
      principalNameInput.value = school.principalName || "";
      principalNipInput.value = school.principalNip || "";
      schoolLogoInput.value = school.logoUrl || "";
      setStatus("");
    } catch (error) {
      setStatus("Pengaturan gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  async function saveAcademic(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const academicYear = academicYearInput.value.trim();
    if (!academicYear) {
      setStatus("Tahun Ajaran wajib diisi.", true);
      return;
    }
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
      setStatus("Pengaturan akademik berhasil disimpan.");
      setFormStatus(academicFormStatus, "Pengaturan akademik berhasil disimpan.");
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
    const name = schoolNameInput.value.trim();
    if (!name) {
      setStatus("Nama madrasah wajib diisi.", true);
      return;
    }
    const button = document.querySelector("#schoolSaveButton");
    button.disabled = true;
    button.textContent = "Menyimpan...";
    setFormStatus(schoolFormStatus, "Menyimpan identitas madrasah...");
    try {
      const formData = new FormData(schoolForm);
      const schoolPayload = {
        name: String(formData.get("schoolName") || "").trim(),
        principalName: String(formData.get("principalName") || "").trim(),
        principalNip: String(formData.get("principalNip") || "").trim(),
        logoUrl: String(formData.get("schoolLogoUrl") || "").trim(),
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, "settings", "school"), schoolPayload, { merge: true });
      setStatus("Identitas madrasah berhasil disimpan.");
      setFormStatus(schoolFormStatus, "Identitas madrasah berhasil disimpan.");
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

  async function exportBackup() {
    if (!isAdmin) return;
    backupButton.disabled = true;
    backupButton.textContent = "Menyiapkan Backup...";
    try {
      const backup = {
        format: "wongmit-v2-firestore-backup",
        version: 1,
        exportedAt: new Date().toISOString(),
        collections: {}
      };
      for (const collectionName of BACKUP_COLLECTIONS) {
        const snapshot = await getDocs(collection(db, collectionName));
        backup.collections[collectionName] = {};
        snapshot.forEach((documentSnapshot) => {
          backup.collections[collectionName][documentSnapshot.id] = firestoreValue(documentSnapshot.data());
        });
        if (collectionName === "attendance") {
          backup.collections.attendanceRecords = {};
          const attendanceDocs = snapshot.docs;
          for (const attendanceDoc of attendanceDocs) {
            const recordsSnapshot = await getDocs(collection(db, "attendance", attendanceDoc.id, "records"));
            backup.collections.attendanceRecords[attendanceDoc.id] = {};
            recordsSnapshot.forEach((recordDoc) => {
              backup.collections.attendanceRecords[attendanceDoc.id][recordDoc.id] = firestoreValue(recordDoc.data());
            });
          }
        }
      }
      downloadJson(backup, `WONGMIT_BACKUP_${localDateString()}_${Date.now()}.json`);
      setStatus("Backup JSON berhasil dibuat.");
    } catch (error) {
      setStatus("Backup JSON gagal dibuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    } finally {
      backupButton.disabled = false;
      backupButton.textContent = "Export Backup JSON";
    }
  }

  academicForm.addEventListener("submit", saveAcademic);
  schoolForm.addEventListener("submit", saveSchool);
  backupButton?.addEventListener("click", exportBackup);
  loadSettings();
}