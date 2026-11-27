import { applyOperationStep } from './operations.js';
import { validateDocument } from './document.js';
import type { DesignDocument, Diagnostic, Operation, OperationBatch } from './types.js';

export const MAX_REPLAY_OPERATIONS = 500;

export class ReplayError extends Error {
  readonly index: number;
  readonly diagnostics: Diagnostic[];
  constructor(index: number, diagnostics: Diagnostic[]) {
    super(`Replay step ${index} is invalid: ${diagnostics[0]?.message ?? 'unknown error'}`);
    this.name = 'ReplayError';
    this.index = index;
    this.diagnostics = diagnostics;
  }
}

export type ReplayStep = { index: number; document: DesignDocument };

/**
 * Applies operations one at a time (O(n) applications) and yields the document after each.
 * Validation after every step matches applyBatch. `base` is never mutated.
 * Each yielded document is an independent structuredClone, so retaining all steps costs
 * O(n * documentSize) memory; callers cap replays at MAX_REPLAY_OPERATIONS.
 * Yielded documents keep base.revision: replay does not bump revision bookkeeping.
 * Step index i is the document after operations[i] (0-based). A base that fails validation
 * throws ReplayError with index -1.
 */
export function* replaySteps(base: DesignDocument, operations: Operation[]): Generator<ReplayStep, void, undefined> {
  if (operations.length > MAX_REPLAY_OPERATIONS) {
    throw new ReplayError(MAX_REPLAY_OPERATIONS, [{ code: 'replay.limit', message: `Replay is limited to ${MAX_REPLAY_OPERATIONS} operations.`, severity: 'error' }]);
  }
  const start = validateDocument(base);
  if (!start.ok) throw new ReplayError(-1, start.diagnostics);
  const draft = structuredClone(start.value);
  const batch: OperationBatch = {
    id: 'replay',
    documentId: draft.id,
    expectedRevision: draft.revision,
    source: 'inspector',
    capabilitySet: [],
    operations,
  };
  for (const [index, operation] of operations.entries()) {
    const result = applyOperationStep(draft, operation, index, batch);
    if (result.diagnostic !== undefined) throw new ReplayError(index, [result.diagnostic]);
    const check = validateDocument(draft);
    if (!check.ok) throw new ReplayError(index, check.diagnostics.map((d) => ({ ...d, operationIndex: index })));
    yield { index, document: structuredClone(draft) };
  }
}
