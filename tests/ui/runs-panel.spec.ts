import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocument, createNodeBase } from '../../src/domain';
import type { AgentRunRecord, FrameNode, Operation, RunAttempt } from '../../src/domain/types';
import RunsPanel from '../../src/ui/components/RunsPanel.vue';
import RunTimeline from '../../src/ui/components/RunTimeline.vue';
import { LocalApiError, localApi } from '../../src/ui/services/local-api';

const doc = createDocument('Runs UI', 'doc_runs');
const frame = (id: string, name: string): FrameNode => ({ ...createNodeBase(id, name), kind: 'frame' });
const documentWithLayer = { ...doc, nodes: { 'hero-frame': frame('hero-frame', 'Hero frame') } };

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, seconds)).toISOString();

function run(partial: Partial<AgentRunRecord> & { id: string }): AgentRunRecord {
  return {
    documentId: 'doc_runs', baseRevision: 0, userRequest: 'Build a landing page', selectedNodeIds: [], resolvedContext: [],
    operationCapabilities: [], state: 'SUCCEEDED', startedAt: at(0), finishedAt: at(20), validationResults: [], qaResults: [],
    providerSelection: {
      version: 1, providerId: 'claude', connectionId: 'c1', authSource: 'anthropic-api-key', modelId: 'haiku-5.5', effort: 'low',
      verificationStatus: 'verified', verifiedAt: at(0), policy: 'manual',
    },
    ...partial,
  };
}

const attempt0: RunAttempt = {
  index: 0, kind: 'initial', startedAt: at(0), finishedAt: at(12),
  phases: [{ state: 'RUNNING', at: at(0) }, { state: 'VALIDATING_OPERATIONS', at: at(11) }],
  prompt: { sha256: 'a'.repeat(64), bytes: 2048, retained: true },
  trigger: [], findings: [{ code: 'composition.sparse', message: 'The page has too few sections.', severity: 'error' }],
  proposedOperationCount: 4, outcome: 'repair-requested',
  telemetry: { usage: { inputTokens: 1000, cachedInputTokens: 200, cacheWriteInputTokens: 50, outputTokens: 300 }, costUsd: 0.0123, providerDurationMs: 9000 },
};
const attempt1: RunAttempt = {
  index: 1, kind: 'composition-repair', startedAt: at(12), finishedAt: at(20),
  phases: [{ state: 'RUNNING', at: at(12) }], prompt: { sha256: 'b'.repeat(64), bytes: 2600, retained: true },
  promptDelta: '\nREPAIR: add more sections.', trigger: [{ code: 'composition.sparse', message: 'The page has too few sections.', severity: 'error' }],
  findings: [], proposedOperationCount: 9, outcome: 'committed',
  telemetry: { usage: { inputTokens: 1500, outputTokens: 700, reasoningOutputTokens: 40 } },
};

const successRun = run({ id: 'run_ok', committedRevision: 1, attempts: [attempt0, attempt1], startedAt: at(100), finishedAt: at(120) });
const failedRun = run({
  id: 'run_failed', state: 'FAILED', startedAt: at(50), finishedAt: at(60),
  attempts: [{
    index: 0, kind: 'initial', startedAt: at(50), finishedAt: at(60), phases: [{ state: 'RUNNING', at: at(50) }],
    prompt: { sha256: 'c'.repeat(64), bytes: 10, retained: false }, trigger: [], findings: [], outcome: 'failed',
    telemetry: { formatRetries: { count: 2, messages: ['Missing required field "operations"', 'Unexpected property "foo"'] } },
  }],
});
const legacyRun = run({ id: 'run_legacy', startedAt: at(10), finishedAt: at(15), committedRevision: 1 });
const reviewedRun = run({
  id: 'run_review', startedAt: at(200), finishedAt: at(210), committedRevision: 2, attempts: [attempt1],
  renderReview: {
    startedAt: at(209), durationMs: 640, outcome: 'failed', message: 'Browser layout review at 375px: text layers overlap.',
    viewports: [
      { width: 375, issues: [{ code: 'text-overlap', width: 375, nodeId: 'hero-frame' }, { code: 'horizontal-overflow', width: 375 }] },
      { width: 768, issues: [] },
    ],
  },
});

afterEach(() => { document.body.innerHTML = ''; });

describe('RunTimeline', () => {
  it('shows a repair attempt with tokens, trigger, findings and the prompt delta', () => {
    const w = mount(RunTimeline, { props: { run: successRun, document: documentWithLayer } });
    const first = w.get('[data-testid="attempt-0"]');
    expect(first.text()).toContain('Initial generation');
    expect(first.text()).toContain('12.0 s');
    expect(first.text()).toContain('Generating');
    expect(first.text()).toContain('1,000');
    expect(first.text()).toContain('$0.0123');
    expect(first.text()).toContain('reported by provider');
    expect(first.get('[aria-label="Flagged"]').text()).toContain('composition.sparse');
    expect(first.text()).toContain('Repair requested');
    expect(first.text()).toContain('2,048 bytes');
    expect(first.text()).toContain('aaaaaaaaaaaa');
    const second = w.get('[data-testid="attempt-1"]');
    expect(second.text()).toContain('Composition repair');
    expect(second.get('[aria-label="Flagged"]').text()).toContain('Triggered this attempt');
    expect(second.text()).toContain('Added to the prompt');
    expect(second.text()).toContain('REPAIR: add more sections.');
    expect(second.text()).toContain('Show full prompt');
  });

  it('renders unavailable metrics as an em dash, never zero', () => {
    const w = mount(RunTimeline, { props: { run: successRun, document: documentWithLayer } });
    const second = w.get('[data-testid="attempt-1"]');
    const rows = Object.fromEntries(second.findAll('.kv--tokens > div').map((row) => [row.get('dt').text(), row.get('dd').text()]));
    expect(rows['Cache read']).toBe('—');
    expect(rows['Cache write']).toBe('—');
    expect(rows['Reasoning']).toBe('40');
    expect(rows['Cost']).toBe('—');
    expect(second.text()).toContain('Format retries: —');
  });

  it('loads the full prompt lazily for attempt 0 only when requested', async () => {
    const spy = vi.spyOn(localApi, 'getAttemptPrompt').mockResolvedValue('You are a designer.\nBuild a landing page.');
    const w = mount(RunTimeline, { props: { run: successRun, document: documentWithLayer } });
    expect(spy).not.toHaveBeenCalled();
    await w.get('[data-testid="show-prompt-0"]').trigger('click');
    await flushPromises();
    expect(spy).toHaveBeenCalledWith('run_ok', 0);
    const pre = w.get('[data-testid="prompt-text-0"]');
    expect(pre.text()).toContain('You are a designer.');
    expect(pre.attributes('tabindex')).toBe('0');
  });

  it('shows prompt load failures and explains prompts that were not retained', async () => {
    vi.spyOn(localApi, 'getAttemptPrompt').mockRejectedValue(new LocalApiError('gone', 404, 'prompt.unavailable'));
    const w = mount(RunTimeline, { props: { run: successRun, document: documentWithLayer } });
    await w.get('[data-testid="show-prompt-1"]').trigger('click');
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toContain('no longer available');

    const failed = mount(RunTimeline, { props: { run: failedRun, document: null } });
    expect(failed.text()).toContain('The prompt was not retained');
    expect(failed.find('[data-testid="show-prompt-0"]').exists()).toBe(false);
  });

  it('shows format retries with their messages for a failed run', () => {
    const w = mount(RunTimeline, { props: { run: failedRun, document: null } });
    expect(w.text()).toContain('Format retries: 2');
    expect(w.text()).toContain('Missing required field "operations"');
    expect(w.text()).toContain('Failed');
    expect(w.text()).toContain('Nothing was flagged.');
  });

  it('says attempt details are unavailable for legacy runs', () => {
    const w = mount(RunTimeline, { props: { run: legacyRun, document: null } });
    expect(w.text()).toContain('Attempt details unavailable for this run');
    expect(w.find('[data-testid^="attempt-"]').exists()).toBe(false);
  });

  it('shows the render review per viewport and resolves layer names', () => {
    const w = mount(RunTimeline, { props: { run: reviewedRun, document: documentWithLayer } });
    const review = w.get('[data-testid="render-review"]');
    expect(review.text()).toContain('375 px');
    expect(review.text()).toContain('Fail · 2 issues');
    expect(review.text()).toContain('768 px');
    expect(review.text()).toContain('Pass');
    expect(review.text()).toContain('layer “Hero frame”');
    expect(review.text()).toContain('text-overlap');
    expect(review.text()).toContain('640 ms');
  });
});

describe('RunsPanel', () => {
  const stubDialog = () => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  };

  it('lists this document’s runs newest first with provider, tokens and reported cost', async () => {
    stubDialog();
    const other = run({ id: 'run_other', documentId: 'doc_other', startedAt: at(500) });
    vi.spyOn(localApi, 'listRuns').mockResolvedValue({ runs: [legacyRun, other, successRun, failedRun] });
    const w = mount(RunsPanel, { props: { document: documentWithLayer }, attachTo: document.body });
    await w.get('[data-testid="runs-open"]').trigger('click');
    await flushPromises();
    const rows = w.findAll('.run-row');
    expect(rows.map((row) => row.attributes('data-testid'))).toEqual(['run-row-run_ok', 'run-row-run_failed', 'run-row-run_legacy']);
    expect(rows[0]!.text()).toContain('claude · haiku-5.5 · low');
    expect(rows[0]!.text()).toContain('in 2,750 / out 1,000');
    expect(rows[0]!.text()).toContain('$0.0123');
    expect(rows[0]!.text()).toContain('reported by provider');
    expect(rows[1]!.text()).toContain('Tokens —');
    expect(rows[1]!.text()).not.toContain('reported by provider');
    expect(w.text()).toContain('Attempt 1 · Initial generation');

    await rows[2]!.trigger('click');
    expect(w.text()).toContain('Attempt details unavailable for this run');
    w.unmount();
  });

  it('shows the readable reason when replay is unavailable', async () => {
    stubDialog();
    vi.spyOn(localApi, 'listRuns').mockResolvedValue({ runs: [successRun] });
    vi.spyOn(localApi, 'getReplay').mockRejectedValue(new LocalApiError('The base snapshot is no longer retained.', 409, 'replay.unavailable'));
    const w = mount(RunsPanel, { props: { document: documentWithLayer }, attachTo: document.body });
    await w.get('[data-testid="runs-open"]').trigger('click');
    await flushPromises();
    await w.get('[data-testid="replay-open"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-testid="replay-error"]').text()).toBe('The base snapshot is no longer retained.');
    expect(w.find('[data-testid="replay-dialog"] .runs-shell').exists()).toBe(false);
    w.unmount();
  });

  it('opens the replay player and the last frame holds the committed layers', async () => {
    stubDialog();
    const ops: Operation[] = [
      { type: 'node.create', node: frame('root', 'Root'), pageId: 'page_1', index: 0 },
      { type: 'node.create', node: frame('child', 'Child'), pageId: 'page_1', parentId: 'root', index: 0 },
    ];
    vi.spyOn(localApi, 'listRuns').mockResolvedValue({ runs: [successRun] });
    vi.spyOn(localApi, 'getReplay').mockResolvedValue({ baseDocument: doc, operations: ops, committedRevision: 1 });
    const w = mount(RunsPanel, { props: { document: documentWithLayer }, attachTo: document.body });
    await w.get('[data-testid="runs-open"]').trigger('click');
    await flushPromises();
    await w.get('[data-testid="replay-open"]').trigger('click');
    await flushPromises();
    const replayDialog = w.get('[data-testid="replay-dialog"]');
    expect(replayDialog.attributes('open')).toBeDefined();
    expect(replayDialog.text()).toContain('Ends at committed revision 1');
    await replayDialog.get('input[type="range"]').setValue(2);
    expect(replayDialog.findAll('[data-node-id]').map((node) => node.attributes('data-node-id'))).toEqual(['root', 'child']);
    w.unmount();
  });

  it('disables replay when nothing was committed and labels controls for keyboard users', async () => {
    stubDialog();
    vi.spyOn(localApi, 'listRuns').mockResolvedValue({ runs: [failedRun] });
    const w = mount(RunsPanel, { props: { document: documentWithLayer }, attachTo: document.body });
    await w.get('[data-testid="runs-open"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-testid="replay-open"]').attributes('disabled')).toBeDefined();
    expect(w.text()).toContain('nothing to replay');
    expect(w.get('dialog').attributes('aria-labelledby')).toBe('runs-title');
    expect(w.get('nav').attributes('aria-label')).toContain('newest first');
    w.unmount();
  });
});

describe('run-format helpers', async () => {
  const { cleanRetryMessage, runOutcomeLabel } = await import('../../src/ui/run-format');
  it('strips tool markup and cuts retry text on a word boundary', () => {
    const raw = '<tool_use_error>InputValidationError: StructuredOutput was called with input that could not be parsed as JSON. Retry with valid JSON.</tool_use_e';
    expect(cleanRetryMessage(raw)).toBe('InputValidationError: StructuredOutput was called with input that could not be parsed as JSON. Retry with valid JSON.');
    const long = `word ${'abcdefgh '.repeat(60)}`;
    const cut = cleanRetryMessage(long, 100);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(101);
  });
  it('labels a failed run that committed a revision as saved with issues', () => {
    expect(runOutcomeLabel({ state: 'FAILED', committedRevision: 1 })).toBe('Saved with issues');
    expect(runOutcomeLabel({ state: 'FAILED' })).toBe('Failed');
    expect(runOutcomeLabel({ state: 'SUCCEEDED', committedRevision: 1 })).toBe('Succeeded');
  });
});
