export function getProfileSettings(profiles, name) {
  if (name == null) return {};
  return profiles[name]?.settings ?? {};
}
