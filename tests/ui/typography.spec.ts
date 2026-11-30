import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { createDocument, createNodeBase } from '../../src/domain';
import CanvasNode from '../../src/ui/components/CanvasNode.vue';

test('canvas renders semantic typography token with explicit node overrides', () => {
  const document = createDocument('Typography');
  document.nodes.title = {
    ...createNodeBase('title', 'Title'), kind: 'text', text: 'Harvest',
    textStyle: { typographyTokenId: 'typography.body', fontSize: { kind: 'literal', value: 24, unit: 'px' }, weight: 600, align: 'center' },
  };
  document.pages.page_1!.rootNodeIds.push('title');
  const wrapper = mount(CanvasNode, { props: { document, nodeId: 'title', viewportWidth: 1440, selectedNodeIds: new Set<string>() } });
  const element = wrapper.get('[data-node-id="title"]').element as HTMLElement;
  expect(element.style.fontSize).toBe('24px');
  expect(element.style.fontWeight).toBe('600');
  expect(element.style.fontFamily).toContain('Inter');
  expect(element.style.lineHeight).toBe('1.5');
  expect(element.style.textAlign).toBe('center');
});

test('fluid typography renders a container-relative clamp and an explicit size overrides it', () => {
  const document = createDocument('Fluid');
  document.nodes.hero = { ...createNodeBase('hero', 'Hero'), kind: 'text', text: 'NIEBLA', textStyle: { typographyTokenId: 'typography.poster' } };
  document.nodes.sized = { ...createNodeBase('sized', 'Sized'), kind: 'text', text: 'x', textStyle: { typographyTokenId: 'typography.poster', fontSize: { kind: 'literal', value: 30, unit: 'px' } } };
  document.pages.page_1!.rootNodeIds.push('hero', 'sized');
  const hero = mount(CanvasNode, { props: { document, nodeId: 'hero', viewportWidth: 375, selectedNodeIds: new Set<string>() } }).get('[data-node-id="hero"]').element as HTMLElement;
  expect(hero.style.fontSize).toBe('clamp(56px, 10.556cqi, 152px)');
  expect(hero.style.letterSpacing).toBe('-0.0197em');
  const sized = mount(CanvasNode, { props: { document, nodeId: 'sized', viewportWidth: 375, selectedNodeIds: new Set<string>() } }).get('[data-node-id="sized"]').element as HTMLElement;
  expect(sized.style.fontSize).toBe('30px');
});

test('a bottom-anchored child of a free frame is pinned to the bottom, not to its required top position', () => {
  const document = createDocument('Anchors');
  const band = { ...createNodeBase('band', 'Band'), kind: 'frame' as const, childIds: ['copy', 'free'] };
  band.layout = { ...band.layout, mode: 'free', height: { kind: 'fixed', value: { kind: 'literal', value: 520, unit: 'px' } } };
  const copy = { ...createNodeBase('copy', 'Copy'), kind: 'frame' as const, childIds: [] as string[] };
  copy.layout = { ...copy.layout, position: { x: 0, y: 220 } };
  copy.constraints = { bottom: { kind: 'literal', value: 40, unit: 'px' }, left: { kind: 'literal', value: 40, unit: 'px' } };
  const free = { ...createNodeBase('free', 'Free'), kind: 'frame' as const, childIds: [] as string[] };
  free.layout = { ...free.layout, position: { x: 10, y: 30 } };
  document.nodes.band = band; document.nodes.copy = copy; document.nodes.free = free;
  document.pages.page_1!.rootNodeIds.push('band');
  const wrapper = mount(CanvasNode, { props: { document, nodeId: 'band', viewportWidth: 1440, selectedNodeIds: new Set<string>() } });
  const pinned = wrapper.get('[data-node-id="copy"]').element as HTMLElement;
  expect(pinned.style.top).toBe('');
  expect(pinned.style.bottom).toBe('40px');
  expect(pinned.style.left).toBe('40px');
  const placed = wrapper.get('[data-node-id="free"]').element as HTMLElement;
  expect(placed.style.top).toBe('30px');
  expect(placed.style.left).toBe('10px');
});
