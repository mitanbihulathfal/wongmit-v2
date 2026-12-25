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
import { centeredHeaderLogoPlacement } from "../export-layout.js";
import { printWithDocumentLabel } from "../print-utils.js";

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

function semesterValueForExport(value) {
  return String(value || "-").replace(/^semester\s+/i, "").toLocaleUpperCase("id");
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

async function fetchLogoBuffer(url) {
  if (!url) return null;
  try {
    const response = await fetch(new URL(url, document.baseURI).href, { mode: "cors" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const isPng = blob.type.includes("png") || (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47);
    const isJpeg = blob.type.includes("jpeg") || blob.type.includes("jpg") || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff);
    if (!isPng && !isJpeg) return null;
    return { buffer, extension: isJpeg ? "jpeg" : "png" };
  } catch {
    return null;
  }
}

async function createProfessionalWorkbook({
  title,
  schoolName,
  schoolAddress,
  periodLabel,
  meta,
  headers,
  rows,
  sheetName,
  logoUrl,
  creator
}) {
  if (!window.ExcelJS) throw new Error("ExcelJS belum tersedia.");
  const workbook = new window.ExcelJS.Workbook();
  workbook.creator = creator || "WONG MIT";
  const sheet = workbook.addWorksheet(sheetName, { views: [{ showGridLines: false }] });
  const columnCount = headers.length;

  sheet.mergeCells("A1:B3");
  sheet.mergeCells(1, 3, 1, columnCount);
  sheet.mergeCells(2, 3, 2, columnCount);
  sheet.mergeCells(3, 3, 3, columnCount);
  sheet.mergeCells(4, 1, 4, columnCount);
  sheet.getCell("C1").value = title;
  sheet.getCell("C2").value = schoolName;
  sheet.getCell("C3").value = periodLabel;
  sheet.getCell("A4").value = schoolAddress || "-";
  ["C1", "C2", "C3", "A4"].forEach((address) => {
    sheet.getCell(address).alignment = { horizontal: "center", vertical: "middle" };
  });
  sheet.getCell("C1").font = { name: "Cambria", size: 14, bold: true, color: { argb: "FF1E3A5F" } };
  sheet.getCell("C2").font = { name: "Cambria", size: 12, bold: true, color: { argb: "FF1E3A5F" } };
  sheet.getCell("C3").font = { name: "Cambria", size: 10, bold: true, color: { argb: "FF1E3A5F" } };
  sheet.getCell("A4").font = { name: "Cambria", size: 9, bold: true, color: { argb: "FF1E3A5F" } };
  sheet.getCell("A4").alignment = { horizontal: "center", vertical: "middle" };
  for (let column = 1; column <= columnCount; column += 1) {
    sheet.getCell(4, column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D2B0" } };
  }
  sheet.getRow(1).height = 25;
  sheet.getRow(2).height = 22;
  sheet.getRow(3).height = 25;
  sheet.getRow(4).height = 13;
  sheet.getRow(5).height = 8;
  sheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };

  let logoAdded = false;
  let logoData = null;
  try {
    logoData = await fetchLogoBuffer(logoUrl) || await fetchLogoBuffer(new URL("./assets/logo-sekolah.png", document.baseURI).href);
  } catch {
    // Logo tidak wajib; export tetap dilanjutkan.
  }

  const metadataCells = [
    ["A6", "B6", "C6", "D6", "Kelas"], ["E6", "E6", "F6", columnCount, "Periode"],
    ["A7", "B7", "C7", "D7", "Jumlah"], ["E7", "E7", "F7", columnCount, "Tanggal Export"]
  ];
  metadataCells.forEach(([labelStart, labelEnd, valueStart, valueEnd, label]) => {
    if (labelStart !== labelEnd) sheet.mergeCells(`${labelStart}:${labelEnd}`);
    const row = Number(valueStart.match(/\d+/)[0]);
    const valueEndAddress = typeof valueEnd === "number" ? `${sheet.getColumn(valueEnd).letter}${row}` : valueEnd;
    if (valueStart !== valueEndAddress) sheet.mergeCells(`${valueStart}:${valueEndAddress}`);
    const labelCell = sheet.getCell(labelStart);
    labelCell.value = label;
    labelCell.font = { name: "Cambria", bold: true, color: { argb: "FF0F2942" } };
    labelCell.alignment = { vertical: "middle", horizontal: "left" };
    const valueCell = sheet.getCell(valueStart);
    valueCell.value = `: ${meta[label] ?? "-"}`;
    valueCell.font = { name: "Cambria", color: { argb: "FF0F2942" } };
    valueCell.alignment = { vertical: "middle", horizontal: "left", shrinkToFit: true };
  });
  [6, 7].forEach((row) => { sheet.getRow(row).height = 20; });

  sheet.mergeCells(8, 1, 8, columnCount);
  sheet.getCell("A8").value = `Diekspor oleh : ${meta["Diekspor oleh"] || "-"}`;
  sheet.getCell("A8").font = { name: "Cambria", size: 10, italic: true, color: { argb: "FF0F2942" } };
  sheet.getCell("A8").alignment = { horizontal: "right", vertical: "middle" };
  sheet.getRow(8).height = 18;

  const headerRow = 9;
  headers.forEach((header, index) => {
    const cell = sheet.getCell(headerRow, index + 1);
    cell.value = header;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
    cell.font = { name: "Cambria", bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });
  sheet.getRow(headerRow).height = 22;

  rows.forEach((rowValues, rowIndex) => {
    const rowNumber = headerRow + rowIndex + 1;
    rowValues.forEach((value, columnIndex) => {
      const cell = sheet.getCell(rowNumber, columnIndex + 1);
      cell.value = value;
      cell.alignment = { vertical: "middle", horizontal: columnIndex === 0 ? "center" : "left", shrinkToFit: true };
      if (columnIndex === 1) cell.numFmt = "@";
      cell.font = { name: "Cambria", color: { argb: "FF0F2942" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowIndex % 2 ? "FFEEF3FA" : "FFFFFFFF" } };
    });
  });
  const lastRow = headerRow + rows.length;
  for (let row = headerRow + 1; row <= lastRow; row += 1) sheet.getRow(row).height = 18;
  for (let row = headerRow; row <= lastRow; row += 1) {
    for (let column = 1; column <= columnCount; column += 1) {
      sheet.getCell(row, column).border = {
        top: { style: "thin", color: { argb: "FF94A3B8" } },
        left: { style: "thin", color: { argb: "FF94A3B8" } },
        bottom: { style: "thin", color: { argb: "FF94A3B8" } },
        right: { style: "thin", color: { argb: "FF94A3B8" } }
      };
    }
  }
  sheet.views = [{ state: "frozen", ySplit: headerRow }];
  sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  sheet.columns.forEach((column, index) => {
    const longest = Math.max(
      String(headers[index] || "").length,
      ...rows.map((row) => String(row[index] ?? "").length)
    );
    column.width = index === 0 ? 5.5 : Math.max(longest + 3, index === 4 ? 18 : 12);
  });
  if (logoData) {
    try {
      const imageId = workbook.addImage({ buffer: logoData.buffer, extension: logoData.extension });
      sheet.addImage(imageId, centeredHeaderLogoPlacement(sheet));
      logoAdded = true;
    } catch {
      // Logo tidak wajib; export tetap dilanjutkan.
    }
  }
  sheet.eachRow((row) => row.eachCell((cell) => {
    cell.font = { ...(cell.font || {}), name: "Cambria" };
  }));
  try {
    return await workbook.xlsx.writeBuffer();
  } catch (error) {
    if (!logoAdded) throw error;
    sheet.getImages().forEach((image) => sheet.removeImage(image.imageId));
    return workbook.xlsx.writeBuffer();
  }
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
  const normalizedRole = String(profile.role || "").trim().toLowerCase();
  const isAdmin = normalizedRole === "admin";
  const canManage = isAdmin || normalizedRole === "kepala sekolah";
  return `
    <section class="master-page" aria-labelledby="siswaTitle">
      <div class="master-page-header">
        <div><p class="page-eyebrow">MASTER DATA</p><h1 id="siswaTitle" class="page-title">Data Siswa</h1><p class="page-description">Kelola identitas siswa, kelas, dan status.</p></div>
        <div class="master-action-group"><button class="master-secondary-button" type="button" data-siswa-action="export"><span aria-hidden="true">⇩</span>Download / Export</button>${canManage ? '<button class="master-primary-button" type="button" data-siswa-action="add"><span aria-hidden="true">+</span>Tambah Siswa</button><button class="master-secondary-button" type="button" data-siswa-action="import">Import Massal</button>' : ""}</div>
      </div>
      <div class="master-toolbar master-filter-toolbar">
        <label class="master-search"><span class="sr-only">Cari siswa</span><input id="siswaSearch" type="search" placeholder="Cari nama atau NISN..." autocomplete="off"></label>
        <label class="master-filter"><span>Kelas</span><select id="siswaClassFilter"><option value="">Semua Kelas</option></select></label>
        <label class="master-filter"><span>Status</span><select id="siswaStatusFilter"><option value="">Semua Status</option>${STATUS_OPTIONS.map((status) => `<option value="${status}">${status}</option>`).join("")}</select></label>
        <span id="siswaCount" class="master-count">Memuat data...</span>
      </div>
      <div class="master-table-wrap"><table class="master-table"><thead><tr><th data-siswa-sort="id">ID</th><th data-siswa-sort="nisn">NISN</th><th data-siswa-sort="name">Nama Siswa</th><th data-siswa-sort="gender">JK</th><th data-siswa-sort="birthPlace">Tempat Lahir</th><th data-siswa-sort="birthDate">Tanggal Lahir</th><th data-siswa-sort="className">Kelas</th><th data-siswa-sort="status">Status</th>${canManage ? "<th>Aksi</th>" : ""}</tr></thead><tbody id="siswaTableBody"><tr><td colspan="${canManage ? 9 : 8}" class="master-empty">Memuat data siswa...</td></tr></tbody></table></div>
      <p id="siswaStatusMessage" class="master-status" role="status" aria-live="polite"></p>
    </section>

    <div id="siswaPrintArea" class="siswa-print-area" aria-hidden="true"></div>

    <dialog id="siswaExportDialog" class="master-dialog">
      <div class="master-dialog-form">
        <div class="master-dialog-header"><div><p class="page-eyebrow">EXPORT DATA SISWA</p><h2>Download Data Siswa</h2></div><button class="master-icon-button" type="button" data-siswa-action="close-export" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body">
          <label class="master-field"><span>Pilih Kelas</span><select id="siswaExportClass"><option value="">Semua Kelas</option></select></label>
          <p class="master-form-note">Excel memuat format tabel lengkap. PDF menggunakan area cetak ber-header madrasah dan dapat disimpan melalui dialog Print.</p>
        </div>
        <div class="master-dialog-footer"><button id="siswaExportExcelButton" class="master-primary-button" type="button">Download Excel (.xlsx)</button><button id="siswaExportPdfButton" class="master-secondary-button" type="button">Download PDF</button></div>
      </div>
    </dialog>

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
  const normalizedRole = String(profile.role || "").trim().toLowerCase();
  const isAdmin = normalizedRole === "admin";
  const canManage = isAdmin || normalizedRole === "kepala sekolah";
  const tableBody = document.querySelector("#siswaTableBody");
  const searchInput = document.querySelector("#siswaSearch");
  const classFilter = document.querySelector("#siswaClassFilter");
  const statusFilter = document.querySelector("#siswaStatusFilter");
  const countLabel = document.querySelector("#siswaCount");
  const statusLabel = document.querySelector("#siswaStatusMessage");
  const dialog = document.querySelector("#siswaDialog");
  const importDialog = document.querySelector("#siswaImportDialog");
  const exportDialog = document.querySelector("#siswaExportDialog");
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
  const exportClassFilter = document.querySelector("#siswaExportClass");
  const exportExcelButton = document.querySelector("#siswaExportExcelButton");
  const exportPdfButton = document.querySelector("#siswaExportPdfButton");
  const printArea = document.querySelector("#siswaPrintArea");
  let students = [];
  let classes = [];
  let importRows = [];
  let academicYear = "";
  let semester = "";
  let sortKey = "className";
  let sortDirection = "asc";

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function className(classId) {
    return classes.find((item) => item.id === classId)?.name || classId || "-";
  }

  function sortValue(item, key) {
    if (key === "className") return className(item.classId);
    return item[key] || "";
  }

  function formatExportDate(value) {
    const date = normalizeDate(value);
    if (!date) return normalizeText(value);
    const [year, month, day] = date.split("-");
    return `${day}/${month}/${year}`;
  }

  function getExportRows(classId) {
    return students
      .filter((item) => !classId || item.classId === classId)
      .sort((a, b) => className(a.classId).localeCompare(className(b.classId), "id", { numeric: true }) || a.name.localeCompare(b.name, "id"))
      .map((item, index) => [
        index + 1,
        item.nisn,
        item.name,
        item.birthPlace,
        formatExportDate(item.birthDate),
        item.gender,
        className(item.classId),
        item.status
      ]);
  }

  async function exportExcel() {
    const classId = exportClassFilter.value;
    const rows = getExportRows(classId);
    const selectedClass = classId ? className(classId) : "Semua Kelas";
    const exportedAt = new Date().toLocaleString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).replace(" pukul ", ", ") + " WIB";
    exportExcelButton.disabled = true;
    exportExcelButton.textContent = "Memproses...";
    try {
      const [schoolSnapshot, systemSnapshot] = await Promise.all([
        getDoc(doc(db, "settings", "school")),
        getDoc(doc(db, "settings", "system"))
      ]);
      const schoolData = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      const systemData = systemSnapshot.exists() ? systemSnapshot.data() : {};
      const creator = typeof systemData.appName === "string" && systemData.appName.trim() ? systemData.appName.trim() : "WONG MIT";
      const output = await createProfessionalWorkbook({
        title: "DATA SISWA",
        schoolName: schoolData.name || "MIS TANBIHUL ATHFAL",
        schoolAddress: schoolData.address || "",
        periodLabel: `SEMESTER ${semesterValueForExport(semester)} TAHUN AJARAN ${(academicYear || "-").toLocaleUpperCase("id")}`,
        meta: {
          "Kelas": selectedClass,
          "Jumlah": `${rows.length} siswa`,
          "Periode": "Data siswa",
          "Tanggal Export": exportedAt,
          "Diekspor oleh": profile.displayName || "-"
        },
        headers: ["No", "NISN", "Nama", "Tempat Lahir", "Tanggal Lahir", "JK", "Kelas", "Status"],
        rows,
        sheetName: "Data Siswa",
        logoUrl: schoolData.schoolLogoDataUrl || "",
        creator
      });
      downloadBlob(new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `Data_Siswa_${classId || "SemuaKelas"}.xlsx`);
      setStatus("Export Excel berhasil dibuat.");
    } catch (error) {
      setStatus(error.message || "Export Excel gagal dibuat.", true);
      console.error(error);
    } finally {
      exportExcelButton.disabled = false;
      exportExcelButton.textContent = "Download Excel (.xlsx)";
    }
  }

  async function exportPdf() {
    const classId = exportClassFilter.value;
    const rows = getExportRows(classId);
    const selectedClass = classId ? className(classId) : "Semua Kelas";
    exportPdfButton.disabled = true;
    exportPdfButton.textContent = "Menyiapkan PDF...";
    try {
      const schoolSnapshot = await getDoc(doc(db, "settings", "school"));
      const schoolData = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      const schoolName = schoolData.name || "MIS TANBIHUL ATHFAL";
      const logoUrl = schoolData.schoolLogoDataUrl || "./assets/logo-sekolah.png";
      const exportedAt = new Date().toLocaleString("id-ID", {
        day: "2-digit",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      }).replace(" pukul ", ", ") + " WIB";
      printArea.innerHTML = `
        <header class="print-letterhead"><div class="print-letterhead-top"><img src="${escapeHtml(new URL(logoUrl, document.baseURI).href)}" alt="Logo madrasah"><div class="print-letterhead-content"><h1>DATA SISWA</h1><h2>${escapeHtml(schoolName)}</h2><p class="print-academic-line">SEMESTER ${escapeHtml(semesterValueForExport(semester))} TAHUN AJARAN ${escapeHtml((academicYear || "-").toLocaleUpperCase("id"))}</p></div></div><p class="print-school-address">${escapeHtml(schoolData.address || "-")}</p></header>
        <div class="print-export-meta"><span><strong>Kelas :</strong> ${escapeHtml(selectedClass)}</span><span><strong>Periode :</strong> Data siswa</span><span><strong>Jumlah :</strong> ${rows.length} siswa</span><span><strong>Tanggal Export :</strong> ${escapeHtml(exportedAt)}</span></div>
        <p class="rekap-exported-by">Diekspor oleh : ${escapeHtml(profile.displayName || "-")}</p>
        <table><thead><tr><th>No</th><th>NISN</th><th>Nama</th><th>Tempat Lahir</th><th>Tanggal Lahir</th><th>JK</th><th>Kelas</th><th>Status</th></tr></thead><tbody>${rows.map((row) => `<tr>${row.map((value) => `<td>${escapeHtml(value)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      const logo = printArea.querySelector("img");
      if (logo && !logo.complete) await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
      if (logo?.complete && logo.naturalWidth === 0) logo.src = new URL("./assets/logo-sekolah.png", document.baseURI).href;
      if (logo && !logo.complete) await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
      printWithDocumentLabel(`DATA SISWA · ${schoolName} · SEMESTER ${semesterValueForExport(semester)} ${academicYear || "-"}`);
      setStatus("Area cetak PDF siap. Gunakan opsi Save as PDF pada dialog Print.");
    } catch (error) {
      setStatus("PDF gagal disiapkan. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    } finally {
      exportPdfButton.disabled = false;
      exportPdfButton.textContent = "Download PDF";
    }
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
    }).sort((a, b) => {
      const comparison = String(sortValue(a, sortKey)).localeCompare(String(sortValue(b, sortKey)), "id", { numeric: true, sensitivity: "base" });
      if (comparison) return sortDirection === "asc" ? comparison : -comparison;
      const secondary = a.name.localeCompare(b.name, "id", { numeric: true, sensitivity: "base" });
      return sortDirection === "asc" ? secondary : -secondary;
    });
    countLabel.textContent = `${filtered.length} siswa`;
    if (!filtered.length) {
      tableBody.innerHTML = `<tr><td colspan="${canManage ? 9 : 8}" class="master-empty">Tidak ada data siswa.</td></tr>`;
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
      ${canManage ? `<td data-label="Aksi" class="master-actions"><button type="button" data-siswa-edit="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.name)}">Edit</button><button type="button" data-siswa-delete="${escapeHtml(item.id)}" aria-label="Hapus ${escapeHtml(item.name)}">Hapus</button></td>` : ""}
    </tr>`).join("");
  }

  function renderClassOptions() {
    const options = classes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
    classInput.innerHTML = '<option value="">Pilih Kelas</option>' + options;
    classFilter.innerHTML = '<option value="">Semua Kelas</option>' + options;
    exportClassFilter.innerHTML = '<option value="">Semua Kelas</option>' + options;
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
      const academicData = academicSnapshot.exists() ? academicSnapshot.data() : {};
      academicYear = typeof academicData.academicYear === "string" ? academicData.academicYear : "";
      semester = typeof academicData.semester === "string" ? academicData.semester.trim() : "";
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
  document.querySelectorAll("[data-siswa-sort]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.siswaSort;
      if (sortKey === key) sortDirection = sortDirection === "asc" ? "desc" : "asc";
      else {
        sortKey = key;
        sortDirection = "asc";
      }
      renderRows();
    });
  });
  form.addEventListener("submit", saveStudent);
  importFile.addEventListener("change", () => readImportFile(importFile.files[0]).catch((error) => {
    importPreview.textContent = error.message;
    importButton.disabled = true;
  }));
  pasteCsv.addEventListener("input", () => showImportPreview(parseCsv(pasteCsv.value)));
  templateButton.addEventListener("click", downloadTemplate);
  importButton.addEventListener("click", importStudents);
  exportExcelButton.addEventListener("click", exportExcel);
  exportPdfButton.addEventListener("click", exportPdf);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  importDialog.addEventListener("click", (event) => { if (event.target === importDialog) importDialog.close(); });
  exportDialog.addEventListener("click", (event) => { if (event.target === exportDialog) exportDialog.close(); });

  document.querySelectorAll("[data-siswa-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.siswaAction === "add") openDialog();
      if (button.dataset.siswaAction === "export") {
        exportClassFilter.value = "";
        exportDialog.showModal();
      }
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
      if (button.dataset.siswaAction === "close-export") exportDialog.close();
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
