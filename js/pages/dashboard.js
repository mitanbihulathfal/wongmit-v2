import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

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

function greetingForHour(hour) {
  if (hour >= 4 && hour < 11) return "Selamat Pagi";
  if (hour >= 11 && hour < 15) return "Selamat Siang";
  if (hour >= 15 && hour < 18) return "Selamat Sore";
  return "Selamat Malam";
}

function roleLabels(profile) {
  const roles = Array.isArray(profile.roles) && profile.roles.length
    ? profile.roles
    : [profile.role === "admin" ? "Admin" : "Guru"];
  return roles.map((role) => String(role).trim()).filter(Boolean);
}

export function renderDashboard(profile) {
  const displayName = escapeHtml(profile.displayName || "Guru");
  const roles = roleLabels(profile).map((role) => `<span class="dashboard-role-badge">${escapeHtml(role)}</span>`).join("");
  return `
    <section class="dashboard-page" aria-labelledby="dashboardTitle">
      <div class="dashboard-heading">
        <div><p class="page-eyebrow">RUANG KERJA</p><h1 id="dashboardTitle" class="page-title">Dashboard</h1><p class="page-description">Ringkasan aktivitas dan akses cepat untuk mendukung kegiatan sekolah.</p></div>
        <div class="dashboard-academic"><span><small>Tahun Ajaran</small><strong id="dashboardAcademicYear">-</strong></span><span><small>Semester</small><strong id="dashboardSemester">-</strong></span></div>
      </div>

      <div class="dashboard-profile-card">
        <div class="dashboard-profile-copy">
          <p id="dashboardGreeting" class="dashboard-greeting">Selamat Datang</p>
          <h2>${displayName}</h2>
          <div class="dashboard-role-list">${roles || '<span class="dashboard-role-badge">Guru</span>'}</div>
          <div class="dashboard-profile-details">
            <span><small>Mengajar</small><strong id="dashboardTeachingClasses">Memuat...</strong></span>
            <span><small>Wali Kelas</small><strong id="dashboardHomeroomClasses">Memuat...</strong></span>
          </div>
        </div>
        <a class="dashboard-start-button" href="#absensi" data-page-link="absensi"><span aria-hidden="true">◷</span><span><strong>Mulai</strong><small>Absen</small></span></a>
      </div>

      <div class="dashboard-stat-grid">
        <article class="dashboard-stat-card"><span class="dashboard-stat-icon" aria-hidden="true">♙</span><div><small>Siswa</small><strong id="dashboardStudentCount">-</strong></div></article>
        <article class="dashboard-stat-card"><span class="dashboard-stat-icon" aria-hidden="true">♙</span><div><small>Guru</small><strong id="dashboardTeacherCount">-</strong></div></article>
        <article class="dashboard-stat-card"><span class="dashboard-stat-icon" aria-hidden="true">▦</span><div><small>Kelas</small><strong id="dashboardClassCount">-</strong></div></article>
        <article class="dashboard-stat-card dashboard-stat-card--attendance" data-dashboard-attendance-jump role="button" tabindex="0" aria-label="Gulir ke daftar Absensi Hari Ini"><span class="dashboard-stat-icon" aria-hidden="true">✓</span><div><small>Diabsen Hari Ini</small><strong id="dashboardAttendanceProgress">-</strong></div></article>
      </div>

      <section id="dashboardAttendanceSection" class="dashboard-attendance-section" aria-labelledby="dashboardAttendanceTitle">
        <div class="dashboard-section-heading"><div><h2 id="dashboardAttendanceTitle">Absensi Hari Ini</h2><p id="dashboardAttendanceDate"></p></div><span id="dashboardAttendanceStatus" class="master-count">Memuat progres...</span></div>
        <div id="dashboardAttendanceList" class="dashboard-attendance-list"><div class="dashboard-empty">Memuat progres absensi...</div></div>
      </section>
      <p id="dashboardStatus" class="master-status" role="status" aria-live="polite"></p>

      <h2 class="dashboard-section-title">Akses cepat</h2>
      <div class="quick-links">
        <a class="quick-link" href="#absensi" data-page-link="absensi"><span class="quick-link-icon" aria-hidden="true">◷</span><span class="quick-link-text"><strong>Absensi</strong><small>Catat kehadiran kelas</small></span><span class="quick-link-arrow" aria-hidden="true">→</span></a>
        <a class="quick-link" href="#penilaian" data-page-link="penilaian" data-homework-shortcut><span class="quick-link-icon" aria-hidden="true">✎</span><span class="quick-link-text"><strong>Buat PR</strong><small>Catat tugas rumah di Nilai Harian</small></span><span class="quick-link-arrow" aria-hidden="true">→</span></a>
        <a class="quick-link" href="#rekap" data-page-link="rekap"><span class="quick-link-icon" aria-hidden="true">▤</span><span class="quick-link-text"><strong>Rekap</strong><small>Lihat ringkasan kehadiran</small></span><span class="quick-link-arrow" aria-hidden="true">→</span></a>
        <a class="quick-link" href="#pengaturan" data-page-link="pengaturan"><span class="quick-link-icon" aria-hidden="true">⚙</span><span class="quick-link-text"><strong>Pengaturan</strong><small>Kelola preferensi akun</small></span><span class="quick-link-arrow" aria-hidden="true">→</span></a>
      </div>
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
  const attendanceJumpCard = document.querySelector("[data-dashboard-attendance-jump]");
  const homeworkShortcut = document.querySelector("[data-homework-shortcut]");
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
  homeworkShortcut?.addEventListener("click", () => sessionStorage.setItem("assessment.initialTab", "scores"));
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

  async function loadDashboard() {
    setStatus("Memuat dashboard...");
    greetingElement.textContent = greetingForHour(new Date().getHours());
    attendanceDateElement.textContent = formatToday();
    try {
      const [academicSnapshot, studentSnapshot, teacherSnapshot, classSnapshot, subjectSnapshot, assignmentSnapshot, attendanceSnapshot] = await Promise.all([
        getDoc(doc(db, "settings", "academic")),
        getDocs(collection(db, "students")),
        getDocs(collection(db, "teachers")),
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "subjects")),
        getDocs(collection(db, "teachingAssignments")),
        getDocs(query(collection(db, "attendance"), where("date", "==", localDateString())))
      ]);

      const academicData = academicSnapshot.exists() ? academicSnapshot.data() : {};
      academicYearElement.textContent = academicData.academicYear || "-";
      semesterElement.textContent = academicData.semester || "-";

      const activeStudents = studentSnapshot.docs.filter((snapshot) => (snapshot.data().status || "Aktif") === "Aktif");
      const activeTeachers = teacherSnapshot.docs.filter((snapshot) => (snapshot.data().status || "Aktif") === "Aktif");
      const activeClasses = classSnapshot.docs.filter((snapshot) => (snapshot.data().status || "Aktif") === "Aktif");
      const assignments = assignmentSnapshot.docs.map((snapshot) => {
        const data = snapshot.data();
        return { teacherId: data.teacherId || "", classId: data.classId || "", subjectId: data.subjectId || "", status: data.status || "Aktif" };
      }).filter((item) => item.status === "Aktif");

      const classNameById = new Map(classSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      const subjectNameById = new Map(subjectSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      const activeClassIds = new Set(activeClasses.map((snapshot) => snapshot.id));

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
