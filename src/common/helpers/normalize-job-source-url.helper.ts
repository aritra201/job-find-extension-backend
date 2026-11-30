/** Stable numeric id from LinkedIn job view URLs (slug or /view/{id}). */
export function extractLinkedInJobId(url: string | null | undefined): string | null {
  const raw = (url ?? '').trim();
  if (!raw || !/linkedin\.com/i.test(raw)) return null;
  try {
    const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const path = u.pathname.replace(/\/$/, '');
    const numericPath = path.match(/\/jobs\/view\/(\d{5,})\/?$/i);
    if (numericPath?.[1]) return numericPath[1];
    const slugTail = path.match(/\/jobs\/view\/[^/]+-(\d{5,})\/?$/i);
    if (slugTail?.[1]) return slugTail[1];
    const legacy = path.match(/\/view\/(\d{5,})\/?$/i);
    if (legacy?.[1]) return legacy[1];
  } catch {
    const m =
      raw.match(/\/jobs\/view\/(\d{5,})/i) ??
      raw.match(/\/jobs\/view\/[^/]+-(\d{5,})/i);
    if (m?.[1]) return m[1];
  }
  return null;
}

/**
 * Canonical posting URL for dedupe/storage (strip tracking query params).
 * LinkedIn → https://www.linkedin.com/jobs/view/{id}
 */
export function normalizeJobSourceUrl(
  url: string | null | undefined,
  platform?: string | null,
): string | null {
  const t = (url ?? '').trim();
  if (!t) return null;

  const platformIsLinkedIn =
    platform === 'linkedin' || /linkedin\.com/i.test(t);

  if (platformIsLinkedIn) {
    const jobId = extractLinkedInJobId(t);
    if (jobId) {
      return `https://www.linkedin.com/jobs/view/${jobId}`;
    }
    try {
      const u = new URL(t.startsWith('http') ? t : `https://${t}`);
      return `${u.origin}${u.pathname.replace(/\/$/, '')}`;
    } catch {
      return t.split('?')[0]?.split('#')[0] ?? t;
    }
  }

  if (platform === 'indeed' || /indeed\.com/i.test(t)) {
    try {
      const u = new URL(t.startsWith('http') ? t : `https://${t}`);
      const jk = u.searchParams.get('jk');
      if (jk) {
        const host = u.hostname || 'www.indeed.com';
        const params = new URLSearchParams({ jk, from: 'serp', vjs: '3' });
        return `https://${host}/viewjob?${params.toString()}`;
      }
    } catch {
      /* fall through */
    }
  }

  return t.split('?')[0]?.split('#')[0] ?? t;
}

export function jobSourceUrlsEquivalent(
  a: string | null | undefined,
  b: string | null | undefined,
  platform?: string | null,
): boolean {
  const na = normalizeJobSourceUrl(a, platform);
  const nb = normalizeJobSourceUrl(b, platform);
  if (na && nb && na === nb) return true;

  if (platform === 'linkedin' || /linkedin\.com/i.test(a ?? '') || /linkedin\.com/i.test(b ?? '')) {
    const ida = extractLinkedInJobId(a);
    const idb = extractLinkedInJobId(b);
    if (ida && idb && ida === idb) return true;
  }

  return false;
}