export const PLATFORM_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "VERIFICATION_ADMIN",
  "CATALOGUE_ADMIN",
  "SUPPORT_ADMIN",
] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];
