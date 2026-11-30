<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { DesignDocument, NodeId, Operation, OperationBatch } from '../../domain/types';
import { applyOperationStep } from '../../domain/operations';
import { validateDocument } from '../../domain/document';
import CanvasNode from './CanvasNode.vue';

const props = withDefaults(defineProps<{
  baseDocument: DesignDocument;
  operations: Operation[];
  pageId?: string | undefined;
  viewportWidth?: number;
  reset?: number;
}>(), { pageId: undefined, viewportWidth: 1440, reset: 0 });

const ANNOUNCE_INTERVAL_MS = 2000;
const HIGHLIGHT_MS = 900;
const noSelection: ReadonlySet<NodeId> = new Set();
// Props may be Vue reactive proxies, which structuredClone rejects. All inputs are plain JSON.
function plain<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }

// Incremental state. `working` is mutated by applyOperationStep; `lastGood` is the last validated
// state and is what renders. A failing step restores `working` from `lastGood`.
let working: DesignDocument | null = null;
let lastGood: DesignDocument | null = null;
let processed = 0;
const shown = shallowRef<DesignDocument | null>(null);
const skipped = ref(0);
const received = ref(0);
const baseError = ref<string | null>(null);

function restart() {
  processed = 0;
  skipped.value = 0;
  received.value = 0;
  baseError.value = null;
  const base = plain(props.baseDocument);
  const check = validateDocument(base);
  if (!check.ok) {
    working = lastGood = null;
    shown.value = null;
    baseError.value = 'Live draft is unavailable: the base document is invalid.';
    return;
  }
  working = structuredClone(check.value);
  lastGood = structuredClone(check.value);
  shown.value = lastGood;
}

/** Applies operations[processed..] and returns ids of nodes newly created by accepted steps. */
function advance(): NodeId[] {
  const created: NodeId[] = [];
  const operations = props.operations;
  received.value = operations.length;
  if (working === null || lastGood === null) { processed = operations.length; return created; }
  let changed = false;
  while (processed < operations.length) {
    const index = processed;
    processed += 1;
    let operation: Operation;
    try { operation = plain(operations[index]!); } catch { skipped.value += 1; continue; }
    const batch: OperationBatch = {
      id: 'live-draft', documentId: working.id, expectedRevision: working.revision,
      source: 'system', capabilitySet: [], operations: [operation],
    };
    let ok: boolean;
    try {
      ok = applyOperationStep(working, operation, 0, batch).diagnostic === undefined && validateDocument(working).ok;
    } catch { ok = false; }
    if (ok) {
      lastGood = structuredClone(working);
      changed = true;
      if (operation.type === 'node.create') created.push(operation.node.id);
    } else {
      working = structuredClone(lastGood);
      skipped.value += 1;
    }
  }
  if (changed) shown.value = lastGood;
  return created;
}

const reducedMotion = ref(false);
const host = ref<HTMLElement | null>(null);
const artboard = ref<HTMLElement | null>(null);
const hostWidth = ref(0);
const artboardHeight = ref(0);
const announcement = ref('');

const resolvedPageId = computed(() => props.pageId ?? shown.value?.pageOrder[0] ?? '');
const rootNodeIds = computed(() => shown.value?.pages[resolvedPageId.value]?.rootNodeIds ?? []);
const scale = computed(() => (hostWidth.value > 0 ? Math.min(1, hostWidth.value / props.viewportWidth) : 1));
const label = computed(() => `Live draft · not validated · ${received.value} operation${received.value === 1 ? '' : 's'}${skipped.value > 0 ? ` · ${skipped.value} skipped` : ''}`);

// Polite announcements are throttled: at most one per interval, trailing edge.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
let lastAnnounce = 0;
function scheduleAnnounce() {
  if (announceTimer !== undefined) return;
  const wait = Math.max(0, lastAnnounce + ANNOUNCE_INTERVAL_MS - Date.now());
  announceTimer = setTimeout(() => {
    announceTimer = undefined;
    lastAnnounce = Date.now();
    announcement.value = label.value;
  }, wait);
}

const highlightTimers = new Set<ReturnType<typeof setTimeout>>();
async function highlight(ids: NodeId[]) {
  if (reducedMotion.value || ids.length === 0) return;
  await nextTick();
  const wanted = new Set(ids);
  const elements = [...(artboard.value?.querySelectorAll<HTMLElement>('[data-node-id]') ?? [])].filter((el) => wanted.has(el.dataset.nodeId ?? ''));
  for (const el of elements) el.classList.add('live-new');
  const timer = setTimeout(() => {
    highlightTimers.delete(timer);
    for (const el of elements) el.classList.remove('live-new');
  }, HIGHLIGHT_MS);
  highlightTimers.add(timer);
}

function onOperationsChanged() {
  if (props.operations.length < processed) restart();
  const created = advance();
  scheduleAnnounce();
  void highlight(created);
}

restart();
advance();
announcement.value = label.value;
lastAnnounce = Date.now();

watch(() => [props.operations, props.operations.length] as const, onOperationsChanged);
watch(() => [props.reset, props.baseDocument] as const, () => {
  restart();
  advance();
  announcement.value = label.value;
});

let observer: ResizeObserver | undefined;
let motionQuery: MediaQueryList | undefined;
const onMotionChange = (event: MediaQueryListEvent) => { reducedMotion.value = event.matches; };
function measure() {
  hostWidth.value = host.value?.clientWidth ?? 0;
  artboardHeight.value = artboard.value?.offsetHeight ?? 0;
}
onMounted(() => {
  if (typeof window.matchMedia === 'function') {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion.value = motionQuery.matches;
    motionQuery.addEventListener?.('change', onMotionChange);
  }
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    if (host.value) observer.observe(host.value);
    if (artboard.value) observer.observe(artboard.value);
  }
});
onBeforeUnmount(() => {
  if (announceTimer !== undefined) clearTimeout(announceTimer);
  for (const timer of highlightTimers) clearTimeout(timer);
  observer?.disconnect();
  motionQuery?.removeEventListener?.('change', onMotionChange);
});
</script>

<template>
  <section
    class="live-build"
    :class="{ 'is-reduced-motion': reducedMotion }"
    :data-reduced-motion="reducedMotion"
    aria-label="Live draft"
  >
    <p
      class="live-build__label"
      data-testid="live-label"
    >
      {{ label }}
    </p>
    <p
      class="live-build__sr"
      data-testid="live-announce"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
    <p
      v-if="baseError"
      class="live-build__error"
      role="alert"
    >
      {{ baseError }}
    </p>
    <div
      ref="host"
      class="live-build__host"
      :style="{ height: `${Math.ceil(artboardHeight * scale)}px` }"
    >
      <div
        ref="artboard"
        class="live-build__artboard"
        data-testid="live-artboard"
        inert
        :style="{ width: `${viewportWidth}px`, transform: `scale(${scale})` }"
      >
        <template v-if="shown">
          <CanvasNode
            v-for="id in rootNodeIds"
            :key="id"
            :document="shown"
            :node-id="id"
            :viewport-width="viewportWidth"
            :selected-node-ids="noSelection"
            :parent-layout="null"
          />
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.live-build { display: grid; gap: 8px; max-width: 100%; min-width: 0; color: var(--text); }
.live-build__label { margin: 0; color: var(--chrome-muted); font-size: 12px; }
.live-build__error { margin: 0; color: #ff8a8a; font-size: 13px; }
.live-build__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; margin: 0; }
.live-build__host { position: relative; width: 100%; overflow: hidden; border: 1px solid var(--chrome-border); border-radius: 6px; background: #fff; }
.live-build__artboard { container-type: inline-size; position: absolute; top: 0; left: 0; transform-origin: top left; background: #fff; }
.live-build:not(.is-reduced-motion) :deep(.live-new) { animation: live-new-fade 0.9s ease-out; }
@keyframes live-new-fade {
  from { outline: 2px solid var(--accent, #6d5efc); outline-offset: 2px; }
  to { outline: 2px solid transparent; outline-offset: 2px; }
}
@media (prefers-reduced-motion: reduce) {
  .live-build :deep(.live-new) { animation: none; }
}
</style>
