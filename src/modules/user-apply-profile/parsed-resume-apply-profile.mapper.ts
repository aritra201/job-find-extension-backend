import { normalizeHttpUrl } from 'src/common/helpers/normalize-http-url.helper';
import type { UpsertApplyProfileDto } from './dto/upsert-apply-profile.dto';

export type ApplyProfileFieldPreview = {
  field: string;
  label: string;
  value: string;
  source: string;
};

type ExperienceRow = {
  company?: string | null;
  title?: string | null;
  location?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  is_current?: boolean;
};

type ContactBlock = {
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  linkedin?: string | null;
  github?: string | null;
  website?: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function str(value: unknown): string | undefined {
  if (value == null) return undefined;
  const t = String(value).trim();
  return t || undefined;
}

/** Parse YYYY, YYYY-MM, or ISO-ish start from resume AI dates. */
function parseDateParts(raw: string | null | undefined): { year: number; month: number } | null {
  const t = (raw ?? '').trim();
  if (!t || /present|current/i.test(t)) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  const iso = /^(\d{4})(?:-(\d{1,2}))?/.exec(t);
  if (iso) {
    return {
      year: Number(iso[1]),
      month: iso[2] ? Number(iso[2]) : 1,
    };
  }
  const yearOnly = /^(\d{4})$/.exec(t);
  if (yearOnly) return { year: Number(yearOnly[1]), month: 1 };
  return null;
}

function monthsBetween(
  start: string | null | undefined,
  end: string | null | undefined,
): number | null {
  const s = parseDateParts(start);
  const e = parseDateParts(end);
  if (!s || !e) return null;
  const sm = s.year * 12 + (s.month - 1);
  const em = e.year * 12 + (e.month - 1);
  const diff = em - sm + 1;
  return diff > 0 ? diff : null;
}

function totalExperienceMonths(experience: ExperienceRow[]): number | null {
  if (!experience.length) return null;
  let sum = 0;
  let any = false;
  for (const row of experience) {
    const part = monthsBetween(row.start_date, row.end_date ?? (row.is_current ? 'present' : null));
    if (part) {
      sum += part;
      any = true;
    }
  }
  return any ? Math.min(sum, 600) : null;
}

function splitLocation(location: string): {
  city?: string;
  state?: string;
  country?: string;
} {
  const parts = location
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return {};
  if (parts.length === 1) return { city: parts[0] };
  if (parts.length === 2) return { city: parts[0], state: parts[1] };
  return {
    city: parts[0],
    state: parts[1],
    country: parts.slice(2).join(', '),
  };
}

/** Job posting locations like "Remote" — not the candidate's home city. */
function isWorkLocationLabel(location: string): boolean {
  const t = location.trim();
  if (!t) return true;
  return /^(remote|hybrid|on-?site|onsite|work from home|wfh|anywhere|global|distributed)$/i.test(
    t,
  );
}

function isGeographicLocation(location: string): boolean {
  const t = location.trim();
  if (!t) return false;
  if (isWorkLocationLabel(t)) return false;
  // "Remote, India" is still not a useful home address — prefer contact.location
  if (t.includes(',') && isWorkLocationLabel(t.split(',')[0].trim())) return false;
  return true;
}

function pushLocationParts(
  loc: ReturnType<typeof splitLocation>,
  source: string,
  push: (field: keyof UpsertApplyProfileDto, label: string, value: unknown, source: string) => void,
  suggestion: UpsertApplyProfileDto,
) {
  const s = suggestion as Record<string, unknown>;
  if (loc.city && !s.current_city) {
    push('current_city', 'City', loc.city, source);
  }
  if (loc.state && !s.current_state) {
    push('current_state', 'State', loc.state, source);
  }
  if (loc.country && !s.current_country) {
    push('current_country', 'Country', loc.country, source);
  }
}

export function mapParsedResumeToApplyProfile(parsed: Record<string, unknown>): {
  suggestion: UpsertApplyProfileDto;
  preview: ApplyProfileFieldPreview[];
} {
  const contact = (asRecord(parsed.contact) ?? {}) as ContactBlock;
  const experience = Array.isArray(parsed.experience)
    ? (parsed.experience as ExperienceRow[])
    : [];
  const current =
    experience.find((e) => e.is_current) ?? experience[0] ?? null;

  const suggestion: UpsertApplyProfileDto = {};
  const preview: ApplyProfileFieldPreview[] = [];

  const push = (field: keyof UpsertApplyProfileDto, label: string, value: unknown, source: string) => {
    if (value === undefined || value === null || value === '') return;
    (suggestion as Record<string, unknown>)[field as string] = value;
    preview.push({
      field: String(field),
      label,
      value: Array.isArray(value) ? value.join(', ') : String(value),
      source,
    });
  };

  // Home / contact address first (contact.location = e.g. "Kolkata, West Bengal")
  const contactLoc = str(contact.location);
  if (contactLoc) {
    pushLocationParts(splitLocation(contactLoc), 'contact → location', push, suggestion);
    push('preferred_locations', 'Preferred locations', [contactLoc], 'contact → location');
  }

  if (current) {
    push('current_company', 'Current company', str(current.company), 'experience → current role');
    push('current_designation', 'Current designation', str(current.title), 'experience → current role');
    const expLoc = str(current.location);
    if (expLoc && isGeographicLocation(expLoc)) {
      pushLocationParts(splitLocation(expLoc), 'experience → location', push, suggestion);
    }
  }

  const totalMonths = totalExperienceMonths(experience);
  if (totalMonths != null) {
    push('total_experience_months', 'Total experience (months)', totalMonths, 'experience → date range sum');
  }

  const mapped = suggestion as Record<string, unknown>;
  const hasLocality =
    Boolean(mapped.current_city) || Boolean(mapped.current_state) || Boolean(contactLoc);
  if (hasLocality && !mapped.current_country) {
    push('current_country', 'Country', 'India', 'default → India when country omitted');
  }

  push(
    'linkedin_url',
    'LinkedIn URL',
    normalizeHttpUrl(str(contact.linkedin) ?? null),
    'contact → linkedin',
  );
  push('github_url', 'GitHub URL', normalizeHttpUrl(str(contact.github) ?? null), 'contact → github');
  push(
    'portfolio_url',
    'Portfolio URL',
    normalizeHttpUrl(str(contact.website) ?? null),
    'contact → website',
  );

  const summary =
    str(parsed.summary) ??
    str(parsed.headline) ??
    undefined;
  push('summary_note', 'Summary / about', summary, 'resume → summary or headline');

  return { suggestion, preview };
}

export function mergeApplyProfileSuggestion(
  existing: UpsertApplyProfileDto | null,
  suggestion: UpsertApplyProfileDto,
  fillOnlyEmpty: boolean,
): UpsertApplyProfileDto {
  const base: UpsertApplyProfileDto = {
    ...(existing ?? {}),
  };
  for (const [key, val] of Object.entries(suggestion)) {
    if (val === undefined || val === null) continue;
    const k = key as keyof UpsertApplyProfileDto;
    if (fillOnlyEmpty) {
      const current = base[k];
      if (
        current !== undefined &&
        current !== null &&
        current !== '' &&
        !(Array.isArray(current) && current.length === 0)
      ) {
        continue;
      }
    }
    (base as Record<string, unknown>)[key] = val;
  }
  return base;
}