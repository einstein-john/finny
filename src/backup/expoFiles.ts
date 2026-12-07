import { File, Paths } from 'expo-file-system';
import { MAX_BACKUP_BYTES } from './backupService';
import { BackupError } from '../contracts/backup';

/** Injected so this module does not depend on expo-sharing (not installed): (uri, mimeType) => Promise<void>. */
export type ShareFn = (fileUri: string, mimeType: string) => Promise<void>;

const safeName = (n: string) => n.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) || 'finny-export';

/**
 * Writes bytes to a temporary file in the app cache directory, hands it to the share sheet, and ALWAYS deletes the
 * temp file afterwards (even if sharing fails or is cancelled). Never logs contents.
 */
export async function saveToCacheAndShare(bytes: Uint8Array, fileName: string, mimeType: string, share: ShareFn): Promise<void> {
  const file = new File(Paths.cache, safeName(fileName));
  try {
    if (file.exists) file.delete();
    file.create();
    file.write(bytes);
    await share(file.uri, mimeType);
  } finally {
    try { if (file.exists) file.delete(); } catch { /* best effort: cache dir is also purgeable by the OS */ }
  }
}

/** Reads a user-picked file, refusing anything over the backup size cap BEFORE loading it into memory. */
export async function readPickedFile(uri: string): Promise<Uint8Array> {
  const file = new File(uri);
  if (!file.exists) throw new BackupError('invalid_file', 'File not found');
  if (file.size > MAX_BACKUP_BYTES) throw new BackupError('file_too_large', 'Backup file is too large');
  return file.bytes();
}
