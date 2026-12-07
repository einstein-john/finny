/**
 * Real ModelFilePort over expo-file-system 58 (File, DownloadTask). Type-checked only (native runtime needed).
 * Hashing uses the native streaming `File.digest('SHA-256')` (expo-crypto's digest() needs the whole file in one
 * buffer, not viable for a multi-GB GGUF).
 */
import { DownloadTask, File } from 'expo-file-system';
import type { DownloadHandle, ModelFilePort } from './modelManager';

export function createExpoModelFiles(): ModelFilePort {
  return {
    startDownload(url, partPath, onProgress, resumeToken): DownloadHandle {
      const options = { onProgress: (p: { bytesWritten: number; totalBytes: number }) => onProgress(p.bytesWritten, p.totalBytes) };
      const task = resumeToken
        ? DownloadTask.fromSavable(JSON.parse(resumeToken), options)
        : File.createDownloadTask(url, new File(partPath), options);
      const start = resumeToken ? task.resumeAsync() : task.downloadAsync();
      return {
        done: start.then((f) => (f === null ? 'paused' : 'completed') as 'completed' | 'paused'),
        cancel: () => task.cancel(),
        async pause() {
          await task.pauseAsync();
          try { return JSON.stringify(task.savable()); } catch { return null; }
        },
      };
    },
    sha256: async (path) => (await new File(path).digest('SHA-256')).toLowerCase(),
    size: (path) => new File(path).size,
    move: (from, to) => new File(from).moveSync(new File(to), { overwrite: true }),
    remove: (path) => { const f = new File(path); if (f.exists) f.delete(); },
  };
}
