import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test } from 'vitest';
import { createNodeBase } from '../../src/domain/defaults';
import type { ExportResult, PersistedProjectEnvelope } from '../../src/domain/types';

type Reply = { version: 1; id: string; status: number; body: unknown };

const engineEntry = resolve('server/desktop-prototype.ts');

async function startEngine(directory: string, entry = engineEntry) {
  const child = spawn(process.execPath, [
    '--import', resolve('node_modules/tsx/dist/loader.mjs'),
    entry, directory,
  ], { cwd: directory, stdio: ['pipe', 'pipe', 'inherit'] });
  const exit = once(child, 'exit');
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function receive(): Promise<unknown> {
    const line = await output.next();
    if (line.done) throw new Error('The desktop engine exited before replying.');
    return JSON.parse(line.value as string) as unknown;
  }
  expect(await receive()).toEqual({ version: 1, ready: true });
  return {
    async request(method: string, path: string, body?: unknown) {
      const id = randomUUID();
      const line = JSON.stringify({ version: 1, id, method, path, body }) + '\n';
      const split = Math.floor(line.length / 2);
      child.stdin.write(line.slice(0, split));
      child.stdin.write(line.slice(split));
      const reply = await receive() as Reply;
      expect(reply).toMatchObject({ version: 1, id });
      return reply;
    },
    async close() {
      child.stdin.end();
      expect(await exit).toEqual([0, null]);
    },
  };
}

test('the private desktop engine edits atomically, reopens the saved revision, and exports native JSON', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pudly-desktop-protocol-'));
  let openEngine: Awaited<ReturnType<typeof startEngine>> | undefined;
  try {
    const engine = openEngine = await startEngine(directory);
    const capabilities = await engine.request('GET', '/capabilities');
    expect(capabilities.body).toMatchObject({ exportTargets: ['native'] });
    expect((await engine.request('GET', '/project')).body).toEqual({ project: null });
    const created = await engine.request('POST', '/project/new', { name: 'Desktop protocol smoke' });
    expect(created.status).toBe(201);
    const { project } = created.body as { project: PersistedProjectEnvelope };
    const { document } = project;
    const batch = {
      id: randomUUID(), documentId: document.id, expectedRevision: document.revision, source: 'toolbar',
      capabilitySet: ['node.create'],
      operations: [{
        type: 'node.create', pageId: document.pageOrder[0], index: 0,
        node: {
          ...createNodeBase('desktop-text', 'Desktop Text'),
          kind: 'text', text: 'Saved by the desktop engine',
          textStyle: { fontSize: { kind: 'literal', value: 16, unit: 'px' }, weight: 400, lineHeight: 1.5 },
        },
      }],
    };
    const committed = await engine.request('POST', '/operations', { batch });
    expect(committed.status).toBe(200);
    const saved = (committed.body as { project: PersistedProjectEnvelope }).project;
    expect(saved.document).toMatchObject({ revision: document.revision + 1, nodes: { 'desktop-text': { text: 'Saved by the desktop engine' } } });
    expect((await engine.request('POST', '/operations', { batch: { ...batch, id: randomUUID() } })).status).toBe(409);
    expect((await engine.request('POST', '/runs', {})).status).toBe(404);
    expect((await engine.request('POST', '/project/new', { name: 'x'.repeat(1024 * 1024) })).status).toBe(413);
    await engine.close();

    const aliasedEntry = join(directory, 'engine-link.ts');
    await symlink(engineEntry, aliasedEntry);
    const reopened = openEngine = await startEngine(directory, aliasedEntry);
    expect((await reopened.request('GET', '/project')).body).toEqual({ project: saved });
    const exported = await reopened.request('POST', '/export', { target: 'native' });
    const result = exported.body as ExportResult;
    expect(result.status).toBe('succeeded');
    expect(result.artifacts[0]?.name).toBe('design.codex.json');
    expect(JSON.parse(result.artifacts[0]!.contents)).toEqual(saved.document);
  } finally {
    try { await openEngine?.close(); }
    finally { await rm(directory, { recursive: true, force: true }); }
  }
});
