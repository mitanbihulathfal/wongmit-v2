import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { centeredHeaderLogoPlacement } from "../export-layout.js";
import { printWithDocumentLabel } from "../print-utils.js";

const AI_ENDPOINT = "https://script.google.com/macros/s/AKfycbwn9Kn_WJx2g_mSKvRBNEjXMeFeAaSXfBxGT74mvoLHDXPPB_yfrrSXaLRlPwd3gk-6QQ/exec";
const clean = (value) => String(value ?? "").trim();
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const idForScore = (classId, subjectId, chapterId) => `${classId}_${subjectId}_${chapterId}`;
const semesterValueForExport = (value) => String(value || "-").replace(/^semester\s+/i, "").toLocaleUpperCase("id");

function profileRoles(profile) {
  return [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])].filter(Boolean).map((role) => clean(role).toLowerCase().replace(/[ _-]+/g, ""));
}

function hasHeadAccess(profile) {
  return profileRoles(profile).some((role) => ["admin", "kepsek", "kepalasekolah"].includes(role));
}

function average(values) {
  const numbers = values.map((value) => value === "" || value === null || value === undefined ? null : Number(value)).filter((value) => Number.isFinite(value));
  return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : null;
}

function scoreLabel(value) {
  return value === null || !Number.isFinite(value) ? "-" : Number(value).toLocaleString("id-ID", { maximumFractionDigits: 2 });
}

function downloadAssessmentBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function assessmentLogoBuffer(url) {
  try {
    const response = await fetch(new URL(url || "./assets/logo-sekolah.png", document.baseURI));
    if (!response.ok) return null;
    const blob = await response.blob();
    const bytes = await blob.arrayBuffer();
    const signature = new Uint8Array(bytes);
    const isPng = blob.type.includes("png") || (signature[0] === 0x89 && signature[1] === 0x50 && signature[2] === 0x4e && signature[3] === 0x47);
    const isJpeg = blob.type.includes("jpeg") || blob.type.includes("jpg") || (signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff);
    return isPng || isJpeg ? { buffer: bytes, extension: isJpeg ? "jpeg" : "png" } : null;
  } catch {
    return null;
  }
}

function selectedOption(value, selected) {
  return value === selected ? " selected" : "";
}

function homeworkDueDateLabel(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(value));
  if (!match) return "";
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day), 12);
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) return "";
  return new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(date);
}

function defaultStages() {
  return [
    { id: "f1", label: "F1: Formatif 1", type: "Formatif", guide: "Nilai proses belajar atau latihan pertama." },
    { id: "f2", label: "F2: Formatif 2", type: "Formatif", guide: "Nilai tugas atau praktik lanjutan." },
    { id: "sumatif", label: "Sumatif: Ulangan Bab", type: "Sumatif", guide: "Nilai pemahaman siswa di akhir bab." }
  ];
}

function stagesForChapter(chapter) {
  if (!Array.isArray(chapter?.stages) || !chapter.stages.length) return defaultStages();
  return chapter.stages.map((stage, index) => ({
    id: clean(stage.id) || `stage_${index + 1}`,
    label: clean(stage.label) || `Pertemuan ${index + 1}`,
    type: stage.type === "Sumatif" ? "Sumatif" : "Formatif",
    guide: clean(stage.guide)
  }));
}

function legacyStageValue(score, stage, index) {
  if (Object.hasOwn(score || {}, stage.id)) return score[stage.id];
  if (index === 0 && Object.hasOwn(score || {}, "f1")) return score.f1;
  if (index === 1 && Object.hasOwn(score || {}, "f2")) return score.f2;
  if (stage.type === "Sumatif" && Object.hasOwn(score || {}, "sumatif")) return score.sumatif;
  return null;
}

function averageForChapterScore(score, chapter) {
  const stages = stagesForChapter(chapter);
  const calculated = average(stages.map((stage, index) => legacyStageValue(score, stage, index)));
  return calculated ?? (Number.isFinite(Number(score?.avg)) ? Number(score.avg) : null);
}

async function generateStagesWithAI(context) {
  if (AI_ENDPOINT) {
    try {
      const response = await fetch(AI_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(context)
      });
      if (!response.ok) throw new Error("Layanan AI belum dapat dihubungi.");
      const result = await response.json();
      if (result.ok === true && Array.isArray(result.stages) && result.stages.length) {
        return { stages: result.stages, fromAI: true };
      }
      throw new Error("Layanan AI belum memberikan daftar tahapan.");
    } catch (error) {
      console.warn("Draf AI tidak tersedia, memakai draf bawaan.", error);
    }
  }
  return { stages: [
    { id: "p1-awal", label: "P1: Penguasaan Awal", type: "Formatif", guide: "Ajak siswa mengingat materi sebelumnya dan cek pemahaman awal." },
    { id: "p2-latihan", label: "P2: Latihan / Praktik", type: "Formatif", guide: `Gunakan latihan sederhana untuk materi ${context.chapterTitle || "bab ini"}.` },
    { id: "p3-tugas", label: "P3: Tugas Bab", type: "Formatif", guide: "Nilai ketekunan, ketepatan, dan kemandirian siswa." },
    { id: "sumatif-akhir", label: "Sumatif: Ulangan Akhir Bab", type: "Sumatif", guide: "Nilai pemahaman seluruh tujuan pembelajaran pada bab ini." }
  ], fromAI: false };
}

export function renderPenilaian() {
  return `
    <section class="assessment-page" aria-labelledby="assessmentTitle">
      <header class="assessment-heading"><div><p class="page-eyebrow">AKADEMIK &amp; KEGIATAN</p><h1 id="assessmentTitle" class="page-title">Nilai Harian</h1><p class="page-description">Siapkan materi, catat nilai, lalu lihat rekap untuk RDM.</p></div></header>
      <div id="assessmentNotice" class="assessment-notice" role="status" aria-live="polite"></div>
      <div id="assessmentContent"></div>
      <section id="assessmentChapterEditor" class="assessment-full-editor" aria-labelledby="assessmentEditorTitle" hidden>
        <button class="assessment-back-button" type="button" data-assessment-action="cancel-editor">&larr; Kembali ke Daftar Bab</button>
        <form id="assessmentChapterForm" class="master-dialog-form assessment-editor-form">
          <div class="master-dialog-header assessment-editor-heading"><div><p class="page-eyebrow">PERSIAPAN MATERI</p><h2 id="assessmentEditorTitle">Tambah Bab</h2><p>Lengkapi identitas bab dan susun tahapan yang akan dinilai.</p></div></div>
          <div class="master-dialog-body">
            <h3 class="assessment-identity-title">Identitas Bab</h3>
            <input id="assessmentChapterId" type="hidden">
            <label class="master-field"><span>Kelas</span><select id="assessmentChapterClass" required></select></label>
            <label class="master-field"><span>Mapel</span><select id="assessmentChapterSubject" required></select></label>
            <label class="master-field"><span>Kode / No Urut Bab</span><input id="assessmentChapterOrder" type="text" maxlength="20" placeholder="1" required></label>
            <label class="master-field"><span>Nama Bab / Materi</span><input id="assessmentChapterTitle" type="text" maxlength="120" placeholder="Bab I - Al-Qur'an" required></label>
            <label class="master-field"><span>Tujuan Pembelajaran Global (TP / CP)</span><textarea id="assessmentChapterTp" rows="3" placeholder="Tuliskan satu kalimat tujuan pembelajaran bab ini..." required></textarea></label>
            <section class="assessment-stage-editor" aria-labelledby="assessmentStagesTitle">
              <div class="assessment-stage-editor-heading"><div><h3 id="assessmentStagesTitle">Tahapan Pertemuan &amp; Penilaian</h3><p>Atur kegiatan dan nilai yang akan diisi guru.</p></div><button class="master-secondary-button" type="button" data-assessment-action="generate-stages">✨ Susun Otomatis (AI)</button></div>
              <p id="assessmentEditorNotice" class="assessment-editor-notice" role="status" aria-live="polite"></p>
              <div id="assessmentStageRows" class="assessment-stage-rows"></div>
              <button class="assessment-add-stage" type="button" data-assessment-action="add-stage">＋ Tambah Pertemuan</button>
            </section>
          </div>
          <div class="master-dialog-footer assessment-sticky-actions"><button class="master-secondary-button" type="button" data-assessment-action="cancel-editor">Batal</button><button class="assessment-primary-button" type="submit">Setujui &amp; Simpan Bab</button></div>
        </form>
      </section>
      <section id="assessmentPrintArea" class="assessment-print-area" aria-label="Rekap nilai"></section>
    </section>`;
}

export async function initPenilaian(profile) {
  const content = document.querySelector("#assessmentContent");
  const notice = document.querySelector("#assessmentNotice");
  const editor = document.querySelector("#assessmentChapterEditor");
  const editorNotice = document.querySelector("#assessmentEditorNotice");
  if (!content || !notice || !editor || !editorNotice) return;

  const userUid = profile.uid || profile.id || "";
  const userName = profile.displayName || profile.name || "Pengguna";
  const canSeeAll = hasHeadAccess(profile);
  const initialTab = sessionStorage.getItem("assessment.initialTab");
  const initialClassId = sessionStorage.getItem("assessment.initialClassId") || "";
  const initialSubjectId = sessionStorage.getItem("assessment.initialSubjectId") || "";
  const initialChapterId = sessionStorage.getItem("assessment.initialChapterId") || "";
  if (initialTab) sessionStorage.removeItem("assessment.initialTab");
  sessionStorage.removeItem("assessment.initialClassId");
  sessionStorage.removeItem("assessment.initialSubjectId");
  sessionStorage.removeItem("assessment.initialChapterId");
  const state = {
    classes: [], subjects: [], students: [], assignments: [], chapters: [], scores: [], homeworks: [],
    academicYear: "-", semester: "-", tab: initialTab === "scores" ? "scores" : "chapters", classId: initialClassId, subjectId: initialSubjectId, chapterId: initialChapterId,
    busy: false, homeworkEditorOpen: false, homeworkId: "", homeworkStageId: "", dialogStageBaseline: [],
    schoolName: "MIS TANBIHUL ATHFAL", schoolAddress: "", schoolLogo: "./assets/logo-sekolah.png", appName: "WONG MIT"
  };

  function setNotice(message, isError = false) {
    notice.textContent = editor.hidden ? message : "";
    notice.classList.toggle("is-error", isError && editor.hidden);
    editorNotice.textContent = editor.hidden ? "" : message;
    editorNotice.classList.toggle("is-error", isError && !editor.hidden);
  }

  function availableClasses() {
    if (canSeeAll) return state.classes;
    const ids = new Set(state.assignments.filter((item) => item.teacherId === (profile.teacherId || userUid)).map((item) => item.classId));
    return state.classes.filter((item) => ids.has(item.id));
  }

  function availableSubjects(classId = state.classId) {
    if (canSeeAll) return state.subjects;
    const ids = new Set(state.assignments.filter((item) => item.teacherId === (profile.teacherId || userUid) && (!classId || item.classId === classId)).map((item) => item.subjectId));
    return state.subjects.filter((item) => ids.has(item.id));
  }

  function ensureFilters() {
    const classes = availableClasses();
    if (!classes.some((item) => item.id === state.classId)) state.classId = classes[0]?.id || "";
    const subjects = availableSubjects(state.classId);
    if (!subjects.some((item) => item.id === state.subjectId)) state.subjectId = subjects[0]?.id || "";
    const chapters = state.chapters.filter((item) => item.classId === state.classId && item.subjectId === state.subjectId);
    if (!chapters.some((item) => item.id === state.chapterId)) state.chapterId = chapters[0]?.id || "";
  }

  function classOptions() {
    const classes = availableClasses();
    return `<option value="">Pilih kelas</option>${classes.map((item) => `<option value="${escapeHtml(item.id)}"${selectedOption(item.id, state.classId)}>${escapeHtml(item.name)}</option>`).join("")}`;
  }

  function subjectOptions(classId = state.classId) {
    const subjects = availableSubjects(classId);
    return `<option value="">Pilih mapel</option>${subjects.map((item) => `<option value="${escapeHtml(item.id)}"${selectedOption(item.id, state.subjectId)}>${escapeHtml(item.name)}</option>`).join("")}`;
  }

  function chapterOptions() {
    return `<option value="">Pilih bab</option>${state.chapters.filter((item) => item.classId === state.classId && item.subjectId === state.subjectId).sort((a, b) => String(a.order).localeCompare(String(b.order), "id", { numeric: true })).map((item) => `<option value="${escapeHtml(item.id)}"${selectedOption(item.id, state.chapterId)}>${escapeHtml(item.order)}. ${escapeHtml(item.title)}</option>`).join("")}`;
  }

  function renderTabs() {
    ensureFilters();
    content.innerHTML = `
      <div class="assessment-tabs" role="tablist" aria-label="Langkah penilaian">
        <button type="button" role="tab" aria-selected="${state.tab === "chapters"}" class="assessment-tab${state.tab === "chapters" ? " is-active" : ""}" data-assessment-tab="chapters">1. Bab &amp; TP/CP</button>
        <button type="button" role="tab" aria-selected="${state.tab === "scores"}" class="assessment-tab${state.tab === "scores" ? " is-active" : ""}" data-assessment-tab="scores">2. Input Nilai</button>
        <button type="button" role="tab" aria-selected="${state.tab === "recap"}" class="assessment-tab${state.tab === "recap" ? " is-active" : ""}" data-assessment-tab="recap">3. Rekap Siap RDM</button>
      </div>
      ${state.tab === "chapters" ? renderChapterPanel() : state.tab === "scores" ? renderScorePanel() : renderRecapPanel()}`;
  }

  function renderFilter(includeChapter = false) {
    return `<div class="assessment-filters">
      <label><span>Kelas</span><select data-assessment-filter="class">${classOptions()}</select></label>
      <label><span>Mapel</span><select data-assessment-filter="subject">${subjectOptions()}</select></label>
      ${includeChapter ? `<label><span>Bab</span><select data-assessment-filter="chapter">${chapterOptions()}</select></label>` : ""}
    </div>`;
  }

  function renderChapterPanel() {
    const items = state.chapters.filter((item) => item.classId === state.classId && item.subjectId === state.subjectId).sort((a, b) => String(a.order).localeCompare(String(b.order), "id", { numeric: true }));
    return `<section class="assessment-panel" role="tabpanel"><p class="assessment-tip">Pilih kelas dan mapel, lalu tambahkan bab beserta tujuan pembelajarannya.</p>
      ${renderFilter()}
      <div class="assessment-toolbar"><div><h2>Daftar Bab</h2><p>Semester ${escapeHtml(state.semester)} · Tahun Ajaran ${escapeHtml(state.academicYear)}</p></div><button type="button" class="assessment-primary-button" data-assessment-action="add-chapter" ${!state.classId || !state.subjectId ? "disabled" : ""}>＋ Tambah Bab</button></div>
      <div class="assessment-chapter-list">${items.length ? items.map((item) => `<article class="assessment-chapter-card"><div><span class="assessment-chapter-order">${escapeHtml(item.order)}</span><div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.tpText || "Belum ada TP/CP")}</p></div></div><div class="assessment-row-actions"><button type="button" data-assessment-action="edit-chapter" data-id="${escapeHtml(item.id)}">Edit</button><button type="button" class="is-danger" data-assessment-action="delete-chapter" data-id="${escapeHtml(item.id)}">Hapus</button></div></article>`).join("") : `<div class="assessment-empty">Belum ada bab untuk pilihan ini. Tekan “Tambah Bab” untuk mulai.</div>`}</div>
    </section>`;
  }

  function renderScorePanel() {
    const students = state.students.filter((item) => item.classId === state.classId).sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    const chapter = state.chapters.find((item) => item.id === state.chapterId);
    const stages = stagesForChapter(chapter);
    const homeworks = state.homeworks.filter((item) => item.classId === state.classId
      && item.subjectId === state.subjectId
      && (!item.chapterId || item.chapterId === state.chapterId));
    const selectedHomework = homeworks.find((item) => item.id === state.homeworkId);
    const formChapterId = selectedHomework ? selectedHomework.chapterId || "" : state.chapterId || "";
    const formStages = formChapterId ? stagesForChapter(state.chapters.find((item) => item.id === formChapterId)) : [];
    const scoreDoc = state.scores.find((item) => item.id === idForScore(state.classId, state.subjectId, state.chapterId));
    const savedScores = scoreDoc?.scores || {};
    return `<section class="assessment-panel" role="tabpanel"><p class="assessment-tip">Isi nilai 0–100; kosongkan kolom jika siswa belum mengikuti penilaian.</p>
      ${renderFilter(true)}
      <div class="assessment-formula">Formatif = nilai proses harian (tugas, praktik, atau hafalan). Sumatif = nilai ulangan akhir bab. Rata-rata Bab siap disalin ke kolom Sumatif di RDM; nilainya dihitung dari semua tahapan yang sudah diisi.</div>
      ${chapter ? `<article class="assessment-chapter-info"><div><span class="assessment-info-kicker">BAB YANG DINILAI</span><h2>${escapeHtml(chapter.title)}</h2><p><strong>TP Global:</strong> ${escapeHtml(chapter.tpText || "Belum diisi")}</p></div><div><details class="assessment-guide-details"><summary>Panduan Penilaian per Pertemuan &mdash; Lihat selengkapnya</summary><ul>${stages.map((stage) => `<li><strong>${escapeHtml(stage.label)}</strong> <span class="assessment-stage-type assessment-stage-type--${stage.type === "Sumatif" ? "sumatif" : "formatif"}">${escapeHtml(stage.type)}</span>${stage.guide ? ` <span class="assessment-stage-guide">- ${escapeHtml(stage.guide)}</span>` : ""}</li>`).join("")}</ul></details></div></article>` : ""}
      <section class="assessment-homework-area" aria-label="Pengelolaan PR">
        <div class="assessment-homework-toolbar">${homeworks.length ? `<aside class="assessment-homework-reminder" aria-label="Pengingat PR"><strong>Pengingat PR / Tugas Rumah</strong><ul>${homeworks.map((homework) => {
          const homeworkChapter = state.chapters.find((item) => item.id === homework.chapterId);
          const homeworkStage = stagesForChapter(homeworkChapter).find((stage) => stage.id === homework.stageId);
          const label = homework.chapterId ? (homeworkStage?.label || homeworkChapter?.title || "Bab") : "";
          const dueDate = homeworkDueDateLabel(homework.dueDate);
          return `<li class="${homework.done === true ? "is-done" : ""}"><div><span>${label ? `<strong>${escapeHtml(label)}:</strong>` : '<small class="assessment-homework-general">Umum</small>'} ${escapeHtml(homework.text)}</span><small>Disetorkan: ${escapeHtml(dueDate || homework.dueDate || "-")}</small></div><button type="button" data-assessment-action="toggle-homework-done" data-homework-id="${escapeHtml(homework.id)}" data-homework-done="${homework.done === true}">${homework.done === true ? "Batal Selesai" : "✓ PR Selesai"}</button></li>`;
        }).join("")}</ul></aside>` : ""}
          <button type="button" class="assessment-homework-action" data-assessment-action="toggle-homework">${homeworks.length ? "Kelola PR" : "+ Catat PR"}</button>
        </div>
        ${state.homeworkEditorOpen ? `<form class="assessment-homework-form" data-homework-form>
          ${homeworks.length ? `<label><span>PR yang dikelola</span><select data-homework-record><option value="">+ Catat PR Baru</option>${homeworks.map((homework) => `<option value="${escapeHtml(homework.id)}"${selectedOption(homework.id, selectedHomework?.id)}>${escapeHtml(homework.text)}</option>`).join("")}</select></label>` : ""}
          <label><span>Tahapan (opsional)</span><select data-homework-stage><option value="">Tanpa tahapan</option>${formStages.map((stage) => `<option value="${escapeHtml(stage.id)}"${selectedOption(stage.id, state.homeworkStageId)}>${escapeHtml(stage.label)}</option>`).join("")}</select></label>
          <label><span>Isi PR / Tugas Rumah</span><input type="text" data-homework-value maxlength="500" required placeholder="Tuliskan tugas rumah..." value="${escapeHtml(selectedHomework?.text || "")}"></label>
          <label><span>Tanggal Penyetoran / Dibahas</span><input type="date" data-homework-date required value="${escapeHtml(selectedHomework?.dueDate || "")}"></label>
          <div class="assessment-homework-form-actions"><button type="submit" class="assessment-primary-button">Simpan PR</button><button type="button" class="master-secondary-button" data-assessment-action="cancel-homework">Batal</button></div>
        </form>` : ""}
      </section>
      ${chapter ? `<div class="assessment-table-wrap"><table class="assessment-table"><thead><tr><th>No</th><th class="assessment-sticky-column">Nama Siswa</th>${stages.map((stage) => `<th><span class="assessment-stage-header-label">${escapeHtml(stage.label)}</span><span class="assessment-stage-type assessment-stage-type--${stage.type === "Sumatif" ? "sumatif" : "formatif"}">${escapeHtml(stage.type)}</span></th>`).join("")}<th>Rata-rata Bab</th></tr></thead><tbody>${students.length ? students.map((student, index) => {
        const saved = savedScores[student.id] || {};
        const values = stages.map((stage, stageIndex) => legacyStageValue(saved, stage, stageIndex));
        const avg = average(values);
        const formatInput = (stage, stageIndex) => `<label class="sr-only" for="score-${index}-${escapeHtml(stage.id)}">${escapeHtml(stage.label)} untuk ${escapeHtml(student.name)}</label><input id="score-${index}-${escapeHtml(stage.id)}" class="assessment-score-input" type="number" min="0" max="100" step="0.01" inputmode="decimal" data-score-student="${escapeHtml(student.id)}" data-score-field="${escapeHtml(stage.id)}" data-score-stage-index="${stageIndex}" value="${values[stageIndex] ?? ""}" aria-label="${escapeHtml(stage.label)} untuk ${escapeHtml(student.name)}">`;
        return `<tr data-score-row="${escapeHtml(student.id)}"><td>${index + 1}</td><th scope="row" class="assessment-sticky-column"><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.nisn || "")}</small></th>${stages.map((stage, stageIndex) => `<td>${formatInput(stage, stageIndex)}</td>`).join("")}<td><span class="assessment-average ${avg === null ? "is-empty" : avg >= 75 ? "is-passed" : "is-remedial"}" data-score-average>${scoreLabel(avg)}</span></td></tr>`;
      }).join("") : `<tr><td colspan="${stages.length + 3}" class="assessment-empty">Belum ada siswa aktif di kelas ini.</td></tr>`}</tbody></table></div>
      <div class="assessment-save-row"><button type="button" class="assessment-primary-button" data-assessment-action="save-scores" ${state.busy ? "disabled" : ""}>${state.busy ? "Menyimpan..." : "Simpan Nilai"}</button></div>` : `<div class="assessment-empty">Pilih kelas, mapel, dan bab yang sudah dibuat untuk mengisi nilai.</div>`}
    </section>`;
  }

  function renderRecapPanel() {
    const classChapters = state.chapters.filter((item) => item.classId === state.classId && item.subjectId === state.subjectId).sort((a, b) => String(a.order).localeCompare(String(b.order), "id", { numeric: true }));
    const students = state.students.filter((item) => item.classId === state.classId).sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    const scoreByChapter = new Map(state.scores.map((item) => [item.chapterId, item.scores || {}]));
    const rows = students.map((student, index) => {
      const chapterValues = classChapters.map((chapter) => {
        const score = scoreByChapter.get(chapter.id)?.[student.id];
        return score ? averageForChapterScore(score, chapter) : null;
      });
      return { student, index, chapterValues, finalAverage: average(chapterValues) };
    });
    return `<section class="assessment-panel" role="tabpanel"><p class="assessment-tip">Pilih kelas dan mapel untuk melihat nilai tiap bab; berkas Excel dapat diunduh untuk disalin ke RDM.</p>
      ${renderFilter()}
      <div class="assessment-toolbar assessment-recap-toolbar"><div><h2>Rekap Siap RDM</h2><p>Nilai akhir adalah rata-rata dari bab yang sudah dinilai.</p></div><div class="assessment-row-actions"><button type="button" class="master-secondary-button" data-assessment-action="export" ${classChapters.length ? "" : "disabled"}>Unduh Excel (.xlsx)</button><button type="button" class="master-secondary-button" data-assessment-action="print" ${classChapters.length ? "" : "disabled"}>Cetak / Print</button></div></div>
      <div class="assessment-table-wrap"><table class="assessment-table assessment-recap-table"><thead><tr><th>No</th><th class="assessment-sticky-column">Nama Siswa</th>${classChapters.map((chapter) => `<th>${escapeHtml(chapter.order)}. ${escapeHtml(chapter.title)}</th>`).join("")}<th>Rata-rata Akhir (RDM)</th></tr></thead><tbody>${rows.length ? rows.map((row) => `<tr><td>${row.index + 1}</td><th scope="row" class="assessment-sticky-column">${escapeHtml(row.student.name)}</th>${row.chapterValues.map((value) => `<td>${scoreLabel(value)}</td>`).join("")}<td><strong>${scoreLabel(row.finalAverage)}</strong></td></tr>`).join("") : `<tr><td colspan="${Math.max(3, classChapters.length + 3)}" class="assessment-empty">Belum ada siswa aktif di kelas ini.</td></tr>`}</tbody></table></div>
    </section>`;
  }

  function newStageId() {
    return `stage_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`}`;
  }

  function renderStageEditorRows(stages) {
    const rows = stages.length ? stages : [{ id: newStageId(), label: "", type: "Formatif", guide: "" }];
    document.querySelector("#assessmentStageRows").innerHTML = rows.map((stage, index) => `<article class="assessment-stage-row" data-stage-row>
      <input type="hidden" data-stage-id value="${escapeHtml(stage.id || newStageId())}">
      <div class="assessment-stage-card-top"><span class="assessment-stage-number" aria-label="Tahapan ${index + 1}">${index + 1}</span>
        <label class="assessment-stage-label-field"><span>Label Singkat</span><input type="text" data-stage-label maxlength="60" placeholder="P1: Membaca" value="${escapeHtml(stage.label)}" required></label>
        <label class="assessment-stage-type-field"><span>Jenis</span><select data-stage-type><option value="Formatif"${selectedOption(stage.type, "Formatif")}>Formatif</option><option value="Sumatif"${selectedOption(stage.type, "Sumatif")}>Sumatif</option></select></label>
        <button class="assessment-stage-remove" type="button" data-stage-action="remove" data-stage-index="${index}" aria-label="Hapus tahapan ${index + 1}">Hapus</button>
      </div>
      <label class="assessment-stage-guide-field"><span>Panduan Singkat untuk Guru (opsional)</span><textarea data-stage-guide rows="2" maxlength="300" placeholder="Contoh: siswa membaca bergantian, nilai kelancaran dan tajwid.">${escapeHtml(stage.guide)}</textarea></label>
    </article>`).join("");
  }

  function readStageEditorRows() {
    return [...document.querySelectorAll("#assessmentStageRows [data-stage-row]")].map((row) => ({
      id: row.querySelector("[data-stage-id]").value || newStageId(),
      label: row.querySelector("[data-stage-label]").value.trim(),
      type: row.querySelector("[data-stage-type]").value === "Sumatif" ? "Sumatif" : "Formatif",
      guide: row.querySelector("[data-stage-guide]").value.trim()
    }));
  }

  function closeChapterEditor() {
    editor.hidden = true;
    content.hidden = false;
    renderTabs();
    setNotice("");
  }

  function openChapterEditor(chapter = null) {
    if (!state.classId || !state.subjectId) return setNotice("Pilih kelas dan mapel terlebih dahulu.", true);
    document.querySelector("#assessmentEditorTitle").textContent = chapter ? "Edit Bab" : "Tambah Bab";
    document.querySelector("#assessmentChapterId").value = chapter?.id || "";
    document.querySelector("#assessmentChapterClass").innerHTML = classOptions();
    document.querySelector("#assessmentChapterSubject").innerHTML = subjectOptions();
    document.querySelector("#assessmentChapterClass").value = chapter?.classId || state.classId;
    document.querySelector("#assessmentChapterSubject").value = chapter?.subjectId || state.subjectId;
    document.querySelector("#assessmentChapterOrder").value = chapter?.order || String(state.chapters.filter((item) => item.classId === state.classId && item.subjectId === state.subjectId).length + 1);
    document.querySelector("#assessmentChapterTitle").value = chapter?.title || "";
    document.querySelector("#assessmentChapterTp").value = chapter?.tpText || "";
    const stages = stagesForChapter(chapter);
    renderStageEditorRows(stages);
    state.dialogStageBaseline = readStageEditorRows();
    editor.hidden = false;
    content.hidden = true;
    setNotice("");
    document.querySelector("#assessmentChapterClass").focus();
  }

  async function loadData() {
    setNotice("Memuat data penilaian...");
    const [classSnap, subjectSnap, studentSnap, assignmentSnap, chapterSnap, scoreSnap, homeworkSnap, academicSnap, schoolSnap, systemSnap] = await Promise.all([
      getDocs(collection(db, "classes")), getDocs(collection(db, "subjects")), getDocs(collection(db, "students")),
      getDocs(collection(db, "teachingAssignments")), getDocs(collection(db, "assessmentChapters")), getDocs(collection(db, "assessmentScores")),
      getDocs(collection(db, "homeworks")), getDoc(doc(db, "settings", "academic")), getDoc(doc(db, "settings", "school")),
      getDoc(doc(db, "settings", "system"))
    ]);
    const active = (snapshot) => (snapshot.data().status || "Aktif") === "Aktif";
    state.classes = classSnap.docs.filter(active).map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id }));
    state.classes.sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true, sensitivity: "base" }));
    state.subjects = subjectSnap.docs.filter(active).map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || snapshot.id }));
    state.subjects.sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    state.students = studentSnap.docs.filter(active).map((snapshot) => ({ id: snapshot.id, name: snapshot.data().name || "Tanpa Nama", nisn: snapshot.data().nisn || "", classId: snapshot.data().classId || "" }));
    state.assignments = assignmentSnap.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() })).filter((item) => (item.status || "Aktif") === "Aktif");
    state.chapters = chapterSnap.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
    state.scores = scoreSnap.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
    state.homeworks = homeworkSnap.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
    const academic = academicSnap.exists() ? academicSnap.data() : {};
    state.academicYear = academic.academicYear || "-";
    state.semester = academic.semester || "-";
    const school = schoolSnap.exists() ? schoolSnap.data() : {};
    state.schoolName = school.name || state.schoolName;
    state.schoolAddress = school.address || "";
    state.schoolLogo = school.schoolLogoDataUrl || state.schoolLogo;
    const system = systemSnap.exists() ? systemSnap.data() : {};
    state.appName = typeof system.appName === "string" && system.appName.trim() ? system.appName.trim() : "WONG MIT";
    renderTabs();
    setNotice("");
  }

  function currentScorePayload() {
    const scores = {};
    const chapter = state.chapters.find((item) => item.id === state.chapterId);
    const stages = stagesForChapter(chapter);
    const inputs = [...content.querySelectorAll("[data-score-student]")];
    for (const input of inputs) {
      const value = input.value.trim();
      if (value !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100)) {
        input.focus();
        throw new Error("Nilai harus di antara 0 sampai 100.");
      }
      const studentId = input.dataset.scoreStudent;
      scores[studentId] ||= { ...Object.fromEntries(stages.map((stage) => [stage.id, null])), avg: null };
      scores[studentId][input.dataset.scoreField] = value === "" ? null : Number(value);
    }
    Object.values(scores).forEach((item) => { item.avg = average(stages.map((stage) => item[stage.id])); });
    return scores;
  }

  content.addEventListener("click", async (event) => {
    const tab = event.target.closest("[data-assessment-tab]");
    if (tab) { state.tab = tab.dataset.assessmentTab; state.homeworkEditorOpen = false; renderTabs(); return; }
    const actionButton = event.target.closest("[data-assessment-action]");
    if (!actionButton) return;
    const action = actionButton.dataset.assessmentAction;
    try {
      if (action === "add-chapter") openChapterEditor();
      if (action === "edit-chapter") openChapterEditor(state.chapters.find((item) => item.id === actionButton.dataset.id));
      if (action === "toggle-homework") {
        const homeworks = state.homeworks.filter((item) => item.classId === state.classId
          && item.subjectId === state.subjectId
          && (!item.chapterId || item.chapterId === state.chapterId));
        const selected = homeworks[0];
        state.homeworkId = selected?.id || "";
        state.homeworkStageId = selected?.stageId || "";
        state.homeworkEditorOpen = true;
        renderTabs();
      }
      if (action === "cancel-homework") { state.homeworkEditorOpen = false; renderTabs(); }
      if (action === "toggle-homework-done") {
        const homework = state.homeworks.find((item) => item.id === actionButton.dataset.homeworkId);
        if (!homework) return setNotice("Catatan PR tidak ditemukan.", true);
        const homeworkDone = actionButton.dataset.homeworkDone !== "true";
        await updateDoc(doc(db, "homeworks", homework.id), { done: homeworkDone, updatedAt: serverTimestamp() });
        state.homeworks = state.homeworks.map((item) => item.id === homework.id ? { ...item, done: homeworkDone } : item);
        renderTabs();
        setNotice(homeworkDone ? "PR ditandai selesai." : "Status selesai PR dibatalkan.");
      }
      if (action === "delete-chapter") {
        const chapter = state.chapters.find((item) => item.id === actionButton.dataset.id);
        if (!chapter || !confirm(`Hapus bab “${chapter.title}”? Nilai yang sudah tersimpan untuk bab ini juga akan dihapus.`)) return;
        const relatedScore = state.scores.find((item) => item.id === idForScore(chapter.classId, chapter.subjectId, chapter.id));
        const batch = writeBatch(db);
        if (relatedScore) batch.delete(doc(db, "assessmentScores", relatedScore.id));
        batch.delete(doc(db, "assessmentChapters", chapter.id));
        await batch.commit();
        state.scores = state.scores.filter((item) => item.id !== relatedScore?.id);
        state.chapters = state.chapters.filter((item) => item.id !== chapter.id);
        renderTabs(); setNotice("Bab dan nilainya berhasil dihapus.");
      }
      if (action === "save-scores") {
        if (!state.classId || !state.subjectId || !state.chapterId) return setNotice("Pilih kelas, mapel, dan bab terlebih dahulu.", true);
        const scores = currentScorePayload();
        state.busy = true; renderTabs();
        const scoreId = idForScore(state.classId, state.subjectId, state.chapterId);
        const existingScore = state.scores.find((item) => item.id === scoreId);
        const payload = { classId: state.classId, subjectId: state.subjectId, chapterId: state.chapterId, academicYear: state.academicYear, semester: state.semester, scores, createdByUid: existingScore?.createdByUid || userUid, updatedByUid: userUid, updatedByName: userName, updatedAt: serverTimestamp() };
        await setDoc(doc(db, "assessmentScores", scoreId), payload);
        state.scores = [...state.scores.filter((item) => item.id !== scoreId), { id: scoreId, ...payload, updatedAt: new Date() }];
        state.busy = false; renderTabs(); setNotice("Nilai berhasil disimpan.");
      }
      if (action === "export") await exportRecap();
      if (action === "print") {
        preparePrint();
        const printArea = document.querySelector("#assessmentPrintArea");
        const images = [...printArea.querySelectorAll("img")];
        await Promise.all(images.map((image) => image.complete ? Promise.resolve() : new Promise((resolve) => {
          image.onload = resolve;
          image.onerror = resolve;
        })));
        const logo = printArea.querySelector("img");
        if (logo?.complete && logo.naturalWidth === 0) {
          logo.src = new URL("./assets/logo-sekolah.png", document.baseURI).href;
          await new Promise((resolve) => {
            logo.onload = resolve;
            logo.onerror = resolve;
          });
        }
        printWithDocumentLabel(`REKAP NILAI SIAP RDM · ${state.schoolName} · SEMESTER ${semesterValueForExport(state.semester)} ${state.academicYear}`);
      }
    } catch (error) {
      state.busy = false;
      renderTabs();
      setNotice(error.message || "Belum berhasil. Silakan coba lagi.", true);
      console.error(error);
    }
  });

  content.addEventListener("input", (event) => {
    const input = event.target.closest("[data-score-student]");
    if (!input) return;
    const row = input.closest("tr");
    const values = [...row.querySelectorAll("[data-score-field]")].map((item) => item.value);
    const avg = average(values);
    const output = row.querySelector("[data-score-average]");
    output.textContent = scoreLabel(avg);
    output.className = `assessment-average ${avg === null ? "is-empty" : avg >= 75 ? "is-passed" : "is-remedial"}`;
  });

  content.addEventListener("change", (event) => {
    const homeworkRecord = event.target.closest("[data-homework-record]");
    if (homeworkRecord) {
      state.homeworkId = homeworkRecord.value;
      state.homeworkStageId = state.homeworks.find((item) => item.id === state.homeworkId)?.stageId || "";
      renderTabs();
      return;
    }
    const homeworkStage = event.target.closest("[data-homework-stage]");
    if (homeworkStage) {
      state.homeworkStageId = homeworkStage.value;
      return;
    }
    const filter = event.target.closest("[data-assessment-filter]");
    if (!filter) return;
    state.homeworkEditorOpen = false;
    state.homeworkId = "";
    state.homeworkStageId = "";
    if (filter.dataset.assessmentFilter === "class") { state.classId = filter.value; state.subjectId = ""; state.chapterId = ""; }
    if (filter.dataset.assessmentFilter === "subject") { state.subjectId = filter.value; state.chapterId = ""; }
    if (filter.dataset.assessmentFilter === "chapter") state.chapterId = filter.value;
    renderTabs();
  });

  const chapterForm = document.querySelector("#assessmentChapterForm");
  chapterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const chapterId = document.querySelector("#assessmentChapterId").value;
    const stages = readStageEditorRows();
    const payload = {
      classId: document.querySelector("#assessmentChapterClass").value,
      subjectId: document.querySelector("#assessmentChapterSubject").value,
      academicYear: state.academicYear,
      semester: state.semester,
      order: document.querySelector("#assessmentChapterOrder").value.trim(),
      title: document.querySelector("#assessmentChapterTitle").value.trim(),
      tpText: document.querySelector("#assessmentChapterTp").value.trim(),
      stages,
      updatedAt: serverTimestamp()
    };
    if (!payload.classId || !payload.subjectId || !payload.order || !payload.title || !payload.tpText || !stages.length || stages.some((stage) => !stage.label)) return setNotice("Lengkapi nama bab, satu kalimat TP Global, dan label setiap tahapan.", true);
    if (new Set(stages.map((stage) => stage.id)).size !== stages.length) return setNotice("Setiap tahapan harus memiliki identitas berbeda. Hapus lalu tambahkan kembali tahapan yang sama.", true);
    try {
      if (chapterId) {
        await updateDoc(doc(db, "assessmentChapters", chapterId), payload);
        state.chapters = state.chapters.map((item) => item.id === chapterId ? { ...item, ...payload } : item);
        state.chapterId = chapterId;
      } else {
        const newDoc = doc(collection(db, "assessmentChapters"));
        const newChapter = { ...payload, createdByUid: userUid, createdByName: userName, createdAt: serverTimestamp() };
        await setDoc(newDoc, newChapter);
        state.chapters.push({ id: newDoc.id, ...newChapter });
        state.chapterId = newDoc.id;
      }
      state.classId = payload.classId;
      state.subjectId = payload.subjectId;
      editor.hidden = true; content.hidden = false; state.homeworkEditorOpen = false; renderTabs(); setNotice("Bab berhasil disimpan.");
    } catch (error) { setNotice(error.message || "Bab belum berhasil disimpan.", true); }
  });

  content.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-homework-form]");
    if (!form) return;
    event.preventDefault();
    const homeworkId = form.querySelector("[data-homework-record]")?.value || "";
    const existingHomework = state.homeworks.find((item) => item.id === homeworkId);
    const text = form.querySelector("[data-homework-value]").value.trim();
    const dueDate = form.querySelector("[data-homework-date]").value;
    const stageId = form.querySelector("[data-homework-stage]").value || "";
    if (!state.classId || !state.subjectId || !text || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return setNotice("Lengkapi kelas, mapel, isi PR, dan tanggal penyetoran.", true);
    }
    const homework = {
      classId: existingHomework?.classId || state.classId,
      subjectId: existingHomework?.subjectId || state.subjectId,
      chapterId: existingHomework ? existingHomework.chapterId || "" : state.chapterId || "",
      stageId,
      text,
      dueDate,
      academicYear: state.academicYear,
      semester: state.semester
    };
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan...";
    try {
      if (existingHomework) {
        const done = existingHomework.text === text && existingHomework.dueDate === dueDate ? existingHomework.done === true : false;
        const payload = { ...homework, done, updatedAt: serverTimestamp() };
        await updateDoc(doc(db, "homeworks", existingHomework.id), payload);
        state.homeworks = state.homeworks.map((item) => item.id === existingHomework.id ? { ...item, ...payload } : item);
      } else {
        const newDoc = doc(collection(db, "homeworks"));
        const newHomework = {
          ...homework,
          done: false,
          createdByUid: userUid,
          createdByName: userName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };
        await setDoc(newDoc, newHomework);
        state.homeworks.push({ id: newDoc.id, ...newHomework });
      }
      state.homeworkEditorOpen = false;
      state.homeworkId = "";
      state.homeworkStageId = "";
      renderTabs();
      setNotice("PR berhasil disimpan.");
    } catch (error) {
      submitButton.disabled = false;
      submitButton.textContent = "Simpan PR";
      setNotice(error.message || "PR belum berhasil disimpan.", true);
      console.error(error);
    }
  });

  editor.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-assessment-action]")?.dataset.assessmentAction;
    const stageActionButton = event.target.closest("[data-stage-action]");
    const stageAction = stageActionButton?.dataset.stageAction;
    if (action === "cancel-editor") closeChapterEditor();
    if (action === "add-stage") {
      renderStageEditorRows([...readStageEditorRows(), { id: newStageId(), label: "", type: "Formatif", guide: "" }]);
    }
    if (stageAction === "remove") {
      const stages = readStageEditorRows();
      stages.splice(Number(stageActionButton.dataset.stageIndex), 1);
      renderStageEditorRows(stages);
    }
    if (action === "generate-stages") {
      const classId = document.querySelector("#assessmentChapterClass").value;
      const subjectId = document.querySelector("#assessmentChapterSubject").value;
      const chapterTitle = document.querySelector("#assessmentChapterTitle").value.trim();
      const tpGlobal = document.querySelector("#assessmentChapterTp").value.trim();
      if (!chapterTitle || !tpGlobal) {
        setNotice("Isi Nama Bab dan TP Global terlebih dahulu.", true);
        document.querySelector(!chapterTitle ? "#assessmentChapterTitle" : "#assessmentChapterTp").focus();
        return;
      }
      const context = {
        className: state.classes.find((item) => item.id === classId)?.name || "",
        subjectName: state.subjects.find((item) => item.id === subjectId)?.name || "",
        chapterTitle,
        tpGlobal
      };
      const currentStages = readStageEditorRows();
      const teacherChangedStages = JSON.stringify(currentStages) !== JSON.stringify(state.dialogStageBaseline);
      const button = editor.querySelector('[data-assessment-action="generate-stages"]');
      button.disabled = true;
      button.textContent = "Menyusun...";
      setNotice("Menyusun tahapan dengan AI...");
      try {
        const result = await generateStagesWithAI(context);
        if (result.fromAI || !teacherChangedStages) {
          renderStageEditorRows(result.stages.map((stage, index) => ({ ...stage, id: clean(stage.id) || newStageId(), label: clean(stage.label) || `Pertemuan ${index + 1}`, type: stage.type === "Sumatif" ? "Sumatif" : "Formatif", guide: clean(stage.guide) })));
        }
        setNotice(result.fromAI
          ? "Draf tahapan dari AI siap. Silakan periksa dan sesuaikan sebelum menyimpan."
          : teacherChangedStages
            ? "AI belum dapat dihubungi. Tahapan yang sudah Anda ubah tetap aman dan tidak diganti."
            : "AI belum dapat dihubungi. Draf tahapan bawaan sudah disiapkan dan dapat Anda sesuaikan.");
      } finally {
        button.disabled = false;
        button.textContent = "✨ Susun Otomatis (AI)";
      }
    }
  });

  editor.addEventListener("change", (event) => {
    if (event.target.id !== "assessmentChapterClass") return;
    const subjectSelect = document.querySelector("#assessmentChapterSubject");
    subjectSelect.innerHTML = subjectOptions(event.target.value);
  });

  function recapRows() {
    const chapters = state.chapters.filter((item) => item.classId === state.classId && item.subjectId === state.subjectId).sort((a, b) => String(a.order).localeCompare(String(b.order), "id", { numeric: true }));
    const students = state.students.filter((item) => item.classId === state.classId).sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    const scoreByChapter = new Map(state.scores.map((item) => [item.chapterId, item.scores || {}]));
    return { chapters, rows: students.map((student, index) => {
      const chapterValues = chapters.map((chapter) => {
        const score = scoreByChapter.get(chapter.id)?.[student.id];
        return score ? averageForChapterScore(score, chapter) : null;
      });
      return { student, index, chapterValues, finalAverage: average(chapterValues) };
    }) };
  }

  function preparePrint() {
    const { chapters, rows } = recapRows();
    const className = state.classes.find((item) => item.id === state.classId)?.name || "-";
    const subjectName = state.subjects.find((item) => item.id === state.subjectId)?.name || "-";
    const exportedAt = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date()) + " WIB";
    const logoUrl = state.schoolLogo.startsWith("data:") ? state.schoolLogo : new URL(state.schoolLogo, document.baseURI).href;
    document.querySelector("#assessmentPrintArea").innerHTML = `<header class="print-letterhead"><div class="print-letterhead-top"><img src="${escapeHtml(logoUrl)}" alt="Logo madrasah"><div class="print-letterhead-content"><h1>REKAP NILAI SIAP RDM</h1><h2>${escapeHtml(state.schoolName)}</h2><p class="print-academic-line">SEMESTER ${escapeHtml(semesterValueForExport(state.semester))} TAHUN AJARAN ${escapeHtml(state.academicYear.toLocaleUpperCase("id"))}</p></div></div><p class="print-school-address">${escapeHtml(state.schoolAddress || "-")}</p></header><div class="print-export-meta"><span><strong>Kelas :</strong> ${escapeHtml(className)}</span><span><strong>Periode :</strong> Rekap Nilai</span><span><strong>Mapel :</strong> ${escapeHtml(subjectName)}</span><span><strong>Tanggal Export :</strong> ${escapeHtml(exportedAt)}</span></div><p class="rekap-exported-by">Diekspor oleh : ${escapeHtml(userName)}</p><table><thead><tr><th>No</th><th>Nama Siswa</th>${chapters.map((chapter) => `<th>${escapeHtml(chapter.order)}. ${escapeHtml(chapter.title)}</th>`).join("")}<th>Rata-rata Akhir (RDM)</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${row.index + 1}</td><td>${escapeHtml(row.student.name)}</td>${row.chapterValues.map((value) => `<td>${scoreLabel(value)}</td>`).join("")}<td>${scoreLabel(row.finalAverage)}</td></tr>`).join("")}</tbody></table>`;
  }

  async function exportRecap() {
    if (!window.ExcelJS) return setNotice("Fitur Excel belum siap. Silakan gunakan Cetak / Print.", true);
    const { chapters, rows } = recapRows();
    const className = state.classes.find((item) => item.id === state.classId)?.name || "Semua";
    const subjectName = state.subjects.find((item) => item.id === state.subjectId)?.name || "-";
    const headers = ["No", "Nama Siswa", ...chapters.map((chapter) => `${chapter.order}. ${chapter.title}`), "Rata-rata Akhir (RDM)"];
    const exportedAt = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date()) + " WIB";
    const workbook = new window.ExcelJS.Workbook();
    workbook.creator = state.appName;
    const sheet = workbook.addWorksheet("Rekap RDM", { views: [{ showGridLines: false }] });
    const columnCount = headers.length;
    const layoutColumnCount = Math.max(columnCount, 8);
    sheet.mergeCells("A1:B3");
    [1, 2, 3].forEach((row) => sheet.mergeCells(row, 3, row, layoutColumnCount));
    sheet.mergeCells(4, 1, 4, layoutColumnCount);
    sheet.getCell("C1").value = "REKAP NILAI SIAP RDM";
    sheet.getCell("C2").value = state.schoolName;
    sheet.getCell("C3").value = `SEMESTER ${semesterValueForExport(state.semester)} TAHUN AJARAN ${state.academicYear.toLocaleUpperCase("id")}`;
    sheet.getCell("A4").value = state.schoolAddress || "-";
    [14, 12, 10, 9].forEach((size, index) => {
      const cell = sheet.getCell(index === 3 ? 4 : index + 1, index === 3 ? 1 : 3);
      cell.font = { name: "Cambria", size, bold: true, color: { argb: "FF1E3A5F" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      sheet.getRow(index + 1).height = index === 1 ? 22 : 25;
    });
    sheet.getCell("A4").alignment = { horizontal: "center", vertical: "middle" };
    for (let column = 1; column <= layoutColumnCount; column += 1) sheet.getCell(4, column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D2B0" } };
    sheet.getRow(4).height = 13;
    sheet.getRow(5).height = 8;
    const logoData = await assessmentLogoBuffer(state.schoolLogo) || await assessmentLogoBuffer("./assets/logo-sekolah.png");
    const metadata = [
      ["A6", "B6", "C6", "D6", "Kelas", className], ["E6", "E6", "F6", layoutColumnCount, "Periode", "Rekap Nilai"],
      ["A7", "B7", "C7", "D7", "Mapel", subjectName], ["E7", "E7", "F7", layoutColumnCount, "Tanggal Export", exportedAt]
    ];
    metadata.forEach(([labelStart, labelEnd, valueStart, valueEnd, label, value]) => {
      if (labelStart !== labelEnd) sheet.mergeCells(`${labelStart}:${labelEnd}`);
      const row = Number(labelStart.match(/\d+/)[0]);
      const valueEndAddress = typeof valueEnd === "number" ? `${sheet.getColumn(valueEnd).letter}${row}` : valueEnd;
      if (valueStart !== valueEndAddress) sheet.mergeCells(`${valueStart}:${valueEndAddress}`);
      sheet.getCell(labelStart).value = label;
      sheet.getCell(labelStart).font = { name: "Cambria", bold: true, color: { argb: "FF0F2942" } };
      sheet.getCell(valueStart).value = `: ${value}`;
      sheet.getCell(valueStart).font = { name: "Cambria", color: { argb: "FF0F2942" } };
      sheet.getCell(labelStart).alignment = { vertical: "middle", horizontal: "left" };
      sheet.getCell(valueStart).alignment = { vertical: "middle", horizontal: "left", shrinkToFit: true };
      sheet.getRow(row).height = 20;
    });
    sheet.mergeCells(8, 1, 8, layoutColumnCount);
    sheet.getCell("A8").value = `Diekspor oleh : ${userName}`;
    sheet.getCell("A8").font = { name: "Cambria", size: 10, italic: true };
    sheet.getCell("A8").alignment = { horizontal: "right", vertical: "middle" };
    headers.forEach((header, index) => {
      const cell = sheet.getCell(9, index + 1);
      cell.value = header;
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
      cell.font = { name: "Cambria", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = { top: { style: "thin", color: { argb: "FF94A3B8" } }, left: { style: "thin", color: { argb: "FF94A3B8" } }, bottom: { style: "thin", color: { argb: "FF94A3B8" } }, right: { style: "thin", color: { argb: "FF94A3B8" } } };
    });
    rows.forEach((row, index) => {
      const values = [index + 1, row.student.name, ...row.chapterValues.map((value) => scoreLabel(value)), scoreLabel(row.finalAverage)];
      values.forEach((value, columnIndex) => {
        const cell = sheet.getCell(index + 10, columnIndex + 1);
        cell.value = value;
        cell.font = { name: "Cambria", color: { argb: "FF0F2942" } };
        cell.alignment = { vertical: "middle", horizontal: columnIndex === 0 || columnIndex > 1 ? "center" : "left", shrinkToFit: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFEEF3FA" : "FFFFFFFF" } };
        cell.border = { top: { style: "thin", color: { argb: "FF94A3B8" } }, left: { style: "thin", color: { argb: "FF94A3B8" } }, bottom: { style: "thin", color: { argb: "FF94A3B8" } }, right: { style: "thin", color: { argb: "FF94A3B8" } } };
      });
    });
    sheet.columns.forEach((column, index) => { column.width = index === 0 ? 6 : index === 1 ? 28 : 20; });
    if (logoData) {
      const imageId = workbook.addImage({ buffer: logoData.buffer, extension: logoData.extension });
      sheet.addImage(imageId, centeredHeaderLogoPlacement(sheet));
    }
    sheet.autoFilter = { from: { row: 9, column: 1 }, to: { row: 9, column: columnCount } };
    sheet.views = [{ state: "frozen", ySplit: 9 }];
    sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    sheet.eachRow((row) => row.eachCell((cell) => { cell.font = { ...(cell.font || {}), name: "Cambria" }; }));
    try {
      const buffer = await workbook.xlsx.writeBuffer();
      downloadAssessmentBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `Rekap_RDM_${className}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (error) {
      setNotice(error.message || "Export Excel gagal dibuat.", true);
      console.error(error);
    }
  }

  try { await loadData(); }
  catch (error) { setNotice("Data penilaian belum dapat dimuat. Periksa akses internet atau hubungi admin.", true); console.error(error); }
}
