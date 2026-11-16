/** Ensure external links use an https:// prefix for storage and apply-profile mapping. */
export function normalizeHttpUrl(value: string | null | undefined): string | null {
  const t = (value ?? '').trim();
  if (!t) return null;
  if (/^https:\/\//i.test(t)) return t;
  if (/^http:\/\//i.test(t)) return t.replace(/^http:\/\//i, 'https://');
  if (t.startsWith('//')) return `https:${t}`;
  return `https://${t.replace(/^\/+/, '')}`;
}

/** Normalize linkedin / github / website on parsed resume JSON after AI extract. */
export function normalizeParsedResumeUrls<T extends Record<string, unknown>>(data: T): T {
  const contact = data.contact;
  if (contact && typeof contact === 'object' && !Array.isArray(contact)) {
    const c = contact as Record<string, unknown>;
    for (const key of ['linkedin', 'github', 'website'] as const) {
      const raw = c[key];
      if (raw != null && String(raw).trim()) {
        c[key] = normalizeHttpUrl(String(raw));
      }
    }
  }

  const projects = data.projects;
  if (Array.isArray(projects)) {
    for (const row of projects) {
      if (!row || typeof row !== 'object') continue;
      const p = row as Record<string, unknown>;
      if (p.url != null && String(p.url).trim()) {
        p.url = normalizeHttpUrl(String(p.url));
      }
    }
  }

  return data;
}