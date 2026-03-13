/**
 * GCS Session Store
 *
 * Persists the whatsapp-web.js LocalAuth session directory to Google Cloud
 * Storage so that Cloud Run deployments/restarts can restore the session
 * without requiring a new QR scan.
 *
 * Compression is done via the system `tar` CLI (available on Linux/Cloud Run).
 * On Windows dev machines the tar commands are wrapped in try/catch and simply
 * skipped when `tar` is unavailable, so local development is unaffected.
 */

import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { storage } from '../lib/firebase-admin';

// The session directory used by LocalAuth (relative to the server/ working dir)
const SESSION_PATH = path.join(__dirname, '../../whatsapp-session');

// GCS object key for the session archive
const GCS_OBJECT_PATH = 'whatsapp-session/session-backup.tar.gz';

/** Return the default storage bucket */
function getBucket() {
  return storage.bucket();
}

/**
 * Check whether the local session directory exists and contains at least one
 * file so we can distinguish "empty / missing" from "populated".
 */
function isSessionDirPopulated(): boolean {
  if (!fs.existsSync(SESSION_PATH)) return false;
  try {
    const entries = fs.readdirSync(SESSION_PATH);
    return entries.length > 0;
  } catch {
    return false;
  }
}

/**
 * saveSessionToGCS
 *
 * Tarballs `./whatsapp-session/` and uploads the archive to GCS.
 * Called fire-and-forget after successful WhatsApp authentication.
 */
export async function saveSessionToGCS(): Promise<void> {
  if (!isSessionDirPopulated()) {
    console.log('💾 [GCS] Session directory is empty — skipping save');
    return;
  }

  const tmpArchive = path.join(__dirname, '../../whatsapp-session-backup.tar.gz');

  try {
    console.log('☁️  [GCS] Compressing WhatsApp session...');
    execSync(
      `tar -czf "${tmpArchive}" -C "${path.dirname(SESSION_PATH)}" "${path.basename(SESSION_PATH)}"`,
      { stdio: 'pipe' }
    );
  } catch (err: any) {
    if (err.status === 1) {
      // Exit code 1 means "file changed as we read it" - extremely common with LevelDB files in Chromium, it's safe to ignore.
      console.log('☁️  [GCS] tar reported files changed during read (exit code 1) — ignoring and proceeding with save.');
    } else {
      console.warn('⚠️  [GCS] tar not available or compression failed — skipping GCS save:', err.message);
      return;
    }
  }

  try {
    const bucket = getBucket();
    await bucket.upload(tmpArchive, { destination: GCS_OBJECT_PATH });
    console.log(`✅ [GCS] Session saved to gs://${bucket.name}/${GCS_OBJECT_PATH}`);
  } catch (err: any) {
    console.error('❌ [GCS] Failed to upload session to GCS:', err.message || err);
  } finally {
    // Always clean up the local temp archive regardless of success/failure
    try {
      if (fs.existsSync(tmpArchive)) fs.unlinkSync(tmpArchive);
    } catch { /* ignore */ }
  }
}

/**
 * restoreSessionFromGCS
 *
 * Downloads the session archive from GCS and extracts it to
 * `./whatsapp-session/`.  Only runs when the local directory is missing or
 * empty so it never overwrites an already-active session.
 */
export async function restoreSessionFromGCS(): Promise<void> {
  if (isSessionDirPopulated()) {
    console.log('💾 [GCS] Local session already exists — skipping restore');
    return;
  }

  const tmpArchive = path.join(__dirname, '../../whatsapp-session-restore.tar.gz');

  try {
    const bucket = getBucket();
    const file = bucket.file(GCS_OBJECT_PATH);

    const [exists] = await file.exists();
    if (!exists) {
      console.log('ℹ️  [GCS] No session backup found in GCS — fresh start');
      return;
    }

    console.log(`☁️  [GCS] Downloading session backup from gs://${bucket.name}/${GCS_OBJECT_PATH}...`);
    await file.download({ destination: tmpArchive });
    console.log('✅ [GCS] Session backup downloaded');
  } catch (err) {
    console.error('❌ [GCS] Failed to download session from GCS:', (err as Error).message);
    return;
  }

  try {
    // Ensure the parent directory exists before extracting
    if (!fs.existsSync(path.dirname(SESSION_PATH))) {
      fs.mkdirSync(path.dirname(SESSION_PATH), { recursive: true });
    }

    console.log('📦 [GCS] Extracting session archive...');
    execSync(
      `tar -xzf "${tmpArchive}" -C "${path.dirname(SESSION_PATH)}"`,
      { stdio: 'pipe' }
    );
    console.log('✅ [GCS] Session restored from GCS backup');
  } catch (err) {
    console.warn('⚠️  [GCS] tar not available or extraction failed — skipping GCS restore:', (err as Error).message);
    // Clean up potentially incomplete extraction
    try {
      if (fs.existsSync(SESSION_PATH)) {
        fs.rmSync(SESSION_PATH, { recursive: true, force: true });
      }
    } catch { /* ignore */ }
  } finally {
    try {
      if (fs.existsSync(tmpArchive)) fs.unlinkSync(tmpArchive);
    } catch { /* ignore */ }
  }
}

/**
 * deleteSessionFromGCS
 *
 * Removes the session backup from GCS.  Called when the local session is
 * intentionally wiped (auth failure, manual reset) so stale credentials are
 * not restored on the next cold start.
 */
export async function deleteSessionFromGCS(): Promise<void> {
  try {
    const bucket = getBucket();
    const file = bucket.file(GCS_OBJECT_PATH);

    const [exists] = await file.exists();
    if (!exists) {
      console.log('ℹ️  [GCS] No session backup to delete');
      return;
    }

    await file.delete();
    console.log(`🗑️  [GCS] Session backup deleted from gs://${bucket.name}/${GCS_OBJECT_PATH}`);
  } catch (err) {
    console.error('❌ [GCS] Failed to delete session from GCS:', (err as Error).message);
  }
}
