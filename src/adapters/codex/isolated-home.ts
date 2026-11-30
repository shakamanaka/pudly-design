import { chmod, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { prepareIsolatedCodexHome } from "./app-server-transport";

/** Prefix of every temp directory this app creates for an app-server run or verification. */
export const ISOLATED_HOME_PREFIX = "pudly-codex-live-";
const STALE_AFTER_MS = 60 * 60 * 1000;

/**
 * unchanged: nothing to return. synced: rotated token written back. skipped: copy unusable.
 * conflict: both the copy and the real file changed independently; the real file was kept.
 */
export type AuthSyncResult = "unchanged" | "synced" | "skipped" | "conflict";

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

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function parsesAsJson(text: string): boolean {
  try { JSON.parse(text); return true; } catch { return false; }
}

function refreshedAt(text: string): number | undefined {
  try {
    const value = (JSON.parse(text) as { last_refresh?: unknown }).last_refresh;
    return typeof value === "string" && Number.isFinite(Date.parse(value)) ? Date.parse(value) : undefined;
  } catch { return undefined; }
}

/**
 * Replaces `target` atomically (temp file next to the RESOLVED file, then rename) keeping its permission bits.
 * A symlinked target (for example from a dotfile manager) stays a symlink: the file it points to is replaced.
 */
export async function atomicWriteKeepingMode(target: string, content: string): Promise<void> {
  const resolved = await realpath(target).catch(() => target);
  const mode = await stat(resolved).then((s) => s.mode & 0o777, () => 0o600);
  const temp = `${resolved}.pudly-${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(temp, content, { encoding: "utf8", flag: "wx", mode });
    await chmod(temp, mode);
    await rename(temp, resolved);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Creates an isolated CODEX_HOME holding only a 0600 COPY of auth.json. Codex may rotate OAuth tokens and write the
 * copy; `syncBack`/`dispose` return a changed copy to the real file so a rotated refresh token is never lost. The
 * real file is only replaced while it still matches the sha256 recorded at copy time; if both changed, the real file
 * wins and the result is "conflict".
 */
export async function createIsolatedCodexHome(dir: string, sourceHome = defaultCodexHome()): Promise<IsolatedCodexHome> {
  await prepareIsolatedCodexHome(dir, sourceHome);
  const copyPath = join(dir, "auth.json");
  const realPath = join(sourceHome, "auth.json");
  await chmod(copyPath, 0o600);
  const snapshot = await readFile(copyPath, "utf8");
  const originalSha = sha256(snapshot);
  let disposed = false;

  async function syncBack(): Promise<AuthSyncResult> {
    try {
      const current = await readFile(copyPath, "utf8").catch(() => undefined);
      if (current === undefined || current === snapshot || !parsesAsJson(current)) return "unchanged";
      const real = await readFile(realPath, "utf8").catch(() => undefined);
      if (real === current) return "unchanged";
      if (real === undefined || sha256(real) !== originalSha) return "conflict";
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

/**
 * Removes isolated homes left behind by a crashed process: directories this app created (recognizable prefix, current
 * uid, older than an hour). A valid, strictly newer copy is returned to the real auth.json first (stale copies have no
 * recorded snapshot, so `last_refresh` must be present on both sides and newer on the copy).
 */
export async function sweepStaleIsolatedHomes(tempRoot: string, sourceHome = defaultCodexHome(), now = Date.now()): Promise<number> {
  let removed = 0;
  const entries = await readdir(tempRoot).catch(() => [] as string[]);
  for (const name of entries) {
    if (!name.startsWith(ISOLATED_HOME_PREFIX)) continue;
    const dir = join(tempRoot, name);
    try {
      const info = await stat(dir);
      if (!info.isDirectory() || now - info.mtimeMs < STALE_AFTER_MS) continue;
      if (typeof process.getuid === "function" && info.uid !== process.getuid()) continue;
      const copy = await readFile(join(dir, "codex-home", "auth.json"), "utf8").catch(() => undefined);
      if (copy !== undefined && parsesAsJson(copy)) {
        const real = await readFile(join(sourceHome, "auth.json"), "utf8").catch(() => undefined);
        const copyAt = refreshedAt(copy);
        const realAt = real === undefined ? undefined : refreshedAt(real);
        if (real !== undefined && real !== copy && copyAt !== undefined && realAt !== undefined && copyAt > realAt) {
          await atomicWriteKeepingMode(join(sourceHome, "auth.json"), copy).catch(() => undefined);
        }
      }
      await rm(dir, { recursive: true, force: true });
      removed += 1;
    } catch { /* an unreadable or concurrently removed directory is left alone */ }
  }
  return removed;
}
