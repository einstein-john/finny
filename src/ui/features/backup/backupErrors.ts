import { BackupError, type BackupErrorCode } from '../../../contracts/backup';
import type { MessageKey } from '../../../i18n';

const KEYS: Record<BackupErrorCode, MessageKey> = {
  unencrypted_not_acknowledged: 'backup.error.unencrypted', weak_passphrase: 'backup.error.weak', passphrase_required: 'backup.error.passphraseRequired',
  decrypt_failed: 'backup.error.decrypt', file_too_large: 'backup.error.tooLarge', invalid_file: 'backup.error.invalid',
  unsupported_version: 'backup.error.version', validation_failed: 'backup.error.invalid', confirm_replace_required: 'backup.error.confirm',
  blocked: 'backup.error.blocked', import_failed: 'backup.error.importFailed',
};

/** Maps any thrown value to a translated, generic message key. Error text from the service is never shown. */
export function backupErrorKey(e: unknown): MessageKey {
  return e instanceof BackupError ? KEYS[e.code] : 'backup.error.unexpected';
}
export const backupErrorCode = (e: unknown): BackupErrorCode | null => (e instanceof BackupError ? e.code : null);
