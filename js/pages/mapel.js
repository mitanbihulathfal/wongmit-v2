import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

const GROUPS = ["PAI", "Umum", "Mulok"];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function normalizeSubject(docSnapshot) {
  const data = docSnapshot.data();
  return {
    id: docSnapshot.id,
    name: typeof data.name === "string" ? data.name : "",
    group: GROUPS.includes(data.group) ? data.group : "Umum",
    status: typeof data.status === "string" ? data.status : "Aktif"
  };
}

export function renderMapel(profile) {
  const isAdmin = profile.role === "admin";
  return `
    <section class="master-page" aria-labelledby="mapelTitle">
      <div class="master-page-header">
        <div><p class="page-eyebrow">MASTER DATA</p><h1 id="mapelTitle" class="page-title">Data Mapel</h1><p class="page-description">Kelola mata pelajaran, kelompok, dan status.</p></div>
        ${isAdmin ? '<button class="master-primary-button" type="button" data-mapel-action="add"><span aria-hidden="true">+</span>Tambah Mapel</button>' : ""}
      </div>
      <div class="master-toolbar">
        <label class="master-search"><span class="sr-only">Cari mapel</span><input id="mapelSearch" type="search" placeholder="Cari nama, kelompok, atau status..." autocomplete="off"></label>
        <span id="mapelCount" class="master-count">Memuat data...</span>
      </div>
      <div class="master-table-wrap"><table class="master-table"><thead><tr><th>Nama Mapel</th><th>Kelompok</th><th>Status</th>${isAdmin ? "<th>Aksi</th>" : ""}</tr></thead><tbody id="mapelTableBody"><tr><td colspan="${isAdmin ? 4 : 3}" class="master-empty">Memuat data mapel...</td></tr></tbody></table></div>
      <p id="mapelStatusMessage" class="master-status" role="status" aria-live="polite"></p>
    </section>

    <dialog id="mapelDialog" class="master-dialog">
      <form id="mapelForm" class="master-dialog-form" method="dialog">
        <div class="master-dialog-header"><div><p class="page-eyebrow">DATA MAPEL</p><h2 id="mapelDialogTitle">Tambah Mapel</h2></div><button class="master-icon-button" type="button" data-mapel-action="close" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body">
          <input id="mapelDocId" type="hidden">
          <label class="master-field"><span>Nama Mata Pelajaran</span><input id="mapelName" type="text" maxlength="50" required></label>
          <label class="master-field"><span>Kelompok</span><select id="mapelGroup"><option value="PAI">PAI</option><option value="Umum">Umum</option><option value="Mulok">Mulok</option></select></label>
          <label class="master-field"><span>Status</span><select id="mapelStatus"><option value="Aktif">Aktif</option><option value="Nonaktif">Nonaktif</option></select></label>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-mapel-action="close">Batal</button><button id="mapelSubmitButton" class="master-primary-button" type="submit">Simpan</button></div>
      </form>
    </dialog>

    <dialog id="mapelUsageDialog" class="master-dialog">
      <div class="master-dialog-form">
        <div class="master-dialog-header"><div><p class="page-eyebrow">RELASI GURU MENGAJAR</p><h2 id="mapelUsageTitle">Mapel masih digunakan</h2></div><button class="master-icon-button" type="button" data-mapel-action="close-usage" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body"><div class="master-table-wrap"><table class="master-table"><thead><tr><th>Guru</th><th>Kelas</th><th>Hari</th></tr></thead><tbody id="mapelUsageBody"></tbody></table></div></div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-mapel-action="close-usage">Tutup</button></div>
      </div>
    </dialog>`;
}

export function initMapel(profile) {
  const isAdmin = profile.role === "admin";
  const tableBody = document.querySelector("#mapelTableBody");
  const searchInput = document.querySelector("#mapelSearch");
  const countLabel = document.querySelector("#mapelCount");
  const statusLabel = document.querySelector("#mapelStatusMessage");
  const dialog = document.querySelector("#mapelDialog");
  const usageDialog = document.querySelector("#mapelUsageDialog");
  const form = document.querySelector("#mapelForm");
  const docIdInput = document.querySelector("#mapelDocId");
  const nameInput = document.querySelector("#mapelName");
  const groupInput = document.querySelector("#mapelGroup");
  const statusInput = document.querySelector("#mapelStatus");
  const submitButton = document.querySelector("#mapelSubmitButton");
  let subjects = [];
  let teachers = new Map();
  let classes = new Map();

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function renderRows() {
    const keyword = searchInput.value.trim().toLowerCase();
    const filtered = subjects.filter((item) => [item.name, item.group, item.status].join(" ").toLowerCase().includes(keyword));
    countLabel.textContent = `${filtered.length} mapel`;
    if (!filtered.length) {
      tableBody.innerHTML = `<tr><td colspan="${isAdmin ? 4 : 3}" class="master-empty">Tidak ada data mapel.</td></tr>`;
      return;
    }
    tableBody.innerHTML = filtered.map((item) => `<tr>
      <td data-label="Nama Mapel"><strong>${escapeHtml(item.name)}</strong></td>
      <td data-label="Kelompok">${escapeHtml(item.group)}</td>
      <td data-label="Status"><span class="master-status-pill">${escapeHtml(item.status)}</span></td>
      ${isAdmin ? `<td data-label="Aksi" class="master-actions"><button type="button" data-mapel-edit="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.name)}">Edit</button><button type="button" data-mapel-delete="${escapeHtml(item.id)}" aria-label="Hapus ${escapeHtml(item.name)}">Hapus</button></td>` : ""}
    </tr>`).join("");
  }

  async function loadData() {
    setStatus("Memuat data mapel...");
    try {
      const [subjectSnapshot, teacherSnapshot, classSnapshot] = await Promise.all([
        getDocs(collection(db, "subjects")),
        getDocs(collection(db, "teachers")),
        getDocs(collection(db, "classes"))
      ]);
      subjects = subjectSnapshot.docs.map(normalizeSubject).sort((a, b) => a.name.localeCompare(b.name));
      teachers = new Map(teacherSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      classes = new Map(classSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      renderRows();
      setStatus("");
    } catch (error) {
      setStatus("Data mapel gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  function openDialog(subject = null) {
    form.reset();
    docIdInput.value = subject?.id || "";
    nameInput.value = subject?.name || "";
    groupInput.value = subject?.group || "PAI";
    statusInput.value = subject?.status || "Aktif";
    document.querySelector("#mapelDialogTitle").textContent = subject ? "Edit Mapel" : "Tambah Mapel";
    submitButton.textContent = subject ? "Perbarui" : "Simpan";
    dialog.showModal();
  }

  async function saveSubject(event) {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan...";
    try {
      const existingId = docIdInput.value;
      const payload = { name, group: groupInput.value, status: statusInput.value, updatedAt: serverTimestamp() };
      if (existingId) {
        await updateDoc(doc(db, "subjects", existingId), payload);
      } else {
        const subjectRef = doc(collection(db, "subjects"));
        await setDoc(subjectRef, { ...payload, legacy: { source: "wongmit-v2" }, createdAt: serverTimestamp() });
      }
      dialog.close();
      await loadData();
      setStatus(existingId ? "Data mapel berhasil diperbarui." : "Data mapel berhasil ditambahkan.");
    } catch (error) {
      setStatus("Data mapel gagal disimpan. Periksa akses atau koneksi.", true);
      console.error(error);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = docIdInput.value ? "Perbarui" : "Simpan";
    }
  }

  async function deleteSubject(id) {
    const subject = subjects.find((item) => item.id === id);
    if (!subject || !window.confirm(`Hapus mapel ${subject.name}?`)) return;
    try {
      const assignmentSnapshot = await getDocs(query(collection(db, "teachingAssignments"), where("subjectId", "==", id)));
      if (!assignmentSnapshot.empty) {
        document.querySelector("#mapelUsageTitle").textContent = `${subject.name} masih digunakan`;
        document.querySelector("#mapelUsageBody").innerHTML = assignmentSnapshot.docs.map((snapshot) => {
          const data = snapshot.data();
          const day = Array.isArray(data.days) ? data.days.join(", ") : "-";
          return `<tr><td>${escapeHtml(teachers.get(data.teacherId) || data.teacherId || "-")}</td><td>${escapeHtml(classes.get(data.classId) || data.classId || "-")}</td><td>${escapeHtml(day)}</td></tr>`;
        }).join("");
        usageDialog.showModal();
        return;
      }
      const batch = writeBatch(db);
      batch.delete(doc(db, "subjects", id));
      await batch.commit();
      await loadData();
      setStatus("Data mapel berhasil dihapus.");
    } catch (error) {
      setStatus("Data mapel gagal dihapus. Periksa akses atau koneksi.", true);
      console.error(error);
    }
  }

  searchInput.addEventListener("input", renderRows);
  form.addEventListener("submit", saveSubject);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  usageDialog.addEventListener("click", (event) => { if (event.target === usageDialog) usageDialog.close(); });
  document.querySelectorAll("[data-mapel-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.mapelAction === "add") openDialog();
      if (button.dataset.mapelAction === "close") dialog.close();
      if (button.dataset.mapelAction === "close-usage") usageDialog.close();
    });
  });
  tableBody.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-mapel-edit]");
    const deleteButton = event.target.closest("[data-mapel-delete]");
    if (editButton) openDialog(subjects.find((item) => item.id === editButton.dataset.mapelEdit));
    if (deleteButton) deleteSubject(deleteButton.dataset.mapelDelete);
  });
  loadData();
}
