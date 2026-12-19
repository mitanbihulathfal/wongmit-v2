function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

export function renderDashboard(profile) {
  const displayName = escapeHtml(profile.displayName || "Guru").split(" ")[0];
  return `
    <section aria-labelledby="dashboardTitle">
      <p class="page-eyebrow">RUANG KERJA</p>
      <h1 id="dashboardTitle" class="page-title">Dashboard</h1>
      <p class="page-description">Ringkasan aktivitas dan akses cepat untuk mendukung kegiatan sekolah.</p>

      <div class="welcome-band">
        <div class="welcome-copy">
          <p class="welcome-kicker">WONG MIT · MIS TANBIHUL ATHFAL</p>
          <h2>Selamat datang, ${displayName}.</h2>
          <p>Ruang kerja digital Anda siap digunakan. Pilih menu untuk melanjutkan aktivitas.</p>
        </div>
        <span class="welcome-mark" aria-hidden="true">W</span>
      </div>

      <h2 class="dashboard-section-title">Akses cepat</h2>
      <div class="quick-links">
        <a class="quick-link" href="#absensi" data-page-link="absensi">
          <span class="quick-link-icon" aria-hidden="true">◷</span>
          <span class="quick-link-text"><strong>Absensi</strong><small>Catat kehadiran kelas</small></span>
          <span class="quick-link-arrow" aria-hidden="true">→</span>
        </a>
        <a class="quick-link" href="#rekap" data-page-link="rekap">
          <span class="quick-link-icon" aria-hidden="true">▤</span>
          <span class="quick-link-text"><strong>Rekap</strong><small>Lihat ringkasan kehadiran</small></span>
          <span class="quick-link-arrow" aria-hidden="true">→</span>
        </a>
        <a class="quick-link" href="#pengaturan" data-page-link="pengaturan">
          <span class="quick-link-icon" aria-hidden="true">⚙</span>
          <span class="quick-link-text"><strong>Pengaturan</strong><small>Kelola preferensi akun</small></span>
          <span class="quick-link-arrow" aria-hidden="true">→</span>
        </a>
      </div>
    </section>`;
}