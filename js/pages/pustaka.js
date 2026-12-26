import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

const CATEGORIES = [
  "PAI & B. Arab (Kemenag)",
  "Umum (SIBI Kemendikdasmen)",
  "Mulok",
  "Dokumen Kurikulum",
  "CP / TP / Panduan",
  "Lainnya"
];
const GRADES = ["1", "2", "3", "4", "5", "6", "Semua Kelas"];
const BOOK_TYPES = ["Buku Siswa", "Buku Guru", "Modul / CP / TP", "Lainnya"];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function canManageBooks(profile) {
  return [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])]
    .some((role) => ["admin", "kepsek", "kepala sekolah", "kepala_sekolah"].includes(String(role ?? "").trim().toLowerCase()));
}

function extractDriveFileId(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Masukkan URL Google Drive yang valid.");
  }
  const match = url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
  if (url.protocol !== "https:" || url.hostname !== "drive.google.com" || !match) {
    throw new Error("Gunakan link Google Drive dengan format drive.google.com/file/d/ID/...");
  }
  return { driveUrl: url.href, driveFileId: match[1] };
}

function validateCoverUrl(value) {
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("URL cover tidak valid.");
  }
  if (url.protocol !== "https:" || !url.hostname) {
    throw new Error("URL cover harus menggunakan HTTPS.");
  }
  return url.href;
}

function driveThumbnailUrl(fileId) {
  return typeof fileId === "string" && /^[A-Za-z0-9_-]+$/.test(fileId)
    ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w300`
    : "";
}

function validateImportedBook(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Item harus berupa objek JSON.");
  }
  const title = typeof value.title === "string" ? value.title.trim() : "";
  const category = typeof value.category === "string" ? value.category.trim() : "";
  const grade = typeof value.grade === "string" ? value.grade.trim() : "";
  const subject = value.subject === undefined ? "" : value.subject;
  const bookType = typeof value.bookType === "string" ? value.bookType.trim() : "";
  const suppliedId = typeof value.driveFileId === "string" ? value.driveFileId.trim() : "";
  const suppliedUrl = value.driveUrl === undefined ? "" : value.driveUrl;
  if (!title) throw new Error("Judul buku wajib diisi.");
  if (!CATEGORIES.includes(category)) throw new Error("Kategori tidak valid.");
  if (!GRADES.includes(grade)) throw new Error("Kelas tidak valid.");
  if (!BOOK_TYPES.includes(bookType)) throw new Error("Jenis buku tidak valid.");
  if (typeof subject !== "string") throw new Error("Mapel harus berupa teks.");
  if (value.driveFileId !== undefined && typeof value.driveFileId !== "string") {
    throw new Error("driveFileId harus berupa teks.");
  }
  if (typeof suppliedUrl !== "string") throw new Error("driveUrl harus berupa teks.");

  let drive;
  if (suppliedUrl.trim()) {
    drive = extractDriveFileId(suppliedUrl.trim());
    if (suppliedId && suppliedId !== drive.driveFileId) {
      throw new Error("driveFileId tidak sesuai dengan driveUrl.");
    }
  } else if (/^[A-Za-z0-9_-]+$/.test(suppliedId)) {
    drive = {
      driveFileId: suppliedId,
      driveUrl: `https://drive.google.com/file/d/${suppliedId}/view`
    };
  } else {
    throw new Error("Isi driveUrl Google Drive atau driveFileId yang valid.");
  }

  const coverUrl = value.coverUrl === undefined ? "" : value.coverUrl;
  if (typeof coverUrl !== "string") throw new Error("coverUrl harus berupa teks.");
  return {
    title,
    category,
    grade,
    subject: subject.trim(),
    bookType,
    ...drive,
    coverUrl: validateCoverUrl(coverUrl.trim()) || driveThumbnailUrl(drive.driveFileId)
  };
}

function bookIcon() {
  return '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v14"/><path d="M3 18V5a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v13"/><path d="M3 18a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v2H3z"/></svg>';
}

export function renderPustaka(profile) {
  const canManage = canManageBooks(profile);
  const categoryOptions = CATEGORIES.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("");
  const gradeOptions = GRADES.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("");
  const typeOptions = BOOK_TYPES.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("");

  return `
    <section class="master-page digital-library-page" aria-labelledby="digitalLibraryTitle">
      <div class="master-page-header">
        <div><p class="page-eyebrow">AKADEMIK &amp; KEGIATAN</p><h1 id="digitalLibraryTitle" class="page-title">Pustaka Digital</h1><p class="page-description">Temukan dan buka buku digital pembelajaran dari Google Drive.</p></div>
        ${canManage ? '<div class="master-action-group"><button class="master-primary-button" type="button" data-digital-book-action="add">＋ Tambah Buku</button><button class="master-secondary-button" type="button" data-digital-book-action="open-import">Impor Massal</button></div>' : ""}
      </div>
      <div class="master-toolbar digital-library-toolbar">
        <label class="master-search"><span class="sr-only">Cari buku digital</span><input id="digitalBookSearch" type="search" placeholder="Cari judul, mapel, atau kategori..." autocomplete="off"></label>
        <label class="master-filter digital-library-category-filter"><span>Kategori</span><select id="digitalBookCategoryFilter"><option value="">Semua kategori</option>${categoryOptions}</select></label>
        <label class="master-filter"><span>Kelas</span><select id="digitalBookGradeFilter"><option value="">Semua kelas</option>${gradeOptions}</select></label>
        <label class="master-filter"><span>Jenis</span><select id="digitalBookTypeFilter"><option value="">Semua jenis</option>${typeOptions}</select></label>
        <span id="digitalBookCount" class="master-count">Memuat buku...</span>
      </div>
      <div id="digitalBookGrid" class="digital-book-grid"><div class="master-empty">Memuat pustaka digital...</div></div>
      <p id="digitalBookStatus" class="master-status" role="status" aria-live="polite"></p>
    </section>
    ${canManage ? `<dialog id="digitalBookDialog" class="master-dialog master-dialog-wide">
      <form id="digitalBookForm" class="master-dialog-form">
        <div class="master-dialog-header"><div><p class="page-eyebrow">PUSTAKA DIGITAL</p><h2 id="digitalBookDialogTitle">Tambah Buku</h2></div><button class="master-icon-button" type="button" data-digital-book-action="close" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body digital-book-form-grid">
          <input id="digitalBookId" type="hidden">
          <label class="master-field digital-book-form-wide"><span>Judul Buku</span><input id="digitalBookTitle" type="text" maxlength="180" required></label>
          <label class="master-field"><span>Kategori</span><select id="digitalBookCategory" required>${categoryOptions}</select></label>
          <label class="master-field"><span>Kelas</span><select id="digitalBookGrade" required>${gradeOptions}</select></label>
          <label class="master-field"><span>Mapel (opsional)</span><input id="digitalBookSubject" type="text" maxlength="100"></label>
          <label class="master-field"><span>Jenis Buku</span><select id="digitalBookType" required>${typeOptions}</select></label>
          <label class="master-field digital-book-form-wide"><span>Link Google Drive</span><input id="digitalBookDriveUrl" type="url" required placeholder="https://drive.google.com/file/d/FILE_ID/view"><small>Pastikan akses file Google Drive sudah dibagikan sesuai kebutuhan.</small></label>
          <label class="master-field digital-book-form-wide"><span>URL Cover (opsional)</span><input id="digitalBookCoverUrl" type="url" placeholder="https://..."></label>
          <p id="digitalBookFormStatus" class="digital-book-form-status" role="status" aria-live="polite"></p>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-digital-book-action="close">Batal</button><button id="digitalBookSubmit" class="master-primary-button" type="submit">Simpan Buku</button></div>
      </form>
    </dialog>
    <dialog id="digitalBookImportDialog" class="master-dialog master-dialog-wide">
      <div class="master-dialog-form">
        <div class="master-dialog-header"><div><p class="page-eyebrow">PUSTAKA DIGITAL</p><h2>Impor Buku Massal</h2></div><button class="master-icon-button" type="button" data-digital-book-action="close-import" aria-label="Tutup">×</button></div>
        <div class="master-dialog-body digital-book-import-body">
          <p class="master-form-note">Tempel array JSON atau pilih file .json. Setiap item memerlukan <code>title</code>, <code>category</code>, <code>grade</code>, dan <code>bookType</code>. Isi <code>driveUrl</code> (format drive.google.com/file/d/...) atau <code>driveFileId</code>; <code>subject</code> dan <code>coverUrl</code> opsional. Buku dengan ID Drive yang sudah ada akan dilewati.</p>
          <label class="master-field"><span>Data buku (array JSON)</span><textarea id="digitalBookImportJson" rows="12" spellcheck="false" placeholder='[{"title":"Buku Siswa","category":"PAI & B. Arab (Kemenag)","grade":"1","subject":"PAI","bookType":"Buku Siswa","driveUrl":"https://drive.google.com/file/d/FILE_ID/view"}]'></textarea></label>
          <label class="master-field"><span>Atau unggah file JSON</span><input id="digitalBookImportFile" type="file" accept=".json"></label>
          <p id="digitalBookImportSummary" class="digital-book-import-summary" role="status" aria-live="polite"></p>
        </div>
        <div class="master-dialog-footer"><button class="master-secondary-button" type="button" data-digital-book-action="close-import">Tutup</button><button id="digitalBookImportButton" class="master-primary-button" type="button">Pratinjau &amp; Impor</button></div>
      </div>
    </dialog>` : ""}`;
}

export function initPustaka(profile) {
  const canManage = canManageBooks(profile);
  const grid = document.querySelector("#digitalBookGrid");
  const searchInput = document.querySelector("#digitalBookSearch");
  const categoryFilter = document.querySelector("#digitalBookCategoryFilter");
  const gradeFilter = document.querySelector("#digitalBookGradeFilter");
  const typeFilter = document.querySelector("#digitalBookTypeFilter");
  const countLabel = document.querySelector("#digitalBookCount");
  const statusLabel = document.querySelector("#digitalBookStatus");
  const dialog = canManage ? document.querySelector("#digitalBookDialog") : null;
  const form = canManage ? document.querySelector("#digitalBookForm") : null;
  const formStatus = canManage ? document.querySelector("#digitalBookFormStatus") : null;
  const importDialog = canManage ? document.querySelector("#digitalBookImportDialog") : null;
  const importJsonInput = canManage ? document.querySelector("#digitalBookImportJson") : null;
  const importFileInput = canManage ? document.querySelector("#digitalBookImportFile") : null;
  const importSummary = canManage ? document.querySelector("#digitalBookImportSummary") : null;
  const importButton = canManage ? document.querySelector("#digitalBookImportButton") : null;
  let books = [];

  function setStatus(message, isError = false) {
    statusLabel.textContent = message;
    statusLabel.classList.toggle("is-error", isError);
  }

  function renderBooks() {
    const keyword = searchInput.value.trim().toLocaleLowerCase("id");
    const filtered = books.filter((book) => {
      const matchesKeyword = [book.title, book.subject, book.category, book.bookType, book.grade]
        .join(" ").toLocaleLowerCase("id").includes(keyword);
      return matchesKeyword
        && (!categoryFilter.value || book.category === categoryFilter.value)
        && (!gradeFilter.value || book.grade === gradeFilter.value)
        && (!typeFilter.value || book.bookType === typeFilter.value);
    }).sort((a, b) => a.title.localeCompare(b.title, "id", { sensitivity: "base" }));

    countLabel.textContent = `${filtered.length} buku`;
    if (!filtered.length) {
      grid.innerHTML = `<div class="master-empty digital-book-empty">${books.length ? "Tidak ada buku yang sesuai dengan filter." : "Belum ada buku di pustaka digital."}</div>`;
      return;
    }

    grid.innerHTML = filtered.map((book) => `<article class="digital-book-card">
      <div class="digital-book-cover">${book.coverUrl
        ? `<img src="${escapeHtml(book.coverUrl)}" alt="Cover ${escapeHtml(book.title)}" loading="lazy" decoding="async"><span class="digital-book-cover-fallback" hidden>${bookIcon()}</span>`
        : bookIcon()}</div>
      <div class="digital-book-content">
        <span class="digital-book-category">${escapeHtml(book.category || "Lainnya")}</span>
        <h2>${escapeHtml(book.title)}</h2>
        <p class="digital-book-meta">${escapeHtml(book.grade === "Semua Kelas" ? "Semua Kelas" : book.grade ? `Kelas ${book.grade}` : "Semua Kelas")}${book.subject ? ` · ${escapeHtml(book.subject)}` : ""}</p>
        <p class="digital-book-type">${escapeHtml(book.bookType || "Lainnya")}</p>
        <div class="digital-book-actions">
          ${book.driveUrl ? `<a class="master-primary-button" href="${escapeHtml(book.driveUrl)}" target="_blank" rel="noopener noreferrer">Buka Buku</a>` : '<span class="digital-book-invalid-link">Link Drive tidak valid</span>'}
          ${canManage ? `<button class="master-secondary-button" type="button" data-digital-book-action="edit" data-book-id="${escapeHtml(book.id)}">Edit</button><button class="master-secondary-button digital-book-delete" type="button" data-digital-book-action="delete" data-book-id="${escapeHtml(book.id)}">Hapus</button>` : ""}
        </div>
      </div>
    </article>`).join("");
  }

  async function loadBooks() {
    setStatus("Memuat koleksi buku...");
    try {
      const snapshot = await getDocs(collection(db, "digitalBooks"));
      books = snapshot.docs.map((item) => {
        const data = item.data();
        let drive = { driveUrl: "", driveFileId: "" };
        let coverUrl = "";
        try {
          drive = extractDriveFileId(String(data.driveUrl ?? ""));
        } catch {
          const fileId = typeof data.driveFileId === "string" ? data.driveFileId.trim() : "";
          if (/^[A-Za-z0-9_-]+$/.test(fileId)) {
            drive = {
              driveUrl: `https://drive.google.com/file/d/${fileId}/view`,
              driveFileId: fileId
            };
          }
        }
        try {
          coverUrl = validateCoverUrl(String(data.coverUrl ?? "")) || driveThumbnailUrl(drive.driveFileId);
        } catch {
          coverUrl = driveThumbnailUrl(drive.driveFileId);
        }
        return {
          id: item.id,
          title: typeof data.title === "string" ? data.title : "",
          category: typeof data.category === "string" ? data.category : "Lainnya",
          grade: typeof data.grade === "string" ? data.grade : "Semua Kelas",
          subject: typeof data.subject === "string" ? data.subject : "",
          bookType: typeof data.bookType === "string" ? data.bookType : "Lainnya",
          ...drive,
          coverUrl
        };
      });
      renderBooks();
      setStatus("");
      return true;
    } catch (error) {
      grid.innerHTML = '<div class="master-empty digital-book-empty">Pustaka digital gagal dimuat. Periksa koneksi dan akses Firestore.</div>';
      setStatus("Buku digital gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
      return false;
    }
  }

  function openEditor(book = null) {
    if (!canManage || !dialog || !form) return;
    form.reset();
    document.querySelector("#digitalBookId").value = book?.id || "";
    document.querySelector("#digitalBookTitle").value = book?.title || "";
    document.querySelector("#digitalBookCategory").value = CATEGORIES.includes(book?.category) ? book.category : CATEGORIES[0];
    document.querySelector("#digitalBookGrade").value = GRADES.includes(book?.grade) ? book.grade : "Semua Kelas";
    document.querySelector("#digitalBookSubject").value = book?.subject || "";
    document.querySelector("#digitalBookType").value = BOOK_TYPES.includes(book?.bookType) ? book.bookType : "Buku Siswa";
    document.querySelector("#digitalBookDriveUrl").value = book?.driveUrl || "";
    document.querySelector("#digitalBookCoverUrl").value = book?.coverUrl || "";
    formStatus.textContent = "";
    document.querySelector("#digitalBookDialogTitle").textContent = book ? "Edit Buku" : "Tambah Buku";
    document.querySelector("#digitalBookSubmit").textContent = book ? "Perbarui Buku" : "Simpan Buku";
    dialog.showModal();
  }

  async function saveBook(event) {
    event.preventDefault();
    const title = document.querySelector("#digitalBookTitle").value.trim();
    const category = document.querySelector("#digitalBookCategory").value;
    const grade = document.querySelector("#digitalBookGrade").value;
    const subject = document.querySelector("#digitalBookSubject").value.trim();
    const bookType = document.querySelector("#digitalBookType").value;
    const existingId = document.querySelector("#digitalBookId").value;
    let drive;
    let coverUrl;
    try {
      if (!title) throw new Error("Judul buku wajib diisi.");
      drive = extractDriveFileId(document.querySelector("#digitalBookDriveUrl").value.trim());
      coverUrl = validateCoverUrl(document.querySelector("#digitalBookCoverUrl").value.trim());
      if (!CATEGORIES.includes(category) || !GRADES.includes(grade) || !BOOK_TYPES.includes(bookType)) {
        throw new Error("Pilih kategori, kelas, dan jenis buku yang valid.");
      }
    } catch (error) {
      formStatus.textContent = error.message;
      return;
    }

    const submitButton = document.querySelector("#digitalBookSubmit");
    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan...";
    formStatus.textContent = "";
    const payload = {
      title,
      category,
      grade,
      subject,
      bookType,
      ...drive,
      coverUrl,
      updatedAt: serverTimestamp()
    };
    try {
      if (existingId) {
        await updateDoc(doc(db, "digitalBooks", existingId), payload);
        books = books.map((book) => book.id === existingId ? { ...book, ...payload } : book);
      } else {
        const bookRef = await addDoc(collection(db, "digitalBooks"), {
          ...payload,
          createdByUid: profile.uid || profile.id || "",
          createdByName: profile.displayName || profile.name || "Pengguna",
          createdAt: serverTimestamp()
        });
        books.push({ id: bookRef.id, ...payload });
      }
      dialog.close();
      renderBooks();
      setStatus(existingId ? "Buku berhasil diperbarui." : "Buku berhasil ditambahkan.");
    } catch (error) {
      formStatus.textContent = error.message || "Buku gagal disimpan. Periksa akses Firestore.";
      console.error(error);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = existingId ? "Perbarui Buku" : "Simpan Buku";
    }
  }

  async function removeBook(bookId) {
    const book = books.find((item) => item.id === bookId);
    if (!book || !window.confirm(`Hapus buku “${book.title}” dari pustaka digital?`)) return;
    try {
      await deleteDoc(doc(db, "digitalBooks", book.id));
      books = books.filter((item) => item.id !== book.id);
      renderBooks();
      setStatus("Buku berhasil dihapus.");
    } catch (error) {
      setStatus(error.message || "Buku gagal dihapus. Periksa akses Firestore.", true);
      console.error(error);
    }
  }

  async function importBooks() {
    const rawJson = importJsonInput.value.trim();
    if (!rawJson) {
      importSummary.textContent = "Tempel data JSON atau unggah file .json terlebih dahulu.";
      return;
    }

    let rows;
    try {
      rows = JSON.parse(rawJson);
    } catch (error) {
      importSummary.textContent = `JSON tidak valid: ${error.message}`;
      return;
    }
    if (!Array.isArray(rows)) {
      importSummary.textContent = "Format JSON harus berupa array buku.";
      return;
    }

    importButton.disabled = true;
    importButton.textContent = "Memeriksa...";
    importSummary.textContent = "Memeriksa data dan duplikat...";
    let added = 0;
    let failed = 0;
    let writeError = null;
    let duplicateCount = 0;
    let invalidCount = 0;
    const invalidExamples = [];
    try {
      const currentBooks = await getDocs(collection(db, "digitalBooks"));
      const knownFileIds = new Set();
      currentBooks.docs.forEach((snapshot) => {
        const data = snapshot.data();
        if (typeof data.driveFileId === "string" && data.driveFileId.trim()) {
          knownFileIds.add(data.driveFileId.trim());
        }
        try {
          knownFileIds.add(extractDriveFileId(String(data.driveUrl ?? "")).driveFileId);
        } catch {
          // Legacy or invalid URLs do not provide a Drive ID for duplicate matching.
        }
      });

      const validBooks = [];
      rows.forEach((row, index) => {
        try {
          const book = validateImportedBook(row);
          if (knownFileIds.has(book.driveFileId)) {
            duplicateCount += 1;
            return;
          }
          knownFileIds.add(book.driveFileId);
          validBooks.push(book);
        } catch (error) {
          invalidCount += 1;
          if (invalidExamples.length < 4) invalidExamples.push(`Item ${index + 1}: ${error.message}`);
        }
      });

      const batchSize = 450;
      for (let offset = 0; offset < validBooks.length; offset += batchSize) {
        const chunk = validBooks.slice(offset, offset + batchSize);
        const batch = writeBatch(db);
        chunk.forEach((book) => {
          batch.set(doc(collection(db, "digitalBooks")), {
            ...book,
            createdByUid: profile.uid || profile.id || "",
            createdByName: profile.displayName || profile.name || "Pengguna",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        });
        try {
          await batch.commit();
          added += chunk.length;
        } catch (error) {
          failed = validBooks.length - offset;
          writeError = error;
          console.error(error);
          break;
        }
      }

      const refreshFailed = !(await loadBooks());
      const skipped = duplicateCount + invalidCount;
      const details = [
        `${added} buku berhasil ditambahkan, ${skipped} dilewati (sudah ada / tidak valid).`,
        failed ? `${failed} buku gagal disimpan karena masalah Firestore.` : "",
        invalidExamples.length ? invalidExamples.join(" · ") : ""
      ].filter(Boolean);
      importSummary.textContent = details.join(" ");
      if (writeError) setStatus("Impor berhenti karena sebagian data gagal disimpan.", true);
      else if (!refreshFailed) setStatus(`Impor selesai: ${added} buku ditambahkan, ${skipped} dilewati.`);
    } catch (error) {
      importSummary.textContent = error.message || "Impor gagal membaca koleksi buku.";
      setStatus("Impor buku gagal. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    } finally {
      importButton.disabled = false;
      importButton.textContent = "Pratinjau & Impor";
    }
  }

  searchInput.addEventListener("input", renderBooks);
  categoryFilter.addEventListener("change", renderBooks);
  gradeFilter.addEventListener("change", renderBooks);
  typeFilter.addEventListener("change", renderBooks);
  grid.addEventListener("error", (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches(".digital-book-cover img")) return;
    const fallback = image.nextElementSibling;
    image.hidden = true;
    if (fallback instanceof HTMLElement) fallback.hidden = false;
  }, true);
  if (canManage) {
    form.addEventListener("submit", saveBook);
    importButton.addEventListener("click", importBooks);
    importFileInput.addEventListener("change", async () => {
      const file = importFileInput.files?.[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith(".json")) {
        importSummary.textContent = "Pilih file dengan ekstensi .json.";
        importFileInput.value = "";
        return;
      }
      try {
        importJsonInput.value = await file.text();
        importSummary.textContent = `${file.name} siap diproses.`;
      } catch (error) {
        importSummary.textContent = error.message || "File JSON gagal dibaca.";
        console.error(error);
      }
    });
    document.querySelectorAll("[data-digital-book-action]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.digitalBookAction;
        if (action === "add") openEditor();
        if (action === "close") dialog.close();
        if (action === "open-import") {
          importSummary.textContent = "";
          importDialog.showModal();
        }
        if (action === "close-import") importDialog.close();
        if (action === "edit") openEditor(books.find((book) => book.id === button.dataset.bookId));
        if (action === "delete") removeBook(button.dataset.bookId);
      });
    });
    grid.addEventListener("click", (event) => {
      const button = event.target.closest("[data-digital-book-action]");
      if (!button) return;
      const book = books.find((item) => item.id === button.dataset.bookId);
      if (button.dataset.digitalBookAction === "edit") openEditor(book);
      if (button.dataset.digitalBookAction === "delete") removeBook(button.dataset.bookId);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    importDialog.addEventListener("click", (event) => {
      if (event.target === importDialog) importDialog.close();
    });
  }
  loadBooks();
}
