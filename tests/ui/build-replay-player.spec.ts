import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocument, createNodeBase } from '../../src/domain';
import type { FrameNode, Operation, TextNode } from '../../src/domain/types';
import BuildReplayPlayer from '../../src/ui/components/BuildReplayPlayer.vue';

const base = () => createDocument('Replay UI', 'doc_ui');
const frame = (id: string): FrameNode => ({ ...createNodeBase(id, id), kind: 'frame' });
const text = (id: string, value: string): TextNode => ({ ...createNodeBase(id, id), kind: 'text', text: value, textStyle: {} });
const operations = (): Operation[] => [
  { type: 'node.create', node: frame('root'), pageId: 'page_1', index: 0 },
  { type: 'node.create', node: text('hero-title', 'Hello replay'), pageId: 'page_1', parentId: 'root', index: 0 },
  { type: 'property.set', nodeId: 'hero-title', change: { property: 'text', value: 'Hello again' } },
];

function mountPlayer() {
  return mount(BuildReplayPlayer, { props: { baseDocument: base(), operations: operations() }, attachTo: document.body });
}
const stepText = (w: ReturnType<typeof mountPlayer>) => w.get('[data-testid="replay-step"]').text();

describe('BuildReplayPlayer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  it('renders the empty base at step 0 with accessible controls and honest label', () => {
    const w = mountPlayer();
    expect(w.text()).toContain('Model\'s authoring order · simulated timing');
    expect(stepText(w)).toBe('Step 0 of 3 · Start of the build');
    expect(w.findAll('[data-node-id]')).toHaveLength(0);
    for (const name of ['Step back', 'Play replay', 'Step forward']) expect(w.find(`button[aria-label="${name}"]`).exists()).toBe(true);
    expect(w.get('input[type="range"]').attributes('max')).toBe('3');
    expect(w.findAll('select')).toHaveLength(2);
    for (const select of w.findAll('select')) expect(w.find(`label[for="${select.attributes('id')}"]`).exists()).toBe(true);
    expect(w.get('input[type="range"]').attributes('id')).toBeTruthy();
    expect(w.get('[data-testid="replay-artboard"]').attributes('inert')).toBeDefined();
    w.unmount();
  });

  it('steps forward and back, and the scrubber moves the frame', async () => {
    const w = mountPlayer();
    await w.get('button[aria-label="Step forward"]').trigger('click');
    expect(stepText(w)).toBe('Step 1 of 3 · node.create “root”');
    expect(w.find('[data-node-id="root"]').exists()).toBe(true);
    await w.get('button[aria-label="Step forward"]').trigger('click');
    expect(w.get('[data-node-id="hero-title"] .canvas-node__text').text()).toBe('Hello replay');
    await w.get('input[type="range"]').setValue(3);
    expect(w.get('[data-node-id="hero-title"] .canvas-node__text').text()).toBe('Hello again');
    expect(stepText(w)).toContain('property.set');
    await w.get('button[aria-label="Step back"]').trigger('click');
    expect(w.get('[data-node-id="hero-title"] .canvas-node__text').text()).toBe('Hello replay');
    await w.get('input[type="range"]').setValue(0);
    expect(w.findAll('[data-node-id]')).toHaveLength(0);
    w.unmount();
  });

  it('plays on timers at the selected speed and stops at the end', async () => {
    const w = mountPlayer();
    await w.get('button[aria-label="Play replay"]').trigger('click');
    expect(w.find('button[aria-label="Pause replay"]').exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(350);
    expect(stepText(w)).toContain('Step 1 of 3');
    await vi.advanceTimersByTimeAsync(700);
    expect(stepText(w)).toContain('Step 3 of 3');
    expect(w.find('button[aria-label="Play replay"]').exists()).toBe(true);
    await w.get('button[aria-label="Play replay"]').trigger('click');
    expect(stepText(w)).toContain('Step 0 of 3');
    await w.get('button[aria-label="Pause replay"]').trigger('click');
    await w.get('select').setValue('4');
    await w.get('button[aria-label="Play replay"]').trigger('click');
    await vi.advanceTimersByTimeAsync(88 * 2);
    expect(stepText(w)).toContain('Step 2 of 3');
    w.unmount();
  });

  it('supports keyboard: Space toggles play, arrows step', async () => {
    const w = mountPlayer();
    await w.get('section').trigger('keydown', { key: 'ArrowRight' });
    expect(stepText(w)).toContain('Step 1 of 3');
    await w.get('section').trigger('keydown', { key: 'ArrowLeft' });
    expect(stepText(w)).toContain('Step 0 of 3');
    await w.get('section').trigger('keydown', { key: ' ' });
    await vi.advanceTimersByTimeAsync(350);
    expect(stepText(w)).toContain('Step 1 of 3');
    await w.get('section').trigger('keydown', { key: ' ' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(stepText(w)).toContain('Step 1 of 3');
    w.unmount();
  });

  it('changes the artboard width from the viewport select', async () => {
    const w = mountPlayer();
    const selects = w.findAll('select');
    await selects[1]!.setValue('375');
    expect((w.get('[data-testid="replay-artboard"]').element as HTMLElement).style.width).toBe('375px');
    w.unmount();
  });

  it('flags reduced motion and still steps', async () => {
    const listeners: Array<(event: { matches: boolean }) => void> = [];
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'), media: query,
      addEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.push(fn),
      removeEventListener: () => undefined,
    }));
    const w = mountPlayer();
    await nextTick();
    expect(w.get('section').attributes('data-reduced-motion')).toBe('true');
    await w.get('button[aria-label="Step forward"]').trigger('click');
    expect(stepText(w)).toContain('Step 1 of 3');
    w.unmount();
    vi.unstubAllGlobals();
  });

  it('shows an alert instead of throwing when an operation is invalid', () => {
    const bad: Operation[] = [{ type: 'node.delete', nodeId: 'ghost', mode: 'subtree' }];
    const w = mount(BuildReplayPlayer, { props: { baseDocument: base(), operations: bad } });
    expect(w.get('[role="alert"]').text()).toContain('operation 1 is invalid');
    expect(stepText(w)).toContain('Step 0 of 0');
    w.unmount();
  });
});
