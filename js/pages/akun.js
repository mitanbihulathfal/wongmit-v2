import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { formatRoleLabel } from "../role-label.js";

const PROFILE_PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function isProfilePhoto(value) {
  return typeof value === "string"
    && value.length <= 100000
    && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function profilePhotoMarkup(value, initial) {
  return isProfilePhoto(value)
    ? `<img class="avatar-img" src="${escapeHtml(value)}" alt="">`
    : `<span aria-hidden="true">${escapeHtml(initial || "G")}</span>`;
}

function compressProfilePhoto(file) {
  if (!file || !PROFILE_PHOTO_TYPES.includes(file.type)) {
    return Promise.reject(new Error("Pilih foto PNG, JPEG, atau WebP."));
  }
  const objectUrl = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const sourceX = (image.naturalWidth - side) / 2;
        const sourceY = (image.naturalHeight - side) / 2;
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 200;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Browser tidak dapat memproses foto.");
        context.drawImage(image, sourceX, sourceY, side, side, 0, 0, 200, 200);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(objectUrl);
          if (!blob) {
            reject(new Error("Foto gagal dikompres."));
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result !== "string" || reader.result.length > 100000) {
              reject(new Error("Foto terlalu besar setelah dikompres. Pilih foto lain."));
              return;
            }
            resolve(reader.result);
          };
          reader.onerror = () => reject(new Error("Foto gagal dibaca."));
          reader.readAsDataURL(blob);
        }, "image/jpeg", 0.75);
      } catch (error) {
        URL.revokeObjectURL(objectUrl);
        reject(error);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("File foto tidak dapat dibuka."));
    };
    image.src = objectUrl;
  });
}

export function renderAkun(profile = {}) {
  const name = profile.displayName || profile.name || "";
  const initial = name.trim().charAt(0).toUpperCase() || "G";
  return `
    <section class="account-page" aria-labelledby="accountTitle">
      <div class="master-page-header">
        <div><p class="page-eyebrow">PROFIL PRIBADI</p><h1 id="accountTitle" class="page-title">Pengaturan Akun</h1><p class="page-description">Perbarui foto dan biodata pribadi. Semua biodata tambahan bersifat opsional.</p></div>
      </div>
      <form id="accountProfileForm" class="account-profile-form">
        <section class="account-card" aria-labelledby="accountPhotoTitle">
          <div class="settings-card-header"><span aria-hidden="true">◎</span><div><h2 id="accountPhotoTitle">Foto Profil</h2><p>Foto dipotong persegi dan dikompres otomatis sebelum disimpan.</p></div></div>
          <div class="account-photo-editor">
            <div id="accountPhotoPreview" class="account-photo-preview">${profilePhotoMarkup(profile.photoDataUrl, initial)}</div>
            <div class="account-photo-actions">
              <label class="master-secondary-button account-pick-photo">Pilih Foto<input id="accountPhotoFile" type="file" accept="image/png,image/jpeg,image/webp"></label>
              <button id="accountPhotoRemove" class="master-secondary-button" type="button">Hapus Foto</button>
              <small>PNG, JPEG, atau WebP · maks. 200 × 200 px</small>
            </div>
          </div>
        </section>
        <section class="account-card" aria-labelledby="accountBioTitle">
          <div class="settings-card-header"><span aria-hidden="true">▤</span><div><h2 id="accountBioTitle">Biodata Pribadi</h2><p>Informasi akun sistem tidak dapat diubah dari halaman ini.</p></div></div>
          <div class="account-profile-fields">
            <label class="master-field"><span>Nama Lengkap</span><input id="accountDisplayName" type="text" readonly></label>
            <label class="master-field"><span>Username</span><input id="accountUsername" type="text" readonly></label>
            <label class="master-field"><span>Peran / Jabatan</span><input id="accountRole" type="text" readonly></label>
            <label class="master-field account-teaching-field"><span>Mengajar (Kelas &amp; Mapel)</span><textarea id="accountTeachingAssignments" rows="3" readonly>-</textarea></label>
            <label class="master-field"><span>Tempat Lahir</span><input id="accountBirthPlace" type="text" maxlength="100"></label>
            <label class="master-field"><span>Tanggal Lahir</span><input id="accountBirthDate" type="date"></label>
            <label class="master-field"><span>Tahun Awal Mengabdi</span><input id="accountServiceStartYear" type="number" min="1950" max="2100"></label>
            <label class="master-field"><span>No. HP / WhatsApp</span><input id="accountPhone" type="tel" maxlength="40"></label>
            <label class="master-field"><span>Pendidikan Terakhir</span><input id="accountLastEducation" type="text" maxlength="100"></label>
          </div>
          <p id="accountProfileStatus" class="settings-form-status" role="status" aria-live="polite"></p>
          <button id="accountProfileSave" class="master-primary-button" type="submit">Simpan Profil</button>
        </section>
      </form>
    </section>`;
}

export function initAkun(profile) {
  const form = document.querySelector("#accountProfileForm");
  const photoFile = document.querySelector("#accountPhotoFile");
  const photoPreview = document.querySelector("#accountPhotoPreview");
  const photoRemove = document.querySelector("#accountPhotoRemove");
  const status = document.querySelector("#accountProfileStatus");
  const saveButton = document.querySelector("#accountProfileSave");
  const fields = {
    birthPlace: document.querySelector("#accountBirthPlace"),
    birthDate: document.querySelector("#accountBirthDate"),
    serviceStartYear: document.querySelector("#accountServiceStartYear"),
    phone: document.querySelector("#accountPhone"),
    lastEducation: document.querySelector("#accountLastEducation")
  };
  const displayName = profile.displayName || profile.name || "";
  const initial = displayName.trim().charAt(0).toUpperCase() || "G";
  let photoDataUrl = isProfilePhoto(profile.photoDataUrl) ? profile.photoDataUrl : "";

  document.querySelector("#accountDisplayName").value = displayName;
  document.querySelector("#accountUsername").value = profile.username || "";
  document.querySelector("#accountRole").value = formatRoleLabel(profile);

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function renderPhoto() {
    photoPreview.innerHTML = profilePhotoMarkup(photoDataUrl, initial);
  }

  function formatTeachingAssignments(assignments, classes, subjects) {
    const classNames = new Map(classes.map((item) => [item.id, item.name || item.id]));
    const subjectNames = new Map(subjects.map((item) => [item.id, item.name || item.id]));
    const grouped = new Map();
    assignments
      .filter((item) => item.status !== "Nonaktif" && item.classId && item.subjectId)
      .forEach((item) => {
        const classId = item.classId;
        if (!grouped.has(classId)) grouped.set(classId, new Set());
        grouped.get(classId).add(subjectNames.get(item.subjectId) || item.subjectId);
      });
    return [...grouped.entries()]
      .map(([classId, names]) => `${classNames.get(classId) || classId} [${[...names].sort((a, b) => a.localeCompare(b, "id")).join(" - ")}]`)
      .sort((a, b) => a.localeCompare(b, "id", { numeric: true }))
      .join(", ") || "-";
  }

  async function loadProfileData() {
    try {
      const [userSnapshot, teacherSnapshot, assignmentSnapshot, classSnapshot, subjectSnapshot] = await Promise.all([
        getDoc(doc(db, "users", profile.uid)),
        profile.teacherId ? getDoc(doc(db, "teachers", profile.teacherId)) : Promise.resolve(null),
        getDocs(collection(db, "teachingAssignments")),
        getDocs(collection(db, "classes")),
        getDocs(collection(db, "subjects"))
      ]);
      const userData = userSnapshot.exists() ? userSnapshot.data() : {};
      const teacherData = teacherSnapshot?.exists() ? teacherSnapshot.data() : {};
      const assignments = assignmentSnapshot.docs
        .map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }))
        .filter((item) => item.teacherId === profile.teacherId || item.teacherId === profile.uid);
      const classes = classSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
      const subjects = subjectSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
      const valueFor = (key) => userData[key] ?? teacherData[key] ?? profile[key] ?? "";
      photoDataUrl = isProfilePhoto(userData.photoDataUrl)
        ? userData.photoDataUrl
        : isProfilePhoto(teacherData.photoDataUrl) ? teacherData.photoDataUrl : photoDataUrl;
      fields.birthPlace.value = valueFor("birthPlace");
      fields.birthDate.value = valueFor("birthDate");
      fields.serviceStartYear.value = valueFor("serviceStartYear");
      fields.phone.value = valueFor("phone");
      fields.lastEducation.value = valueFor("lastEducation");
      document.querySelector("#accountTeachingAssignments").value = formatTeachingAssignments(assignments, classes, subjects);
      renderPhoto();
    } catch (error) {
      setStatus("Biodata gagal dimuat. Periksa koneksi dan akses Firestore.", true);
      console.error(error);
    }
  }

  photoFile.addEventListener("change", async () => {
    const file = photoFile.files?.[0];
    if (!file) return;
    try {
      photoDataUrl = await compressProfilePhoto(file);
      renderPhoto();
      setStatus("Foto siap disimpan.");
    } catch (error) {
      photoFile.value = "";
      setStatus(error.message || "Foto gagal diproses.", true);
    }
  });

  photoRemove.addEventListener("click", () => {
    photoDataUrl = "";
    photoFile.value = "";
    renderPhoto();
    setStatus("Foto akan dihapus setelah profil disimpan.");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!profile.uid) {
      setStatus("UID akun tidak tersedia; profil tidak dapat disimpan.", true);
      return;
    }
    if (!fields.serviceStartYear.checkValidity()) {
      setStatus("Tahun awal mengabdi harus berada antara 1950 dan 2100.", true);
      fields.serviceStartYear.focus();
      return;
    }
    const serviceYear = fields.serviceStartYear.value ? Number(fields.serviceStartYear.value) : "";
    const profilePatch = {
      photoDataUrl,
      birthPlace: fields.birthPlace.value.trim(),
      birthDate: fields.birthDate.value,
      serviceStartYear: serviceYear,
      phone: fields.phone.value.trim(),
      lastEducation: fields.lastEducation.value.trim()
    };
    saveButton.disabled = true;
    saveButton.textContent = "Menyimpan...";
    setStatus("Menyimpan biodata...");
    try {
      const batch = writeBatch(db);
      const timestamp = serverTimestamp();
      batch.update(doc(db, "users", profile.uid), { ...profilePatch, updatedAt: timestamp });
      if (profile.teacherId) {
        batch.update(doc(db, "teachers", profile.teacherId), { ...profilePatch, updatedAt: timestamp });
      }
      await batch.commit();
      window.dispatchEvent(new CustomEvent("wongmit:profile-updated", { detail: profilePatch }));
      setStatus("Profil berhasil disimpan.");
    } catch (error) {
      setStatus(error.message || "Profil gagal disimpan.", true);
      console.error(error);
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Simpan Profil";
    }
  });

  loadProfileData();
}
