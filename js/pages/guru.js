import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { db, secondaryAuth } from "../firebase-init.js";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function validProfilePhoto(value) {
  return typeof value === "string"
    && value.length <= 100000
    && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function formatBirthDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "-";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function validCardImage(value) {
  return typeof value === "string"
    && value.length <= 500000
    && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

const ROLE_OPTIONS = ["Admin", "Kepala Sekolah", "Wali Kelas", "Guru Mapel", "Guru Ekskul"];
const GURU_IMPORT_HEADERS = ["Nama Guru", "Username", "Password", "Peran", "Status"];
const USERNAME_PATTERN = /^[a-z0-9._-]{1,64}$/i;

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

function parseRoles(value) {
  return normalizeText(value)
    .split(/[;,]/)
    .map((role) => {
      const normalizedRole = normalizeText(role).toLowerCase().replace(/\s+/g, "");
      return ROLE_OPTIONS.find((option) => option.toLowerCase().replace(/\s+/g, "") === normalizedRole);
    })
    .filter(Boolean);
}

function normalizeStatus(value) {
  const status = normalizeText(value).replace(/[.\s]+$/g, "");
  return ["Aktif", "Nonaktif"].find((option) => option.toLowerCase() === status.toLowerCase()) || "";
}

function roleLabel(role) {
  const normalized = String(role || "").trim().toLowerCase();
  if (normalized === "admin") return "Admin";
  if (normalized === "guru") return "Guru";
  return role || "-";
}

function normalizeTeacher(docSnapshot) {
  const data = docSnapshot.data();
  return {
    id: docSnapshot.id,
    name: typeof data.name === "string" ? data.name : "",
    roles: Array.isArray(data.roles) ? data.roles.filter((role) => ROLE_OPTIONS.includes(role)) : [],
    status: typeof data.status === "string" ? data.status : "Aktif",
    uid: typeof data.uid === "string" ? data.uid : "",
    username: typeof data.username === "string" ? data.username : "",
    photoDataUrl: typeof data.photoDataUrl === "string" ? data.photoDataUrl : "",
    birthPlace: typeof data.birthPlace === "string" ? data.birthPlace : "",
    birthDate: typeof data.birthDate === "string" ? data.birthDate : "",
    serviceStartYear: data.serviceStartYear ?? "",
    phone: typeof data.phone === "string" ? data.phone : "",
    lastEducation: typeof data.lastEducation === "string" ? data.lastEducation : "",
    legacy: data.legacy && typeof data.legacy === "object" ? data.legacy : {}
  };
}

function normalizeUsername(username) {
  const normalized = normalizeText(username).toLowerCase();
  if (!USERNAME_PATTERN.test(normalized)) {
    throw new Error("Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung tanpa spasi.");
  }
  return normalized;
}

function primaryRole(roles) {
  return roles.includes("Admin") ? "admin" : "guru";
}

function selectedRoles(form) {
  return ROLE_OPTIONS.filter((role) => form.querySelector(`[data-guru-role="${role}"]`)?.checked);
}

function accountForTeacher(accountsByTeacher, profile, teacherId) {
  if (profile.teacherId === teacherId) {
    return {
      uid: profile.uid || "",
      username: profile.username || "-",
      role: profile.role || "-",
      roles: Array.isArray(profile.roles) ? profile.roles : []
    };
  }
  return accountsByTeacher.get(teacherId) || null;
}

export function renderGuru(profile) {
  const isAdmin = profile.role === "admin";
  return `
    <section class="master-page" aria-labelledby="guruTitle">
      <div class="master-page-header">
        <div>
          <p class="page-eyebrow">MASTER DATA</p>
          <h1 id="guruTitle" class="page-title">Data Guru</h1>
          <p class="page-description">Kelola identitas guru dan status keaktifan. Akun login tetap dikelola melalui Firebase Authentication dan profil users/{uid}.</p>
        </div>
        ${isAdmin ? '<div class="master-action-group"><button class="master-primary-button" type="button" data-guru-action="add"><span aria-hidden="true">+</span>Tambah Guru</button><button class="master-secondary-button" type="button" data-guru-action="import"><span aria-hidden="true">⇩</span>Import Massal</button></div>' : ""}
      </div>

      <div class="master-toolbar">
        <label class="master-search">
          <span class="sr-only">Cari guru</span>
          <input id="guruSearch" type="search" placeholder="Cari nama, username, atau status..." autocomplete="off">
        </label>
        <span id="guruCount" class="master-count">Memuat data...</span>
      </div>

      <div class="master-table-wrap">
        <table class="master-table">
          <thead><tr><th class="guru-row-number">NO</th><th data-guru-sort="name">Nama Guru</th><th data-guru-sort="username">Username</th><th data-guru-sort="roles">Role</th><th data-guru-sort="status">Status</th>${isAdmin ? "<th>Aksi</th>" : ""}</tr></thead>
          <tbody id="guruTableBody"><tr><td colspan="${isAdmin ? 6 : 5}" class="master-empty">Memuat data guru...</td></tr></tbody>
        </table>
      </div>
      <p id="guruStatusMessage" class="master-status" role="status" aria-live="polite"></p>
      <div id="guruCardPrintArea" class="guru-card-print-area" aria-hidden="true"></div>
    </section>

    <dialog id="guruCardDialog" class="guru-card-dialog">
      <div class="guru-card-dialog-header"><div><p class="page-eyebrow">KARTU IDENTITAS</p><h2>Pratinjau Kartu Guru</h2></div><button class="master-icon-button" type="button" data-guru-card-close aria-label="Tutup">×</button></div>
      <div id="guruCardPreview" class="guru-card-preview"></div>
      <div class="guru-card-dialog-actions"><button class="master-secondary-button" type="button" data-guru-card-close>Tutup</button><button id="guruCardPrintButton" class="master-primary-button" type="button">Download PDF / Cetak</button></div>
    </dialog>

    <dialog id="guruDialog" class="master-dialog">
      <form id="guruForm" class="master-dialog-form" method="dialog">
        <div class="master-dialog-header">
          <div><p class="page-eyebrow">DATA GURU</p><h2 id="guruDialogTitle">Tambah Guru</h2></div>
          <button class="master-icon-button" type="button" data-guru-action="close" aria-label="Tutup">×</button>
        </div>
        <div class="master-dialog-body">
          <input id="guruDocId" type="hidden">
          <label class="master-field"><span>Nama Guru</span><input id="guruName" type="text" maxlength="120" required></label>
          <label class="master-field"><span>Username</span><input id="guruUsername" type="text" maxlength="64" pattern="[A-Za-z0-9._-]+" autocomplete="off" required><small>Tanpa spasi. Aplikasi menambahkan @wongmit.local saat membuat akun.</small></label>
          <label class="master-field"><span>Password</span><input id="guruPassword" type="password" minlength="6" autocomplete="new-password"><small id="guruPasswordHint">Wajib saat menambah guru baru. Kosongkan saat edit jika password tidak diubah.</small></label>
          <fieldset class="master-role-fieldset">
            <legend>Peran</legend>
            <label><input type="checkbox" data-guru-role="Admin"> Admin</label>
            <label><input type="checkbox" data-guru-role="Kepala Sekolah"> Kepala Sekolah</label>
            <label><input type="checkbox" data-guru-role="Wali Kelas"> Wali Kelas</label>
            <label><input type="checkbox" data-guru-role="Guru Mapel"> Guru Mapel</label>
            <label><input type="checkbox" data-guru-role="Guru Ekskul"> Guru Ekskul</label>
          </fieldset>
          <label class="master-field"><span>Status</span><select id="guruStatus"><option value="Aktif">Aktif</option><option value="Nonaktif">Nonaktif</option></select></label>
          <p class="master-form-note">Password tidak pernah disimpan ke Firestore. Perubahan password akun lain tidak dapat dilakukan langsung dari browser tanpa Admin SDK.</p>
        </div>
        <div class="master-dialog-footer">
          <button class="master-secondary-button" type="button" data-guru-action="close">Batal</button>
          <button id="guruSubmitButton" class="master-primary-button" type="submit">Simpan</button>
        </div>
      </form>
    </dialog>

    <dialog id="guruImportDialog" class="master-dialog master-dialog-wide">
      <div class="master-dialog-form">
        <div class="master-dialog-header">
          <div><p class="page-eyebrow">IMPORT MASSAL</p><h2>Import Data Guru</h2></div>
          <button class="master-icon-button" type="button" data-guru-action="close-import" aria-label="Tutup">×</button>
        </div>
        <div class="master-dialog-body">
          <button id="guruTemplateButton" class="master-secondary-button" type="button">Download Template Excel (.xlsx)</button>
          <label class="master-field"><span>Unggah CSV/XLS/XLSX</span><input id="guruImportFile" type="file" accept=".csv,.xls,.xlsx"></label>
          <label class="master-field"><span>Atau tempel CSV</span><textarea id="guruPasteCsv" rows="7" placeholder="Nama Guru,Username,Password,Peran,Status"></textarea><small>Contoh 1 baris: Contoh Guru,contohguru,rahasia123,Wali Kelas;Guru Mapel,Aktif</small><small>Header boleh disertakan atau dihapus. Peran dipisahkan titik koma (;) atau koma (,).</small></label>
          <div id="guruImportPreview" class="master-import-preview"><span>Preview akan muncul setelah file atau CSV diproses.</span></div>
          <div id="guruImportProgressArea" class="guru-import-progress" hidden>
            <div class="guru-import-progress-text"><span id="guruImportProgressText">Menyiapkan import...</span><strong id="guruImportProgressPercent">0%</strong></div>
            <progress id="guruImportProgress" max="100" value="0"></progress>
          </div>
          <div id="guruImportReport" class="guru-import-report" hidden></div>
        </div>
        <div class="master-dialog-footer">
          <button class="master-secondary-button" type="button" data-guru-action="close-import">Batal</button>
          <button id="guruImportButton" class="master-primary-button" type="button" disabled>Import Guru</button>
        </div>
      </div>
    </dialog>`;
}

export function initGuru(profile) {
  const isAdmin = profile.role === "admin";
  const tableBody = document.querySelector("#guruTableBody");
  const searchInput = document.querySelector("#guruSearch");
  const countLabel = document.querySelector("#guruCount");
  const statusLabel = document.querySelector("#guruStatusMessage");
  const dialog = document.querySelector("#guruDialog");
  const importDialog = document.querySelector("#guruImportDialog");
  const cardDialog = document.querySelector("#guruCardDialog");
  const cardPreview = document.querySelector("#guruCardPreview");
  const cardPrintArea = document.querySelector("#guruCardPrintArea");
  const form = document.querySelector("#guruForm");
  const docIdInput = document.querySelector("#guruDocId");
  const nameInput = document.querySelector("#guruName");
  const usernameInput = document.querySelector("#guruUsername");
  const passwordInput = document.querySelector("#guruPassword");
  const passwordHint = document.querySelector("#guruPasswordHint");
  const statusInput = document.querySelector("#guruStatus");
  const submitButton = document.querySelector("#guruSubmitButton");
  const importFile = document.querySelector("#guruImportFile");
  const pasteCsv = document.querySelector("#guruPasteCsv");
  const importPreview = document.querySelector("#guruImportPreview");
  const importButton = document.querySelector("#guruImportButton");
  const templateButton = document.querySelector("#guruTemplateButton");
  const importProgressArea = document.querySelector("#guruImportProgressArea");
  const importProgress = document.querySelector("#guruImportProgress");
  const importProgressText = document.querySelector("#guruImportProgressText");
  const importProgressPercent = document.querySelector("#guruImportProgressPercent");
  const importReport = document.querySelector("#guruImportReport");
  let teachers = [];
  let accountsByTeacher = new Map();
  let teachingAssignments = [];
  let classesById = new Map();
  let subjectsById = new Map();
  let schoolSettings = {};
  let systemSettings = {};
  let expandedTeacherId = "";
  let importRows = [];
  let sortKey = "name";
  let sortDirection = "asc";

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function sortValue(teacher, key) {
    const account = accountForTeacher(accountsByTeacher, profile, teacher.id);
    if (key === "username") return account?.username || teacher.username || "";
    if (key === "roles") return (account?.roles?.length ? account.roles : teacher.roles).join(", ");
    if (key === "status") return teacher.status;
    if (key === "name") return teacher.name;
    return teacher.id;
  }

  function teachingSummary(teacherId) {
    const grouped = new Map();
    teachingAssignments
      .filter((item) => item.teacherId === teacherId && item.status !== "Nonaktif" && item.classId && item.subjectId)
      .forEach((item) => {
        if (!grouped.has(item.classId)) grouped.set(item.classId, new Set());
        grouped.get(item.classId).add(subjectsById.get(item.subjectId) || item.subjectId);
      });
    return [...grouped.entries()]
      .map(([classId, subjects]) => `${classesById.get(classId) || classId} [${[...subjects].sort((a, b) => a.localeCompare(b, "id")).join(" - ")}]`)
      .sort((a, b) => a.localeCompare(b, "id", { numeric: true }))
      .join(", ") || "-";
  }

  function cardMarkup(teacher, role, account) {
    const schoolName = schoolSettings.name || "MIS Tanbihul Athfal";
    const appName = systemSettings.appName || "WONG MIT";
    const tagline = systemSettings.tagline || "Website ONline Guru MI Tanbihul Athfal";
    const schoolLogo = validCardImage(schoolSettings.schoolLogoDataUrl)
      ? schoolSettings.schoolLogoDataUrl
      : "./assets/logo-sekolah.png";
    const photo = validProfilePhoto(teacher.photoDataUrl)
      ? `<img class="guru-card-teacher-photo" src="${escapeHtml(teacher.photoDataUrl)}" alt="">`
      : `<span class="guru-card-teacher-photo guru-card-initial">${escapeHtml(teacher.name.trim().charAt(0).toUpperCase() || "G")}</span>`;
    const accountId = account?.username && account.username !== "-"
      ? account.username
      : teacher.uid || teacher.id;
    const birth = [teacher.birthPlace, formatBirthDate(teacher.birthDate) === "-" ? "" : formatBirthDate(teacher.birthDate)]
      .filter(Boolean).join(", ") || "-";
    const schoolStamp = validCardImage(schoolSettings.schoolStampDataUrl)
      ? `<img class="guru-card-stamp" src="${escapeHtml(schoolSettings.schoolStampDataUrl)}" alt="Stempel madrasah">`
      : "";
    const signature = validCardImage(schoolSettings.headmasterSignatureDataUrl)
      ? `<img class="guru-card-signature" src="${escapeHtml(schoolSettings.headmasterSignatureDataUrl)}" alt="Tanda tangan kepala madrasah">`
      : "";
    return `
      <article class="guru-card-side guru-card-front">
        <header class="guru-card-header"><img src="${escapeHtml(schoolLogo)}" alt="Logo sekolah"><div><strong>${escapeHtml(schoolName)}</strong>${schoolSettings.address ? `<small>${escapeHtml(schoolSettings.address)}</small>` : ""}</div></header>
        <div class="guru-card-front-body"><img class="guru-card-watermark" src="${escapeHtml(schoolLogo)}" alt="" aria-hidden="true">${photo}<div class="guru-card-identity"><strong>${escapeHtml(teacher.name || "-")}</strong><span class="guru-card-role-pill">${escapeHtml(role || "-")}</span><small class="guru-card-account-id"><span>ID AKUN</span><strong>${escapeHtml(accountId)}</strong></small></div></div>
        <footer class="guru-card-footer"><strong>${escapeHtml(`${appName} CARD`)}</strong><span>${escapeHtml(tagline)}</span></footer>
      </article>
      <article class="guru-card-side guru-card-back">
        <img class="guru-card-watermark" src="${escapeHtml(schoolLogo)}" alt="" aria-hidden="true">
        <header class="guru-card-back-header"><strong><span aria-hidden="true">▤</span>DATA KEPEGAWAIAN</strong><img src="${escapeHtml(schoolLogo)}" alt="Logo madrasah"></header>
        <div class="guru-card-employment">
          <div><span class="guru-card-employment-icon" aria-hidden="true">⌂</span><span>Tempat, Tanggal Lahir</span><strong>${escapeHtml(birth)}</strong></div>
          <div><span class="guru-card-employment-icon" aria-hidden="true">◇</span><span>Pendidikan Terakhir</span><strong>${escapeHtml(teacher.lastEducation || "-")}</strong></div>
          <div><span class="guru-card-employment-icon" aria-hidden="true">◷</span><span>Tahun Awal Mengabdi</span><strong>${escapeHtml(teacher.serviceStartYear || "-")}</strong></div>
          <div><span class="guru-card-employment-icon" aria-hidden="true">☎</span><span>No. HP / WhatsApp</span><strong>${escapeHtml(teacher.phone || "-")}</strong></div>
          <div class="guru-card-teaching"><span class="guru-card-employment-icon" aria-hidden="true">▦</span><span>Tugas Mengajar (Kelas &amp; Mapel)</span><strong>${escapeHtml(teachingSummary(teacher.id))}</strong></div>
        </div>
        <div class="guru-card-approval"><strong>Mengetahui,<br>Kepala Madrasah</strong><div class="guru-card-approval-images">${schoolStamp}${signature}</div><strong>${escapeHtml(schoolSettings.headmasterName || schoolSettings.principalName || "-")}</strong></div>
        <footer class="guru-card-back-footer">Kartu berlaku selama aktif bertugas di madrasah.</footer>
      </article>`;
  }

  function setImportProgress(current, total) {
    const percent = total ? Math.round((current / total) * 100) : 0;
    importProgressArea.hidden = false;
    importProgress.value = percent;
    importProgressPercent.textContent = `${percent}%`;
    importProgressText.textContent = current === total
      ? `Selesai memproses ${total} guru.`
      : `Memproses ${current + 1} dari ${total} guru...`;
  }

  function validateImportRows(rows) {
    if (!rows.length) throw new Error("Tidak ada data untuk dipreview.");
    const firstRow = rows[0].slice(0, 5).map((value) => normalizeText(value).toLowerCase());
    const hasHeader = firstRow.join("|") === GURU_IMPORT_HEADERS.map((value) => value.toLowerCase()).join("|");
    const dataRows = hasHeader ? rows.slice(1) : rows;
    if (!dataRows.length) throw new Error("Tidak ada baris guru setelah header.");

    const valid = [];
    const errors = [];
    const inputUsernames = new Set();
    dataRows.forEach((row, index) => {
      const name = normalizeText(row[0]);
      const usernameRaw = normalizeText(row[1]);
      const password = normalizeText(row[2]);
      const rolesRaw = row.length > 5 ? row.slice(3, -1).join(",") : row[3];
      const roles = parseRoles(rolesRaw);
      const status = normalizeStatus(row[row.length - 1]);
      const rowErrors = [];
      let username = "";
      try {
        username = normalizeUsername(usernameRaw);
      } catch (error) {
        rowErrors.push(error.message);
      }
      if (!name) rowErrors.push("Nama Guru wajib diisi");
      if (password.length < 6) rowErrors.push("Password minimal 6 karakter");
      if (!roles.length) rowErrors.push("Peran tidak valid");
      if (!status) rowErrors.push("Status harus Aktif atau Nonaktif");
      if (username && inputUsernames.has(username)) rowErrors.push("Username duplikat dalam data import");
      if (rowErrors.length) {
        errors.push({ row: hasHeader ? index + 2 : index + 1, message: rowErrors.join(", ") });
      } else {
        valid.push({ name, username, password, roles, status });
        inputUsernames.add(username);
      }
    });
    return { valid, errors };
  }

  function showImportPreview(rows) {
    try {
      const result = validateImportRows(rows);
      importRows = result.valid;
      importButton.disabled = !importRows.length;
      importPreview.innerHTML = `<strong>${result.valid.length} valid</strong> · ${result.errors.length} error<br>${result.errors.slice(0, 6).map((item) => `Baris ${item.row}: ${escapeHtml(item.message)}`).join("<br>")}`;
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
    showImportPreview(window.XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, raw: false }));
  }

  function downloadTemplate() {
    if (!window.XLSX) {
      importPreview.textContent = "Parser Excel belum tersedia. Muat ulang halaman lalu coba lagi.";
      return;
    }
    const sheet = window.XLSX.utils.aoa_to_sheet([
      GURU_IMPORT_HEADERS,
      ["Contoh Guru", "contohguru", "rahasia123", "Wali Kelas;Guru Mapel", "Aktif"]
    ]);
    sheet["!cols"] = [{ wch: 24 }, { wch: 18 }, { wch: 16 }, { wch: 28 }, { wch: 12 }];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, "Data Guru");
    const output = window.XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    downloadBlob(new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "TEMPLATE_IMPORT_GURU.xlsx");
  }

  async function importGuruRows() {
    if (!importRows.length) return;
    importButton.disabled = true;
    importButton.textContent = "Mengimpor...";
    importReport.hidden = true;
    importProgressArea.hidden = false;
    let success = 0;
    let skipped = 0;
    let failed = 0;
    const failureDetails = [];

    try {
      const userSnapshot = await getDocs(collection(db, "users"));
      const existingUsernames = new Set();
      userSnapshot.forEach((userDoc) => {
        const username = normalizeText(userDoc.data().username).toLowerCase();
        if (username) existingUsernames.add(username);
      });

      await signOut(secondaryAuth).catch(() => {});
      for (let index = 0; index < importRows.length; index += 1) {
        const item = importRows[index];
        setImportProgress(index, importRows.length);
        if (existingUsernames.has(item.username)) {
          skipped += 1;
          failureDetails.push(`Baris ${index + 1}: username ${item.username} sudah digunakan.`);
          continue;
        }

        try {
          const credential = await createUserWithEmailAndPassword(
            secondaryAuth,
            `${item.username}@wongmit.local`,
            item.password
          );
          const uid = credential.user.uid;
          const teacherRef = doc(collection(db, "teachers"));
          const batch = writeBatch(db);
          batch.set(doc(db, "users", uid), {
            displayName: item.name,
            username: item.username,
            role: primaryRole(item.roles),
            roles: item.roles,
            isActive: item.status === "Aktif",
            teacherId: teacherRef.id,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          batch.set(teacherRef, {
            name: item.name,
            roles: item.roles,
            status: item.status,
            uid,
            username: item.username,
            legacy: { source: "wongmit-v2-import" },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          try {
            await batch.commit();
            success += 1;
            existingUsernames.add(item.username);
          } catch (error) {
            await secondaryAuth.currentUser?.delete().catch(() => {});
            throw error;
          }
        } catch (error) {
          if (error?.code === "auth/email-already-in-use") {
            skipped += 1;
            failureDetails.push(`Baris ${index + 1}: username ${item.username} sudah digunakan.`);
          } else {
            failed += 1;
            failureDetails.push(`Baris ${index + 1}: ${error?.message || "gagal diproses"}`);
          }
        }
      }

      setImportProgress(importRows.length, importRows.length);
      importReport.hidden = false;
      importReport.innerHTML = `<strong>Berhasil ${success}</strong> · Dilewati ${skipped} · Gagal ${failed}${failureDetails.length ? `<br>${failureDetails.slice(0, 8).map((detail) => escapeHtml(detail)).join("<br>")}` : ""}`;
      setStatus(`Import guru selesai: ${success} berhasil, ${skipped} dilewati, ${failed} gagal.`);
      await loadData();
    } catch (error) {
      setStatus("Import guru gagal diproses. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    } finally {
      await signOut(secondaryAuth).catch(() => {});
      importButton.disabled = false;
      importButton.textContent = "Import Guru";
    }
  }

  function renderRows() {
    const keyword = searchInput.value.trim().toLowerCase();
    const filtered = teachers.filter((teacher) => {
      const account = accountForTeacher(accountsByTeacher, profile, teacher.id);
      return [teacher.id, teacher.name, account?.username, account?.role, teacher.status]
        .join(" ").toLowerCase().includes(keyword);
    }).sort((a, b) => {
      const comparison = String(sortValue(a, sortKey)).localeCompare(String(sortValue(b, sortKey)), "id", { numeric: true, sensitivity: "base" });
      return sortDirection === "asc" ? comparison : -comparison;
    });

    countLabel.textContent = `${filtered.length} guru`;
    if (!filtered.length) {
      tableBody.innerHTML = `<tr><td colspan="${isAdmin ? 6 : 5}" class="master-empty">Tidak ada data guru.</td></tr>`;
      return;
    }

    tableBody.innerHTML = filtered.map((teacher, index) => {
      const account = accountForTeacher(accountsByTeacher, profile, teacher.id);
      const username = account?.username || teacher.username || teacher.legacy.username || "-";
      const roles = account?.roles?.length ? account.roles : teacher.roles;
      const role = roles.length ? roles.join(", ") : account?.role || teacher.legacy.role || "-";
      const isExpanded = expandedTeacherId === teacher.id;
      const photo = validProfilePhoto(teacher.photoDataUrl)
        ? `<img class="avatar-img" src="${escapeHtml(teacher.photoDataUrl)}" alt="">`
        : `<span aria-hidden="true">${escapeHtml(teacher.name.trim().charAt(0).toUpperCase() || "G")}</span>`;
      const serviceYear = Number(teacher.serviceStartYear);
      const serviceDuration = Number.isInteger(serviceYear) && serviceYear >= 1950 && serviceYear <= 2100
        ? ` (${Math.max(0, new Date().getFullYear() - serviceYear)} tahun)`
        : "";
      const detailRow = `<tr id="guruDetail-${index}" class="guru-detail-row"${isExpanded ? "" : " hidden"}>
        <td colspan="${isAdmin ? 6 : 5}">
          <div class="guru-detail-panel">
            <div class="guru-detail-avatar">${photo}</div>
            <div class="guru-detail-fields">
              <div><span>Tempat Lahir</span><strong>${escapeHtml(teacher.birthPlace || "-")}</strong></div>
              <div><span>Tanggal Lahir</span><strong>${escapeHtml(formatBirthDate(teacher.birthDate))}</strong></div>
              <div><span>Tahun Awal Mengabdi</span><strong>${Number.isInteger(serviceYear) && serviceYear >= 1950 && serviceYear <= 2100 ? `${serviceYear}${serviceDuration}` : "-"}</strong></div>
              <div><span>No. HP / WhatsApp</span><strong>${escapeHtml(teacher.phone || "-")}</strong></div>
              <div><span>Pendidikan Terakhir</span><strong>${escapeHtml(teacher.lastEducation || "-")}</strong></div>
              <div class="guru-detail-teaching"><span>Mengajar (Kelas &amp; Mapel)</span><strong>${escapeHtml(teachingSummary(teacher.id))}</strong></div>
            </div>
            <button class="master-secondary-button guru-card-print-trigger" type="button" data-guru-card="${escapeHtml(teacher.id)}">Cetak Kartu Guru</button>
          </div>
        </td>
      </tr>`;
      return `<tr>
        <td class="guru-row-number" data-label="NO">${index + 1}</td>
        <td data-label="Nama Guru"><button class="guru-name-toggle" type="button" data-guru-detail="${escapeHtml(teacher.id)}" aria-expanded="${isExpanded}" aria-controls="guruDetail-${index}"><strong>${escapeHtml(teacher.name)}</strong><span aria-hidden="true">${isExpanded ? "⌄" : "›"}</span></button></td>
        <td data-label="Username">${escapeHtml(username)}</td>
        <td data-label="Role">${escapeHtml(roleLabel(role))}</td>
        <td data-label="Status"><span class="master-status-pill">${escapeHtml(teacher.status)}</span></td>
        ${isAdmin ? `<td data-label="Aksi" class="master-actions"><button type="button" data-guru-edit="${escapeHtml(teacher.id)}" aria-label="Edit ${escapeHtml(teacher.name)}">Edit</button><button type="button" data-guru-delete="${escapeHtml(teacher.id)}" aria-label="Hapus ${escapeHtml(teacher.name)}">Hapus</button></td>` : ""}
      </tr>${detailRow}`;
    }).join("");
  }

  async function loadData() {
    setStatus("Memuat data guru...");
    try {
      const [teacherSnapshot, assignmentSnapshot, classSnapshot, subjectSnapshot, schoolSnapshot, systemSnapshot] = await Promise.all([
        getDocs(collection(db, "teachers")),
        getDocs(collection(db, "teachingAssignments")),
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "subjects")),
        getDoc(doc(db, "settings", "school")),
        getDoc(doc(db, "settings", "system"))
      ]);
      teachers = teacherSnapshot.docs.map(normalizeTeacher).sort((a, b) => a.name.localeCompare(b.name));
      teachingAssignments = assignmentSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
      classesById = new Map(classSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      subjectsById = new Map(subjectSnapshot.docs.map((snapshot) => [snapshot.id, snapshot.data().name || snapshot.id]));
      schoolSettings = schoolSnapshot.exists() ? schoolSnapshot.data() : {};
      systemSettings = systemSnapshot.exists() ? systemSnapshot.data() : {};

      if (isAdmin) {
        const userSnapshot = await getDocs(collection(db, "users"));
        accountsByTeacher = new Map();
        userSnapshot.forEach((userDoc) => {
          const user = userDoc.data();
          if (typeof user.teacherId === "string" && user.teacherId) {
            accountsByTeacher.set(user.teacherId, {
              uid: userDoc.id,
              username: user.username || "-",
              role: user.role || "-",
              roles: Array.isArray(user.roles) ? user.roles : []
            });
          }
        });
      }
      renderRows();
      setStatus("");
    } catch (error) {
      setStatus("Data guru gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  function openDialog(teacher = null) {
    form.reset();
    const account = teacher ? accountForTeacher(accountsByTeacher, profile, teacher.id) : null;
    const roles = account?.roles?.length ? account.roles : teacher?.roles || [];
    docIdInput.value = teacher?.id || "";
    nameInput.value = teacher?.name || "";
    usernameInput.value = account?.username || teacher?.username || "";
    usernameInput.readOnly = Boolean(teacher);
    passwordInput.value = "";
    passwordInput.required = !teacher;
    passwordHint.textContent = teacher
      ? "Kosongkan jika password tidak diubah. Password akun lain tidak dapat diubah langsung dari browser."
      : "Wajib saat menambah guru baru. Password tidak disimpan ke Firestore.";
    statusInput.value = teacher?.status || "Aktif";
    ROLE_OPTIONS.forEach((role) => {
      form.querySelector(`[data-guru-role="${role}"]`).checked = roles.includes(role);
    });
    document.querySelector("#guruDialogTitle").textContent = teacher ? "Edit Guru" : "Tambah Guru";
    submitButton.textContent = teacher ? "Perbarui" : "Simpan";
    dialog.showModal();
  }

  async function saveTeacher(event) {
    event.preventDefault();
    const existingId = docIdInput.value;
    const name = nameInput.value.trim();
    const roles = selectedRoles(form);
    const status = statusInput.value;
    let username;

    try {
      username = normalizeUsername(usernameInput.value);
      if (!name) throw new Error("Nama guru wajib diisi.");
      if (!roles.length) throw new Error("Pilih minimal satu peran guru.");
      if (!existingId && passwordInput.value.length < 6) {
        throw new Error("Password wajib diisi minimal 6 karakter.");
      }

      submitButton.disabled = true;
      submitButton.textContent = "Menyimpan...";
      const batch = writeBatch(db);
      const role = primaryRole(roles);
      const isActive = status === "Aktif";

      if (existingId) {
        const teacher = teachers.find((item) => item.id === existingId);
        const account = accountForTeacher(accountsByTeacher, profile, existingId);
        const uid = teacher?.uid || account?.uid;
        if (!uid) throw new Error("Guru ini belum memiliki UID akun. Buat akun baru melalui proses provisioning.");

        batch.update(doc(db, "teachers", existingId), {
          name,
          roles,
          status,
          uid,
          username,
          updatedAt: serverTimestamp()
        });
        batch.set(doc(db, "users", uid), {
          displayName: name,
          username,
          role,
          roles,
          isActive,
          teacherId: existingId,
          updatedAt: serverTimestamp()
        }, { merge: true });
        await batch.commit();
      } else {
        await signOut(secondaryAuth);
        const credential = await createUserWithEmailAndPassword(
          secondaryAuth,
          `${username}@wongmit.local`,
          passwordInput.value
        );
        const uid = credential.user.uid;
        const teacherRef = doc(collection(db, "teachers"));

        batch.set(doc(db, "users", uid), {
          displayName: name,
          username,
          role,
          roles,
          isActive,
          teacherId: teacherRef.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        batch.set(teacherRef, {
          name,
          roles,
          status,
          uid,
          username,
          legacy: { source: "wongmit-v2" },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        try {
          await batch.commit();
        } catch (error) {
          await secondaryAuth.currentUser?.delete().catch(() => {});
          throw error;
        }
      }

      dialog.close();
      await loadData();
      setStatus(existingId
        ? (passwordInput.value ? "Profil guru diperbarui. Password tidak diubah dari browser." : "Data guru berhasil diperbarui.")
        : "Guru dan akun login berhasil ditambahkan.");
    } catch (error) {
      const message = error?.code === "auth/email-already-in-use"
        ? "Username sudah digunakan oleh akun lain."
        : error?.code === "auth/weak-password"
          ? "Password terlalu lemah. Gunakan minimal 6 karakter."
          : error?.code === "auth/network-request-failed"
            ? "Tidak dapat terhubung ke Firebase. Periksa koneksi."
            : error?.message || "Data guru gagal disimpan. Periksa akses atau koneksi.";
      setStatus(message, true);
      console.error(error);
    } finally {
      await signOut(secondaryAuth).catch(() => {});
      submitButton.disabled = false;
      submitButton.textContent = existingId ? "Perbarui" : "Simpan";
    }
  }

  async function deleteTeacher(id) {
    const teacher = teachers.find((item) => item.id === id);
    if (!teacher || !window.confirm(`Hapus guru ${teacher.name}?`)) return;

    try {
      const classSnapshot = await getDocs(query(collection(db, "classes"), where("homeroomTeacherId", "==", id)));
      if (!classSnapshot.empty) {
        setStatus("Guru masih menjadi wali kelas. Lepaskan relasi kelas terlebih dahulu.", true);
        return;
      }
      await deleteDoc(doc(db, "teachers", id));
      await loadData();
      setStatus("Data guru berhasil dihapus.");
    } catch (error) {
      setStatus("Data guru gagal dihapus. Periksa akses atau koneksi.", true);
      console.error(error);
    }
  }

  searchInput.addEventListener("input", renderRows);
  document.querySelectorAll("[data-guru-sort]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.guruSort;
      if (sortKey === key) sortDirection = sortDirection === "asc" ? "desc" : "asc";
      else {
        sortKey = key;
        sortDirection = "asc";
      }
      renderRows();
    });
  });
  form.addEventListener("submit", saveTeacher);
  importFile.addEventListener("change", () => readImportFile(importFile.files[0]).catch((error) => {
    importPreview.textContent = error.message;
    importButton.disabled = true;
  }));
  pasteCsv.addEventListener("input", () => showImportPreview(parseCsv(pasteCsv.value)));
  templateButton.addEventListener("click", downloadTemplate);
  importButton.addEventListener("click", importGuruRows);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  importDialog.addEventListener("click", (event) => {
    if (event.target === importDialog) importDialog.close();
  });

  document.querySelectorAll("[data-guru-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.guruAction === "add") openDialog();
      if (button.dataset.guruAction === "close") dialog.close();
      if (button.dataset.guruAction === "import") {
        importFile.value = "";
        pasteCsv.value = "";
        importRows = [];
        importPreview.textContent = "Preview akan muncul setelah file atau CSV diproses.";
        importReport.hidden = true;
        importProgressArea.hidden = true;
        importProgress.value = 0;
        importButton.disabled = true;
        importButton.textContent = "Import Guru";
        importDialog.showModal();
      }
      if (button.dataset.guruAction === "close-import") importDialog.close();
    });
  });

  tableBody.addEventListener("click", (event) => {
    const cardButton = event.target.closest("[data-guru-card]");
    const detailButton = event.target.closest("[data-guru-detail]");
    const editButton = event.target.closest("[data-guru-edit]");
    const deleteButton = event.target.closest("[data-guru-delete]");
    if (cardButton) {
      const teacher = teachers.find((item) => item.id === cardButton.dataset.guruCard);
      if (!teacher) return;
      const account = accountForTeacher(accountsByTeacher, profile, teacher.id);
      const roles = account?.roles?.length ? account.roles : teacher.roles;
      const role = roles.length ? roles.join(", ") : account?.role || teacher.legacy.role || "-";
      const markup = cardMarkup(teacher, roleLabel(role), account);
      cardPreview.innerHTML = markup;
      cardPrintArea.innerHTML = markup;
      cardDialog.showModal();
      return;
    }
    if (detailButton) {
      expandedTeacherId = expandedTeacherId === detailButton.dataset.guruDetail ? "" : detailButton.dataset.guruDetail;
      renderRows();
      return;
    }
    if (editButton) openDialog(teachers.find((item) => item.id === editButton.dataset.guruEdit));
    if (deleteButton) deleteTeacher(deleteButton.dataset.guruDelete);
  });

  cardDialog.addEventListener("click", (event) => {
    if (event.target === cardDialog || event.target.closest("[data-guru-card-close]")) cardDialog.close();
  });
  document.querySelector("#guruCardPrintButton").addEventListener("click", async () => {
    const images = [...cardPrintArea.querySelectorAll("img")];
    await Promise.all(images.map((image) => image.complete
      ? Promise.resolve()
      : new Promise((resolve) => {
        image.onload = resolve;
        image.onerror = resolve;
      })));

    const teacherName = cardPrintArea.querySelector(".guru-card-identity > strong")?.textContent || "Guru";
    const safeName = teacherName.trim()
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
      .replace(/\s+/g, "_") || "Guru";
    const prevTitle = document.title;
    const previousParent = cardPrintArea.parentElement;
    const previousNextSibling = cardPrintArea.nextSibling;
    let fallbackTimer;
    let restored = false;
    const restoreAfterPrint = () => {
      if (restored) return;
      restored = true;
      window.clearTimeout(fallbackTimer);
      window.removeEventListener("afterprint", restoreAfterPrint);
      document.title = prevTitle;
      if (previousParent) previousParent.insertBefore(cardPrintArea, previousNextSibling);
    };

    document.title = `WONG_MIT_CARD_${safeName}`;
    document.body.append(cardPrintArea);
    window.addEventListener("afterprint", restoreAfterPrint);
    fallbackTimer = window.setTimeout(restoreAfterPrint, 60000);
    window.print();
  });

  loadData();
}
