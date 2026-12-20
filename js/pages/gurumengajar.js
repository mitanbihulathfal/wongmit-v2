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
const GM_IMPORT_HEADERS = ["Nama Guru", "Kelas", "Hari", "Mapel", "Status"];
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

function splitList(value) {
  return normalizeText(value).split(/[;,]/).map((item) => normalizeText(item)).filter(Boolean);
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
        ${isAdmin ? '<div class="master-action-group"><button class="master-primary-button" type="button" data-gm-action="add"><span aria-hidden="true">+</span>Tambah Guru Mengajar</button><button class="master-secondary-button" type="button" data-gm-action="import"><span aria-hidden="true">⇩</span>Import Massal</button></div>' : ""}
      </div>
      <div class="master-toolbar">
        <label class="master-search"><span class="sr-only">Cari guru mengajar</span><input id="gmSearch" type="search" placeholder="Cari guru, kelas, hari, atau mapel..." autocomplete="off"></label>
        <span id="gmCount" class="master-count">Memuat data...</span>
      </div>
      <div class="master-table-wrap"><table class="master-table"><thead><tr><th data-gm-sort="teacher">Guru</th><th data-gm-sort="class">Kelas</th><th data-gm-sort="day">Hari</th><th data-gm-sort="subjects">Mapel</th><th data-gm-sort="status">Status</th>${isAdmin ? "<th>Aksi</th>" : ""}</tr></thead><tbody id="gmTableBody"><tr><td colspan="${isAdmin ? 6 : 5}" class="master-empty">Memuat data guru mengajar...</td></tr></tbody></table></div>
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
    </dialog>

    <dialog id="gmImportDialog" class="master-dialog master-dialog-wide">
      <div class="master-dialog-form">
        <div class="master-dialog-header"><div><p class="page-eyebrow">IMPORT MASSAL</p><h2>Import Guru Mengajar</h2></div><button class="master-icon-button" type="button" data-gm-action="close-import" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body">
          <button id="gmTemplateButton" class="master-secondary-button" type="button">Download Template Excel (.xlsx)</button>
          <label class="master-field"><span>Unggah CSV/XLS/XLSX</span><input id="gmImportFile" type="file" accept=".csv,.xls,.xlsx"></label>
          <label class="master-field"><span>Atau tempel CSV</span><textarea id="gmPasteCsv" rows="7" placeholder="Nama Guru,Kelas,Hari,Mapel,Status"></textarea><small>Contoh 1 baris: Fiyadillah Jazuli,6A,Senin,Matematika;IPAS,Aktif</small><small>Hari dan Mapel dapat dipisahkan titik koma (;) atau koma (,).</small></label>
          <div id="gmImportPreview" class="master-import-preview"><span>Preview akan muncul setelah file atau CSV diproses.</span></div>
          <div id="gmImportReport" class="master-import-preview" hidden></div>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-gm-action="close-import">Batal</button><button id="gmImportButton" class="master-primary-button" type="button" disabled>Import Jadwal</button></div>
      </div>
    </dialog>`;
}

export function initGuruMengajar(profile) {
  const isAdmin = profile.role === "admin";
  const tableBody = document.querySelector("#gmTableBody");
  const searchInput = document.querySelector("#gmSearch");
  const countLabel = document.querySelector("#gmCount");
  const statusLabel = document.querySelector("#gmStatusMessage");
  const dialog = document.querySelector("#gmDialog");
  const importDialog = document.querySelector("#gmImportDialog");
  const form = document.querySelector("#gmForm");
  const editKeyInput = document.querySelector("#gmEditKey");
  const teacherInput = document.querySelector("#gmTeacher");
  const classInput = document.querySelector("#gmClass");
  const dayInput = document.querySelector("#gmDay");
  const subjectContainer = document.querySelector("#gmSubjects");
  const statusInput = document.querySelector("#gmStatus");
  const submitButton = document.querySelector("#gmSubmitButton");
  const importFile = document.querySelector("#gmImportFile");
  const pasteCsv = document.querySelector("#gmPasteCsv");
  const importPreview = document.querySelector("#gmImportPreview");
  const importReport = document.querySelector("#gmImportReport");
  const importButton = document.querySelector("#gmImportButton");
  const templateButton = document.querySelector("#gmTemplateButton");
  let assignments = [];
  let importRows = [];
  let importValidationErrors = 0;
  let sortKey = "teacher";
  let sortDirection = "asc";
  let teachers = [];
  let classes = [];
  let subjects = [];

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function findByName(items, name) {
    const normalizedName = normalizeText(name).toLowerCase();
    return items.find((item) => normalizeText(item.name).toLowerCase() === normalizedName);
  }

  function validateImportRows(rows) {
    if (!rows.length) throw new Error("Tidak ada data untuk dipreview.");
    const firstRow = rows[0].slice(0, 5).map((value) => normalizeText(value).toLowerCase());
    const hasHeader = firstRow.join("|") === GM_IMPORT_HEADERS.map((value) => value.toLowerCase()).join("|");
    const dataRows = hasHeader ? rows.slice(1) : rows;
    if (!dataRows.length) throw new Error("Tidak ada baris guru mengajar setelah header.");

    const valid = [];
    const errors = [];
    dataRows.forEach((row, index) => {
      const teacher = findByName(teachers, row[0]);
      const classData = findByName(classes, row[1]);
      const days = splitList(row[2]).map((day) => DAYS.find((option) => option.toLowerCase() === day.toLowerCase())).filter(Boolean);
      const subjectRaw = row.length > 5 ? row.slice(3, -1).join(",") : row[3];
      const subjectNames = splitList(subjectRaw);
      const subjectIds = subjectNames.map((name) => findByName(subjects, name)?.id).filter(Boolean);
      const statusRaw = normalizeText(row[row.length - 1]).replace(/[.\s]+$/g, "");
      const status = ["Aktif", "Nonaktif"].find((option) => option.toLowerCase() === statusRaw.toLowerCase()) || "";
      const rowErrors = [];
      if (!teacher) rowErrors.push("Nama Guru tidak ditemukan");
      if (!classData) rowErrors.push("Kelas tidak ditemukan");
      if (!days.length) rowErrors.push("Hari tidak valid");
      if (!subjectIds.length) rowErrors.push("Mapel tidak ditemukan");
      if (subjectIds.length !== subjectNames.length) rowErrors.push("Ada Mapel yang tidak ditemukan");
      if (!status) rowErrors.push("Status harus Aktif atau Nonaktif");
      if (rowErrors.length) {
        errors.push({ row: hasHeader ? index + 2 : index + 1, message: rowErrors.join(", ") });
      } else {
        valid.push({ teacherId: teacher.id, classId: classData.id, days, subjectIds, status });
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
      GM_IMPORT_HEADERS,
      ["Fiyadillah Jazuli", "6A", "Senin", "Matematika;IPAS", "Aktif"]
    ]);
    sheet["!cols"] = [{ wch: 24 }, { wch: 14 }, { wch: 16 }, { wch: 28 }, { wch: 12 }];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, "Guru Mengajar");
    const output = window.XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    downloadBlob(new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "TEMPLATE_IMPORT_GURU_MENGAJAR.xlsx");
  }

  async function importAssignments() {
    if (!importRows.length) return;
    importButton.disabled = true;
    importButton.textContent = "Mengimpor...";
    let success = 0;
    let skipped = 0;
    let failed = importValidationErrors;
    try {
      const existing = new Set(assignments.map((item) => `${item.teacherId}|${item.classId}|${item.day}|${item.subjectId}`));
      const operations = [];
      importRows.forEach((item) => {
        let hasNew = false;
        item.days.forEach((day) => {
          item.subjectIds.forEach((subjectId) => {
            const key = `${item.teacherId}|${item.classId}|${day}|${subjectId}`;
            if (existing.has(key)) return;
            existing.add(key);
            hasNew = true;
            operations.push({
              teacherId: item.teacherId,
              classId: item.classId,
              day,
              subjectId,
              status: item.status
            });
          });
        });
        if (hasNew) success += 1;
        else skipped += 1;
      });

      for (let offset = 0; offset < operations.length; offset += BATCH_SIZE) {
        const batch = writeBatch(db);
        const chunk = operations.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((item) => {
          const id = `${assignmentKey(item.teacherId, item.classId, item.day)}__${assignmentKey(item.subjectId, "", "")}`;
          batch.set(doc(db, "teachingAssignments", id), {
            teacherId: item.teacherId,
            classId: item.classId,
            subjectId: item.subjectId,
            days: [item.day],
            status: item.status,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }, { merge: true });
        });
        await batch.commit();
      }
      await loadData();
      importReport.hidden = false;
      importReport.innerHTML = `<strong>Berhasil ${success}</strong> · Dilewati ${skipped} · Gagal ${failed}`;
      setStatus(`Import guru mengajar selesai: ${success} berhasil, ${skipped} dilewati, ${failed} gagal.`);
    } catch (error) {
      failed = importValidationErrors + importRows.length - success - skipped;
      setStatus(`Import guru mengajar selesai: ${success} berhasil, ${skipped} dilewati, ${failed} gagal.`, true);
      console.error(error);
    } finally {
      importButton.disabled = false;
      importButton.textContent = "Import Jadwal";
    }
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
    ].join(" ").toLowerCase().includes(keyword)).sort((a, b) => {
      const values = {
        teacher: teacherName(a.teacherId),
        class: className(a.classId),
        day: a.day,
        subjects: a.subjectIds.map(subjectName).join(" | "),
        status: a.status
      };
      const nextValues = {
        teacher: teacherName(b.teacherId),
        class: className(b.classId),
        day: b.day,
        subjects: b.subjectIds.map(subjectName).join(" | "),
        status: b.status
      };
      const comparison = String(values[sortKey]).localeCompare(String(nextValues[sortKey]), "id", { numeric: true, sensitivity: "base" });
      return sortDirection === "asc" ? comparison : -comparison;
    });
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
  document.querySelectorAll("[data-gm-sort]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.gmSort;
      if (sortKey === key) sortDirection = sortDirection === "asc" ? "desc" : "asc";
      else {
        sortKey = key;
        sortDirection = "asc";
      }
      renderRows();
    });
  });
  form.addEventListener("submit", saveAssignment);
  importFile.addEventListener("change", () => readImportFile(importFile.files[0]).catch((error) => {
    importPreview.textContent = error.message;
    importButton.disabled = true;
  }));
  pasteCsv.addEventListener("input", () => showImportPreview(parseCsv(pasteCsv.value)));
  templateButton.addEventListener("click", downloadTemplate);
  importButton.addEventListener("click", importAssignments);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  importDialog.addEventListener("click", (event) => { if (event.target === importDialog) importDialog.close(); });
  document.querySelectorAll("[data-gm-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.gmAction === "add") openDialog();
      if (button.dataset.gmAction === "close") dialog.close();
      if (button.dataset.gmAction === "import") {
        importFile.value = "";
        pasteCsv.value = "";
        importRows = [];
        importValidationErrors = 0;
        importPreview.textContent = "Preview akan muncul setelah file atau CSV diproses.";
        importReport.hidden = true;
        importButton.disabled = true;
        importButton.textContent = "Import Jadwal";
        importDialog.showModal();
      }
      if (button.dataset.gmAction === "close-import") importDialog.close();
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
