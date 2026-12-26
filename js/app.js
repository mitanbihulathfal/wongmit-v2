import {
  getLoginErrorMessage,
  getUserProfile,
  signInWithUsername,
  signOutUser,
  watchAuthState
} from "./auth.js";
import { doc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { initDashboard, renderDashboard } from "./pages/dashboard.js";
import { initAbsensi, renderAbsensi } from "./pages/absensi.js";
import { initRekap, renderRekap } from "./pages/rekap.js";
import { initPengaturan, renderPengaturan } from "./pages/pengaturan.js";
import { initGuru, renderGuru } from "./pages/guru.js";
import { initKelas, renderKelas } from "./pages/kelas.js";
import { initMapel, renderMapel } from "./pages/mapel.js";
import { initGuruMengajar, renderGuruMengajar } from "./pages/gurumengajar.js";
import { initSiswa, renderSiswa } from "./pages/siswa.js";
import { initEkskul, renderEkskul } from "./pages/ekskul.js";
import { initPenilaian, renderPenilaian } from "./pages/penilaian.js";
import { initPustaka, renderPustaka } from "./pages/pustaka.js";
import { initAkun, renderAkun } from "./pages/akun.js";
import { formatRoleLabel } from "./role-label.js";

const DEFAULT_APP_LOGO = "./assets/logo-aplikasi.png";
const DEFAULT_FAVICON = "./assets/favicon.png";
const DEFAULT_SCHOOL_LOGO = "./assets/logo-sekolah.png";
const WATERMARK_CACHE_KEY = "wongmit.watermark-settings";
const views = {
  dashboard: { label: "Dashboard", render: renderDashboard, init: initDashboard },
  guru: { label: "Guru", render: renderGuru, init: initGuru },
  kelas: { label: "Kelas", render: renderKelas, init: initKelas },
  siswa: { label: "Data Siswa", render: renderSiswa, init: initSiswa },
  mapel: { label: "Mapel", render: renderMapel, init: initMapel },
  gurumengajar: { label: "Guru Mengajar", render: renderGuruMengajar, init: initGuruMengajar },
  absensi: { label: "Absensi", render: renderAbsensi, init: initAbsensi },
  rekap: { label: "Rekap", render: renderRekap, init: initRekap },
  ekskul: { label: "Ekstrakurikuler", render: renderEkskul, init: initEkskul },
  penilaian: { label: "Nilai Harian", render: renderPenilaian, init: initPenilaian },
  pustaka: { label: "Pustaka Digital", render: renderPustaka, init: initPustaka },
  akun: { label: "Pengaturan Akun", render: renderAkun, init: initAkun },
  pengaturan: { label: "Pengaturan Sistem", render: renderPengaturan, init: initPengaturan }
};

const bootView = document.querySelector("#bootView");
const maintenanceView = document.querySelector("#maintenanceView");
const loginView = document.querySelector("#loginView");
const appView = document.querySelector("#appView");
const loginForm = document.querySelector("#loginForm");
const loginButton = document.querySelector("#loginButton");
const loginError = document.querySelector("#loginError");
const passwordInput = document.querySelector("#password");
const togglePasswordButton = document.querySelector("#togglePassword");
const sidebarLogoutButton = document.querySelector("#sidebarLogoutButton");
const topbarLogoutButton = document.querySelector("#topbarLogoutButton");
const profileMenu = document.querySelector("#topbarProfileMenu");
const profileMenuToggle = document.querySelector("#userProfileToggle");
const profileMenuDropdown = document.querySelector("#userProfileDropdown");
const themeToggle = document.querySelector("#themeToggle");
const sidebarToggle = document.querySelector("#sidebarToggle");
const topbarAppName = document.querySelector("#topbarAppName");
const appSidebar = document.querySelector("#appSidebar");
const sidebarBackdrop = document.querySelector("#sidebarBackdrop");
const pageContent = document.querySelector("#pageContent");
const navButtons = document.querySelectorAll("[data-page]");
const navGroups = document.querySelectorAll("[data-nav-group]");
const navGroupToggleButtons = document.querySelectorAll("[data-nav-group-toggle]");
const DEFAULT_SYSTEM_SETTINGS = Object.freeze({
  appName: "WONG MIT",
  tagline: "Sistem Informasi Madrasah",
  version: "2.0",
  maintenanceMode: false,
  watermarkEnabled: true,
  watermarkSource: "sekolah"
});

function readWatermarkCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(WATERMARK_CACHE_KEY) || "{}");
    return {
      watermarkEnabled: typeof cached.watermarkEnabled === "boolean" ? cached.watermarkEnabled : true,
      watermarkSource: cached.watermarkSource === "aplikasi" ? "aplikasi" : "sekolah"
    };
  } catch (error) {
    console.warn("Preferensi watermark lokal tidak dapat dibaca.", error);
    return { watermarkEnabled: true, watermarkSource: "sekolah" };
  }
}

let currentProfile = null;
let currentPage = "dashboard";
let schoolSettings = {};
let systemSettings = { ...DEFAULT_SYSTEM_SETTINGS, ...readWatermarkCache(), appLogoDataUrl: "", faviconDataUrl: "" };
let brandingLoadSequence = 0;
let bootstrapSystemSettingsPromise = null;
let bootstrapSystemSettingsConsumed = false;
let systemSettingsUnsubscribe = null;
let schoolSettingsUnsubscribe = null;
let authRequest = 0;
let pendingLoginError = "";
let sidebarHistoryEntry = false;
let pendingPageNavigation = null;
const desktopBreakpoint = window.matchMedia("(min-width: 768px)");

function applyTheme(theme, { persist = false } = {}) {
  const normalizedTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = normalizedTheme;
  themeToggle.setAttribute("aria-checked", String(normalizedTheme === "dark"));
  if (persist) {
    try {
      localStorage.setItem("wongmit.theme", normalizedTheme);
    } catch (error) {
      console.warn("Preferensi tema lokal tidak dapat disimpan.", error);
    }
  }
}

applyTheme(document.documentElement.dataset.theme);

function setSidebarOpen(isOpen, { fromHistory = false } = {}) {
  const isMobile = !desktopBreakpoint.matches;
  const wasOpen = appSidebar.classList.contains("is-open");
  if (isOpen && isMobile && !wasOpen && !sidebarHistoryEntry) {
    window.history.pushState({ ...(window.history.state || {}), page: currentPage, sidebarOverlay: true }, "", window.location.href);
    sidebarHistoryEntry = true;
  }
  if (!isOpen && wasOpen && sidebarHistoryEntry) {
    sidebarHistoryEntry = false;
    if (!fromHistory) window.history.back();
  }
  appSidebar.classList.toggle("is-open", isOpen && isMobile);
  sidebarBackdrop.classList.toggle("is-visible", isOpen && isMobile);
  sidebarToggle.setAttribute("aria-expanded", String(isOpen && isMobile));
  sidebarToggle.setAttribute("aria-label", isOpen && isMobile ? "Tutup menu" : "Buka menu");
  appSidebar.setAttribute("aria-hidden", String(isMobile && !isOpen));
  appSidebar.inert = isMobile && !isOpen;
}

function closeSidebar() {
  setSidebarOpen(false);
}

function closeProfileMenu({ restoreFocus = false } = {}) {
  profileMenuDropdown.hidden = true;
  profileMenuToggle.setAttribute("aria-expanded", "false");
  if (restoreFocus) profileMenuToggle.focus();
}

function updateProfileSummary(profile) {
  const displayName = profile.displayName || profile.name || "Pengguna";
  const compactRole = formatRoleLabel(profile);
  const photoDataUrl = typeof profile.photoDataUrl === "string"
    && profile.photoDataUrl.length <= 100000
    && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(profile.photoDataUrl)
    ? profile.photoDataUrl
    : "";
  const initial = displayName.trim().charAt(0).toUpperCase() || "W";
  document.querySelector("#userName").textContent = displayName;
  document.querySelector("#userRole").textContent = compactRole;
  document.querySelector("#sidebarUserName").textContent = displayName;
  document.querySelector("#sidebarUserRole").textContent = compactRole;
  [
    document.querySelector("#userInitial"),
    document.querySelector("#sidebarUserInitial")
  ].forEach((avatar) => {
    avatar.replaceChildren();
    avatar.title = `${displayName} · ${compactRole}`;
    if (photoDataUrl) {
      const image = document.createElement("img");
      image.className = "avatar-img";
      image.alt = "";
      image.src = photoDataUrl;
      avatar.append(image);
    } else {
      avatar.textContent = initial;
    }
  });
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
  maintenanceView.hidden = true;
  loginView.hidden = false;
  setLoginError(message);
}

function normalizeSystemSettings(data = {}) {
  return {
    appName: typeof data.appName === "string" && data.appName.trim() ? data.appName.trim() : DEFAULT_SYSTEM_SETTINGS.appName,
    tagline: typeof data.tagline === "string" && data.tagline.trim() ? data.tagline.trim() : DEFAULT_SYSTEM_SETTINGS.tagline,
    version: typeof data.version === "string" && data.version.trim() ? data.version.trim() : DEFAULT_SYSTEM_SETTINGS.version,
    maintenanceMode: data.maintenanceMode === true,
    appLogoDataUrl: typeof data.appLogoDataUrl === "string" ? data.appLogoDataUrl : "",
    faviconDataUrl: typeof data.faviconDataUrl === "string" ? data.faviconDataUrl : "",
    watermarkEnabled: typeof data.watermarkEnabled === "boolean" ? data.watermarkEnabled : true,
    watermarkSource: data.watermarkSource === "aplikasi" ? "aplikasi" : "sekolah"
  };
}

function applyWatermarkSettings() {
  const root = document.documentElement;
  const source = systemSettings.watermarkSource === "aplikasi" ? "aplikasi" : "sekolah";
  const configuredLogo = source === "aplikasi" ? systemSettings.appLogoDataUrl : schoolSettings.schoolLogoDataUrl;
  const fallbackLogo = source === "aplikasi" ? DEFAULT_APP_LOGO : DEFAULT_SCHOOL_LOGO;
  const logo = typeof configuredLogo === "string" && /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/.test(configuredLogo)
    ? configuredLogo
    : fallbackLogo;
  const watermarkUrl = logo.startsWith("data:image/") ? logo : new URL(logo, document.baseURI).href;
  root.dataset.watermarkEnabled = String(systemSettings.watermarkEnabled !== false);
  root.style.setProperty("--watermark-image", `url("${watermarkUrl}")`);
}

function applySystemSettings(data = {}) {
  systemSettings = normalizeSystemSettings(data);
  try {
    localStorage.setItem(WATERMARK_CACHE_KEY, JSON.stringify({
      watermarkEnabled: systemSettings.watermarkEnabled,
      watermarkSource: systemSettings.watermarkSource
    }));
  } catch (error) {
    console.warn("Preferensi watermark lokal tidak dapat disimpan.", error);
  }
  applyWatermarkSettings();
  const { appName, tagline } = systemSettings;
  document.title = `${appName} | ${tagline}`;
  ["#topbarAppName", "#sidebarAppName", "#loginAppName", "#loginAsideAppName", "#maintenanceAppName"].forEach((selector) => {
    const element = document.querySelector(selector);
    if (element) element.textContent = appName;
  });
  ["#sidebarAppTagline", "#loginAppTagline", "#loginAsideTagline", "#maintenanceTagline"].forEach((selector) => {
    const element = document.querySelector(selector);
    if (element) element.textContent = tagline;
  });
  document.querySelectorAll(".brand-lockup img.app-logo").forEach((image) => { image.alt = `Logo ${appName}`; });
  document.querySelectorAll("img.app-logo").forEach((image) => {
    image.src = systemSettings.appLogoDataUrl || DEFAULT_APP_LOGO;
    image.alt = `Logo ${appName}`;
  });
  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon) favicon.href = systemSettings.faviconDataUrl || DEFAULT_FAVICON;
}

function applySchoolSettings(data = {}) {
  schoolSettings = data;
  const logo = typeof data.schoolLogoDataUrl === "string" && data.schoolLogoDataUrl
    ? data.schoolLogoDataUrl
    : DEFAULT_SCHOOL_LOGO;
  document.querySelectorAll("img.school-logo").forEach((image) => { image.src = logo; });
  applyWatermarkSettings();
}

async function loadSystemSettings() {
  const loadSequence = ++brandingLoadSequence;
  let timeoutId;
  try {
    const readSettings = Promise.all([
      getDoc(doc(db, "settings", "system")),
      getDoc(doc(db, "settings", "school"))
    ]).then(([systemSnapshot, schoolSnapshot]) => ({
      system: systemSnapshot.exists() ? systemSnapshot.data() : DEFAULT_SYSTEM_SETTINGS,
      school: schoolSnapshot.exists() ? schoolSnapshot.data() : {},
      loadedFromFirestore: true
    })).catch(() => ({
      system: { ...DEFAULT_SYSTEM_SETTINGS, ...readWatermarkCache() },
      school: {},
      loadedFromFirestore: false
    }));
    const timeout = new Promise((resolve) => { timeoutId = window.setTimeout(() => resolve(null), 1500); });
    const settings = await Promise.race([readSettings, timeout]);
    if (loadSequence !== brandingLoadSequence) return false;
    applySystemSettings(settings?.system || { ...DEFAULT_SYSTEM_SETTINGS, ...readWatermarkCache() });
    applySchoolSettings(settings?.school || {});
    return settings?.loadedFromFirestore === true;
  } catch {
    applySystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, ...readWatermarkCache() });
    applySchoolSettings({});
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function showMaintenance(profile = currentProfile) {
  currentProfile = profile;
  bootView.hidden = true;
  loginView.hidden = true;
  appView.hidden = true;
  maintenanceView.hidden = false;
}

function watchSystemSettings() {
  systemSettingsUnsubscribe?.();
  schoolSettingsUnsubscribe?.();
  try {
    systemSettingsUnsubscribe = onSnapshot(doc(db, "settings", "system"), (snapshot) => {
      applySystemSettings(snapshot.exists() ? snapshot.data() : DEFAULT_SYSTEM_SETTINGS);
      if (!currentProfile || isAdminProfile(currentProfile)) return;
      if (systemSettings.maintenanceMode) showMaintenance(currentProfile);
      else if (!maintenanceView.hidden) showApplication(currentProfile);
    }, () => {
      // Settings memakai fallback default agar masalah jaringan tidak mengunci login.
      applySystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, ...readWatermarkCache() });
      if (currentProfile && !isAdminProfile(currentProfile) && !maintenanceView.hidden) showApplication(currentProfile);
    });
  } catch {
    applySystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, ...readWatermarkCache() });
  }
  try {
    schoolSettingsUnsubscribe = onSnapshot(doc(db, "settings", "school"), (snapshot) => {
      applySchoolSettings(snapshot.exists() ? snapshot.data() : {});
    }, () => applySchoolSettings({}));
  } catch {
    applySchoolSettings({});
  }
}

window.addEventListener("wongmit:system-settings-updated", (event) => {
  applySystemSettings({ ...systemSettings, ...(event.detail || {}) });
});
window.addEventListener("wongmit:school-settings-updated", (event) => {
  applySchoolSettings(event.detail || {});
});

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

function isAdminProfile(profile) {
  return ["admin", "Admin"].includes(profile?.role);
}

function canAccessEkskul(profile) {
  const role = String(profile?.role || "").toLowerCase();
  return role === "admin" || role.includes("guru") || role === "wali kelas" || role === "kepala sekolah";
}

async function loadTeacherRoles(profile) {
  if (!profile.teacherId) return profile;
  try {
    const snapshot = await getDoc(doc(db, "teachers", profile.teacherId));
    if (!snapshot.exists()) return profile;
    const teacher = snapshot.data();
    const teacherRoles = [
      ...(Array.isArray(teacher.roles) ? teacher.roles : []),
      teacher.role
    ].filter((role) => typeof role === "string" && role.trim());
    return {
      ...profile,
      teacherRoles,
      roles: [...new Set([...(Array.isArray(profile.roles) ? profile.roles : []), ...teacherRoles])]
    };
  } catch (error) {
    console.warn(`Tidak dapat memuat role guru ${profile.teacherId}.`, error);
    return profile;
  }
}

function accessiblePageName(pageName) {
  if (!Object.hasOwn(views, pageName)) return "dashboard";
  return pageName === "ekskul" && !canAccessEkskul(currentProfile) ? "dashboard" : pageName;
}

function pageNameFromHash() {
  const pageName = window.location.hash.replace(/^#/, "").split(/[?&]/, 1)[0];
  return accessiblePageName(pageName || "dashboard");
}

function setNavGroupExpanded(group, isExpanded) {
  if (!group) return;
  const toggle = group.querySelector("[data-nav-group-toggle]");
  const submenu = group.querySelector(".nav-submenu");
  group.classList.toggle("is-expanded", isExpanded);
  toggle?.setAttribute("aria-expanded", String(isExpanded));
  if (submenu) {
    submenu.setAttribute("aria-hidden", String(!isExpanded));
    submenu.inert = !isExpanded;
  }
}

function updateNavigationSelection() {
  navButtons.forEach((button) => {
    const isActive = button.dataset.page === currentPage;
    button.classList.toggle("is-active", isActive);
    if (isActive) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  navGroups.forEach((group) => group.classList.toggle("contains-active", Boolean(group.querySelector('.nav-link[aria-current="page"]'))));
  const activeButton = [...navButtons].find((button) => button.dataset.page === currentPage);
  const activeGroup = activeButton?.closest("[data-nav-group]");
  navGroups.forEach((group) => setNavGroupExpanded(group, group === activeGroup));
}

function navigateTo(pageName, { replace = false } = {}) {
  const destination = accessiblePageName(pageName);
  if (!desktopBreakpoint.matches && sidebarHistoryEntry && appSidebar.classList.contains("is-open")) {
    pendingPageNavigation = { destination, replace };
    window.history.back();
    return;
  }
  const destinationHash = `#${destination}`;
  if (window.location.hash === destinationHash) {
    renderPage(destination);
    return;
  }
  const method = replace ? "replaceState" : "pushState";
  window.history[method]({ page: destination }, "", destinationHash);
  renderPage(destination);
}

function syncPageFromLocation() {
  if (!currentProfile || appView.hidden) return;
  const destination = pageNameFromHash();
  if (window.location.hash !== `#${destination}`) {
    window.history.replaceState({ page: destination }, "", `#${destination}`);
  }
  if (destination !== currentPage) renderPage(destination);
}

function handleHistoryNavigation() {
  if (pendingPageNavigation) {
    const { destination, replace } = pendingPageNavigation;
    pendingPageNavigation = null;
    sidebarHistoryEntry = false;
    setSidebarOpen(false, { fromHistory: true });
    navigateTo(destination, { replace });
    return;
  }
  if (sidebarHistoryEntry && !desktopBreakpoint.matches) {
    sidebarHistoryEntry = false;
    setSidebarOpen(false, { fromHistory: true });
    return;
  }
  syncPageFromLocation();
}

function showApplication(profile) {
  currentProfile = profile;
  if (!isAdminProfile(profile) && systemSettings.maintenanceMode) {
    showMaintenance(profile);
    return;
  }
  bootView.hidden = true;
  loginView.hidden = true;
  maintenanceView.hidden = true;
  appView.hidden = false;
  const ekskulNav = document.querySelector("#ekskulNav");
  if (ekskulNav) ekskulNav.hidden = !canAccessEkskul(profile);

  updateProfileSummary(profile);

  const className = profile.className || profile.classId || "";
  const schoolName = document.querySelector("#schoolName");
  schoolName.textContent = className ? `MIS Tanbihul Athfal · ${className}` : "MIS Tanbihul Athfal";
  updateHeaderClock();
  const initialPage = pageNameFromHash();
  if (window.location.hash !== `#${initialPage}`) window.history.replaceState({ page: initialPage }, "", `#${initialPage}`);
  renderPage(initialPage);
}

function renderPage(pageName) {
  if (!isAdminProfile(currentProfile) && systemSettings.maintenanceMode) {
    showMaintenance(currentProfile);
    return;
  }
  pageName = accessiblePageName(pageName);
  const page = views[pageName] || views.dashboard;
  currentPage = pageName in views ? pageName : "dashboard";
  pageContent.innerHTML = page.render(currentProfile || {});
  document.querySelector("#currentPageLabel").textContent = page.label;
  page.init?.(currentProfile || {});
  closeSidebar();
  updateNavigationSelection();
}

window.addEventListener("wongmit:profile-updated", (event) => {
  if (!currentProfile) return;
  currentProfile = { ...currentProfile, ...(event.detail || {}) };
  updateProfileSummary(currentProfile);
});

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
  button.addEventListener("click", () => navigateTo(button.dataset.page));
});

navGroupToggleButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const group = button.closest("[data-nav-group]");
    const isExpanded = button.getAttribute("aria-expanded") === "true";
    if (!isExpanded) navGroups.forEach((otherGroup) => { if (otherGroup !== group) setNavGroupExpanded(otherGroup, false); });
    setNavGroupExpanded(group, !isExpanded);
  });
});

sidebarToggle.addEventListener("click", () => {
  const isOpen = appSidebar.classList.contains("is-open");
  setSidebarOpen(!isOpen);
});

profileMenuToggle.addEventListener("click", () => {
  const shouldOpen = profileMenuDropdown.hidden;
  profileMenuDropdown.hidden = !shouldOpen;
  profileMenuToggle.setAttribute("aria-expanded", String(shouldOpen));
});

topbarLogoutButton.addEventListener("click", () => sidebarLogoutButton.click());
themeToggle.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", { persist: true });
});

document.addEventListener("click", (event) => {
  if (!profileMenu.contains(event.target)) closeProfileMenu();
});

topbarAppName.addEventListener("click", (event) => {
  event.preventDefault();
  navigateTo("dashboard");
});

sidebarBackdrop.addEventListener("click", closeSidebar);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeSidebar();
    if (!profileMenuDropdown.hidden) closeProfileMenu({ restoreFocus: true });
  }
});
desktopBreakpoint.addEventListener("change", closeSidebar);
window.addEventListener("popstate", handleHistoryNavigation);
window.addEventListener("hashchange", syncPageFromLocation);

document.addEventListener("click", (event) => {
  const pageLink = event.target.closest("[data-page-link]");
  if (!pageLink) return;
  event.preventDefault();
  closeProfileMenu();
  navigateTo(pageLink.dataset.pageLink);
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

document.querySelector("#maintenanceLogoutButton").addEventListener("click", async () => {
  try {
    await signOutUser();
  } catch (error) {
    window.alert(getLoginErrorMessage(error));
  }
});

applySystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, ...readWatermarkCache() });
// Muat identitas aplikasi sejak shell dibuka; kegagalan Firestore memakai default.
bootstrapSystemSettingsPromise = loadSystemSettings();
updateHeaderClock();
setInterval(updateHeaderClock, 30000);
setSidebarOpen(false);

watchAuthState(async (user) => {
  const requestId = ++authRequest;
  if (!user) {
    currentProfile = null;
    systemSettingsUnsubscribe?.();
    systemSettingsUnsubscribe = null;
    schoolSettingsUnsubscribe?.();
    schoolSettingsUnsubscribe = null;
    showLogin(pendingLoginError);
    pendingLoginError = "";
    return;
  }

  bootView.hidden = false;
  loginView.hidden = true;
  appView.hidden = true;

  try {
    let profile = await getUserProfile(user);
    if (requestId !== authRequest) return;
    if (!profile || profile.isActive !== true) {
      pendingLoginError = "Profil akun belum aktif atau belum memiliki role. Hubungi administrator sekolah.";
      await signOutUser();
      return;
    }
    profile = await loadTeacherRoles(profile);
    if (requestId !== authRequest) return;
    if (!profile.role && !profile.roles.length && !profile.teacherRoles?.length) {
      pendingLoginError = "Profil akun belum aktif atau belum memiliki role. Hubungi administrator sekolah.";
      await signOutUser();
      return;
    }
    if (!bootstrapSystemSettingsConsumed && bootstrapSystemSettingsPromise) {
      bootstrapSystemSettingsConsumed = true;
      if (!await bootstrapSystemSettingsPromise) await loadSystemSettings();
    } else {
      await loadSystemSettings();
    }
    if (requestId !== authRequest) return;
    showApplication(profile);
    watchSystemSettings();
  } catch (error) {
    if (requestId !== authRequest) return;
    pendingLoginError = error?.code === "permission-denied"
      ? "Akses profil ditolak. Pastikan akun sudah aktif dan role-nya telah disiapkan."
      : "Profil akun tidak dapat dimuat. Periksa koneksi atau hubungi administrator.";
    await signOutUser();
  }
});
