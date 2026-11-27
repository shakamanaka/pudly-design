import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { MAX_PROMPT_ARTIFACT_BYTES, type RunArtifactStore } from '../../application/run-artifacts.js';
import { lstat, mkdir, open, readFile, rename, unlink } from './persistence-fs.js';

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class RunArtifactError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'RunArtifactError'; }
}

function location(directory: string, runId: string, attemptIndex: number): { dir: string; file: string } {
  if (!RUN_ID.test(runId)) throw new RunArtifactError('run-artifact.id', 'Run ID must be a UUID.');
  if (!Number.isInteger(attemptIndex) || attemptIndex < 0 || attemptIndex > 99) throw new RunArtifactError('run-artifact.attempt', 'Attempt index is invalid.');
  const dir = join(directory, runId.toLowerCase());
  return { dir, file: join(dir, `attempt-${attemptIndex}.prompt.txt`) };
}

/** Owner-only, atomically written prompt sidecars at `<runs>/<runId>/attempt-<n>.prompt.txt`. */
export class LocalRunArtifactStore implements RunArtifactStore {
  constructor(readonly directory: string) {}

  async savePrompt(runId: string, attemptIndex: number, text: string): Promise<void> {
    const { dir, file } = location(this.directory, runId, attemptIndex);
    if (Buffer.byteLength(text, 'utf8') > MAX_PROMPT_ARTIFACT_BYTES) throw new RunArtifactError('run-artifact.size', 'Prompt exceeds the per-file retention bound.');
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const temporary = join(dir, `${randomUUID()}.tmp`);
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(text, 'utf8'); await handle.sync(); }
    catch (error) { await handle.close(); await unlink(temporary).catch(() => undefined); throw error; }
    await handle.close();
    try { await rename(temporary, file); }
    catch (error) { await unlink(temporary).catch(() => undefined); throw error; }
  }

  async loadPrompt(runId: string, attemptIndex: number): Promise<string | null> {
    const { file } = location(this.directory, runId, attemptIndex);
    try {
      const meta = await lstat(file);
      if (!meta.isFile() || meta.isSymbolicLink() || meta.size > MAX_PROMPT_ARTIFACT_BYTES) return null;
      return await readFile(file, 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    }
  }
}
