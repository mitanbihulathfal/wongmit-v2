import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";

const CATEGORIES = [
  "PAI & B. Arab (Kemenag)",
  "Umum (SIBI Kemendikdasmen)",
  "Mulok",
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
        ${canManage ? '<div class="master-action-group"><button class="master-primary-button" type="button" data-digital-book-action="add">＋ Tambah Buku</button></div>' : ""}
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
        ? `<img src="${escapeHtml(book.coverUrl)}" alt="Cover ${escapeHtml(book.title)}" loading="lazy">`
        : bookIcon()}</div>
      <div class="digital-book-content">
        <span class="digital-book-category">${escapeHtml(book.category || "Lainnya")}</span>
        <h2>${escapeHtml(book.title)}</h2>
        <p class="digital-book-meta">${escapeHtml(book.grade ? `Kelas ${book.grade}` : "Semua Kelas")}${book.subject ? ` · ${escapeHtml(book.subject)}` : ""}</p>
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
          // Invalid stored links remain visible as records but are never rendered as clickable URLs.
        }
        try {
          coverUrl = validateCoverUrl(String(data.coverUrl ?? ""));
        } catch {
          // Ignore invalid optional cover URLs.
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
    } catch (error) {
      grid.innerHTML = '<div class="master-empty digital-book-empty">Pustaka digital gagal dimuat. Periksa koneksi dan akses Firestore.</div>';
      setStatus("Buku digital gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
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

  searchInput.addEventListener("input", renderBooks);
  categoryFilter.addEventListener("change", renderBooks);
  gradeFilter.addEventListener("change", renderBooks);
  typeFilter.addEventListener("change", renderBooks);
  if (canManage) {
    form.addEventListener("submit", saveBook);
    document.querySelectorAll("[data-digital-book-action]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.digitalBookAction;
        if (action === "add") openEditor();
        if (action === "close") dialog.close();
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
  }
  loadBooks();
}
