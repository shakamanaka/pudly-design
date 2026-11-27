import { describe, expect, it } from 'vitest';
import { applyBatch, createDocument, createNodeBase, validateDocument } from '../../src/domain/index.js';
import type { DesignDocument, FrameNode, Operation, OperationBatch, TextNode, VectorNode } from '../../src/domain/index.js';
import { ReplayError, replaySteps } from '../../src/domain/replay.js';

const PAGE = 'page_1';
const lit = (value: number) => ({ kind: 'literal' as const, value, unit: 'px' as const });

function frame(id: string): FrameNode { return { ...createNodeBase(id, id), kind: 'frame' }; }
function text(id: string, value: string): TextNode { return { ...createNodeBase(id, id), kind: 'text', text: value, textStyle: {} }; }
function vector(id: string): VectorNode {
  return { ...createNodeBase(id, id), kind: 'vector', pathData: 'M 0 0 L 10 0 L 5 10 Z', viewBox: [0, 0, 10, 10] };
}
function create(node: FrameNode | TextNode | VectorNode, index: number, parentId?: string): Operation {
  return { type: 'node.create', node, pageId: PAGE, index, ...(parentId === undefined ? {} : { parentId }) };
}
function batch(document: DesignDocument, operations: Operation[]): OperationBatch {
  return { id: 'batch_replay', documentId: document.id, expectedRevision: document.revision, source: 'agent', capabilitySet: ['node.create', 'node.delete', 'node.move', 'property.set', 'layout.set', 'style.set'], operations };
}

/**
 * applyBatch bumps `revision` by one (batch bookkeeping); replaySteps intentionally does not.
 * Everything else must be deeply equal, so we compare after normalizing revision to the base value.
 */
function expectLastStepEqualsBatch(base: DesignDocument, operations: Operation[]) {
  const steps = [...replaySteps(base, operations)];
  const committed = applyBatch(base, batch(base, operations), []);
  expect(committed.status).toBe('committed');
  if (committed.status !== 'committed') return steps;
  expect(steps).toHaveLength(operations.length);
  expect({ ...committed.document, revision: base.revision }).toEqual(steps.at(-1)!.document);
  expect(committed.document.revision).toBe(base.revision + 1);
  for (const step of steps) expect(validateDocument(step.document).ok).toBe(true);
  return steps;
}

const nestedOperations = (): Operation[] => [
  create(frame('root'), 0),
  create(frame('hero'), 0, 'root'),
  create(text('hero-title', 'Welcome'), 0, 'hero'),
  create(text('hero-sub', 'Subtitle'), 1, 'hero'),
  create(frame('footer'), 1, 'root'),
  create(text('footer-text', 'Bye'), 0, 'footer'),
];

describe('replaySteps', () => {
  it('replays nested frames and text from an empty document to the committed result', () => {
    const base = createDocument('Replay', 'doc_replay');
    const snapshot = structuredClone(base);
    const steps = expectLastStepEqualsBatch(base, nestedOperations());
    expect(steps.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(Object.keys(steps[0]!.document.nodes)).toEqual(['root']);
    expect(Object.keys(steps[2]!.document.nodes)).toEqual(['root', 'hero', 'hero-title']);
    expect(base).toEqual(snapshot);
  });

  it('replays vector nodes', () => {
    const base = createDocument('Replay', 'doc_replay');
    expectLastStepEqualsBatch(base, [create(frame('root'), 0), create(vector('star'), 0, 'root'), create(vector('star-2'), 1, 'root')]);
  });

  it('replays property, style and layout operations on created nodes', () => {
    const base = createDocument('Replay', 'doc_replay');
    const layout = { ...createNodeBase('x', 'x').layout, mode: 'horizontal' as const, gap: lit(8), width: { kind: 'fill' as const } };
    const steps = expectLastStepEqualsBatch(base, [
      create(frame('root'), 0),
      create(text('title', 'Draft'), 0, 'root'),
      { type: 'property.set', nodeId: 'title', change: { property: 'text', value: 'Final headline' } },
      { type: 'property.set', nodeId: 'title', change: { property: 'name', value: 'Headline' } },
      { type: 'style.set', nodeId: 'root', value: { fill: { kind: 'literal', value: '#112233' } } },
      { type: 'layout.set', nodeId: 'root', value: layout },
    ]);
    expect(steps[2]!.document.nodes.title).toMatchObject({ text: 'Final headline' });
    expect(steps[1]!.document.nodes.title).toMatchObject({ text: 'Draft' });
  });

  it('yields independent documents', () => {
    const base = createDocument('Replay', 'doc_replay');
    const steps = [...replaySteps(base, nestedOperations())];
    steps[0]!.document.name = 'mutated';
    expect(steps[1]!.document.name).toBe('Replay');
  });

  it('reports the failing index and does not mutate base', () => {
    const base = createDocument('Replay', 'doc_replay');
    const snapshot = structuredClone(base);
    const operations: Operation[] = [
      create(frame('root'), 0),
      create(text('a', 'A'), 0, 'root'),
      { type: 'property.set', nodeId: 'root', change: { property: 'text', value: 'not a text node' } },
      create(text('b', 'B'), 1, 'root'),
    ];
    const seen: number[] = [];
    let error: unknown;
    try { for (const step of replaySteps(base, operations)) seen.push(step.index); } catch (caught) { error = caught; }
    expect(error).toBeInstanceOf(ReplayError);
    expect((error as ReplayError).index).toBe(2);
    expect((error as ReplayError).diagnostics[0]?.operationIndex).toBe(2);
    expect(seen).toEqual([0, 1]);
    expect(base).toEqual(snapshot);
  });

  it('rejects operations targeting missing nodes', () => {
    const base = createDocument('Replay', 'doc_replay');
    expect(() => [...replaySteps(base, [{ type: 'node.delete', nodeId: 'ghost', mode: 'subtree' }])]).toThrow(ReplayError);
  });
});
