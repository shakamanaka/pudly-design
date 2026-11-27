import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalAgentRunStore } from '../../src/adapters/persistence/local-run-store';
import { LocalRunArtifactStore } from '../../src/adapters/persistence/local-run-artifacts';
import { ProjectService } from '../../src/application/project-service';
import type { RunArtifactStore } from '../../src/application/run-artifacts';
import type { CodingAgent, ProviderTelemetry } from '../../src/domain/types';
import { MemoryPersistence, pageProposal, skeletonProposal, StepAgent } from './run-observability-fixtures';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true }))); });

async function setup(agent: CodingAgent, artifacts?: RunArtifactStore) {
  const directory = await mkdtemp(join(tmpdir(), 'pudly-attempts-'));
  roots.push(directory);
  const store = artifacts ?? new LocalRunArtifactStore(directory);
  const service = await ProjectService.open(new MemoryPersistence(), agent, undefined, undefined, store);
  const project = await service.createProject('Attempts');
  return { service, pageId: project.document.pageOrder[0]!, directory, store };
}
async function waitFor(service: ProjectService, runId: string, states: string[]): Promise<void> {
  for (let tick = 0; tick < 3000; tick += 1) {
    if (states.includes(service.getRun(runId).run.state)) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error(`Run did not reach ${states.join(' or ')}; at ${service.getRun(runId).run.state}.`);
}
const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const usage = (outputTokens: number): ProviderTelemetry => ({ usage: { inputTokens: 10, outputTokens }, providerDurationMs: 50 + outputTokens, costUsd: 0.001 });
const goodReview = { startedAt: new Date().toISOString(), durationMs: 812, outcome: 'passed' as const, viewports: [375, 768, 1440].map(width => ({ width, issues: [] })) };

describe('run attempt records', () => {
  it('records both attempts of a composition repair with findings, drafts, triggers, prompt delta and matching sidecars', async () => {
    const agent = new StepAgent([
      request => ({ operations: skeletonProposal(request.documentFragment.page!.id), telemetry: usage(11) }),
      request => ({ operations: pageProposal(request.documentFragment.page!.id), telemetry: usage(22) }),
    ]);
    const { service, pageId, store } = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await waitFor(service, runId, ['RENDERING', 'FAILED']);
    const { run, events } = service.getRun(runId);
    expect(run.state).toBe('RENDERING');
    const [first, second] = run.attempts!;
    expect(run.attempts).toHaveLength(2);

    expect(first).toMatchObject({ index: 0, kind: 'initial', outcome: 'repair-requested', trigger: [], proposedOperationCount: 2, telemetry: usage(11) });
    expect(first!.findings.length).toBeGreaterThan(0);
    expect(first!.findings.map(issue => issue.code)).toContain('quality.visual-content');
    expect(first!.draftOperations).toEqual(skeletonProposal(pageId));
    expect(first!.promptDelta).toBeUndefined();

    expect(second).toMatchObject({ index: 1, kind: 'composition-repair', outcome: 'committed', telemetry: usage(22) });
    expect(second!.trigger).toEqual(first!.findings);
    expect(second!.findings).toEqual([]);
    expect(second!.draftOperations).toBeUndefined();
    const delta = agent.requests[1]!.prompt.slice(agent.requests[0]!.prompt.length);
    expect(second!.promptDelta).toBe(delta);
    expect(delta).toContain('Composition repair feedback:');
    expect(delta).toContain(first!.findings.map(issue => issue.message).join(' '));
    expect(run.operations).toEqual(pageProposal(pageId));

    for (const [index, attempt] of [first!, second!].entries()) {
      expect(attempt.prompt).toEqual({ sha256: sha(agent.prompts[index]!), bytes: Buffer.byteLength(agent.prompts[index]!), retained: true });
      expect(await store.loadPrompt(runId, index)).toBe(agent.prompts[index]);
      expect(await service.getRunPrompt(runId, index)).toBe(agent.prompts[index]);
    }
    // The repair adapter call keeps its internal id, but every record is attributed to the run.
    expect(agent.requests[1]!.runId).toBe(`${runId}-repair`);
    expect(second!.phases.map(phase => phase.state)[0]).toBe('RUNNING');
    // Prompts never appear in the public event list.
    expect(events.some(event => (event.type as string) === 'attempt-input' || (event.type as string) === 'telemetry')).toBe(false);
    expect(JSON.stringify(events)).not.toContain('ASSEMBLED[');
  });

  it('records one monotonic attempt on the success path and keeps old clients without a review working', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id), telemetry: usage(5) })]);
    const { service } = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await waitFor(service, runId, ['RENDERING', 'FAILED']);
    const acknowledged = await service.acknowledgeRender(runId, 1, true);
    expect(acknowledged.state).toBe('SUCCEEDED');
    expect(acknowledged.renderReview).toBeUndefined();
    expect(acknowledged.attempts).toHaveLength(1);
    const [attempt] = acknowledged.attempts!;
    expect(attempt).toMatchObject({ kind: 'initial', outcome: 'committed', trigger: [], findings: [], proposedOperationCount: pageProposal('p').length });
    expect(attempt!.draftOperations).toBeUndefined();
    expect(attempt!.phases.map(phase => phase.state)).toEqual(['PLANNING', 'RUNNING', 'VALIDATING_OPERATIONS', 'APPLYING']);
    expect(acknowledged.timeline!.map(entry => entry.state)).toEqual(['QUEUED', 'PLANNING', 'RUNNING', 'VALIDATING_OPERATIONS', 'APPLYING', 'RENDERING', 'QA', 'SUCCEEDED']);
    const times = acknowledged.timeline!.map(entry => Date.parse(entry.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(Date.parse(attempt!.startedAt)).toBeLessThanOrEqual(Date.parse(attempt!.finishedAt!));
    expect(acknowledged.timeline!.slice(1).every(entry => entry.attemptIndex === 0)).toBe(true);
  });

  it('persists a valid structured review and drops invalid ones with a warning instead of blocking the acknowledgement', async () => {
    const bad = [
      { ...goodReview, viewports: [{ width: 500, issues: [] }] },
      { ...goodReview, viewports: [{ width: 375, issues: Array.from({ length: 21 }, () => ({ code: 'text-overflow', width: 375 })) }] },
      { ...goodReview, viewports: [{ width: 375, issues: [{ code: 'made-up', width: 375 }] }] },
      { ...goodReview, viewports: [{ width: 375, issues: [{ code: 'text-overlap', width: 375, nodeId: 'n'.repeat(201) }] }] },
      { ...goodReview, durationMs: -1 }, { ...goodReview, extra: true }, 'not an object',
    ];
    for (const review of bad) {
      const { service } = await setup(new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]));
      const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
      await waitFor(service, runId, ['RENDERING', 'FAILED']);
      const run = await service.acknowledgeRender(runId, 1, true, undefined, review);
      expect(run.state).toBe('SUCCEEDED');
      expect(run.renderReview).toBeUndefined();
      expect(run.validationResults.map(issue => [issue.code, issue.severity])).toContainEqual(['render.review_invalid', 'warning']);
    }

    const { service } = await setup(new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]));
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await waitFor(service, runId, ['RENDERING', 'FAILED']);
    const failedReview = { ...goodReview, outcome: 'failed' as const, message: 'Text overflows at 375px.', viewports: [{ width: 375, issues: [{ code: 'text-overflow' as const, width: 375, nodeId: 'hero-heading' }] }, { width: 768, issues: [] }, { width: 1440, issues: [] }] };
    const run = await service.acknowledgeRender(runId, 1, false, 'Text overflows at 375px.', failedReview);
    expect(run.state).toBe('FAILED');
    expect(run.renderReview).toEqual(failedReview);
    expect(run.validationResults.some(issue => issue.code.startsWith('render.review_'))).toBe(false);
    expect(run.committedRevision).toBe(1);
  });

  it('lets success win when the review outcome disagrees, and records a warning', async () => {
    const passedButFailed = await setup(new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]));
    const first = (await passedButFailed.service.startRun('Build a simple puppy shop page', [], 0)).runId;
    await waitFor(passedButFailed.service, first, ['RENDERING', 'FAILED']);
    const failedReview = { ...goodReview, outcome: 'failed' as const };
    const succeeded = await passedButFailed.service.acknowledgeRender(first, 1, true, undefined, failedReview);
    expect(succeeded.state).toBe('SUCCEEDED');
    expect(succeeded.renderReview?.outcome).toBe('passed');
    expect(succeeded.validationResults.map(issue => issue.code)).toContain('render.review_inconsistent');

    const failedButPassed = await setup(new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]));
    const second = (await failedButPassed.service.startRun('Build a simple puppy shop page', [], 0)).runId;
    await waitFor(failedButPassed.service, second, ['RENDERING', 'FAILED']);
    const failed = await failedButPassed.service.acknowledgeRender(second, 1, false, 'Overflow', goodReview);
    expect(failed.state).toBe('FAILED');
    expect(failed.renderReview?.outcome).toBe('failed');
    expect(failed.validationResults.map(issue => issue.code)).toContain('render.review_inconsistent');
  });

  it('records the model reply summary on every attempt, including a rejected empty batch', async () => {
    const empty = await setup(new StepAgent([{ operations: [], summary: 'I could not find anything to change in the selection.' }]));
    const emptyRun = (await empty.service.startRun('Build a simple puppy shop page', [], 0)).runId;
    await waitFor(empty.service, emptyRun, ['FAILED']);
    const [rejected] = empty.service.getRun(emptyRun).run.attempts!;
    expect(rejected).toMatchObject({ outcome: 'rejected', responseSummary: 'I could not find anything to change in the selection.', proposedOperationCount: 0 });
    expect(empty.service.getRun(emptyRun).run.validationResults.map(issue => issue.code)).toContain('batch.empty');

    const long = await setup(new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id), summary: 's'.repeat(6000) })]));
    const longRun = (await long.service.startRun('Build a simple puppy shop page', [], 0)).runId;
    await waitFor(long.service, longRun, ['RENDERING', 'FAILED']);
    expect(long.service.getRun(longRun).run.state).toBe('RENDERING');
    expect(long.service.getRun(longRun).run.attempts![0]!.responseSummary).toHaveLength(4000);
  });

  it('appends a terminal FAILED timeline entry when an interrupted run is recovered after a restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pudly-recover-'));
    roots.push(directory);
    const runs = new LocalAgentRunStore(join(directory, 'runs'));
    const persistence = new MemoryPersistence();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const agent = new StepAgent([{ gate, operations: [] }]);
    const first = await ProjectService.open(persistence, agent, runs);
    await first.createProject('Recover');
    const { runId } = await first.startRun('Build a simple puppy shop page', [], 0);
    for (let tick = 0; tick < 500 && agent.requests.length < 1; tick += 1) await new Promise(resolve => setTimeout(resolve, 1));
    const reopened = await ProjectService.open(persistence, new StepAgent([]), runs);
    release();
    const { run } = reopened.getRun(runId);
    expect(run.state).toBe('FAILED');
    expect(run.timeline!.at(-1)).toMatchObject({ state: 'FAILED', at: run.finishedAt, attemptIndex: 0 });
    expect(run.attempts![0]).toMatchObject({ outcome: 'failed', finishedAt: run.finishedAt });
    expect(run.validationResults.map(issue => issue.code)).toContain('run.interrupted');
  });

  it('marks the final attempt rejected with its draft when the repair is still incomplete, and keeps both attempts', async () => {
    const agent = new StepAgent([
      request => ({ operations: skeletonProposal(request.documentFragment.page!.id) }),
      request => ({ operations: skeletonProposal(request.documentFragment.page!.id) }),
    ]);
    const { service, pageId } = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await waitFor(service, runId, ['FAILED', 'RENDERING']);
    const run = service.getRun(runId).run;
    expect(run.state).toBe('FAILED');
    expect(run.attempts!.map(attempt => attempt.outcome)).toEqual(['repair-requested', 'rejected']);
    expect(run.attempts![1]!.draftOperations).toEqual(skeletonProposal(pageId));
    expect(run.attempts![1]!.trigger).toEqual(run.attempts![0]!.findings);
    expect(run.attempts!.every(attempt => attempt.finishedAt)).toBe(true);
    expect(run.committedRevision).toBeUndefined();
    await expect(service.getRunReplay(runId)).rejects.toMatchObject({ code: 'replay.unavailable' });
  });

  it('keeps provider telemetry on a failed attempt and marks it failed', async () => {
    const agent = new StepAgent([{ throws: Object.assign(new Error('provider exploded'), { code: 'protocol.invalid_response' }), telemetry: { ...usage(3), formatRetries: { count: 3, messages: ['bad'] } } }]);
    const { service } = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await waitFor(service, runId, ['FAILED']);
    const [attempt] = service.getRun(runId).run.attempts!;
    expect(attempt).toMatchObject({ outcome: 'failed', telemetry: { formatRetries: { count: 3, messages: ['bad'] }, usage: { outputTokens: 3 } } });
    expect(attempt!.prompt?.retained).toBe(true);
    expect(attempt!.finishedAt).toBeDefined();
  });

  it('marks the open attempt cancelled when the run is cancelled', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id), gate })]);
    const { service } = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    for (let tick = 0; tick < 500 && agent.requests.length < 1; tick += 1) await new Promise(resolve => setTimeout(resolve, 1));
    await new Promise(resolve => setTimeout(resolve, 10));
    const cancelled = await service.cancelRun(runId);
    release();
    expect(cancelled.state).toBe('CANCELLED');
    expect(cancelled.attempts![0]).toMatchObject({ outcome: 'cancelled' });
    expect(cancelled.attempts![0]!.finishedAt).toBeDefined();
    expect(cancelled.timeline!.at(-1)).toMatchObject({ state: 'CANCELLED' });
  });

  it('keeps only the hash for prompts above the 1 MiB bound and survives a failing artifact store', async () => {
    const big = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id), padPrompt: 1024 * 1024 })]);
    const first = await setup(big);
    const bigRun = (await first.service.startRun('Build a simple puppy shop page', [], 0)).runId;
    await waitFor(first.service, bigRun, ['RENDERING', 'FAILED']);
    const oversize = first.service.getRun(bigRun).run;
    expect(oversize.state).toBe('RENDERING');
    expect(oversize.attempts![0]!.prompt).toMatchObject({ sha256: sha(big.prompts[0]!), retained: false });
    await expect(first.service.getRunPrompt(bigRun, 0)).rejects.toMatchObject({ code: 'prompt.unavailable' });
    expect(await readdir(first.directory)).toEqual([]);

    const failing: RunArtifactStore = { savePrompt: async () => { throw new Error('disk full'); }, loadPrompt: async () => null };
    const second = await setup(new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]), failing);
    const failedRun = (await second.service.startRun('Build a simple puppy shop page', [], 0)).runId;
    await waitFor(second.service, failedRun, ['RENDERING', 'FAILED']);
    expect(second.service.getRun(failedRun).run.state).toBe('RENDERING');
    expect(second.service.getRun(failedRun).run.attempts![0]!.prompt?.retained).toBe(false);
  });

  it('assembles replay data from the before snapshot and committed operations', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]);
    const { service, pageId } = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await waitFor(service, runId, ['RENDERING', 'FAILED']);
    const replay = await service.getRunReplay(runId);
    expect(replay.committedRevision).toBe(1);
    expect(replay.baseDocument.revision).toBe(0);
    expect(Object.keys(replay.baseDocument.nodes)).toEqual([]);
    expect(replay.operations).toEqual(pageProposal(pageId));
  });

  it('drops invalid adapter telemetry instead of making the record unsaveable', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id), telemetry: { usage: { inputTokens: -1 } } })]);
    const { service } = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await waitFor(service, runId, ['RENDERING', 'FAILED']);
    expect(service.getRun(runId).run.state).toBe('RENDERING');
    expect(service.getRun(runId).run.attempts![0]!.telemetry).toBeUndefined();
  });
});
