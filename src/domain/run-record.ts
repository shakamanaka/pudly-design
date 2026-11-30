import { validateProviderRunMetadata } from './providers.js';
import { parseBatch } from './operations.js';
import { validateComponents } from './component-validation.js';
import { validateNode, validateToken, type TokenIndex } from './document-shapes.js';
import type { AgentRunRecord, ContextReference, DesignDocumentFragment, Diagnostic, ProviderTelemetry, RenderReviewResult, RunState, ValidationResult } from './types.js';
import { addDiagnostic, hasOnlyKeys, inspectJsonGraph, isFiniteNumber, isNonNegativeInteger, isRecord, safeSerializedSize, validationFailure, validationOk } from './validation-utils.js';

export const MAX_RUN_RECORD_BYTES = 8 * 1024 * 1024;
const MAX_RUN_DIAGNOSTICS = 2_000;
const MAX_RUN_OPERATIONS = 500;
export const MAX_RUN_ATTEMPTS = 10;
const MAX_ATTEMPT_PHASES = 64;
const MAX_TIMELINE_ENTRIES = 500;
export const MAX_PROMPT_DELTA_CHARS = 200_000;
export const MAX_RESPONSE_SUMMARY_CHARS = 4_000;
export const MAX_FORMAT_RETRY_COUNT = 10_000;
export const MAX_FORMAT_RETRY_MESSAGES = 10;
export const MAX_FORMAT_RETRY_MESSAGE_CHARS = 500;
export const MAX_FORMAT_RETRY_PAYLOADS = 10;
export const MAX_PAYLOAD_ERROR_CHARS = 500;
export const MAX_PAYLOAD_CONTEXT_CHARS = 240;
export const MAX_PAYLOAD_TAIL_CHARS = 160;
const MAX_PAYLOAD_BYTES = 1_073_741_824;
export const MAX_ISSUES_PER_VIEWPORT = 20;
export const RENDER_REVIEW_WIDTHS: readonly number[] = [375, 768, 1440];
export const GEOMETRY_ISSUE_CODES: readonly string[] = ['text-overlap', 'text-overflow', 'horizontal-overflow'];
const USAGE_KEYS = ['inputTokens', 'cachedInputTokens', 'cacheWriteInputTokens', 'outputTokens', 'reasoningOutputTokens'] as const;
const RUN_STATES: readonly RunState[] = [
  'QUEUED', 'PLANNING', 'RUNNING', 'VALIDATING_OPERATIONS', 'APPLYING', 'RENDERING', 'QA', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'ROLLED_BACK',
];
const CONTEXT_SCOPES: readonly ContextReference['scope'][] = [
  'global', 'product', 'project', 'design-system', 'page', 'frame', 'component', 'selection',
];

function invalid(diagnostics: Diagnostic[]): ValidationResult<AgentRunRecord> {
  return validationFailure(diagnostics);
}

function requiredString(value: unknown, path: string, diagnostics: Diagnostic[], maxLength = 4_000): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    addDiagnostic(diagnostics, 'run-record.string', `Expected a non-empty string no longer than ${maxLength} characters.`, path);
    return false;
  }
  return true;
}

function checkDiagnostic(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (!isRecord(value)) { addDiagnostic(diagnostics, 'run-record.diagnostic-shape', 'Diagnostic must be an object.', path); return; }
  if (!hasOnlyKeys(value, ['code', 'message', 'severity', 'operationIndex', 'targetId', 'path', 'details'], path, diagnostics)) return;
  requiredString(value.code, `${path}.code`, diagnostics, 160);
  requiredString(value.message, `${path}.message`, diagnostics, 2_000);
  if (!['error', 'warning', 'info'].includes(String(value.severity))) addDiagnostic(diagnostics, 'run-record.diagnostic-severity', 'Diagnostic severity is invalid.', `${path}.severity`);
  if (value.operationIndex !== undefined && !isNonNegativeInteger(value.operationIndex)) addDiagnostic(diagnostics, 'run-record.diagnostic-index', 'Diagnostic operationIndex must be a non-negative safe integer.', `${path}.operationIndex`);
  for (const field of ['targetId', 'path'] as const) if (value[field] !== undefined) requiredString(value[field], `${path}.${field}`, diagnostics, 2_000);
  if (value.details !== undefined) {
    if (!isRecord(value.details)) addDiagnostic(diagnostics, 'run-record.diagnostic-details', 'Diagnostic details must be a scalar object.', `${path}.details`);
    else for (const [key, detail] of Object.entries(value.details)) {
      if (!key || key.length > 160 || !(detail === null || ['string', 'number', 'boolean'].includes(typeof detail)) || (typeof detail === 'number' && !Number.isFinite(detail)) || (typeof detail === 'string' && detail.length > 2_000)) {
        addDiagnostic(diagnostics, 'run-record.diagnostic-details', 'Diagnostic detail keys and values must be bounded scalars.', `${path}.details.${key}`);
      }
    }
  }
}

function checkContext(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (!isRecord(value)) { addDiagnostic(diagnostics, 'run-record.context-shape', 'Context reference must be an object.', path); return; }
  if (!hasOnlyKeys(value, ['scope', 'sourceId', 'includedNodeIds'], path, diagnostics)) return;
  if (!CONTEXT_SCOPES.includes(value.scope as ContextReference['scope'])) addDiagnostic(diagnostics, 'run-record.context-scope', 'Context scope is invalid.', `${path}.scope`);
  if (value.sourceId !== undefined) requiredString(value.sourceId, `${path}.sourceId`, diagnostics, 256);
  if (value.includedNodeIds !== undefined) {
    if (!Array.isArray(value.includedNodeIds) || value.includedNodeIds.length > 10_000) addDiagnostic(diagnostics, 'run-record.context-nodes', 'includedNodeIds must be an array of at most 10,000 IDs.', `${path}.includedNodeIds`);
    else value.includedNodeIds.forEach((id, index) => requiredString(id, `${path}.includedNodeIds[${index}]`, diagnostics, 256));
  }
}

function checkPolicy(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (!isRecord(value)) { addDiagnostic(diagnostics, 'run-record.policy-shape', 'Design-system policy must be an object.', path); return; }
  if (!hasOnlyKeys(value, ['rules', 'minimumSpacingPx'], path, diagnostics)) return;
  if (!isRecord(value.rules)) { addDiagnostic(diagnostics, 'run-record.policy-rules', 'Policy rules must be an object.', `${path}.rules`); return; }
  if (!hasOnlyKeys(value.rules, ['literal-color', 'literal-spacing', 'minimum-spacing', 'detached-instance'], `${path}.rules`, diagnostics)) return;
  for (const rule of ['literal-color', 'literal-spacing', 'minimum-spacing', 'detached-instance']) {
    if (!['off', 'info', 'warning', 'error'].includes(String(value.rules[rule]))) addDiagnostic(diagnostics, 'run-record.policy-severity', 'Policy rule severity is invalid.', `${path}.rules.${rule}`);
  }
  if (typeof value.minimumSpacingPx !== 'number' || !Number.isFinite(value.minimumSpacingPx) || value.minimumSpacingPx < 0) addDiagnostic(diagnostics, 'run-record.policy-spacing', 'minimumSpacingPx must be finite and non-negative.', `${path}.minimumSpacingPx`);
}

function checkFragment(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (!isRecord(value)) { addDiagnostic(diagnostics, 'run-record.fragment-shape', 'Document fragment must be an object.', path); return; }
  if (!hasOnlyKeys(value, ['documentId', 'revision', 'page', 'nodes', 'tokens', 'components'], path, diagnostics)) return;
  requiredString(value.documentId, `${path}.documentId`, diagnostics, 256);
  if (!isNonNegativeInteger(value.revision)) addDiagnostic(diagnostics, 'run-record.fragment-revision', 'Fragment revision must be a non-negative safe integer.', `${path}.revision`);
  if (value.page !== undefined) {
    if (!isRecord(value.page)) { addDiagnostic(diagnostics, 'run-record.fragment-page-shape', 'Fragment page must be an object.', `${path}.page`); return; }
    if (!hasOnlyKeys(value.page, ['id', 'name', 'rootNodeIds'], `${path}.page`, diagnostics)) return;
    requiredString(value.page.id, `${path}.page.id`, diagnostics, 256);
    requiredString(value.page.name, `${path}.page.name`, diagnostics, 256);
    if (!Array.isArray(value.page.rootNodeIds) || value.page.rootNodeIds.length > 10_000) addDiagnostic(diagnostics, 'run-record.fragment-page', 'Page rootNodeIds must be a bounded array.', `${path}.page.rootNodeIds`);
    else value.page.rootNodeIds.forEach((id, index) => requiredString(id, `${path}.page.rootNodeIds[${index}]`, diagnostics, 256));
  }
  for (const field of ['nodes', 'tokens', 'components'] as const) if (!isRecord(value[field])) addDiagnostic(diagnostics, 'run-record.fragment-record', `${field} must be an object.`, `${path}.${field}`);
  if (!isRecord(value.nodes) || !isRecord(value.tokens) || !isRecord(value.components)) return;
  if (Object.keys(value.nodes).length > 10_000 || Object.keys(value.tokens).length > 10_000 || Object.keys(value.components).length > 2_000) {
    addDiagnostic(diagnostics, 'run-record.fragment-limit', 'Design fragment exceeds its record count limit.', path);
    return;
  }
  const tokens: TokenIndex = new Map();
  for (const [tokenId, token] of Object.entries(value.tokens)) {
    const before = diagnostics.length;
    if (validateToken(token, `${path}.tokens.${tokenId}`, diagnostics)) tokens.set(tokenId, token as DesignDocumentFragment['tokens'][string]);
    else if (diagnostics.length === before) addDiagnostic(diagnostics, 'run-record.fragment-token', 'Token shape is invalid.', `${path}.tokens.${tokenId}`);
  }
  for (const [nodeId, node] of Object.entries(value.nodes)) {
    const before = diagnostics.length;
    if (!validateNode(node, `${path}.nodes.${nodeId}`, diagnostics, tokens) && diagnostics.length === before) addDiagnostic(diagnostics, 'run-record.fragment-node', 'Node shape is invalid.', `${path}.nodes.${nodeId}`);
    if (isRecord(node) && node.id !== nodeId) addDiagnostic(diagnostics, 'run-record.fragment-node-id', 'Node map key must match its id.', `${path}.nodes.${nodeId}.id`);
  }
  validateComponents({ components: value.components, nodes: value.nodes, tokens: value.tokens }, diagnostics);
}


function nonNegativeNumber(value: unknown, path: string, diagnostics: Diagnostic[], max = Number.MAX_SAFE_INTEGER): void {
  if (!isFiniteNumber(value) || value < 0 || value > max) addDiagnostic(diagnostics, 'run-record.number', `Expected a finite number from 0 to ${max}.`, path);
}

function timestampField(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (typeof value !== 'string' || value.length > 100 || Number.isNaN(Date.parse(value))) addDiagnostic(diagnostics, 'run-record.timestamp', 'Expected a valid timestamp.', path);
}

function checkPayloadDiagnostics(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (!Array.isArray(value) || value.length > MAX_FORMAT_RETRY_PAYLOADS) { addDiagnostic(diagnostics, 'run-record.retries-payloads', `At most ${MAX_FORMAT_RETRY_PAYLOADS} payload diagnostics are kept.`, path); return; }
  value.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    if (!isRecord(entry)) { addDiagnostic(diagnostics, 'run-record.retries-payload', 'A payload diagnostic must be an object.', at); return; }
    if (!hasOnlyKeys(entry, ['bytes', 'error', 'position', 'context', 'tail'], at, diagnostics)) return;
    nonNegativeNumber(entry.bytes, `${at}.bytes`, diagnostics, MAX_PAYLOAD_BYTES);
    if (entry.position !== undefined) nonNegativeNumber(entry.position, `${at}.position`, diagnostics, MAX_PAYLOAD_BYTES);
    for (const [key, limit] of [['error', MAX_PAYLOAD_ERROR_CHARS], ['context', MAX_PAYLOAD_CONTEXT_CHARS], ['tail', MAX_PAYLOAD_TAIL_CHARS]] as const) {
      if (typeof entry[key] !== 'string' || entry[key].length > limit) addDiagnostic(diagnostics, 'run-record.retries-payload', `${key} must be a string of at most ${limit} characters.`, `${at}.${key}`);
    }
  });
}

function checkTelemetry(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (!isRecord(value)) { addDiagnostic(diagnostics, 'run-record.telemetry-shape', 'Telemetry must be an object.', path); return; }
  if (!hasOnlyKeys(value, ['usage', 'costUsd', 'providerDurationMs', 'wallClockMs', 'providerSessionId', 'formatRetries'], path, diagnostics)) return;
  if (value.usage !== undefined) {
    if (!isRecord(value.usage)) addDiagnostic(diagnostics, 'run-record.usage-shape', 'Usage must be an object.', `${path}.usage`);
    else if (hasOnlyKeys(value.usage, USAGE_KEYS, `${path}.usage`, diagnostics)) for (const key of USAGE_KEYS) if (value.usage[key] !== undefined) nonNegativeNumber(value.usage[key], `${path}.usage.${key}`, diagnostics);
  }
  if (value.costUsd !== undefined) nonNegativeNumber(value.costUsd, `${path}.costUsd`, diagnostics, 1_000_000);
  if (value.providerDurationMs !== undefined) nonNegativeNumber(value.providerDurationMs, `${path}.providerDurationMs`, diagnostics, 86_400_000 * 7);
  if (value.wallClockMs !== undefined) nonNegativeNumber(value.wallClockMs, `${path}.wallClockMs`, diagnostics, 86_400_000 * 7);
  if (value.providerSessionId !== undefined) requiredString(value.providerSessionId, `${path}.providerSessionId`, diagnostics, 256);
  if (value.formatRetries !== undefined) {
    const retries = value.formatRetries;
    if (!isRecord(retries)) { addDiagnostic(diagnostics, 'run-record.retries-shape', 'formatRetries must be an object.', `${path}.formatRetries`); return; }
    if (!hasOnlyKeys(retries, ['count', 'messages', 'payloads'], `${path}.formatRetries`, diagnostics)) return;
    if (!isNonNegativeInteger(retries.count) || retries.count > MAX_FORMAT_RETRY_COUNT) addDiagnostic(diagnostics, 'run-record.retries-count', 'Retry count must be a bounded non-negative integer.', `${path}.formatRetries.count`);
    if (!Array.isArray(retries.messages) || retries.messages.length > MAX_FORMAT_RETRY_MESSAGES) addDiagnostic(diagnostics, 'run-record.retries-messages', `At most ${MAX_FORMAT_RETRY_MESSAGES} retry messages are kept.`, `${path}.formatRetries.messages`);
    else retries.messages.forEach((message, index) => { if (typeof message !== 'string' || message.length > MAX_FORMAT_RETRY_MESSAGE_CHARS) addDiagnostic(diagnostics, 'run-record.retries-message', `Retry messages must be strings of at most ${MAX_FORMAT_RETRY_MESSAGE_CHARS} characters.`, `${path}.formatRetries.messages[${index}]`); });
    if (retries.payloads !== undefined) checkPayloadDiagnostics(retries.payloads, `${path}.formatRetries.payloads`, diagnostics);
  }
}

/** True when adapter-supplied telemetry satisfies the persisted bounds, so it can never make a record unsaveable. */
export function isValidProviderTelemetry(value: unknown): value is ProviderTelemetry {
  const diagnostics: Diagnostic[] = [];
  checkTelemetry(value, '$.telemetry', diagnostics);
  return diagnostics.length === 0;
}

function checkOperations(operations: unknown, path: string, record: Record<string, unknown>, id: unknown, diagnostics: Diagnostic[]): void {
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > MAX_RUN_OPERATIONS) { addDiagnostic(diagnostics, 'run-record.operations', `operations must contain 1 to ${MAX_RUN_OPERATIONS} operations.`, path); return; }
  const parsed = parseBatch({
    id, documentId: record.documentId, expectedRevision: record.baseRevision, source: 'agent', runId: record.id,
    capabilitySet: record.operationCapabilities, operations,
  });
  if (!parsed.ok) diagnostics.push(...parsed.diagnostics.map(item => ({ ...item, path: item.path ? `${path}${item.path.slice('$.operations'.length)}` : path })));
}

function checkDiagnosticList(value: unknown, path: string, diagnostics: Diagnostic[]): void {
  if (!Array.isArray(value) || value.length > MAX_RUN_DIAGNOSTICS) addDiagnostic(diagnostics, 'run-record.diagnostics', `Expected at most ${MAX_RUN_DIAGNOSTICS} diagnostics.`, path);
  else value.forEach((item, index) => checkDiagnostic(item, `${path}[${index}]`, diagnostics));
}

function checkTransition(value: unknown, path: string, allowAttemptIndex: boolean, diagnostics: Diagnostic[]): void {
  if (!isRecord(value)) { addDiagnostic(diagnostics, 'run-record.transition-shape', 'Transition must be an object.', path); return; }
  if (!hasOnlyKeys(value, allowAttemptIndex ? ['state', 'at', 'attemptIndex'] : ['state', 'at'], path, diagnostics)) return;
  if (!RUN_STATES.includes(value.state as RunState)) addDiagnostic(diagnostics, 'run-record.state', 'Transition state is invalid.', `${path}.state`);
  timestampField(value.at, `${path}.at`, diagnostics);
  if (value.attemptIndex !== undefined && (!isNonNegativeInteger(value.attemptIndex) || value.attemptIndex >= MAX_RUN_ATTEMPTS)) addDiagnostic(diagnostics, 'run-record.attempt-index', 'attemptIndex is out of range.', `${path}.attemptIndex`);
}

function checkAttempts(value: unknown, record: Record<string, unknown>, diagnostics: Diagnostic[]): void {
  if (!Array.isArray(value) || value.length > MAX_RUN_ATTEMPTS) { addDiagnostic(diagnostics, 'run-record.attempts', `attempts must be an array of at most ${MAX_RUN_ATTEMPTS} entries.`, '$.attempts'); return; }
  value.forEach((attempt, position) => {
    const path = `$.attempts[${position}]`;
    if (!isRecord(attempt)) { addDiagnostic(diagnostics, 'run-record.attempt-shape', 'Attempt must be an object.', path); return; }
    if (!hasOnlyKeys(attempt, ['index', 'kind', 'startedAt', 'finishedAt', 'phases', 'prompt', 'promptDelta', 'promptDeltaTruncated', 'responseSummary', 'trigger', 'findings', 'proposedOperationCount', 'draftOperations', 'draftOmitted', 'outcome', 'telemetry'], path, diagnostics)) return;
    if (attempt.index !== position) addDiagnostic(diagnostics, 'run-record.attempt-index', 'Attempt index must equal its position.', `${path}.index`);
    if (!['initial', 'composition-repair'].includes(String(attempt.kind))) addDiagnostic(diagnostics, 'run-record.attempt-kind', 'Attempt kind is invalid.', `${path}.kind`);
    timestampField(attempt.startedAt, `${path}.startedAt`, diagnostics);
    if (attempt.finishedAt !== undefined) timestampField(attempt.finishedAt, `${path}.finishedAt`, diagnostics);
    if (!Array.isArray(attempt.phases) || attempt.phases.length > MAX_ATTEMPT_PHASES) addDiagnostic(diagnostics, 'run-record.attempt-phases', `phases must be an array of at most ${MAX_ATTEMPT_PHASES} entries.`, `${path}.phases`);
    else attempt.phases.forEach((phase, index) => checkTransition(phase, `${path}.phases[${index}]`, false, diagnostics));
    if (attempt.prompt !== undefined) {
      const prompt = attempt.prompt;
      if (!isRecord(prompt)) addDiagnostic(diagnostics, 'run-record.prompt-shape', 'Prompt reference must be an object.', `${path}.prompt`);
      else if (hasOnlyKeys(prompt, ['sha256', 'bytes', 'retained'], `${path}.prompt`, diagnostics)) {
        if (typeof prompt.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(prompt.sha256)) addDiagnostic(diagnostics, 'run-record.prompt-hash', 'Prompt hash must be a lowercase SHA-256 hex digest.', `${path}.prompt.sha256`);
        if (!isNonNegativeInteger(prompt.bytes) || prompt.bytes > 1024 * 1024 * 1024) addDiagnostic(diagnostics, 'run-record.prompt-bytes', 'Prompt byte count is invalid.', `${path}.prompt.bytes`);
        if (typeof prompt.retained !== 'boolean') addDiagnostic(diagnostics, 'run-record.prompt-retained', 'Prompt retained flag must be a boolean.', `${path}.prompt.retained`);
      }
    }
    if (attempt.promptDelta !== undefined && (typeof attempt.promptDelta !== 'string' || attempt.promptDelta.length > MAX_PROMPT_DELTA_CHARS)) addDiagnostic(diagnostics, 'run-record.prompt-delta', `promptDelta must be a string of at most ${MAX_PROMPT_DELTA_CHARS} characters.`, `${path}.promptDelta`);
    if (attempt.promptDeltaTruncated !== undefined && typeof attempt.promptDeltaTruncated !== 'boolean') addDiagnostic(diagnostics, 'run-record.prompt-delta-truncated', 'promptDeltaTruncated must be a boolean.', `${path}.promptDeltaTruncated`);
    if (attempt.draftOmitted !== undefined && typeof attempt.draftOmitted !== 'boolean') addDiagnostic(diagnostics, 'run-record.draft-omitted', 'draftOmitted must be a boolean.', `${path}.draftOmitted`);
    if (attempt.responseSummary !== undefined && (typeof attempt.responseSummary !== 'string' || attempt.responseSummary.length > MAX_RESPONSE_SUMMARY_CHARS)) addDiagnostic(diagnostics, 'run-record.response-summary', `responseSummary must be a string of at most ${MAX_RESPONSE_SUMMARY_CHARS} characters.`, `${path}.responseSummary`);
    checkDiagnosticList(attempt.trigger, `${path}.trigger`, diagnostics);
    checkDiagnosticList(attempt.findings, `${path}.findings`, diagnostics);
    if (attempt.proposedOperationCount !== undefined && (!isNonNegativeInteger(attempt.proposedOperationCount) || attempt.proposedOperationCount > 100_000)) addDiagnostic(diagnostics, 'run-record.attempt-operation-count', 'proposedOperationCount must be a bounded non-negative integer.', `${path}.proposedOperationCount`);
    if (attempt.draftOperations !== undefined) checkOperations(attempt.draftOperations, `${path}.draftOperations`, record, `run-record-draft-${position}`, diagnostics);
    if (attempt.outcome !== undefined && !['committed', 'repair-requested', 'rejected', 'failed', 'cancelled'].includes(String(attempt.outcome))) addDiagnostic(diagnostics, 'run-record.attempt-outcome', 'Attempt outcome is invalid.', `${path}.outcome`);
    if (attempt.telemetry !== undefined) checkTelemetry(attempt.telemetry, `${path}.telemetry`, diagnostics);
  });
}

/** Validates the structured browser geometry review a client reports for a committed revision. */
export function validateRenderReview(value: unknown, path = '$.renderReview'): ValidationResult<RenderReviewResult> {
  const diagnostics: Diagnostic[] = [];
  if (!isRecord(value)) { addDiagnostic(diagnostics, 'run-record.review-shape', 'Render review must be an object.', path); return validationFailure(diagnostics); }
  if (!hasOnlyKeys(value, ['startedAt', 'durationMs', 'outcome', 'viewports', 'message'], path, diagnostics)) return validationFailure(diagnostics);
  timestampField(value.startedAt, `${path}.startedAt`, diagnostics);
  nonNegativeNumber(value.durationMs, `${path}.durationMs`, diagnostics, 3_600_000);
  if (!['passed', 'failed', 'error'].includes(String(value.outcome))) addDiagnostic(diagnostics, 'run-record.review-outcome', 'Review outcome is invalid.', `${path}.outcome`);
  if (value.message !== undefined && (typeof value.message !== 'string' || value.message.length > 2_000)) addDiagnostic(diagnostics, 'run-record.review-message', 'Review message must be a string of at most 2,000 characters.', `${path}.message`);
  if (!Array.isArray(value.viewports) || value.viewports.length > RENDER_REVIEW_WIDTHS.length) addDiagnostic(diagnostics, 'run-record.review-viewports', `Review lists at most ${RENDER_REVIEW_WIDTHS.length} viewports.`, `${path}.viewports`);
  else value.viewports.forEach((viewport, index) => {
    const vpath = `${path}.viewports[${index}]`;
    if (!isRecord(viewport)) { addDiagnostic(diagnostics, 'run-record.review-viewport', 'Viewport must be an object.', vpath); return; }
    if (!hasOnlyKeys(viewport, ['width', 'issues'], vpath, diagnostics)) return;
    if (!RENDER_REVIEW_WIDTHS.includes(viewport.width as number)) addDiagnostic(diagnostics, 'run-record.review-width', `Viewport width must be one of ${RENDER_REVIEW_WIDTHS.join(', ')}.`, `${vpath}.width`);
    if (!Array.isArray(viewport.issues) || viewport.issues.length > MAX_ISSUES_PER_VIEWPORT) { addDiagnostic(diagnostics, 'run-record.review-issues', `A viewport lists at most ${MAX_ISSUES_PER_VIEWPORT} issues.`, `${vpath}.issues`); return; }
    viewport.issues.forEach((issue, issueIndex) => {
      const ipath = `${vpath}.issues[${issueIndex}]`;
      if (!isRecord(issue)) { addDiagnostic(diagnostics, 'run-record.review-issue', 'Issue must be an object.', ipath); return; }
      if (!hasOnlyKeys(issue, ['code', 'width', 'nodeId'], ipath, diagnostics)) return;
      if (!GEOMETRY_ISSUE_CODES.includes(String(issue.code))) addDiagnostic(diagnostics, 'run-record.review-code', 'Issue code is invalid.', `${ipath}.code`);
      if (!RENDER_REVIEW_WIDTHS.includes(issue.width as number)) addDiagnostic(diagnostics, 'run-record.review-width', `Issue width must be one of ${RENDER_REVIEW_WIDTHS.join(', ')}.`, `${ipath}.width`);
      if (issue.nodeId !== undefined) requiredString(issue.nodeId, `${ipath}.nodeId`, diagnostics, 200);
    });
  });
  return diagnostics.length > 0 ? validationFailure(diagnostics) : validationOk(value as unknown as RenderReviewResult, diagnostics);
}

/** Headroom below the persisted cap so later small appends (timeline, phases) still fit. */
export const RECORD_SIZE_BUDGET = MAX_RUN_RECORD_BYTES - 64 * 1024;
/**
 * Draft operations are observability data: when a record would exceed its size budget they are dropped
 * (flagging `draftOmitted`), so recording them can never make a run unsaveable.
 */
export function fitRecordSize(record: AgentRunRecord, budget = RECORD_SIZE_BUDGET): void {
  const size = safeSerializedSize(record);
  if (size !== null && size <= budget) return;
  for (const attempt of record.attempts ?? []) {
    if (attempt.draftOperations) { delete attempt.draftOperations; attempt.draftOmitted = true; }
  }
}

/** Strictly validates persisted run data before it enters the application. */
export function validateAgentRunRecord(input: unknown): ValidationResult<AgentRunRecord> {
  const diagnostics = inspectJsonGraph(input, 1_000_000, 100);
  if (diagnostics.length > 0) return invalid(diagnostics);
  const size = safeSerializedSize(input);
  if (size === null || size > MAX_RUN_RECORD_BYTES) {
    addDiagnostic(diagnostics, 'limit.run-record-bytes', `Run record exceeds ${MAX_RUN_RECORD_BYTES} serialized bytes.`, '$');
    return invalid(diagnostics);
  }
  const keys = ['id', 'documentId', 'baseRevision', 'committedRevision', 'operations', 'userRequest', 'selectedNodeIds', 'resolvedContext', 'operationCapabilities', 'state', 'startedAt', 'finishedAt', 'batchId', 'validationResults', 'snapshotBefore', 'snapshotAfter', 'qaResults', 'designSystemContext', 'documentFragment', 'providerSelection', 'attempts', 'timeline', 'renderReview'];
  if (!isRecord(input)) { addDiagnostic(diagnostics, 'run-record.object', 'Run record must be an object.', '$'); return invalid(diagnostics); }
  if (!hasOnlyKeys(input, keys, '$', diagnostics)) return invalid(diagnostics);
  if (input.providerSelection !== undefined) {
    const parsed = validateProviderRunMetadata(input.providerSelection);
    if (!parsed.ok) addDiagnostic(diagnostics, parsed.code, parsed.message, '$.providerSelection');
  }
  if (typeof input.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id)) addDiagnostic(diagnostics, 'run-record.id', 'Run ID must be a UUID.', '$.id');
  requiredString(input.documentId, '$.documentId', diagnostics, 256);
  if (!isNonNegativeInteger(input.baseRevision)) addDiagnostic(diagnostics, 'run-record.revision', 'baseRevision must be a non-negative safe integer.', '$.baseRevision');
  if (input.committedRevision !== undefined && !isNonNegativeInteger(input.committedRevision)) addDiagnostic(diagnostics, 'run-record.revision', 'committedRevision must be a non-negative safe integer.', '$.committedRevision');
  requiredString(input.userRequest, '$.userRequest', diagnostics, 20_000);
  requiredString(input.startedAt, '$.startedAt', diagnostics, 100);
  if (!Array.isArray(input.selectedNodeIds) || input.selectedNodeIds.length > 10_000) addDiagnostic(diagnostics, 'run-record.selection', 'selectedNodeIds must be a bounded array.', '$.selectedNodeIds');
  else input.selectedNodeIds.forEach((id, index) => requiredString(id, `$.selectedNodeIds[${index}]`, diagnostics, 256));
  if (!Array.isArray(input.resolvedContext) || input.resolvedContext.length > 100) addDiagnostic(diagnostics, 'run-record.context', 'resolvedContext must be an array of at most 100 entries.', '$.resolvedContext');
  else input.resolvedContext.forEach((entry, index) => checkContext(entry, `$.resolvedContext[${index}]`, diagnostics));
  if (!Array.isArray(input.operationCapabilities) || input.operationCapabilities.length > 100) addDiagnostic(diagnostics, 'run-record.capabilities', 'operationCapabilities must be a bounded array.', '$.operationCapabilities');
  else input.operationCapabilities.forEach((capability, index) => requiredString(capability, `$.operationCapabilities[${index}]`, diagnostics, 128));
  if (!RUN_STATES.includes(input.state as RunState)) addDiagnostic(diagnostics, 'run-record.state', 'Run state is invalid.', '$.state');
  for (const field of ['startedAt', 'finishedAt'] as const) {
    if (input[field] !== undefined && (typeof input[field] !== 'string' || Number.isNaN(Date.parse(input[field] as string)))) addDiagnostic(diagnostics, 'run-record.timestamp', `${field} must be a valid timestamp.`, `$.${field}`);
  }
  for (const field of ['batchId', 'snapshotBefore', 'snapshotAfter'] as const) if (input[field] !== undefined) requiredString(input[field], `$.${field}`, diagnostics, 256);
  for (const field of ['validationResults', 'qaResults'] as const) {
    if (!Array.isArray(input[field]) || input[field].length > MAX_RUN_DIAGNOSTICS) addDiagnostic(diagnostics, 'run-record.diagnostics', `${field} must contain at most ${MAX_RUN_DIAGNOSTICS} diagnostics.`, `$.${field}`);
    else input[field].forEach((item, index) => checkDiagnostic(item, `$.${field}[${index}]`, diagnostics));
  }
  if (input.operations !== undefined) checkOperations(input.operations, '$.operations', input, input.batchId ?? 'run-record-validation', diagnostics);
  if (input.attempts !== undefined) checkAttempts(input.attempts, input, diagnostics);
  if (input.timeline !== undefined) {
    if (!Array.isArray(input.timeline) || input.timeline.length > MAX_TIMELINE_ENTRIES) addDiagnostic(diagnostics, 'run-record.timeline', `timeline must be an array of at most ${MAX_TIMELINE_ENTRIES} entries.`, '$.timeline');
    else input.timeline.forEach((entry, index) => checkTransition(entry, `$.timeline[${index}]`, true, diagnostics));
  }
  if (input.renderReview !== undefined) {
    const review = validateRenderReview(input.renderReview);
    if (!review.ok) diagnostics.push(...review.diagnostics);
  }
  if (input.designSystemContext !== undefined) {
    if (!isRecord(input.designSystemContext)) { addDiagnostic(diagnostics, 'run-record.design-system-context', 'Design-system context must be an object.', '$.designSystemContext'); return invalid(diagnostics); }
    if (!hasOnlyKeys(input.designSystemContext, ['policy', 'catalog'], '$.designSystemContext', diagnostics)) return invalid(diagnostics);
    checkPolicy(input.designSystemContext.policy, '$.designSystemContext.policy', diagnostics);
    if (!isRecord(input.designSystemContext.catalog) || Object.keys(input.designSystemContext.catalog).length > 2_000) addDiagnostic(diagnostics, 'run-record.catalog', 'Component catalog must be a bounded object.', '$.designSystemContext.catalog');
    else for (const [id, entry] of Object.entries(input.designSystemContext.catalog)) {
      const path = `$.designSystemContext.catalog.${id}`;
      if (!isRecord(entry)) { addDiagnostic(diagnostics, 'run-record.catalog-entry', 'Catalog entry must be an object.', path); continue; }
      if (!hasOnlyKeys(entry, ['semanticRole', 'description', 'usageRules'], path, diagnostics)) continue;
      requiredString(entry.semanticRole, `${path}.semanticRole`, diagnostics, 256);
      requiredString(entry.description, `${path}.description`, diagnostics, 2_000);
      if (!Array.isArray(entry.usageRules) || entry.usageRules.length > 100) addDiagnostic(diagnostics, 'run-record.catalog-rules', 'usageRules must be a bounded array.', `${path}.usageRules`);
      else entry.usageRules.forEach((rule, index) => requiredString(rule, `${path}.usageRules[${index}]`, diagnostics, 1_000));
    }
  }
  if (input.documentFragment !== undefined) checkFragment(input.documentFragment, '$.documentFragment', diagnostics);
  if (diagnostics.length > 0) return invalid(diagnostics);
  return validationOk(input as unknown as AgentRunRecord, diagnostics);
}
