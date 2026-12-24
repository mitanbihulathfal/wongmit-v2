const ROLE_LABELS = [
  ["admin", "Admin"],
  ["kepsek", "Kepala Sekolah"],
  ["kepalasekolah", "Kepala Sekolah"],
  ["walikelas", "Wali Kelas"],
  ["gurumapel", "Guru Mapel"],
  ["guruekskul", "Guru Ekskul"]
];

function normalizeRole(role) {
  return String(role ?? "").trim().toLocaleLowerCase("id").replace(/[\s_-]+/g, "");
}

function roleValues(profile = {}) {
  const teacherProfile = profile.teacherProfile || {};
  return [
    ...(Array.isArray(profile.roles) ? profile.roles : []),
    profile.role,
    ...(Array.isArray(profile.teacherRoles) ? profile.teacherRoles : []),
    ...(Array.isArray(teacherProfile.roles) ? teacherProfile.roles : []),
    teacherProfile.role
  ];
}

export function roleLabels(profile = {}) {
  const normalizedRoles = new Set(roleValues(profile).map(normalizeRole));
  const labels = [...new Set(ROLE_LABELS
    .filter(([value]) => normalizedRoles.has(value))
    .map(([, label]) => label))];
  return labels.length ? labels : ["Guru"];
}

export function getRoleLabels(profile = {}) {
  return roleLabels(profile);
}

export function formatRoleLabel(profile = {}) {
  return roleLabels(profile).join(", ");
}
