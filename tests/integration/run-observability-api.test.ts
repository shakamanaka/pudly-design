import { createHash } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalRunArtifactStore } from '../../src/adapters/persistence/local-run-artifacts';
import { LocalAgentRunStore } from '../../src/adapters/persistence/local-run-store';
import { ProjectService } from '../../src/application/project-service';
import type { AgentRunRecord, CodingAgent } from '../../src/domain/types';
import { createLocalApiHandler } from '../../server/router';
import { MemoryPersistence, pageProposal, skeletonProposal, StepAgent } from '../application/run-observability-fixtures';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => { await Promise.all(closers.splice(0).map(close => close())); });

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer };
function call(port: number, method: string, path: string, options: { origin?: string; host?: string; body?: unknown } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
    const req = httpRequest({
      host: '127.0.0.1', port, method, path,
      headers: { host: options.host ?? '127.0.0.1:5174', ...(options.origin ? { origin: options.origin } : {}), ...(payload !== undefined ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}) },
    }, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}
const json = <T = unknown>(reply: Reply): T => JSON.parse(reply.body.toString('utf8')) as T;
const LOCAL = 'http://localhost:5174';

async function boot(agent: CodingAgent) {
  const directory = await mkdtemp(join(tmpdir(), 'pudly-obs-api-'));
  const runs = join(directory, 'runs');
  const service = await ProjectService.open(new MemoryPersistence(), agent, new LocalAgentRunStore(runs), undefined, new LocalRunArtifactStore(runs));
  const project = await service.createProject('API');
  const server = createServer(createLocalApiHandler(service));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  closers.push(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await rm(directory, { recursive: true, force: true }); });
  return { service, port: (server.address() as AddressInfo).port, pageId: project.document.pageOrder[0]!, runs };
}
async function finish(service: ProjectService, runId: string, states = ['RENDERING', 'FAILED']): Promise<void> {
  for (let tick = 0; tick < 3000; tick += 1) {
    if (states.includes(service.getRun(runId).run.state)) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error('Run did not settle.');
}

describe('run observability API', () => {
  it('lists attempts without draft operations, while the single-run route keeps them', async () => {
    const agent = new StepAgent([
      request => ({ operations: skeletonProposal(request.documentFragment.page!.id), telemetry: { usage: { outputTokens: 9 }, costUsd: 0.002 } }),
      request => ({ operations: pageProposal(request.documentFragment.page!.id) }),
    ]);
    const { service, port, pageId } = await boot(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await finish(service, runId);

    const list = json<{ runs: AgentRunRecord[] }>(await call(port, 'GET', '/api/runs')).runs[0]!;
    expect(list.attempts).toHaveLength(2);
    expect(list.attempts![0]).toMatchObject({ outcome: 'repair-requested', telemetry: { costUsd: 0.002 }, proposedOperationCount: 2 });
    expect(list.attempts!.some(attempt => 'draftOperations' in attempt)).toBe(false);
    expect(list.timeline!.length).toBeGreaterThan(4);

    const single = json<{ run: AgentRunRecord; events: Array<{ type: string }> }>(await call(port, 'GET', `/api/runs/${runId}`));
    expect(single.run.attempts![0]!.draftOperations).toEqual(skeletonProposal(pageId));
    expect(single.events.some(event => event.type === 'attempt-input' || event.type === 'telemetry')).toBe(false);
  });

  it('serves the exact prompt bytes as text/plain and 404s when not retained', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]);
    const { service, port } = await boot(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page — café ✓', [], 0);
    await finish(service, runId);
    const attempt = service.getRun(runId).run.attempts![0]!;

    const reply = await call(port, 'GET', `/api/runs/${runId}/attempts/0/prompt`);
    expect(reply.status).toBe(200);
    expect(reply.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(reply.headers['x-content-type-options']).toBe('nosniff');
    expect(reply.body.equals(Buffer.from(agent.prompts[0]!, 'utf8'))).toBe(true);
    expect(createHash('sha256').update(reply.body).digest('hex')).toBe(attempt.prompt!.sha256);
    expect(reply.body.byteLength).toBe(attempt.prompt!.bytes);

    const missing = await call(port, 'GET', `/api/runs/${runId}/attempts/1/prompt`);
    expect(missing.status).toBe(404);
    expect(json<{ error: { code: string } }>(missing).error.code).toBe('prompt.unavailable');
    expect((await call(port, 'GET', '/api/runs/nope/attempts/0/prompt')).status).toBe(404);
  });

  it('404s the prompt when it exceeded the retention bound', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id), padPrompt: 1024 * 1024 + 10 })]);
    const { service, port } = await boot(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await finish(service, runId);
    expect(service.getRun(runId).run.attempts![0]!.prompt).toMatchObject({ retained: false });
    expect((await call(port, 'GET', `/api/runs/${runId}/attempts/0/prompt`)).status).toBe(404);
  });

  it('returns replay data for a committed run and 409 when nothing was committed', async () => {
    const agent = new StepAgent([
      request => ({ operations: pageProposal(request.documentFragment.page!.id) }),
      { throws: Object.assign(new Error('provider failed'), { code: 'agent.adapter_error' }) },
    ]);
    const { service, port, pageId } = await boot(agent);
    const first = (await service.startRun('Build a simple puppy shop page', [], 0)).runId;
    await finish(service, first);
    const replay = json<{ baseDocument: { revision: number; nodes: object }; operations: unknown[]; committedRevision: number }>(await call(port, 'GET', `/api/runs/${first}/replay`));
    expect(replay.committedRevision).toBe(1);
    expect(replay.baseDocument.revision).toBe(0);
    expect(Object.keys(replay.baseDocument.nodes)).toHaveLength(0);
    expect(replay.operations).toEqual(pageProposal(pageId));

    await service.acknowledgeRender(first, 1, true);
    const second = (await service.startRun('Another simple puppy shop page', [], 1)).runId;
    await finish(service, second, ['FAILED']);
    const refused = await call(port, 'GET', `/api/runs/${second}/replay`);
    expect(refused.status).toBe(409);
    expect(json<{ error: { code: string; message: string } }>(refused).error).toMatchObject({ code: 'replay.unavailable' });
    expect(json<{ error: { message: string } }>(refused).error.message).toMatch(/did not commit/);
  });

  it('applies the loopback host and origin policy to the new GET routes', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]);
    const { service, port } = await boot(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await finish(service, runId);
    for (const path of [`/api/runs/${runId}/attempts/0/prompt`, `/api/runs/${runId}/replay`, '/api/runs']) {
      expect((await call(port, 'GET', path, { host: 'attacker.example' })).status).toBe(403);
      const foreign = await call(port, 'GET', path, { origin: 'https://attacker.example' });
      expect(foreign.status).toBe(403);
      expect(json<{ error: { code: string } }>(foreign).error.code).toBe('request.origin');
      expect((await call(port, 'GET', path, { origin: LOCAL })).status).toBe(200);
    }
  });

  it('accepts the structured review on acknowledgement, persists it and keeps clients without it working', async () => {
    const agent = new StepAgent([
      request => ({ operations: pageProposal(request.documentFragment.page!.id) }),
    ]);
    const { service, port } = await boot(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await finish(service, runId);
    const review = { startedAt: new Date().toISOString(), durationMs: 640, outcome: 'passed', viewports: [375, 768, 1440].map(width => ({ width, issues: [] })) };

    const ok = await call(port, 'POST', `/api/runs/${runId}/rendered`, { origin: LOCAL, body: { revision: 1, success: true, review } });
    expect(ok.status).toBe(200);
    expect(json<{ run: AgentRunRecord }>(ok).run).toMatchObject({ state: 'SUCCEEDED', renderReview: review });
    expect(service.getRun(runId).run.renderReview).toEqual(review);
  });

  it('drops an invalid review over HTTP with a warning and completes the acknowledgement', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]);
    const { service, port } = await boot(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await finish(service, runId);
    const bad = await call(port, 'POST', `/api/runs/${runId}/rendered`, { origin: LOCAL, body: { revision: 1, success: true, review: 'nope' } });
    expect(bad.status).toBe(200);
    const run = json<{ run: AgentRunRecord }>(bad).run;
    expect(run.state).toBe('SUCCEEDED');
    expect(run.renderReview).toBeUndefined();
    expect(run.validationResults.map(issue => issue.code)).toContain('render.review_invalid');
  });

  it('truncates promptDelta to 2,000 characters in the runs list only, keeping it whole on the single-run route', async () => {
    const delta = `\n\nComposition repair feedback: ${'long finding. '.repeat(400)}`;
    const attempt = (index: number, promptDelta?: string) => ({ index, kind: index ? 'composition-repair' : 'initial', startedAt: 'x', phases: [], trigger: [], findings: [], ...(promptDelta ? { promptDelta } : {}) });
    const record = { id: 'r1', attempts: [attempt(0), attempt(1, delta), attempt(2, 'short delta')] };
    const stub = { listRuns: () => [record], getRun: () => ({ run: record, events: [] }), getCapabilities: () => ({}) } as unknown as Parameters<typeof createLocalApiHandler>[0];
    const server = createServer(createLocalApiHandler(stub));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    closers.push(() => new Promise<void>(resolve => server.close(() => resolve())));
    const port = (server.address() as AddressInfo).port;
    expect(delta.length).toBeGreaterThan(5000);
    const listed = json<{ runs: Array<{ attempts: Array<{ promptDelta?: string; promptDeltaTruncated?: boolean }> }> }>(await call(port, 'GET', '/api/runs')).runs[0]!.attempts;
    expect(listed[1]!.promptDelta).toBe(delta.slice(0, 2000));
    expect(listed[1]!.promptDeltaTruncated).toBe(true);
    expect(listed[2]).toMatchObject({ promptDelta: 'short delta' });
    expect(listed[2]!.promptDeltaTruncated).toBeUndefined();
    const single = json<{ run: { attempts: Array<{ promptDelta?: string }> } }>(await call(port, 'GET', '/api/runs/r1'));
    expect(single.run.attempts[1]!.promptDelta).toBe(delta);
    expect(record.attempts[1]!.promptDelta).toBe(delta);
  });

  it('still accepts an acknowledgement with no review (older clients)', async () => {
    const agent = new StepAgent([request => ({ operations: pageProposal(request.documentFragment.page!.id) })]);
    const { service, port } = await boot(agent);
    const { runId } = await service.startRun('Build a simple puppy shop page', [], 0);
    await finish(service, runId);
    const ok = await call(port, 'POST', `/api/runs/${runId}/rendered`, { origin: LOCAL, body: { revision: 1, success: true } });
    expect(ok.status).toBe(200);
    expect(json<{ run: AgentRunRecord }>(ok).run.state).toBe('SUCCEEDED');
  });
});
