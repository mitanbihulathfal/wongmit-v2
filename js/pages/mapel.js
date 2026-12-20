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
const MAPEL_IMPORT_HEADERS = ["Nama Mapel", "Kelompok", "Status"];
const BATCH_SIZE = 450;

function normalizeText(value) {
  return String(value ?? "").trim();
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const next = text[index + 1];
    if (character === '"') {
      if (quoted && next === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && next === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => normalizeText(value)));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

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
        ${isAdmin ? '<div class="master-action-group"><button class="master-primary-button" type="button" data-mapel-action="add"><span aria-hidden="true">+</span>Tambah Mapel</button><button class="master-secondary-button" type="button" data-mapel-action="import"><span aria-hidden="true">⇩</span>Import Massal</button></div>' : ""}
      </div>
      <div class="master-toolbar">
        <label class="master-search"><span class="sr-only">Cari mapel</span><input id="mapelSearch" type="search" placeholder="Cari nama, kelompok, atau status..." autocomplete="off"></label>
        <span id="mapelCount" class="master-count">Memuat data...</span>
      </div>
      <div class="master-table-wrap"><table class="master-table"><thead><tr><th data-mapel-sort="name">Nama Mapel</th><th data-mapel-sort="group">Kelompok</th><th data-mapel-sort="status">Status</th>${isAdmin ? "<th>Aksi</th>" : ""}</tr></thead><tbody id="mapelTableBody"><tr><td colspan="${isAdmin ? 4 : 3}" class="master-empty">Memuat data mapel...</td></tr></tbody></table></div>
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
    </dialog>

    <dialog id="mapelImportDialog" class="master-dialog master-dialog-wide">
      <div class="master-dialog-form">
        <div class="master-dialog-header"><div><p class="page-eyebrow">IMPORT MASSAL</p><h2>Import Data Mapel</h2></div><button class="master-icon-button" type="button" data-mapel-action="close-import" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body">
          <button id="mapelTemplateButton" class="master-secondary-button" type="button">Download Template Excel (.xlsx)</button>
          <label class="master-field"><span>Unggah CSV/XLS/XLSX</span><input id="mapelImportFile" type="file" accept=".csv,.xls,.xlsx"></label>
          <label class="master-field"><span>Atau tempel CSV</span><textarea id="mapelPasteCsv" rows="7" placeholder="Nama Mapel,Kelompok,Status"></textarea><small>Contoh 1 baris: Bahasa Indonesia,Umum,Aktif</small><small>Header boleh disertakan atau dihapus. Kelompok: PAI, Umum, atau Mulok.</small></label>
          <div id="mapelImportPreview" class="master-import-preview"><span>Preview akan muncul setelah file atau CSV diproses.</span></div>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-mapel-action="close-import">Batal</button><button id="mapelImportButton" class="master-primary-button" type="button" disabled>Import Mapel</button></div>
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
  const importDialog = document.querySelector("#mapelImportDialog");
  const form = document.querySelector("#mapelForm");
  const docIdInput = document.querySelector("#mapelDocId");
  const nameInput = document.querySelector("#mapelName");
  const groupInput = document.querySelector("#mapelGroup");
  const statusInput = document.querySelector("#mapelStatus");
  const submitButton = document.querySelector("#mapelSubmitButton");
  const importFile = document.querySelector("#mapelImportFile");
  const pasteCsv = document.querySelector("#mapelPasteCsv");
  const importPreview = document.querySelector("#mapelImportPreview");
  const importButton = document.querySelector("#mapelImportButton");
  const templateButton = document.querySelector("#mapelTemplateButton");
  let subjects = [];
  let importRows = [];
  let importValidationErrors = 0;
  let sortKey = "name";
  let sortDirection = "asc";
  let teachers = new Map();
  let classes = new Map();

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function validateImportRows(rows) {
    if (!rows.length) throw new Error("Tidak ada data untuk dipreview.");
    const firstRow = rows[0].slice(0, 3).map((value) => normalizeText(value).toLowerCase());
    const hasHeader = firstRow.join("|") === MAPEL_IMPORT_HEADERS.map((value) => value.toLowerCase()).join("|");
    const dataRows = hasHeader ? rows.slice(1) : rows;
    if (!dataRows.length) throw new Error("Tidak ada baris mapel setelah header.");

    const existingNames = new Set(subjects.map((item) => item.name.toLowerCase()));
    const inputNames = new Set();
    const valid = [];
    const errors = [];
    dataRows.forEach((row, index) => {
      const name = normalizeText(row[0]);
      const groupRaw = normalizeText(row[1]);
      const group = GROUPS.find((option) => option.toLowerCase() === groupRaw.toLowerCase()) || "";
      const status = normalizeText(row[2]).replace(/[.\s]+$/g, "");
      const normalizedName = name.toLowerCase();
      const rowErrors = [];
      if (!name) rowErrors.push("Nama Mapel wajib diisi");
      if (!group) rowErrors.push("Kelompok harus PAI, Umum, atau Mulok");
      if (!["Aktif", "Nonaktif"].some((option) => option.toLowerCase() === status.toLowerCase())) rowErrors.push("Status harus Aktif atau Nonaktif");
      if (existingNames.has(normalizedName) || inputNames.has(normalizedName)) rowErrors.push("Nama Mapel duplikat");
      if (rowErrors.length) {
        errors.push({ row: hasHeader ? index + 2 : index + 1, message: rowErrors.join(", ") });
      } else {
        valid.push({
          name,
          group,
          status: ["Aktif", "Nonaktif"].find((option) => option.toLowerCase() === status.toLowerCase())
        });
        inputNames.add(normalizedName);
      }
    });
    return { valid, errors };
  }

  function showImportPreview(rows) {
    try {
      const result = validateImportRows(rows);
      importRows = result.valid;
      importValidationErrors = result.errors.length;
      importButton.disabled = !importRows.length;
      importPreview.innerHTML = `<strong>${result.valid.length} valid</strong> · ${result.errors.length} error<br>${result.errors.slice(0, 6).map((item) => `Baris ${item.row}: ${escapeHtml(item.message)}`).join("<br>")}`;
    } catch (error) {
      importRows = [];
      importValidationErrors = 1;
      importButton.disabled = true;
      importPreview.innerHTML = escapeHtml(error.message);
    }
  }

  async function readImportFile(file) {
    if (!file) return;
    const extension = file.name.toLowerCase().split(".").pop();
    if (extension === "csv") {
      showImportPreview(parseCsv(await file.text()));
      return;
    }
    if (!window.XLSX) {
      importPreview.textContent = "Parser Excel belum tersedia. Gunakan CSV atau muat ulang halaman.";
      importButton.disabled = true;
      return;
    }
    const workbook = window.XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    showImportPreview(window.XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, raw: false }));
  }

  function downloadTemplate() {
    if (!window.XLSX) {
      importPreview.textContent = "Parser Excel belum tersedia. Muat ulang halaman lalu coba lagi.";
      return;
    }
    const sheet = window.XLSX.utils.aoa_to_sheet([
      MAPEL_IMPORT_HEADERS,
      ["Bahasa Indonesia", "Umum", "Aktif"]
    ]);
    sheet["!cols"] = [{ wch: 24 }, { wch: 14 }, { wch: 12 }];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, "Data Mapel");
    const output = window.XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    downloadBlob(new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "TEMPLATE_IMPORT_MAPEL.xlsx");
  }

  async function importSubjects() {
    if (!importRows.length) return;
    importButton.disabled = true;
    importButton.textContent = "Mengimpor...";
    let success = 0;
    let skipped = 0;
    let failed = importValidationErrors;
    try {
      const existingNames = new Set(subjects.map((item) => item.name.toLowerCase()));
      for (let offset = 0; offset < importRows.length; offset += BATCH_SIZE) {
        const batch = writeBatch(db);
        const chunk = importRows.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((item) => {
          if (existingNames.has(item.name.toLowerCase())) {
            skipped += 1;
            return;
          }
          batch.set(doc(collection(db, "subjects")), {
            name: item.name,
            group: item.group,
            status: item.status,
            legacy: { source: "wongmit-v2-import" },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          existingNames.add(item.name.toLowerCase());
          success += 1;
        });
        await batch.commit();
      }
      await loadData();
      importPreview.innerHTML = `<strong>Berhasil ${success}</strong> · Dilewati ${skipped} · Gagal ${failed}`;
      setStatus(`Import mapel selesai: ${success} berhasil, ${skipped} dilewati, ${failed} gagal.`);
    } catch (error) {
      failed = importValidationErrors + importRows.length - success - skipped;
      importPreview.innerHTML = `<strong>Berhasil ${success}</strong> · Dilewati ${skipped} · Gagal ${failed}`;
      setStatus(`Import mapel selesai: ${success} berhasil, ${skipped} dilewati, ${failed} gagal.`, true);
      console.error(error);
    } finally {
      importButton.disabled = false;
      importButton.textContent = "Import Mapel";
    }
  }

  function renderRows() {
    const keyword = searchInput.value.trim().toLowerCase();
    const filtered = subjects.filter((item) => [item.name, item.group, item.status].join(" ").toLowerCase().includes(keyword)).sort((a, b) => {
      const comparison = String(a[sortKey]).localeCompare(String(b[sortKey]), "id", { numeric: true, sensitivity: "base" });
      return sortDirection === "asc" ? comparison : -comparison;
    });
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
  document.querySelectorAll("[data-mapel-sort]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.mapelSort;
      if (sortKey === key) sortDirection = sortDirection === "asc" ? "desc" : "asc";
      else {
        sortKey = key;
        sortDirection = "asc";
      }
      renderRows();
    });
  });
  form.addEventListener("submit", saveSubject);
  importFile.addEventListener("change", () => readImportFile(importFile.files[0]).catch((error) => {
    importPreview.textContent = error.message;
    importButton.disabled = true;
  }));
  pasteCsv.addEventListener("input", () => showImportPreview(parseCsv(pasteCsv.value)));
  templateButton.addEventListener("click", downloadTemplate);
  importButton.addEventListener("click", importSubjects);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  usageDialog.addEventListener("click", (event) => { if (event.target === usageDialog) usageDialog.close(); });
  importDialog.addEventListener("click", (event) => { if (event.target === importDialog) importDialog.close(); });
  document.querySelectorAll("[data-mapel-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.mapelAction === "add") openDialog();
      if (button.dataset.mapelAction === "close") dialog.close();
      if (button.dataset.mapelAction === "close-usage") usageDialog.close();
      if (button.dataset.mapelAction === "import") {
        importFile.value = "";
        pasteCsv.value = "";
        importRows = [];
        importValidationErrors = 0;
        importPreview.textContent = "Preview akan muncul setelah file atau CSV diproses.";
        importButton.disabled = true;
        importButton.textContent = "Import Mapel";
        importDialog.showModal();
      }
      if (button.dataset.mapelAction === "close-import") importDialog.close();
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
