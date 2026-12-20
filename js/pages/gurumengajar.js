import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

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

function assignmentKey(teacherId, classId, day) {
  return [teacherId, classId, day].map((value) => String(value).replace(/[^A-Za-z0-9_-]/g, "_")).join("__");
}

function normalizeAssignment(docSnapshot) {
  const data = docSnapshot.data();
  return {
    id: docSnapshot.id,
    teacherId: typeof data.teacherId === "string" ? data.teacherId : "",
    classId: typeof data.classId === "string" ? data.classId : "",
    subjectId: typeof data.subjectId === "string" ? data.subjectId : "",
    day: Array.isArray(data.days) && data.days.length ? data.days[0] : "",
    status: typeof data.status === "string" ? data.status : "Aktif"
  };
}

export function renderGuruMengajar(profile) {
  const isAdmin = profile.role === "admin";
  return `
    <section class="master-page" aria-labelledby="guruMengajarTitle">
      <div class="master-page-header">
        <div><p class="page-eyebrow">JADWAL PENGAJARAN</p><h1 id="guruMengajarTitle" class="page-title">Guru Mengajar</h1><p class="page-description">Atur guru, kelas, hari, dan mata pelajaran yang diajar.</p></div>
        ${isAdmin ? '<button class="master-primary-button" type="button" data-gm-action="add"><span aria-hidden="true">+</span>Tambah Guru Mengajar</button>' : ""}
      </div>
      <div class="master-toolbar">
        <label class="master-search"><span class="sr-only">Cari guru mengajar</span><input id="gmSearch" type="search" placeholder="Cari guru, kelas, hari, atau mapel..." autocomplete="off"></label>
        <span id="gmCount" class="master-count">Memuat data...</span>
      </div>
      <div class="master-table-wrap"><table class="master-table"><thead><tr><th>Guru</th><th>Kelas</th><th>Hari</th><th>Mapel</th><th>Status</th>${isAdmin ? "<th>Aksi</th>" : ""}</tr></thead><tbody id="gmTableBody"><tr><td colspan="${isAdmin ? 6 : 5}" class="master-empty">Memuat data guru mengajar...</td></tr></tbody></table></div>
      <p id="gmStatusMessage" class="master-status" role="status" aria-live="polite"></p>
    </section>

    <dialog id="gmDialog" class="master-dialog">
      <form id="gmForm" class="master-dialog-form" method="dialog">
        <div class="master-dialog-header"><div><p class="page-eyebrow">GURU MENGAJAR</p><h2 id="gmDialogTitle">Tambah Guru Mengajar</h2></div><button class="master-icon-button" type="button" data-gm-action="close" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body">
          <input id="gmEditKey" type="hidden">
          <label class="master-field"><span>Guru</span><select id="gmTeacher" required><option value="">Pilih Guru</option></select></label>
          <label class="master-field"><span>Kelas</span><select id="gmClass" required><option value="">Pilih Kelas</option></select></label>
          <label class="master-field"><span>Hari</span><select id="gmDay" required><option value="">Pilih Hari</option>${DAYS.map((day) => `<option value="${day}">${day}</option>`).join("")}</select></label>
          <fieldset class="master-role-fieldset"><legend>Mata Pelajaran</legend><div id="gmSubjects"><span class="master-form-note">Memuat daftar mapel aktif...</span></div></fieldset>
          <label class="master-field"><span>Status</span><select id="gmStatus"><option value="Aktif">Aktif</option><option value="Nonaktif">Nonaktif</option></select></label>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-gm-action="close">Batal</button><button id="gmSubmitButton" class="master-primary-button" type="submit">Simpan</button></div>
      </form>
    </dialog>`;
}

export function initGuruMengajar(profile) {
  const isAdmin = profile.role === "admin";
  const tableBody = document.querySelector("#gmTableBody");
  const searchInput = document.querySelector("#gmSearch");
  const countLabel = document.querySelector("#gmCount");
  const statusLabel = document.querySelector("#gmStatusMessage");
  const dialog = document.querySelector("#gmDialog");
  const form = document.querySelector("#gmForm");
  const editKeyInput = document.querySelector("#gmEditKey");
  const teacherInput = document.querySelector("#gmTeacher");
  const classInput = document.querySelector("#gmClass");
  const dayInput = document.querySelector("#gmDay");
  const subjectContainer = document.querySelector("#gmSubjects");
  const statusInput = document.querySelector("#gmStatus");
  const submitButton = document.querySelector("#gmSubmitButton");
  let assignments = [];
  let teachers = [];
  let classes = [];
  let subjects = [];

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function teacherName(id) {
    return teachers.find((item) => item.id === id)?.name || id || "-";
  }

  function className(id) {
    return classes.find((item) => item.id === id)?.name || id || "-";
  }

  function subjectName(id) {
    return subjects.find((item) => item.id === id)?.name || id || "-";
  }

  function groupAssignments(rawAssignments) {
    const grouped = new Map();
    rawAssignments.forEach((item) => {
      const key = assignmentKey(item.teacherId, item.classId, item.day);
      if (!grouped.has(key)) {
        grouped.set(key, { key, teacherId: item.teacherId, classId: item.classId, day: item.day, status: item.status, subjectIds: [] });
      }
      const group = grouped.get(key);
      if (!group.subjectIds.includes(item.subjectId)) group.subjectIds.push(item.subjectId);
    });
    return [...grouped.values()].sort((a, b) => `${teacherName(a.teacherId)}${className(a.classId)}${a.day}`.localeCompare(`${teacherName(b.teacherId)}${className(b.classId)}${b.day}`));
  }

  function renderRows() {
    const keyword = searchInput.value.trim().toLowerCase();
    const rows = groupAssignments(assignments).filter((item) => [
      teacherName(item.teacherId), className(item.classId), item.day,
      item.subjectIds.map(subjectName).join(" "), item.status
    ].join(" ").toLowerCase().includes(keyword));
    countLabel.textContent = `${rows.length} jadwal`;
    if (!rows.length) {
      tableBody.innerHTML = `<tr><td colspan="${isAdmin ? 6 : 5}" class="master-empty">Tidak ada data guru mengajar.</td></tr>`;
      return;
    }
    tableBody.innerHTML = rows.map((item) => `<tr>
      <td data-label="Guru"><strong>${escapeHtml(teacherName(item.teacherId))}</strong></td>
      <td data-label="Kelas">${escapeHtml(className(item.classId))}</td>
      <td data-label="Hari">${escapeHtml(item.day)}</td>
      <td data-label="Mapel">${escapeHtml(item.subjectIds.map(subjectName).join(" | "))}</td>
      <td data-label="Status"><span class="master-status-pill">${escapeHtml(item.status)}</span></td>
      ${isAdmin ? `<td data-label="Aksi" class="master-actions"><button type="button" data-gm-edit="${escapeHtml(item.key)}" aria-label="Edit jadwal">Edit</button><button type="button" data-gm-delete="${escapeHtml(item.key)}" aria-label="Hapus jadwal">Hapus</button></td>` : ""}
    </tr>`).join("");
  }

  function renderOptions() {
    teacherInput.innerHTML = '<option value="">Pilih Guru</option>' + teachers.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
    classInput.innerHTML = '<option value="">Pilih Kelas</option>' + classes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
    const activeSubjects = subjects.filter((item) => item.status === "Aktif");
    subjectContainer.innerHTML = activeSubjects.length
      ? activeSubjects.map((item) => `<label><input type="checkbox" data-gm-subject="${escapeHtml(item.id)}"> ${escapeHtml(item.name)}</label>`).join("")
      : '<span class="master-form-note">Belum ada mata pelajaran aktif.</span>';
  }

  async function loadData() {
    setStatus("Memuat data guru mengajar...");
    try {
      const [assignmentSnapshot, teacherSnapshot, classSnapshot, subjectSnapshot] = await Promise.all([
        getDocs(collection(db, "teachingAssignments")),
        getDocs(collection(db, "teachers")),
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "subjects"))
      ]);
      assignments = assignmentSnapshot.docs.map(normalizeAssignment);
      teachers = teacherSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id })).sort((a, b) => a.name.localeCompare(b.name));
      classes = classSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id })).sort((a, b) => a.name.localeCompare(b.name));
      subjects = subjectSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id, status: snapshot.data().status || "Aktif" })).sort((a, b) => a.name.localeCompare(b.name));
      renderOptions();
      renderRows();
      setStatus("");
    } catch (error) {
      setStatus("Data guru mengajar gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  function openDialog(group = null) {
    form.reset();
    editKeyInput.value = group?.key || "";
    teacherInput.value = group?.teacherId || "";
    classInput.value = group?.classId || "";
    dayInput.value = group?.day || "";
    statusInput.value = group?.status || "Aktif";
    subjectContainer.querySelectorAll("[data-gm-subject]").forEach((checkbox) => {
      checkbox.checked = group?.subjectIds.includes(checkbox.dataset.gmSubject) || false;
    });
    document.querySelector("#gmDialogTitle").textContent = group ? "Edit Guru Mengajar" : "Tambah Guru Mengajar";
    submitButton.textContent = group ? "Perbarui" : "Simpan";
    dialog.showModal();
  }

  async function replaceAssignments(oldGroup, newData) {
    const batch = writeBatch(db);
    if (oldGroup) {
      const oldSnapshot = await getDocs(query(collection(db, "teachingAssignments"), where("teacherId", "==", oldGroup.teacherId)));
      oldSnapshot.docs.forEach((snapshot) => {
        const data = snapshot.data();
        const oldDay = Array.isArray(data.days) ? data.days[0] : "";
        if (data.classId === oldGroup.classId && oldDay === oldGroup.day) batch.delete(snapshot.ref);
      });
    }
    newData.subjectIds.forEach((subjectId) => {
      const id = `${assignmentKey(newData.teacherId, newData.classId, newData.day)}__${assignmentKey(subjectId, "", "")}`;
      batch.set(doc(db, "teachingAssignments", id), {
        teacherId: newData.teacherId,
        classId: newData.classId,
        subjectId,
        days: [newData.day],
        status: newData.status,
        updatedAt: serverTimestamp(),
        createdAt: oldGroup ? serverTimestamp() : serverTimestamp()
      }, { merge: true });
    });
    await batch.commit();
  }

  async function saveAssignment(event) {
    event.preventDefault();
    const teacherId = teacherInput.value;
    const classId = classInput.value;
    const day = dayInput.value;
    const subjectIds = [...subjectContainer.querySelectorAll("[data-gm-subject]:checked")].map((item) => item.dataset.gmSubject);
    if (!teacherId || !classId || !day || !subjectIds.length) {
      setStatus("Lengkapi guru, kelas, hari, dan pilih minimal satu mapel.", true);
      return;
    }
    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan...";
    try {
      const oldGroup = editKeyInput.value ? groupAssignments(assignments).find((item) => item.key === editKeyInput.value) : null;
      await replaceAssignments(oldGroup, { teacherId, classId, day, status: statusInput.value, subjectIds });
      dialog.close();
      await loadData();
      setStatus(oldGroup ? "Data guru mengajar berhasil diperbarui." : "Data guru mengajar berhasil ditambahkan.");
    } catch (error) {
      setStatus("Data guru mengajar gagal disimpan. Periksa akses atau koneksi.", true);
      console.error(error);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = editKeyInput.value ? "Perbarui" : "Simpan";
    }
  }

  async function deleteAssignment(key) {
    const group = groupAssignments(assignments).find((item) => item.key === key);
    if (!group || !window.confirm("Hapus jadwal guru mengajar ini?")) return;
    try {
      const snapshot = await getDocs(query(collection(db, "teachingAssignments"), where("teacherId", "==", group.teacherId)));
      const batch = writeBatch(db);
      snapshot.docs.forEach((item) => {
        const data = item.data();
        const day = Array.isArray(data.days) ? data.days[0] : "";
        if (data.classId === group.classId && day === group.day) batch.delete(item.ref);
      });
      await batch.commit();
      await loadData();
      setStatus("Data guru mengajar berhasil dihapus.");
    } catch (error) {
      setStatus("Data guru mengajar gagal dihapus. Periksa akses atau koneksi.", true);
      console.error(error);
    }
  }

  searchInput.addEventListener("input", renderRows);
  form.addEventListener("submit", saveAssignment);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  document.querySelectorAll("[data-gm-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.gmAction === "add") openDialog();
      if (button.dataset.gmAction === "close") dialog.close();
    });
  });
  tableBody.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-gm-edit]");
    const deleteButton = event.target.closest("[data-gm-delete]");
    const rows = groupAssignments(assignments);
    if (editButton) openDialog(rows.find((item) => item.key === editButton.dataset.gmEdit));
    if (deleteButton) deleteAssignment(deleteButton.dataset.gmDelete);
  });
  loadData();
}
