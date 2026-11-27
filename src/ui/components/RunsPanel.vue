<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import type { AgentRunRecord, DesignDocument } from '../../domain/types';
import { LocalApiError, localApi, type ReplayResponse } from '../services/local-api';
import {
  UNAVAILABLE, formatCost, formatCount, formatDateTime, formatDuration, reportedCost, runDurationMs, runOutcomeLabel, summedTokens,
} from '../run-format';
import BuildReplayPlayer from './BuildReplayPlayer.vue';
import RunTimeline from './RunTimeline.vue';

const props = defineProps<{ document: DesignDocument | null }>();

const dialog = ref<HTMLDialogElement | null>(null);
const replayDialog = ref<HTMLDialogElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const open = ref(false);
const loading = ref(false);
const error = ref('');
const runs = ref<AgentRunRecord[]>([]);
const selectedId = ref<string | null>(null);
const replay = ref<ReplayResponse | null>(null);
const replayLoading = ref(false);
const replayError = ref('');
let loadEpoch = 0;

const selected = computed(() => runs.value.find((run) => run.id === selectedId.value) ?? null);

const providerLabel = (run: AgentRunRecord) => {
  const selection = run.providerSelection;
  return selection ? `${selection.providerId} · ${selection.modelId} · ${selection.effort}` : 'Provider not recorded';
};
const tokenLabel = (run: AgentRunRecord) => {
  const total = summedTokens(run.attempts);
  return total ? `in ${formatCount(total.input)} / out ${formatCount(total.output)}` : `Tokens ${UNAVAILABLE}`;
};

async function load() {
  const epoch = ++loadEpoch;
  loading.value = true;
  error.value = '';
  try {
    const { runs: all } = await localApi.listRuns();
    if (epoch !== loadEpoch) return;
    const documentId = props.document?.id;
    runs.value = all
      .filter((run) => run.documentId === documentId)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    if (!runs.value.some((run) => run.id === selectedId.value)) selectedId.value = runs.value[0]?.id ?? null;
  } catch (cause) {
    if (epoch !== loadEpoch) return;
    error.value = cause instanceof Error ? cause.message : 'Runs could not be loaded.';
  } finally {
    if (epoch === loadEpoch) loading.value = false;
  }
}

async function openPanel() {
  open.value = true;
  await nextTick();
  const element = dialog.value;
  if (element && !element.open) {
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
  }
  closeButton.value?.focus();
  await load();
}

function closePanel() {
  const element = dialog.value;
  if (element?.open) {
    if (typeof element.close === 'function') element.close();
    else element.removeAttribute('open');
  }
  onPanelClosed();
}

function onPanelClosed() {
  loadEpoch += 1;
  open.value = false;
  replay.value = null;
  replayError.value = '';
}

function select(id: string) {
  selectedId.value = id;
  replayError.value = '';
}

async function startReplay(run: AgentRunRecord) {
  replayLoading.value = true;
  replayError.value = '';
  try {
    const response = await localApi.getReplay(run.id);
    replay.value = response;
    await nextTick();
    const element = replayDialog.value;
    if (element && !element.open) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.setAttribute('open', '');
    }
  } catch (cause) {
    replayError.value = cause instanceof LocalApiError && cause.status === 409
      ? cause.message
      : cause instanceof Error ? cause.message : 'The replay could not be loaded.';
  } finally {
    replayLoading.value = false;
  }
}

function closeReplay() {
  const element = replayDialog.value;
  if (element?.open) {
    if (typeof element.close === 'function') element.close();
    else element.removeAttribute('open');
  }
  replay.value = null;
}

function backdropClose(event: MouseEvent, close: () => void) {
  if (event.target === event.currentTarget) close();
}

defineExpose({ openPanel });
</script>

<template>
  <button
    type="button"
    class="runs-trigger"
    aria-haspopup="dialog"
    data-testid="runs-open"
    :disabled="!document"
    @click="openPanel"
  >
    Runs
  </button>

  <dialog
    ref="dialog"
    class="runs-dialog"
    aria-labelledby="runs-title"
    data-testid="runs-panel"
    @close="onPanelClosed"
    @click="backdropClose($event, closePanel)"
  >
    <div
      v-if="open"
      class="runs-shell"
    >
      <header class="runs-head">
        <h2 id="runs-title">
          Runs
        </h2>
        <div class="runs-head__actions">
          <button
            type="button"
            class="btn"
            :disabled="loading"
            @click="load"
          >
            Refresh
          </button>
          <button
            ref="closeButton"
            type="button"
            class="btn"
            @click="closePanel"
          >
            Close
          </button>
        </div>
      </header>

      <p
        v-if="error"
        role="alert"
        class="runs-error"
      >
        {{ error }}
      </p>
      <p
        v-else-if="loading && runs.length === 0"
        role="status"
        class="runs-empty"
      >
        Loading runs…
      </p>
      <p
        v-else-if="runs.length === 0"
        class="runs-empty"
      >
        No runs for this project yet.
      </p>

      <div
        v-if="runs.length"
        class="runs-body"
      >
        <nav
          class="runs-list"
          aria-label="Runs for this project, newest first"
        >
          <ul>
            <li
              v-for="run in runs"
              :key="run.id"
            >
              <button
                type="button"
                class="run-row"
                :aria-pressed="run.id === selectedId"
                :data-testid="`run-row-${run.id}`"
                @click="select(run.id)"
              >
                <span class="run-row__top">
                  <strong>{{ providerLabel(run) }}</strong>
                  <span :class="['pill', run.state === 'FAILED' && run.committedRevision !== undefined ? 'state-saved-issues' : `state-${run.state.toLowerCase()}`]">{{ runOutcomeLabel(run) }}</span>
                </span>
                <span class="run-row__meta">{{ formatDateTime(run.startedAt) }} · {{ run.finishedAt ? formatDuration(runDurationMs(run)) : 'In progress' }}</span>
                <span class="run-row__meta">{{ tokenLabel(run) }}<span v-if="reportedCost(run.attempts) !== undefined"> · {{ formatCost(reportedCost(run.attempts)!) }} <small>reported by provider</small></span></span>
                <span class="run-row__request">{{ run.userRequest }}</span>
              </button>
            </li>
          </ul>
        </nav>

        <section
          v-if="selected"
          class="runs-detail"
          aria-label="Run details"
          :aria-busy="replayLoading"
        >
          <header class="runs-detail__head">
            <div>
              <h3>{{ providerLabel(selected) }}</h3>
              <p class="muted">
                {{ runOutcomeLabel(selected) }} · base revision {{ selected.baseRevision }}{{ selected.committedRevision !== undefined ? ` · committed revision ${selected.committedRevision}` : '' }}
              </p>
            </div>
            <button
              type="button"
              class="btn btn--primary"
              data-testid="replay-open"
              :disabled="replayLoading || selected.committedRevision === undefined"
              :title="selected.committedRevision === undefined ? 'This run committed nothing, so there is nothing to replay.' : undefined"
              @click="startReplay(selected)"
            >
              {{ replayLoading ? 'Loading replay…' : 'Replay build' }}
            </button>
          </header>
          <p
            v-if="selected.committedRevision === undefined"
            class="muted"
          >
            This run committed nothing, so there is nothing to replay.
          </p>
          <p
            v-if="replayError"
            role="alert"
            class="runs-error"
            data-testid="replay-error"
          >
            {{ replayError }}
          </p>
          <p class="request-text">
            {{ selected.userRequest }}
          </p>
          <RunTimeline
            :key="selected.id"
            :run="selected"
            :document="document"
          />
        </section>
      </div>
    </div>
  </dialog>

  <dialog
    ref="replayDialog"
    class="runs-dialog replay-dialog"
    aria-label="Build replay"
    data-testid="replay-dialog"
    @close="replay = null"
    @click="backdropClose($event, closeReplay)"
  >
    <div
      v-if="replay"
      class="runs-shell"
    >
      <header class="runs-head">
        <h2>Build replay</h2>
        <button
          type="button"
          class="btn"
          @click="closeReplay"
        >
          Close replay
        </button>
      </header>
      <p class="muted">
        Ends at committed revision {{ replay.committedRevision }}.
      </p>
      <BuildReplayPlayer
        :base-document="replay.baseDocument"
        :operations="replay.operations"
      />
    </div>
  </dialog>
</template>

<style scoped>
.runs-trigger { border: 1px solid #373943; background: #23252d; padding: 5px 9px; border-radius: 5px; color: #d4d6de; font-size: 11px; cursor: pointer; }
.runs-trigger:hover:not(:disabled) { background: #2d2f38; color: #fff; }
.runs-trigger:disabled { opacity: .5; cursor: not-allowed; }
.runs-dialog { width: min(1100px, calc(100vw - 24px)); max-width: calc(100vw - 24px); max-height: calc(100dvh - 24px); padding: 0; overflow: hidden; border: 1px solid #41434e; border-radius: 10px; color: #e3e4e9; background: #1b1d24; box-shadow: 0 20px 60px rgb(0 0 0 / 55%); }
.runs-dialog:not([open]) { display: none; }
.runs-dialog::backdrop { background: rgb(8 9 12 / 68%); }
.runs-shell { display: flex; flex-direction: column; gap: 10px; max-height: calc(100dvh - 26px); padding: 14px; overflow: auto; }
.runs-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.runs-head h2 { margin: 0; font-size: 15px; }
.runs-head__actions { display: flex; gap: 6px; }
.btn { padding: 6px 10px; border: 1px solid #4b4d5c; border-radius: 5px; color: #dedfe8; background: #2a2c36; font-size: 11px; cursor: pointer; }
.btn:hover:not(:disabled) { background: #363846; }
.btn:disabled { opacity: .5; cursor: not-allowed; }
.btn--primary { border-color: #5554a6; background: #39385f; color: #e3e1ff; }
.runs-body { display: grid; grid-template-columns: minmax(220px, 300px) minmax(0, 1fr); gap: 14px; min-height: 0; align-items: start; }
.runs-list ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; max-height: calc(100dvh - 150px); overflow: auto; }
.run-row { display: grid; width: 100%; gap: 3px; padding: 9px 10px; border: 1px solid #373943; border-radius: 7px; color: inherit; background: #20222a; text-align: left; cursor: pointer; font-size: 11px; }
.run-row:hover { background: #272a33; }
.run-row[aria-pressed='true'] { border-color: #7271d6; background: #2a2a45; }
.run-row__top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.run-row__top strong { min-width: 0; overflow-wrap: anywhere; font-size: 11px; }
.run-row__meta { color: #a4a8b4; font-size: 10px; overflow-wrap: anywhere; }
.run-row__request { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; color: #c0c3cd; font-size: 11px; overflow-wrap: anywhere; }
.pill { display: inline-block; padding: 1px 7px; border: 1px solid #4b4d5a; border-radius: 999px; color: #d4d6de; background: #292b34; font-size: 10px; }
.state-succeeded { color: #8fe0b5; border-color: #3d6f55; }
.state-failed, .state-rolled_back { color: #ffb4b4; border-color: #7a4950; }
.state-saved-issues { color: #f3d28b; border-color: #7a6a3d; }
.runs-detail { display: grid; gap: 10px; min-width: 0; }
.runs-detail__head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; }
.runs-detail h3 { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
.muted { margin: 2px 0 0; color: #a0a4b0; font-size: 11px; line-height: 1.5; }
.request-text { margin: 0; padding: 8px 10px; border-left: 2px solid #5554a6; color: #c8cad3; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.runs-error { margin: 0; padding: 8px 10px; border: 1px solid #654047; border-radius: 6px; color: #ffc1c1; background: #3b252b; font-size: 12px; }
.runs-empty { margin: 0; padding: 18px 4px; color: #a2a6b1; font-size: 12px; }
.replay-dialog { width: min(1180px, calc(100vw - 24px)); }
@media (max-width: 760px) {
  .runs-body { grid-template-columns: minmax(0, 1fr); }
  .runs-list ul { max-height: 220px; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
</style>
