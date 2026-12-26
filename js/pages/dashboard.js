import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { roleLabels } from "../role-label.js";

let dashboardHomeworkTimer = null;
let dashboardQuickAccessState = null;
const DASHBOARD_MASTER_CACHE_TTL_MS = 5 * 60 * 1000;
let dashboardMasterDataCache = null;
let dashboardMasterDataPromise = null;

document.addEventListener("click", (event) => {
  const state = dashboardQuickAccessState;
  if (state && !state.root.contains(event.target)) state.close();
});

document.addEventListener("keydown", (event) => {
  const state = dashboardQuickAccessState;
  if (event.key !== "Escape" || !state || state.menu.hidden) return;
  state.close();
  state.toggle.focus();
});

function repositionDashboardQuickAccess() {
  const state = dashboardQuickAccessState;
  if (state && !state.menu.hidden) state.position();
}

window.addEventListener("resize", repositionDashboardQuickAccess);
window.addEventListener("scroll", repositionDashboardQuickAccess, true);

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

function loadDashboardMasterData() {
  const now = Date.now();
  const cacheAge = dashboardMasterDataCache ? now - dashboardMasterDataCache.loadedAt : Infinity;
  if (dashboardMasterDataCache && cacheAge >= 0 && cacheAge < DASHBOARD_MASTER_CACHE_TTL_MS) {
    return Promise.resolve(dashboardMasterDataCache.data);
  }
  if (dashboardMasterDataPromise) return dashboardMasterDataPromise;

  dashboardMasterDataPromise = Promise.all([
    getDoc(doc(db, "settings", "academic")),
    getDocs(collection(db, "students")),
    getDocs(collection(db, "teachers")),
    getDocs(collection(db, "classes")),
    getDocs(collection(db, "subjects")),
    getDocs(collection(db, "teachingAssignments"))
  ]).then(([academicSnapshot, studentSnapshot, teacherSnapshot, classSnapshot, subjectSnapshot, assignmentSnapshot]) => {
    const data = { academicSnapshot, studentSnapshot, teacherSnapshot, classSnapshot, subjectSnapshot, assignmentSnapshot };
    dashboardMasterDataCache = { loadedAt: Date.now(), data };
    return data;
  }).finally(() => {
    dashboardMasterDataPromise = null;
  });
  return dashboardMasterDataPromise;
}

function hasHeadAccess(profile) {
  return [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])]
    .filter(Boolean)
    .map((role) => String(role).trim().toLowerCase().replace(/[ _-]+/g, ""))
    .some((role) => ["admin", "kepsek", "kepalasekolah"].includes(role));
}

function homeworkReminderWindow(dueDateValue, now = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dueDateValue ?? ""));
  if (!match) return null;
  const [, year, month, day] = match;
  const dueDate = new Date(Number(year), Number(month) - 1, Number(day), 12, 30, 0, 0);
  if (dueDate.getFullYear() !== Number(year) || dueDate.getMonth() !== Number(month) - 1 || dueDate.getDate() !== Number(day)) return null;
  const reminderStart = new Date(Number(year), Number(month) - 1, Number(day) - 1, 18, 0, 0, 0);
  return {
    dateLabel: new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(dueDate),
    timeLabel: localDateString(now) === String(dueDateValue) ? "Hari ini · s.d. 12:30" : "Besok",
    active: now >= reminderStart && now <= dueDate,
    nextTransition: now < reminderStart ? reminderStart : now <= dueDate ? new Date(dueDate.getTime() + 1) : null
  };
}

function greetingForHour(hour) {
  if (hour >= 4 && hour < 11) return "Selamat Pagi";
  if (hour >= 11 && hour < 15) return "Selamat Siang";
  if (hour >= 15 && hour < 18) return "Selamat Sore";
  return "Selamat Malam";
}

export function renderDashboard(profile) {
  const profileRoles = [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])]
    .map((role) => String(role ?? "").trim().toLowerCase());
  const isAdmin = profileRoles.includes("admin");
  const hasEkskulAccess = profileRoles.some((role) =>
    role === "admin" || role.includes("guru") || role === "wali kelas" || role === "kepala sekolah"
  );
  const displayName = escapeHtml(profile.displayName || "Guru");
  const roles = roleLabels(profile).map((role) => `<span class="dashboard-role-badge">${escapeHtml(role)}</span>`).join("");
  const photoDataUrl = typeof profile.photoDataUrl === "string"
    && profile.photoDataUrl.length <= 100000
    && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(profile.photoDataUrl)
    ? profile.photoDataUrl
    : "";
  const dashboardPhoto = photoDataUrl ? `<img src="${escapeHtml(photoDataUrl)}" alt="">` : "";
  return `
    <section class="dashboard-page" aria-labelledby="dashboardTitle">
      <div class="dashboard-heading">
        <div><p class="page-eyebrow">RUANG KERJA</p><h1 id="dashboardTitle" class="page-title">Dashboard</h1><p class="page-description">Ringkasan aktivitas dan akses cepat untuk mendukung kegiatan sekolah.</p></div>
        <div class="dashboard-academic"><span><small>Tahun Ajaran</small><strong id="dashboardAcademicYear">-</strong></span><span><small>Semester</small><strong id="dashboardSemester">-</strong></span></div>
      </div>

      <div class="dashboard-profile-card">
        <div class="dashboard-profile-photo-watermark"${photoDataUrl ? "" : " hidden"}>${dashboardPhoto}</div>
        <div class="dashboard-profile-identity">
          <div class="dashboard-profile-avatar"${photoDataUrl ? "" : " hidden"}>${dashboardPhoto}</div>
          <div class="dashboard-profile-copy">
            <p id="dashboardGreeting" class="dashboard-greeting">Selamat Datang</p>
            <h2>${displayName}</h2>
            <div class="dashboard-role-list">${roles || '<span class="dashboard-role-badge">Guru</span>'}</div>
            <div class="dashboard-profile-details">
              <span><small>Mengajar</small><strong id="dashboardTeachingClasses">Memuat...</strong></span>
              <span><small>Wali Kelas</small><strong id="dashboardHomeroomClasses">Memuat...</strong></span>
            </div>
          </div>
        </div>
        <div id="dashboardQuickAccess" class="dashboard-start-wrap">
          <button id="dashboardQuickAccessToggle" class="dashboard-start-button" type="button" aria-expanded="false" aria-controls="dashboardQuickAccessMenu">
            <svg class="dashboard-start-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/></svg>
            <strong>Akses Cepat</strong>
            <svg class="dashboard-start-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div id="dashboardQuickAccessMenu" class="dashboard-quick-access-menu" hidden>
            <a href="#absensi" data-page-link="absensi"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4"/><path d="M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/></svg><span>Absensi</span></a>
            <button type="button" data-homework-shortcut><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg><span>Buat PR</span></button>
            <a href="#rekap" data-page-link="rekap"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg><span>Rekap</span></a>
            ${hasEkskulAccess ? '<a href="#ekskul" data-page-link="ekskul"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v2a4 4 0 0 0 4 4"/><path d="M17 6h3v2a4 4 0 0 1-4 4"/></svg><span>Ekstrakurikuler</span></a>' : ""}
            <a href="#pustaka" data-page-link="pustaka"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v14"/><path d="M3 18V5a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v13"/><path d="M3 18a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v2H3z"/></svg><span>Pustaka Digital</span></a>
            ${isAdmin ? '<a href="#pengaturan" data-page-link="pengaturan"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.6 2.77-.08-.02a1.7 1.7 0 0 0-1.77.66l-.05.07h-3.2l-.04-.07a1.7 1.7 0 0 0-1.78-.66l-.08.02-1.6-2.77.06-.06A1.7 1.7 0 0 0 10 15l-.07-.04v-3.2L10 11.7a1.7 1.7 0 0 0-.34-1.88L9.6 9.76l1.6-2.77.08.02a1.7 1.7 0 0 0 1.77-.66l.05-.07h3.2l.04.07a1.7 1.7 0 0 0 1.78.66l.08-.02 1.6 2.77-.06.06A1.7 1.7 0 0 0 19.4 11l.07.04v3.2Z"/></svg><span>Pengaturan</span></a>' : ""}
          </div>
        </div>
      </div>

      <div class="dashboard-stat-grid">
        <article class="dashboard-stat-card"><span class="dashboard-stat-icon" aria-hidden="true">♙</span><div><small>Siswa</small><strong id="dashboardStudentCount">-</strong></div></article>
        <article class="dashboard-stat-card"><span class="dashboard-stat-icon" aria-hidden="true">♙</span><div><small>Guru</small><strong id="dashboardTeacherCount">-</strong></div></article>
        <article class="dashboard-stat-card"><span class="dashboard-stat-icon" aria-hidden="true">▦</span><div><small>Kelas</small><strong id="dashboardClassCount">-</strong></div></article>
        <article class="dashboard-stat-card dashboard-stat-card--attendance" data-dashboard-attendance-jump role="button" tabindex="0" aria-label="Gulir ke daftar Absensi Hari Ini"><span class="dashboard-stat-icon" aria-hidden="true">✓</span><div><small>Diabsen Hari Ini</small><strong id="dashboardAttendanceProgress">-</strong></div></article>
      </div>

      <section id="dashboardHomeworkSection" class="dashboard-homework-section" aria-labelledby="dashboardHomeworkTitle" hidden>
        <div class="dashboard-section-heading"><div><h2 id="dashboardHomeworkTitle">Pengingat PR</h2><p>PR yang perlu diingatkan menjelang waktu penyetoran.</p></div></div>
        <div id="dashboardHomeworkList" class="dashboard-homework-list"></div>
      </section>
      <section id="dashboardHomeworkTodaySection" class="dashboard-homework-today-section" aria-labelledby="dashboardHomeworkTodayTitle" hidden>
        <div class="dashboard-section-heading"><div><h2 id="dashboardHomeworkTodayTitle">PR Hari Ini</h2><p>Daftar tugas rumah yang dijadwalkan hari ini.</p></div></div>
        <div id="dashboardHomeworkTodayList" class="dashboard-homework-today-list"></div>
      </section>
      <p id="dashboardHomeworkStatus" class="dashboard-homework-status" role="status" aria-live="polite" hidden></p>

      <section id="dashboardAttendanceSection" class="dashboard-attendance-section" aria-labelledby="dashboardAttendanceTitle">
        <div class="dashboard-section-heading"><div><h2 id="dashboardAttendanceTitle">Absensi Hari Ini</h2><p id="dashboardAttendanceDate"></p></div><span id="dashboardAttendanceStatus" class="master-count">Memuat progres...</span></div>
        <div id="dashboardAttendanceList" class="dashboard-attendance-list"><div class="dashboard-empty">Memuat progres absensi...</div></div>
      </section>
      <p id="dashboardStatus" class="master-status" role="status" aria-live="polite"></p>

      <h2 class="dashboard-section-title">Akses cepat</h2>
      <div class="quick-links${isAdmin ? " quick-links--admin" : ""}">
        <a class="quick-link" href="#absensi" data-page-link="absensi"><span class="quick-link-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/></svg></span><span class="quick-link-text"><strong>Absensi</strong><small>Catat kehadiran kelas</small></span><span class="quick-link-arrow" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>
        <a class="quick-link" href="#" data-homework-shortcut><span class="quick-link-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></span><span class="quick-link-text"><strong>Buat PR</strong><small>Catat tugas &amp; pengingat PR</small></span><span class="quick-link-arrow" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>
        <a class="quick-link" href="#rekap" data-page-link="rekap"><span class="quick-link-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg></span><span class="quick-link-text"><strong>Rekap</strong><small>Lihat ringkasan kehadiran</small></span><span class="quick-link-arrow" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>
        <a class="quick-link" href="#ekskul" data-page-link="ekskul"><span class="quick-link-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v2a4 4 0 0 0 4 4"/><path d="M17 6h3v2a4 4 0 0 1-4 4"/></svg></span><span class="quick-link-text"><strong>Ekstrakurikuler</strong><small>Kelola kegiatan ekskul</small></span><span class="quick-link-arrow" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>
        <a class="quick-link" href="#pustaka" data-page-link="pustaka"><span class="quick-link-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v14"/><path d="M3 18V5a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v13"/><path d="M3 18a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v2H3z"/></svg></span><span class="quick-link-text"><strong>Pustaka Digital</strong><small>Buka katalog buku digital</small></span><span class="quick-link-arrow" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>
        ${isAdmin ? '<a class="quick-link" href="#pengaturan" data-page-link="pengaturan"><span class="quick-link-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.6 2.77-.08-.02a1.7 1.7 0 0 0-1.77.66l-.05.07h-3.2l-.04-.07a1.7 1.7 0 0 0-1.78-.66l-.08.02-1.6-2.77.06-.06A1.7 1.7 0 0 0 10 15l-.07-.04v-3.2L10 11.7a1.7 1.7 0 0 0-.34-1.88L9.6 9.76l1.6-2.77.08.02a1.7 1.7 0 0 0 1.77-.66l.05-.07h3.2l.04.07a1.7 1.7 0 0 0 1.78.66l.08-.02 1.6 2.77-.06.06A1.7 1.7 0 0 0 19.4 11l.07.04v3.2Z"/></svg></span><span class="quick-link-text"><strong>Pengaturan</strong><small>Kelola preferensi akun</small></span><span class="quick-link-arrow" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>' : ""}
      </div>
      <section id="dashboardHomeworkFormPanel" class="dashboard-homework-editor" aria-labelledby="dashboardHomeworkFormTitle" hidden>
        <div class="dashboard-homework-editor-heading"><div><h2 id="dashboardHomeworkFormTitle">Buat PR</h2><p>Catat tugas rumah untuk kelas dan mapel yang dipilih.</p></div><button type="button" class="dashboard-homework-close" data-homework-close aria-label="Tutup form PR">×</button></div>
        <form id="dashboardHomeworkForm" class="dashboard-homework-form">
          <label><span>Kelas</span><select id="dashboardHomeworkClass" required></select></label>
          <label><span>Mapel</span><select id="dashboardHomeworkSubject" required></select></label>
          <label><span>Terkait Bab (opsional)</span><select id="dashboardHomeworkChapter"><option value="">Umum / Tanpa Bab</option></select></label>
          <label id="dashboardHomeworkStageField" hidden><span>Pertemuan / Tahapan (opsional)</span><select id="dashboardHomeworkStage" disabled><option value="">Semua pertemuan di bab ini</option></select></label>
          <label class="dashboard-homework-form-wide"><span>Isi PR / Tugas Rumah</span><input id="dashboardHomeworkText" type="text" maxlength="500" required placeholder="Tuliskan tugas rumah..."></label>
          <label><span>Tanggal Penyetoran / Dibahas</span><input id="dashboardHomeworkDueDate" type="date" required></label>
          <div class="dashboard-homework-form-actions"><button type="button" class="master-secondary-button" data-homework-close>Batal</button><button type="submit" class="assessment-primary-button">Simpan PR</button></div>
          <p id="dashboardHomeworkFormStatus" class="dashboard-homework-form-status" role="status" aria-live="polite"></p>
        </form>
      </section>
    </section>`;
}

export function initDashboard(profile) {
  const statusLabel = document.querySelector("#dashboardStatus");
  const greetingElement = document.querySelector("#dashboardGreeting");
  const academicYearElement = document.querySelector("#dashboardAcademicYear");
  const semesterElement = document.querySelector("#dashboardSemester");
  const teachingElement = document.querySelector("#dashboardTeachingClasses");
  const homeroomElement = document.querySelector("#dashboardHomeroomClasses");
  const studentCountElement = document.querySelector("#dashboardStudentCount");
  const teacherCountElement = document.querySelector("#dashboardTeacherCount");
  const classCountElement = document.querySelector("#dashboardClassCount");
  const attendanceProgressElement = document.querySelector("#dashboardAttendanceProgress");
  const attendanceDateElement = document.querySelector("#dashboardAttendanceDate");
  const attendanceStatusElement = document.querySelector("#dashboardAttendanceStatus");
  const attendanceSectionElement = document.querySelector("#dashboardAttendanceSection");
  const attendanceListElement = document.querySelector("#dashboardAttendanceList");
  const homeworkSectionElement = document.querySelector("#dashboardHomeworkSection");
  const homeworkListElement = document.querySelector("#dashboardHomeworkList");
  const homeworkTodaySectionElement = document.querySelector("#dashboardHomeworkTodaySection");
  const homeworkTodayListElement = document.querySelector("#dashboardHomeworkTodayList");
  const homeworkStatusElement = document.querySelector("#dashboardHomeworkStatus");
  const homeworkFormPanel = document.querySelector("#dashboardHomeworkFormPanel");
  const homeworkForm = document.querySelector("#dashboardHomeworkForm");
  const homeworkFormStatus = document.querySelector("#dashboardHomeworkFormStatus");
  const homeworkClassSelect = document.querySelector("#dashboardHomeworkClass");
  const homeworkSubjectSelect = document.querySelector("#dashboardHomeworkSubject");
  const homeworkChapterSelect = document.querySelector("#dashboardHomeworkChapter");
  const homeworkStageField = document.querySelector("#dashboardHomeworkStageField");
  const homeworkStageSelect = document.querySelector("#dashboardHomeworkStage");
  const homeworkTextInput = document.querySelector("#dashboardHomeworkText");
  const homeworkDueDateInput = document.querySelector("#dashboardHomeworkDueDate");
  const attendanceJumpCard = document.querySelector("[data-dashboard-attendance-jump]");
  const homeworkShortcuts = [...document.querySelectorAll("[data-homework-shortcut]")];
  const quickAccessRoot = document.querySelector("#dashboardQuickAccess");
  const quickAccessToggle = document.querySelector("#dashboardQuickAccessToggle");
  const quickAccessMenu = document.querySelector("#dashboardQuickAccessMenu");
  const currentUserUid = profile.uid || profile.id || "";
  let homeworkChaptersById = new Map();
  let homeworkRecords = [];
  let homeworkClassNames = new Map();
  let homeworkSubjectNames = new Map();
  let homeworkClasses = [];
  let homeworkSubjects = [];
  let homeworkAssignments = [];
  let homeworkAcademic = { academicYear: "-", semester: "-" };
  let homeworkDataReady = false;
  let attendanceHighlightTimer = null;

  function scrollToAttendanceList() {
    if (!attendanceSectionElement) return;
    attendanceSectionElement.scrollIntoView({ behavior: "smooth", block: "center" });
    clearTimeout(attendanceHighlightTimer);
    attendanceHighlightTimer = setTimeout(() => {
      attendanceSectionElement.classList.remove("dashboard-attendance-highlight");
      void attendanceSectionElement.offsetWidth;
      attendanceSectionElement.classList.add("dashboard-attendance-highlight");
    }, 250);
  }

  attendanceJumpCard?.addEventListener("click", scrollToAttendanceList);
  const positionQuickAccessMenu = () => {
    quickAccessMenu.style.maxHeight = "";
    const buttonRect = quickAccessToggle.getBoundingClientRect();
    const spaceBelow = window.innerHeight - buttonRect.bottom;
    const spaceAbove = buttonRect.top;
    const menuHeight = quickAccessMenu.scrollHeight;
    const isDropup = spaceBelow < menuHeight + 16 && spaceAbove > spaceBelow;
    quickAccessRoot.classList.toggle("is-dropup", isDropup);
    if (spaceAbove < menuHeight + 16 && spaceBelow < menuHeight + 16) {
      const availableSpace = Math.max(spaceAbove, spaceBelow);
      quickAccessMenu.style.maxHeight = `${Math.max(180, Math.min(menuHeight, availableSpace - 16))}px`;
    }
  };
  const closeQuickAccess = () => {
    quickAccessMenu.hidden = true;
    quickAccessToggle.setAttribute("aria-expanded", "false");
    quickAccessMenu.style.maxHeight = "";
    quickAccessRoot.classList.remove("is-dropup");
  };
  dashboardQuickAccessState = {
    root: quickAccessRoot,
    toggle: quickAccessToggle,
    menu: quickAccessMenu,
    close: closeQuickAccess,
    position: positionQuickAccessMenu
  };
  quickAccessToggle.addEventListener("click", () => {
    const isExpanded = quickAccessToggle.getAttribute("aria-expanded") === "true";
    quickAccessToggle.setAttribute("aria-expanded", String(!isExpanded));
    quickAccessMenu.hidden = isExpanded;
    if (!isExpanded) positionQuickAccessMenu();
  });
  quickAccessMenu.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeQuickAccess));
  homeworkShortcuts.forEach((homeworkShortcut) => homeworkShortcut.addEventListener("click", (event) => {
    event.preventDefault();
    closeQuickAccess();
    homeworkFormPanel.hidden = false;
    homeworkFormStatus.textContent = homeworkDataReady ? "" : "Data PR sedang dimuat. Form akan siap sebentar lagi.";
    if (homeworkDataReady) populateHomeworkClassSelect();
    homeworkFormPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    homeworkClassSelect.focus();
  }));
  homeworkFormPanel.addEventListener("click", (event) => {
    if (event.target.closest("[data-homework-close]")) homeworkFormPanel.hidden = true;
  });
  attendanceJumpCard?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    scrollToAttendanceList();
  });
  attendanceSectionElement?.addEventListener("animationend", (event) => {
    if (event.target === attendanceSectionElement && event.animationName === "highlightFlash") {
      attendanceSectionElement.classList.remove("dashboard-attendance-highlight");
    }
  });

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function formatToday() {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(new Date());
  }

  function availableHomeworkClasses() {
    if (hasHeadAccess(profile)) return homeworkClasses;
    const teacherId = profile.teacherId || profile.uid || "";
    const classIds = new Set(homeworkAssignments.filter((item) => item.teacherId === teacherId).map((item) => item.classId));
    return homeworkClasses.filter((item) => classIds.has(item.id));
  }

  function availableHomeworkSubjects(classId) {
    if (hasHeadAccess(profile)) return homeworkSubjects;
    const teacherId = profile.teacherId || profile.uid || "";
    const subjectIds = new Set(homeworkAssignments
      .filter((item) => item.teacherId === teacherId && item.classId === classId)
      .map((item) => item.subjectId));
    return homeworkSubjects.filter((item) => subjectIds.has(item.id));
  }

  function populateHomeworkChapterSelect(selectedChapterId = homeworkChapterSelect.value) {
    const chapters = [...homeworkChaptersById.values()]
      .filter((item) => item.classId === homeworkClassSelect.value
        && item.subjectId === homeworkSubjectSelect.value
        && (item.status || "Aktif") === "Aktif")
      .sort((a, b) => String(a.order).localeCompare(String(b.order), "id", { numeric: true }));
    homeworkChapterSelect.innerHTML = `<option value="">Umum / Tanpa Bab</option>${chapters.map((item) => `<option value="${escapeHtml(item.id)}"${item.id === selectedChapterId ? " selected" : ""}>${escapeHtml(item.order)}. ${escapeHtml(item.title)}</option>`).join("")}`;
    if (!chapters.some((item) => item.id === selectedChapterId)) homeworkChapterSelect.value = "";
    populateHomeworkStageSelect();
  }

  function populateHomeworkStageSelect() {
    const chapter = homeworkChaptersById.get(homeworkChapterSelect.value);
    const stages = Array.isArray(chapter?.stages) ? chapter.stages : [];
    homeworkStageSelect.innerHTML = `<option value="">Semua pertemuan di bab ini</option>${stages.map((stage, index) => {
      const stageId = String(stage.id ?? "");
      const label = String(stage.label ?? "").trim() || `Pertemuan ${index + 1}`;
      return stageId ? `<option value="${escapeHtml(stageId)}">${escapeHtml(label)}</option>` : "";
    }).join("")}`;
    homeworkStageSelect.value = "";
    homeworkStageSelect.disabled = !chapter;
    homeworkStageField.hidden = !chapter;
  }

  function populateHomeworkSubjectSelect(classId, selectedSubjectId = homeworkSubjectSelect.value) {
    const subjects = availableHomeworkSubjects(classId);
    homeworkSubjectSelect.innerHTML = `<option value="">Pilih mapel</option>${subjects.map((item) => `<option value="${escapeHtml(item.id)}"${item.id === selectedSubjectId ? " selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}`;
    if (!subjects.some((item) => item.id === selectedSubjectId)) homeworkSubjectSelect.value = subjects[0]?.id || "";
    populateHomeworkChapterSelect("");
  }

  function populateHomeworkClassSelect(selectedClassId = homeworkClassSelect.value) {
    const classes = availableHomeworkClasses();
    homeworkClassSelect.innerHTML = `<option value="">Pilih kelas</option>${classes.map((item) => `<option value="${escapeHtml(item.id)}"${item.id === selectedClassId ? " selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}`;
    if (!classes.some((item) => item.id === selectedClassId)) homeworkClassSelect.value = classes[0]?.id || "";
    populateHomeworkSubjectSelect(homeworkClassSelect.value, "");
  }

  function renderHomeworkReminders() {
    const now = new Date();
    let nextTransition = null;
    const ownedItems = [];
    const todayItems = [];
    homeworkRecords.forEach((homework) => {
      const text = String(homework.text ?? "").trim();
      const window = homeworkReminderWindow(homework.dueDate, now);
      if (!text || homework.done === true || !window) return;
      const chapter = homework.chapterId ? homeworkChaptersById.get(homework.chapterId) : null;
      const stage = chapter?.stages?.find((item) => item.id === homework.stageId);
      const item = {
        ...homework,
        text,
        chapter,
        chapterLabel: chapter ? `${chapter.order ? `${chapter.order}. ` : ""}${chapter.title || "Bab"}` : "Umum / Tanpa Bab",
        stageLabel: stage?.label || "",
        ...window
      };
      if (item.createdByUid === currentUserUid) {
        if (window.nextTransition && (!nextTransition || window.nextTransition < nextTransition)) nextTransition = window.nextTransition;
        if (window.active) ownedItems.push(item);
        return;
      }

      const [year, month, day] = homework.dueDate.split("-").map(Number);
      const dueDayStart = new Date(year, month - 1, day);
      const nextDayStart = new Date(year, month - 1, day + 1);
      if (now < dueDayStart) {
        if (!nextTransition || dueDayStart < nextTransition) nextTransition = dueDayStart;
      } else if (now < nextDayStart) {
        todayItems.push(item);
        if (!nextTransition || nextDayStart < nextTransition) nextTransition = nextDayStart;
      }
    });
    const sortByDate = (a, b) => a.dueDate.localeCompare(b.dueDate) || String(a.text).localeCompare(b.text, "id");
    ownedItems.sort(sortByDate);
    todayItems.sort(sortByDate);
    homeworkSectionElement.hidden = ownedItems.length === 0;
    homeworkTodaySectionElement.hidden = todayItems.length === 0;
    homeworkListElement.innerHTML = ownedItems.map((item) => {
      const className = homeworkClassNames.get(item.classId) || item.classId || "-";
      const subjectName = homeworkSubjectNames.get(item.subjectId) || item.subjectId || "-";
      const chapterInfo = `${item.chapterLabel}${item.stageLabel ? ` · ${item.stageLabel}` : ""}`;
      return `<article class="dashboard-homework-card">
        <div class="dashboard-homework-meta"><strong>${escapeHtml(className)}</strong> · ${escapeHtml(subjectName)} · ${escapeHtml(chapterInfo)}</div>
        <p class="dashboard-homework-task">${escapeHtml(item.text)}</p>
        <div class="dashboard-homework-footer"><span class="dashboard-homework-time">${escapeHtml(item.timeLabel)} · ${escapeHtml(item.dateLabel)}</span>
          <div class="dashboard-homework-actions"><a href="#penilaian" class="dashboard-homework-open" data-page-link="penilaian" data-homework-open data-class-id="${escapeHtml(item.classId)}" data-subject-id="${escapeHtml(item.subjectId)}" data-chapter-id="${escapeHtml(item.chapterId || "")}">Buka Nilai</a>
            <button type="button" data-homework-complete data-homework-id="${escapeHtml(item.id)}">✓ Selesai / Sudah Disetorkan</button>
          </div>
        </div>
      </article>`;
    }).join("");
    homeworkTodayListElement.innerHTML = todayItems.map((item) => {
      const className = homeworkClassNames.get(item.classId) || item.classId || "-";
      const subjectName = homeworkSubjectNames.get(item.subjectId) || item.subjectId || "-";
      const teacherName = String(item.createdByName ?? "").trim() || "Guru pengampu";
      const chapterInfo = `${item.chapterLabel}${item.stageLabel ? ` · ${item.stageLabel}` : ""}`;
      return `<article class="dashboard-homework-today-item">
        <div class="dashboard-homework-today-summary"><strong>Kelas ${escapeHtml(className)} · ${escapeHtml(subjectName)} — ${escapeHtml(teacherName)}</strong>
          <details class="dashboard-homework-today-details">
            <summary><span class="dashboard-homework-more">Selengkapnya</span><span class="dashboard-homework-less">Tutup</span></summary>
            <div class="dashboard-homework-today-detail-panel">
              <p>${escapeHtml(item.text)}</p>
              <small>${escapeHtml(chapterInfo)} · Disetorkan: ${escapeHtml(item.dateLabel)}</small>
            </div>
          </details>
        </div>
      </article>`;
    }).join("");
    if (dashboardHomeworkTimer !== null) clearTimeout(dashboardHomeworkTimer);
    if (nextTransition && homeworkSectionElement.isConnected) {
      const delay = Math.max(0, Math.min(nextTransition.getTime() - now.getTime(), 2147483647));
      dashboardHomeworkTimer = setTimeout(() => {
        if (homeworkSectionElement.isConnected) renderHomeworkReminders();
      }, delay);
    } else {
      dashboardHomeworkTimer = null;
    }
  }

  async function loadHomeworkData(assignments, classNames, subjectNames, classes, subjects, academic) {
    homeworkClassNames = classNames;
    homeworkSubjectNames = subjectNames;
    homeworkAssignments = assignments;
    homeworkClasses = classes;
    homeworkSubjects = subjects;
    homeworkAcademic = academic;
    homeworkStatusElement.hidden = true;
    homeworkStatusElement.textContent = "";
    try {
      const [chapterSnapshot, homeworkSnapshot] = await Promise.all([
        getDocs(collection(db, "assessmentChapters")),
        getDocs(collection(db, "homeworks"))
      ]);
      const chapters = chapterSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
      homeworkChaptersById = new Map(chapters.map((chapter) => [chapter.id, chapter]));
      homeworkRecords = homeworkSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
      homeworkDataReady = true;
      populateHomeworkClassSelect();
      homeworkFormStatus.textContent = "";
      renderHomeworkReminders();
    } catch (error) {
      homeworkSectionElement.hidden = true;
      homeworkStatusElement.textContent = "Data PR belum dapat dimuat.";
      homeworkStatusElement.hidden = false;
      homeworkFormStatus.textContent = "Form PR belum dapat digunakan karena data gagal dimuat.";
      console.error(error);
    }
  }

  homeworkListElement.addEventListener("click", async (event) => {
    const openLink = event.target.closest("[data-homework-open]");
    if (openLink) {
      sessionStorage.setItem("assessment.initialTab", "scores");
      sessionStorage.setItem("assessment.initialClassId", openLink.dataset.classId);
      sessionStorage.setItem("assessment.initialSubjectId", openLink.dataset.subjectId);
      if (openLink.dataset.chapterId) sessionStorage.setItem("assessment.initialChapterId", openLink.dataset.chapterId);
      else sessionStorage.removeItem("assessment.initialChapterId");
      return;
    }
    const completeButton = event.target.closest("[data-homework-complete]");
    if (!completeButton) return;
    const homework = homeworkRecords.find((item) => item.id === completeButton.dataset.homeworkId);
    if (!homework || homework.createdByUid !== currentUserUid) {
      homeworkStatusElement.textContent = "Catatan PR tidak ditemukan.";
      homeworkStatusElement.hidden = false;
      return;
    }
    completeButton.disabled = true;
    completeButton.textContent = "Menyimpan...";
    try {
      await updateDoc(doc(db, "homeworks", homework.id), { done: true, updatedAt: serverTimestamp() });
      homeworkRecords = homeworkRecords.map((item) => item.id === homework.id ? { ...item, done: true } : item);
      homeworkStatusElement.hidden = true;
      homeworkStatusElement.textContent = "";
      renderHomeworkReminders();
    } catch (error) {
      completeButton.disabled = false;
      completeButton.textContent = "✓ Selesai / Sudah Disetorkan";
      homeworkStatusElement.textContent = "PR belum berhasil ditandai selesai. Silakan coba lagi.";
      homeworkStatusElement.hidden = false;
      console.error(error);
    }
  });

  homeworkClassSelect.addEventListener("change", () => populateHomeworkSubjectSelect(homeworkClassSelect.value, ""));
  homeworkSubjectSelect.addEventListener("change", () => populateHomeworkChapterSelect(""));
  homeworkChapterSelect.addEventListener("change", () => populateHomeworkStageSelect());
  homeworkForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = homeworkTextInput.value.trim();
    const dueDate = homeworkDueDateInput.value;
    if (!homeworkDataReady || !homeworkClassSelect.value || !homeworkSubjectSelect.value || !text || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      homeworkFormStatus.textContent = "Lengkapi kelas, mapel, isi PR, dan tanggal penyetoran.";
      return;
    }
    const submitButton = homeworkForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan...";
    homeworkFormStatus.textContent = "";
    const payload = {
      classId: homeworkClassSelect.value,
      subjectId: homeworkSubjectSelect.value,
      chapterId: homeworkChapterSelect.value || "",
      stageId: homeworkChapterSelect.value ? homeworkStageSelect.value || "" : "",
      text,
      dueDate,
      done: false,
      academicYear: homeworkAcademic.academicYear || "-",
      semester: homeworkAcademic.semester || "-",
      createdByUid: profile.uid || profile.id || "",
      createdByName: profile.displayName || profile.name || "Pengguna",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    try {
      const homeworkRef = await addDoc(collection(db, "homeworks"), payload);
      homeworkRecords = [...homeworkRecords, { id: homeworkRef.id, ...payload }];
      homeworkForm.reset();
      homeworkFormPanel.hidden = true;
      populateHomeworkClassSelect("");
      renderHomeworkReminders();
    } catch (error) {
      homeworkFormStatus.textContent = error.message || "PR belum berhasil disimpan.";
      console.error(error);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Simpan PR";
    }
  });

  async function loadDashboard() {
    setStatus("Memuat dashboard...");
    greetingElement.textContent = greetingForHour(new Date().getHours());
    attendanceDateElement.textContent = formatToday();
    try {
      const [masterData, attendanceSnapshot] = await Promise.all([
        loadDashboardMasterData(),
        getDocs(query(collection(db, "attendance"), where("date", "==", localDateString())))
      ]);
      const { academicSnapshot, studentSnapshot, teacherSnapshot, classSnapshot, subjectSnapshot, assignmentSnapshot } = masterData;

      const academicData = academicSnapshot.exists() ? academicSnapshot.data() : {};
      academicYearElement.textContent = academicData.academicYear || "-";
      semesterElement.textContent = academicData.semester || "-";

      const activeStudents = studentSnapshot.docs.filter((snapshot) => (snapshot.data().status || "Aktif") === "Aktif");
      const activeTeachers = teacherSnapshot.docs.filter((snapshot) => (snapshot.data().status || "Aktif") === "Aktif");
      const activeClasses = classSnapshot.docs.filter((snapshot) => (snapshot.data().status || "Aktif") === "Aktif");
      const activeSubjects = subjectSnapshot.docs.filter((snapshot) => (snapshot.data().status || "Aktif") === "Aktif");
      const assignments = assignmentSnapshot.docs.map((snapshot) => {
        const data = snapshot.data();
        return { teacherId: data.teacherId || "", classId: data.classId || "", subjectId: data.subjectId || "", status: data.status || "Aktif" };
      }).filter((item) => item.status === "Aktif");

      const classNameById = new Map(classSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      const subjectNameById = new Map(subjectSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      const activeClassIds = new Set(activeClasses.map((snapshot) => snapshot.id));
      loadHomeworkData(
        assignments,
        classNameById,
        subjectNameById,
        activeClasses.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id })),
        activeSubjects.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id })),
        academicData
      );

      const teachingByClass = new Map();
      assignments.filter((item) => item.teacherId === profile.teacherId && item.classId).forEach((item) => {
        if (!teachingByClass.has(item.classId)) teachingByClass.set(item.classId, new Set());
        if (item.subjectId) teachingByClass.get(item.classId).add(subjectNameById.get(item.subjectId) || item.subjectId);
      });
      teachingElement.innerHTML = [...teachingByClass.entries()]
        .map(([classId, subjectNames]) => ({
          className: classNameById.get(classId) || classId,
          subjects: [...subjectNames].sort((a, b) => a.localeCompare(b, "id", { sensitivity: "base" }))
        }))
        .sort((a, b) => a.className.localeCompare(b.className, "id", { numeric: true, sensitivity: "base" }))
        .map((item) => `${escapeHtml(item.className)}${item.subjects.length ? ` [${item.subjects.map(escapeHtml).join(" - ")}]` : ""}`)
        .join("<br>") || "-";
      const homeroomIds = new Set(activeClasses.filter((snapshot) => snapshot.data().homeroomTeacherId === profile.teacherId).map((snapshot) => snapshot.id));
      homeroomElement.textContent = [...homeroomIds].map((id) => classNameById.get(id) || id).join(", ") || "-";

      studentCountElement.textContent = activeStudents.length;
      teacherCountElement.textContent = activeTeachers.filter((snapshot) => !((snapshot.data().roles || []).includes("Admin"))).length;
      classCountElement.textContent = activeClasses.length;

      const attendedClassIds = new Set();
      attendanceSnapshot.forEach((snapshot) => {
        const classId = snapshot.data().classId;
        if (classId && activeClassIds.has(classId)) attendedClassIds.add(classId);
      });
      const totalActiveClasses = activeClassIds.size;
      attendanceProgressElement.textContent = `${attendedClassIds.size}/${totalActiveClasses}`;
      attendanceStatusElement.textContent = totalActiveClasses ? `${Math.round((attendedClassIds.size / totalActiveClasses) * 100)}% selesai` : "Tidak ada kelas";

      const attendanceRows = [...activeClassIds].map((classId) => ({
        classId,
        name: classNameById.get(classId) || classId,
        attended: attendedClassIds.has(classId)
      })).sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true }));
      attendanceListElement.innerHTML = attendanceRows.length
        ? attendanceRows.map((item) => `<div class="dashboard-attendance-row ${item.attended ? "is-attended" : "is-pending"}"><span><strong>${escapeHtml(item.name)}</strong><small>${item.attended ? "Sudah diabsen" : "Belum diabsen"}</small></span><span class="dashboard-attendance-state ${item.attended ? "is-done" : "is-pending"}">${item.attended ? "✓" : "•"}</span></div>`).join("")
        : '<div class="dashboard-empty">Tidak ada kelas yang dapat ditampilkan.</div>';
      setStatus("");
    } catch (error) {
      setStatus("Dashboard gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  loadDashboard();
}
