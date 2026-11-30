import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter } from '../../src/adapters/providers/claude-code-adapter.js';
import { resolveClaudeProfileDirectory } from '../../src/adapters/providers/claude-profile.js';
import { checkClaudeLocalSession, claudeEnvironment } from '../../src/adapters/providers/claude-runtime.js';
import { LocalProviderConnectionService, type ProviderAgentFactoryContext } from '../../src/adapters/providers/connection-service.js';
import type { SecretStore } from '../../src/adapters/providers/secret-store.js';
import type { CodingAgent, CodingAgentRequest } from '../../src/domain/types.js';

const roots: string[] = [];
let home = '';
const saved: Record<string, string | undefined> = {};
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'claude-profile-home-')));
  roots.push(home);
  for (const key of ['HOME', 'CLAUDE_CONFIG_DIR']) saved[key] = process.env[key];
  process.env.HOME = home;
  delete process.env.CLAUDE_CONFIG_DIR;
});
afterEach(async () => {
  for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

class MemorySecrets implements SecretStore {
  private readonly values = new Map<string, string>();
  async put(value: string, reference: string): Promise<string> { this.values.set(reference, value); return reference; }
  async get(reference: string): Promise<string> { return this.values.get(reference) ?? ''; }
  async delete(reference: string): Promise<void> { this.values.delete(reference); }
}
async function temp(): Promise<string> { const directory = await mkdtemp(join(tmpdir(), 'claude-profile-data-')); roots.push(directory); return directory; }

/** Fake `claude`: logs the CLAUDE_CONFIG_DIR it receives; answers auth status and SDK initialization. */
async function fakeClaude(directory: string, log: string): Promise<string> {
  const path = join(directory, 'claude-fake.mjs');
  await writeFile(path, `#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
const dir = process.env.CLAUDE_CONFIG_DIR ?? null;
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ kind: process.argv[2] === 'auth' ? 'auth' : 'other', dir }) + '\\n');
if (process.argv[2] === 'auth') {
  process.stdout.write(JSON.stringify(dir ? { loggedIn: dir.endsWith('empty') ? false : true, email: 'second@example.test', subscriptionType: 'max' } : { loggedIn: true, email: 'first@example.test', subscriptionType: 'pro' }));
} else {
  process.stdin.on('data', () => process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'codex-design-init', response: { models: [{ value: 'sonnet', displayName: 'Sonnet', supportedEffortLevels: ['low'] }] } } }) + '\\n'));
}
`, { mode: 0o700 });
  await chmod(path, 0o700);
  return path;
}
async function entries(log: string): Promise<Array<{ kind: string; dir: string | null }>> {
  return (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line) as { kind: string; dir: string | null });
}

class VerifyAgent implements CodingAgent {
  async *execute(request: CodingAgentRequest): AsyncIterable<never> {
    yield { type: 'response', response: { summary: 'ok', operations: [] } } as never;
    void request;
  }
  async cancel(): Promise<void> { return undefined; }
  async getStatus(): Promise<never> { throw new Error('unused'); }
}

describe('Claude profile directory validation', () => {
  it('expands ~/ and accepts folders that do not exist yet', () => {
    expect(resolveClaudeProfileDirectory('~/.claude-cuenta2')).toBe(join(home, '.claude-cuenta2'));
    expect(resolveClaudeProfileDirectory(join(home, 'a', 'b'))).toBe(join(home, 'a', 'b'));
    expect(resolveClaudeProfileDirectory(`${join(home, 'x')}/`)).toBe(join(home, 'x'));
  });
  it('rejects relative, parent-traversal, outside-home, NUL and non-string input', () => {
    for (const bad of ['relative/dir', '.claude-x', `${home}/../escape`, '~/../escape', '/etc/claude', '/', home, '~', `${home}/a\0b`, '', '   ', 42 as unknown]) {
      expect(() => resolveClaudeProfileDirectory(bad), String(bad)).toThrow();
    }
  });
  it('rejects a symbolic link that resolves outside the home directory', async () => {
    const outside = await temp();
    await symlink(outside, join(home, 'link'));
    expect(() => resolveClaudeProfileDirectory(join(home, 'link', 'profile'))).toThrow(/outside/);
    await mkdir(join(home, 'real'));
    expect(resolveClaudeProfileDirectory(join(home, 'real'))).toBe(join(home, 'real'));
  });
});

describe('Claude profile environment', () => {
  it('sets CLAUDE_CONFIG_DIR from the profile and inherits otherwise', () => {
    process.env.CLAUDE_CONFIG_DIR = '/inherited/dir';
    expect(claudeEnvironment('claude-subscription').CLAUDE_CONFIG_DIR).toBe('/inherited/dir');
    expect(claudeEnvironment('claude-subscription', undefined, join(home, '.p2')).CLAUDE_CONFIG_DIR).toBe(join(home, '.p2'));
    delete process.env.CLAUDE_CONFIG_DIR;
    expect(claudeEnvironment('claude-subscription').CLAUDE_CONFIG_DIR).toBeUndefined();
  });

  it('passes the profile to Claude runs, and not for the default connection', async () => {
    const directory = await temp();
    const log = join(directory, 'log.jsonl');
    const executable = await fakeClaude(directory, log);
    const request = { runId: 'r1', documentId: 'd', baseRevision: 0, prompt: 'p', selectedNodeIds: [], documentFragment: { documentId: 'd', revision: 0, nodes: {}, tokens: {}, components: {} }, resolvedContext: [], operationCapabilities: ['node.create'] } as unknown as CodingAgentRequest;
    for (const [runId, profileDirectory] of [['r1', join(home, '.claude-cuenta2')], ['r2', undefined]] as const) {
      const adapter = new ClaudeCodeAdapter({ executable, tempRoot: directory, model: 'sonnet', effort: 'default', authSource: 'claude-subscription', ...(profileDirectory ? { profileDirectory } : {}) });
      try { for await (const event of adapter.execute({ ...request, runId }, new AbortController().signal)) void event; } catch { /* Fake CLI emits no structured result. */ }
    }
    const runs = (await entries(log)).filter(entry => entry.kind === 'other');
    expect(runs.map(run => run.dir)).toEqual([join(home, '.claude-cuenta2'), null]);
  });

  it('reads account e-mail and plan from claude auth status with the profile env', async () => {
    const directory = await temp();
    const log = join(directory, 'log.jsonl');
    const executable = await fakeClaude(directory, log);
    const profile = join(home, '.claude-cuenta2');
    const second = await checkClaudeLocalSession({ executable, tempRoot: directory, env: claudeEnvironment('claude-subscription', undefined, profile) });
    const first = await checkClaudeLocalSession({ executable, tempRoot: directory });
    expect(second).toMatchObject({ status: 'authenticated', account: { email: 'second@example.test', plan: 'max' } });
    expect(first).toMatchObject({ status: 'authenticated', account: { email: 'first@example.test', plan: 'pro' } });
    expect((await entries(log)).map(entry => entry.dir)).toEqual([profile, null]);
  });
});

describe('Claude profile connections', () => {
  it('enforces one subscription connection per profile directory', async () => {
    const service = await LocalProviderConnectionService.open(await temp(), { secretStore: new MemorySecrets(), createAgent: () => new VerifyAgent() });
    const base = { providerId: 'claude', authSource: 'claude-subscription' } as const;
    await service.create({ ...base, label: 'Default' });
    await expect(service.create({ ...base, label: 'Default 2' })).rejects.toMatchObject({ code: 'provider.auth_source_duplicate' });
    const second = await service.create({ ...base, label: 'Cuenta 2', profileDirectory: '~/.claude-cuenta2' });
    expect(second.profileDirectory).toBe(join(home, '.claude-cuenta2'));
    await expect(service.create({ ...base, label: 'Again', profileDirectory: join(home, '.claude-cuenta2') })).rejects.toMatchObject({ code: 'provider.auth_source_duplicate' });
    await service.create({ ...base, label: 'Cuenta 3', profileDirectory: '~/.claude-cuenta3' });
    await expect(service.create({ ...base, label: 'Bad', profileDirectory: '../x' })).rejects.toMatchObject({ code: 'provider.profile_directory' });
    await expect(service.create({ providerId: 'claude', authSource: 'anthropic-api-key', label: 'Key', credential: 'k', profileDirectory: '~/.x' })).rejects.toMatchObject({ code: 'provider.profile_directory' });
    await expect(service.update(second.id, { profileDirectory: '~/.claude-cuenta3' })).rejects.toMatchObject({ code: 'provider.auth_source_duplicate' });
  });

  it('passes the profile to real session status and model discovery', async () => {
    const directory = await temp();
    const log = join(directory, 'log.jsonl');
    const executable = await fakeClaude(directory, log);
    const service = await LocalProviderConnectionService.open(directory, { secretStore: new MemorySecrets(), claudeExecutable: executable, verifyTimeoutMs: 5000 });
    const profile = join(home, '.claude-cuenta2');
    const first = await service.create({ providerId: 'claude', authSource: 'claude-subscription', label: 'Default' });
    const second = await service.create({ providerId: 'claude', authSource: 'claude-subscription', label: 'Cuenta 2', profileDirectory: '~/.claude-cuenta2' });
    const views = await service.list();
    const secondView = views.find(view => view.id === second.id)!;
    const firstView = views.find(view => view.id === first.id)!;
    expect(secondView.localSession?.account?.email).toBe('second@example.test');
    expect(firstView.localSession?.account?.email).toBe('first@example.test');
    expect(secondView.capabilities.models.map(model => model.id)).toEqual(['sonnet']);
    const seen = await entries(log);
    expect(seen.filter(entry => entry.dir === profile).map(entry => entry.kind).sort()).toEqual(['auth', 'other']);
    expect(seen.filter(entry => entry.dir === null).map(entry => entry.kind).sort()).toEqual(['auth', 'other']);
  });

  it('passes the profile to the agent factory on verify and resolve, stores the account, and explains a missing login', async () => {
    const directory = await temp();
    const log = join(directory, 'log.jsonl');
    const executable = await fakeClaude(directory, log);
    const contexts: ProviderAgentFactoryContext[] = [];
    const service = await LocalProviderConnectionService.open(directory, {
      secretStore: new MemorySecrets(), claudeExecutable: executable, verifyTimeoutMs: 5000,
      createAgent: context => { contexts.push(context); return new VerifyAgent(); },
      discoverClaudeSession: async profileDirectory => (await import('../../src/adapters/providers/claude-runtime.js')).checkClaudeLocalSession({ executable, env: claudeEnvironment('claude-subscription', undefined, profileDirectory) }),
    });
    const second = await service.create({ providerId: 'claude', authSource: 'claude-subscription', label: 'Cuenta 2', profileDirectory: '~/.claude-cuenta2' });
    const verified = await service.verify(second.id, { modelId: 'sonnet', effort: 'default' });
    expect(contexts.at(-1)?.profileDirectory).toBe(join(home, '.claude-cuenta2'));
    expect(verified.account).toEqual({ email: 'second@example.test', plan: 'max' });
    expect((await service.resolve({ connectionId: second.id, modelId: 'sonnet', effort: 'default' })).metadata.connectionId).toBe(second.id);
    expect(contexts.at(-1)?.profileDirectory).toBe(join(home, '.claude-cuenta2'));

    const empty = await service.create({ providerId: 'claude', authSource: 'claude-subscription', label: 'Empty', profileDirectory: '~/.claude-empty' });
    await expect(service.verify(empty.id, { modelId: 'sonnet', effort: 'default' })).rejects.toThrow(/CLAUDE_CONFIG_DIR=.*claude-empty claude, then \/login/);

    const file = JSON.parse(await readFile(join(directory, 'provider-connections.json'), 'utf8')) as { version: number; connections: Array<{ profileDirectory?: string; account?: { email?: string } }> };
    expect(file.version).toBe(2);
    expect(file.connections.find(connection => connection.account)?.account?.email).toBe('second@example.test');
    // The default connection (no profile) passes no profile directory.
    const first = await service.create({ providerId: 'claude', authSource: 'claude-subscription', label: 'Default' });
    await service.verify(first.id, { modelId: 'sonnet', effort: 'default' });
    expect(contexts.at(-1)?.profileDirectory).toBeUndefined();
  });

  it('round-trips the persisted file with and without the new fields', async () => {
    const directory = await temp();
    await writeFile(join(directory, 'provider-connections.json'), JSON.stringify({ version: 2, pendingSecretDeletes: [], connections: [{ id: 'old', providerId: 'claude', authSource: 'claude-subscription', label: 'Old', verificationStatus: 'unverified', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', verifiedSelections: [] }] }));
    const reopened = await LocalProviderConnectionService.open(directory, { secretStore: new MemorySecrets(), createAgent: () => new VerifyAgent() });
    expect((await reopened.list()).map(view => view.profileDirectory)).toEqual([undefined]);
    await reopened.create({ providerId: 'claude', authSource: 'claude-subscription', label: 'P', profileDirectory: '~/.p' });
    const again = await LocalProviderConnectionService.open(directory, { secretStore: new MemorySecrets(), createAgent: () => new VerifyAgent() });
    expect((await again.list()).map(view => view.profileDirectory)).toEqual([undefined, join(home, '.p')]);
    await writeFile(join(directory, 'provider-connections.json'), JSON.stringify({ version: 2, pendingSecretDeletes: [], connections: [{ id: 'bad', providerId: 'claude', authSource: 'claude-subscription', label: 'Bad', profileDirectory: 'relative', verificationStatus: 'unverified', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', verifiedSelections: [] }] }));
    await expect(LocalProviderConnectionService.open(directory, { secretStore: new MemorySecrets() })).rejects.toThrow();
  });
});
