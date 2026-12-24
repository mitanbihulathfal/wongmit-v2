import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";

const USERNAME_PATTERN = /^[a-z0-9._-]{1,64}$/i;

export function usernameToEmail(username) {
  const normalizedUsername = username.trim().toLowerCase();
  if (!USERNAME_PATTERN.test(normalizedUsername)) {
    throw new Error("Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung.");
  }
  return `${normalizedUsername}@wongmit.local`;
}

export async function signInWithUsername(username, password) {
  if (!password) throw new Error("Password wajib diisi.");
  const email = usernameToEmail(username);
  return signInWithEmailAndPassword(auth, email, password);
}

export function normalizeUserProfile(snapshot) {
  if (!snapshot.exists()) return null;

  const data = snapshot.data();
  const role = typeof data.role === "string" ? data.role.trim().toLowerCase() : "";
  const roles = Array.isArray(data.roles)
    ? data.roles.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];

  return {
    uid: snapshot.id,
    displayName: typeof data.displayName === "string" ? data.displayName.trim() : "",
    username: typeof data.username === "string" ? data.username.trim() : "",
    role,
    roles,
    isActive: data.isActive === true,
    teacherId: typeof data.teacherId === "string" ? data.teacherId.trim() : "",
    photoDataUrl: typeof data.photoDataUrl === "string" ? data.photoDataUrl : "",
    birthPlace: typeof data.birthPlace === "string" ? data.birthPlace : "",
    birthDate: typeof data.birthDate === "string" ? data.birthDate : "",
    serviceStartYear: data.serviceStartYear ?? "",
    phone: typeof data.phone === "string" ? data.phone : "",
    lastEducation: typeof data.lastEducation === "string" ? data.lastEducation : ""
  };
}

export async function getUserProfile(user) {
  const snapshot = await getDoc(doc(db, "users", user.uid));
  return normalizeUserProfile(snapshot);
}

export function watchAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}

export function signOutUser() {
  return signOut(auth);
}

export function getLoginErrorMessage(error) {
  switch (error?.code) {
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Username atau password tidak sesuai. Periksa kembali lalu coba lagi.";
    case "auth/user-disabled":
      return "Akun ini sedang dinonaktifkan. Hubungi administrator sekolah.";
    case "auth/too-many-requests":
      return "Terlalu banyak percobaan masuk. Tunggu beberapa saat sebelum mencoba lagi.";
    case "auth/network-request-failed":
      return "Tidak dapat terhubung ke internet. Periksa koneksi lalu coba lagi.";
    case "auth/operation-not-allowed":
      return "Login Email/Password belum diaktifkan pada Firebase. Hubungi administrator.";
    case "permission-denied":
      return "Akses profil ditolak. Pastikan akun sudah disiapkan dengan role yang benar.";
    default:
      return error?.message || "Terjadi kendala saat masuk. Silakan coba kembali.";
  }
}