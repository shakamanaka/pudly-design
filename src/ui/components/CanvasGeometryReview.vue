<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import type { DesignDocument, NodeId } from '../../domain/types';
import { pageNodeIds } from '../rendering';
import CanvasNode from './CanvasNode.vue';
import { ensureImageBank } from '../image-bank';

import type { GeometryIssue, GeometryReviewResult } from '../geometry-review';

const props = defineProps<{ document: DesignDocument; pageId: string }>();
const emit = defineEmits<{
  complete: [result: GeometryReviewResult];
  error: [result: { message: string }];
}>();

const viewports = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;
const MAX_ISSUES_PER_VIEWPORT = 20;
const MAX_TEXT_ELEMENTS = 500;
const MAX_TEXT_RUNS = 8_000;
const MAX_RECT_COMPARISONS = 100_000;
const viewport = ref<(typeof viewports)[number]>(viewports[0]);
const artboard = ref<HTMLElement | null>(null);
const rootNodeIds = computed(() => props.document.pages[props.pageId]?.rootNodeIds ?? []);
const noSelection: ReadonlySet<NodeId> = new Set();
let cancelled = false;
let finished = false;

function finish(result: GeometryReviewResult) {
  if (finished || cancelled) return;
  finished = true;
  emit('complete', result);
}

function fail(message: string) {
  if (finished || cancelled) return;
  finished = true;
  emit('error', { message });
}

type TextBox = { nodeId: string; bounds: DOMRect; rects: DOMRect[] };

/** Shrinks a Range rect vertically to one line box around its center when the font extents exceed the line height. */
function lineBox(rect: DOMRect, lineHeight: number): DOMRect {
  if (!Number.isFinite(lineHeight) || lineHeight <= 0 || rect.height <= lineHeight) return rect;
  return new DOMRect(rect.left, rect.top + (rect.height - lineHeight) / 2, rect.width, lineHeight);
}

function overlaps(a: DOMRect, b: DOMRect) {
  return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
    && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
}

function inspect(width: number): GeometryIssue[] {
  const board = artboard.value;
  if (!board) throw new Error('The geometry review artboard was not mounted.');

  const boardRect = board.getBoundingClientRect();
  if (boardRect.width < width - 1 || board.clientWidth <= 0) {
    throw new Error('Browser layout measurements are unavailable for the geometry review.');
  }

  const textElements = board.querySelectorAll<HTMLElement>('[data-node-kind="text"]');
  if (textElements.length > MAX_TEXT_ELEMENTS) {
    throw new Error('The geometry review exceeded its bounded text-element limit; review is incomplete.');
  }

  const textBoxes: TextBox[] = [];
  const issues: GeometryIssue[] = [];
  const seen = new Set<string>();
  const report = (code: GeometryIssue['code'], nodeId?: string) => {
    const key = `${code}:${nodeId ?? ''}`;
    if (seen.has(key) || issues.length >= MAX_ISSUES_PER_VIEWPORT) return;
    seen.add(key);
    issues.push({ code, width, ...(nodeId ? { nodeId } : {}) });
  };
  let textRuns = 0;
  for (const element of textElements) {
    const nodeId = element.dataset.nodeId ?? element.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId;
    const text = element.querySelector<HTMLElement>('.canvas-node__text');
    const content = text?.firstChild;
    if (!nodeId || !text || !(content instanceof Text) || !content.data.trim()) continue;

    const box = element.getBoundingClientRect();
    const textBox = text.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(text);
    // Overlap compares line boxes, not font ascender/descender extents: a tight display line-height (below 1) makes
    // Range boxes of stacked text touch although the lines are laid out apart.
    const lineHeight = Number.parseFloat(getComputedStyle(text).lineHeight);
    const bounds = range.getBoundingClientRect();
    const rects: DOMRect[] = [];
    // Pre-wrap preserves hanging spaces at a line break. Their Range boxes can
    // extend beyond the text box without painting anything there.
    for (const match of content.data.matchAll(/\S+/gu)) {
      range.setStart(content, match.index);
      range.setEnd(content, match.index + match[0].length);
      const parts = range.getClientRects();
      textRuns += Math.max(1, parts.length);
      if (textRuns > MAX_TEXT_RUNS) {
        throw new Error('The geometry review exceeded its bounded text-measurement limit; review is incomplete.');
      }
      for (const rect of parts) {
        if (rect.width > 0 && rect.height > 0) rects.push(lineBox(rect, lineHeight));
      }
    }

    // Range's vertical extents include font ascender/descender metrics and can
    // exceed a deliberately tight line-height even when the line itself fits.
    // The rendered text span captures line layout vertically; Range stays useful
    // for horizontal painting bounds and collisions between separate text runs.
    if (textBox.top < box.top - 1 || textBox.bottom > box.bottom + 1
      || rects.some((rect) => rect.left < box.left - 1 || rect.right > box.right + 1)) {
      report('text-overflow', nodeId);
    }
    if (rects.some((rect) => rect.left < boardRect.left - 1 || rect.right > boardRect.right + 1)) {
      report('horizontal-overflow', nodeId);
    }
    textBoxes.push({ nodeId, bounds, rects });
  }

  let rectComparisons = 0;
  for (let first = 0; first < textBoxes.length; first += 1) {
    const a = textBoxes[first]!;
    for (let second = first + 1; second < textBoxes.length; second += 1) {
      const b = textBoxes[second]!;
      if (!overlaps(a.bounds, b.bounds)) continue;
      for (const aRect of a.rects) {
        for (const bRect of b.rects) {
          rectComparisons += 1;
          if (rectComparisons > MAX_RECT_COMPARISONS) {
            throw new Error('The geometry review exceeded its bounded overlap-check limit; review is incomplete.');
          }
          if (overlaps(aRect, bRect)) { report('text-overlap', b.nodeId); break; }
        }
        if (seen.has(`text-overlap:${b.nodeId}`)) break;
      }
    }
  }

  if (board.scrollWidth > board.clientWidth + 1) report('horizontal-overflow');
  return issues;
}

const IMAGE_SETTLE_MS = 2_000;
/** Photographs size layout only after they decode; wait (bounded) so every viewport is measured with real images. */
async function settleImages(): Promise<void> {
  await Promise.race([ensureImageBank(), new Promise<void>((done) => setTimeout(done, IMAGE_SETTLE_MS))]);
  await nextTick();
  const images = [...(artboard.value?.querySelectorAll<HTMLImageElement>('img') ?? [])].filter((image) => !image.complete);
  if (images.length === 0) return;
  await Promise.race([
    Promise.all(images.map((image) => new Promise<void>((done) => { image.addEventListener('load', () => done(), { once: true }); image.addEventListener('error', () => done(), { once: true }); }))),
    new Promise<void>((done) => setTimeout(done, IMAGE_SETTLE_MS)),
  ]);
}

onMounted(async () => {
  if (!props.document.pages[props.pageId]) {
    fail('The requested page does not exist in the reviewed document.');
    return;
  }

  if (pageNodeIds(props.document, props.pageId).size > 1000) {
    fail('The page exceeds the bounded geometry review node limit.');
    return;
  }

  const startedAt = new Date().toISOString();
  const started = performance.now();
  try {
    const results: GeometryReviewResult['viewports'] = [];
    for (const candidate of viewports) {
      viewport.value = candidate;
      await nextTick();
      await settleImages();
      // Reading layout forces the browser to resolve this one projection before moving on.
      results.push({ width: candidate.width, issues: inspect(candidate.width) });
    }
    // The readable message keeps the established precedence: first failing viewport, then overflow, overlap, artboard.
    const priority = ['text-overflow', 'text-overlap', 'horizontal-overflow'] as const;
    const failing = results.find((entry) => entry.issues.length > 0)?.issues;
    const issue = failing
      ? priority.map((code) => failing.find((item) => item.code === code)).find((item) => item !== undefined)
      : undefined;
    finish({ ...(issue ? { issue } : {}), startedAt, durationMs: Math.round(performance.now() - started), viewports: results });
  } catch (error) {
    fail(error instanceof Error ? error.message : 'The browser geometry review could not complete.');
  }
});

onBeforeUnmount(() => { cancelled = true; });
</script>

<template>
  <div
    class="geometry-review-host"
    aria-hidden="true"
    inert
  >
    <div
      ref="artboard"
      class="geometry-review-artboard"
      :style="{ width: `${viewport.width}px`, height: `${viewport.height}px` }"
      data-testid="canvas-geometry-probe"
    >
      <CanvasNode
        v-for="id in rootNodeIds"
        :key="id"
        :document="document"
        :node-id="id"
        :viewport-width="viewport.width"
        :selected-node-ids="noSelection"
        :parent-layout="null"
      />
    </div>
  </div>
</template>

<style scoped>
.geometry-review-artboard { container-type: inline-size; }
.geometry-review-host {
  position: fixed;
  left: -10000px;
  top: 0;
  z-index: -1;
  width: max-content;
  height: max-content;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
  contain: layout style;
}
</style>
