import { createNodeBase } from '../../src/domain/defaults';
import type { ProjectPersistence } from '../../src/application/project-service';
import type {
  CodingAgent, CodingAgentEvent, CodingAgentRequest, CodingAgentResponse, Operation, PersistedProjectEnvelope, ProviderTelemetry,
} from '../../src/domain/types';

export class MemoryPersistence implements ProjectPersistence {
  private saved: PersistedProjectEnvelope | null = null;
  async loadCurrent(): Promise<PersistedProjectEnvelope | null> { return structuredClone(this.saved); }
  async load(): Promise<PersistedProjectEnvelope | null> { return structuredClone(this.saved); }
  async select(): Promise<void> {}
  async saveAtomically(envelope: PersistedProjectEnvelope, expectedRevision: number): Promise<{ savedRevision: number }> {
    if ((this.saved?.document.revision ?? 0) !== expectedRevision) throw new Error('revision conflict');
    this.saved = structuredClone(envelope);
    return { savedRevision: envelope.document.revision };
  }
}

export type Step = { operations?: Operation[]; throws?: Error; padPrompt?: number; telemetry?: ProviderTelemetry; gate?: Promise<void>; summary?: string };
/** Fixture adapter that behaves like a real one: reports its assembled prompt and telemetry before responding. */
export class StepAgent implements CodingAgent {
  readonly requests: CodingAgentRequest[] = [];
  readonly prompts: string[] = [];
  readonly cancelled: string[] = [];
  constructor(private readonly steps: Array<Step | ((request: CodingAgentRequest) => Step)>) {}
  async *execute(request: CodingAgentRequest): AsyncIterable<CodingAgentEvent> {
    this.requests.push(structuredClone(request));
    const configured = this.steps[this.requests.length - 1]!;
    const step = typeof configured === 'function' ? configured(request) : configured;
    const prompt = `ASSEMBLED[${request.runId}]\n${request.prompt}\n${'x'.repeat(step.padPrompt ?? 0)}`;
    this.prompts.push(prompt);
    yield { type: 'attempt-input', runId: request.runId, prompt };
    if (step.gate) await step.gate;
    if (step.telemetry) yield { type: 'telemetry', runId: request.runId, telemetry: step.telemetry };
    if (step.throws) throw step.throws;
    yield { type: 'progress', runId: request.runId, phase: 'RUNNING', message: 'fixture' };
    yield { type: 'response', response: { operations: step.operations ?? [], ...(step.summary !== undefined ? { summary: step.summary } : {}) } as CodingAgentResponse };
  }
  async cancel(runId: string): Promise<void> { this.cancelled.push(runId); }
  async getStatus(runId: string) { return { runId, state: 'RUNNING' as const }; }
}

export function pageProposal(pageId: string): Operation[] {
  const root = { ...createNodeBase('page-root', 'Page'), kind: 'frame' as const };
  root.layout.width = { kind: 'fill' };
  const operations: Operation[] = [{ type: 'node.create', node: root, pageId, index: 0 }];
  ['navigation', 'hero', 'catalog', 'footer'].forEach((id, index) => operations.push({ type: 'node.create', node: { ...createNodeBase(id, id), kind: 'frame' }, pageId, parentId: 'page-root', index }));
  const copy = [
    ['brand', 'Paws & Co', 'navigation', 24], ['nav-shop', 'Shop', 'navigation', 16],
    ['hero-heading', 'A happier walk starts here', 'hero', 40], ['hero-copy', 'Everyday gear made for curious dogs.', 'hero', 18],
    ['catalog-heading', 'Find their new favorite', 'catalog', 28], ['catalog-copy', 'Comfortable collars and leads.', 'catalog', 16],
    ['trust-copy', 'Loved by dogs and their people.', 'footer', 16], ['footer-copy', 'Thoughtful essentials for every walk.', 'footer', 14],
  ] as const;
  for (const [id, text, parentId, size] of copy) operations.push({
    type: 'node.create', node: { ...createNodeBase(id, id), kind: 'text', text, textStyle: { fontSize: { kind: 'literal', value: size, unit: 'px' }, weight: size >= 24 ? 700 : 400 } },
    pageId, parentId, index: operations.filter(operation => operation.type === 'node.create' && operation.parentId === parentId).length,
  });
  const art = { ...createNodeBase('hero-art', 'Puppy illustration'), kind: 'vector' as const, pathData: 'M 5 40 C 20 10 30 10 40 35 L 55 20 L 75 35 L 90 55 L 70 75 L 35 80 Z', viewBox: [0, 0, 100, 100] as [number, number, number, number] };
  art.layout.width = { kind: 'fixed', value: { kind: 'literal', value: 240, unit: 'px' } };
  art.layout.height = { kind: 'fill' };
  operations.push({ type: 'node.create', node: art, pageId, parentId: 'hero', index: 2 });
  return operations;
}
export function skeletonProposal(pageId: string): Operation[] {
  const frame = { ...createNodeBase('draft-card', 'Card'), kind: 'frame' as const };
  const label = { ...createNodeBase('draft-label', 'Label'), kind: 'text' as const, text: 'Puppy shop', textStyle: {} };
  return [{ type: 'node.create', node: frame, pageId, index: 0 }, { type: 'node.create', node: label, pageId, parentId: frame.id, index: 0 }];
}

