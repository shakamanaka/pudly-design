import type { ProviderPayloadDiagnostic, ProviderTelemetry } from '../../domain/types.js';
import { MAX_FORMAT_RETRY_COUNT, MAX_FORMAT_RETRY_PAYLOADS, MAX_PAYLOAD_CONTEXT_CHARS, MAX_PAYLOAD_ERROR_CHARS, MAX_PAYLOAD_TAIL_CHARS } from '../../domain/run-record.js';
import { compactTelemetry, pickUsage, reportedNumber, reportedSessionId } from './shared.js';

const STRUCTURED_OUTPUT_TOOL = 'StructuredOutput';
const MAX_RETRY_MESSAGES = 10;
const MAX_RETRY_MESSAGE_CHARS = 500;
/** Streamed StructuredOutput input is kept per tool_use block only up to this size; larger blocks are counted, not stored. */
export const MAX_PAYLOAD_CAPTURE_BYTES = 2 * 1024 * 1024;

/** Memory bound across attempts: diagnostics keep at most 10 payloads, so later attempts need no capture. */
const MAX_CAPTURED_ATTEMPTS = 20;

type PayloadCapture = { chunks: string[]; storedBytes: number; totalBytes: number; truncated: boolean };

function appendPartial(capture: PayloadCapture, partial: string): void {
  const bytes = Buffer.byteLength(partial, 'utf8');
  capture.totalBytes += bytes;
  if (capture.truncated || capture.storedBytes + bytes > MAX_PAYLOAD_CAPTURE_BYTES) { capture.truncated = true; return; }
  capture.chunks.push(partial);
  capture.storedBytes += bytes;
}

/** Bounded diagnostic for one rejected attempt: size, parse error and position, a window around it, and the tail. */
export function diagnosePayload(capture: PayloadCapture, rejection: string): ProviderPayloadDiagnostic | undefined {
  if (capture.totalBytes === 0) return undefined;
  const raw = capture.chunks.join('');
  const tail = raw.slice(-MAX_PAYLOAD_TAIL_CHARS);
  const base = { bytes: capture.totalBytes, tail };
  if (capture.truncated) return { ...base, error: `Payload exceeded the ${MAX_PAYLOAD_CAPTURE_BYTES} byte capture limit; only its prefix was kept.`, context: raw.slice(0, MAX_PAYLOAD_CONTEXT_CHARS), tail: '' };
  try {
    JSON.parse(raw);
    const reason = rejection.trim().replace(/\s+/g, ' ') || 'Structured output was rejected.';
    return { ...base, error: `Payload is valid JSON but was rejected: ${reason}`.slice(0, MAX_PAYLOAD_ERROR_CHARS), context: raw.slice(0, MAX_PAYLOAD_CONTEXT_CHARS) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const reported = /position (\d+)/.exec(message)?.[1];
    const position = reported === undefined ? undefined : Math.min(Number(reported), raw.length);
    // The window sits mostly before the error, where an early-closed bracket shows.
    const start = position === undefined ? 0 : Math.max(0, position - Math.floor(MAX_PAYLOAD_CONTEXT_CHARS * 2 / 3));
    return { ...base, error: message.slice(0, MAX_PAYLOAD_ERROR_CHARS), ...(position === undefined ? {} : { position }), context: raw.slice(start, start + MAX_PAYLOAD_CONTEXT_CHARS) };
  }
}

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
export type ClaudeTelemetryReader = { feedLine(line: string): void; finish(wallClockMs?: number): ProviderTelemetry | undefined };

/** Incremental form of parseClaudeTelemetry: feed every stdout line as it arrives, then call finish(). */
export function createClaudeTelemetryReader(): ClaudeTelemetryReader {
  const attemptIds: string[] = [];
  const results = new Map<string, { text: string; isError: boolean }>();
  const captures = new Map<string, PayloadCapture>();
  let blocks = new Map<number, PayloadCapture>();
  let result: Record<string, unknown> | undefined;
  function feedLine(line: string): void {
    if (!line.trim()) return;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { return; }
    const event = asRecord(parsed);
    if (!event) return;
    if (event.type === 'stream_event') {
      const inner = asRecord(event.event);
      if (inner?.type === 'message_start') blocks = new Map();
      else if (inner?.type === 'content_block_start' && typeof inner.index === 'number') {
        const block = asRecord(inner.content_block);
        if (block?.type === 'tool_use' && block.name === STRUCTURED_OUTPUT_TOOL && typeof block.id === 'string' && (captures.has(block.id) || captures.size < MAX_CAPTURED_ATTEMPTS)) {
          const capture: PayloadCapture = captures.get(block.id) ?? { chunks: [], storedBytes: 0, totalBytes: 0, truncated: false };
          captures.set(block.id, capture); blocks.set(inner.index, capture);
        }
      } else if (inner?.type === 'content_block_delta' && typeof inner.index === 'number') {
        const delta = asRecord(inner.delta);
        const capture = blocks.get(inner.index);
        if (capture && delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') appendPartial(capture, delta.partial_json);
      }
    } else if (event.type === 'assistant') {
      for (const block of contentBlocks(event)) {
        if (block.type === 'tool_use' && block.name === STRUCTURED_OUTPUT_TOOL && typeof block.id === 'string' && !attemptIds.includes(block.id)) attemptIds.push(block.id);
      }
    } else if (event.type === 'user') {
      for (const block of contentBlocks(event)) {
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') results.set(block.tool_use_id, { text: resultText(block.content), isError: block.is_error === true });
      }
    } else if (event.type === 'result') result = event;
  }
  function finish(wallClockMs?: number): ProviderTelemetry | undefined {
  const attempts = attemptIds.length;
  const exhausted = result?.subtype === 'error_max_structured_output_retries';
  const retryCount = Math.min(exhausted ? attempts : Math.max(attempts - 1, 0), MAX_FORMAT_RETRY_COUNT);
  const messages: string[] = [];
  const payloads: ProviderPayloadDiagnostic[] = [];
  attemptIds.forEach((id, position) => {
    const outcome = results.get(id);
    if (!outcome || messages.length >= MAX_RETRY_MESSAGES) return;
    // A rejection is an explicit error, or any result that was followed by another attempt.
    if (!(outcome.isError || position < attempts - 1)) return;
    messages.push((outcome.text.trim() || 'Structured output was rejected.').slice(0, MAX_RETRY_MESSAGE_CHARS));
    const capture = captures.get(id);
    const diagnostic = capture && payloads.length < MAX_FORMAT_RETRY_PAYLOADS ? diagnosePayload(capture, outcome.text) : undefined;
    if (diagnostic) payloads.push(diagnostic);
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
    ...(retryCount > 0 ? { formatRetries: { count: retryCount, messages, ...(payloads.length > 0 ? { payloads } : {}) } } : {}),
  });
  }
  return { feedLine, finish };
}

export function parseClaudeTelemetry(stdout: string, wallClockMs?: number): ProviderTelemetry | undefined {
  const reader = createClaudeTelemetryReader();
  for (const line of stdout.split(/\r?\n/)) reader.feedLine(line);
  return reader.finish(wallClockMs);
}
