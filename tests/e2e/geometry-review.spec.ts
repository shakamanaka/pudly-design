import { origin } from './origin';
import { expect, test, type Page } from '@playwright/test';
import { createNodeBase } from '../../src/domain/defaults';
import type { DesignDocumentFragment, Layout, PersistedProjectEnvelope, ResponsiveRule } from '../../src/domain/types';
import type { AgentRunRecord } from '../../src/ui/services/local-api';


const px = (value: number) => ({ kind: 'literal' as const, value, unit: 'px' as const });
const fixed = (value: number) => ({ kind: 'fixed' as const, value: px(value) });

function layout(width: number, height: number, x = 0, y = 0): Layout {
  return {
    mode: 'free', position: { x, y }, width: fixed(width), height: fixed(height), align: 'start', justify: 'start', gap: px(0),
    padding: { top: px(0), right: px(0), bottom: px(0), left: px(0) },
  };
}

type TextFixture = { id: string; text: string; x: number; y: number; width: number; height: number; fontSize: number; lineHeight?: number; responsive?: ResponsiveRule[] };

async function createFixture(page: Page, name: string, textNodes: TextFixture[]) {
  const created = await page.request.post('/api/project/new', { headers: { origin }, data: { name } });
  expect(created.status()).toBe(201);
  const initial = (await created.json()).project as PersistedProjectEnvelope;
  const pageId = initial.document.pageOrder[0]!;
  const rootLayout = layout(1440, 900);
  rootLayout.width = { kind: 'fill' };
  const root = { ...createNodeBase(`${name}_root`, 'Page root'), kind: 'frame' as const, layout: rootLayout };
  const nodes = textNodes.map(item => ({
    ...createNodeBase(item.id, item.id), kind: 'text' as const, text: item.text,
    layout: layout(item.width, item.height, item.x, item.y), textStyle: { fontSize: px(item.fontSize), weight: 500, lineHeight: item.lineHeight ?? 1.2 },
    responsive: item.responsive ?? [],
  }));
  const response = await page.request.post('/api/operations', {
    headers: { origin },
    data: { batch: {
      id: `${name}_geometry`, documentId: initial.document.id, expectedRevision: 0, source: 'toolbar', capabilitySet: ['node.create'],
      operations: [
        { type: 'node.create', node: root, pageId, index: 0 },
        ...nodes.map((node, index) => ({ type: 'node.create' as const, node, pageId, parentId: root.id, index })),
      ],
    } },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).project as PersistedProjectEnvelope;
}

async function recoverAndAcknowledge(page: Page, project: PersistedProjectEnvelope, userRequest = 'Diseña una página completa') {
  const document = project.document;
  const pageId = document.pageOrder[0]!;
  const runId = `geometry_${document.id}`;
  const fragment: DesignDocumentFragment = {
    documentId: document.id, revision: document.revision,
    page: { ...structuredClone(document.pages[pageId]!), rootNodeIds: [] }, nodes: {}, tokens: document.tokens, components: document.components,
  };
  let run: AgentRunRecord = {
    id: runId, documentId: document.id, baseRevision: document.revision - 1, committedRevision: document.revision,
    userRequest, selectedNodeIds: [], resolvedContext: [], operationCapabilities: [],
    state: 'RENDERING', startedAt: new Date().toISOString(), validationResults: [], qaResults: [], documentFragment: fragment,
  };
  let acknowledgement: { revision: number; success: boolean; message?: string; review?: { outcome: string; durationMs: number; viewports: { width: number; issues: { code: string; width: number }[] }[] } } | undefined;
  await page.route('**/api/runs', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ runs: [run] }) });
  });
  await page.route(`**/api/runs/${runId}`, async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ run, events: [] }) });
  });
  await page.route(`**/api/runs/${runId}/rendered`, async route => {
    acknowledgement = route.request().postDataJSON() as typeof acknowledgement;
    run = {
      ...run,
      state: acknowledgement?.success ? 'SUCCEEDED' : 'FAILED',
      finishedAt: new Date().toISOString(),
      validationResults: acknowledgement?.message ? [{ severity: 'error', code: 'render.failed', message: acknowledgement.message }] : [],
    };
    await route.fulfill({ json: { run } });
  });
  await page.goto('/');
  await expect.poll(() => acknowledgement).toBeTruthy();
  return acknowledgement!;
}

async function expectProjectPreserved(page: Page, expected: PersistedProjectEnvelope) {
  const current = (await (await page.request.get('/api/project')).json()).project as PersistedProjectEnvelope;
  expect(current.document.id).toBe(expected.document.id);
  expect(current.document.revision).toBe(expected.document.revision);
  expect(current.document.nodes).toEqual(expected.document.nodes);
  expect(current.history).toEqual(expected.history);
}

test('browser layout review rejects clipped text, overlapping text, and horizontal overflow without changing the saved design', async ({ page }) => {
  const cases = [
    {
      name: 'geometry_clipped',
      nodes: [{ id: 'clipped_copy', text: 'A deliberately tall line that cannot fit inside this short text box.', x: 30, y: 30, width: 180, height: 14, fontSize: 32 }],
      expected: /Browser layout review at (375|768|1440)px: text extends beyond its box/,
    },
    {
      name: 'geometry_overlap',
      nodes: [
        { id: 'overlap_copy_one', text: 'FIRST LABEL', x: 80, y: 80, width: 320, height: 80, fontSize: 34 },
        { id: 'overlap_copy_two', text: 'SECOND LABEL', x: 80, y: 80, width: 320, height: 80, fontSize: 34 },
      ],
      expected: /Browser layout review at (375|768|1440)px: text layers overlap/,
    },
    {
      name: 'geometry_horizontal',
      nodes: [{ id: 'off_canvas_copy', text: 'A page element pushed beyond the artboard edge.', x: 1370, y: 80, width: 320, height: 80, fontSize: 24 }],
      expected: /Browser layout review at (375|768|1440)px: content extends beyond the artboard/,
    },
    ...([['tablet', 768], ['desktop', 1440]] as const).map(([breakpoint, width]) => ({
      name: `geometry_${breakpoint}`,
      nodes: [{
        id: `${breakpoint}_copy`, text: 'Clear heading', x: 32, y: 32, width: 280, height: 80, fontSize: 24,
        responsive: [{ id: `${breakpoint}_height`, breakpointTokenId: `breakpoint.${breakpoint}`, priority: 0, overrides: { layout: { height: fixed(12) } } }],
      }],
      expected: new RegExp(`Browser layout review at ${width}px: text extends beyond its box`),
    })),
  ];

  for (const fixture of cases) {
    const saved = await createFixture(page, fixture.name, fixture.nodes);
    const result = await recoverAndAcknowledge(page, saved);
    expect(result.revision).toBe(saved.document.revision);
    expect(result.success).toBe(false);
    expect(result.message).toMatch(fixture.expected);
    expect(result.review).toMatchObject({ outcome: 'failed', durationMs: expect.any(Number) });
    expect(result.review!.viewports.map(viewport => viewport.width)).toEqual([375, 768, 1440]);
    expect(result.review!.viewports.some(viewport => viewport.issues.length > 0)).toBe(true);
    await expect(page.locator('.message-banner')).toContainText(`Revision ${result.revision} was saved. ${result.message}`);
    await expectProjectPreserved(page, saved);
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('browser layout review acknowledges a safe page and preserves its saved design', async ({ page }) => {
  const saved = await createFixture(page, 'geometry_safe', [
    { id: 'safe_heading', text: 'A clear page heading', x: 32, y: 32, width: 280, height: 58, fontSize: 28 },
    { id: 'safe_body', text: 'Readable supporting copy sits below the heading with enough room.', x: 32, y: 112, width: 280, height: 54, fontSize: 16 },
    { id: 'safe_wrap', text: 'Title                  \nNext line', x: 32, y: 180, width: 80, height: 54, fontSize: 16 },
  ]);
  const result = await recoverAndAcknowledge(page, saved);
  expect(result.revision).toBe(saved.document.revision);
  expect(result.success).toBe(true);
  expect(result.message).toBeUndefined();
  await expectProjectPreserved(page, saved);
});

test('stacked display lines with a tight line-height are not reported as overlapping', async ({ page }) => {
  // Line boxes are 6px apart; the font ascender/descender extents of the 60px headline would reach into the subtitle.
  const saved = await createFixture(page, 'geometry_tight', [
    { id: 'tight_headline', text: 'EXPLORA', x: 24, y: 32, width: 320, height: 51, fontSize: 60, lineHeight: 0.85 },
    { id: 'tight_subtitle', text: 'TRES DIAS', x: 24, y: 89, width: 320, height: 26, fontSize: 20, lineHeight: 1.3 },
  ]);
  const result = await recoverAndAcknowledge(page, saved);
  expect(result.message).toBeUndefined();
  expect(result.success).toBe(true);
});

test('a scoped component edit bypasses full-page geometry review', async ({ page }) => {
  const saved = await createFixture(page, 'geometry_scoped', [
    { id: 'scoped_overflow', text: 'This intentionally overflows but is an existing scoped component.', x: 1370, y: 32, width: 320, height: 24, fontSize: 24 },
  ]);
  const result = await recoverAndAcknowledge(page, saved, 'Make this component compact');
  expect(result.revision).toBe(saved.document.revision);
  expect(result.success).toBe(true);
  expect(result.message).toBeUndefined();
  await expectProjectPreserved(page, saved);
});
