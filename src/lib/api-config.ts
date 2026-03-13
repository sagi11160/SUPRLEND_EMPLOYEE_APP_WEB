/**
 * Centralized API base URL configuration.
 *
 * API calls use relative paths (/api/**) which Firebase Hosting
 * rewrites to the Cloud Run backend (shift-manager-server).
 */
export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? "";
