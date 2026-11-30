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
