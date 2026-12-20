import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

const IMPORT_HEADERS = ["ID", "NISN", "Nama Siswa", "JK", "Tempat Lahir", "Tanggal Lahir", "Kelas", "Status"];
const STATUS_OPTIONS = ["Aktif", "Lulus", "Mutasi"];
const BATCH_SIZE = 450;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function normalizeText(value) {
  return String(value ?? "").trim();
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

function normalizeDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  const text = normalizeText(value);
  let match = text.match(/^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return "";
  }
  match = text.match(/^([0-9]{1,2})\/([0-9]{1,2})\/([0-9]{2})$/);
  if (match) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    const year = 2000 + Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return "";
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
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

function normalizeStudent(docSnapshot) {
  const data = docSnapshot.data();
  return {
    id: docSnapshot.id,
    nisn: typeof data.nisn === "string" ? data.nisn : "",
    name: typeof data.name === "string" ? data.name : "",
    gender: typeof data.gender === "string" ? data.gender : "L",
    birthPlace: typeof data.birthPlace === "string" ? data.birthPlace : "",
    birthDate: typeof data.birthDate === "string" ? data.birthDate : "",
    classId: typeof data.classId === "string" ? data.classId : "",
    status: typeof data.status === "string" ? data.status : "Aktif"
  };
}

export function renderSiswa(profile) {
  const isAdmin = profile.role === "admin";
  return `
    <section class="master-page" aria-labelledby="siswaTitle">
      <div class="master-page-header">
        <div><p class="page-eyebrow">MASTER DATA</p><h1 id="siswaTitle" class="page-title">Data Siswa</h1><p class="page-description">Kelola identitas siswa, kelas, dan status.</p></div>
        ${isAdmin ? '<div class="master-action-group"><button class="master-primary-button" type="button" data-siswa-action="add"><span aria-hidden="true">+</span>Tambah Siswa</button><button class="master-secondary-button" type="button" data-siswa-action="import">Import Massal</button></div>' : ""}
      </div>
      <div class="master-toolbar master-filter-toolbar">
        <label class="master-search"><span class="sr-only">Cari siswa</span><input id="siswaSearch" type="search" placeholder="Cari nama atau NISN..." autocomplete="off"></label>
        <label class="master-filter"><span>Kelas</span><select id="siswaClassFilter"><option value="">Semua Kelas</option></select></label>
        <label class="master-filter"><span>Status</span><select id="siswaStatusFilter"><option value="">Semua Status</option>${STATUS_OPTIONS.map((status) => `<option value="${status}">${status}</option>`).join("")}</select></label>
        <span id="siswaCount" class="master-count">Memuat data...</span>
      </div>
      <div class="master-table-wrap"><table class="master-table"><thead><tr><th>ID</th><th>NISN</th><th>Nama Siswa</th><th>JK</th><th>Tempat Lahir</th><th>Tanggal Lahir</th><th>Kelas</th><th>Status</th>${isAdmin ? "<th>Aksi</th>" : ""}</tr></thead><tbody id="siswaTableBody"><tr><td colspan="${isAdmin ? 9 : 8}" class="master-empty">Memuat data siswa...</td></tr></tbody></table></div>
      <p id="siswaStatusMessage" class="master-status" role="status" aria-live="polite"></p>
    </section>

    <dialog id="siswaDialog" class="master-dialog">
      <form id="siswaForm" class="master-dialog-form" method="dialog">
        <div class="master-dialog-header"><div><p class="page-eyebrow">DATA SISWA</p><h2 id="siswaDialogTitle">Tambah Siswa</h2></div><button class="master-icon-button" type="button" data-siswa-action="close" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body">
          <label class="master-field"><span>ID Siswa</span><input id="siswaId" type="text" maxlength="80" pattern="[A-Za-z0-9_-]+" required><small>ID menjadi dokumen Firestore dan tidak dapat diubah saat edit.</small></label>
          <label class="master-field"><span>NISN</span><input id="siswaNisn" type="text" maxlength="30" required></label>
          <label class="master-field"><span>Nama Siswa</span><input id="siswaName" type="text" maxlength="120" required></label>
          <label class="master-field"><span>Jenis Kelamin</span><select id="siswaGender"><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></label>
          <label class="master-field"><span>Tempat Lahir</span><input id="siswaBirthPlace" type="text" maxlength="80"></label>
          <label class="master-field"><span>Tanggal Lahir</span><input id="siswaBirthDate" type="date"></label>
          <label class="master-field"><span>Kelas</span><select id="siswaClass" required><option value="">Pilih Kelas</option></select></label>
          <label class="master-field"><span>Status</span><select id="siswaStatus">${STATUS_OPTIONS.map((status) => `<option value="${status}">${status}</option>`).join("")}</select></label>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-siswa-action="close">Batal</button><button id="siswaSubmitButton" class="master-primary-button" type="submit">Simpan</button></div>
      </form>
    </dialog>

    <dialog id="siswaImportDialog" class="master-dialog master-dialog-wide">
      <div class="master-dialog-form">
        <div class="master-dialog-header"><div><p class="page-eyebrow">IMPORT MASSAL</p><h2>Import Data Siswa</h2></div><button class="master-icon-button" type="button" data-siswa-action="close-import" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body">
          <button id="siswaTemplateButton" class="master-secondary-button" type="button">Download Template Excel (.xlsx)</button>
          <label class="master-field"><span>Unggah CSV/XLS/XLSX</span><input id="siswaImportFile" type="file" accept=".csv,.xls,.xlsx"></label>
          <label class="master-field"><span>Atau tempel CSV</span><textarea id="siswaPasteCsv" rows="7" placeholder="ID,NISN,Nama Siswa,JK,Tempat Lahir,Tanggal Lahir,Kelas,Status"></textarea><small>Contoh 1 baris: S001,0012345678,Contoh Siswa,L,Jakarta,02/01/2020,Nama Kelas,Aktif</small><small>Header boleh disertakan atau dihapus. Gunakan koma sebagai pemisah dan tanda kutip untuk nilai yang mengandung koma.</small></label>
          <div id="siswaImportPreview" class="master-import-preview"><span>Preview akan muncul setelah file atau CSV diproses.</span></div>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-siswa-action="close-import">Batal</button><button id="siswaImportButton" class="master-primary-button" type="button" disabled>Import</button></div>
      </div>
    </dialog>`;
}

export function initSiswa(profile) {
  const isAdmin = profile.role === "admin";
  const tableBody = document.querySelector("#siswaTableBody");
  const searchInput = document.querySelector("#siswaSearch");
  const classFilter = document.querySelector("#siswaClassFilter");
  const statusFilter = document.querySelector("#siswaStatusFilter");
  const countLabel = document.querySelector("#siswaCount");
  const statusLabel = document.querySelector("#siswaStatusMessage");
  const dialog = document.querySelector("#siswaDialog");
  const importDialog = document.querySelector("#siswaImportDialog");
  const form = document.querySelector("#siswaForm");
  const idInput = document.querySelector("#siswaId");
  const nisnInput = document.querySelector("#siswaNisn");
  const nameInput = document.querySelector("#siswaName");
  const genderInput = document.querySelector("#siswaGender");
  const birthPlaceInput = document.querySelector("#siswaBirthPlace");
  const birthDateInput = document.querySelector("#siswaBirthDate");
  const classInput = document.querySelector("#siswaClass");
  const statusInput = document.querySelector("#siswaStatus");
  const submitButton = document.querySelector("#siswaSubmitButton");
  const importFile = document.querySelector("#siswaImportFile");
  const pasteCsv = document.querySelector("#siswaPasteCsv");
  const importPreview = document.querySelector("#siswaImportPreview");
  const importButton = document.querySelector("#siswaImportButton");
  const templateButton = document.querySelector("#siswaTemplateButton");
  let students = [];
  let classes = [];
  let importRows = [];
  let academicYear = "";

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function className(classId) {
    return classes.find((item) => item.id === classId)?.name || classId || "-";
  }

  function renderRows() {
    const keyword = searchInput.value.trim().toLowerCase();
    const classValue = classFilter.value;
    const statusValue = statusFilter.value;
    const filtered = students.filter((item) => {
      const matchesText = [item.id, item.nisn, item.name, className(item.classId)].join(" ").toLowerCase().includes(keyword);
      const matchesClass = !classValue || item.classId === classValue;
      const matchesStatus = !statusValue || item.status === statusValue;
      return matchesText && matchesClass && matchesStatus;
    }).sort((a, b) => className(a.classId).localeCompare(className(b.classId), "id", { numeric: true }) || a.name.localeCompare(b.name, "id"));
    countLabel.textContent = `${filtered.length} siswa`;
    if (!filtered.length) {
      tableBody.innerHTML = `<tr><td colspan="${isAdmin ? 9 : 8}" class="master-empty">Tidak ada data siswa.</td></tr>`;
      return;
    }
    tableBody.innerHTML = filtered.map((item) => `<tr>
      <td data-label="ID">${escapeHtml(item.id)}</td>
      <td data-label="NISN">${escapeHtml(item.nisn)}</td>
      <td data-label="Nama Siswa"><strong>${escapeHtml(item.name)}</strong></td>
      <td data-label="JK">${escapeHtml(item.gender)}</td>
      <td data-label="Tempat Lahir">${escapeHtml(item.birthPlace)}</td>
      <td data-label="Tanggal Lahir">${escapeHtml(item.birthDate || "-")}</td>
      <td data-label="Kelas">${escapeHtml(className(item.classId))}</td>
      <td data-label="Status"><span class="master-status-pill">${escapeHtml(item.status)}</span></td>
      ${isAdmin ? `<td data-label="Aksi" class="master-actions"><button type="button" data-siswa-edit="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.name)}">Edit</button><button type="button" data-siswa-delete="${escapeHtml(item.id)}" aria-label="Hapus ${escapeHtml(item.name)}">Hapus</button></td>` : ""}
    </tr>`).join("");
  }

  function renderClassOptions() {
    const options = classes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
    classInput.innerHTML = '<option value="">Pilih Kelas</option>' + options;
    classFilter.innerHTML = '<option value="">Semua Kelas</option>' + options;
  }

  async function loadData() {
    setStatus("Memuat data siswa...");
    try {
      const [studentSnapshot, classSnapshot, academicSnapshot] = await Promise.all([
        getDocs(collection(db, "students")),
        getDocs(collection(db, "classes")),
        getDoc(doc(db, "settings", "academic"))
      ]);
      students = studentSnapshot.docs.map(normalizeStudent);
      academicYear = academicSnapshot.exists() && typeof academicSnapshot.data().academicYear === "string"
        ? academicSnapshot.data().academicYear
        : "";
      classes = classSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id })).sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true }));
      renderClassOptions();
      renderRows();
      setStatus("");
    } catch (error) {
      setStatus("Data siswa gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  function openDialog(student = null) {
    form.reset();
    idInput.value = student?.id || "";
    idInput.readOnly = Boolean(student);
    nisnInput.value = student?.nisn || "";
    nameInput.value = student?.name || "";
    genderInput.value = student?.gender || "L";
    birthPlaceInput.value = student?.birthPlace || "";
    birthDateInput.value = student?.birthDate || "";
    classInput.value = student?.classId || "";
    statusInput.value = student?.status || "Aktif";
    document.querySelector("#siswaDialogTitle").textContent = student ? "Edit Siswa" : "Tambah Siswa";
    submitButton.textContent = student ? "Perbarui" : "Simpan";
    dialog.showModal();
  }

  async function saveStudent(event) {
    event.preventDefault();
    const id = normalizeText(idInput.value);
    const nisn = normalizeText(nisnInput.value);
    const name = normalizeText(nameInput.value);
    if (!id || !nisn || !name || !classInput.value) {
      setStatus("ID, NISN, Nama, dan Kelas wajib diisi.", true);
      return;
    }
    if (students.some((item) => item.id !== id && item.nisn === nisn)) {
      setStatus("NISN sudah digunakan oleh siswa lain.", true);
      return;
    }
    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan...";
    try {
      const payload = {
        nisn,
        name,
        gender: genderInput.value,
        birthPlace: normalizeText(birthPlaceInput.value),
        birthDate: birthDateInput.value,
        classId: classInput.value,
        academicYear,
        status: statusInput.value,
        updatedAt: serverTimestamp()
      };
      if (idInput.readOnly) {
        await updateDoc(doc(db, "students", id), payload);
      } else {
        const existing = await getDoc(doc(db, "students", id));
        if (existing.exists()) throw new Error("ID siswa sudah digunakan.");
        await setDoc(doc(db, "students", id), { ...payload, legacy: { source: "wongmit-v2" }, createdAt: serverTimestamp() });
      }
      dialog.close();
      await loadData();
      setStatus(idInput.readOnly ? "Data siswa berhasil diperbarui." : "Data siswa berhasil ditambahkan.");
    } catch (error) {
      setStatus(error.message === "ID siswa sudah digunakan." ? error.message : "Data siswa gagal disimpan. Periksa akses atau koneksi.", true);
      console.error(error);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = idInput.readOnly ? "Perbarui" : "Simpan";
    }
  }

  async function deleteStudent(id) {
    const student = students.find((item) => item.id === id);
    if (!student || !window.confirm(`Hapus siswa ${student.name}?`)) return;
    try {
      await deleteDoc(doc(db, "students", id));
      await loadData();
      setStatus("Data siswa berhasil dihapus.");
    } catch (error) {
      setStatus("Data siswa gagal dihapus. Periksa akses atau koneksi.", true);
      console.error(error);
    }
  }

  function validateImportRows(rows) {
    if (!rows.length) throw new Error("Tidak ada data untuk dipreview.");
    const firstRow = rows[0].slice(0, 8).map((value) => normalizeText(value).toLowerCase());
    const hasHeader = firstRow.join("|") === IMPORT_HEADERS.map((value) => value.toLowerCase()).join("|");
    const dataRows = hasHeader ? rows.slice(1) : rows;
    if (!dataRows.length) throw new Error("Tidak ada baris siswa setelah header.");
    const classLookup = new Map();
    classes.forEach((item) => {
      classLookup.set(item.id.toLowerCase(), item.id);
      classLookup.set(item.name.toLowerCase(), item.id);
    });
    const existingIds = new Set(students.map((item) => item.id));
    const existingNisn = new Set(students.map((item) => item.nisn));
    const inputIds = new Set();
    const inputNisn = new Set();
    const valid = [];
    const errors = [];
    dataRows.forEach((row, index) => {
      const id = normalizeText(row[0]);
      const nisn = normalizeText(row[1]);
      const name = normalizeText(row[2]);
      const gender = normalizeText(row[3]).toUpperCase();
      const birthPlace = normalizeText(row[4]);
      const birthDate = normalizeDate(row[5]);
      const classId = classLookup.get(normalizeText(row[6]).toLowerCase()) || "";
      const status = normalizeText(row[7]).replace(/[.\s]+$/g, "");
      const rowErrors = [];
      if (!id || !nisn || !name || !classId || !birthDate || !["L", "P"].includes(gender) || !STATUS_OPTIONS.includes(status)) rowErrors.push("field wajib/format tidak valid");
      if (existingIds.has(id) || inputIds.has(id)) rowErrors.push("ID duplikat");
      if (existingNisn.has(nisn) || inputNisn.has(nisn)) rowErrors.push("NISN duplikat");
      if (rowErrors.length) {
        errors.push({ row: hasHeader ? index + 2 : index + 1, message: rowErrors.join(", ") });
      } else {
        valid.push({ id, nisn, name, gender, birthPlace, birthDate, classId, status });
        inputIds.add(id);
        inputNisn.add(nisn);
      }
    });
    return { valid, errors };
  }

  function showImportPreview(rows) {
    try {
      const result = validateImportRows(rows);
      importRows = result.valid;
      importButton.disabled = !importRows.length;
      importPreview.innerHTML = `<strong>${result.valid.length} valid</strong> · ${result.errors.length} error<br>${result.errors.slice(0, 5).map((item) => `Baris ${item.row}: ${escapeHtml(item.message)}`).join("<br>")}`;
    } catch (error) {
      importRows = [];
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
    showImportPreview(window.XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, raw: false, dateNF: "yyyy-mm-dd" }));
  }

  function downloadTemplate() {
    if (!window.XLSX) {
      importPreview.textContent = "Parser Excel belum tersedia. Muat ulang halaman lalu coba lagi.";
      return;
    }
    const exampleClass = classes[0]?.name || "Nama Kelas";
    const sheet = window.XLSX.utils.aoa_to_sheet([
      IMPORT_HEADERS,
      ["S001", "0012345678", "Contoh Siswa", "L", "Jakarta", "02/01/2020", exampleClass, "Aktif"]
    ]);
    sheet["!cols"] = [
      { wch: 12 }, { wch: 16 }, { wch: 24 }, { wch: 8 },
      { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 12 }
    ];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, "Data Siswa");
    const output = window.XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    downloadBlob(new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "TEMPLATE_IMPORT_SISWA.xlsx");
  }

  async function importStudents() {
    if (!importRows.length) return;
    importButton.disabled = true;
    importButton.textContent = "Mengimpor...";
    try {
      let imported = 0;
      for (let offset = 0; offset < importRows.length; offset += BATCH_SIZE) {
        const batch = writeBatch(db);
        const chunk = importRows.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((item) => {
          batch.set(doc(db, "students", item.id), {
            nisn: item.nisn,
            name: item.name,
            gender: item.gender,
            birthPlace: item.birthPlace,
            birthDate: item.birthDate,
            classId: item.classId,
            academicYear,
            status: item.status,
            legacy: { source: "wongmit-v2-import" },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        });
        await batch.commit();
        imported += chunk.length;
      }
      importDialog.close();
      await loadData();
      setStatus(`${imported} siswa berhasil diimport.`);
    } catch (error) {
      setStatus("Import gagal. Periksa koneksi atau akses Firestore.", true);
      console.error(error);
    } finally {
      importButton.disabled = false;
      importButton.textContent = "Import";
    }
  }

  searchInput.addEventListener("input", renderRows);
  classFilter.addEventListener("change", renderRows);
  statusFilter.addEventListener("change", renderRows);
  form.addEventListener("submit", saveStudent);
  importFile.addEventListener("change", () => readImportFile(importFile.files[0]).catch((error) => {
    importPreview.textContent = error.message;
    importButton.disabled = true;
  }));
  pasteCsv.addEventListener("input", () => showImportPreview(parseCsv(pasteCsv.value)));
  templateButton.addEventListener("click", downloadTemplate);
  importButton.addEventListener("click", importStudents);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  importDialog.addEventListener("click", (event) => { if (event.target === importDialog) importDialog.close(); });

  document.querySelectorAll("[data-siswa-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.siswaAction === "add") openDialog();
      if (button.dataset.siswaAction === "import") {
        importFile.value = "";
        pasteCsv.value = "";
        importRows = [];
        importPreview.textContent = "Preview akan muncul setelah file atau CSV diproses.";
        importButton.disabled = true;
        importDialog.showModal();
      }
      if (button.dataset.siswaAction === "close") dialog.close();
      if (button.dataset.siswaAction === "close-import") importDialog.close();
    });
  });

  tableBody.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-siswa-edit]");
    const deleteButton = event.target.closest("[data-siswa-delete]");
    if (editButton) openDialog(students.find((item) => item.id === editButton.dataset.siswaEdit));
    if (deleteButton) deleteStudent(deleteButton.dataset.siswaDelete);
  });

  loadData();
}
