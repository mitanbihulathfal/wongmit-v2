import {
  getLoginErrorMessage,
  getUserProfile,
  signInWithUsername,
  signOutUser,
  watchAuthState
} from "./auth.js";
import { initDashboard, renderDashboard } from "./pages/dashboard.js";
import { initAbsensi, renderAbsensi } from "./pages/absensi.js";
import { initRekap, renderRekap } from "./pages/rekap.js";
import { initPengaturan, renderPengaturan } from "./pages/pengaturan.js";
import { initGuru, renderGuru } from "./pages/guru.js";
import { initKelas, renderKelas } from "./pages/kelas.js";
import { initMapel, renderMapel } from "./pages/mapel.js";
import { initGuruMengajar, renderGuruMengajar } from "./pages/gurumengajar.js";
import { initSiswa, renderSiswa } from "./pages/siswa.js";

const views = {
  dashboard: { label: "Dashboard", render: renderDashboard, init: initDashboard },
  guru: { label: "Guru", render: renderGuru, init: initGuru },
  kelas: { label: "Kelas", render: renderKelas, init: initKelas },
  siswa: { label: "Data Siswa", render: renderSiswa, init: initSiswa },
  mapel: { label: "Mapel", render: renderMapel, init: initMapel },
  gurumengajar: { label: "Guru Mengajar", render: renderGuruMengajar, init: initGuruMengajar },
  absensi: { label: "Absensi", render: renderAbsensi, init: initAbsensi },
  rekap: { label: "Rekap", render: renderRekap, init: initRekap },
  pengaturan: { label: "Pengaturan", render: renderPengaturan, init: initPengaturan }
};

const bootView = document.querySelector("#bootView");
const loginView = document.querySelector("#loginView");
const appView = document.querySelector("#appView");
const loginForm = document.querySelector("#loginForm");
const loginButton = document.querySelector("#loginButton");
const loginError = document.querySelector("#loginError");
const passwordInput = document.querySelector("#password");
const togglePasswordButton = document.querySelector("#togglePassword");
const sidebarLogoutButton = document.querySelector("#sidebarLogoutButton");
const sidebarToggle = document.querySelector("#sidebarToggle");
const appSidebar = document.querySelector("#appSidebar");
const sidebarBackdrop = document.querySelector("#sidebarBackdrop");
const pageContent = document.querySelector("#pageContent");
const navButtons = document.querySelectorAll("[data-page]");

let currentProfile = null;
let currentPage = "dashboard";
let authRequest = 0;
let pendingLoginError = "";
const desktopBreakpoint = window.matchMedia("(min-width: 768px)");

function setSidebarOpen(isOpen) {
  const isMobile = !desktopBreakpoint.matches;
  appSidebar.classList.toggle("is-open", isOpen && isMobile);
  sidebarBackdrop.classList.toggle("is-visible", isOpen && isMobile);
  sidebarToggle.setAttribute("aria-expanded", String(isOpen && isMobile));
  sidebarToggle.setAttribute("aria-label", isOpen && isMobile ? "Tutup menu" : "Buka menu");
  appSidebar.setAttribute("aria-hidden", String(isMobile && !isOpen));
}

function closeSidebar() {
  setSidebarOpen(false);
}

function updateHeaderClock() {
  const now = new Date();
  const dateFormatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    day: "numeric",
    month: "short"
  });
  const timeFormatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  document.querySelector("#headerDate").textContent = dateFormatter.format(now);
  document.querySelector("#headerTime").textContent = `${timeFormatter.format(now)} WIB`;
}

function showLogin(message = "") {
  bootView.hidden = true;
  appView.hidden = true;
  loginView.hidden = false;
  setLoginError(message);
}

function setLoginError(message) {
  loginError.textContent = message;
  loginError.hidden = !message;
}

function setLoginLoading(isLoading) {
  loginButton.disabled = isLoading;
  loginButton.querySelector(".button-label").hidden = isLoading;
  loginButton.querySelector(".button-arrow").hidden = isLoading;
  loginButton.querySelector(".button-loading").hidden = !isLoading;
}

function roleLabel(role) {
  if (role === "Admin" || role === "admin") return "Admin";
  if (["Guru Mapel", "Wali Kelas", "guru"].includes(role)) return "Guru";
  return role || "Pengguna";
}

function showApplication(profile) {
  currentProfile = profile;
  bootView.hidden = true;
  loginView.hidden = true;
  appView.hidden = false;

  const displayName = profile.displayName || "Pengguna";
  document.querySelector("#userName").textContent = displayName;
  document.querySelector("#userRole").textContent = roleLabel(profile.role);
  document.querySelector("#userInitial").textContent = displayName.trim().charAt(0).toUpperCase() || "W";

  const className = profile.className || profile.classId || "";
  const schoolName = document.querySelector("#schoolName");
  schoolName.textContent = className ? `MIS Tanbihul Athfal · ${className}` : "MIS Tanbihul Athfal";
  updateHeaderClock();
  renderPage(currentPage);
}

function renderPage(pageName) {
  const page = views[pageName] || views.dashboard;
  currentPage = pageName in views ? pageName : "dashboard";
  pageContent.innerHTML = page.render(currentProfile || {});
  document.querySelector("#currentPageLabel").textContent = page.label;
  page.init?.(currentProfile || {});
  closeSidebar();

  navButtons.forEach((button) => {
    const isActive = button.dataset.page === currentPage;
    button.classList.toggle("is-active", isActive);
    if (isActive) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setLoginError("");
  setLoginLoading(true);

  const formData = new FormData(loginForm);
  try {
    await signInWithUsername(formData.get("username"), formData.get("password"));
  } catch (error) {
    setLoginError(getLoginErrorMessage(error));
  } finally {
    setLoginLoading(false);
  }
});

togglePasswordButton.addEventListener("click", () => {
  const isVisible = passwordInput.type === "text";
  passwordInput.type = isVisible ? "password" : "text";
  togglePasswordButton.setAttribute("aria-label", isVisible ? "Lihat password" : "Sembunyikan password");
  togglePasswordButton.title = isVisible ? "Lihat password" : "Sembunyikan password";
  togglePasswordButton.querySelector(".eye-icon").hidden = !isVisible;
  togglePasswordButton.querySelector(".eye-off-icon").hidden = isVisible;
});

navButtons.forEach((button) => {
  button.addEventListener("click", () => renderPage(button.dataset.page));
});

sidebarToggle.addEventListener("click", () => {
  const isOpen = appSidebar.classList.contains("is-open");
  setSidebarOpen(!isOpen);
});

sidebarBackdrop.addEventListener("click", closeSidebar);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeSidebar();
});
desktopBreakpoint.addEventListener("change", closeSidebar);

pageContent.addEventListener("click", (event) => {
  const pageLink = event.target.closest("[data-page-link]");
  if (!pageLink) return;
  event.preventDefault();
  renderPage(pageLink.dataset.pageLink);
});

sidebarLogoutButton.addEventListener("click", async () => {
  sidebarLogoutButton.disabled = true;
  try {
    await signOutUser();
  } catch (error) {
    sidebarLogoutButton.disabled = false;
    window.alert(getLoginErrorMessage(error));
  }
});

updateHeaderClock();
setInterval(updateHeaderClock, 30000);
setSidebarOpen(false);

watchAuthState(async (user) => {
  const requestId = ++authRequest;
  if (!user) {
    currentProfile = null;
    showLogin(pendingLoginError);
    pendingLoginError = "";
    return;
  }

  bootView.hidden = false;
  loginView.hidden = true;
  appView.hidden = true;

  try {
    const profile = await getUserProfile(user);
    if (requestId !== authRequest) return;
    if (!profile || profile.isActive !== true || !profile.role) {
      pendingLoginError = "Profil akun belum aktif atau belum memiliki role. Hubungi administrator sekolah.";
      await signOutUser();
      return;
    }
    showApplication(profile);
  } catch (error) {
    if (requestId !== authRequest) return;
    pendingLoginError = error?.code === "permission-denied"
      ? "Akses profil ditolak. Pastikan akun sudah aktif dan role-nya telah disiapkan."
      : "Profil akun tidak dapat dimuat. Periksa koneksi atau hubungi administrator.";
    await signOutUser();
  }
});