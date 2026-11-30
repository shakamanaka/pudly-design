import type { ProviderRunSelectionMetadata } from './providers.js';
export type DocumentId = string;
export type PageId = string;
export type NodeId = string;
export type ComponentId = string;
export type TokenId = string;
export type BatchId = string;
export type Revision = number;

export type Page = { id: PageId; name: string; rootNodeIds: NodeId[] };
export type DesignDocument = {
  schemaVersion: number;
  id: DocumentId;
  name: string;
  revision: Revision;
  pageOrder: PageId[];
  pages: Record<PageId, Page>;
  nodes: Record<NodeId, DesignNode>;
  tokens: Record<TokenId, DesignToken>;
  components: Record<ComponentId, ComponentDefinition>;
  metadata: Record<string, string | number | boolean | null>;
};

export type TokenReference = { kind: 'token'; tokenId: TokenId };
export type Measure = { kind: 'literal'; value: number; unit: 'px' } | TokenReference;
export type Sizing =
  | { kind: 'fixed'; value: Measure }
  | { kind: 'fill'; min?: Measure; max?: Measure }
  | { kind: 'hug'; min?: Measure; max?: Measure };
export type ConstraintSet = {
  left?: Measure;
  right?: Measure;
  top?: Measure;
  bottom?: Measure;
  centerX?: boolean;
  centerY?: boolean;
};
export type Layout = {
  mode: 'horizontal' | 'vertical' | 'free';
  position?: { x: number; y: number };
  width: Sizing;
  height: Sizing;
  align: 'start' | 'center' | 'end' | 'stretch';
  justify: 'start' | 'center' | 'end' | 'space-between';
  gap: Measure;
  padding: { top: Measure; right: Measure; bottom: Measure; left: Measure };
};
export type ColorValue = { kind: 'literal'; value: `#${string}` } | TokenReference;
export type SemanticStyle = {
  fill?: ColorValue;
  textColor?: ColorValue;
  radius?: Measure;
  opacity?: number;
  shadowTokenId?: TokenId;
};
export type TextStyle = {
  typographyTokenId?: TokenId;
  fontSize?: Measure;
  weight?: number;
  lineHeight?: number;
  align?: 'start' | 'center' | 'end';
};
export type NodeBase = {
  id: NodeId;
  name: string;
  childIds: NodeId[];
  visible: boolean;
  layout: Layout;
  constraints: ConstraintSet;
  style: SemanticStyle;
  responsive: ResponsiveRule[];
};
export type FrameNode = NodeBase & { kind: 'frame' };
export type GroupNode = NodeBase & { kind: 'group' };
export type TextNode = NodeBase & { kind: 'text'; text: string; textStyle: TextStyle };
export type ImageNode = NodeBase & { kind: 'image'; assetId: string; fit: 'cover' | 'contain' | 'fill' };
export type IconNode = NodeBase & { kind: 'icon'; libraryId: string; iconName: string };
export type VectorNode = NodeBase & {
  kind: 'vector';
  pathData: string;
  viewBox: [number, number, number, number];
};
export type ComponentInstanceNode = NodeBase & {
  kind: 'component-instance';
  componentId: ComponentId;
  variantId: string;
  propertyOverrides: Record<string, PropertyValue>;
  nodeOverrides: Record<string, Partial<InstanceNodeOverride>>;
  slotChildren: Record<string, NodeId[]>;
};
export type DesignNode =
  | FrameNode
  | GroupNode
  | TextNode
  | ImageNode
  | IconNode
  | VectorNode
  | ComponentInstanceNode;

export type TemplateBase = {
  templateNodeId: string;
  name: string;
  childTemplateNodeIds: string[];
  visible: boolean;
  layout: Layout;
  constraints: ConstraintSet;
  style: SemanticStyle;
  responsive: ResponsiveRule[];
};
export type TemplateNode =
  | (TemplateBase & { kind: 'frame' | 'group' })
  | (TemplateBase & { kind: 'text'; text: string; textStyle: TextStyle })
  | (TemplateBase & { kind: 'image'; assetId: string; fit: 'cover' | 'contain' | 'fill' })
  | (TemplateBase & { kind: 'icon'; libraryId: string; iconName: string })
  | (TemplateBase & {
      kind: 'vector';
      pathData: string;
      viewBox: [number, number, number, number];
    });
export type InstanceNodeOverride = {
  text?: string;
  visible?: boolean;
  style?: Partial<SemanticStyle>;
  textStyle?: Partial<TextStyle>;
};
export type PropertyValue = string | number | boolean | TokenReference;
export type PropertyDefinition = {
  type: 'string' | 'number' | 'boolean' | 'token';
  required: boolean;
  defaultValue?: PropertyValue;
  binding?: { templateNodeId: string; property: 'text' | 'visible' };
  constraints?: {
    min?: number;
    max?: number;
    enum?: PropertyValue[];
    tokenCategory?: DesignToken['category'];
  };
};
export type VariantDefinition = {
  id: string;
  name: string;
  propertyOverrides: Record<string, PropertyValue>;
  nodeOverrides: Record<string, Partial<InstanceNodeOverride>>;
};
export type ComponentSlot = {
  id: string;
  name: string;
  templateAnchorNodeId: string;
  allowedKinds: Array<'frame' | 'group' | 'text' | 'image' | 'icon' | 'vector'>;
  minItems: number;
  maxItems?: number;
};
export type ComponentDefinition = {
  id: ComponentId;
  name: string;
  rootTemplateNodeId: string;
  templateNodes: Record<string, TemplateNode>;
  properties: Record<string, PropertyDefinition>;
  variants: Record<string, VariantDefinition>;
  slots: Record<string, ComponentSlot>;
};

export type DesignToken =
  | { id: TokenId; name: string; category: 'color'; value: { hex: `#${string}`; alpha?: number } }
  | {
      id: TokenId;
      name: string;
      category: 'typography';
      value: {
        fontFamily: string;
        fontSizePx: number;
        weight: number;
        lineHeight: number;
        letterSpacingPx?: number;
        fluid?: { minPx: number; maxPx: number };
      };
    }
  | {
      id: TokenId;
      name: string;
      category: 'spacing' | 'radius' | 'breakpoint';
      value: { valuePx: number };
    }
  | {
      id: TokenId;
      name: string;
      category: 'shadow';
      value: { xPx: number; yPx: number; blurPx: number; spreadPx: number; color: ColorValue };
    }
  | {
      id: TokenId;
      name: string;
      category: 'motion';
      value: {
        durationMs: number;
        easing: 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out';
      };
    }
  | { id: TokenId; name: string; category: 'z-index'; value: { order: number } };
export type ResponsiveRule = {
  id: string;
  breakpointTokenId: TokenId;
  priority: number;
  overrides: { layout?: Partial<Layout>; visible?: boolean };
};

export type OperationSource = 'agent' | 'inspector' | 'toolbar' | 'keyboard' | 'system';
export type OperationType =
  | 'node.create'
  | 'node.delete'
  | 'node.move'
  | 'property.set'
  | 'layout.set'
  | 'style.set';
export type PropertyMutation =
  | { property: 'name'; value: string }
  | { property: 'text'; value: string }
  | { property: 'visible'; value: boolean }
  | { property: 'variantId'; value: string }
  | { property: 'propertyOverrides'; value: Record<string, PropertyValue> };
export type Operation =
  | { type: 'node.create'; node: DesignNode; parentId?: NodeId; pageId: PageId; index: number }
  | { type: 'node.delete'; nodeId: NodeId; mode: 'subtree' | 'reject-if-children' }
  | { type: 'node.move'; nodeId: NodeId; parentId?: NodeId; pageId: PageId; index: number }
  | { type: 'property.set'; nodeId: NodeId; change: PropertyMutation }
  | { type: 'layout.set'; nodeId: NodeId; value: Layout }
  | { type: 'style.set'; nodeId: NodeId; value: SemanticStyle };
export type OperationBatch = {
  id: BatchId;
  documentId: DocumentId;
  expectedRevision: Revision;
  source: OperationSource;
  actorId?: string;
  runId?: string;
  capabilitySet: string[];
  operations: Operation[];
};
export type Diagnostic = {
  code: string;
  message: string;
  severity: 'error' | 'warning' | 'info';
  operationIndex?: number;
  targetId?: string;
  path?: string;
  details?: Record<string, string | number | boolean | null>;
};
export type ValidationResult<T> =
  | { ok: true; value: T; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };
export type ApplyResult =
  | {
      status: 'committed';
      batchId: BatchId;
      beforeRevision: Revision;
      revision: Revision;
      document: DesignDocument;
      diagnostics: Diagnostic[];
      inverseOperations: Operation[];
    }
  | {
      status: 'rejected';
      batchId: BatchId;
      revision: Revision;
      diagnostics: [Diagnostic, ...Diagnostic[]];
    };
export type OperationScope = {
  allowedNodeIds?: readonly NodeId[];
  allowedPageIds?: readonly PageId[];
  allowedOperationTypes?: readonly OperationType[];
  policy?: DesignSystemPolicy;
};
export type DesignSystemRule = 'literal-color' | 'literal-spacing' | 'minimum-spacing' | 'detached-instance';
export type PolicySeverity = 'off' | 'info' | 'warning' | 'error';
export type DesignSystemPolicy = { rules: Record<DesignSystemRule, PolicySeverity>; minimumSpacingPx: number };
export type HistoryEntry = {
  batchId: BatchId;
  beforeRevision: Revision;
  afterRevision: Revision;
  operations: Operation[];
  inverseOperations: Operation[];
  source: OperationSource;
  timestamp: string;
  runId?: string;
};
export type SnapshotRecord = {
  id: string;
  revision: Revision;
  label: string;
  timestamp: string;
  document: DesignDocument;
};
export type HistoryTransition = {
  id: string;
  kind: 'commit' | 'undo' | 'redo' | 'restore';
  fromRevision: Revision;
  toRevision: Revision;
  batchId?: BatchId;
  entryId?: string;
  timestamp: string;
};
export type HistoryState = {
  undoableEntries: HistoryEntry[];
  cursor: number;
  auditTransitions: HistoryTransition[];
  snapshots: SnapshotRecord[];
};
export type PersistedProjectEnvelope = {
  formatVersion: number;
  document: DesignDocument;
  history: HistoryState;
  appliedBatchIds: BatchId[];
  integrityHash: string;
};

export type DesignDocumentFragment = {
  documentId: DocumentId;
  revision: Revision;
  page?: Page;
  nodes: Record<NodeId, DesignNode>;
  tokens: Record<TokenId, DesignToken>;
  components: Record<ComponentId, ComponentDefinition>;
};
export type RunState =
  | 'QUEUED'
  | 'PLANNING'
  | 'RUNNING'
  | 'VALIDATING_OPERATIONS'
  | 'APPLYING'
  | 'RENDERING'
  | 'QA'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'ROLLED_BACK';
export type RunEvent =
  | { type: 'state'; runId: string; state: RunState; at: string }
  | { type: 'progress'; runId: string; phase: RunState; message: string }
  | { type: 'operation-proposed'; runId: string; index: number; operationType: string }
  | { type: 'diagnostic'; runId: string; diagnostic: Diagnostic }
  | {
      type: 'result';
      runId: string;
      revision?: Revision;
      outcome: 'committed' | 'rejected' | 'rolled-back';
    };

export type ProviderUsage = {
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
};
/** Bounded diagnostic of one rejected structured-output payload; the payload itself is never stored. */
export type ProviderPayloadDiagnostic = {
  /** UTF-8 size of the streamed tool input. */
  bytes: number;
  /** Parse or validation error, at most 500 characters. */
  error: string;
  /** JSON parse-error offset, when the runtime reported one. */
  position?: number;
  /** At most 240 characters around the error position. */
  context: string;
  /** Last at most 160 characters of the payload. */
  tail: string;
};
/** At most 10 messages of at most 500 characters each, and at most 10 payload diagnostics. */
export type ProviderFormatRetries = { count: number; messages: string[]; payloads?: ProviderPayloadDiagnostic[] };
/** Only values the provider itself reported (or the adapter measured); absent means unavailable, never zero. */
export type ProviderTelemetry = {
  usage?: ProviderUsage;
  costUsd?: number;
  /** Duration reported by the provider itself (Claude `duration_ms`). Never measured locally. */
  providerDurationMs?: number;
  /** Wall-clock time measured by the adapter around the provider call; comparable across providers. */
  wallClockMs?: number;
  providerSessionId?: string;
  formatRetries?: ProviderFormatRetries;
};
export type RunAttemptKind = 'initial' | 'composition-repair';
export type RunAttemptOutcome = 'committed' | 'repair-requested' | 'rejected' | 'failed' | 'cancelled';
export type RunAttempt = {
  index: number;
  kind: RunAttemptKind;
  startedAt: string;
  finishedAt?: string;
  phases: { state: RunState; at: string }[];
  prompt?: { sha256: string; bytes: number; retained: boolean };
  /** Suffix appended to the request prompt relative to attempt 0; absent for attempt 0. */
  promptDelta?: string;
  /** Set only in the runs list response when promptDelta was shortened. */
  promptDeltaTruncated?: boolean;
  /** The provider response's `summary`, kept even when the proposal is rejected. */
  responseSummary?: string;
  /** Diagnostics that caused this attempt (empty for the initial attempt). */
  trigger: Diagnostic[];
  /** Validation or QA issues found on this attempt's own output. */
  findings: Diagnostic[];
  proposedOperationCount?: number;
  /** Only for attempts whose proposal was not committed. */
  draftOperations?: Operation[];
  /** True when the draft was dropped to keep the record within its size cap. */
  draftOmitted?: boolean;
  outcome?: RunAttemptOutcome;
  telemetry?: ProviderTelemetry;
};
export type GeometryIssue = { code: 'text-overlap' | 'text-overflow' | 'horizontal-overflow'; width: number; nodeId?: string };
export type RenderReviewResult = {
  startedAt: string;
  durationMs: number;
  outcome: 'passed' | 'failed' | 'error';
  viewports: { width: number; issues: GeometryIssue[] }[];
  message?: string;
};
/** Adapter-only events. The application consumes them; they are never listed as public run events. */
export type AttemptInputEvent = { type: 'attempt-input'; runId: string; prompt: string };
export type TelemetryEvent = { type: 'telemetry'; runId: string; telemetry: ProviderTelemetry };
/** Live, unvalidated draft of one provider attempt. Observational only: never persisted, never authoritative. */
export type OperationDraftEvent = { type: 'operation-draft'; runId: string; providerAttempt: number; index: number; operation: Operation };
export type DraftResetEvent = { type: 'draft-reset'; runId: string; providerAttempt: number; reason: 'provider-retry' };
export type DraftBrokenEvent = { type: 'draft-broken'; runId: string; providerAttempt: number };
export type CodingAgentEvent = RunEvent | AttemptInputEvent | TelemetryEvent | OperationDraftEvent | DraftResetEvent | DraftBrokenEvent | { type: 'response'; response: CodingAgentResponse };
/** One catalog entry offered to the agent for this request. Kept out of persisted documents. */
export type ImageBankOffer = { id: string; orientation: 'landscape' | 'portrait' | 'square'; width: number; height: number; alt: string; tags: string[] };
export type CodingAgentRequest = {
  runId: string;
  documentId: DocumentId;
  baseRevision: Revision;
  prompt: string;
  selectedNodeIds: NodeId[];
  documentFragment: DesignDocumentFragment;
  resolvedContext: ContextReference[];
  operationCapabilities: string[];
  designSystemContext?: { policy: DesignSystemPolicy; catalog: Record<string, { semanticRole: string; description: string; usageRules: string[] }> };
  /** Ranked subset of the curated image bank. `image` nodes may only reference these ids (as `bank:<id>`). */
  imageBank?: { offered: ImageBankOffer[] };
};
export type CodingAgentResponse = { operations: Operation[]; summary?: string };
export type AgentStatus = { runId: string; state: RunState; startedAt?: string; finishedAt?: string };
export type AgentRunRecord = {
  providerSelection?: ProviderRunSelectionMetadata;
  id: string;
  documentId: DocumentId;
  baseRevision: Revision;
  committedRevision?: Revision;
  operations?: Operation[];
  userRequest: string;
  selectedNodeIds: NodeId[];
  resolvedContext: ContextReference[];
  operationCapabilities: string[];
  state: RunState;
  startedAt: string;
  finishedAt?: string;
  batchId?: BatchId;
  validationResults: Diagnostic[];
  snapshotBefore?: string;
  snapshotAfter?: string;
  qaResults: Diagnostic[];
  designSystemContext?: CodingAgentRequest['designSystemContext'];
  documentFragment?: DesignDocumentFragment;
  /** One entry per provider attempt. Absent on records written before run observability (format version 1). */
  attempts?: RunAttempt[];
  timeline?: { state: RunState; at: string; attemptIndex?: number }[];
  renderReview?: RenderReviewResult;
};
export interface AgentRunStore {
  loadAll(): Promise<AgentRunRecord[]>;
  save(record: AgentRunRecord): Promise<void>;
}
export type ContextReference = {
  scope:
    | 'global'
    | 'product'
    | 'project'
    | 'design-system'
    | 'page'
    | 'frame'
    | 'component'
    | 'selection';
  sourceId?: string;
  includedNodeIds?: NodeId[];
};
export type ExportArtifact = {
  name: string;
  mimeType: string;
  encoding: 'utf8' | 'base64';
  contents: string;
};
export type FidelityEntry = {
  nodeId?: NodeId;
  feature: string;
  status: 'preserved' | 'degraded' | 'omitted';
  fallback?: string;
  severity: 'info' | 'warning' | 'error';
};
export type ExportResult = {
  target: 'native' | 'vue' | 'figma';
  status: 'succeeded' | 'partial' | 'failed';
  artifacts: ExportArtifact[];
  fidelity: FidelityEntry[];
  diagnostics: Diagnostic[];
};
export interface CodingAgent {
  /** True when this adapter streams `operation-draft` events for a live build view. */
  readonly liveDrafts?: boolean;
  execute(
    request: CodingAgentRequest,
    signal: AbortSignal,
  ): AsyncIterable<CodingAgentEvent>;
  cancel(runId: string): Promise<void>;
  getStatus(runId: string): Promise<AgentStatus>;
}
export interface DesignPersistence {
  load(documentId: DocumentId): Promise<PersistedProjectEnvelope | null>;
  saveAtomically(
    envelope: PersistedProjectEnvelope,
    expectedRevision: Revision,
  ): Promise<{ savedRevision: Revision }>;
}
export interface DesignExporter {
  export(document: DesignDocument): Promise<ExportResult>;
}
export type TokenValuePx = { value: number; category: string };
export type MeasureResolution = { ok: true; value: number } | { ok: false; diagnostic: Diagnostic };
export type ResolvedColor = { hex: string; alpha: number };
export type ResolvedComponentSlot = { anchorTemplateNodeId: string; children: DesignNode[] };
export type ResolvedComponentInstance = { definition: ComponentDefinition; properties: Record<string, unknown>; nodes: Record<string, unknown>; slots: Record<string, ResolvedComponentSlot> };
export type NodeLocation = { pageId: PageId; parentId?: NodeId; index: number; slotId?: string };
