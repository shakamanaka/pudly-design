import { assessPageComposition } from './design-quality';
import type { ProviderConnectionService, ProviderSelection } from '../domain/providers';
import { createHash, randomUUID } from 'node:crypto';
import {
  applyBatch, createDocument, DEFAULT_OPERATION_CAPABILITIES, parseBatch, validateDocument, validateDesignSystem, DEFAULT_DESIGN_SYSTEM_POLICY,
} from '../domain/index';
import { CodingAgentError } from '../domain/agent-error';
import { validateRenderReview } from '../domain/index';
import { fitRecordSize, isValidProviderTelemetry, MAX_PROMPT_DELTA_CHARS, MAX_RESPONSE_SUMMARY_CHARS } from '../domain/run-record';
import type {
  AgentRunRecord, AgentRunStore, ApplyResult, CodingAgent, DesignDocument, DesignExporter, DesignPersistence, Diagnostic,
  ExportResult, Operation, PersistedProjectEnvelope, RenderReviewResult, RunAttempt, RunAttemptKind, RunAttemptOutcome, RunEvent, RunState, SnapshotRecord,
} from '../domain/index';
import { MAX_PROMPT_ARTIFACT_BYTES, type RunArtifactStore } from './run-artifacts';
import { sealEnvelope } from './integrity';
import { buildContext, collectSubtree } from './context';
import { offerImages, type ImageBankSource } from './image-bank';
import { bankAssetId } from '../domain/image-bank';
import type { CodingAgentEvent as CodingAgentEventLike } from '../domain/types';
import type { ProjectLibrary, ProjectSummary } from './project-library';

export interface ProjectPersistence extends DesignPersistence {
  loadCurrent(): Promise<PersistedProjectEnvelope | null>;
  select(id: string): Promise<void>;
  listProjects?(): Promise<ProjectSummary[]>;
  previewProject?(id: string): Promise<DesignDocument>;
  removeProject?(id: string): Promise<void>;
}
export class ApplicationError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'ApplicationError'; }
}
/** Live, unvalidated draft of the attempt in progress. In memory only: never persisted, exported or put in history. */
type RunDraft = { attemptIndex: number; providerAttempt: number; operations: Operation[]; broken: boolean; resets: number; live: boolean };
export type RunDraftView = { attemptIndex: number; providerAttempt: number; total: number; operations: Operation[]; broken: boolean; resets: number; live: boolean; state: RunState };
const MAX_DRAFT_OPERATIONS = 500;
type ManagedRun = { draft?: RunDraft; agent?: CodingAgent; record: AgentRunRecord; events: RunEvent[]; abort: AbortController; renderTimer?: ReturnType<typeof setTimeout>; activeAttemptId?: string; stateSequence?: Promise<void> };
const terminal = new Set<RunState>(['SUCCEEDED', 'FAILED', 'CANCELLED', 'ROLLED_BACK']);
const baseCreationKinds: readonly string[] = ['frame', 'group', 'text', 'component-instance', 'vector'];
const timestamp = (): string => new Date().toISOString();
const diagnostic = (code: string, message: string): Diagnostic => ({ code, message, severity: 'error' });

class MemoryRunStore implements AgentRunStore {
  private readonly records = new Map<string, AgentRunRecord>();
  async loadAll(): Promise<AgentRunRecord[]> { return [...this.records.values()].map(record => structuredClone(record)); }
  async save(record: AgentRunRecord): Promise<void> { this.records.set(record.id, structuredClone(record)); }
}

export class ProjectService implements ProjectLibrary {
  private current: PersistedProjectEnvelope | null = null;
  private recoveryError: ApplicationError | null = null;
  private runRecoveryError: ApplicationError | null = null;
  private sequence: Promise<void> = Promise.resolve();
  private readonly runs = new Map<string, ManagedRun>();
  private readonly exporters = new Map<ExportResult['target'], DesignExporter>();
  private imageBank: ImageBankSource | null = null;

  private constructor(private readonly persistence: ProjectPersistence, private readonly agent: CodingAgent, private readonly runStore: AgentRunStore, private readonly providers?: ProviderConnectionService, private readonly artifacts?: RunArtifactStore) {}

  static async open(persistence: ProjectPersistence, agent: CodingAgent, runStore: AgentRunStore = new MemoryRunStore(), providers?: ProviderConnectionService, artifacts?: RunArtifactStore): Promise<ProjectService> {
    const service = new ProjectService(persistence, agent, runStore, providers, artifacts);
    try { service.current = await persistence.loadCurrent(); }
    catch { service.recoveryError = new ApplicationError('project.recovery', 'The saved project could not be reopened. Its file was preserved. Create a new project to continue, or repair the original saved file.'); }
    try {
      for (const record of await runStore.loadAll()) {
        if (!terminal.has(record.state)) {
          const project = service.current?.document.id === record.documentId ? service.current : null;
          const entry = project?.history.undoableEntries.find(item => item.runId === record.id || item.batchId === record.batchId);
          const transition = record.batchId ? project?.history.auditTransitions.find(item => item.kind === 'commit' && item.batchId === record.batchId) : undefined;
          const committedRevision = record.committedRevision ?? entry?.afterRevision ?? transition?.toRevision;
          record.state = 'FAILED';
          record.finishedAt = timestamp();
          const openAttempt = record.attempts?.at(-1);
          if (openAttempt && openAttempt.finishedAt === undefined) { openAttempt.outcome ??= 'failed'; openAttempt.finishedAt = record.finishedAt; }
          (record.timeline ??= []).push({ state: 'FAILED', at: record.finishedAt, ...(openAttempt ? { attemptIndex: openAttempt.index } : {}) });
          const issue = diagnostic('run.interrupted', 'This generation was interrupted by an application restart. It will not be rerun.');
          record.validationResults.push(issue);
          if (committedRevision !== undefined) record.committedRevision = committedRevision;
          await runStore.save(record);
        }
        service.runs.set(record.id, { record: structuredClone(record), events: [], abort: new AbortController() });
      }
    } catch (error) {
      service.runRecoveryError = new ApplicationError('run.recovery', `Saved generation records could not be recovered. The saved design can still be edited; generation is disabled until the records are repaired. Record files were preserved.${error instanceof Error ? ` ${error.message}` : ''}`);
    }
    return service;
  }

  getProject(): PersistedProjectEnvelope | null {
    if (this.recoveryError) throw this.recoveryError;
    return structuredClone(this.current);
  }
  getCapabilities(): { operationTypes: string[]; exportTargets: ExportResult['target'][]; nodeKinds: string[] } {
    return { operationTypes: [...DEFAULT_OPERATION_CAPABILITIES], exportTargets: [...this.exporters.keys()], nodeKinds: [...this.creationKinds()] };
  }
  /** Node kinds the canvas can render for new nodes. `image` is advertised only while the curated bank has available entries. */
  private creationKinds(): Set<string> { return new Set([...baseCreationKinds, ...(this.imageBank?.entries().length ? ['image'] : [])]); }
  setImageBank(source: ImageBankSource | null): void { this.imageBank = source; }
  registerExporter(target: ExportResult['target'], exporter: DesignExporter): void { this.exporters.set(target, exporter); }

  async listProjects(): Promise<ProjectSummary[]> {
    if (!this.persistence.listProjects) throw new ApplicationError('project.library_unavailable', 'Project discovery is unavailable for this persistence adapter.');
    return this.persistence.listProjects();
  }

  async previewProject(id: string): Promise<DesignDocument> {
    if (!this.persistence.previewProject) throw new ApplicationError('project.library_unavailable', 'Project previews are unavailable for this persistence adapter.');
    return this.persistence.previewProject(id);
  }

  async openProject(id: string): Promise<PersistedProjectEnvelope> {
    return this.serial(async () => {
      this.assertNoActiveRun();
      const project = await this.persistence.load(id);
      if (!project) throw new ApplicationError('project.missing', 'The saved project could not be found.');
      await this.persistence.select(id);
      this.current = structuredClone(project);
      this.recoveryError = null;
      return structuredClone(project);
    });
  }

  async removeProject(id: string): Promise<PersistedProjectEnvelope | null> {
    if (!this.persistence.removeProject) throw new ApplicationError('project.library_unavailable', 'Project removal is unavailable for this persistence adapter.');
    return this.serial(async () => {
      this.assertNoActiveRun();
      const removesCurrent = this.current?.document.id === id;
      await this.persistence.removeProject!(id);
      if (removesCurrent) {
        this.current = null;
        this.recoveryError = null;
      }
      return structuredClone(this.current);
    });
  }

  async createProject(name: string): Promise<PersistedProjectEnvelope> {
    if (typeof name !== 'string' || !name.trim() || name.length > 120) throw new ApplicationError('project.name', 'Enter a project name of 1–120 characters.');
    return this.serial(async () => {
      if ([...this.runs.values()].some(run => !terminal.has(run.record.state))) throw new ApplicationError('run.busy', 'Finish or cancel the current generation before creating a project.');
      const next = sealEnvelope({ formatVersion: 1, document: createDocument(name.trim(), randomUUID(), randomUUID()), history: { undoableEntries: [], cursor: 0, auditTransitions: [], snapshots: [] }, appliedBatchIds: [], integrityHash: '' });
      await this.persistence.saveAtomically(next, 0);
      await this.persistence.select(next.document.id);
      this.current = next;
      this.recoveryError = null;
      return structuredClone(next);
    });
  }

  async apply(input: unknown): Promise<{ result: ApplyResult; project: PersistedProjectEnvelope }> {
    // Capture validated JSON data before awaiting the sequencer, so a caller
    // cannot alter a queued batch while an earlier save is pending.
    const parsed = parseBatch(input);
    const captured = parsed.ok ? structuredClone(parsed.value) : undefined;
    return this.serial(async () => {
      if (captured) return this.commit(captured);
      const current = this.requireProject();
      return {
        result: { status: 'rejected', batchId: 'invalid', revision: current.document.revision, diagnostics: [parsed.diagnostics[0] ?? diagnostic('batch.invalid', 'Invalid operation batch.'), ...parsed.diagnostics.slice(1)] },
        project: structuredClone(current),
      };
    });
  }

  private async commit(input: unknown, allowedNodeIds?: readonly string[], allowedPageIds?: readonly string[]): Promise<{ result: ApplyResult; project: PersistedProjectEnvelope }> {
    const current = this.requireProject();
    const parsed = parseBatch(input);
    if (!parsed.ok) return { result: { status: 'rejected', batchId: 'invalid', revision: current.document.revision, diagnostics: [parsed.diagnostics[0] ?? diagnostic('batch.invalid', 'Invalid operation batch.'), ...parsed.diagnostics.slice(1)] }, project: structuredClone(current) };
    const batch = parsed.value;
    const result = applyBatch(current.document, batch, current.appliedBatchIds, allowedNodeIds ? { allowedNodeIds, ...(allowedPageIds ? { allowedPageIds } : {}) } : undefined);
    if (result.status === 'rejected') return { result, project: structuredClone(current) };
    const next = structuredClone(current);
    next.document = result.document;
    const time = timestamp();
    next.history.undoableEntries = next.history.undoableEntries.slice(0, next.history.cursor);
    next.history.undoableEntries.push({ batchId: batch.id, beforeRevision: current.document.revision, afterRevision: result.revision, operations: structuredClone(batch.operations), inverseOperations: result.inverseOperations, source: batch.source, timestamp: time, ...(batch.runId ? { runId: batch.runId } : {}) });
    next.history.cursor = next.history.undoableEntries.length;
    next.history.auditTransitions.push({ id: randomUUID(), kind: 'commit', fromRevision: current.document.revision, toRevision: result.revision, batchId: batch.id, timestamp: time });
    next.history.snapshots.push(this.autoSnapshot(`before-${batch.id}`, current, time), this.autoSnapshot(`after-${batch.id}`, next, time));
    next.appliedBatchIds.push(batch.id);
    await this.publish(next, current.document.revision);
    return { result: structuredClone(result), project: structuredClone(this.requireProject()) };
  }

  async undo(expectedRevision: number): Promise<PersistedProjectEnvelope> { return this.historyMove('undo', expectedRevision); }
  async redo(expectedRevision: number): Promise<PersistedProjectEnvelope> { return this.historyMove('redo', expectedRevision); }

  private async historyMove(kind: 'undo' | 'redo', expectedRevision: number): Promise<PersistedProjectEnvelope> {
    return this.serial(async () => {
      const current = this.atRevision(expectedRevision);
      const cursor = current.history.cursor;
      const entry = current.history.undoableEntries[kind === 'undo' ? cursor - 1 : cursor];
      if (!entry) throw new ApplicationError('history.empty', `Nothing to ${kind}.`);
      const saved = current.history.snapshots.find(snapshot => snapshot.id === `${kind === 'undo' ? 'before' : 'after'}-${entry.batchId}`);
      if (!saved) throw new ApplicationError('history.missing', 'Recovery snapshot is missing. The current design was preserved.');
      const next = structuredClone(current);
      next.document = structuredClone(saved.document);
      next.document.revision = current.document.revision + 1;
      next.history.cursor += kind === 'undo' ? -1 : 1;
      next.history.auditTransitions.push({ id: randomUUID(), kind, fromRevision: current.document.revision, toRevision: next.document.revision, entryId: entry.batchId, timestamp: timestamp() });
      await this.publish(next, current.document.revision);
      return structuredClone(this.requireProject());
    });
  }

  async snapshot(label: string, expectedRevision: number): Promise<PersistedProjectEnvelope> {
    if (typeof label !== 'string' || !label.trim() || label.length > 120) throw new ApplicationError('snapshot.label', 'Enter a snapshot name of 1–120 characters.');
    return this.serial(async () => {
      const current = this.atRevision(expectedRevision);
      const next = structuredClone(current);
      next.history.snapshots.push({ id: randomUUID(), label: label.trim(), revision: current.document.revision, timestamp: timestamp(), document: structuredClone(current.document) });
      await this.publish(next, expectedRevision);
      return structuredClone(this.requireProject());
    });
  }

  async restore(id: string, expectedRevision: number): Promise<PersistedProjectEnvelope> {
    return this.serial(async () => {
      const current = this.atRevision(expectedRevision);
      const saved = current.history.snapshots.find(snapshot => snapshot.id === id);
      if (!saved) throw new ApplicationError('snapshot.missing', 'Snapshot was not found.');
      const next = structuredClone(current);
      next.document = structuredClone(saved.document);
      next.document.revision = current.document.revision + 1;
      const batchId = randomUUID();
      const time = timestamp();
      next.history.undoableEntries = next.history.undoableEntries.slice(0, next.history.cursor);
      next.history.undoableEntries.push({ batchId, beforeRevision: current.document.revision, afterRevision: next.document.revision, operations: [], inverseOperations: [], source: 'system', timestamp: time });
      next.history.cursor = next.history.undoableEntries.length;
      next.history.snapshots.push(this.autoSnapshot(`before-${batchId}`, current, time), this.autoSnapshot(`after-${batchId}`, next, time));
      next.history.auditTransitions.push({ id: randomUUID(), kind: 'restore', fromRevision: current.document.revision, toRevision: next.document.revision, entryId: id, timestamp: time });
      await this.publish(next, expectedRevision);
      return structuredClone(this.requireProject());
    });
  }

  async startRun(prompt: string, selectedNodeIds: string[], expectedRevision: number, pageId?: string, selection?: ProviderSelection): Promise<{ runId: string }> {
    const selectionSnapshot = selection ? structuredClone(selection) : undefined;
    if (this.runRecoveryError) throw this.runRecoveryError;
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 20000) throw new ApplicationError('prompt.invalid', 'Enter a request of 1–20,000 characters.');
    return this.serial(async () => {
      const project = this.atRevision(expectedRevision);
      if ([...this.runs.values()].some(run => !terminal.has(run.record.state))) throw new ApplicationError('run.busy', 'A generation is already in progress.');
      if (this.providers && !selectionSnapshot) throw new ApplicationError('provider.selection.required', 'Choose and verify a provider connection, model, and effort.');
      if (selectionSnapshot && !this.providers) throw new ApplicationError('provider.unavailable', 'Provider connections are unavailable on this server.');
      const resolved = selectionSnapshot && this.providers ? await this.providers.resolve(selectionSnapshot) : undefined;
      const id = randomUUID();
      const context = buildContext(project.document, id, prompt.trim(), selectedNodeIds, [...DEFAULT_OPERATION_CAPABILITIES], pageId, this.imageBank ? offerImages(this.imageBank.entries(), prompt.trim()) : []);
      const queuedAt = timestamp();
      const record: AgentRunRecord = { id, documentId: project.document.id, baseRevision: project.document.revision, userRequest: prompt.trim(), selectedNodeIds: [...selectedNodeIds], resolvedContext: context.resolvedContext, operationCapabilities: context.operationCapabilities, state: 'QUEUED', startedAt: queuedAt, validationResults: [], qaResults: [], attempts: [], timeline: [{ state: 'QUEUED', at: queuedAt }], designSystemContext: structuredClone(context.designSystemContext), documentFragment: structuredClone(context.documentFragment) };
      if (resolved) record.providerSelection = structuredClone(resolved.metadata);
      const managed: ManagedRun = { agent: resolved?.agent ?? this.agent, record, events: [], abort: new AbortController() };
      await this.runStore.save(record);
      this.runs.set(id, managed);
      managed.events.push({ type: 'state', runId: id, state: 'QUEUED', at: queuedAt });
      void this.execute(managed, context).catch(error => this.fail(managed, error));
      return { runId: id };
    });
  }

  listRuns(): AgentRunRecord[] {
    if (this.runRecoveryError) throw this.runRecoveryError;
    const documentId = this.current?.document.id;
    return [...this.runs.values()]
      .filter(run => run.record.documentId === documentId)
      .map(run => structuredClone(run.record))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  getRun(id: string): { run: AgentRunRecord; events: RunEvent[] } {
    const managed = this.requireRun(id);
    return { run: structuredClone(managed.record), events: structuredClone(managed.events) };
  }

  async cancelRun(id: string): Promise<AgentRunRecord> {
    const managed = this.requireRun(id);
    if (terminal.has(managed.record.state) || managed.record.committedRevision !== undefined) return structuredClone(managed.record);
    if (managed.record.state === 'APPLYING') {
      await this.serial(async () => undefined);
      return structuredClone(managed.record);
    }
    managed.abort.abort();
    await (managed.agent ?? this.agent).cancel(managed.activeAttemptId ?? id);
    if (managed.record.committedRevision === undefined && !terminal.has(managed.record.state)) await this.state(managed, 'CANCELLED');
    return structuredClone(managed.record);
  }

  /** Exact prompt text sent to the provider for one attempt, or an error when it was not retained. */
  async getRunPrompt(id: string, attemptIndex: number): Promise<string> {
    const managed = this.requireRun(id);
    const attempt = managed.record.attempts?.[attemptIndex];
    const unavailable = new ApplicationError('prompt.unavailable', 'The prompt for this attempt was not retained.');
    if (!attempt?.prompt?.retained || !this.artifacts) throw unavailable;
    const text = await this.artifacts.loadPrompt(managed.record.id, attemptIndex);
    if (text === null || createHash('sha256').update(text, 'utf8').digest('hex') !== attempt.prompt.sha256) throw unavailable;
    return text;
  }

  /** Base document and committed operations, for replaying the build step by step. */
  async getRunReplay(id: string): Promise<{ baseDocument: DesignDocument; operations: Operation[]; committedRevision: number }> {
    const { record } = this.requireRun(id);
    if (record.committedRevision === undefined || !record.operations?.length || !record.snapshotBefore) throw new ApplicationError('replay.unavailable', 'This generation did not commit any changes, so there is nothing to replay.');
    let project: PersistedProjectEnvelope | null;
    try { project = this.current?.document.id === record.documentId ? this.current : await this.persistence.load(record.documentId); } catch { project = null; }
    const snapshot = project?.history.snapshots.find(item => item.id === record.snapshotBefore);
    if (!snapshot) throw new ApplicationError('replay.unavailable', 'The design from before this generation is no longer retained, so it cannot be replayed.');
    return { baseDocument: structuredClone(snapshot.document), operations: structuredClone(record.operations), committedRevision: record.committedRevision };
  }

  async acknowledgeRender(id: string, revision: number, success: boolean, message?: string, review?: unknown): Promise<AgentRunRecord> {
    const managed = this.requireRun(id);
    if (managed.record.state !== 'RENDERING' || managed.record.committedRevision !== revision) throw new ApplicationError('render.conflict', 'This rendering acknowledgement does not match the committed design.');
    // The review is observational: an invalid or inconsistent one is reported as a warning and never blocks the acknowledgement.
    let renderReview: RenderReviewResult | undefined;
    const warn = (code: string, text: string) => {
      const warning: Diagnostic = { code, message: text, severity: 'warning' };
      managed.record.validationResults.push(warning);
      managed.events.push({ type: 'diagnostic', runId: managed.record.id, diagnostic: structuredClone(warning) });
    };
    if (review !== undefined) {
      const parsed = validateRenderReview(review);
      if (!parsed.ok) warn('render.review_invalid', `The browser review was ignored because it was invalid: ${parsed.diagnostics[0]?.message ?? 'unexpected shape.'}`);
      else {
        renderReview = structuredClone(parsed.value);
        // `success` is authoritative; a review that disagrees is normalized to it.
        const expected = success ? 'passed' : renderReview.outcome === 'passed' ? 'failed' : renderReview.outcome;
        if (renderReview.outcome !== expected || (success && renderReview.outcome !== 'passed')) {
          warn('render.review_inconsistent', `The browser review reported "${renderReview.outcome}" but the acknowledgement reported ${success ? 'success' : 'failure'}; the acknowledgement was used.`);
          renderReview.outcome = expected;
        }
      }
    }
    if (managed.renderTimer) clearTimeout(managed.renderTimer);
    if (renderReview) managed.record.renderReview = renderReview;
    if (!success) { await this.fail(managed, new ApplicationError('render.failed', message?.slice(0, 500) || 'The design committed but could not be rendered.')); return structuredClone(managed.record); }
    await this.state(managed, 'QA');
    const validation = validateDocument(this.requireProject().document);
    managed.record.qaResults = [...validation.diagnostics, ...(validation.ok ? validateDesignSystem(validation.value, DEFAULT_DESIGN_SYSTEM_POLICY) : [])];
    if (!validation.ok || managed.record.qaResults.some(issue => issue.severity === 'error') || this.requireProject().document.revision !== revision) await this.fail(managed, new ApplicationError('qa.failed', 'The rendered revision changed or did not pass design checks.'));
    else await this.state(managed, 'SUCCEEDED');
    return structuredClone(managed.record);
  }

  async export(target: ExportResult['target']): Promise<ExportResult> {
    const exporter = this.exporters.get(target);
    if (!exporter) throw new ApplicationError('export.unavailable', 'This export target has not been implemented.');
    return exporter.export(structuredClone(this.requireProject().document));
  }

  private resetDraft(managed: ManagedRun, attemptIndex: number, countReset: boolean): void {
    const previous = managed.draft;
    managed.draft = { attemptIndex, providerAttempt: 0, operations: [], broken: false, resets: (previous?.resets ?? 0) + (countReset ? 1 : 0), live: (managed.agent ?? this.agent).liveDrafts === true };
  }
  private applyDraftEvent(managed: ManagedRun, event: Extract<CodingAgentEventLike, { type: 'operation-draft' | 'draft-reset' | 'draft-broken' }>): void {
    const draft = managed.draft;
    if (!draft || terminal.has(managed.record.state)) return;
    if (event.type === 'draft-reset') { draft.operations = []; draft.broken = false; draft.providerAttempt = event.providerAttempt; draft.resets += 1; return; }
    if (event.providerAttempt !== draft.providerAttempt) return;
    if (event.type === 'draft-broken') { draft.broken = true; return; }
    if (draft.broken || event.index !== draft.operations.length || draft.operations.length >= MAX_DRAFT_OPERATIONS) return;
    draft.operations.push(structuredClone(event.operation));
  }
  /** Incremental view of the in-memory draft; empty once the run stops generating. */
  getRunDraft(id: string, after = 0): RunDraftView {
    const managed = this.requireRun(id);
    const state = managed.record.state;
    const draft = managed.draft;
    // The draft stays available (and `live` stays true for live adapters) through APPLYING, RENDERING and QA so the
    // client can hand over to the committed canvas without a gap; it is cleared only at terminal states.
    const generating = !terminal.has(state);
    if (!draft || !generating) return { attemptIndex: draft?.attemptIndex ?? 0, providerAttempt: 0, total: 0, operations: [], broken: false, resets: draft?.resets ?? 0, live: false, state };
    draft.live = (managed.agent ?? this.agent).liveDrafts === true; // an adapter can drop to a non-streaming path mid-run (e.g. exec fallback)
    const from = Number.isSafeInteger(after) && after > 0 ? Math.min(after, draft.operations.length) : 0;
    return { attemptIndex: draft.attemptIndex, providerAttempt: draft.providerAttempt, total: draft.operations.length, operations: structuredClone(draft.operations.slice(from)), broken: draft.broken, resets: draft.resets, live: draft.live, state };
  }

  private beginAttempt(managed: ManagedRun, kind: RunAttemptKind, trigger: Diagnostic[], promptDelta?: string): void {
    const attempts = managed.record.attempts ??= [];
    attempts.push({
      index: attempts.length, kind, startedAt: timestamp(), phases: [], trigger: structuredClone(trigger), findings: [],
      ...(promptDelta !== undefined ? { promptDelta: promptDelta.slice(0, MAX_PROMPT_DELTA_CHARS) } : {}),
    });
  }
  /** The record object is replaced on every state transition, so the attempt is always looked up afresh. */
  private currentAttempt(managed: ManagedRun): RunAttempt | undefined { return managed.record.attempts?.at(-1); }
  private openAttempt(managed: ManagedRun): RunAttempt | undefined {
    const attempt = this.currentAttempt(managed);
    return attempt && attempt.finishedAt === undefined ? attempt : undefined;
  }
  /** Records how an attempt ended without closing it; the terminal state transition closes it. */
  private markAttempt(managed: ManagedRun, outcome: RunAttemptOutcome, findings?: Diagnostic[], draft?: Operation[]): void {
    const attempt = this.openAttempt(managed);
    if (!attempt) return;
    attempt.outcome = outcome;
    if (findings) attempt.findings = structuredClone(findings.slice(0, 50));
    if (draft?.length) this.keepDraft(managed, attempt, draft);
  }
  /** Draft operations are observability data: they are dropped, never allowed to make the record unsaveable. */
  private keepDraft(managed: ManagedRun, attempt: RunAttempt, draft: Operation[]): void {
    attempt.draftOperations = structuredClone(draft);
    fitRecordSize(managed.record);
  }
  private finishAttempt(managed: ManagedRun, outcome: RunAttemptOutcome): void {
    const attempt = this.openAttempt(managed);
    if (!attempt) return;
    attempt.outcome = outcome;
    attempt.finishedAt = timestamp();
  }
  private async recordPrompt(managed: ManagedRun, prompt: string): Promise<void> {
    const index = this.currentAttempt(managed)?.index;
    if (index === undefined) return;
    const bytes = Buffer.byteLength(prompt, 'utf8');
    const sha256 = createHash('sha256').update(prompt, 'utf8').digest('hex');
    let retained = false;
    if (this.artifacts && bytes <= MAX_PROMPT_ARTIFACT_BYTES) {
      try { await this.artifacts.savePrompt(managed.record.id, index, prompt); retained = true; }
      catch { retained = false; /* An unretained prompt never fails the run. */ }
    }
    const attempt = this.currentAttempt(managed);
    if (attempt?.index === index) attempt.prompt = { sha256, bytes, retained };
  }

  private async execute(managed: ManagedRun, request: Parameters<CodingAgent['execute']>[0]): Promise<void> {
    this.beginAttempt(managed, 'initial', []);
    await this.state(managed, 'PLANNING');
    if (terminal.has(managed.record.state)) return;
    await this.state(managed, 'RUNNING');
    if (terminal.has(managed.record.state)) return;
    if (managed.abort.signal.aborted) { await this.state(managed, 'CANCELLED'); return; }
    let batch!: import('../domain/types').OperationBatch;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (managed.abort.signal.aborted || terminal.has(managed.record.state)) return;
      let attemptRequest = request;
      if (attempt > 0) {
        const feedback = `\n\nComposition repair feedback: ${managed.record.qaResults.map(issue => issue.message).join(' ')} Return a complete replacement proposal from the same original revision. The prior draft was not committed.`;
        this.beginAttempt(managed, 'composition-repair', this.currentAttempt(managed)?.findings ?? [], feedback);
        attemptRequest = { ...request, runId: `${request.runId}-repair`, prompt: `${request.prompt}${feedback}` };
        await this.state(managed, 'RUNNING');
      }
      managed.activeAttemptId = attemptRequest.runId;
      this.resetDraft(managed, this.currentAttempt(managed)?.index ?? attempt, attempt > 0);
      let response: unknown;
      for await (const event of (managed.agent ?? this.agent).execute(attemptRequest, managed.abort.signal)) {
        if (event.type === 'response') response = event.response;
        else if (event.type === 'attempt-input') await this.recordPrompt(managed, event.prompt);
        else if (event.type === 'telemetry') {
          const attemptRecord = this.openAttempt(managed);
          if (attemptRecord && isValidProviderTelemetry(event.telemetry)) attemptRecord.telemetry = structuredClone(event.telemetry);
        }
        else if (event.type === 'operation-draft' || event.type === 'draft-reset' || event.type === 'draft-broken') this.applyDraftEvent(managed, event);
        else if (event.type !== 'state' && event.type !== 'result') managed.events.push({ ...structuredClone(event), runId: managed.record.id });
        if (managed.abort.signal.aborted) break;
      }
      if (managed.abort.signal.aborted) { if (!terminal.has(managed.record.state)) await this.state(managed, 'CANCELLED'); return; }
      if (!response || typeof response !== 'object' || !('operations' in response)) { this.markAttempt(managed, 'rejected'); throw new ApplicationError('agent.response', 'The model did not return structured design operations.'); }
      const attemptRecord = this.openAttempt(managed);
      if (attemptRecord && Array.isArray(response.operations)) attemptRecord.proposedOperationCount = response.operations.length;
      if (attemptRecord && 'summary' in response && typeof response.summary === 'string') attemptRecord.responseSummary = response.summary.slice(0, MAX_RESPONSE_SUMMARY_CHARS);
      await this.state(managed, 'VALIDATING_OPERATIONS');
      if (terminal.has(managed.record.state)) return;
      const parsed = parseBatch({ id: randomUUID(), documentId: request.documentId, expectedRevision: request.baseRevision, source: 'agent', runId: request.runId, capabilitySet: request.operationCapabilities, operations: response.operations });
      if (!parsed.ok) { managed.record.validationResults = parsed.diagnostics; this.markAttempt(managed, 'rejected', parsed.diagnostics); throw new ApplicationError('agent.operations', parsed.diagnostics.map(item => item.message).join('; ')); }
      batch = parsed.value;
      for (const [operationIndex, operation] of batch.operations.entries()) {
        if (operation.type === 'node.create' && operation.node.kind === 'image' && this.creationKinds().has('image')) {
          const assetId = String(operation.node.assetId);
          if (!request.imageBank?.offered.some(offer => bankAssetId(offer.id) === assetId)) {
            const issue: Diagnostic = { code: 'agent.image-asset', message: `Image asset ${JSON.stringify(assetId.slice(0, 80))} was not offered for this request. Use exactly one of the offered bank:<id> asset ids.`, severity: 'error', operationIndex, ...(typeof operation.node.id === 'string' ? { targetId: operation.node.id } : {}) };
            managed.record.validationResults = [issue];
            this.markAttempt(managed, 'rejected', [issue], batch.operations);
            throw new ApplicationError(issue.code, issue.message);
          }
        }
        if (operation.type === 'node.create' && !this.creationKinds().has(operation.node.kind)) {
          const issue: Diagnostic = { code: 'agent.node-kind', message: `Creation of ${operation.node.kind} is not supported by the current canvas. Use an advertised node kind.`, severity: 'error', operationIndex, ...(typeof operation.node.id === 'string' ? { targetId: operation.node.id } : {}) };
          managed.record.validationResults = [issue];
          this.markAttempt(managed, 'rejected', [issue], batch.operations);
          throw new ApplicationError(issue.code, issue.message);
        }
      }
      if (batch.operations.length === 0) { const empty = diagnostic('agent.empty', 'The model returned no edits. Retry with a more specific request.'); this.markAttempt(managed, 'rejected', [empty]); throw new ApplicationError('agent.empty', empty.message); }

      const current = this.requireProject();
      const allowed = request.selectedNodeIds.length ? collectSubtree(this.atRevision(request.baseRevision).document, request.selectedNodeIds) : Object.keys(request.documentFragment.nodes);
      const allowedPages = !request.selectedNodeIds.length && request.documentFragment.page ? [request.documentFragment.page.id] : undefined;
      const candidate = applyBatch(current.document, batch, current.appliedBatchIds, { allowedNodeIds: allowed, ...(allowedPages ? { allowedPageIds: allowedPages } : {}) });
      if (candidate.status === 'rejected') {
        // A first proposal rejected by document validation gets one repair with the located diagnostics instead of discarding the whole batch.
        if (attempt === 0) {
          const located = candidate.diagnostics.slice(0, 20).map(issue => ({ ...issue, message: issue.path ? `${issue.message} (at ${issue.path})` : issue.message }));
          const holder = this.openAttempt(managed);
          if (holder) { holder.findings = structuredClone(located); this.keepDraft(managed, holder, batch.operations); }
          managed.record.qaResults = located;
          this.finishAttempt(managed, 'repair-requested');
          managed.events.push({ type: 'progress', runId: managed.record.id, phase: 'RUNNING', message: 'Validation rejected the proposal. Requesting one repair before saving.' });
          for (const issue of located) managed.events.push({ type: 'diagnostic', runId: managed.record.id, diagnostic: { ...issue, severity: 'warning' } });
          continue;
        }
        managed.record.validationResults = candidate.diagnostics; this.markAttempt(managed, 'rejected', candidate.diagnostics, batch.operations); throw new ApplicationError(candidate.diagnostics[0]?.code ?? 'agent.operations', candidate.diagnostics.map(issue => issue.message).join('; '));
      }
      const quality = assessPageComposition(candidate.document, request);
      // The findings are kept on the attempt before qaResults is overwritten by the next one.
      const findingsHolder = this.openAttempt(managed);
      if (findingsHolder) findingsHolder.findings = structuredClone(quality.slice(0, 50));
      managed.record.qaResults = quality;
      if (!quality.length) break;
      if (attempt === 1) { this.markAttempt(managed, 'rejected', quality, batch.operations); throw new ApplicationError('quality.incomplete', 'The page still needs composition work after one repair. No incomplete draft was saved.'); }
      const requested = this.openAttempt(managed);
      if (requested) this.keepDraft(managed, requested, batch.operations);
      this.finishAttempt(managed, 'repair-requested');
      managed.events.push({ type: 'progress', runId: managed.record.id, phase: 'RUNNING', message: 'Review found an incomplete page. Refining composition before saving.' });
      for (const issue of quality) managed.events.push({ type: 'diagnostic', runId: managed.record.id, diagnostic: { ...issue, severity: 'warning' } });
    }
    managed.record.batchId = batch.id;
    managed.record.operations = structuredClone(batch.operations);
    await this.serial(async () => {
      if (managed.abort.signal.aborted) { await this.state(managed, 'CANCELLED'); return; }
      await this.state(managed, 'APPLYING');
      if (terminal.has(managed.record.state)) return;
      const allowed = request.selectedNodeIds.length ? collectSubtree(this.atRevision(request.baseRevision).document, request.selectedNodeIds) : Object.keys(request.documentFragment.nodes);
      const allowedPages = !request.selectedNodeIds.length && request.documentFragment.page ? [request.documentFragment.page.id] : undefined;
      const outcome = await this.commit(batch, allowed, allowedPages);
      managed.record.validationResults = outcome.result.diagnostics;
      if (outcome.result.status === 'rejected') { this.markAttempt(managed, 'rejected', outcome.result.diagnostics, batch.operations); throw new ApplicationError(outcome.result.diagnostics[0].code, outcome.result.diagnostics.map(item => item.message).join('; ')); }
      managed.record.committedRevision = outcome.result.revision;
      managed.record.snapshotBefore = `before-${batch.id}`;
      managed.record.snapshotAfter = `after-${batch.id}`;
      this.finishAttempt(managed, 'committed');
      managed.events.push({ type: 'result', runId: request.runId, revision: outcome.result.revision, outcome: 'committed' });
      await this.state(managed, 'RENDERING');
      if (managed.record.state === 'RENDERING') managed.renderTimer = setTimeout(() => { void this.fail(managed, new ApplicationError('render.timeout', 'Design saved, but no rendering acknowledgement was received. Reopen the project.')); }, 30000);
      managed.renderTimer?.unref();
    });
  }

  private state(managed: ManagedRun, state: RunState): Promise<void> {
    const transition = (managed.stateSequence ?? Promise.resolve()).then(() => this.persistState(managed, state));
    managed.stateSequence = transition.then(() => undefined, () => undefined);
    return transition;
  }
  private async persistState(managed: ManagedRun, state: RunState): Promise<void> {
    if (terminal.has(managed.record.state)) return;
    const candidate = structuredClone(managed.record);
    fitRecordSize(candidate);
    candidate.state = state;
    const at = timestamp();
    const attempt = candidate.attempts?.at(-1);
    const open = attempt && attempt.finishedAt === undefined ? attempt : undefined;
    (candidate.timeline ??= []).push({ state, at, ...(attempt ? { attemptIndex: attempt.index } : {}) });
    open?.phases.push({ state, at });
    if (terminal.has(state) && managed.draft) managed.draft = { ...managed.draft, operations: [], live: false };
    if (terminal.has(state)) {
      candidate.finishedAt = at;
      if (open) { open.outcome ??= state === 'CANCELLED' ? 'cancelled' : 'failed'; open.finishedAt = at; }
    }
    try {
      await this.runStore.save(candidate);
      managed.record = candidate;
      managed.events.push({ type: 'state', runId: candidate.id, state, at });
    } catch (error) {
      const issue = diagnostic('run.store-save', error instanceof Error ? `Run status could not be saved: ${error.message}` : 'Run status could not be saved.');
      const failed = structuredClone(managed.record);
      failed.state = 'FAILED'; failed.finishedAt = timestamp(); failed.validationResults.push(issue);
      managed.record = failed;
      managed.events.push({ type: 'diagnostic', runId: failed.id, diagnostic: issue });
      managed.events.push({ type: 'state', runId: failed.id, state: 'FAILED', at: timestamp() });
      try { await this.runStore.save(failed); } catch { /* The in-memory state remains failed and keeps the committed revision. */ }
      if (managed.renderTimer) clearTimeout(managed.renderTimer);
    }
  }
  private async fail(managed: ManagedRun, error: unknown): Promise<void> {
    if (terminal.has(managed.record.state)) return;
    if (managed.renderTimer) clearTimeout(managed.renderTimer);
    const issues = error instanceof CodingAgentError && error.diagnostics.length
      ? error.diagnostics
      : [diagnostic(
        error instanceof CodingAgentError || error instanceof ApplicationError ? error.code : 'run.failed',
        error instanceof CodingAgentError || error instanceof ApplicationError ? error.message : 'The operation could not finish. The last saved design is available.',
      )];
    const missingIssues = issues.filter(issue => !managed.record.validationResults.some(saved => saved.code === issue.code && saved.message === issue.message));
    managed.record.validationResults.push(...structuredClone(missingIssues));
    managed.events.push(...missingIssues.map(issue => ({ type: 'diagnostic' as const, runId: managed.record.id, diagnostic: structuredClone(issue) })));
    await this.state(managed, managed.abort.signal.aborted && managed.record.committedRevision === undefined ? 'CANCELLED' : 'FAILED');
  }
  private autoSnapshot(id: string, project: PersistedProjectEnvelope, time: string): SnapshotRecord {
    return { id, label: id.startsWith('before-') ? 'Before edit' : 'After edit', revision: project.document.revision, timestamp: time, document: structuredClone(project.document) };
  }
  private requireProject(): PersistedProjectEnvelope {
    if (!this.current) throw new ApplicationError('project.missing', 'Create or open a project first.');
    return this.current;
  }
  private assertNoActiveRun(): void {
    if ([...this.runs.values()].some(run => !terminal.has(run.record.state))) throw new ApplicationError('run.busy', 'Finish or cancel the current generation before changing projects.');
  }
  private atRevision(revision: number): PersistedProjectEnvelope {
    const project = this.requireProject();
    if (!Number.isSafeInteger(revision) || revision !== project.document.revision) throw new ApplicationError('revision.conflict', 'The design changed. Refresh it and retry.');
    return project;
  }
  private requireRun(id: string): ManagedRun {
    const run = this.runs.get(id);
    if (!run) throw new ApplicationError('run.missing', 'Generation was not found.');
    return run;
  }
  private async publish(next: PersistedProjectEnvelope, expectedRevision: number): Promise<void> {
    const sealed = sealEnvelope(next);
    await this.persistence.saveAtomically(sealed, expectedRevision);
    this.current = sealed;
  }
  private serial<T>(action: () => Promise<T>): Promise<T> {
    const result = this.sequence.then(action, action);
    this.sequence = result.then(() => undefined, () => undefined);
    return result;
  }
}
