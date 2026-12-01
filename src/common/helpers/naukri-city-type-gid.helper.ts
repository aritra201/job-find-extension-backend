/**
 * Naukri SRP uses `cityTypeGid` (not our internal city.json ids).
 * Partial map for common India metros — unknown cities fall back to `location` on the API only.
 */
const NAUKRI_CITY_TYPE_GID: Record<string, number> = {
  kolkata: 232,
  bengaluru: 97,
  bangalore: 97,
  hyderabad: 17,
  chennai: 183,
  mumbai: 199,
  'delhi-ncr': 220,
  delhi: 220,
  noida: 220,
  gurugram: 220,
  gurgaon: 220,
  pune: 139,
  ahmedabad: 124,
  jaipur: 160,
  kochi: 171,
  coimbatore: 46,
  chandigarh: 39,
  indore: 149,
  lucknow: 184,
  bhubaneswar: 25,
  patna: 238,
  guwahati: 134,
};

/** Resolve Naukri `cityTypeGid` from a free-text location like "Kolkata, West Bengal". */
export function resolveNaukriCityTypeGid(location: string | null | undefined): number | null {
  if (!location?.trim()) return null;
  const first = location.split(',')[0]?.trim().toLowerCase() ?? '';
  if (!first) return null;
  const direct = NAUKRI_CITY_TYPE_GID[first];
  if (direct != null) return direct;
  for (const [name, gid] of Object.entries(NAUKRI_CITY_TYPE_GID)) {
    if (first.includes(name) || name.includes(first)) return gid;
  }
  return null;
}