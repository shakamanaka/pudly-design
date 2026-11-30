<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { DesignDocument, NodeId, Operation } from '../../domain/types';
import { ReplayError, replaySteps } from '../../domain/replay';
import CanvasNode from './CanvasNode.vue';

const props = defineProps<{ baseDocument: DesignDocument; operations: Operation[]; pageId?: string }>();

const BASE_INTERVAL_MS = 350;
const speeds = [0.5, 1, 2, 4] as const;
const viewports = [375, 768, 1440] as const;
const noSelection: ReadonlySet<NodeId> = new Set();
function plain<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
const uid = Math.random().toString(36).slice(2, 8);

const scrubberId = `replay-scrub-${uid}`;
const speedId = `replay-speed-${uid}`;
const viewportId = `replay-viewport-${uid}`;

// Steps are computed once per (base, operations) pair. Index 0 is the base document,
// index i is the document after operation i - 1.
const replay = computed<{ documents: DesignDocument[]; error: string | null }>(() => {
  // Props may be Vue reactive proxies, which structuredClone rejects. Both inputs are plain JSON.
  const base = plain(props.baseDocument);
  const documents: DesignDocument[] = [base];
  try {
    for (const step of replaySteps(base, plain(props.operations))) documents.push(step.document);
    return { documents, error: null };
  } catch (error) {
    const message = error instanceof ReplayError
      ? `Replay is unavailable: operation ${error.index + 1} is invalid (${error.diagnostics[0]?.message ?? error.message}).`
      : 'Replay is unavailable for this run.';
    return { documents: [base], error: message };
  }
});

const total = computed(() => replay.value.documents.length - 1);
const step = ref(0);
const playing = ref(false);
const speed = ref<(typeof speeds)[number]>(1);
const width = ref<(typeof viewports)[number]>(1440);
const reducedMotion = ref(false);
const host = ref<HTMLElement | null>(null);
const artboard = ref<HTMLElement | null>(null);
const hostWidth = ref(0);
const artboardHeight = ref(0);

const document_ = computed(() => replay.value.documents[Math.min(step.value, total.value)]!);
const resolvedPageId = computed(() => props.pageId ?? replay.value.documents[0]!.pageOrder[0] ?? '');
const rootNodeIds = computed(() => document_.value.pages[resolvedPageId.value]?.rootNodeIds ?? []);
const scale = computed(() => (hostWidth.value > 0 ? Math.min(1, hostWidth.value / width.value) : 1));

const stepText = computed(() => {
  if (step.value === 0) return `Step 0 of ${total.value} · Start of the build`;
  const operation = props.operations[step.value - 1];
  if (operation === undefined) return `Step ${step.value} of ${total.value}`;
  const target = operation.type === 'node.create' ? operation.node.id : operation.nodeId;
  return `Step ${step.value} of ${total.value} · ${operation.type} “${target}”`;
});

function go(next: number) {
  step.value = Math.max(0, Math.min(total.value, next));
  if (step.value >= total.value) playing.value = false;
}
function togglePlay() {
  if (total.value === 0) return;
  if (!playing.value && step.value >= total.value) step.value = 0;
  playing.value = !playing.value;
}
function onScrub(event: Event) {
  playing.value = false;
  go(Number((event.target as HTMLInputElement).value));
}
function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  const tag = target.tagName;
  if (event.key === ' ') {
    if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'INPUT') return;
    event.preventDefault();
    togglePlay();
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (tag === 'SELECT' || (tag === 'INPUT' && (target as HTMLInputElement).type === 'range')) return;
    event.preventDefault();
    playing.value = false;
    go(step.value + (event.key === 'ArrowRight' ? 1 : -1));
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
function stopTimer() {
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
}
watch([playing, speed], () => {
  stopTimer();
  if (!playing.value) return;
  timer = setInterval(() => go(step.value + 1), BASE_INTERVAL_MS / speed.value);
});
watch(() => [props.baseDocument, props.operations], () => { playing.value = false; step.value = 0; });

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
  stopTimer();
  observer?.disconnect();
  motionQuery?.removeEventListener?.('change', onMotionChange);
});
</script>

<template>
  <section
    class="replay-player"
    :class="{ 'is-reduced-motion': reducedMotion }"
    :data-reduced-motion="reducedMotion"
    aria-label="Build replay"
    tabindex="0"
    @keydown="onKeydown"
  >
    <p class="replay-player__label">
      Model's authoring order · simulated timing
    </p>
    <p
      v-if="replay.error"
      class="replay-player__error"
      role="alert"
    >
      {{ replay.error }}
    </p>
    <div class="replay-player__controls">
      <button
        type="button"
        :disabled="step === 0"
        aria-label="Step back"
        @click="playing = false; go(step - 1)"
      >
        ◀
      </button>
      <button
        type="button"
        :disabled="total === 0"
        :aria-label="playing ? 'Pause replay' : 'Play replay'"
        :aria-pressed="playing"
        @click="togglePlay"
      >
        {{ playing ? 'Pause' : 'Play' }}
      </button>
      <button
        type="button"
        :disabled="step >= total"
        aria-label="Step forward"
        @click="playing = false; go(step + 1)"
      >
        ▶
      </button>
      <label
        class="replay-player__field"
        :for="speedId"
      >
        Speed
        <select
          :id="speedId"
          v-model.number="speed"
        >
          <option
            v-for="option in speeds"
            :key="option"
            :value="option"
          >{{ option }}×</option>
        </select>
      </label>
      <label
        class="replay-player__field"
        :for="viewportId"
      >
        Viewport
        <select
          :id="viewportId"
          v-model.number="width"
        >
          <option
            v-for="option in viewports"
            :key="option"
            :value="option"
          >{{ option }} px</option>
        </select>
      </label>
    </div>
    <label
      class="replay-player__scrub"
      :for="scrubberId"
    >
      <span class="replay-player__sr">Replay position</span>
      <input
        :id="scrubberId"
        type="range"
        min="0"
        :max="total"
        step="1"
        :value="step"
        :aria-valuetext="stepText"
        @input="onScrub"
      >
    </label>
    <p
      class="replay-player__step"
      data-testid="replay-step"
      aria-live="polite"
    >
      {{ stepText }}
    </p>
    <div
      ref="host"
      class="replay-player__host"
      :style="{ height: `${Math.ceil(artboardHeight * scale)}px` }"
    >
      <div
        ref="artboard"
        class="replay-player__artboard"
        data-testid="replay-artboard"
        inert
        :style="{ width: `${width}px`, transform: `scale(${scale})` }"
      >
        <CanvasNode
          v-for="id in rootNodeIds"
          :key="id"
          :document="document_"
          :node-id="id"
          :viewport-width="width"
          :selected-node-ids="noSelection"
          :parent-layout="null"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.replay-player { display: grid; gap: 10px; max-width: 100%; min-width: 0; color: var(--text); }
.replay-player__label { margin: 0; color: var(--chrome-muted); font-size: 12px; }
.replay-player__error { margin: 0; color: #ff8a8a; font-size: 13px; }
.replay-player__controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.replay-player__controls button { min-height: 32px; padding: 0 12px; border: 1px solid var(--chrome-border); border-radius: 6px; background: var(--chrome-raised); cursor: pointer; }
.replay-player__controls button:disabled { opacity: 0.5; cursor: default; }
.replay-player__field { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--chrome-muted); }
.replay-player__field select { min-height: 32px; border: 1px solid var(--chrome-border); border-radius: 6px; background: var(--chrome-raised); color: var(--text); }
.replay-player__scrub { display: block; }
.replay-player__scrub input { width: 100%; accent-color: var(--accent); }
.replay-player__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.replay-player__step { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
.replay-player__host { position: relative; width: 100%; overflow: hidden; border: 1px solid var(--chrome-border); border-radius: 6px; background: #fff; }
.replay-player__artboard { container-type: inline-size; position: absolute; top: 0; left: 0; transform-origin: top left; background: #fff; }
</style>
