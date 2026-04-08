export const COMPANY_CONTACT_CAPTURE_SOURCE = [
  'company_website',
  'linkedin_company',
  'extension_other',
] as const;

export type CompanyContactCaptureSource =
  (typeof COMPANY_CONTACT_CAPTURE_SOURCE)[number];

export const COMPANY_CONTACT_VERIFICATION_STATUS = [
  'unverified',
  'pending',
  'verified',
] as const;

export type CompanyContactVerificationStatus =
  (typeof COMPANY_CONTACT_VERIFICATION_STATUS)[number];
