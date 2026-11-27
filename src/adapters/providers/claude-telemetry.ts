import type { ProviderTelemetry } from '../../domain/types.js';
import { compactTelemetry, pickUsage, reportedNumber, reportedSessionId } from './shared.js';

const STRUCTURED_OUTPUT_TOOL = 'StructuredOutput';
const SUCCESS_ACKNOWLEDGEMENT = /provided successfully/i;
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
export function parseClaudeTelemetry(stdout: string): ProviderTelemetry | undefined {
  const structuredToolIds = new Set<string>();
  const messages: string[] = [];
  let retryCount = 0;
  let result: Record<string, unknown> | undefined;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { continue; }
    const event = asRecord(parsed);
    if (!event) continue;
    if (event.type === 'assistant') {
      for (const block of contentBlocks(event)) {
        if (block.type === 'tool_use' && block.name === STRUCTURED_OUTPUT_TOOL && typeof block.id === 'string') structuredToolIds.add(block.id);
      }
    } else if (event.type === 'user') {
      for (const block of contentBlocks(event)) {
        if (block.type !== 'tool_result' || typeof block.tool_use_id !== 'string' || !structuredToolIds.has(block.tool_use_id)) continue;
        const text = resultText(block.content);
        if (block.is_error !== true && SUCCESS_ACKNOWLEDGEMENT.test(text)) continue;
        retryCount += 1;
        if (messages.length < MAX_RETRY_MESSAGES) messages.push((text.trim() || 'Structured output was rejected.').slice(0, MAX_RETRY_MESSAGE_CHARS));
      }
    } else if (event.type === 'result') result = event;
  }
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
    ...(providerSessionId !== undefined ? { providerSessionId } : {}),
    ...(retryCount > 0 ? { formatRetries: { count: retryCount, messages } } : {}),
  });
}
