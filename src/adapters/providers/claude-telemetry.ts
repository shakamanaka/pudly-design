import type { ProviderTelemetry } from '../../domain/types.js';
import { MAX_FORMAT_RETRY_COUNT } from '../../domain/run-record.js';
import { compactTelemetry, pickUsage, reportedNumber, reportedSessionId } from './shared.js';

const STRUCTURED_OUTPUT_TOOL = 'StructuredOutput';
const MAX_RETRY_MESSAGES = 10;
const MAX_RETRY_MESSAGE_CHARS = 500;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function contentBlocks(event: Record<string, unknown>): Record<string, unknown>[] {
  const content = asRecord(event.message)?.content;
  return Array.isArray(content) ? content.map(asRecord).filter((block): block is Record<string, unknown> => block !== undefined) : [];
}
/** Tool-result content may be a string or an array of text blocks. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => asRecord(part)).map(part => (part && typeof part.text === 'string' ? part.text : '')).filter(Boolean).join('\n');
}

/**
 * Reads telemetry from a Claude Code stream-json transcript without ever throwing: unparseable lines are skipped
 * and only values the CLI itself reported are kept.
 */
export function parseClaudeTelemetry(stdout: string, wallClockMs?: number): ProviderTelemetry | undefined {
  // Retries are structural: every StructuredOutput tool_use is one attempt, so the wording of the CLI's
  // acknowledgement never matters. The first attempt is not a retry.
  const attemptIds: string[] = [];
  const results = new Map<string, { text: string; isError: boolean }>();
  let result: Record<string, unknown> | undefined;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { continue; }
    const event = asRecord(parsed);
    if (!event) continue;
    if (event.type === 'assistant') {
      for (const block of contentBlocks(event)) {
        if (block.type === 'tool_use' && block.name === STRUCTURED_OUTPUT_TOOL && typeof block.id === 'string' && !attemptIds.includes(block.id)) attemptIds.push(block.id);
      }
    } else if (event.type === 'user') {
      for (const block of contentBlocks(event)) {
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') results.set(block.tool_use_id, { text: resultText(block.content), isError: block.is_error === true });
      }
    } else if (event.type === 'result') result = event;
  }
  const attempts = attemptIds.length;
  const exhausted = result?.subtype === 'error_max_structured_output_retries';
  const retryCount = Math.min(exhausted ? attempts : Math.max(attempts - 1, 0), MAX_FORMAT_RETRY_COUNT);
  const messages: string[] = [];
  attemptIds.forEach((id, position) => {
    const outcome = results.get(id);
    if (!outcome || messages.length >= MAX_RETRY_MESSAGES) return;
    // A rejection is an explicit error, or any result that was followed by another attempt.
    if (outcome.isError || position < attempts - 1) messages.push((outcome.text.trim() || 'Structured output was rejected.').slice(0, MAX_RETRY_MESSAGE_CHARS));
  });
  const usageSource = asRecord(result?.usage);
  const usage = pickUsage(usageSource, {
    input_tokens: 'inputTokens', cache_read_input_tokens: 'cachedInputTokens', cache_creation_input_tokens: 'cacheWriteInputTokens', output_tokens: 'outputTokens',
  });
  const thinking = reportedNumber(asRecord(usageSource?.output_tokens_details)?.thinking_tokens);
  const costUsd = reportedNumber(result?.total_cost_usd);
  const providerDurationMs = reportedNumber(result?.duration_ms);
  const providerSessionId = reportedSessionId(result?.session_id);
  return compactTelemetry({
    ...(usage || thinking !== undefined ? { usage: { ...usage, ...(thinking !== undefined ? { reasoningOutputTokens: thinking } : {}) } } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(providerDurationMs !== undefined ? { providerDurationMs } : {}),
    ...(wallClockMs !== undefined ? { wallClockMs } : {}),
    ...(providerSessionId !== undefined ? { providerSessionId } : {}),
    ...(retryCount > 0 ? { formatRetries: { count: retryCount, messages } } : {}),
  });
}
