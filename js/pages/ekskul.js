import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { centeredHeaderLogoPlacement } from "../export-layout.js";
import { printWithDocumentLabel } from "../print-utils.js";

const STATUS_OPTIONS = [
  { code: "H", label: "Hadir" },
  { code: "S", label: "Sakit" },
  { code: "I", label: "Izin" },
  { code: "A", label: "Alpa" }
];
const GURU_EKSKUL_ROLE_VALUES = ["Guru Ekskul", "GuruEkskul", "guru ekskul", "guru_ekskul", "Guru_Ekskul", "GURU EKSKUL", "GURU_EKSKUL", "guru-ekskul", "Guru-Ekskul", "GURU-EKSKUL"];

function normalizedRole(value) {
  return String(value || "").toLocaleLowerCase("id").replace(/[\s_-]+/g, "");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function semesterValueForExport(value) {
  return String(value || "-").replace(/^semester\s+/i, "").toLocaleUpperCase("id");
}

function localDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function dateTimeLabel(value) {
  const date = value?.toDate instanceof Function ? value.toDate() : value instanceof Date ? value : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(date) + " WIB"
    : "waktu tidak tersedia";
}

function sessionDateTimeLabel(value) {
  const date = value?.toDate instanceof Function ? value.toDate() : value instanceof Date ? value : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "hari dan waktu tidak tersedia";
  const day = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(date);
  const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(date);
  return `${day} • ${time} WIB`;
}

function dateLabel(value) {
  if (!value) return "-";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function monthRange(value) {
  if (!/^\d{4}-\d{2}$/.test(value)) return null;
  const [year, month] = value.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return { start: `${value}-01`, end: `${value}-${String(lastDay).padStart(2, "0")}` };
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function imageBytes(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

async function getLogoBase64(url = "./assets/logo-sekolah.png") {
  try {
    const response = await fetch(new URL(url, document.baseURI));
    if (!response.ok) return null;
    const blob = await response.blob();
    const extension = blob.type.includes("jpeg") || blob.type.includes("jpg") ? "jpeg" : blob.type.includes("png") ? "png" : "";
    return extension ? { base64: imageBytes(await blob.arrayBuffer()), extension } : null;
  } catch {
    return null;
  }
}

export function renderEkskul(profile) {
  const roles = [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])].map(normalizedRole);
  const canEdit = roles.includes("admin") || roles.some((role) => ["kepsek", "kepalasekolah"].includes(role));
  return `
    <section id="ekskulPage" class="ekskul-page" aria-labelledby="ekskulTitle">
      <div class="master-page-header"><div><p class="page-eyebrow">KEGIATAN SISWA</p><h1 id="ekskulTitle" class="page-title">Ekstrakurikuler</h1><p class="page-description">Kelola pembina, anggota, absensi, dan rekap kegiatan ekstrakurikuler.</p></div><button id="ekskulAddButton" class="master-primary-button" type="button" ${canEdit ? "" : "hidden"}>+ Tambah Ekskul</button></div>
      <div class="ekskul-tabs" role="tablist" aria-label="Menu Ekstrakurikuler">
        <button type="button" role="tab" id="ekskulTabList" aria-controls="ekskulPanelList" aria-selected="true" data-ekskul-tab="list">Daftar Ekskul &amp; Anggota</button>
        <button type="button" role="tab" id="ekskulTabAttendance" aria-controls="ekskulPanelAttendance" aria-selected="false" data-ekskul-tab="attendance">Absensi Ekskul</button>
        <button type="button" role="tab" id="ekskulTabRecap" aria-controls="ekskulPanelRecap" aria-selected="false" data-ekskul-tab="recap">Rekap Ekskul</button>
      </div>
      <p id="ekskulStatus" class="master-status" role="status" aria-live="polite"></p>

      <section id="ekskulPanelList" class="ekskul-tab-panel" role="tabpanel" aria-labelledby="ekskulTabList">
        <div id="ekskulCards" class="ekskul-cards"><p class="master-empty">Memuat ekstrakurikuler...</p></div>
        <section id="ekskulMemberPanel" class="ekskul-member-panel" hidden></section>
      </section>

      <section id="ekskulPanelAttendance" class="ekskul-tab-panel" role="tabpanel" aria-labelledby="ekskulTabAttendance" hidden>
        <div class="ekskul-controls ekskul-attendance-controls">
          <label class="master-field"><span>Ekstrakurikuler</span><select id="ekskulAttendanceSelect"><option value="">Pilih ekskul</option></select></label>
          <label class="master-field"><span>Kelas</span><select id="ekskulAttendanceClass"><option value="">Semua Kelas</option></select></label>
          <label class="master-field"><span>Tanggal</span><input id="ekskulAttendanceDate" type="date"></label>
        </div>
        <label id="ekskulSubstituteModeWrap" class="attendance-substitute-toggle ekskul-substitute-mode" hidden><input id="ekskulSubstituteMode" type="checkbox"><span>Mode Pembina Pengganti</span></label>
        <p id="ekskulSessionInfo" class="ekskul-session-info" hidden></p>
        <div id="ekskulAttendanceList" class="ekskul-attendance-list"><p class="master-empty">Pilih ekskul dan tanggal.</p></div>
        <div class="ekskul-attendance-actions"><button id="ekskulPresentAll" class="master-secondary-button" type="button" disabled>Hadir Semua</button><button id="ekskulSaveAttendance" class="master-primary-button" type="button" disabled>Simpan Absen</button><button id="ekskulDeleteAttendance" class="master-secondary-button ekskul-delete-button" type="button" hidden>Hapus Sesi</button></div>
      </section>

      <section id="ekskulPanelRecap" class="ekskul-tab-panel" role="tabpanel" aria-labelledby="ekskulTabRecap" hidden>
        <div class="ekskul-controls ekskul-recap-controls">
          <label class="master-field"><span>Ekstrakurikuler</span><select id="ekskulRecapSelect"><option value="">Pilih ekskul</option></select></label>
          <label class="master-field"><span>Periode</span><select id="ekskulPeriodMode"><option value="month">Bulan</option><option value="range">Rentang Tanggal</option></select></label>
          <label id="ekskulMonthField" class="master-field"><span>Bulan</span><input id="ekskulMonth" type="month"></label>
          <label id="ekskulStartField" class="master-field" hidden><span>Tanggal Mulai</span><input id="ekskulStart" type="date"></label>
          <label id="ekskulEndField" class="master-field" hidden><span>Tanggal Akhir</span><input id="ekskulEnd" type="date"></label>
        </div>
        <div class="ekskul-recap-actions"><button id="ekskulLoadRecap" class="master-primary-button" type="button">Tampilkan Rekap</button><button id="ekskulExportExcel" class="master-secondary-button" type="button" disabled>Export Excel (.xlsx)</button><button id="ekskulExportPdf" class="master-secondary-button" type="button" disabled>Export PDF</button></div>
        <p id="ekskulRecapStatus" class="master-status" role="status" aria-live="polite"></p>
        <div class="master-table-wrap ekskul-recap-table-wrap"><table class="master-table ekskul-recap-table"><thead><tr><th>No</th><th>NISN</th><th>Nama Siswa</th><th>Kelas</th><th>H</th><th>S</th><th>I</th><th>A</th><th>Kehadiran</th></tr></thead><tbody id="ekskulRecapBody"><tr><td colspan="9" class="master-empty">Pilih ekskul dan periode lalu tampilkan rekap.</td></tr></tbody></table></div>
      </section>
      <dialog id="ekskulDialog" class="master-dialog">
        <form id="ekskulForm" class="master-dialog-form">
          <header class="master-dialog-header"><div><p class="page-eyebrow">DATA EKSTRAKURIKULER</p><h2 id="ekskulDialogTitle">Tambah Ekskul</h2></div><button type="button" id="ekskulDialogClose" class="master-icon-button" aria-label="Tutup">×</button></header>
          <div class="master-dialog-body"><label class="master-field"><span>Nama Ekskul</span><input id="ekskulName" maxlength="100" required placeholder="Contoh: Pramuka"></label><label class="master-field"><span>Deskripsi</span><textarea id="ekskulDescription" rows="3" maxlength="500"></textarea></label><div id="ekskulCoachField" class="master-field"><span>Pembina (Guru Ekskul)</span><div id="ekskulCoachOptions" class="ekskul-coach-options"></div><small id="ekskulCoachEmpty" class="ekskul-coach-empty" hidden>Belum ada akun dengan peran Guru Ekskul. Atur peran guru di menu Master Guru / Pengguna terlebih dahulu.</small></div><p id="ekskulFormStatus" class="master-status" role="status" aria-live="polite"></p></div>
          <footer class="master-dialog-footer"><button type="button" id="ekskulCancel" class="master-secondary-button">Batal</button><button id="ekskulSave" class="master-primary-button" type="submit">Simpan Ekskul</button></footer>
        </form>
      </dialog>
    </section>
    <div id="ekskulPrintArea" class="ekskul-print-area" aria-hidden="true"></div>`;
}

export function initEkskul(profile) {
  const root = document.querySelector("#ekskulPage");
  if (!root) return;
  const roles = [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])].map(normalizedRole);
  const isAdmin = roles.includes("admin");
  const isHeadmaster = roles.some((role) => ["kepsek", "kepalasekolah"].includes(role));
  const canManageAll = isAdmin || isHeadmaster;
  const isGuru = roles.some((role) => ["guru", "gurumapel", "walikelas", "guruekskul", "kepalasekolah"].includes(role));
  const statusLabel = root.querySelector("#ekskulStatus");
  const cardsElement = root.querySelector("#ekskulCards");
  const memberPanel = root.querySelector("#ekskulMemberPanel");
  const dialog = root.querySelector("#ekskulDialog");
  const form = root.querySelector("#ekskulForm");
  const nameInput = root.querySelector("#ekskulName");
  const descriptionInput = root.querySelector("#ekskulDescription");
  const coachOptions = root.querySelector("#ekskulCoachOptions");
  const coachEmptyNotice = root.querySelector("#ekskulCoachEmpty");
  const coachField = root.querySelector("#ekskulCoachField");
  const attendanceSelect = root.querySelector("#ekskulAttendanceSelect");
  const attendanceClassSelect = root.querySelector("#ekskulAttendanceClass");
  const attendanceDate = root.querySelector("#ekskulAttendanceDate");
  const attendanceList = root.querySelector("#ekskulAttendanceList");
  const attendanceInfo = root.querySelector("#ekskulSessionInfo");
  const substituteModeWrap = root.querySelector("#ekskulSubstituteModeWrap");
  const substituteMode = root.querySelector("#ekskulSubstituteMode");
  const presentAllButton = root.querySelector("#ekskulPresentAll");
  const saveAttendanceButton = root.querySelector("#ekskulSaveAttendance");
  const deleteAttendanceButton = root.querySelector("#ekskulDeleteAttendance");
  const recapSelect = root.querySelector("#ekskulRecapSelect");
  const periodMode = root.querySelector("#ekskulPeriodMode");
  const monthInput = root.querySelector("#ekskulMonth");
  const startInput = root.querySelector("#ekskulStart");
  const endInput = root.querySelector("#ekskulEnd");
  const monthField = root.querySelector("#ekskulMonthField");
  const startField = root.querySelector("#ekskulStartField");
  const endField = root.querySelector("#ekskulEndField");
  const recapBody = root.querySelector("#ekskulRecapBody");
  const recapStatus = root.querySelector("#ekskulRecapStatus");
  const exportExcelButton = root.querySelector("#ekskulExportExcel");
  const exportPdfButton = root.querySelector("#ekskulExportPdf");
  const printArea = document.querySelector("#ekskulPrintArea");
  let extracurriculars = [];
  let students = [];
  let classes = [];
  let coaches = [];
  let coachNames = new Map();
  let selectedExtracurricularId = "";
  let editingExtracurricularId = "";
  let memberEditOpen = false;
  let memberDraft = new Set();
  let attendanceRecords = new Map();
  let existingSession = null;
  let recapRows = [];
  let recapRange = null;
  let academicYear = "";
  let academicSemester = "";
  let schoolName = "MIS Tanbihul Athfal";
  let schoolAddress = "";
  let schoolLogoUrl = "./assets/logo-sekolah.png";
  let appName = "WONG MIT";
  let activeTab = "list";

  function setStatus(message, error = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", error);
  }

  function setRecapStatus(message, error = false) {
    recapStatus.textContent = message;
    recapStatus.classList.toggle("is-error", error);
  }

  function canManage(item) {
    return canManageAll || coachUidsFor(item).includes(profile.uid);
  }

  function canRecordAttendance(item) {
    return Boolean(item) && (canManage(item) || (isGuru && substituteMode.checked));
  }

  function currentActivity() {
    return extracurriculars.find((item) => item.id === selectedExtracurricularId) || null;
  }

  function coachNameFor(uid, fallback = "") {
    return coachNames.get(uid) || fallback || "Pembina belum ditentukan";
  }

  function coachUidsFor(activity) {
    const values = Array.isArray(activity?.coachUids) ? activity.coachUids.filter(Boolean) : [];
    if (activity?.coachUid && !values.includes(activity.coachUid)) values.unshift(activity.coachUid);
    return [...new Set(values)];
  }

  function coachNamesFor(activity) {
    const uids = coachUidsFor(activity);
    const names = Array.isArray(activity?.coachNames) ? activity.coachNames : [];
    return uids.map((uid, index) => coachNameFor(uid, names[index] || (uid === activity?.coachUid ? activity.coachName : "")));
  }

  function coachNamesLabel(activity) {
    return coachNamesFor(activity).join(", ") || activity?.coachName || "Pembina belum ditentukan";
  }

  function sortedStudents() {
    return [...students].sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
  }

  function studentClassName(student) {
    const className = String(student.className || "").trim();
    if (className && className !== "-") return className;
    return classes.find((item) => item.id === student.classId)?.name || "Tidak diketahui";
  }

  function fillActivitySelects() {
    const sorted = [...extracurriculars].sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    const active = sorted.filter((item) => item.isActive);
    const previousAttendance = attendanceSelect.value;
    const previousRecap = recapSelect.value;
    const options = `<option value="">Pilih ekskul</option>${sorted.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}${item.isActive ? "" : " (Arsip)"}</option>`).join("")}`;
    attendanceSelect.innerHTML = `<option value="">Pilih ekskul</option>${active.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}`;
    recapSelect.innerHTML = options;
    attendanceSelect.value = active.some((item) => item.id === previousAttendance && canRecordAttendance(item)) ? previousAttendance : "";
    recapSelect.value = sorted.some((item) => item.id === previousRecap) ? previousRecap : "";
    const previousClass = attendanceClassSelect.value;
    const classOptions = [...classes].sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true, sensitivity: "base" }));
    attendanceClassSelect.innerHTML = `<option value="">Semua Kelas</option>${classOptions.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}`;
    attendanceClassSelect.value = classOptions.some((item) => item.id === previousClass) ? previousClass : "";
  }

  function renderActivities() {
    const active = extracurriculars.filter((item) => item.isActive).sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    if (!active.length) {
      cardsElement.innerHTML = '<p class="master-empty">Belum ada ekstrakurikuler. Tambahkan kegiatan pertama.</p>';
      memberPanel.hidden = true;
      return;
    }
    cardsElement.innerHTML = active.map((item) => `<article class="ekskul-card ${item.id === selectedExtracurricularId ? "is-selected" : ""}"><button class="ekskul-card-main" type="button" data-ekskul-select="${escapeHtml(item.id)}"><span class="ekskul-card-mark" aria-hidden="true">✦</span><span class="ekskul-card-copy"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.description || "Kegiatan ekstrakurikuler")}</small><small>Pembina: ${escapeHtml(coachNamesLabel(item))} · ${item.memberIds.length} anggota</small></span></button><div class="ekskul-card-actions">${canManage(item) ? `<button type="button" data-ekskul-edit="${escapeHtml(item.id)}">Edit</button><button type="button" data-ekskul-delete="${escapeHtml(item.id)}">Hapus</button>` : '<span class="master-count">Lihat</span>'}</div></article>`).join("");
    if (selectedExtracurricularId && active.some((item) => item.id === selectedExtracurricularId)) renderMemberPanel();
    else memberPanel.hidden = true;
  }

  function renderMemberPanel() {
    const activity = currentActivity();
    if (!activity) {
      memberPanel.hidden = true;
      return;
    }
    const managed = canManage(activity);
    const classOptions = [...classes].sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true, sensitivity: "base" }));
    memberPanel.hidden = false;
    memberPanel.innerHTML = `
      <div class="ekskul-member-heading"><div><p class="page-eyebrow">ANGGOTA KEGIATAN</p><h2>${escapeHtml(activity.name)}</h2><p>${escapeHtml(activity.description || "")}</p></div>${managed ? `<button class="master-secondary-button" type="button" data-ekskul-members-toggle>${memberEditOpen ? "Tutup Daftar Siswa" : "+ Tambah Anggota"}</button>` : ""}</div>
      <div class="ekskul-member-view-filters">
        <label class="master-search"><span class="sr-only">Cari nama atau NISN anggota</span><input id="ekskulMemberViewSearch" type="search" placeholder="Cari nama atau NISN..."></label>
        <label class="master-filter"><span>Kelas</span><select id="ekskulMemberViewClass"><option value="">Semua Kelas</option>${classOptions.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}</select></label>
        <span id="ekskulMemberViewCount" class="master-count" aria-live="polite"></span>
      </div>
      <div id="ekskulMemberList" class="ekskul-member-list"></div>
      ${managed && memberEditOpen ? `<div class="ekskul-member-editor"><div class="ekskul-member-filters"><label class="master-search"><span class="sr-only">Cari nama atau NISN</span><input id="ekskulMemberSearch" type="search" placeholder="Cari nama atau NISN..."></label><label class="master-filter"><span>Kelas</span><select id="ekskulMemberClass"><option value="">Semua Kelas</option>${classOptions.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}</select></label></div><div class="ekskul-member-filters"><label><input id="ekskulMemberSelectVisible" type="checkbox"> Pilih semua siswa yang tampil</label><span id="ekskulMemberSelectedCount" class="master-count" aria-live="polite">Terpilih: ${memberDraft.size} siswa</span></div><div id="ekskulMemberCandidates" class="ekskul-member-candidates"></div><button type="button" class="master-primary-button" data-ekskul-save-members>Simpan Anggota</button></div>` : ""}
    `;
    renderMemberList();
    renderMemberCandidates();
  }

  function renderMemberList() {
    const activity = currentActivity();
    const list = root.querySelector("#ekskulMemberList");
    if (!activity || !list) return;
    const members = students.filter((student) => activity.memberIds.includes(student.id))
      .sort((a, b) => studentClassName(a).localeCompare(studentClassName(b), "id", { numeric: true, sensitivity: "base" })
        || a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    const search = root.querySelector("#ekskulMemberViewSearch")?.value.trim().toLocaleLowerCase("id") || "";
    const classId = root.querySelector("#ekskulMemberViewClass")?.value || "";
    const visible = members.filter((student) => (!search || `${student.name} ${student.nisn}`.toLocaleLowerCase("id").includes(search)) && (!classId || student.classId === classId));
    root.querySelector("#ekskulMemberViewCount").textContent = `Menampilkan ${visible.length} dari ${activity.memberIds.length} anggota`;
    list.innerHTML = visible.length ? visible.map((student) => `<div class="ekskul-member-row"><span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.nisn ? `NISN ${student.nisn}` : "NISN tidak tersedia")}</small></span><span>Kelas ${escapeHtml(studentClassName(student))}</span>${canManage(activity) ? `<button type="button" data-ekskul-remove-member="${escapeHtml(student.id)}" aria-label="Hapus ${escapeHtml(student.name)} dari anggota">Keluarkan</button>` : ""}</div>`).join("") : `<p class="master-empty">${members.length ? "Tidak ada anggota yang cocok dengan filter." : "Belum ada anggota."}</p>`;
  }

  function renderMemberCandidates() {
    const candidateList = root.querySelector("#ekskulMemberCandidates");
    if (!candidateList || !memberEditOpen) return;
    const selected = memberDraft;
    const filtered = filteredMemberCandidates();
    candidateList.innerHTML = filtered.length
      ? `<table class="ekskul-candidate-table"><thead><tr><th scope="col">Checkbox</th><th scope="col">Nama Siswa</th><th scope="col">NISN</th><th scope="col">Kelas</th></tr></thead><tbody>${filtered.map((student) => `<tr><td class="ekskul-candidate-check"><input type="checkbox" value="${escapeHtml(student.id)}" aria-label="Pilih ${escapeHtml(student.name)}" ${selected.has(student.id) ? "checked" : ""}></td><td><strong>${escapeHtml(student.name)}</strong></td><td>${escapeHtml(student.nisn || "-")}</td><td>${escapeHtml(studentClassName(student))}</td></tr>`).join("")}</tbody></table>`
      : '<p class="master-empty">Tidak ada siswa yang cocok.</p>';
    updateMemberSelectionSummary(filtered);
  }

  function filteredMemberCandidates() {
    const search = root.querySelector("#ekskulMemberSearch")?.value.trim().toLocaleLowerCase("id") || "";
    const classId = root.querySelector("#ekskulMemberClass")?.value || "";
    return sortedStudents()
      .filter((student) => (!search || `${student.name} ${student.nisn}`.toLocaleLowerCase("id").includes(search)) && (!classId || student.classId === classId))
      .sort((a, b) => studentClassName(a).localeCompare(studentClassName(b), "id", { numeric: true, sensitivity: "base" })
        || a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
  }

  function updateMemberSelectionSummary(visible = filteredMemberCandidates()) {
    const counter = root.querySelector("#ekskulMemberSelectedCount");
    const selectVisible = root.querySelector("#ekskulMemberSelectVisible");
    if (counter) counter.textContent = `Terpilih: ${students.filter((student) => memberDraft.has(student.id)).length} siswa`;
    if (selectVisible) {
      const visibleSelected = visible.filter((student) => memberDraft.has(student.id)).length;
      selectVisible.checked = visible.length > 0 && visibleSelected === visible.length;
      selectVisible.indeterminate = visibleSelected > 0 && visibleSelected < visible.length;
    }
  }

  async function loadBaseData() {
    setStatus("Memuat data ekstrakurikuler...");
    try {
      const requests = [
        getDocs(collection(db, "extracurriculars")),
        getDocs(collection(db, "students")),
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "teachers")),
        getDoc(doc(db, "settings", "academic")),
        getDoc(doc(db, "settings", "school")),
        getDoc(doc(db, "settings", "system"))
      ];
      if (canManageAll) {
        requests.push(isAdmin
          ? getDocs(collection(db, "users"))
          : Promise.all(GURU_EKSKUL_ROLE_VALUES.flatMap((value) => [
            getDocs(query(collection(db, "users"), where("role", "==", value))),
            getDocs(query(collection(db, "users"), where("roles", "array-contains", value)))
          ])));
      }
      const results = await Promise.all(requests);
      const [activitySnapshot, studentSnapshot, classSnapshot, teacherSnapshot, academicSnapshot, schoolSnapshot, systemSnapshot, userSnapshot] = results;
      extracurriculars = activitySnapshot.docs.map((snapshot) => {
        const data = snapshot.data();
        const coachUids = Array.isArray(data.coachUids) ? data.coachUids.filter(Boolean) : data.coachUid ? [data.coachUid] : [];
        const coachNames = Array.isArray(data.coachNames) ? data.coachNames : data.coachName ? [data.coachName] : [];
        return {
          id: snapshot.id,
          name: data.name || snapshot.id,
          description: data.description || "",
          coachUids: [...new Set(coachUids)],
          coachNames,
          coachUid: data.coachUid || coachUids[0] || "",
          coachName: data.coachName || coachNames[0] || "",
          memberIds: Array.isArray(data.memberIds) ? data.memberIds : [],
          isActive: data.isActive !== false,
          createdByUid: data.createdByUid || "",
          createdByName: data.createdByName || "",
          createdAt: data.createdAt || null
        };
      });
      students = studentSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data(), name: snapshot.data().name || snapshot.id, nisn: snapshot.data().nisn || "", classId: snapshot.data().classId || "", className: snapshot.data().className || "", status: snapshot.data().status || "Aktif" })).filter((student) => student.status === "Aktif");
      classes = classSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id, status: snapshot.data().status || "Aktif" })).filter((item) => item.status === "Aktif");
      coachNames = new Map();
      const teacherList = teacherSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id, uid: snapshot.data().uid || "", teacherId: snapshot.id, isActive: snapshot.data().status !== "Nonaktif" }));
      teachersToMap(teacherList, coachNames);
      coaches = [];
      if (canManageAll && userSnapshot) {
        const userDocuments = Array.isArray(userSnapshot) ? userSnapshot.flatMap((snapshot) => snapshot.docs) : userSnapshot.docs;
        const seenCoachUids = new Set();
        userDocuments.forEach((snapshot) => {
          const data = snapshot.data();
          const assignedRoles = [data.role, ...(Array.isArray(data.roles) ? data.roles : [])];
          const roleIsGuruEkskul = assignedRoles.some((value) => normalizedRole(value) === "guruekskul");
          if (data.isActive !== true || !roleIsGuruEkskul || seenCoachUids.has(snapshot.id)) return;
          const teacher = teacherList.find((item) => item.id === data.teacherId || item.uid === snapshot.id);
          const uid = String(data.uid || snapshot.id);
          const name = data.displayName || data.name || teacher?.name || uid;
          seenCoachUids.add(snapshot.id);
          coachNames.set(snapshot.id, name);
          coachNames.set(uid, name);
          coaches.push({ id: data.teacherId || teacher?.id || snapshot.id, uid: snapshot.id, name, teacherId: data.teacherId || teacher?.id || "", isActive: true });
        });
      }
      if (profile.uid) coachNames.set(profile.uid, profile.displayName || profile.name || coachNames.get(profile.uid) || profile.uid);
      const academicData = academicSnapshot.exists() ? academicSnapshot.data() : {};
      academicYear = academicData.academicYear || "";
      academicSemester = academicData.semester || "";
      const schoolData = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      schoolName = schoolData.name || schoolName;
      schoolAddress = schoolData.address || "";
      schoolLogoUrl = schoolData.schoolLogoDataUrl || "./assets/logo-sekolah.png";
      const systemData = systemSnapshot.exists() ? systemSnapshot.data() : {};
      appName = typeof systemData.appName === "string" && systemData.appName.trim() ? systemData.appName.trim() : "WONG MIT";
      selectedExtracurricularId = extracurriculars.some((item) => item.id === selectedExtracurricularId && item.isActive) ? selectedExtracurricularId : "";
      renderActivities();
      fillActivitySelects();
      if (attendanceSelect.value) await loadAttendanceSession();
      setStatus("");
    } catch (error) {
      cardsElement.innerHTML = '<p class="master-empty">Data ekstrakurikuler gagal dimuat. Periksa koneksi dan akses Firestore.</p>';
      setStatus(error.message || "Data ekstrakurikuler gagal dimuat.", true);
      console.error(error);
    }
  }

  function teachersToMap(items, map) {
    items.forEach((teacher) => {
      map.set(teacher.id, teacher.name);
      if (teacher.uid) map.set(teacher.uid, teacher.name);
    });
  }

  function openDialog(activity = null) {
    if (activity ? !canManage(activity) : !canManageAll) return;
    editingExtracurricularId = activity?.id || "";
    root.querySelector("#ekskulDialogTitle").textContent = activity ? "Edit Ekskul" : "Tambah Ekskul";
    nameInput.value = activity?.name || "";
    descriptionInput.value = activity?.description || "";
    root.querySelector("#ekskulFormStatus").textContent = "";
    coachField.hidden = !canManageAll;
    if (canManageAll) {
      const assignedUids = new Set(coachUidsFor(activity));
      const available = coaches.filter((coach) => coach.uid && coach.isActive);
      coachOptions.innerHTML = available.length
        ? available.map((coach) => `<label class="ekskul-coach-option"><input type="checkbox" data-ekskul-coach value="${escapeHtml(coach.uid)}" ${assignedUids.has(coach.uid) ? "checked" : ""}><span>${escapeHtml(coach.name)}</span></label>`).join("")
        : "";
      coachEmptyNotice.hidden = available.length > 0;
    }
    dialog.showModal();
  }

  async function saveExtracurricular(event) {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    const existing = extracurriculars.find((item) => item.id === editingExtracurricularId);
    if (existing && !canManage(existing)) return;
    if (existing ? !canManage(existing) : !canManageAll) return;
    const assignedCoaches = canManageAll
      ? [...coachOptions.querySelectorAll("[data-ekskul-coach]:checked")].map((input) => coaches.find((coach) => coach.uid === input.value)).filter(Boolean)
      : coachUidsFor(existing).map((uid, index) => ({ uid, name: coachNameFor(uid, existing?.coachNames?.[index] || existing?.coachName || "Pembina") }));
    if (!assignedCoaches.length) {
      const formStatus = root.querySelector("#ekskulFormStatus");
      formStatus.textContent = "Pilih minimal satu pembina dengan peran Guru Ekskul.";
      formStatus.classList.add("is-error");
      coachOptions.querySelector("input")?.focus();
      return;
    }
    const coachUids = [...new Set(assignedCoaches.map((coach) => coach.uid))];
    const selectedCoachNames = coachUids.map((uid, index) => assignedCoaches.find((coach) => coach.uid === uid)?.name || coachNameFor(uid, existing?.coachNames?.[index] || "Pembina"));
    const coachUid = coachUids[0];
    const coachName = selectedCoachNames[0];
    const payload = {
      name,
      description: descriptionInput.value.trim(),
      coachUids,
      coachNames: selectedCoachNames,
      coachUid,
      coachName,
      memberIds: existing?.memberIds || [],
      isActive: true,
      createdByUid: existing?.createdByUid || profile.uid || "",
      createdByName: existing?.createdByName || profile.displayName || "",
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    const saveButton = root.querySelector("#ekskulSave");
    saveButton.disabled = true;
    saveButton.textContent = "Menyimpan...";
    try {
      if (existing) await setDoc(doc(db, "extracurriculars", existing.id), payload, { merge: true });
      else {
        const newRef = doc(collection(db, "extracurriculars"));
        await setDoc(newRef, payload);
        selectedExtracurricularId = newRef.id;
      }
      dialog.close();
      await loadBaseData();
      setStatus("Data ekstrakurikuler berhasil disimpan.");
    } catch (error) {
      root.querySelector("#ekskulFormStatus").textContent = error.message || "Data ekskul gagal disimpan.";
      root.querySelector("#ekskulFormStatus").classList.add("is-error");
      console.error(error);
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Simpan Ekskul";
    }
  }

  async function deleteExtracurricularPermanently(id) {
    const activity = extracurriculars.find((item) => item.id === id);
    if (!activity || !canManage(activity)) return;
    if (!window.confirm(`Hapus permanen ekskul “${activity.name}” beserta seluruh sesi absensinya? Tindakan ini tidak dapat dibatalkan.`)) return;
    try {
      const attendanceSnapshot = await getDocs(query(
        collection(db, "extracurricularAttendance"),
        where("extracurricularId", "==", id)
      ));
      for (let offset = 0; offset < attendanceSnapshot.docs.length; offset += 400) {
        const batch = writeBatch(db);
        attendanceSnapshot.docs.slice(offset, offset + 400).forEach((session) => batch.delete(session.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, "extracurriculars", id));
      selectedExtracurricularId = "";
      await loadBaseData();
      setStatus(`Ekskul “${activity.name}” dan ${attendanceSnapshot.docs.length} sesi absensi terkait berhasil dihapus permanen.`);
    } catch (error) {
      setStatus(error.message || "Ekskul atau sesi absensinya gagal dihapus.", true);
      console.error(error);
    }
  }

  async function saveMembers() {
    const activity = currentActivity();
    if (!activity || !canManage(activity)) return;
    const memberIds = [...memberDraft];
    try {
      await updateDoc(doc(db, "extracurriculars", activity.id), { memberIds, updatedAt: serverTimestamp() });
      extracurriculars = extracurriculars.map((item) => item.id === activity.id ? { ...item, memberIds } : item);
      memberEditOpen = false;
      renderActivities();
      fillActivitySelects();
      setStatus(`${memberIds.length} anggota berhasil disimpan.`);
    } catch (error) {
      setStatus(error.message || "Anggota gagal disimpan.", true);
      console.error(error);
    }
  }

  async function removeMember(studentId) {
    const activity = currentActivity();
    if (!activity || !canManage(activity)) return;
    const memberIds = activity.memberIds.filter((id) => id !== studentId);
    try {
      await updateDoc(doc(db, "extracurriculars", activity.id), { memberIds, updatedAt: serverTimestamp() });
      extracurriculars = extracurriculars.map((item) => item.id === activity.id ? { ...item, memberIds } : item);
      renderActivities();
      fillActivitySelects();
      setStatus("Anggota berhasil dikeluarkan.");
    } catch (error) {
      setStatus(error.message || "Anggota gagal dikeluarkan.", true);
    }
  }

  function attendanceId(extracurricularId, date) {
    return `${date}__${extracurricularId}`;
  }

  function renderAttendance() {
    const activity = extracurriculars.find((item) => item.id === attendanceSelect.value);
    const showSubstituteToggle = Boolean(activity && isGuru && !canManage(activity));
    substituteModeWrap.hidden = !showSubstituteToggle;
    if (!showSubstituteToggle) substituteMode.checked = false;
    if (!activity) {
      attendanceList.innerHTML = '<p class="master-empty">Pilih ekskul dan tanggal untuk memuat anggota.</p>';
      attendanceInfo.hidden = true;
      presentAllButton.disabled = true;
      saveAttendanceButton.disabled = true;
      deleteAttendanceButton.hidden = true;
      return;
    }
    const allMembers = sortedStudents().filter((student) => activity.memberIds.includes(student.id));
    const selectedClassId = attendanceClassSelect.value;
    const selectedClassName = classes.find((item) => item.id === selectedClassId)?.name || "";
    const members = allMembers.filter((student) => !selectedClassId || student.classId === selectedClassId || studentClassName(student) === selectedClassName);
    const canEditSession = canRecordAttendance(activity) && (!existingSession || attendanceEditMode);
    if (!members.length) {
      attendanceList.innerHTML = selectedClassId ? '<p class="master-empty">Tidak ada anggota dari kelas ini pada ekskul tersebut.</p>' : '<p class="master-empty">Belum ada anggota pada ekskul ini.</p>';
    } else {
      attendanceList.innerHTML = members.map((student, index) => {
        const code = attendanceRecords.get(student.id) || "";
        return `<article class="ekskul-attendance-row" data-ekskul-student="${escapeHtml(student.id)}"><span class="ekskul-attendance-number">${index + 1}</span><span class="ekskul-attendance-person"><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.nisn ? `NISN ${student.nisn}` : "NISN -")} · Kelas ${escapeHtml(studentClassName(student))}</small></span><span class="ekskul-status-options" role="group" aria-label="Status ${escapeHtml(student.name)}">${STATUS_OPTIONS.map((option) => `<button type="button" class="ekskul-status-button ekskul-status--${option.code.toLowerCase()} ${code === option.code ? "is-selected" : ""}" data-ekskul-status="${option.code}" data-student="${escapeHtml(student.id)}" aria-pressed="${code === option.code}" ${canEditSession ? "" : "disabled"}>${option.code}</button>`).join("")}</span></article>`;
      }).join("");
    }
    presentAllButton.disabled = !canEditSession || members.length === 0;
    saveAttendanceButton.disabled = !canRecordAttendance(activity) || members.length === 0;
    saveAttendanceButton.textContent = existingSession && attendanceEditMode ? "Simpan Revisi Absen" : existingSession ? "Revisi Absen" : "Simpan Absen";
    deleteAttendanceButton.hidden = !existingSession || !canManage(activity);
    attendanceInfo.hidden = !existingSession;
    if (existingSession) {
      const by = displaySubmitter(existingSession);
      const savedAt = sessionDateTimeLabel(existingSession.updatedAt || existingSession.createdAt);
      attendanceInfo.textContent = existingSession.isSubstitute === true
        ? `Diabsen oleh Pembina Pengganti: ${by} (menggantikan ${coachNamesLabel(activity)}) • ${savedAt}`
        : `Sudah diabsen oleh: ${by} • ${savedAt}`;
    }
  }

  let attendanceEditMode = false;

  function displaySubmitter(session) {
    const submittedName = String(session.submittedByName || "").trim();
    const submittedUid = String(session.submittedByUid || "").trim();
    if (submittedName && submittedName !== submittedUid && !/^[A-Za-z0-9_-]{16,}$/.test(submittedName)) return submittedName;
    return coachNames.get(submittedUid)
      || coachNames.get(String(session.teacherId || ""))
      || coachNames.get(String(session.updatedBy || ""))
      || "Nama penginput tidak tersedia";
  }

  async function loadAttendanceSession() {
    const activityId = attendanceSelect.value;
    const date = attendanceDate.value;
    attendanceRecords = new Map();
    existingSession = null;
    attendanceEditMode = false;
    if (!activityId || !date) return renderAttendance();
    try {
      const snapshot = await getDoc(doc(db, "extracurricularAttendance", attendanceId(activityId, date)));
      if (snapshot.exists()) {
        existingSession = snapshot.data();
        const savedRecords = existingSession.records && typeof existingSession.records === "object" ? existingSession.records : {};
        attendanceRecords = new Map(Object.entries(savedRecords).map(([studentId, status]) => [studentId, STATUS_OPTIONS.some((item) => item.code === status) ? status : ""]));
      }
      renderAttendance();
    } catch (error) {
      setStatus(error.message || "Sesi absensi ekskul gagal dimuat.", true);
    }
  }

  async function saveAttendance() {
    const activity = extracurriculars.find((item) => item.id === attendanceSelect.value);
    const date = attendanceDate.value;
    if (!activity || !date || !canRecordAttendance(activity)) return setStatus("Pilih ekskul dan tanggal absensi.", true);
    const allMembers = sortedStudents().filter((student) => activity.memberIds.includes(student.id));
    const selectedClassId = attendanceClassSelect.value;
    const selectedClassName = classes.find((item) => item.id === selectedClassId)?.name || "";
    const members = allMembers.filter((student) => !selectedClassId || student.classId === selectedClassId || studentClassName(student) === selectedClassName);
    if (!members.length) return setStatus("Ekskul ini belum memiliki anggota.", true);
    const incomplete = members.find((student) => !attendanceRecords.get(student.id));
    if (incomplete) return setStatus(`Pilih status kehadiran untuk ${incomplete.name}.`, true);
    saveAttendanceButton.disabled = true;
    saveAttendanceButton.textContent = "Menyimpan...";
    try {
      const id = attendanceId(activity.id, date);
      const isExisting = Boolean(existingSession);
      const records = Object.fromEntries([...attendanceRecords].filter(([, code]) => code));
      const payload = {
        extracurricularId: activity.id,
        extracurricularName: activity.name,
        date,
        records,
        notes: "",
        submittedByUid: profile.uid || "",
        submittedByName: profile.displayName || profile.name || coachNameFor(profile.uid, "Penginput"),
        isSubstitute: Boolean(isGuru && !canManage(activity) && substituteMode.checked),
        createdAt: existingSession?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, "extracurricularAttendance", id), payload, { merge: true });
      attendanceEditMode = false;
      await loadAttendanceSession();
      setStatus(isExisting ? "Revisi absensi ekskul berhasil disimpan." : "Absensi ekskul berhasil disimpan.");
    } catch (error) {
      setStatus(error.message || "Absensi ekskul gagal disimpan.", true);
      console.error(error);
    } finally {
      saveAttendanceButton.disabled = false;
      renderAttendance();
    }
  }

  async function deleteAttendance() {
    const activity = extracurriculars.find((item) => item.id === attendanceSelect.value);
    if (!activity || !existingSession || !canManage(activity)) return;
    if (!window.confirm(`Hapus sesi absensi ${activity.name} tanggal ${dateLabel(attendanceDate.value)}?`)) return;
    deleteAttendanceButton.disabled = true;
    try {
      await deleteDoc(doc(db, "extracurricularAttendance", attendanceId(activity.id, attendanceDate.value)));
      await loadAttendanceSession();
      setStatus("Sesi absensi ekskul berhasil dihapus.");
    } catch (error) {
      setStatus(error.message || "Sesi absensi ekskul gagal dihapus.", true);
    } finally {
      deleteAttendanceButton.disabled = false;
    }
  }

  function setPeriodMode() {
    const isMonth = periodMode.value === "month";
    monthField.hidden = !isMonth;
    startField.hidden = isMonth;
    endField.hidden = isMonth;
  }

  function selectedRange() {
    if (periodMode.value === "month") return monthRange(monthInput.value);
    return startInput.value && endInput.value && startInput.value <= endInput.value
      ? { start: startInput.value, end: endInput.value }
      : null;
  }

  async function loadRecap() {
    const activity = extracurriculars.find((item) => item.id === recapSelect.value);
    const range = selectedRange();
    if (!activity || !range) return setRecapStatus("Pilih ekskul dan periode yang valid.", true);
    const button = root.querySelector("#ekskulLoadRecap");
    button.disabled = true;
    button.textContent = "Memuat...";
    setRecapStatus("Menghitung rekap kehadiran...");
    try {
      const snapshots = await getDocs(query(collection(db, "extracurricularAttendance"), where("date", ">=", range.start), where("date", "<=", range.end)));
      const sessions = snapshots.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() })).filter((session) => session.extracurricularId === activity.id);
      const totals = new Map(activity.memberIds.map((studentId) => [studentId, { H: 0, S: 0, I: 0, A: 0 }]));
      sessions.forEach((session) => {
        Object.entries(session.records || {}).forEach(([studentId, status]) => {
          if (!totals.has(studentId)) totals.set(studentId, { H: 0, S: 0, I: 0, A: 0 });
          if (Object.hasOwn(totals.get(studentId), status)) totals.get(studentId)[status] += 1;
        });
      });
      const studentMap = new Map(students.map((student) => [student.id, student]));
      recapRows = [...totals.entries()].map(([studentId, count]) => {
        const student = studentMap.get(studentId) || { id: studentId, nisn: "", name: studentId, className: "-" };
        const recorded = count.H + count.S + count.I + count.A;
        return { id: studentId, nisn: student.nisn, name: student.name, className: studentClassName(student), ...count, percentage: recorded ? Math.round(count.H / recorded * 1000) / 10 : 0 };
      }).sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
      recapRange = range;
      recapBody.innerHTML = recapRows.length ? recapRows.map((row, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(row.nisn || "-")}</td><td><strong>${escapeHtml(row.name)}</strong></td><td>${escapeHtml(row.className)}</td><td>${row.H}</td><td>${row.S}</td><td>${row.I}</td><td>${row.A}</td><td>${row.percentage}%</td></tr>`).join("") : '<tr><td colspan="9" class="master-empty">Tidak ada anggota pada ekskul ini.</td></tr>';
      exportExcelButton.disabled = recapRows.length === 0;
      exportPdfButton.disabled = recapRows.length === 0;
      setRecapStatus(`Rekap ${activity.name}: ${sessions.length} sesi · ${dateLabel(range.start)} – ${dateLabel(range.end)}.`);
    } catch (error) {
      setRecapStatus(error.message || "Rekap ekskul gagal dimuat.", true);
      console.error(error);
    } finally {
      button.disabled = false;
      button.textContent = "Tampilkan Rekap";
    }
  }

  function exportMeta(activity) {
    const exportedAt = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date()) + " WIB";
    return {
      activity,
      coach: coachNamesLabel(activity),
      period: recapRange ? `${dateLabel(recapRange.start)} – ${dateLabel(recapRange.end)}` : "-",
      exportedAt
    };
  }

  async function exportExcel() {
    const activity = extracurriculars.find((item) => item.id === recapSelect.value);
    if (!activity || !recapRows.length || !window.ExcelJS) return setRecapStatus("ExcelJS belum tersedia atau data rekap kosong.", true);
    exportExcelButton.disabled = true;
    try {
      const workbook = new window.ExcelJS.Workbook();
      workbook.creator = appName;
      const sheet = workbook.addWorksheet("Rekap Ekskul", { views: [{ showGridLines: false }] });
      const headers = ["No", "NISN", "Nama Siswa", "Kelas", "Hadir", "Sakit", "Izin", "Alpa", "Kehadiran %"];
      const meta = exportMeta(activity);
      sheet.mergeCells("A1:B3");
      sheet.mergeCells("C1:I1"); sheet.mergeCells("C2:I2"); sheet.mergeCells("C3:I3"); sheet.mergeCells("A4:I4");
      sheet.getCell("C1").value = "REKAP ABSENSI EKSTRAKURIKULER";
      sheet.getCell("C2").value = schoolName;
      sheet.getCell("C3").value = `SEMESTER ${semesterValueForExport(academicSemester)} TAHUN AJARAN ${(academicYear || "-").toLocaleUpperCase("id")}`;
      sheet.getCell("A4").value = schoolAddress || "-";
      [14, 12, 10, 9].forEach((size, index) => {
        const cell = index === 3 ? sheet.getCell("A4") : sheet.getCell(index + 1, 3);
        cell.font = { name: "Cambria", size, bold: true, color: { argb: "FF1E3A5F" } };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        sheet.getRow(index + 1).height = index === 1 ? 22 : 25;
      });
      sheet.getCell("A4").alignment = { horizontal: "center", vertical: "middle" };
      sheet.getRow(4).height = 13;
      for (let column = 1; column <= headers.length; column += 1) {
        sheet.getCell(4, column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D2B0" } };
      }
      sheet.getRow(5).height = 8;
      const logo = await getLogoBase64(schoolLogoUrl) || await getLogoBase64();
      const metadata = [
        ["Ekskul", activity.name, "Periode", meta.period],
        ["Pembina", meta.coach, "Tanggal Export", meta.exportedAt]
      ];
      metadata.forEach((values, index) => {
        const row = 6 + index;
        sheet.mergeCells(`A${row}:B${row}`); sheet.mergeCells(`C${row}:D${row}`); sheet.mergeCells(`F${row}:I${row}`);
        sheet.getCell(`A${row}`).value = values[0]; sheet.getCell(`A${row}`).font = { name: "Cambria", bold: true };
        sheet.getCell(`C${row}`).value = `: ${values[1]}`;
        sheet.getCell(`E${row}`).value = values[2]; sheet.getCell(`E${row}`).font = { name: "Cambria", bold: true };
        sheet.getCell(`F${row}`).value = `: ${values[3]}`;
        ["A", "C", "E", "F"].forEach((column) => { sheet.getCell(`${column}${row}`).alignment = { vertical: "middle", shrinkToFit: true }; });
        sheet.getRow(row).height = 20;
      });
      sheet.mergeCells("A8:I8");
      sheet.getCell("A8").value = `Diekspor oleh : ${profile.displayName || "-"}`;
      sheet.getCell("A8").font = { name: "Cambria", size: 10, italic: true };
      sheet.getCell("A8").alignment = { vertical: "middle", horizontal: "right" };
      headers.forEach((header, index) => {
        const cell = sheet.getCell(9, index + 1);
        cell.value = header;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
        cell.font = { name: "Cambria", bold: true, color: { argb: "FFFFFFFF" } };
        cell.alignment = { horizontal: "center", vertical: "middle" };
      });
      sheet.getRow(9).height = 22;
      recapRows.forEach((row, index) => {
        const values = [index + 1, row.nisn || "-", row.name, row.className, row.H, row.S, row.I, row.A, `${row.percentage}%`];
        values.forEach((value, columnIndex) => {
          const cell = sheet.getCell(index + 10, columnIndex + 1);
          cell.value = value;
          cell.font = { name: "Cambria", color: { argb: "FF0F2942" } };
          cell.alignment = { vertical: "middle", horizontal: columnIndex === 0 || columnIndex > 3 ? "center" : "left", shrinkToFit: true };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFEEF3FA" : "FFFFFFFF" } };
          cell.border = { top: { style: "thin", color: { argb: "FF94A3B8" } }, left: { style: "thin", color: { argb: "FF94A3B8" } }, bottom: { style: "thin", color: { argb: "FF94A3B8" } }, right: { style: "thin", color: { argb: "FF94A3B8" } } };
          if (columnIndex === 1) cell.numFmt = "@";
        });
        sheet.getRow(index + 10).height = 18;
      });
      headers.forEach((_, index) => {
        sheet.getCell(9, index + 1).border = { top: { style: "thin", color: { argb: "FF94A3B8" } }, left: { style: "thin", color: { argb: "FF94A3B8" } }, bottom: { style: "thin", color: { argb: "FF94A3B8" } }, right: { style: "thin", color: { argb: "FF94A3B8" } } };
      });
      for (let row = 10; row < 10 + recapRows.length; row += 1) {
        for (let column = 1; column <= headers.length; column += 1) {
          sheet.getCell(row, column).border = { top: { style: "thin", color: { argb: "FF94A3B8" } }, left: { style: "thin", color: { argb: "FF94A3B8" } }, bottom: { style: "thin", color: { argb: "FF94A3B8" } }, right: { style: "thin", color: { argb: "FF94A3B8" } } };
        }
      }
      const widths = [6, 18, 30, 16, 11, 11, 11, 11, 16];
      sheet.columns.forEach((column, index) => { column.width = widths[index]; });
      if (logo) {
        const imageId = workbook.addImage({ base64: `data:image/${logo.extension};base64,${logo.base64}`, extension: logo.extension });
        sheet.addImage(imageId, centeredHeaderLogoPlacement(sheet));
      }
      sheet.autoFilter = { from: { row: 9, column: 1 }, to: { row: 9, column: headers.length } };
      sheet.views = [{ state: "frozen", ySplit: 9 }];
      sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
      sheet.eachRow((row) => row.eachCell((cell) => { cell.font = { ...(cell.font || {}), name: "Cambria" }; }));
      const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `REKAP_EKSKUL_${localDateString()}.xlsx`);
      setRecapStatus("Export Excel berhasil dibuat.");
    } catch (error) {
      setRecapStatus(error.message || "Export Excel gagal dibuat.", true);
      console.error(error);
    } finally {
      exportExcelButton.disabled = false;
    }
  }

  async function exportPdf() {
    const activity = extracurriculars.find((item) => item.id === recapSelect.value);
    if (!activity || !recapRows.length) return;
    exportPdfButton.disabled = true;
    try {
      const meta = exportMeta(activity);
      printArea.innerHTML = `<header class="print-letterhead"><div class="print-letterhead-top"><img src="${escapeHtml(new URL(schoolLogoUrl, document.baseURI).href)}" alt="Logo madrasah"><div class="print-letterhead-content"><h1>REKAP ABSENSI EKSTRAKURIKULER</h1><h2>${escapeHtml(schoolName)}</h2><p class="print-academic-line">SEMESTER ${escapeHtml(semesterValueForExport(academicSemester))} TAHUN AJARAN ${escapeHtml((academicYear || "-").toLocaleUpperCase("id"))}</p></div></div><p class="print-school-address">${escapeHtml(schoolAddress || "-")}</p></header><div class="print-export-meta"><span><strong>Ekskul :</strong> ${escapeHtml(activity.name)}</span><span><strong>Periode :</strong> ${escapeHtml(meta.period)}</span><span><strong>Pembina :</strong> ${escapeHtml(meta.coach)}</span><span><strong>Tanggal Export :</strong> ${escapeHtml(meta.exportedAt)}</span></div><p class="rekap-exported-by">Diekspor oleh : ${escapeHtml(profile.displayName || "-")}</p><table><thead><tr><th>No</th><th>NISN</th><th>Nama Siswa</th><th>Kelas</th><th>Hadir</th><th>Sakit</th><th>Izin</th><th>Alpa</th><th>Kehadiran</th></tr></thead><tbody>${recapRows.map((row, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(row.nisn || "-")}</td><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.className)}</td><td>${row.H}</td><td>${row.S}</td><td>${row.I}</td><td>${row.A}</td><td>${row.percentage}%</td></tr>`).join("")}</tbody></table>`;
      const logo = printArea.querySelector("img");
      if (logo && !logo.complete) await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
      if (logo?.complete && logo.naturalWidth === 0) logo.src = new URL("./assets/logo-sekolah.png", document.baseURI).href;
      if (logo && !logo.complete) await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
      printWithDocumentLabel(`REKAP ABSENSI EKSTRAKURIKULER · ${schoolName} · SEMESTER ${semesterValueForExport(academicSemester)} ${academicYear || "-"}`);
      setRecapStatus("PDF siap dicetak atau disimpan.");
    } catch (error) {
      setRecapStatus(error.message || "PDF gagal disiapkan.", true);
      console.error(error);
    } finally {
      exportPdfButton.disabled = false;
    }
  }

  function setTab(tab) {
    activeTab = tab;
    root.querySelectorAll("[data-ekskul-tab]").forEach((button) => {
      const selected = button.dataset.ekskulTab === tab;
      button.setAttribute("aria-selected", String(selected));
      root.querySelector(`#ekskulPanel${button.dataset.ekskulTab[0].toUpperCase()}${button.dataset.ekskulTab.slice(1)}`).hidden = !selected;
    });
  }

  root.addEventListener("click", async (event) => {
    const tab = event.target.closest("[data-ekskul-tab]");
    if (tab) return setTab(tab.dataset.ekskulTab);
    const selectButton = event.target.closest("[data-ekskul-select]");
    if (selectButton) {
      selectedExtracurricularId = selectButton.dataset.ekskulSelect;
      memberEditOpen = false;
      renderActivities();
      return;
    }
    const editButton = event.target.closest("[data-ekskul-edit]");
    if (editButton) return openDialog(extracurriculars.find((item) => item.id === editButton.dataset.ekskulEdit));
    const deleteButton = event.target.closest("[data-ekskul-delete]");
    if (deleteButton) return deleteExtracurricularPermanently(deleteButton.dataset.ekskulDelete);
    if (event.target.closest("[data-ekskul-members-toggle]")) {
      memberEditOpen = !memberEditOpen;
      if (memberEditOpen) memberDraft = new Set(currentActivity()?.memberIds || []);
      renderMemberPanel();
      return;
    }
    if (event.target.closest("[data-ekskul-save-members]")) return saveMembers();
    const remove = event.target.closest("[data-ekskul-remove-member]");
    if (remove) return removeMember(remove.dataset.ekskulRemoveMember);
    const status = event.target.closest("[data-ekskul-status]");
    if (status) {
      if (status.disabled) return;
      attendanceRecords.set(status.dataset.student, status.dataset.ekskulStatus);
      attendanceList.querySelectorAll(`[data-student="${CSS.escape(status.dataset.student)}"]`).forEach((button) => {
        const selected = button === status;
        button.classList.toggle("is-selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      return;
    }
  });

  root.addEventListener("input", (event) => {
    if (event.target.id === "ekskulMemberSearch") renderMemberCandidates();
    if (event.target.id === "ekskulMemberViewSearch") renderMemberList();
    if (event.target.matches("#ekskulMemberCandidates input[type=checkbox]")) {
      if (event.target.checked) memberDraft.add(event.target.value);
      else memberDraft.delete(event.target.value);
      updateMemberSelectionSummary();
    }
  });
  root.addEventListener("change", (event) => {
    if (event.target.id === "ekskulMemberClass") renderMemberCandidates();
    if (event.target.id === "ekskulMemberViewClass") renderMemberList();
    if (event.target.id === "ekskulMemberSelectVisible") {
      filteredMemberCandidates().forEach((student) => {
        if (event.target.checked) memberDraft.add(student.id);
        else memberDraft.delete(student.id);
      });
      renderMemberCandidates();
    }
    if (event.target.matches("#ekskulMemberCandidates input[type=checkbox]")) {
      if (event.target.checked) memberDraft.add(event.target.value);
      else memberDraft.delete(event.target.value);
      updateMemberSelectionSummary();
    }
  });
  root.querySelector("#ekskulAddButton").addEventListener("click", () => openDialog());
  root.querySelector("#ekskulDialogClose").addEventListener("click", () => dialog.close());
  root.querySelector("#ekskulCancel").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", saveExtracurricular);
  attendanceDate.value = localDateString();
  monthInput.value = localDateString().slice(0, 7);
  startInput.value = `${monthInput.value}-01`;
  endInput.value = monthRange(monthInput.value).end;
  attendanceSelect.addEventListener("change", () => {
    attendanceEditMode = false;
    loadAttendanceSession();
  });
  attendanceClassSelect.addEventListener("change", renderAttendance);
  substituteMode.addEventListener("change", renderAttendance);
  attendanceDate.addEventListener("change", loadAttendanceSession);
  presentAllButton.addEventListener("click", () => {
    const activity = extracurriculars.find((item) => item.id === attendanceSelect.value);
    if (!activity) return;
    const selectedClassId = attendanceClassSelect.value;
    const selectedClassName = classes.find((item) => item.id === selectedClassId)?.name || "";
    sortedStudents().filter((student) => activity.memberIds.includes(student.id)
      && (!selectedClassId || student.classId === selectedClassId || studentClassName(student) === selectedClassName))
      .forEach((student) => attendanceRecords.set(student.id, "H"));
    renderAttendance();
  });
  saveAttendanceButton.addEventListener("click", () => {
    const activity = extracurriculars.find((item) => item.id === attendanceSelect.value);
    if (!canRecordAttendance(activity)) return;
    if (existingSession && !attendanceEditMode) {
      attendanceEditMode = true;
      presentAllButton.disabled = false;
      saveAttendanceButton.disabled = false;
      renderAttendance();
      return;
    }
    saveAttendance();
  });
  deleteAttendanceButton.addEventListener("click", deleteAttendance);
  function invalidateRecap() {
    recapRows = [];
    exportExcelButton.disabled = true;
    exportPdfButton.disabled = true;
  }
  recapSelect.addEventListener("change", invalidateRecap);
  periodMode.addEventListener("change", () => { setPeriodMode(); invalidateRecap(); });
  monthInput.addEventListener("change", () => {
    const range = monthRange(monthInput.value);
    if (range) { startInput.value = range.start; endInput.value = range.end; }
    invalidateRecap();
  });
  startInput.addEventListener("change", invalidateRecap);
  endInput.addEventListener("change", invalidateRecap);
  root.querySelector("#ekskulLoadRecap").addEventListener("click", loadRecap);
  exportExcelButton.addEventListener("click", exportExcel);
  exportPdfButton.addEventListener("click", exportPdf);
  setPeriodMode();
  loadBaseData();
}
