const ROLE_LABELS = new Map([
  ["admin", "Admin"],
  ["kepsek", "Kepala Sekolah"],
  ["kepalasekolah", "Kepala Sekolah"],
  ["walikelas", "Wali Kelas"],
  ["gurumapel", "Guru Mapel"],
  ["guruekskul", "Guru Ekskul"]
]);

function normalizeRole(role) {
  return String(role ?? "").trim().toLocaleLowerCase("id").replace(/[\s_-]+/g, "");
}

export function getRoleLabels(profile = {}) {
  const sourceRoles = [
    ...(Array.isArray(profile.roles) ? profile.roles : []),
    profile.role
  ];
  const labels = [...new Set(sourceRoles
    .map((role) => ROLE_LABELS.get(normalizeRole(role)))
    .filter(Boolean))];
  return labels.length ? labels : ["Guru"];
}

export function formatRoleLabel(profile = {}) {
  return getRoleLabels(profile).join(", ");
}
