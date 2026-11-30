import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocument, createNodeBase } from '../../src/domain';
import * as operationsModule from '../../src/domain/operations';
import type { FrameNode, Operation, TextNode } from '../../src/domain/types';
import LiveBuildCanvas from '../../src/ui/components/LiveBuildCanvas.vue';

vi.mock('../../src/domain/operations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/domain/operations')>();
  return { ...actual, applyOperationStep: vi.fn(actual.applyOperationStep) };
});

const base = () => createDocument('Live UI', 'doc_live');
const frame = (id: string): FrameNode => ({ ...createNodeBase(id, id), kind: 'frame' });
const text = (id: string, value: string): TextNode => ({ ...createNodeBase(id, id), kind: 'text', text: value, textStyle: {} });
const root: Operation = { type: 'node.create', node: frame('root'), pageId: 'page_1', index: 0 };
const title: Operation = { type: 'node.create', node: text('hero-title', 'Hello live'), pageId: 'page_1', parentId: 'root', index: 0 };
// Parent does not exist: the step is rejected by applyOperationStep.
const invalid: Operation = { type: 'node.create', node: text('orphan', 'Nope'), pageId: 'page_1', parentId: 'missing-parent', index: 0 };
const retitle: Operation = { type: 'property.set', nodeId: 'hero-title', change: { property: 'text', value: 'Hello again' } };
const label = (w: ReturnType<typeof mountCanvas>) => w.get('[data-testid="live-label"]').text();

const update = (w: ReturnType<typeof mountCanvas>, props: { operations?: Operation[]; reset?: number }) => w.setProps(props as never);
function mockMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('reduce'), media: query,
    addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
}
function mountCanvas(operations: Operation[], extra: { reset?: number; pageId?: string } = {}) {
  return mount(LiveBuildCanvas, { props: { baseDocument: base(), operations, reset: extra.reset ?? 0 }, attachTo: document.body });
}

describe('LiveBuildCanvas', () => {
  beforeEach(() => { vi.useFakeTimers(); mockMotion(false); vi.mocked(operationsModule.applyOperationStep).mockClear(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

  it('renders the draft read-only with the honest label', () => {
    const w = mountCanvas([root, title]);
    expect(label(w)).toBe('Live draft · not validated · 2 operations');
    expect(w.get('[data-node-id="hero-title"] .canvas-node__text').text()).toBe('Hello live');
    expect(w.get('[data-testid="live-artboard"]').attributes('inert')).toBeDefined();
    w.unmount();
  });

  it('applies appended operations incrementally without recomputing earlier ones', async () => {
    const ops = [root];
    const w = mountCanvas(ops);
    const step = vi.mocked(operationsModule.applyOperationStep);
    expect(step).toHaveBeenCalledTimes(1);
    await update(w, { operations: [root, title] });
    expect(step).toHaveBeenCalledTimes(2);
    expect(w.find('[data-node-id="hero-title"]').exists()).toBe(true);
    await update(w, { operations: [root, title, retitle] });
    expect(step).toHaveBeenCalledTimes(3);
    expect(w.get('[data-node-id="hero-title"] .canvas-node__text').text()).toBe('Hello again');
    expect(label(w)).toBe('Live draft · not validated · 3 operations');
    w.unmount();
  });

  it('skips and counts an invalid step, keeps the last good state, and continues', async () => {
    const w = mountCanvas([root, invalid, title]);
    expect(label(w)).toBe('Live draft · not validated · 3 operations · 1 skipped');
    expect(w.find('[data-node-id="root"]').exists()).toBe(true);
    expect(w.find('[data-node-id="orphan"]').exists()).toBe(false);
    expect(w.find('[data-node-id="hero-title"]').exists()).toBe(true);
    await update(w, { operations: [root, invalid, title, { ...retitle, nodeId: 'nowhere' } as Operation, retitle] });
    expect(label(w)).toBe('Live draft · not validated · 5 operations · 2 skipped');
    expect(w.get('[data-node-id="hero-title"] .canvas-node__text').text()).toBe('Hello again');
    w.unmount();
  });

  it('recomputes when the array shrinks or reset changes', async () => {
    const w = mountCanvas([root, title, retitle], { reset: 0 });
    const step = vi.mocked(operationsModule.applyOperationStep);
    step.mockClear();
    await update(w, { operations: [root] });
    expect(step).toHaveBeenCalledTimes(1);
    expect(w.find('[data-node-id="hero-title"]').exists()).toBe(false);
    expect(label(w)).toBe('Live draft · not validated · 1 operation');
    await update(w, { operations: [root, title] });
    step.mockClear();
    await update(w, { reset: 1 });
    expect(step).toHaveBeenCalledTimes(2);
    expect(label(w)).toBe('Live draft · not validated · 2 operations');
    w.unmount();
  });

  it('throttles polite announcements instead of announcing every operation', async () => {
    const w = mountCanvas([root]);
    const announce = () => w.get('[data-testid="live-announce"]').text();
    expect(w.get('[data-testid="live-announce"]').attributes('aria-live')).toBe('polite');
    expect(announce()).toBe('Live draft · not validated · 1 operation');
    const ops: Operation[] = [root];
    for (let i = 0; i < 10; i += 1) {
      ops.push({ ...title, node: text(`t${i}`, `T${i}`) } as Operation);
      await update(w, { operations: [...ops] });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(announce()).toBe('Live draft · not validated · 1 operation');
    expect(label(w)).toBe('Live draft · not validated · 11 operations');
    await vi.advanceTimersByTimeAsync(2500);
    await nextTick();
    expect(announce()).toBe('Live draft · not validated · 11 operations');
    w.unmount();
  });

  it('highlights newly added nodes briefly when motion is allowed', async () => {
    const w = mountCanvas([root]);
    await update(w, { operations: [root, title] });
    await nextTick();
    expect(w.get('[data-node-id="hero-title"]').classes()).toContain('live-new');
    expect(w.get('[data-node-id="root"]').classes()).not.toContain('live-new');
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.get('[data-node-id="hero-title"]').classes()).not.toContain('live-new');
    w.unmount();
  });

  it('adds no highlight under prefers-reduced-motion', async () => {
    mockMotion(true);
    const w = mountCanvas([root]);
    await nextTick();
    expect(w.attributes('data-reduced-motion')).toBe('true');
    await update(w, { operations: [root, title] });
    await nextTick();
    expect(w.find('.live-new').exists()).toBe(false);
    expect(w.find('[data-node-id="hero-title"]').exists()).toBe(true);
    w.unmount();
  });

  it('reports an invalid base document without rendering', () => {
    const bad = { ...base(), pageOrder: ['ghost'] } as ReturnType<typeof base>;
    const w = mount(LiveBuildCanvas, { props: { baseDocument: bad, operations: [root] } });
    expect(w.get('[role="alert"]').text()).toContain('base document is invalid');
    expect(w.findAll('[data-node-id]')).toHaveLength(0);
    w.unmount();
  });
});
