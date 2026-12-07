import * as Sharing from 'expo-sharing';
import { saveToCacheAndShare } from '../../../backup/expoFiles';

export interface ShareableFile { bytes: Uint8Array; fileName: string; mimeType: string }

/**
 * Writes the file to the app cache, opens the system share sheet and always deletes the temp file afterwards.
 * Returns 'unavailable' when the device has no share sheet. Never logs contents.
 */
export async function shareFile(file: ShareableFile): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  await saveToCacheAndShare(file.bytes, file.fileName, file.mimeType, (uri, mimeType) => Sharing.shareAsync(uri, { mimeType }));
  return 'shared';
}
