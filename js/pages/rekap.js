import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { centeredHeaderLogoPlacement } from "../export-layout.js";
import { printWithDocumentLabel } from "../print-utils.js";

const STATUS_OPTIONS = ["Hadir", "Sakit", "Izin", "Alpa"];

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

function monthRange(monthValue) {
  if (!/^\d{4}-\d{2}$/.test(monthValue)) return null;
  const [year, month] = monthValue.split("-").map(Number);
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  return { start, end: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}` };
}

function calculateKeterangan(persentase) {
  if (persentase === 100) return "Sempurna";
  if (persentase >= 95) return "Sangat Baik";
  if (persentase >= 90) return "Baik";
  if (persentase >= 85) return "Cukup Baik";
  if (persentase >= 75) return "Perlu Peningkatan";
  if (persentase >= 50) return "Perlu Perhatian";
  return "Perlu Tindak Lanjut";
}

function normalizeClass(docSnapshot) {
  const data = docSnapshot.data();
  return {
    id: docSnapshot.id,
    name: typeof data.name === "string" ? data.name : "",
    status: typeof data.status === "string" ? data.status : "Aktif",
    homeroomTeacherId: typeof data.homeroomTeacherId === "string" ? data.homeroomTeacherId : ""
  };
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
    return {
      buffer,
      extension: isJpeg ? "jpeg" : "png"
    };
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
  exportedBy,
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
    ["A6", "B6", "C6", "D6", "Guru"], ["E6", "E6", "F6", columnCount, "Periode"],
    ["A7", "B7", "C7", "D7", "Kelas"], ["E7", "E7", "F7", columnCount, "Tanggal Export"]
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
  sheet.getRow(6).height = 20;
  sheet.getRow(7).height = 20;

  sheet.mergeCells(8, 1, 8, columnCount);
  sheet.getCell("A8").value = `Diekspor oleh : ${exportedBy || "-"}`;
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
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: columnCount } };
  sheet.views = [{ state: "frozen", ySplit: headerRow }];
  sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  sheet.columns.forEach((column, index) => {
    const longest = Math.max(String(headers[index] || "").length, ...rows.map((row) => String(row[index] ?? "").length));
    column.width = Math.max(longest + 4, index === 0 ? 6 : index === 4 ? 18 : 12);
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

export function renderRekap(profile) {
  return `
    <section class="rekap-page" aria-labelledby="rekapTitle">
      <div class="rekap-header-row">
        <div><p class="page-eyebrow">RINGKASAN ABSENSI</p><h1 id="rekapTitle" class="page-title">Rekapitulasi Absensi</h1><p class="page-description">Ringkasan kehadiran per siswa berdasarkan periode dan filter yang dipilih.</p></div>
        <span id="rekapAccessLabel" class="master-count"></span>
      </div>

      <div class="rekap-filter-grid">
        <label class="master-field"><span>Periode</span><select id="rekapPeriodMode"><option value="month">Bulan</option><option value="range">Rentang Tanggal</option></select></label>
        <label id="rekapMonthField" class="master-field"><span>Bulan</span><input id="rekapMonth" type="month"></label>
        <label id="rekapStartField" class="master-field" hidden><span>Tanggal Mulai</span><input id="rekapStart" type="date"></label>
        <label id="rekapEndField" class="master-field" hidden><span>Tanggal Akhir</span><input id="rekapEnd" type="date"></label>
        <label class="master-field"><span>Kelas</span><select id="rekapClass"><option value="">Semua Kelas</option></select></label>
        <label class="master-field"><span>Guru</span><select id="rekapTeacher"><option value="">Semua Guru</option></select></label>
        <label class="master-field"><span>Mata Pelajaran</span><select id="rekapSubject"><option value="">Semua Mapel</option></select></label>
        <label class="master-field"><span>Siswa</span><input id="rekapStudentSearch" list="rekapStudentOptions" placeholder="Ketik nama siswa..."><datalist id="rekapStudentOptions"></datalist></label>
      </div>

      <div class="rekap-actions">
        <button id="rekapLoadButton" class="master-primary-button" type="button">Tampilkan Rekap</button>
        <button id="rekapExcelButton" class="master-secondary-button" type="button" disabled>Export Excel</button>
        <button id="rekapPdfButton" class="master-secondary-button" type="button" disabled>Download PDF</button>
      </div>
      <p id="rekapStatus" class="master-status" role="status" aria-live="polite"></p>

      <div id="rekapSummary" class="rekap-summary-grid"></div>
      <div class="master-table-wrap rekap-table-wrap">
        <table class="master-table rekap-table">
          <thead><tr><th>No</th><th data-rekap-sort="name">Nama Siswa</th><th data-rekap-sort="className">Kelas</th><th data-rekap-sort="hadir">Hadir</th><th data-rekap-sort="sakit">Sakit</th><th data-rekap-sort="izin">Izin</th><th data-rekap-sort="alpa">Alpa</th><th data-rekap-sort="persentase">%</th><th data-rekap-sort="keterangan">Keterangan</th></tr></thead>
          <tbody id="rekapTableBody"><tr><td colspan="9" class="master-empty">Pilih filter lalu tampilkan rekap.</td></tr></tbody>
        </table>
      </div>
    </section>
    <div id="rekapPrintArea" class="rekap-print-area" aria-hidden="true"></div>`;
}

export function initRekap(profile) {
  const periodMode = document.querySelector("#rekapPeriodMode");
  const monthField = document.querySelector("#rekapMonthField");
  const monthInput = document.querySelector("#rekapMonth");
  const startField = document.querySelector("#rekapStartField");
  const startInput = document.querySelector("#rekapStart");
  const endField = document.querySelector("#rekapEndField");
  const endInput = document.querySelector("#rekapEnd");
  const classInput = document.querySelector("#rekapClass");
  const subjectInput = document.querySelector("#rekapSubject");
  const teacherInput = document.querySelector("#rekapTeacher");
  const studentInput = document.querySelector("#rekapStudentSearch");
  const studentDatalist = document.querySelector("#rekapStudentOptions");
  const loadButton = document.querySelector("#rekapLoadButton");
  const excelButton = document.querySelector("#rekapExcelButton");
  const pdfButton = document.querySelector("#rekapPdfButton");
  const printArea = document.querySelector("#rekapPrintArea");
  const statusLabel = document.querySelector("#rekapStatus");
  const summaryElement = document.querySelector("#rekapSummary");
  const tableBody = document.querySelector("#rekapTableBody");
  const accessLabel = document.querySelector("#rekapAccessLabel");
  let classes = [];
  let assignments = [];
  let subjects = [];
  let teachers = [];
  let students = [];
  let studentOptions = [];
  let academicYear = "";
  let currentRows = [];
  let sortKey = "className";
  let sortDirection = "asc";

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function className(classId) {
    return classes.find((item) => item.id === classId)?.name || classId || "-";
  }

  function subjectName(subjectId) {
    return subjects.find((item) => item.id === subjectId)?.name || subjectId || "-";
  }

  function setPeriodMode() {
    const isMonth = periodMode.value === "month";
    monthField.hidden = !isMonth;
    startField.hidden = isMonth;
    endField.hidden = isMonth;
  }

  function getDateRange() {
    if (periodMode.value === "month") {
      const range = monthRange(monthInput.value);
      if (!range) throw new Error("Pilih bulan rekap.");
      return range;
    }
    if (!startInput.value || !endInput.value) throw new Error("Isi tanggal mulai dan tanggal akhir.");
    if (startInput.value > endInput.value) throw new Error("Tanggal mulai tidak boleh lebih besar dari tanggal akhir.");
    return { start: startInput.value, end: endInput.value };
  }

  function renderClassOptions() {
    const options = classes;
    classInput.innerHTML = '<option value="">Semua Kelas</option>' + options.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  }

  function updateTeacherOptions() {
    const selectedClass = classInput.value;
    const previousTeacher = teacherInput.value;
    const teacherIds = new Set(assignments
      .filter((item) => !selectedClass || item.classId === selectedClass)
      .map((item) => item.teacherId));
    const options = (selectedClass
      ? teachers.filter((item) => teacherIds.has(item.id))
      : teachers).sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    teacherInput.innerHTML = '<option value="">Semua Guru</option>' + options
      .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`)
      .join("");
    teacherInput.value = options.some((item) => item.id === previousTeacher) ? previousTeacher : "";
  }

  function updateSubjectOptions() {
    const selectedClass = classInput.value;
    const selectedTeacher = teacherInput.value;
    let filteredAssignments = assignments.filter((item) => !selectedClass || item.classId === selectedClass);
    if (selectedTeacher) filteredAssignments = filteredAssignments.filter((item) => item.teacherId === selectedTeacher);
    const subjectIds = new Set(filteredAssignments.map((item) => item.subjectId));
    const options = (selectedClass || selectedTeacher
      ? subjects.filter((item) => subjectIds.has(item.id))
      : subjects).sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    subjectInput.innerHTML = '<option value="">Semua Mapel</option>' + options
      .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`)
      .join("");
  }

  function selectedStudentId() {
    const value = studentInput.value.trim();
    if (!value) return "";
    const option = studentOptions.find((item) => item.label === value || item.id === value);
    return option?.id || "";
  }

  async function loadStudentOptions() {
    const classId = classInput.value;
    try {
      const snapshot = classId
        ? await getDocs(query(collection(db, "students"), where("classId", "==", classId)))
        : await getDocs(collection(db, "students"));
      students = snapshot.docs.map(normalizeStudent)
        .filter((item) => item.status === "Aktif" && (!academicYear || !item.academicYear || item.academicYear === academicYear))
        .filter((item) => classes.some((itemClass) => itemClass.id === item.classId));
      studentOptions = students
        .sort((a, b) => a.name.localeCompare(b.name, "id"))
        .map((item) => ({ id: item.id, label: `${item.name} · ${className(item.classId)}` }));
      studentInput.value = "";
      studentDatalist.innerHTML = studentOptions
        .map((item) => `<option value="${escapeHtml(item.label)}"></option>`)
        .join("");
    } catch (error) {
      setStatus("Filter siswa gagal dimuat. Periksa akses Firestore.", true);
      console.error(error);
    }
  }

  async function loadMasterData() {
    setStatus("Memuat filter rekap...");
    try {
      const [classSnapshot, assignmentSnapshot, subjectSnapshot, teacherSnapshot, academicSnapshot] = await Promise.all([
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "teachingAssignments")),
        getDocs(collection(db, "subjects")),
        getDocs(collection(db, "teachers")),
        getDoc(doc(db, "settings", "academic"))
      ]);
      classes = classSnapshot.docs.map(normalizeClass).filter((item) => item.status === "Aktif");
      assignments = assignmentSnapshot.docs.map((snapshot) => {
        const data = snapshot.data();
        return {
          teacherId: data.teacherId || "",
          classId: data.classId || "",
          subjectId: data.subjectId || "",
          day: Array.isArray(data.days) ? data.days[0] : "",
          status: data.status || "Aktif"
        };
      }).filter((item) => item.status === "Aktif");
      subjects = subjectSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id, status: snapshot.data().status || "Aktif" })).filter((item) => item.status === "Aktif");
      teachers = teacherSnapshot.docs.map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id, status: snapshot.data().status || "Aktif" })).filter((item) => item.status === "Aktif");
      const academicData = academicSnapshot.exists() ? academicSnapshot.data() : {};
      academicYear = typeof academicData.academicYear === "string" ? academicData.academicYear : "";
      renderClassOptions();
      updateTeacherOptions();
      updateSubjectOptions();
      await loadStudentOptions();
      accessLabel.textContent = "Akses: semua kelas aktif";
      setStatus("");
    } catch (error) {
      setStatus("Filter rekap gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  async function getAttendanceSessions(start, end, selectedClass, selectedSubject, selectedTeacher) {
    let snapshots;
    if (selectedClass) {
      snapshots = [await getDocs(query(collection(db, "attendance"), where("classId", "==", selectedClass)))];
    } else {
      snapshots = [await getDocs(query(collection(db, "attendance"), where("date", ">=", start), where("date", "<=", end)))];
    }

    const sessions = [];
    const seen = new Set();
    snapshots.forEach((snapshot) => snapshot.forEach((sessionDoc) => {
      if (seen.has(sessionDoc.id)) return;
      seen.add(sessionDoc.id);
      const data = sessionDoc.data();
      if (data.date < start || data.date > end) return;
      if (selectedSubject && data.subjectId !== selectedSubject) return;
      if (selectedTeacher && data.teacherId !== selectedTeacher) return;
      sessions.push({ id: sessionDoc.id, ...data });
    }));
    return sessions;
  }

  async function getRelevantStudents(selectedClass, selectedStudent) {
    let snapshot;
    if (selectedClass) {
      snapshot = await getDocs(query(collection(db, "students"), where("classId", "==", selectedClass)));
    } else {
      snapshot = await getDocs(collection(db, "students"));
    }
    const activeClassIds = new Set(classes.map((item) => item.id));
    return snapshot.docs.map(normalizeStudent)
      .filter((item) => item.status === "Aktif" && (!academicYear || !item.academicYear || item.academicYear === academicYear))
      .filter((item) => activeClassIds.has(item.classId))
      .filter((item) => !selectedStudent || item.id === selectedStudent);
  }

  function renderSummary(rows) {
    const total = rows.length;
    const sempurna = rows.filter((row) => row.keterangan === "Sempurna").length;
    const perluPerhatian = rows.filter((row) => ["Perlu Peningkatan", "Perlu Perhatian", "Perlu Tindak Lanjut"].includes(row.keterangan)).length;
    const average = total ? Math.round(rows.reduce((sum, row) => sum + row.persentase, 0) / total) : 0;
    summaryElement.innerHTML = `
      <div class="rekap-summary-card"><span>Total Siswa</span><strong>${total}</strong></div>
      <div class="rekap-summary-card"><span>Sempurna</span><strong>${sempurna}</strong></div>
      <div class="rekap-summary-card"><span>Perlu Perhatian</span><strong>${perluPerhatian}</strong></div>
      <div class="rekap-summary-card"><span>Rata-rata Kehadiran</span><strong>${average}%</strong></div>`;
  }

  function sortRows() {
    const sorted = [...currentRows].sort((a, b) => {
      let comparison;
      if (["name", "className", "keterangan"].includes(sortKey)) {
        comparison = String(a[sortKey] || "").localeCompare(String(b[sortKey] || ""), "id", { numeric: true, sensitivity: "base" });
        if (sortKey === "className" && comparison === 0) {
          comparison = String(a.name || "").localeCompare(String(b.name || ""), "id", { numeric: true, sensitivity: "base" });
        }
      } else {
        comparison = Number(a[sortKey] || 0) - Number(b[sortKey] || 0);
      }
      return sortDirection === "asc" ? comparison : -comparison;
    });
    return sorted;
  }

  function renderTable() {
    const rows = sortRows();
    if (!rows.length) {
      tableBody.innerHTML = '<tr><td colspan="9" class="master-empty">Tidak ada data pada periode dan filter yang dipilih.</td></tr>';
      return;
    }
    tableBody.innerHTML = rows.map((row, index) => `<tr>
      <td>${index + 1}</td>
      <td><strong>${escapeHtml(row.name)}</strong></td>
      <td>${escapeHtml(row.className)}</td>
      <td>${row.hadir}</td><td>${row.sakit}</td><td>${row.izin}</td><td>${row.alpa}</td><td>${row.persentase}%</td>
      <td><span class="rekap-keterangan rekap-keterangan--${row.keterangan.toLowerCase().replaceAll(" ", "-")}">${escapeHtml(row.keterangan)}</span></td>
    </tr>`).join("");
  }

  async function loadReport() {
    try {
      const range = getDateRange();
      const selectedClass = classInput.value;
      const selectedSubject = subjectInput.value;
      const selectedTeacher = teacherInput.value;
      const selectedStudent = selectedStudentId();
      setStatus("Menghitung rekap absensi...");
      loadButton.disabled = true;
      const [sessions, relevantStudents] = await Promise.all([
        getAttendanceSessions(range.start, range.end, selectedClass, selectedSubject, selectedTeacher),
        getRelevantStudents(selectedClass, selectedStudent)
      ]);
      const studentMap = new Map(relevantStudents.map((student) => [student.id, student]));
      const counts = new Map(relevantStudents.map((student) => [student.id, { hadir: 0, sakit: 0, izin: 0, alpa: 0 }]));

      const recordSnapshots = await Promise.all(sessions.map((session) => getDocs(collection(db, "attendance", session.id, "records"))));
      recordSnapshots.forEach((snapshot) => snapshot.forEach((recordDoc) => {
        const student = studentMap.get(recordDoc.id);
        if (!student) return;
        const status = recordDoc.data().status;
        if (!STATUS_OPTIONS.includes(status)) return;
        const count = counts.get(student.id);
        count[status === "Hadir" ? "hadir" : status === "Sakit" ? "sakit" : status === "Izin" ? "izin" : "alpa"] += 1;
      }));

      currentRows = relevantStudents.map((student) => {
        const count = counts.get(student.id);
        const total = count.hadir + count.sakit + count.izin + count.alpa;
        const persentase = total ? Math.round((count.hadir / total) * 100) : 0;
        return {
          id: student.id,
          nisn: student.nisn,
          name: student.name,
          className: className(student.classId),
          ...count,
          persentase,
          keterangan: calculateKeterangan(persentase)
        };
      });
      renderSummary(currentRows);
      renderTable();
      excelButton.disabled = !currentRows.length;
      pdfButton.disabled = !currentRows.length;
      setStatus(`${currentRows.length} siswa · ${sessions.length} sesi absensi.`);
    } catch (error) {
      setStatus(error.message || "Rekap gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    } finally {
      loadButton.disabled = false;
    }
  }

  function getPeriodLabel() {
    const range = getDateRange();
    if (periodMode.value === "month") {
      const [year, month] = monthInput.value.split("-").map(Number);
      return `Bulan ${new Date(year, month - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}`;
    }
    return `Periode ${range.start} s.d. ${range.end}`;
  }

  function getSemesterLabel(range = getDateRange()) {
    const [startYear, startMonth] = range.start.split("-").map(Number);
    const [endYear, endMonth] = range.end.split("-").map(Number);
    const startSemester = startMonth >= 7 ? "Semester Ganjil" : "Semester Genap";
    const endSemester = endMonth >= 7 ? "Semester Ganjil" : "Semester Genap";
    return startYear === endYear && startSemester === endSemester ? startSemester : "Lintas Semester";
  }

  function academicLine(semesterLabel) {
    return semesterLabel.toLowerCase().includes("lintas")
      ? "LINTAS SEMESTER"
      : `SEMESTER ${semesterLabel.replace(/^Semester\s+/i, "").toLocaleUpperCase("id")}`;
  }

  function getExportedAt() {
    return `${new Date().toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      dateStyle: "long",
      timeStyle: "short"
    })} WIB`;
  }

  function getFilterLabels() {
    return {
      classLabel: classInput.options[classInput.selectedIndex]?.text || "Semua Kelas",
      teacherLabel: teacherInput.options[teacherInput.selectedIndex]?.text || "Semua Guru",
      subjectLabel: subjectInput.options[subjectInput.selectedIndex]?.text || "Semua Mapel",
      studentLabel: studentInput.value.trim() || "Semua Siswa"
    };
  }

  async function exportRows() {
    if (!currentRows.length) return;
    const rows = sortRows();
    const header = ["No", "NISN", "Nama Siswa", "Kelas", "Hadir", "Sakit", "Izin", "Alpa", "Persentase", "Keterangan"];
    const data = rows.map((row, index) => [index + 1, row.nisn, row.name, row.className, row.hadir, row.sakit, row.izin, row.alpa, `${row.persentase}%`, row.keterangan]);
    const date = localDateString();
    try {
      const range = getDateRange();
      const labels = getFilterLabels();
      const exportedAt = getExportedAt();
      const semesterLabel = getSemesterLabel(range);
      const [schoolSnapshot, systemSnapshot] = await Promise.all([
        getDoc(doc(db, "settings", "school")),
        getDoc(doc(db, "settings", "system"))
      ]);
      const schoolData = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      const systemData = systemSnapshot.exists() ? systemSnapshot.data() : {};
      const creator = typeof systemData.appName === "string" && systemData.appName.trim() ? systemData.appName.trim() : "WONG MIT";
      const output = await createProfessionalWorkbook({
        title: "REKAP ABSENSI",
        schoolName: schoolData.name || "MIS TANBIHUL ATHFAL",
        schoolAddress: schoolData.address || "",
        periodLabel: `${academicLine(semesterLabel)} TAHUN AJARAN ${(academicYear || "-").toLocaleUpperCase("id")}`,
        meta: {
          "Guru": labels.teacherLabel,
          "Kelas": labels.classLabel,
          "Periode": getPeriodLabel(),
          "Tanggal Export": exportedAt
        },
        headers: header,
        rows: data,
        sheetName: "Rekap Absensi",
        logoUrl: schoolData.schoolLogoDataUrl || "",
        exportedBy: profile.displayName || "-",
        creator
      });
      downloadBlob(new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `REKAP_ABSENSI_${date}.xlsx`);
      setStatus("Export Excel berhasil dibuat.");
    } catch (error) {
      setStatus(error.message || "Export Excel gagal dibuat.", true);
      console.error(error);
    }
  }

  async function exportPdf() {
    if (!currentRows.length) return;
    pdfButton.disabled = true;
    pdfButton.textContent = "Menyiapkan PDF...";
    try {
      const schoolSnapshot = await getDoc(doc(db, "settings", "school"));
      const schoolData = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      const labels = getFilterLabels();
      const rows = sortRows();
      const range = getDateRange();
      const semesterLabel = getSemesterLabel(range);
      const exportedAt = getExportedAt();
      const logoUrl = schoolData.schoolLogoDataUrl || "./assets/logo-sekolah.png";
      printArea.innerHTML = `
        <header class="print-letterhead"><div class="print-letterhead-top"><img src="${escapeHtml(new URL(logoUrl, document.baseURI).href)}" alt="Logo madrasah"><div class="print-letterhead-content"><h1>REKAP ABSENSI</h1><h2>${escapeHtml(schoolData.name || "MIS TANBIHUL ATHFAL")}</h2><p class="print-academic-line">${escapeHtml(academicLine(semesterLabel))} TAHUN AJARAN ${escapeHtml((academicYear || "-").toLocaleUpperCase("id"))}</p></div></div><p class="print-school-address">${escapeHtml(schoolData.address || "-")}</p></header>
        <div class="print-export-meta"><span><strong>Guru :</strong> ${escapeHtml(labels.teacherLabel)}</span><span><strong>Periode :</strong> ${escapeHtml(getPeriodLabel())}</span><span><strong>Kelas :</strong> ${escapeHtml(labels.classLabel)}</span><span><strong>Tanggal Export :</strong> ${escapeHtml(exportedAt)}</span></div>
        <p class="rekap-exported-by">Diekspor oleh : ${escapeHtml(profile.displayName || "-")}</p>
        <table><thead><tr><th>No</th><th>Nama Siswa</th><th>Kelas</th><th>Hadir</th><th>Sakit</th><th>Izin</th><th>Alpa</th><th>%</th><th>Keterangan</th></tr></thead><tbody>${rows.map((row, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.className)}</td><td>${row.hadir}</td><td>${row.sakit}</td><td>${row.izin}</td><td>${row.alpa}</td><td>${row.persentase}%</td><td>${escapeHtml(row.keterangan)}</td></tr>`).join("")}</tbody></table>
        `;
      const logo = printArea.querySelector("img");
      if (logo && !logo.complete) await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
      if (logo?.complete && logo.naturalWidth === 0) logo.src = new URL("./assets/logo-sekolah.png", document.baseURI).href;
      if (logo && !logo.complete) await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
      printWithDocumentLabel(`REKAP ABSENSI · ${schoolData.name || "MIS TANBIHUL ATHFAL"} · ${academicLine(semesterLabel)} ${academicYear || "-"}`);
      setStatus("Area cetak PDF siap. Gunakan opsi Save as PDF pada dialog Print.");
    } catch (error) {
      setStatus("PDF gagal disiapkan.", true);
      console.error(error);
    } finally {
      pdfButton.disabled = false;
      pdfButton.textContent = "Download PDF";
    }
  }

  periodMode.addEventListener("change", setPeriodMode);
  classInput.addEventListener("change", () => {
    updateTeacherOptions();
    updateSubjectOptions();
    loadStudentOptions();
  });
  teacherInput.addEventListener("change", updateSubjectOptions);
  loadButton.addEventListener("click", loadReport);
  excelButton.addEventListener("click", exportRows);
  pdfButton.addEventListener("click", exportPdf);
  document.querySelectorAll("[data-rekap-sort]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.rekapSort;
      if (sortKey === key) sortDirection = sortDirection === "asc" ? "desc" : "asc";
      else {
        sortKey = key;
        sortDirection = "asc";
      }
      renderTable();
    });
  });

  const today = new Date();
  monthInput.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  startInput.value = localDateString(new Date(today.getFullYear(), today.getMonth(), 1));
  endInput.value = localDateString(today);
  setPeriodMode();
  loadMasterData();
}
