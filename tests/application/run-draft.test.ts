import { describe, expect, it } from 'vitest';
import { ProjectService } from '../../src/application/project-service';
import type { CodingAgent, CodingAgentEvent, CodingAgentRequest, Operation } from '../../src/domain/types';
import { MemoryPersistence, pageProposal, skeletonProposal } from './run-observability-fixtures';

/** Streams drafts for each attempt, pausing on a gate so tests can observe the in-memory draft mid-run. */
class DraftAgent implements CodingAgent {
  readonly liveDrafts: boolean;
  readonly gates: Array<() => void> = [];
  private count = 0;
  constructor(live: boolean, private readonly plan: Array<{ drafts: (pageId: string) => Operation[]; reset?: boolean }>) { this.liveDrafts = live; }
  async *execute(request: CodingAgentRequest): AsyncIterable<CodingAgentEvent> {
    const step = this.plan[this.count++]!;
    const pageId = request.documentFragment.page!.id;
    const ops = step.drafts(pageId);
    yield { type: 'attempt-input', runId: request.runId, prompt: 'p' };
    for (const [index, operation] of ops.entries()) yield { type: 'operation-draft', runId: request.runId, providerAttempt: 0, index, operation };
    if (step.reset) {
      yield { type: 'draft-reset', runId: request.runId, providerAttempt: 1, reason: 'provider-retry' };
      yield { type: 'operation-draft', runId: request.runId, providerAttempt: 1, index: 0, operation: ops[0]! };
    }
    await new Promise<void>(resolve => this.gates.push(resolve));
    yield { type: 'response', response: { operations: ops } };
  }
  async cancel(): Promise<void> { /* cancellation aborts the signal */ }
  async getStatus(runId: string) { return { runId, state: 'RUNNING' as const }; }
}

async function until(check: () => boolean): Promise<void> {
  for (let tick = 0; tick < 3000; tick += 1) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 1)); }
  throw new Error('condition not reached');
}
async function setup(agent: CodingAgent) {
  const service = await ProjectService.open(new MemoryPersistence(), agent);
  await service.createProject('Drafts');
  return service;
}
const release = (agent: DraftAgent) => agent.gates.splice(0).forEach(open => open());

describe('in-memory run draft', () => {
  it('serves an incremental draft while generating and clears it at terminal states without persisting it', async () => {
    const agent = new DraftAgent(true, [{ drafts: skeletonProposal }]);
    const service = await setup(agent);
    const { runId } = await service.startRun('Build a puppy shop', [], 0);
    await until(() => service.getRunDraft(runId).total === 2);
    const full = service.getRunDraft(runId);
    expect(full).toMatchObject({ attemptIndex: 0, providerAttempt: 0, total: 2, broken: false, resets: 0, live: true });
    expect(full.operations).toHaveLength(2);
    expect(['PLANNING', 'RUNNING', 'VALIDATING_OPERATIONS']).toContain(full.state);
    const tail = service.getRunDraft(runId, 1);
    expect(tail.total).toBe(2);
    expect(tail.operations).toEqual([full.operations[1]]);
    expect(service.getRunDraft(runId, 99).operations).toEqual([]);

    await service.cancelRun(runId);
    release(agent);
    await until(() => service.getRun(runId).run.state === 'CANCELLED');
    const after = service.getRunDraft(runId);
    expect(after).toMatchObject({ total: 0, operations: [], live: false, state: 'CANCELLED' });
    expect(JSON.stringify(service.getRun(runId))).not.toContain('operation-draft');
    expect(service.getProject()!.document.nodes).not.toHaveProperty('draft-card');
  });

  it('resets on a provider retry and counts a composition repair as a reset', async () => {
    const agent = new DraftAgent(true, [{ drafts: skeletonProposal, reset: true }, { drafts: pageProposal }]);
    const service = await setup(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await until(() => service.getRunDraft(runId).total === 1 && service.getRunDraft(runId).providerAttempt === 1);
    expect(service.getRunDraft(runId)).toMatchObject({ attemptIndex: 0, resets: 1, live: true });
    release(agent); // attempt 0 returns a skeleton; composition repair begins
    await until(() => service.getRunDraft(runId).attemptIndex === 1 && service.getRunDraft(runId).total > 2);
    expect(service.getRunDraft(runId).resets).toBe(2);
    expect(service.getRunDraft(runId).providerAttempt).toBe(0);
    release(agent);
    await until(() => ['RENDERING', 'FAILED'].includes(service.getRun(runId).run.state));
    // Through APPLYING/RENDERING/QA the draft and `live` stay available so the client can hand over without a gap.
    if (service.getRun(runId).run.state === 'RENDERING') expect(service.getRunDraft(runId)).toMatchObject({ live: true, state: 'RENDERING' });
    expect(service.getRunDraft(runId).total).toBeGreaterThan(0);
  });

  it('is not live for adapters that do not advertise drafts, and unknown runs are missing', async () => {
    const agent = new DraftAgent(false, [{ drafts: skeletonProposal }]);
    const service = await setup(agent);
    const { runId } = await service.startRun('Build a puppy shop', [], 0);
    await until(() => agent.gates.length === 1);
    expect(service.getRunDraft(runId)).toMatchObject({ live: false });
    expect(() => service.getRunDraft('missing')).toThrowError(expect.objectContaining({ code: 'run.missing' }));
    await service.cancelRun(runId);
    release(agent);
  });

  it('caps the draft at 500 operations', async () => {
    const many = (pageId: string): Operation[] => Array.from({ length: 520 }, (_, i) => ({ ...skeletonProposal(pageId)[0]!, index: i }) as Operation);
    const agent = new DraftAgent(true, [{ drafts: many }]);
    const service = await setup(agent);
    const { runId } = await service.startRun('Build a puppy shop', [], 0);
    await until(() => service.getRunDraft(runId).total >= 500);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(service.getRunDraft(runId).total).toBe(500);
    await service.cancelRun(runId);
    release(agent);
  });
});
