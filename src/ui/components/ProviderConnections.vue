<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  PROVIDER_AUTH_SOURCES,
  PROVIDER_EFFORTS,
  credentialRequired,
  type ProviderAuthSource,
  type ProviderConnectionInput,
  type ProviderConnectionView,
  type ProviderCatalog,
  type ProviderEffort,
  type ProviderId,
  type ProviderSelection,
} from '../../domain/providers';
import { LocalApiError, localApi } from '../services/local-api';

const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{
  selection: [selection: ProviderSelection | null];
  configured: [configured: boolean];
}>();

const providerLabels: Record<ProviderId, string> = {
  codex: 'Codex CLI',
  claude: 'Claude Code',
  minimax: 'MiniMax',
};
const authLabels: Record<ProviderAuthSource, string> = {
  chatgpt: 'This device’s current ChatGPT CLI account',
  'openai-api-key': 'OpenAI API key',
  'claude-subscription': 'This device’s current Claude Code account',
  'anthropic-api-key': 'Anthropic API key',
  'minimax-api-key': 'MiniMax API key',
  'minimax-token-plan': 'MiniMax token plan',
};
const effortLabels: Record<ProviderEffort, string> = {
  none: 'None', minimal: 'Minimal', ultra: 'Ultra', default: 'Default', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max',
};

const connections = ref<ProviderConnectionView[]>([]);
const catalogs = ref<ProviderCatalog[]>([]);
const cleanupPending = ref(false);
const loading = ref(true);
const saving = ref(false);
const verifying = ref(false);
const error = ref('');
const notice = ref('');
const selectedConnectionId = ref('');
const providerList = Object.keys(PROVIDER_AUTH_SOURCES) as ProviderId[];
const selectedProvider = ref<ProviderId>(providerList[0]!);
const selectedAuthSource = ref<ProviderAuthSource>(PROVIDER_AUTH_SOURCES[providerList[0]!][0]!);
const label = ref('');
const credential = ref('');
const profileDirectory = ref('');
const modelId = ref('');
const manualModelOpen = ref(false);
const effort = ref<ProviderEffort>('low');

const selectedConnection = computed(() => connections.value.find(connection => connection.id === selectedConnectionId.value) ?? null);
const providerSources = computed(() => PROVIDER_AUTH_SOURCES[selectedProvider.value]);
const models = computed(() => {
  if (!selectedConnection.value) return [];
  const connectionModels = selectedConnection.value.capabilities.models;
  return connectionModels.length > 0
    ? connectionModels
    : catalogs.value.find(catalog => catalog.providerId === selectedConnection.value?.providerId)?.models ?? [];
});
const selectedModel = computed(() => models.value.find(model => model.id === modelId.value) ?? null);
const allowedEfforts = computed<readonly ProviderEffort[]>(() => {
  if (selectedModel.value) return selectedModel.value.supportedEfforts;
  const provider = selectedConnection.value?.providerId ?? selectedProvider.value;
  return provider === 'minimax' ? ['default'] : provider === 'claude' ? ['default', 'low', 'medium', 'high', 'xhigh', 'max'] as ProviderEffort[] : PROVIDER_EFFORTS;
});
const modelVerified = computed(() => selectedConnection.value?.verificationStatus === 'verified'
  && selectedConnection.value.capabilities.models.find(model => model.id === modelId.value)?.availability === 'available'
  && selectedConnection.value.lastVerifiedSelection?.modelId === modelId.value
  && selectedConnection.value.lastVerifiedSelection?.effort === effort.value);
const effortVerified = computed(() => modelVerified.value && allowedEfforts.value.includes(effort.value));
const canSelect = computed(() => effortVerified.value);
const needsCredential = computed(() => credentialRequired(selectedAuthSource.value));

function chooseModel(value: string): void {
  if (value === '__custom__') {
    modelId.value = '';
    manualModelOpen.value = true;
  } else {
    modelId.value = value;
    manualModelOpen.value = false;
  }
}

function safeMessage(cause: unknown, sensitiveValue = ''): string {
  const message = cause instanceof Error ? cause.message : 'The connection request failed. Please try again.';
  return sensitiveValue ? message.replaceAll(sensitiveValue, '[redacted]') : message;
}

function clearSelection(): void {
  emit('selection', null);
}

function updateSelection(): void {
  if (!canSelect.value || !selectedConnection.value) {
    clearSelection();
    return;
  }
  emit('selection', { connectionId: selectedConnection.value.id, modelId: modelId.value, effort: effort.value });
}

function mostRecentlyVerified(list: readonly ProviderConnectionView[]): ProviderConnectionView | undefined {
  let best: ProviderConnectionView | undefined;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const connection of list) {
    const time = connection.verifiedAt ? Date.parse(connection.verifiedAt) : Number.NaN;
    if (!Number.isNaN(time) && time > bestTime) { best = connection; bestTime = time; }
  }
  return best;
}

async function reloadConnections(preferId?: string): Promise<void> {
  const previousConnectionId = selectedConnectionId.value;
  const previousModelId = modelId.value;
  const previousEffort = effort.value;
  const result = await localApi.listConnections();
  connections.value = result.connections;
  cleanupPending.value = result.cleanupPending === true;
  const preferred = preferId && connections.value.some(connection => connection.id === preferId)
    ? preferId
    : selectedConnectionId.value && connections.value.some(connection => connection.id === selectedConnectionId.value)
      ? selectedConnectionId.value
      : mostRecentlyVerified(connections.value)?.id
        ?? connections.value[0]?.id
        ?? '';
  selectedConnectionId.value = preferred;
  if (preferred) {
    const active = connections.value.find(connection => connection.id === preferred)!;
    const priorModel = active.capabilities.models.find(model => model.id === previousModelId);
    const verified = active.verificationStatus === 'verified' ? active.lastVerifiedSelection : undefined;
    const verifiedModel = verified && active.capabilities.models.find(model => model.id === verified.modelId);
    if (preferred === previousConnectionId && priorModel?.supportedEfforts.includes(previousEffort)) {
      modelId.value = previousModelId;
      effort.value = previousEffort;
    } else if (verified && verifiedModel && verifiedModel.supportedEfforts.includes(verified.effort)) {
      modelId.value = verified.modelId;
      effort.value = verified.effort;
    } else {
      const defaultModel = active.capabilities.models.find(model => model.id === 'sol' || model.id.endsWith('-sol'))
        ?? active.capabilities.models[0];
      modelId.value = defaultModel?.id ?? '';
      effort.value = defaultModel?.supportedEfforts.includes('low')
        ? 'low'
        : defaultModel?.supportedEfforts[0] ?? 'default';
    }
  } else {
    modelId.value = '';
  }
  updateSelection();
}

async function initialize(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const [, providerResult] = await Promise.all([reloadConnections(), localApi.getProviderCatalog()]);
    catalogs.value = providerResult.providers;
    emit('configured', true);
  } catch (cause) {
    emit('configured', !(cause instanceof LocalApiError && cause.status === 404));
    error.value = safeMessage(cause);
  } finally {
    loading.value = false;
  }
}

async function refreshModels(): Promise<void> {
  loading.value = true;
  error.value = '';
  try { await reloadConnections(selectedConnectionId.value); notice.value = 'Model catalog refreshed. Newly selected model and effort pairs still need verification.'; }
  catch (cause) { error.value = safeMessage(cause); }
  finally { loading.value = false; }
}

function changeProvider(value: string): void {
  selectedProvider.value = value as ProviderId;
  selectedAuthSource.value = PROVIDER_AUTH_SOURCES[selectedProvider.value][0]!;
  clearFormError();
}

function chooseConnection(value: string): void {
  const connection = connections.value.find(item => item.id === value);
  if (!connection) return;
  selectedConnectionId.value = connection.id;
  selectedProvider.value = connection.providerId;
  selectedAuthSource.value = connection.authSource;
  const verified = connection.verificationStatus === 'verified' ? connection.lastVerifiedSelection : undefined;
  const verifiedModel = verified && connection.capabilities.models.find(model => model.id === verified.modelId);
  const preferred = verified && verifiedModel && verifiedModel.supportedEfforts.includes(verified.effort)
    ? verifiedModel
    : connection.capabilities.models.find(model => model.id === 'sol' || model.id.endsWith('-sol')) ?? connection.capabilities.models[0];
  modelId.value = preferred?.id ?? '';
  effort.value = verified && verifiedModel?.id === preferred?.id
    ? verified.effort
    : preferred?.supportedEfforts.includes('low') ? 'low' : preferred?.supportedEfforts[0] ?? 'default';
}

function clearFormError(): void {
  error.value = '';
  notice.value = '';
}

async function createConnection(): Promise<void> {
  clearFormError();
  const cleanLabel = label.value.trim();
  if (!cleanLabel) { error.value = 'Enter a name for this connection.'; return; }
  if (needsCredential.value && !credential.value) { error.value = 'Enter the credential for this connection.'; return; }
  saving.value = true;
  const submittedCredential = credential.value;
  try {
    const input: ProviderConnectionInput = {
      providerId: selectedProvider.value,
      authSource: selectedAuthSource.value,
      label: cleanLabel,
      ...(submittedCredential ? { credential: submittedCredential } : {}),
      ...(selectedAuthSource.value === 'claude-subscription' && profileDirectory.value.trim() ? { profileDirectory: profileDirectory.value.trim() } : {}),
    };
    const result = await localApi.createConnection(input);
    label.value = '';
    profileDirectory.value = '';
    await reloadConnections(result.connection.id);
    notice.value = 'Connection saved. Verify it to check current access and model availability.';
  } catch (cause) {
    error.value = safeMessage(cause, submittedCredential);
  } finally {
    credential.value = '';
    saving.value = false;
  }
}

async function saveConnection(): Promise<void> {
  if (!selectedConnection.value) return;
  clearFormError();
  if (!label.value.trim() && !credential.value) { error.value = 'Enter a connection name or a replacement credential.'; return; }
  saving.value = true;
  const submittedCredential = credential.value;
  const connectionId = selectedConnection.value.id;
  try {
    await localApi.updateConnection(connectionId, {
      ...(label.value.trim() ? { label: label.value.trim() } : {}),
      ...(submittedCredential ? { credential: submittedCredential } : {}),
    });
    if (submittedCredential) {
      selectedConnectionId.value = '';
      modelId.value = '';
      clearSelection();
    }
    await reloadConnections(connectionId);
    label.value = '';
    notice.value = submittedCredential ? 'Connection updated. Verify it again before using it.' : 'Connection name updated.';
  } catch (cause) {
    error.value = safeMessage(cause, submittedCredential);
  } finally {
    credential.value = '';
    saving.value = false;
  }
}

async function removeConnection(): Promise<void> {
  if (!selectedConnection.value) return;
  clearFormError();
  saving.value = true;
  try {
    const removedId = selectedConnection.value.id;
    await localApi.deleteConnection(removedId);
    selectedConnectionId.value = '';
    clearSelection();
    await reloadConnections();
    notice.value = 'Connection removed.';
  } catch (cause) {
    error.value = safeMessage(cause);
  } finally {
    saving.value = false;
  }
}

async function verifyConnection(): Promise<void> {
  const connection = selectedConnection.value;
  if (!connection || !modelId.value || !allowedEfforts.value.includes(effort.value)) {
    error.value = 'Choose a known model and supported effort before verifying this connection.';
    clearSelection();
    return;
  }
  clearFormError();
  verifying.value = true;
  clearSelection();
  try {
    const result = await localApi.verifyConnection(connection.id, { modelId: modelId.value, effort: effort.value });
    connections.value = connections.value.map(item => item.id === result.connection.id ? result.connection : item);
    notice.value = result.connection.verificationStatus === 'verified'
      ? 'Connection verified for the selected model and effort.'
      : 'The connection could not verify the selected model and effort.';
    updateSelection();
  } catch (cause) {
    error.value = safeMessage(cause);
    // Verification persists its failure state on the server. Reflect it while
    // retaining the original error and independent local-session evidence.
    try { await reloadConnections(connection.id); } catch { /* Keep the verification error visible. */ }
  } finally {
    verifying.value = false;
  }
}

watch([selectedConnectionId, modelId, effort], () => {
  if (selectedModel.value && !allowedEfforts.value.includes(effort.value)) {
    const preferred = selectedModel.value.defaultEffort;
    effort.value = preferred && allowedEfforts.value.includes(preferred) ? preferred : allowedEfforts.value[0] ?? 'default';
  }
  if (selectedConnection.value && selectedConnection.value.providerId !== selectedProvider.value) {
    selectedProvider.value = selectedConnection.value.providerId;
    selectedAuthSource.value = selectedConnection.value.authSource;
  }
  updateSelection();
});
watch(() => props.disabled, updateSelection);
onMounted(initialize);
</script>

<template>
  <section
    class="provider-panel"
    aria-label="AI connection"
  >
    <div class="provider-panel__heading">
      <h2>AI connection</h2>
      <span
        v-if="loading"
        class="provider-panel__loading"
      >Loading</span>
    </div>

    <p
      v-if="cleanupPending"
      class="provider-panel__message"
      role="status"
    >
      Obsolete credential cleanup is pending. Reopen the application to retry cleanup. Existing run selections remain protected.
    </p>
    <p
      v-if="error"
      class="provider-panel__message is-error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-else-if="notice"
      class="provider-panel__message"
      role="status"
    >
      {{ notice }}
    </p>

    <label class="provider-panel__field">
      <span>Provider</span>
      <span class="provider-panel__select">
        <select
          :value="selectedConnection ? selectedConnection.id : selectedProvider"
          aria-label="Provider connection"
          :disabled="props.disabled || loading"
          @change="(event) => { const value = (event.target as HTMLSelectElement).value; if (connections.some(item => item.id === value)) chooseConnection(value); else { selectedConnectionId = ''; changeProvider(value); } }"
        >
          <option
            v-for="connection in connections"
            :key="connection.id"
            :value="connection.id"
          >{{ providerLabels[connection.providerId] }} · {{ connection.label }}{{ connection.profileDirectory ? ` (${connection.profileDirectory})` : '' }}</option>
          <option
            disabled
            value=""
          >──────────</option>
          <option
            v-for="provider in providerList"
            :key="provider"
            :value="provider"
          >Add {{ providerLabels[provider] }} connection…</option>
        </select>
      </span>
    </label>

    <template v-if="selectedConnection">
      <div class="provider-panel__connection-row">
        <span>{{ authLabels[selectedConnection.authSource] }}</span>
        <span
          class="provider-panel__status"
          :class="`status-${selectedConnection.verificationStatus}`"
        >{{ selectedConnection.verificationStatus === 'verified' ? 'Verified' : selectedConnection.verificationStatus === 'failed' ? 'Verification failed' : 'Unknown' }}</span>
      </div>
      <p
        v-if="selectedConnection.authSource === 'claude-subscription'"
        class="provider-panel__hint"
        aria-label="Claude profile"
      >
        {{ selectedConnection.profileDirectory ? `Profile folder: ${selectedConnection.profileDirectory}` : 'Default profile' }}{{ (selectedConnection.account ?? selectedConnection.localSession?.account)?.email ? ` · ${(selectedConnection.account ?? selectedConnection.localSession?.account)?.email}` : '' }}{{ (selectedConnection.account ?? selectedConnection.localSession?.account)?.plan ? ` (${(selectedConnection.account ?? selectedConnection.localSession?.account)?.plan})` : '' }}
      </p>
      <p
        v-if="selectedConnection.authSource === 'claude-subscription'"
        class="provider-panel__hint"
        aria-label="Claude session status"
      >
        {{ selectedConnection.localSession?.status === 'authenticated' ? 'Claude session recognized. Verify the selected model and effort to check inference access.' : selectedConnection.localSession?.status === 'unauthenticated' ? 'Claude is signed out on this device. Run claude auth login --claudeai, then refresh models.' : 'Claude session status could not be checked. Refresh models to try again.' }}
      </p>
      <p
        v-if="selectedConnection.verificationStatus === 'failed' && selectedConnection.lastFailure === 'quota'"
        class="provider-panel__hint"
      >
        Quota unavailable. No other provider will be selected automatically.
      </p>
      <div class="provider-panel__model-row">
        <label class="provider-panel__field">
          <span>Model</span>
          <span class="provider-panel__select">
            <select
              :value="models.some(model => model.id === modelId) ? modelId : '__custom__'"
              aria-label="Model picker"
              :disabled="props.disabled"
              @change="chooseModel(($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="model in models"
                :key="model.id"
                :value="model.id"
              >
                {{ model.label }}{{ model.hidden ? ' (hidden)' : '' }}
              </option>
              <option value="__custom__">
                Enter a custom model ID…
              </option>
            </select>
          </span>
        </label>
        <button
          class="provider-panel__refresh"
          type="button"
          :disabled="props.disabled || loading || saving || verifying"
          @click="refreshModels"
        >
          Refresh models
        </button>
      </div>
      <p
        v-if="selectedConnection.capabilities.catalogStatus !== 'known'"
        class="provider-panel__hint"
      >
        The catalog is partial. You can enter a custom model ID and test it explicitly.
      </p>
      <details
        :open="manualModelOpen"
        class="provider-panel__manage"
      >
        <summary>Custom model ID</summary>
        <label class="provider-panel__field">
          <span>Model ID</span>
          <input
            v-model.trim="modelId"
            aria-label="Model"
            placeholder="Enter an exact model ID"
            :disabled="props.disabled"
          >
        </label>
      </details>
      <label class="provider-panel__field">
        <span>Effort</span>
        <span class="provider-panel__select">
          <select
            v-model="effort"
            aria-label="Model effort"
            :disabled="props.disabled"
          >
            <option
              v-for="value in allowedEfforts"
              :key="value"
              :value="value"
            >{{ effortLabels[value] }}</option>
          </select>
        </span>
      </label>
      <p
        class="provider-panel__hint"
        :class="{ 'is-ready': effortVerified }"
        role="status"
      >
        {{ effortVerified ? 'This model and effort are verified for this connection.' : !selectedModel ? 'This model and candidate effort are unknown until you test this connection.' : selectedModel.availability === 'unavailable' ? 'This model is unavailable for this connection.' : 'Availability is unknown. Verify this connection before generating.' }}
      </p>
      <div class="provider-panel__actions">
        <button
          type="button"
          aria-label="Test connection"
          :disabled="props.disabled || saving || verifying || !modelId || !allowedEfforts.includes(effort)"
          @click="verifyConnection"
        >
          {{ verifying ? 'Checking…' : 'Test connection' }}
        </button>
      </div>
      <details class="provider-panel__manage">
        <summary>Manage connection</summary>
        <label class="provider-panel__field">
          <span>Rename</span>
          <input
            v-model="label"
            aria-label="Connection name"
            :placeholder="selectedConnection.label"
            :disabled="props.disabled || saving"
          >
        </label>
        <label class="provider-panel__field">
          <span>Replace credential</span>
          <input
            v-model="credential"
            type="password"
            autocomplete="new-password"
            aria-label="Replacement credential"
            :disabled="props.disabled || saving"
            placeholder="Enter new credential"
          >
        </label>
        <div class="provider-panel__actions">
          <button
            type="button"
            aria-label="Save changes"
            :disabled="props.disabled || saving || (!label.trim() && !credential)"
            @click="saveConnection"
          >
            {{ saving ? 'Saving…' : 'Save changes' }}
          </button>
          <button
            type="button"
            class="is-danger"
            :disabled="props.disabled || saving"
            @click="removeConnection"
          >
            Remove
          </button>
        </div>
      </details>
    </template>

    <template v-else>
      <label class="provider-panel__field">
        <span>Authentication source</span>
        <span class="provider-panel__select">
          <select
            v-model="selectedAuthSource"
            aria-label="Authentication source"
            :disabled="props.disabled || saving"
          >
            <option
              v-for="source in providerSources"
              :key="source"
              :value="source"
            >{{ authLabels[source] }}</option>
          </select>
        </span>
      </label>
      <label class="provider-panel__field">
        <span>Connection name</span>
        <input
          v-model="label"
          aria-label="New connection name"
          autocomplete="off"
          :disabled="props.disabled || saving"
          placeholder="e.g. Work account"
        >
      </label>
      <label
        v-if="needsCredential"
        class="provider-panel__field"
      >
        <span>{{ authLabels[selectedAuthSource] }}</span>
        <input
          v-model="credential"
          type="password"
          autocomplete="new-password"
          aria-label="Credential"
          :disabled="props.disabled || saving"
          placeholder="Stored securely by the local service"
        >
      </label>
      <label
        v-if="selectedAuthSource === 'claude-subscription'"
        class="provider-panel__field"
      >
        <span>Claude profile folder (optional)</span>
        <input
          v-model="profileDirectory"
          aria-label="Claude profile folder"
          autocomplete="off"
          :disabled="props.disabled || saving"
          placeholder="~/.claude-cuenta2"
        >
        <small class="provider-panel__hint">Leave empty to use this device's default Claude login. Log in once with: CLAUDE_CONFIG_DIR=&lt;folder&gt; claude, then /login.</small>
      </label>
      <p
        v-if="!needsCredential"
        class="provider-panel__hint"
      >
        The local provider session will be checked only when you test this connection.
      </p>
      <div class="provider-panel__actions">
        <button
          type="button"
          aria-label="Add connection"
          :disabled="props.disabled || saving || !label.trim() || (needsCredential && !credential)"
          @click="createConnection"
        >
          {{ saving ? 'Saving…' : 'Add connection' }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.provider-panel { min-width: 0; padding: 14px 13px 16px; color: #e1e3e9; }
.provider-panel__heading { display: flex; align-items: center; justify-content: space-between; margin-block-end: 16px; }
.provider-panel h2 { margin: 0; font-size: 15px; font-weight: 600; }
.provider-panel__loading, .provider-panel__connection-row, .provider-panel__status { color: #a1a5b2; font-size: 11px; }
.provider-panel__field { display: grid; min-width: 0; gap: 6px; margin: 0 0 12px; color: #b8bcc7; font-size: 11px; }
.provider-panel input,
.provider-panel select,
.provider-panel__refresh,
.provider-panel__actions button {
  min-height: 36px;
  min-width: 0;
  border: 1px solid #41444f;
  border-radius: 6px;
  padding: 7px 10px;
  background: #262832;
  color: #e8e9ed;
  font: inherit;
  font-size: 12px;
}
.provider-panel input, .provider-panel select { width: 100%; }
.provider-panel select { appearance: none; padding-inline-end: 32px; text-overflow: ellipsis; }
.provider-panel input:focus-visible,
.provider-panel select:focus-visible,
.provider-panel button:focus-visible,
.provider-panel summary:focus-visible { outline: 2px solid #a8a6ff; outline-offset: 2px; }
.provider-panel input:disabled, .provider-panel select:disabled, .provider-panel button:disabled { opacity: .55; cursor: not-allowed; }
.provider-panel__select { position: relative; display: block; min-width: 0; }
.provider-panel__select::after,
.provider-panel__manage summary::after {
  box-sizing: border-box;
  flex: none;
  inline-size: 8px;
  block-size: 8px;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  content: '';
  pointer-events: none;
}
.provider-panel__select::after {
  position: absolute;
  inset-block-start: calc(50% - 5px);
  inset-inline-end: 13px;
  transform: rotate(45deg);
}
.provider-panel__select:has(select:disabled)::after { opacity: .55; }
.provider-panel__model-row { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; margin-block-end: 12px; }
.provider-panel__model-row .provider-panel__field { flex: 1 1 144px; margin: 0; }
.provider-panel__refresh { cursor: pointer; }
.provider-panel__refresh:hover:not(:disabled) { background: #313440; }
.provider-panel__connection-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 14px; }
.provider-panel__status { padding: 3px 7px; border: 1px solid #41434c; border-radius: 99px; }
.status-verified { color: #93d6ad; border-color: #315940; }
.status-failed { color: #efaaaa; border-color: #684047; }
.provider-panel__hint { margin: 0 0 12px; color: #a1a5b2; font-size: 11px; line-height: 1.5; }
.provider-panel__hint.is-ready { color: #93d6ad; }
.provider-panel__actions { display: flex; gap: 6px; margin: 8px 0 0; }
.provider-panel__actions button { flex: 1; border-color: #514f77; background: #363552; color: #e3e0ff; cursor: pointer; }
.provider-panel__actions button:hover:not(:disabled) { background: #423f66; }
.provider-panel__actions button.is-danger { color: #e3a6a6; border-color: #5e3d43; background: #34272c; }
.provider-panel__manage { margin-block: 12px; border-block-start: 1px solid #363844; color: #b8bcc7; font-size: 11px; }
.provider-panel__manage:last-child { margin-block-end: 0; }
.provider-panel__manage summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding-inline: 10px 13px;
  border-radius: 6px;
  color: #cdd0dc;
  cursor: pointer;
  list-style: none;
}
.provider-panel__manage summary::-webkit-details-marker { display: none; }
.provider-panel__manage summary:hover { background: #282a34; }
.provider-panel__manage summary::after { transform: rotate(-45deg); }
.provider-panel__manage[open] summary { margin-block-end: 8px; }
.provider-panel__manage[open] summary::after { transform: translateY(-2px) rotate(45deg); }
.provider-panel__message { margin: 0 0 12px; color: #9fcdad; font-size: 11px; line-height: 1.45; }
.provider-panel__message.is-error { color: #f0aaaa; }
</style>
