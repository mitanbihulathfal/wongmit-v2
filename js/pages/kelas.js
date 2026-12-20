import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc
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

function normalizeClass(docSnapshot) {
  const data = docSnapshot.data();
  return {
    id: docSnapshot.id,
    name: typeof data.name === "string" ? data.name : "",
    homeroomTeacherId: typeof data.homeroomTeacherId === "string" ? data.homeroomTeacherId : "",
    status: typeof data.status === "string" ? data.status : "Aktif"
  };
}

export function renderKelas(profile) {
  const isAdmin = profile.role === "admin";
  return `
    <section class="master-page" aria-labelledby="kelasTitle">
      <div class="master-page-header">
        <div>
          <p class="page-eyebrow">MASTER DATA</p>
          <h1 id="kelasTitle" class="page-title">Data Kelas</h1>
          <p class="page-description">Kelola kelas, wali kelas, dan status.</p>
        </div>
        ${isAdmin ? '<button class="master-primary-button" type="button" data-kelas-action="add"><span aria-hidden="true">+</span>Tambah Kelas</button>' : ""}
      </div>

      <div class="master-toolbar">
        <label class="master-search"><span class="sr-only">Cari kelas</span><input id="kelasSearch" type="search" placeholder="Cari ID, nama, wali, atau status..." autocomplete="off"></label>
        <span id="kelasCount" class="master-count">Memuat data...</span>
      </div>

      <div class="master-table-wrap">
        <table class="master-table">
          <thead><tr><th data-kelas-sort="id">ID</th><th data-kelas-sort="name">Nama Kelas</th><th data-kelas-sort="homeroom">Wali Kelas</th><th data-kelas-sort="status">Status</th>${isAdmin ? "<th>Aksi</th>" : ""}</tr></thead>
          <tbody id="kelasTableBody"><tr><td colspan="${isAdmin ? 5 : 4}" class="master-empty">Memuat data kelas...</td></tr></tbody>
        </table>
      </div>
      <p id="kelasStatus" class="master-status" role="status" aria-live="polite"></p>
    </section>

    <dialog id="kelasDialog" class="master-dialog">
      <form id="kelasForm" class="master-dialog-form" method="dialog">
        <div class="master-dialog-header">
          <div><p class="page-eyebrow">DATA KELAS</p><h2 id="kelasDialogTitle">Tambah Kelas</h2></div>
          <button class="master-icon-button" type="button" data-kelas-action="close" aria-label="Tutup">×</button>
        </div>
        <div class="master-dialog-body">
          <label class="master-field"><span>ID Kelas</span><input id="kelasId" type="text" maxlength="80" pattern="[A-Za-z0-9_-]+" required><small>ID menjadi dokumen Firestore dan tidak dapat diubah setelah dibuat.</small></label>
          <label class="master-field"><span>Nama Kelas</span><input id="kelasName" type="text" maxlength="120" required></label>
          <label class="master-field"><span>Wali Kelas</span><select id="kelasHomeroomTeacher"><option value="">Pilih Wali Kelas</option></select></label>
          <label class="master-field"><span>Status</span><select id="kelasStatus"><option value="Aktif">Aktif</option><option value="Nonaktif">Nonaktif</option></select></label>
        </div>
        <div class="master-dialog-footer">
          <button class="master-secondary-button" type="button" data-kelas-action="close">Batal</button>
          <button id="kelasSubmitButton" class="master-primary-button" type="submit">Simpan</button>
        </div>
      </form>
    </dialog>`;
}

export function initKelas(profile) {
  const isAdmin = profile.role === "admin";
  const tableBody = document.querySelector("#kelasTableBody");
  const searchInput = document.querySelector("#kelasSearch");
  const countLabel = document.querySelector("#kelasCount");
  const statusLabel = document.querySelector("#kelasStatus");
  const dialog = document.querySelector("#kelasDialog");
  const form = document.querySelector("#kelasForm");
  const idInput = document.querySelector("#kelasId");
  const nameInput = document.querySelector("#kelasName");
  const homeroomSelect = document.querySelector("#kelasHomeroomTeacher");
  const statusInput = document.querySelector("#kelasStatus");
  const submitButton = document.querySelector("#kelasSubmitButton");
  let classes = [];
  let teachers = [];
  let sortKey = "name";
  let sortDirection = "asc";

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function teacherName(teacherId) {
    return teachers.find((teacher) => teacher.id === teacherId)?.name || "-";
  }

  function renderRows() {
    const keyword = searchInput.value.trim().toLowerCase();
    const filtered = classes.filter((item) => [
      item.id,
      item.name,
      teacherName(item.homeroomTeacherId),
      item.status
    ].join(" ").toLowerCase().includes(keyword)).sort((a, b) => {
      const values = {
        id: a.id,
        name: a.name,
        homeroom: teacherName(a.homeroomTeacherId),
        status: a.status
      };
      const nextValues = {
        id: b.id,
        name: b.name,
        homeroom: teacherName(b.homeroomTeacherId),
        status: b.status
      };
      const comparison = String(values[sortKey]).localeCompare(String(nextValues[sortKey]), "id", { numeric: true, sensitivity: "base" });
      return sortDirection === "asc" ? comparison : -comparison;
    });

    countLabel.textContent = `${filtered.length} kelas`;
    if (!filtered.length) {
      tableBody.innerHTML = `<tr><td colspan="${isAdmin ? 5 : 4}" class="master-empty">Tidak ada data kelas.</td></tr>`;
      return;
    }

    tableBody.innerHTML = filtered.map((item) => `<tr>
      <td data-label="ID">${escapeHtml(item.id)}</td>
      <td data-label="Nama Kelas"><strong>${escapeHtml(item.name)}</strong></td>
      <td data-label="Wali Kelas">${escapeHtml(teacherName(item.homeroomTeacherId))}</td>
      <td data-label="Status"><span class="master-status-pill">${escapeHtml(item.status)}</span></td>
      ${isAdmin ? `<td data-label="Aksi" class="master-actions"><button type="button" data-kelas-edit="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.name)}">Edit</button><button type="button" data-kelas-delete="${escapeHtml(item.id)}" aria-label="Hapus ${escapeHtml(item.name)}">Hapus</button></td>` : ""}
    </tr>`).join("");
  }

  function teacherRoles(teacher) {
    const roles = [
      ...teacher.roles,
      ...teacher.legacyRoles,
      teacher.role,
      teacher.legacyRole
    ];
    return roles
      .flatMap((role) => String(role || "").split(/[;,]/))
      .map((role) => String(role || "").trim())
      .filter(Boolean);
  }

  function isHomeroomTeacher(teacher) {
    const hasRole = teacherRoles(teacher).some((role) => {
      const normalizedRole = role.toLowerCase().replace(/\s+/g, "");
      return normalizedRole === "walikelas";
    });
    return String(teacher.status).trim().toLowerCase() === "aktif" && hasRole;
  }

  function renderTeacherOptions(currentTeacherId = "") {
    const eligibleTeachers = teachers.filter(isHomeroomTeacher);
    const currentTeacher = teachers.find((teacher) => teacher.id === currentTeacherId);
    const options = currentTeacher && !eligibleTeachers.some((teacher) => teacher.id === currentTeacherId)
      ? [...eligibleTeachers, currentTeacher]
      : eligibleTeachers;

    homeroomSelect.innerHTML = '<option value="">Pilih Wali Kelas</option>' + options
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((teacher) => `<option value="${escapeHtml(teacher.id)}">${escapeHtml(teacher.name)}</option>`)
      .join("");
  }

  async function loadData() {
    setStatus("Memuat data kelas...");
    try {
      const [classSnapshot, teacherSnapshot] = await Promise.all([
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "teachers"))
      ]);
      classes = classSnapshot.docs.map(normalizeClass).sort((a, b) => a.name.localeCompare(b.name));
      teachers = teacherSnapshot.docs.map((snapshot) => {
        const data = snapshot.data();
        return {
          id: snapshot.id,
          name: data.name || snapshot.id,
          status: data.status || "Aktif",
          roles: Array.isArray(data.roles) ? data.roles : [],
          role: typeof data.role === "string" ? data.role : "",
          legacyRoles: Array.isArray(data.legacy?.roles) ? data.legacy.roles : [],
          legacyRole: typeof data.legacy?.role === "string" ? data.legacy.role : ""
        };
      }).sort((a, b) => a.name.localeCompare(b.name));
      renderTeacherOptions();
      renderRows();
      setStatus("");
    } catch (error) {
      setStatus("Data kelas gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  function openDialog(item = null) {
    form.reset();
    renderTeacherOptions(item?.homeroomTeacherId || "");
    idInput.value = item?.id || "";
    idInput.readOnly = Boolean(item);
    nameInput.value = item?.name || "";
    homeroomSelect.value = item?.homeroomTeacherId || "";
    statusInput.value = item?.status || "Aktif";
    document.querySelector("#kelasDialogTitle").textContent = item ? "Edit Kelas" : "Tambah Kelas";
    submitButton.textContent = item ? "Perbarui" : "Simpan";
    dialog.showModal();
  }

  async function saveClass(event) {
    event.preventDefault();
    const id = idInput.value.trim();
    const name = nameInput.value.trim();
    if (!id || !name) return;

    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan...";
    try {
      const classRef = doc(db, "classes", id);
      const payload = {
        name,
        homeroomTeacherId: homeroomSelect.value,
        status: statusInput.value,
        updatedAt: serverTimestamp()
      };

      if (idInput.readOnly) {
        await updateDoc(classRef, payload);
      } else {
        const existing = await getDoc(classRef);
        if (existing.exists()) throw new Error("ID kelas sudah digunakan.");
        await setDoc(classRef, {
          ...payload,
          legacy: { source: "wongmit-v2" },
          createdAt: serverTimestamp()
        });
      }
      dialog.close();
      await loadData();
      setStatus(idInput.readOnly ? "Data kelas berhasil diperbarui." : "Data kelas berhasil ditambahkan.");
    } catch (error) {
      setStatus(error.message === "ID kelas sudah digunakan." ? error.message : "Data kelas gagal disimpan. Periksa akses atau koneksi.", true);
      console.error(error);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = idInput.readOnly ? "Perbarui" : "Simpan";
    }
  }

  async function deleteClass(id) {
    const item = classes.find((entry) => entry.id === id);
    if (!item || !window.confirm(`Hapus kelas ${item.name}?`)) return;
    try {
      await deleteDoc(doc(db, "classes", id));
      await loadData();
      setStatus("Data kelas berhasil dihapus.");
    } catch (error) {
      setStatus("Data kelas gagal dihapus. Periksa akses atau koneksi.", true);
      console.error(error);
    }
  }

  searchInput.addEventListener("input", renderRows);
  document.querySelectorAll("[data-kelas-sort]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.kelasSort;
      if (sortKey === key) sortDirection = sortDirection === "asc" ? "desc" : "asc";
      else {
        sortKey = key;
        sortDirection = "asc";
      }
      renderRows();
    });
  });
  form.addEventListener("submit", saveClass);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  document.querySelectorAll("[data-kelas-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.kelasAction === "add") openDialog();
      if (button.dataset.kelasAction === "close") dialog.close();
    });
  });

  tableBody.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-kelas-edit]");
    const deleteButton = event.target.closest("[data-kelas-delete]");
    if (editButton) openDialog(classes.find((item) => item.id === editButton.dataset.kelasEdit));
    if (deleteButton) deleteClass(deleteButton.dataset.kelasDelete);
  });

  loadData();
}
