import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

const STATUS_OPTIONS = [
  { code: "H", label: "Hadir", value: "Hadir" },
  { code: "S", label: "Sakit", value: "Sakit" },
  { code: "I", label: "Izin", value: "Izin" },
  { code: "A", label: "Alpa", value: "Alpa" }
];
const DAYS = ["Ahad", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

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

function dayForDate(dateString) {
  if (!dateString) return "";
  const date = new Date(`${dateString}T12:00:00+07:00`);
  return DAYS[date.getUTCDay()] || "";
}

function attendanceId(date, classId, subjectId) {
  return `${date}__${classId}__${subjectId}`;
}

function normalizeStudent(docSnapshot) {
  const data = docSnapshot.data();
  return {
    id: docSnapshot.id,
    nisn: typeof data.nisn === "string" ? data.nisn : "",
    name: typeof data.name === "string" ? data.name : "",
    classId: typeof data.classId === "string" ? data.classId : "",
    academicYear: typeof data.academicYear === "string" ? data.academicYear : "",
    status: typeof data.status === "string" ? data.status : "Aktif"
  };
}

export function renderAbsensi(profile) {
  const isAdmin = profile.role === "admin";
  const canUseSubstituteMode = ["guru", "guru mapel", "wali kelas", "kepala sekolah", "guru ekskul", "guruekskul"].includes(profile.role?.toLowerCase());
  return `
    <section class="attendance-page" aria-labelledby="absensiTitle">
      <div class="attendance-header">
        <div><p class="page-eyebrow">KEGIATAN KELAS</p><h1 id="absensiTitle" class="page-title">Absensi Harian</h1><p class="page-description">Catat kehadiran siswa berdasarkan kelas dan tanggal; mapel ditentukan otomatis dari jadwal.</p></div>
        <span id="attendanceAccessLabel" class="master-count"></span>
      </div>

      <div class="attendance-controls">
        <label class="master-field"><span>Kelas</span><select id="attendanceClass"><option value="">Pilih Kelas</option></select></label>
        ${canUseSubstituteMode ? '<label class="attendance-substitute-toggle"><input id="attendanceSubstituteMode" type="checkbox"><span>Mode Guru Pengganti</span></label>' : ""}
        <label class="master-field"><span>Tanggal</span><input id="attendanceDate" type="date"></label>
        <label class="master-field"><span>Hari</span><input id="attendanceDay" type="text" readonly></label>
        <div class="master-field"><span>Mapel Otomatis</span><strong id="attendanceSubjectLabel" class="attendance-subject-label">Ditentukan dari jadwal</strong></div>
        <label class="master-search"><span class="sr-only">Cari siswa</span><input id="attendanceSearch" type="search" placeholder="Cari nama atau NISN..." autocomplete="off"></label>
      </div>

      <div class="attendance-meta">
        <span id="attendanceMetaText">Pilih kelas dan tanggal.</span>
        <button id="attendanceRevisionButton" class="master-secondary-button" type="button" hidden>Revisi Absensi</button>
      </div>

      <div id="attendanceList" class="attendance-list"><div class="attendance-empty">Pilih kelas dan tanggal untuk memuat siswa.</div></div>
      <p id="attendanceStatus" class="master-status" role="status" aria-live="polite"></p>

      <div class="attendance-actions">
        <button id="attendancePresentAllButton" class="master-secondary-button" type="button" disabled>Hadir Semua</button>
        <button id="attendanceSaveButton" class="master-primary-button" type="button" disabled>Simpan Absensi</button>
        ${isAdmin ? '<button id="attendanceDeleteButton" class="master-secondary-button attendance-delete-button" type="button" hidden>Hapus Absensi</button>' : ""}
      </div>
    </section>`;
}

export function initAbsensi(profile) {
  const isAdmin = profile.role === "admin";
  const classInput = document.querySelector("#attendanceClass");
  const substituteModeInput = document.querySelector("#attendanceSubstituteMode");
  const dateInput = document.querySelector("#attendanceDate");
  const dayInput = document.querySelector("#attendanceDay");
  const subjectLabelElement = document.querySelector("#attendanceSubjectLabel");
  const searchInput = document.querySelector("#attendanceSearch");
  const listElement = document.querySelector("#attendanceList");
  const statusLabel = document.querySelector("#attendanceStatus");
  const metaText = document.querySelector("#attendanceMetaText");
  const revisionButton = document.querySelector("#attendanceRevisionButton");
  const deleteButton = document.querySelector("#attendanceDeleteButton");
  const presentAllButton = document.querySelector("#attendancePresentAllButton");
  const saveButton = document.querySelector("#attendanceSaveButton");
  const accessLabel = document.querySelector("#attendanceAccessLabel");
  let classes = [];
  let allActiveClasses = [];
  let assignments = [];
  let subjects = [];
  let teachers = [];
  let currentUserName = profile.displayName || "";
  let students = [];
  let records = new Map();
  let existingSession = null;
  let academicYear = "";
  let currentSubjectId = "";
  let editMode = false;

  function isIdentifier(value, session = null) {
    const normalized = String(value ?? "").trim();
    if (!normalized) return false;
    const knownIds = [
      profile.uid,
      profile.teacherId,
      session?.submittedByUid,
      session?.teacherId,
      ...teachers.flatMap((teacher) => [teacher.id, teacher.uid])
    ].filter(Boolean).map(String);
    return knownIds.includes(normalized) || /^[A-Za-z0-9_-]{18,}$/.test(normalized);
  }

  function currentSubmitterName() {
    const profileName = String(currentUserName || profile.displayName || "").trim();
    if (profileName && !isIdentifier(profileName)) return profileName;
    const teacher = teachers.find((item) => item.id === profile.teacherId || item.uid === profile.uid);
    return teacher?.name || "Guru";
  }

  function sessionSubmitterName(session) {
    const savedName = String(session.submittedByName || "").trim();
    if (savedName && !isIdentifier(savedName, session)) return savedName;
    const submittedByUid = session.submittedByUid || (isIdentifier(savedName, session) ? savedName : "");
    const teacher = teachers.find((item) =>
      (submittedByUid && (item.uid === submittedByUid || item.id === submittedByUid))
      || (session.teacherId && (item.id === session.teacherId || item.uid === session.teacherId))
    );
    if (teacher?.name) return teacher.name;
    if ((session.submittedByUid && session.submittedByUid === profile.uid)
      || (session.teacherId && session.teacherId === profile.teacherId)) return currentSubmitterName();
    return "Nama guru tidak tersedia";
  }

  function isSubstituteMode() {
    return Boolean(substituteModeInput?.checked);
  }

  function renderClassOptions(selectedId = classInput.value) {
    classes = isAdmin || isSubstituteMode()
      ? allActiveClasses
      : allActiveClasses.filter((item) => item.assignedToCurrentTeacher || item.homeroomTeacherId === profile.teacherId);
    classInput.innerHTML = '<option value="">Pilih Kelas</option>' + classes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
    classInput.value = classes.some((item) => item.id === selectedId) ? selectedId : "";
    accessLabel.textContent = isAdmin || isSubstituteMode() ? "Akses: semua kelas aktif" : "Akses: kelas penugasan/wali kelas";
  }

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function setControlsDisabled(disabled) {
    listElement.querySelectorAll("button[data-attendance-status]").forEach((button) => { button.disabled = disabled; });
    listElement.querySelectorAll("textarea[data-attendance-note]").forEach((input) => { input.disabled = disabled; });
    presentAllButton.disabled = disabled || !students.length;
    saveButton.disabled = disabled || !students.length;
  }

  function selectedStatus(studentId) {
    return records.get(studentId)?.status || "";
  }

  function selectedNote(studentId) {
    return records.get(studentId)?.note || "";
  }

  function renderStudents() {
    const keyword = searchInput.value.trim().toLowerCase();
    const filtered = students.filter((student) => [student.name, student.nisn].join(" ").toLowerCase().includes(keyword));
    if (!filtered.length) {
      listElement.innerHTML = '<div class="attendance-empty">Tidak ada siswa aktif pada kelas ini.</div>';
      setControlsDisabled(true);
      return;
    }

    listElement.innerHTML = filtered.map((student, index) => {
      const currentStatus = selectedStatus(student.id);
      const note = selectedNote(student.id);
      return `<article class="attendance-card" data-student-id="${escapeHtml(student.id)}">
        <div class="attendance-card-heading"><span>${index + 1}</span><div><strong>${escapeHtml(student.name)}</strong><small>NISN ${escapeHtml(student.nisn || "-")}</small></div></div>
        <div class="attendance-status-grid" role="group" aria-label="Status ${escapeHtml(student.name)}">
          ${STATUS_OPTIONS.map((option) => `<button type="button" data-attendance-status="${option.value}" data-student-id="${escapeHtml(student.id)}" class="attendance-status attendance-status--${option.code.toLowerCase()} ${currentStatus === option.value ? "is-selected" : ""}" aria-pressed="${currentStatus === option.value}"><strong>${option.code}</strong><span>${option.label}</span></button>`).join("")}
        </div>
        <label class="attendance-note"><span>Catatan</span><textarea rows="2" data-attendance-note="${escapeHtml(student.id)}" placeholder="Catatan opsional">${escapeHtml(note)}</textarea></label>
      </article>`;
    }).join("");
    setControlsDisabled(existingSession && !editMode);
  }

  function resolveAttendanceSubject() {
    const classId = classInput.value;
    const day = dayInput.value;
    if (!classId || !day) {
      currentSubjectId = "";
      subjectLabelElement.textContent = "Pilih kelas dan tanggal";
      return;
    }
    const matching = assignments.filter((item) =>
      item.classId === classId
      && item.days.includes(day)
      && (isAdmin || isSubstituteMode() || item.teacherId === profile.teacherId)
    );
    const subjectIds = [...new Set(matching.map((item) => item.subjectId))].sort();
    if (!subjectIds.length) {
      currentSubjectId = "harian";
      subjectLabelElement.textContent = "Harian / Reguler";
      return;
    }
    if (subjectIds.length === 1) {
      currentSubjectId = subjectIds[0];
      subjectLabelElement.textContent = subjects.find((item) => item.id === currentSubjectId)?.name || currentSubjectId;
      return;
    }
    currentSubjectId = `multi-${subjectIds.join("-")}`;
    subjectLabelElement.textContent = subjectIds
      .map((subjectId) => subjects.find((item) => item.id === subjectId)?.name || subjectId)
      .join(" + ");
  }

  async function loadMasterData() {
    setStatus("Memuat data absensi...");
    try {
      const [classSnapshot, assignmentSnapshot, subjectSnapshot, academicSnapshot, teacherSnapshot, userSnapshot] = await Promise.all([
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "teachingAssignments")),
        getDocs(collection(db, "subjects")),
        getDoc(doc(db, "settings", "academic")),
        getDocs(collection(db, "teachers")),
        profile.uid ? getDoc(doc(db, "users", profile.uid)) : Promise.resolve(null)
      ]);
      allActiveClasses = classSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id, status: snapshot.data().status || "Aktif", homeroomTeacherId: snapshot.data().homeroomTeacherId || "" })).filter((item) => item.status === "Aktif");
      assignments = assignmentSnapshot.docs.map((snapshot) => {
        const data = snapshot.data();
        return {
          teacherId: data.teacherId || "",
          classId: data.classId || "",
          subjectId: data.subjectId || "",
          days: Array.isArray(data.days) ? data.days : [],
          status: data.status || "Aktif"
        };
      }).filter((item) => item.status === "Aktif");
      subjects = subjectSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id, status: snapshot.data().status || "Aktif" })).filter((item) => item.status === "Aktif");
      teachers = teacherSnapshot.docs.map((snapshot) => ({
        id: snapshot.id,
        uid: snapshot.data().uid || "",
        name: typeof snapshot.data().name === "string" ? snapshot.data().name.trim() : "",
        status: snapshot.data().status || "Aktif"
      })).filter((item) => item.name);
      const savedProfileName = userSnapshot?.exists() ? userSnapshot.data().displayName : "";
      if (typeof savedProfileName === "string" && savedProfileName.trim()) currentUserName = savedProfileName.trim();
      academicYear = academicSnapshot.exists() && typeof academicSnapshot.data().academicYear === "string"
        ? academicSnapshot.data().academicYear
        : "";
      const assignedClassIds = new Set(assignments.filter((item) => item.teacherId === profile.teacherId).map((item) => item.classId));
      allActiveClasses = allActiveClasses.map((item) => ({ ...item, assignedToCurrentTeacher: assignedClassIds.has(item.id) }));
      renderClassOptions("");
      setStatus("");
    } catch (error) {
      setStatus("Data absensi gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  async function loadStudents() {
    const classId = classInput.value;
    if (!classId) {
      students = [];
      records = new Map();
      existingSession = null;
      renderStudents();
      return;
    }
    setStatus("Memuat siswa...");
    try {
      const snapshot = await getDocs(query(collection(db, "students"), where("classId", "==", classId)));
      students = snapshot.docs.map(normalizeStudent)
        .filter((item) => item.status === "Aktif" && (!academicYear || !item.academicYear || item.academicYear === academicYear))
        .sort((a, b) => a.name.localeCompare(b.name, "id"));
      await loadExistingAttendance();
      setStatus("");
    } catch (error) {
      setStatus("Siswa gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  async function loadExistingAttendance() {
    const date = dateInput.value;
    const classId = classInput.value;
    resolveAttendanceSubject();
    const subjectId = currentSubjectId;
    records = new Map();
    existingSession = null;
    editMode = false;
    revisionButton.hidden = true;
    if (deleteButton) deleteButton.hidden = true;
    saveButton.textContent = "Simpan Absensi";
    if (!date || !classId || !subjectId) {
      renderStudents();
      metaText.textContent = "Pilih kelas dan tanggal.";
      return;
    }
    const id = attendanceId(date, classId, subjectId);
    try {
      const sessionSnapshot = await getDoc(doc(db, "attendance", id));
      if (sessionSnapshot.exists()) {
        existingSession = sessionSnapshot.data();
        const recordSnapshot = await getDocs(collection(db, "attendance", id, "records"));
        recordSnapshot.forEach((snapshot) => {
          const data = snapshot.data();
          records.set(snapshot.id, { status: data.status || "", note: data.note || "" });
        });
        revisionButton.hidden = false;
        if (deleteButton) deleteButton.hidden = false;
        saveButton.textContent = "Revisi Absensi";
        const submittedBy = sessionSubmitterName(existingSession);
        const substituteLabel = existingSession.isSubstitute ? " (Guru Pengganti)" : "";
        const savedAt = existingSession.updatedAt?.toDate?.().toLocaleString("id-ID") || "waktu tidak tersedia";
        metaText.textContent = `Sudah diabsen oleh: ${submittedBy}${substituteLabel} • ${savedAt}`;
      } else {
        metaText.textContent = "Absensi baru.";
      }
      renderStudents();
    } catch (error) {
      setStatus("Absensi tersimpan gagal dimuat. Periksa akses Firestore.", true);
      console.error(error);
    }
  }

  function setRecordStatus(studentId, status) {
    if (existingSession && !editMode) return;
    records.set(studentId, { status, note: records.get(studentId)?.note || "" });
    renderStudents();
  }

  function updateRecordNote(studentId, note) {
    if (existingSession && !editMode) return;
    records.set(studentId, { status: records.get(studentId)?.status || "", note });
  }

  async function deleteAttendance() {
    const date = dateInput.value;
    const classId = classInput.value;
    const subjectId = currentSubjectId;
    if (!isAdmin || !existingSession || !date || !classId || !subjectId) return;
    if (!window.confirm("Hapus sesi absensi ini beserta seluruh data siswa? Tindakan ini tidak dapat dibatalkan.")) return;

    deleteButton.disabled = true;
    deleteButton.textContent = "Menghapus...";
    try {
      const id = attendanceId(date, classId, subjectId);
      const recordSnapshot = await getDocs(collection(db, "attendance", id, "records"));
      const recordDocs = recordSnapshot.docs;
      for (let offset = 0; offset < recordDocs.length; offset += 450) {
        const batch = writeBatch(db);
        recordDocs.slice(offset, offset + 450).forEach((recordDoc) => batch.delete(recordDoc.ref));
        await batch.commit();
      }
      const mainBatch = writeBatch(db);
      mainBatch.delete(doc(db, "attendance", id));
      await mainBatch.commit();
      existingSession = null;
      editMode = false;
      records = new Map();
      deleteButton.hidden = true;
      await loadExistingAttendance();
      setStatus("Sesi absensi berhasil dihapus.");
    } catch (error) {
      setStatus("Sesi absensi gagal dihapus. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    } finally {
      deleteButton.disabled = false;
      deleteButton.textContent = "Hapus Absensi";
    }
  }

  async function saveAttendance() {
    const date = dateInput.value;
    const classId = classInput.value;
    const subjectId = currentSubjectId;
    if (!date || !classId || !subjectId) {
      setStatus("Pilih kelas dan tanggal.", true);
      return;
    }
    const incomplete = students.filter((student) => !records.get(student.id)?.status);
    if (incomplete.length) {
      setStatus(`${incomplete.length} siswa belum memiliki status kehadiran.`, true);
      listElement.querySelector(`[data-student-id="${incomplete[0].id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Menyimpan...";
    try {
      const id = attendanceId(date, classId, subjectId);
      const wasExisting = Boolean(existingSession);
      const submittedByName = currentSubmitterName();
      const selectedAssignment = assignments.find((item) => item.classId === classId && item.days.includes(dayForDate(date)) && item.subjectId === subjectId && (isAdmin || isSubstituteMode() || item.teacherId === profile.teacherId));
      const sessionRef = doc(db, "attendance", id);
      const sessionPayload = {
        date,
        classId,
        subjectId,
        teacherId: selectedAssignment?.teacherId || profile.teacherId || "",
        academicYear,
        createdBy: existingSession?.createdBy || profile.uid || "",
        updatedBy: profile.uid || "",
        submittedByUid: profile.uid || "",
        submittedByName,
        isSubstitute: isSubstituteMode(),
        createdAt: existingSession?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      const sessionBatch = writeBatch(db);
      sessionBatch.set(sessionRef, sessionPayload, { merge: true });
      await sessionBatch.commit();

      const existingRecordSnapshot = await getDocs(collection(db, "attendance", id, "records"));
      const currentIds = new Set(students.map((student) => student.id));
      const chunks = [];
      for (let offset = 0; offset < students.length; offset += 450) chunks.push(students.slice(offset, offset + 450));
      for (const chunk of chunks) {
        const batch = writeBatch(db);
        chunk.forEach((student) => {
          const record = records.get(student.id);
          batch.set(doc(db, "attendance", id, "records", student.id), {
            studentId: student.id,
            status: record.status,
            note: record.note || "",
            updatedAt: serverTimestamp()
          });
        });
        await batch.commit();
      }
      const deleteBatch = writeBatch(db);
      let hasDeletes = false;
      existingRecordSnapshot.forEach((snapshot) => {
        if (!currentIds.has(snapshot.id)) {
          deleteBatch.delete(snapshot.ref);
          hasDeletes = true;
        }
      });
      if (hasDeletes) await deleteBatch.commit();

      await loadExistingAttendance();
      setStatus(wasExisting ? "Absensi berhasil direvisi." : "Absensi berhasil disimpan.");
    } catch (error) {
      setStatus("Absensi gagal disimpan. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = existingSession ? "Revisi Absensi" : "Simpan Absensi";
    }
  }

  dateInput.value = localDateString();
  dayInput.value = dayForDate(dateInput.value);
  dateInput.addEventListener("change", () => {
    dayInput.value = dayForDate(dateInput.value);
    resolveAttendanceSubject();
    loadExistingAttendance();
  });
  classInput.addEventListener("change", () => {
    resolveAttendanceSubject();
    loadStudents();
  });
  substituteModeInput?.addEventListener("change", () => {
    const selectedClass = classInput.value;
    renderClassOptions(selectedClass);
    resolveAttendanceSubject();
    loadStudents();
  });
  searchInput.addEventListener("input", renderStudents);
  listElement.addEventListener("click", (event) => {
    const button = event.target.closest("[data-attendance-status]");
    if (button) setRecordStatus(button.dataset.studentId, button.dataset.attendanceStatus);
  });
  listElement.addEventListener("input", (event) => {
    const input = event.target.closest("[data-attendance-note]");
    if (input) updateRecordNote(input.dataset.attendanceNote, input.value);
  });
  presentAllButton.addEventListener("click", () => {
    students.forEach((student) => records.set(student.id, { status: "Hadir", note: records.get(student.id)?.note || "" }));
    renderStudents();
  });
  revisionButton.addEventListener("click", () => {
    editMode = true;
    revisionButton.hidden = true;
    saveButton.textContent = "Simpan Revisi";
    setControlsDisabled(false);
  });
  deleteButton?.addEventListener("click", deleteAttendance);
  saveButton.addEventListener("click", () => {
    if (existingSession && !editMode) {
      editMode = true;
      revisionButton.hidden = true;
      saveButton.textContent = "Simpan Revisi";
      setControlsDisabled(false);
      return;
    }
    saveAttendance();
  });

  loadMasterData();
}
