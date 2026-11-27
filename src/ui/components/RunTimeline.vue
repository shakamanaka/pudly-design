<script setup lang="ts">
import { reactive } from 'vue';
import type { AgentRunRecord, DesignDocument, Diagnostic, RunAttempt, RunAttemptOutcome } from '../../domain/types';
import { LocalApiError, localApi } from '../services/local-api';
import {
  UNAVAILABLE, runDurationMs, formatCost, formatCount, formatDateTime, formatDuration, phaseDurations, stateLabel, cleanRetryMessage,
} from '../run-format';

const props = defineProps<{ run: AgentRunRecord; document: DesignDocument | null }>();

const kindLabels: Record<RunAttempt['kind'], string> = { initial: 'Initial generation', 'composition-repair': 'Composition repair' };
const outcomeLabels: Record<RunAttemptOutcome, string> = {
  committed: 'Committed', 'repair-requested': 'Repair requested', rejected: 'Rejected', failed: 'Failed', cancelled: 'Cancelled',
};
const issueLabels = {
  'text-overlap': 'Text layers overlap',
  'text-overflow': 'Text extends beyond its box',
  'horizontal-overflow': 'Content extends beyond the artboard',
} as const;

type PromptState = { status: 'idle' | 'loading' | 'ready' | 'error'; text?: string; message?: string };
const prompts = reactive<Record<number, PromptState>>({});

function phasesFor(attempt: RunAttempt) {
  if (attempt.phases.length > 0) return phaseDurations(attempt);
  // Older records may only carry the run-level timeline.
  const entries = (props.run.timeline ?? []).filter((entry) => entry.attemptIndex === attempt.index);
  return phaseDurations({ phases: entries.map(({ state, at }) => ({ state, at })), ...(attempt.finishedAt ? { finishedAt: attempt.finishedAt } : {}) });
}

function usageRows(attempt: RunAttempt) {
  const usage = attempt.telemetry?.usage;
  return [
    ['Input', usage?.inputTokens],
    ['Cache read', usage?.cachedInputTokens],
    ['Cache write', usage?.cacheWriteInputTokens],
    ['Output', usage?.outputTokens],
    ['Reasoning', usage?.reasoningOutputTokens],
  ] as const;
}

function hasPromptText(attempt: RunAttempt) {
  return attempt.prompt?.retained === true;
}

async function loadPrompt(attempt: RunAttempt) {
  const state = prompts[attempt.index];
  if (state?.status === 'loading' || state?.status === 'ready') return;
  prompts[attempt.index] = { status: 'loading' };
  try {
    prompts[attempt.index] = { status: 'ready', text: await localApi.getAttemptPrompt(props.run.id, attempt.index) };
  } catch (error) {
    const message = error instanceof LocalApiError && error.status === 404
      ? 'The prompt for this attempt is no longer available.'
      : error instanceof Error ? error.message : 'The prompt could not be loaded.';
    prompts[attempt.index] = { status: 'error', message };
  }
}

const layerName = (nodeId: string | undefined) => (nodeId ? props.document?.nodes[nodeId]?.name ?? nodeId : undefined);
const shortHash = (sha: string) => sha.slice(0, 12);
const outcomeClass = (outcome: RunAttemptOutcome | undefined) => `outcome-${outcome ?? 'unknown'}`;
const severityLabel = (diagnostic: Diagnostic) => (diagnostic.severity === 'error' ? 'Error' : diagnostic.severity === 'warning' ? 'Warning' : 'Info');
const reviewOutcome = { passed: 'Passed', failed: 'Failed', error: 'Could not complete' } as const;
</script>

<template>
  <div class="run-timeline">
    <p
      v-if="!run.attempts || run.attempts.length === 0"
      class="run-timeline__legacy"
      data-testid="attempts-unavailable"
    >
      Attempt details unavailable for this run.
    </p>

    <ol
      v-else
      class="attempt-list"
      aria-label="Provider attempts"
    >
      <li
        v-for="attempt in run.attempts"
        :key="attempt.index"
        class="attempt-card"
        :data-testid="`attempt-${attempt.index}`"
      >
        <article :aria-labelledby="`attempt-title-${run.id}-${attempt.index}`">
          <header class="attempt-card__head">
            <h4 :id="`attempt-title-${run.id}-${attempt.index}`">
              Attempt {{ attempt.index + 1 }} · {{ kindLabels[attempt.kind] }}
            </h4>
            <span :class="['pill', outcomeClass(attempt.outcome)]">{{ attempt.outcome ? outcomeLabels[attempt.outcome] : 'In progress' }}</span>
          </header>

          <dl class="kv">
            <div><dt>Started</dt><dd>{{ formatDateTime(attempt.startedAt) }}</dd></div>
            <div><dt>Duration</dt><dd>{{ formatDuration(runDurationMs(attempt)) }}</dd></div>
            <div v-if="attempt.telemetry?.providerDurationMs !== undefined">
              <dt>Provider time</dt><dd>{{ formatDuration(attempt.telemetry.providerDurationMs) }}</dd>
            </div>
            <div v-if="attempt.telemetry?.wallClockMs !== undefined">
              <dt>Wall clock</dt><dd>{{ formatDuration(attempt.telemetry.wallClockMs) }}</dd>
            </div>
            <div><dt>Operations proposed</dt><dd>{{ formatCount(attempt.proposedOperationCount) }}<small v-if="attempt.draftOmitted"> · draft not kept (size limit)</small></dd></div>
          </dl>

          <section
            v-if="attempt.responseSummary"
            aria-label="Model reply summary"
          >
            <h5>Model summary</h5>
            <p class="response-summary">
              {{ attempt.responseSummary }}
            </p>
          </section>

          <section aria-label="Phase timings">
            <h5>Phases</h5>
            <ul
              v-if="phasesFor(attempt).length"
              class="phase-list"
            >
              <li
                v-for="(phase, position) in phasesFor(attempt)"
                :key="`${phase.state}-${position}`"
              >
                <span>{{ stateLabel(phase.state) }}</span><span class="mono">{{ formatDuration(phase.ms) }}</span>
              </li>
            </ul>
            <p
              v-else
              class="muted"
            >
              No phase timings were recorded.
            </p>
          </section>

          <section aria-label="Tokens and cost">
            <h5>Tokens</h5>
            <dl class="kv kv--tokens">
              <div
                v-for="[label, value] in usageRows(attempt)"
                :key="label"
              >
                <dt>{{ label }}</dt><dd class="mono">
                  {{ formatCount(value) }}
                </dd>
              </div>
              <div>
                <dt>Cost</dt>
                <dd v-if="attempt.telemetry?.costUsd !== undefined">
                  <span class="mono">{{ formatCost(attempt.telemetry.costUsd) }}</span> <small>reported by provider</small>
                </dd>
                <dd v-else>
                  {{ UNAVAILABLE }}
                </dd>
              </div>
            </dl>
            <p class="format-retries">
              Format retries:
              <strong v-if="attempt.telemetry?.formatRetries">{{ attempt.telemetry.formatRetries.count }}</strong>
              <strong v-else>{{ UNAVAILABLE }}</strong>
            </p>
            <ul
              v-if="attempt.telemetry?.formatRetries?.messages.length"
              class="retry-messages"
            >
              <li
                v-for="(message, position) in attempt.telemetry.formatRetries.messages"
                :key="position"
                :title="message"
              >
                {{ cleanRetryMessage(message) }}
              </li>
            </ul>
          </section>

          <section
            class="flagged"
            aria-label="Flagged"
          >
            <h5>Flagged</h5>
            <template v-if="attempt.trigger.length || attempt.findings.length">
              <div v-if="attempt.trigger.length">
                <p class="flag-group">
                  Triggered this attempt
                </p>
                <ul class="diagnostics">
                  <li
                    v-for="(item, position) in attempt.trigger"
                    :key="`t${position}`"
                  >
                    <span :class="['sev', `sev-${item.severity}`]">{{ severityLabel(item) }}</span>
                    <code>{{ item.code }}</code> {{ item.message }}
                  </li>
                </ul>
              </div>
              <div v-if="attempt.findings.length">
                <p class="flag-group">
                  Found in this attempt’s output
                </p>
                <ul class="diagnostics">
                  <li
                    v-for="(item, position) in attempt.findings"
                    :key="`f${position}`"
                  >
                    <span :class="['sev', `sev-${item.severity}`]">{{ severityLabel(item) }}</span>
                    <code>{{ item.code }}</code> {{ item.message }}
                  </li>
                </ul>
              </div>
            </template>
            <p
              v-else
              class="muted"
            >
              Nothing was flagged.
            </p>
          </section>

          <section aria-label="Prompt">
            <h5>Prompt</h5>
            <p
              v-if="attempt.prompt"
              class="muted mono"
            >
              {{ formatCount(attempt.prompt.bytes) }} bytes · sha256 {{ shortHash(attempt.prompt.sha256) }}
            </p>
            <p
              v-if="!attempt.prompt"
              class="muted"
            >
              No prompt was recorded for this attempt.
            </p>
            <p
              v-else-if="!attempt.prompt.retained"
              class="muted"
            >
              The prompt was not retained. It was larger than the storage limit, could not be saved, or was pruned with older runs.
            </p>

            <template v-if="attempt.index > 0 && attempt.promptDelta !== undefined">
              <p class="flag-group">
                Added to the prompt
              </p>
              <pre
                class="prompt-text"
                tabindex="0"
                :aria-label="`Text added to the prompt for attempt ${attempt.index + 1}`"
              >{{ attempt.promptDelta }}</pre>
            </template>

            <template v-if="hasPromptText(attempt)">
              <button
                v-if="!prompts[attempt.index] || prompts[attempt.index]!.status === 'idle'"
                type="button"
                class="btn"
                :data-testid="`show-prompt-${attempt.index}`"
                @click="loadPrompt(attempt)"
              >
                {{ attempt.index === 0 ? 'Show prompt' : 'Show full prompt' }}
              </button>
              <p
                v-else-if="prompts[attempt.index]!.status === 'loading'"
                role="status"
                class="muted"
              >
                Loading prompt…
              </p>
              <p
                v-else-if="prompts[attempt.index]!.status === 'error'"
                role="alert"
                class="error-text"
              >
                {{ prompts[attempt.index]!.message }}
              </p>
              <pre
                v-else
                class="prompt-text"
                tabindex="0"
                :aria-label="`Full prompt for attempt ${attempt.index + 1}`"
                :data-testid="`prompt-text-${attempt.index}`"
              >{{ prompts[attempt.index]!.text }}</pre>
            </template>
          </section>
        </article>
      </li>
    </ol>

    <section
      v-if="run.renderReview"
      class="attempt-card review-card"
      aria-labelledby="render-review-title"
      data-testid="render-review"
    >
      <header class="attempt-card__head">
        <h4 id="render-review-title">
          Browser layout review
        </h4>
        <span :class="['pill', `review-${run.renderReview.outcome}`]">{{ reviewOutcome[run.renderReview.outcome] }}</span>
      </header>
      <p class="muted">
        {{ formatDateTime(run.renderReview.startedAt) }} · {{ formatDuration(run.renderReview.durationMs) }}
      </p>
      <p
        v-if="run.renderReview.message"
        class="review-message"
      >
        {{ run.renderReview.message }}
      </p>
      <ul
        v-if="run.renderReview.viewports.length"
        class="viewport-list"
      >
        <li
          v-for="viewport in run.renderReview.viewports"
          :key="viewport.width"
        >
          <p>
            <strong>{{ viewport.width }} px</strong>
            <span :class="['pill', viewport.issues.length ? 'review-failed' : 'review-passed']">{{ viewport.issues.length ? `Fail · ${viewport.issues.length} ${viewport.issues.length === 1 ? 'issue' : 'issues'}` : 'Pass' }}</span>
          </p>
          <ul
            v-if="viewport.issues.length"
            class="diagnostics"
          >
            <li
              v-for="(issue, position) in viewport.issues"
              :key="position"
            >
              <code>{{ issue.code }}</code> {{ issueLabels[issue.code] }} at {{ issue.width }} px<template v-if="issue.nodeId">
                · layer “{{ layerName(issue.nodeId) }}”
              </template>
            </li>
          </ul>
        </li>
      </ul>
      <p
        v-else
        class="muted"
      >
        No viewport results were recorded.
      </p>
    </section>
  </div>
</template>

<style scoped>
.run-timeline { display: grid; gap: 12px; min-width: 0; }
.attempt-list { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
.attempt-card { min-width: 0; padding: 12px; border: 1px solid #373943; border-radius: 8px; background: #1e2027; }
.attempt-card article { display: grid; gap: 10px; }
.attempt-card__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
h4 { margin: 0; font-size: 13px; font-weight: 650; color: #ececf2; overflow-wrap: anywhere; }
h5 { margin: 0 0 5px; color: #b8bbc4; font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.kv { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 6px 12px; margin: 0; font-size: 11px; }
.kv > div { min-width: 0; }
.kv dt { color: #959aa7; font-size: 10px; }
.kv dd { margin: 1px 0 0; color: #dedfe6; overflow-wrap: anywhere; }
.mono, code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.muted { margin: 0; color: #a0a4b0; font-size: 11px; line-height: 1.5; }
.pill { display: inline-block; padding: 2px 7px; border: 1px solid #4b4d5a; border-radius: 999px; color: #d4d6de; background: #292b34; font-size: 10px; }
.outcome-committed, .review-passed { color: #8fe0b5; border-color: #3d6f55; }
.outcome-failed, .outcome-rejected, .review-failed, .review-error { color: #ffb4b4; border-color: #7a4950; }
.outcome-repair-requested { color: #f2d7a0; border-color: #75613a; }
.phase-list { display: grid; gap: 3px; margin: 0; padding: 0; list-style: none; font-size: 11px; }
.phase-list li { display: flex; justify-content: space-between; gap: 12px; color: #cfd1d9; }
.format-retries { margin: 8px 0 0; font-size: 11px; color: #cfd1d9; }
.retry-messages { margin: 4px 0 0; padding-left: 16px; color: #f2c1c1; font-size: 11px; overflow-wrap: anywhere; }
.flagged { padding: 8px 10px; border: 1px solid #5d4a3a; border-radius: 6px; background: #2a2420; }
.flag-group { margin: 6px 0 3px; color: #c9ccd6; font-size: 10px; font-weight: 600; }
.diagnostics { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; font-size: 11px; line-height: 1.45; color: #dcdde4; overflow-wrap: anywhere; }
.diagnostics code { color: #c8c5ff; font-size: 10px; }
.sev { display: inline-block; margin-right: 4px; padding: 0 5px; border-radius: 3px; font-size: 9px; font-weight: 700; text-transform: uppercase; }
.sev-error { color: #ffc1c1; background: #4b2a30; }
.sev-warning { color: #f4dca7; background: #4a3d22; }
.sev-info { color: #c8c5ff; background: #2f2f4d; }
.prompt-text { max-height: 260px; margin: 4px 0 0; padding: 8px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; border: 1px solid #383a45; border-radius: 6px; color: #d9dbe3; background: #16181d; font-size: 11px; line-height: 1.5; }
.btn { margin-top: 6px; padding: 6px 10px; border: 1px solid #5554a6; border-radius: 5px; color: #dedcff; background: #39385f; font-size: 11px; cursor: pointer; }
.btn:hover { background: #46457a; }
.error-text { margin: 6px 0 0; color: #ffb4b4; font-size: 11px; }
.run-timeline__legacy { margin: 0; padding: 14px; border: 1px dashed #4a4c58; border-radius: 8px; color: #b2b5c0; font-size: 12px; }
.review-message { margin: 6px 0; color: #ffc1c1; font-size: 11px; overflow-wrap: anywhere; }
.viewport-list { display: grid; gap: 8px; margin: 8px 0 0; padding: 0; list-style: none; }
.viewport-list p { display: flex; align-items: center; gap: 8px; margin: 0 0 4px; font-size: 11px; }
</style>
