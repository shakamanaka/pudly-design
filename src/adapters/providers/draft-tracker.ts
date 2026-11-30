import type { CodingAgentEvent, OperationType } from '../../domain/types.js';
import { normalizeWireOperation } from '../codex/protocol.js';
import { createOperationStream, type OperationStream } from './streaming-operations.js';

export type DraftEvent = Extract<CodingAgentEvent, { type: 'operation-draft' | 'draft-reset' | 'draft-broken' }>;

/**
 * Turns streamed JSON text chunks of one or more provider attempts into live draft events. Purely observational:
 * it never throws, and a draft that cannot be normalized is marked broken once for its provider attempt.
 */
export function createDraftTracker(runId: string, capabilities: readonly OperationType[]) {
  let providerAttempt = -1;
  let stream: OperationStream | undefined;
  let broken = false;
  let index = 0;
  return {
    /** Begins a provider attempt; every attempt after the first resets the draft. */
    startAttempt(): DraftEvent[] {
      const reset = providerAttempt >= 0;
      providerAttempt += 1;
      stream = createOperationStream();
      broken = false;
      index = 0;
      return reset ? [{ type: 'draft-reset', runId, providerAttempt, reason: 'provider-retry' }] : [];
    },
    push(chunk: string): DraftEvent[] {
      if (!stream || broken) return [];
      const out: DraftEvent[] = [];
      let raws: unknown[];
      try { raws = stream.push(chunk); } catch { raws = []; }
      for (const raw of raws) {
        const normalized = normalizeWireOperation(raw, capabilities, index);
        if (!normalized.ok) { broken = true; out.push({ type: 'draft-broken', runId, providerAttempt }); return out; }
        out.push({ type: 'operation-draft', runId, providerAttempt, index, operation: normalized.operation });
        index += 1;
      }
      if (stream.state === 'broken') { broken = true; out.push({ type: 'draft-broken', runId, providerAttempt }); }
      return out;
    },
  };
}
export type DraftTracker = ReturnType<typeof createDraftTracker>;

/**
 * Incrementally reads Claude Code stream-json stdout (with --include-partial-messages). Each `StructuredOutput`
 * tool_use block opens a provider attempt; its `input_json_delta` chunks feed that attempt's draft.
 */
export function createClaudeDraftReader(runId: string, capabilities: readonly OperationType[]) {
  const tracker = createDraftTracker(runId, capabilities);
  let buffer = '';
  let active = new Set<number>();
  const handle = (line: string): DraftEvent[] => {
    if (!line.trim()) return [];
    let event: unknown;
    try { event = JSON.parse(line); } catch { return []; }
    if (event === null || typeof event !== 'object' || (event as { type?: unknown }).type !== 'stream_event') return [];
    const inner = (event as { event?: unknown }).event as Record<string, unknown> | undefined;
    if (!inner || typeof inner !== 'object') return [];
    if (inner.type === 'message_start') { active = new Set(); return []; }
    if (inner.type === 'content_block_start' && typeof inner.index === 'number') {
      const block = inner.content_block as Record<string, unknown> | undefined;
      if (block?.type === 'tool_use' && block.name === 'StructuredOutput') { active.add(inner.index); return tracker.startAttempt(); }
      return [];
    }
    if (inner.type === 'content_block_delta' && typeof inner.index === 'number' && active.has(inner.index)) {
      const delta = inner.delta as Record<string, unknown> | undefined;
      if (delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') return tracker.push(delta.partial_json);
    }
    return [];
  };
  return {
    /** Feeds one complete stdout line. */
    feedLine(line: string): DraftEvent[] { return handle(line); },
    feed(chunk: string): DraftEvent[] {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      return lines.flatMap(handle);
    },
  };
}
