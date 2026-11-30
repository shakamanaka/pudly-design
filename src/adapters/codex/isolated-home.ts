import { chmod, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { prepareIsolatedCodexHome } from "./app-server-transport";

export type AuthSyncResult = "unchanged" | "synced" | "skipped";

export type IsolatedCodexHome = {
  readonly dir: string;
  /** Writes a rotated auth.json back to the real Codex home when the copy changed. Never throws. */
  syncBack(): Promise<AuthSyncResult>;
  /** Syncs auth back, then deletes the isolated home. Safe to call more than once. */
  dispose(): Promise<AuthSyncResult>;
};

export function defaultCodexHome(): string {
  return process.env.CODEX_HOME ?? join(homedir(), ".codex");
}

function parsesAsJson(text: string): boolean {
  try { JSON.parse(text); return true; } catch { return false; }
}

function refreshedAt(text: string): number {
  try {
    const value = (JSON.parse(text) as { last_refresh?: unknown }).last_refresh;
    return typeof value === "string" && Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
  } catch { return 0; }
}

/**
 * Replaces `target` atomically (temp file in the same directory, then rename) keeping its permission bits.
 * Exported for tests.
 */
export async function atomicWriteKeepingMode(target: string, content: string): Promise<void> {
  const mode = await stat(target).then((s) => s.mode & 0o777, () => 0o600);
  const temp = `${target}.pudly-${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(temp, content, { encoding: "utf8", flag: "wx", mode });
    await chmod(temp, mode);
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Creates an isolated CODEX_HOME holding only a COPY of auth.json. Codex may rotate OAuth tokens and write the
 * copy; `syncBack`/`dispose` return a changed copy to the real file so a rotated refresh token is never lost.
 * If the real file changed independently meanwhile, the copy wins only when its `last_refresh` is newer.
 */
export async function createIsolatedCodexHome(dir: string, sourceHome = defaultCodexHome()): Promise<IsolatedCodexHome> {
  await prepareIsolatedCodexHome(dir, sourceHome);
  const copyPath = join(dir, "auth.json");
  const realPath = join(sourceHome, "auth.json");
  const snapshot = await readFile(copyPath, "utf8");
  let disposed = false;

  async function syncBack(): Promise<AuthSyncResult> {
    try {
      const current = await readFile(copyPath, "utf8").catch(() => undefined);
      if (current === undefined || current === snapshot || !parsesAsJson(current)) return "unchanged";
      const real = await readFile(realPath, "utf8").catch(() => undefined);
      if (real === current) return "unchanged";
      if (real !== undefined && real !== snapshot && refreshedAt(current) <= refreshedAt(real)) return "skipped";
      await atomicWriteKeepingMode(realPath, current);
      return "synced";
    } catch {
      return "skipped";
    }
  }

  return {
    dir,
    syncBack,
    async dispose() {
      if (disposed) return "unchanged";
      disposed = true;
      const result = await syncBack();
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      return result;
    },
  };
}
