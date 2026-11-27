import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalRunArtifactStore } from '../../src/adapters/persistence/local-run-artifacts';
import { LocalAgentRunStore } from '../../src/adapters/persistence/local-run-store';
import { createNodeBase } from '../../src/domain/defaults';
import { fitRecordSize, MAX_RUN_RECORD_BYTES, validateAgentRunRecord } from '../../src/domain/run-record';
import type { AgentRunRecord, RunAttempt } from '../../src/domain/types';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true }))); });
async function temp(): Promise<string> { const directory = await mkdtemp(join(tmpdir(), 'pudly-run-store-')); roots.push(directory); return directory; }

const at = '2026-11-26T10:00:00.000Z';
/** The exact shape format version 1 wrote: no attempts, timeline or renderReview. */
function v1Record(id = randomUUID()): AgentRunRecord {
  return {
    id, documentId: 'doc-1', baseRevision: 0, committedRevision: 1,
    operations: [{ type: 'node.create', node: { ...createNodeBase('n1', 'Frame'), kind: 'frame' }, pageId: 'page-1', index: 0 }],
    userRequest: 'Build a page', selectedNodeIds: [], resolvedContext: [{ scope: 'page', sourceId: 'page-1' }], operationCapabilities: ['node.create'],
    state: 'SUCCEEDED', startedAt: at, finishedAt: at, batchId: 'batch-1', validationResults: [], snapshotBefore: 'before-batch-1', snapshotAfter: 'after-batch-1', qaResults: [],
  };
}
function attempt(index: number, extra: Partial<RunAttempt> = {}): RunAttempt {
  return {
    index, kind: index === 0 ? 'initial' : 'composition-repair', startedAt: at, finishedAt: at, phases: [{ state: 'RUNNING', at }],
    prompt: { sha256: 'a'.repeat(64), bytes: 1234, retained: true }, trigger: [], findings: [{ code: 'quality.visual-content', message: 'Needs imagery.', severity: 'error' }],
    proposedOperationCount: 1, outcome: 'committed',
    telemetry: { usage: { inputTokens: 1, cachedInputTokens: 2, cacheWriteInputTokens: 3, outputTokens: 4, reasoningOutputTokens: 5 }, costUsd: 0.5, providerDurationMs: 99, providerSessionId: 's', formatRetries: { count: 2, messages: ['a', 'b'] } },
    ...extra,
  };
}
function v2Record(): AgentRunRecord {
  return {
    ...v1Record(),
    attempts: [attempt(0, { outcome: 'repair-requested', draftOperations: v1Record().operations! }), attempt(1, { promptDelta: '\n\nComposition repair feedback: Needs imagery.', trigger: attempt(0).findings })],
    timeline: [{ state: 'QUEUED', at }, { state: 'PLANNING', at, attemptIndex: 0 }, { state: 'RENDERING', at, attemptIndex: 1 }],
    renderReview: { startedAt: at, durationMs: 40, outcome: 'failed', message: 'overflow', viewports: [{ width: 375, issues: [{ code: 'text-overflow', width: 375, nodeId: 'n1' }] }, { width: 768, issues: [] }, { width: 1440, issues: [] }] },
  };
}

describe('run record format versions', () => {
  it('loads a version 1 envelope without attempts, timeline or review', async () => {
    const directory = await temp();
    const record = v1Record();
    await writeFile(join(directory, `${record.id}.json`), JSON.stringify({ formatVersion: 1, record }));
    const [loaded] = await new LocalAgentRunStore(directory).loadAll();
    expect(loaded).toEqual(record);
    expect(loaded!.attempts).toBeUndefined();
    expect(loaded!.timeline).toBeUndefined();
    expect(loaded!.renderReview).toBeUndefined();
  });

  it('writes format version 2 and round-trips every new field', async () => {
    const directory = await temp();
    const store = new LocalAgentRunStore(directory);
    const record = v2Record();
    await store.save(record);
    const raw = JSON.parse(await readFile(join(directory, `${record.id}.json`), 'utf8')) as { formatVersion: number };
    expect(raw.formatVersion).toBe(2);
    expect(await store.loadAll()).toEqual([record]);
  });

  it('rejects unknown envelope versions', async () => {
    const directory = await temp();
    const record = v1Record();
    await writeFile(join(directory, `${record.id}.json`), JSON.stringify({ formatVersion: 3, record }));
    await expect(new LocalAgentRunStore(directory).loadAll()).rejects.toMatchObject({ code: 'run-store.version' });
  });
});

describe('run record validator bounds for observability fields', () => {
  const rejects = (mutate: (record: AgentRunRecord) => void, code?: string) => {
    const record = structuredClone(v2Record());
    mutate(record);
    const result = validateAgentRunRecord(record);
    expect(result.ok).toBe(false);
    if (code && !result.ok) expect(result.diagnostics.map(item => item.code)).toContain(code);
  };
  it('accepts the complete v2 record', () => { expect(validateAgentRunRecord(v2Record()).ok).toBe(true); });
  it('rejects oversize, malformed or unknown attempt fields', () => {
    rejects(record => { record.attempts![0]!.promptDelta = 'x'.repeat(200_001); }, 'run-record.prompt-delta');
    rejects(record => { record.attempts![0]!.prompt!.sha256 = 'XYZ'; }, 'run-record.prompt-hash');
    rejects(record => { record.attempts![0]!.telemetry!.formatRetries!.messages = Array.from({ length: 11 }, () => 'm'); }, 'run-record.retries-messages');
    rejects(record => { record.attempts![0]!.telemetry!.formatRetries!.messages = ['m'.repeat(501)]; }, 'run-record.retries-message');
    rejects(record => { record.attempts![0]!.telemetry!.usage!.outputTokens = -1; }, 'run-record.number');
    rejects(record => { record.attempts![0]!.telemetry!.usage!.outputTokens = Number.POSITIVE_INFINITY; });
    rejects(record => { record.attempts![0]!.telemetry!.costUsd = Number.NaN; });
    rejects(record => { (record.attempts![0]!.telemetry as Record<string, unknown>).tokens = 5; });
    rejects(record => { (record.attempts![0] as Record<string, unknown>).secret = 'x'; });
    rejects(record => { record.attempts![0]!.index = 5; }, 'run-record.attempt-index');
    rejects(record => { record.attempts = Array.from({ length: 11 }, (_, index) => attempt(index)); }, 'run-record.attempts');
    rejects(record => { record.attempts![0]!.phases = Array.from({ length: 65 }, () => ({ state: 'RUNNING' as const, at })); }, 'run-record.attempt-phases');
    rejects(record => { record.attempts![0]!.draftOperations = []; }, 'run-record.operations');
    rejects(record => { record.attempts![0]!.draftOperations = [{ type: 'node.delete', nodeId: 'x', unexpected: 1 } as never]; });
    rejects(record => { record.attempts![0]!.findings = Array.from({ length: 2_001 }, () => ({ code: 'c', message: 'm', severity: 'error' as const })); }, 'run-record.diagnostics');
    rejects(record => { record.timeline = Array.from({ length: 501 }, () => ({ state: 'QUEUED' as const, at })); }, 'run-record.timeline');
    rejects(record => { record.timeline![0]!.at = 'not a date'; }, 'run-record.timestamp');
  });
  it('rejects oversize or malformed render reviews', () => {
    rejects(record => { record.renderReview!.viewports[0]!.issues = Array.from({ length: 21 }, () => ({ code: 'text-overlap' as const, width: 375 })); }, 'run-record.review-issues');
    rejects(record => { record.renderReview!.viewports[0]!.width = 320; }, 'run-record.review-width');
    rejects(record => { record.renderReview!.viewports[0]!.issues[0]!.nodeId = 'n'.repeat(201); });
    rejects(record => { (record.renderReview!.viewports[0]!.issues[0] as { code: string }).code = 'overflow'; }, 'run-record.review-code');
    rejects(record => { record.renderReview!.viewports.push({ width: 375, issues: [] }, { width: 375, issues: [] }); }, 'run-record.review-viewports');
    rejects(record => { record.renderReview!.durationMs = -2; });
  });
});

describe('observability size and new fields', () => {
  it('drops draft operations from a record that would exceed the 8 MB cap, keeping the count and a flag', async () => {
    const record = v2Record();
    // Padding makes the serialized record larger than the cap, as a near-limit document fragment would.
    record.userRequest = 'u'.repeat(20_000);
    record.attempts![0]!.findings = Array.from({ length: 2_000 }, () => ({ code: 'quality.visual-content', message: 'm'.repeat(1_900), severity: 'error' as const }));
    record.attempts![1]!.findings = Array.from({ length: 2_000 }, () => ({ code: 'quality.visual-content', message: 'm'.repeat(1_900), severity: 'error' as const }));
    record.qaResults = Array.from({ length: 1_000 }, () => ({ code: 'quality.visual-content', message: 'm'.repeat(1_900), severity: 'error' as const }));
    expect(JSON.stringify(record).length).toBeGreaterThan(MAX_RUN_RECORD_BYTES);
    expect(record.attempts![0]!.draftOperations).toBeDefined();
    fitRecordSize(record);
    expect(record.attempts![0]!.draftOperations).toBeUndefined();
    expect(record.attempts![0]!).toMatchObject({ draftOmitted: true, proposedOperationCount: 1 });
    // Findings are untouched: only the draft is sacrificed.
    expect(record.attempts![0]!.findings).toHaveLength(2_000);
    // Without the draft the (still large) record fits the validator bound for small records.
    const small = v2Record();
    small.attempts![0]!.draftOmitted = true;
    delete small.attempts![0]!.draftOperations;
    expect(validateAgentRunRecord(small).ok).toBe(true);
    const untouched = v2Record();
    fitRecordSize(untouched);
    expect(untouched.attempts![0]!.draftOperations).toBeDefined();
    expect(untouched.attempts![0]!.draftOmitted).toBeUndefined();
  });

  it('bounds responseSummary, draftOmitted, promptDeltaTruncated and wallClockMs', () => {
    const valid = v2Record();
    valid.attempts![0]!.responseSummary = 's'.repeat(4_000);
    valid.attempts![0]!.draftOmitted = true;
    valid.attempts![0]!.promptDeltaTruncated = true;
    valid.attempts![0]!.telemetry!.wallClockMs = 1234;
    expect(validateAgentRunRecord(valid).ok).toBe(true);
    for (const mutate of [
      (record: AgentRunRecord) => { record.attempts![0]!.responseSummary = 's'.repeat(4_001); },
      (record: AgentRunRecord) => { (record.attempts![0] as Record<string, unknown>).draftOmitted = 'yes'; },
      (record: AgentRunRecord) => { record.attempts![0]!.telemetry!.wallClockMs = -1; },
    ]) {
      const record = v2Record();
      mutate(record);
      expect(validateAgentRunRecord(record).ok).toBe(false);
    }
  });
});

describe('prompt sidecars', () => {
  it('writes owner-only files atomically, reads the exact bytes and enforces the 1 MiB bound', async () => {
    const directory = await temp();
    const store = new LocalRunArtifactStore(directory);
    const runId = randomUUID();
    const text = 'Prompt with unicode café ✓ and\r\nnewlines\n';
    await store.savePrompt(runId, 0, text);
    expect(await store.loadPrompt(runId, 0)).toBe(text);
    expect(await store.loadPrompt(runId, 1)).toBeNull();
    const file = join(directory, runId, 'attempt-0.prompt.txt');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(directory, runId))).mode & 0o777).toBe(0o700);
    expect(await readdir(join(directory, runId))).toEqual(['attempt-0.prompt.txt']);
    await expect(store.savePrompt(runId, 1, 'x'.repeat(1024 * 1024 + 1))).rejects.toMatchObject({ code: 'run-artifact.size' });
    await store.savePrompt(runId, 1, 'x'.repeat(1024 * 1024));
    await expect(store.savePrompt('../escape', 0, 'x')).rejects.toMatchObject({ code: 'run-artifact.id' });
    await expect(store.loadPrompt(runId, -1)).rejects.toMatchObject({ code: 'run-artifact.attempt' });
  });

  it('removes a pruned run record together with its prompt directory', async () => {
    const directory = await temp();
    const store = new LocalAgentRunStore(directory);
    const artifacts = new LocalRunArtifactStore(directory);
    const oldest = v1Record();
    oldest.startedAt = '2020-01-01T00:00:00.000Z';
    await store.save(oldest);
    await artifacts.savePrompt(oldest.id, 0, 'old prompt');
    const keep = v1Record();
    keep.startedAt = '2021-01-01T00:00:00.000Z';
    await store.save(keep);
    await artifacts.savePrompt(keep.id, 0, 'kept prompt');
    // Fill the store to its 200 record cap by placing already-valid files, then save one more.
    for (let index = 0; index < 198; index += 1) {
      const id = randomUUID();
      const record = { ...v1Record(id), startedAt: `2022-01-01T00:${String(index % 60).padStart(2, '0')}:00.000Z` };
      await writeFile(join(directory, `${id}.json`), JSON.stringify({ formatVersion: 2, record }));
    }
    expect((await readdir(directory)).filter(name => name.endsWith('.json'))).toHaveLength(200);
    await store.save(v1Record());
    expect((await readdir(directory)).filter(name => name.endsWith('.json'))).toHaveLength(200);
    expect(await artifacts.loadPrompt(oldest.id, 0)).toBeNull();
    expect(await readdir(directory)).not.toContain(oldest.id);
    expect(await artifacts.loadPrompt(keep.id, 0)).toBe('kept prompt');
  });
});
