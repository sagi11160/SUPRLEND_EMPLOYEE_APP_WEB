/**
 * Centralized server configuration.
 * Single source of truth for secrets — no fallback duplication.
 */

if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  throw new Error('FATAL: JWT_SECRET environment variable is required in production');
}

if (!process.env.JWT_SECRET) {
  console.warn('⚠️  JWT_SECRET is not set — using insecure default. Set JWT_SECRET before production!');
}

export const JWT_SECRET = process.env.JWT_SECRET || 'suprlend-default-secret-change-in-production';
