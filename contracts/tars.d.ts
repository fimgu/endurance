// Generated from TARS OpenAPI and its AG-UI schema. Run npm run contract -- <TARS docs directory>.

export type AgUiEvent =
  | TextMessageStartEvent
  | TextMessageContentEvent
  | TextMessageEndEvent
  | TextMessageChunkEvent
  | ToolCallStartEvent
  | ToolCallArgsEvent
  | ToolCallEndEvent
  | ToolCallChunkEvent
  | ToolCallResultEvent
  | StateSnapshotEvent
  | StateDeltaEvent
  | MessagesSnapshotEvent
  | ActivitySnapshotEvent
  | ActivityDeltaEvent
  | RawEvent
  | CustomEvent
  | RunStartedEvent
  | RunFinishedEvent
  | RunErrorEvent
  | StepStartedEvent
  | StepFinishedEvent
  | ReasoningStartEvent
  | ReasoningMessageStartEvent
  | ReasoningMessageContentEvent
  | ReasoningMessageEndEvent
  | ReasoningMessageChunkEvent
  | ReasoningEndEvent
  | ReasoningEncryptedValueEvent
  | SubagentStartedEvent
  | SubagentFinishedEvent
  | SubagentErrorEvent;
export type TextMessageStartEvent = BaseEvent &
  Attributable & {
    type: "TEXT_MESSAGE_START";
    messageId: string;
    role?: "developer" | "system" | "assistant" | "user";
    name?: string;
  };
export type EventType =
  | "TEXT_MESSAGE_START"
  | "TEXT_MESSAGE_CONTENT"
  | "TEXT_MESSAGE_END"
  | "TEXT_MESSAGE_CHUNK"
  | "TOOL_CALL_START"
  | "TOOL_CALL_ARGS"
  | "TOOL_CALL_END"
  | "TOOL_CALL_CHUNK"
  | "TOOL_CALL_RESULT"
  | "STATE_SNAPSHOT"
  | "STATE_DELTA"
  | "MESSAGES_SNAPSHOT"
  | "ACTIVITY_SNAPSHOT"
  | "ACTIVITY_DELTA"
  | "RAW"
  | "CUSTOM"
  | "RUN_STARTED"
  | "RUN_FINISHED"
  | "RUN_ERROR"
  | "STEP_STARTED"
  | "STEP_FINISHED"
  | "REASONING_START"
  | "REASONING_MESSAGE_START"
  | "REASONING_MESSAGE_CONTENT"
  | "REASONING_MESSAGE_END"
  | "REASONING_MESSAGE_CHUNK"
  | "REASONING_END"
  | "REASONING_ENCRYPTED_VALUE"
  | "SUBAGENT_STARTED"
  | "SUBAGENT_FINISHED"
  | "SUBAGENT_ERROR";
export type SubagentRunId = string;
export type TextMessageContentEvent = BaseEvent &
  Attributable & {
    type: "TEXT_MESSAGE_CONTENT";
    messageId: string;
    delta: string;
  };
export type TextMessageEndEvent = BaseEvent &
  Attributable & {
    type: "TEXT_MESSAGE_END";
    messageId: string;
  };
export type TextMessageChunkEvent = BaseEvent &
  Attributable & {
    type: "TEXT_MESSAGE_CHUNK";
    messageId?: string;
    role?: TextMessageRole;
    delta?: string;
    name?: string;
  };
export type TextMessageRole = "developer" | "system" | "assistant" | "user";
export type ToolCallStartEvent = BaseEvent &
  Attributable & {
    type: "TOOL_CALL_START";
    toolCallId: string;
    toolCallName: string;
    parentMessageId?: string;
  };
export type ToolCallArgsEvent = BaseEvent &
  Attributable & {
    type: "TOOL_CALL_ARGS";
    toolCallId: string;
    delta: string;
  };
export type ToolCallEndEvent = BaseEvent &
  Attributable & {
    type: "TOOL_CALL_END";
    toolCallId: string;
  };
export type ToolCallChunkEvent = BaseEvent &
  Attributable & {
    type: "TOOL_CALL_CHUNK";
    toolCallId?: string;
    toolCallName?: string;
    parentMessageId?: string;
    delta?: string;
  };
export type ToolCallResultEvent = BaseEvent &
  Attributable & {
    type: "TOOL_CALL_RESULT";
    messageId: string;
    toolCallId: string;
    content: string | ContentPart[];
    role?: "tool";
  };
export type ContentPart = TextPart | ImagePart | AudioPart | VideoPart | DocumentPart;
export type PartSource = DataSource | UrlSource | FileSource;
export type StateSnapshotEvent = BaseEvent &
  Attributable & {
    type: "STATE_SNAPSHOT";
    snapshot: State;
  };
export type StateDeltaEvent = BaseEvent &
  Attributable & {
    type: "STATE_DELTA";
    delta: JsonPatch;
  };
export type JsonPatchOperation =
  AddOperation | RemoveOperation | ReplaceOperation | MoveOperation | CopyOperation | TestOperation;
export type JsonPointer = string;
export type JsonPatch = JsonPatchOperation[];
export type MessagesSnapshotEvent = BaseEvent & {
  type: "MESSAGES_SNAPSHOT";
  messages: AgUiMessage[];
};
export type AgUiMessage =
  | DeveloperMessage
  | SystemMessage
  | AssistantMessage
  | UserMessage
  | ToolMessage
  | ActivityMessage
  | ReasoningMessage;
export type DeveloperMessage = BaseMessage & {
  role: "developer";
  content: string;
};
export type BaseMessage = Attributable & {
  id: string;
  role: string;
  name?: string;
  encryptedValue?: string;
  metadata?: Metadata;
};
export type SystemMessage = BaseMessage & {
  role: "system";
  content: string;
};
export type AssistantMessage = BaseMessage & {
  role: "assistant";
  content?: string;
  toolCalls?: ToolCall[];
};
export type UserMessage = BaseMessage & {
  role: "user";
  content: string | ContentPart[];
};
export type ToolMessage = Attributable & {
  id: string;
  role: "tool";
  content: string | ContentPart[];
  toolCallId: string;
  error?: string;
  encryptedValue?: string;
  metadata?: Metadata;
};
export type ActivityMessage = Attributable & {
  id: string;
  role: "activity";
  activityType: string;
  content: {
    [k: string]: unknown;
  };
  metadata?: Metadata;
};
export type ReasoningMessage = Attributable & {
  id: string;
  role: "reasoning";
  content: string;
  encryptedValue?: string;
  metadata?: Metadata;
};
export type ActivitySnapshotEvent = BaseEvent &
  Attributable & {
    type: "ACTIVITY_SNAPSHOT";
    messageId: string;
    activityType: string;
    content: {
      [k: string]: unknown;
    };
    replace?: boolean;
  };
export type ActivityDeltaEvent = BaseEvent &
  Attributable & {
    type: "ACTIVITY_DELTA";
    messageId: string;
    activityType: string;
    patch: JsonPatch;
  };
export type RawEvent = BaseEvent &
  Attributable & {
    type: "RAW";
    event: unknown;
    source?: string;
  };
export type CustomEvent = BaseEvent &
  Attributable & {
    type: "CUSTOM";
    name: string;
    value: unknown;
  };
export type RunStartedEvent = BaseEvent & {
  type: "RUN_STARTED";
  threadId: string;
  runId: string;
  protocolVersion?: string;
  parentRunId?: string;
  input?: RunAgentInput;
};
export type RunFinishedEvent = BaseEvent & {
  type: "RUN_FINISHED";
  threadId: string;
  runId: string;
  result?: {
    [k: string]: unknown;
  };
  outcome?: AgUiRunFinishedOutcome;
  usage?: TokenUsage[];
};
export type AgUiRunFinishedOutcome =
  RunFinishedSuccessOutcome | RunFinishedInterruptOutcome | RunFinishedCancelledOutcome;
export type Interrupt = Attributable & {
  id: string;
  reason: string;
  message?: string;
  toolCallId?: string;
  responseSchema?: {
    [k: string]: unknown;
  };
  expiresAt?: string;
  metadata?: Metadata;
};
export type RunErrorEvent = BaseEvent & {
  type: "RUN_ERROR";
  message: string;
  code?: string;
  usage?: TokenUsage[];
};
export type StepStartedEvent = BaseEvent &
  Attributable & {
    type: "STEP_STARTED";
    stepName: string;
  };
export type StepFinishedEvent = BaseEvent &
  Attributable & {
    type: "STEP_FINISHED";
    stepName: string;
  };
export type ReasoningStartEvent = BaseEvent &
  Attributable & {
    type: "REASONING_START";
    messageId: string;
  };
export type ReasoningMessageStartEvent = BaseEvent &
  Attributable & {
    type: "REASONING_MESSAGE_START";
    messageId: string;
    role: "reasoning";
  };
export type ReasoningMessageContentEvent = BaseEvent &
  Attributable & {
    type: "REASONING_MESSAGE_CONTENT";
    messageId: string;
    delta: string;
  };
export type ReasoningMessageEndEvent = BaseEvent &
  Attributable & {
    type: "REASONING_MESSAGE_END";
    messageId: string;
  };
export type ReasoningMessageChunkEvent = BaseEvent &
  Attributable & {
    type: "REASONING_MESSAGE_CHUNK";
    messageId?: string;
    delta?: string;
  };
export type ReasoningEndEvent = BaseEvent &
  Attributable & {
    type: "REASONING_END";
    messageId: string;
  };
export type ReasoningEncryptedValueEvent = BaseEvent &
  Attributable & {
    type: "REASONING_ENCRYPTED_VALUE";
    subtype: ReasoningEncryptedValueSubtype;
    entityId: string;
    encryptedValue: string;
  };
export type ReasoningEncryptedValueSubtype = "tool-call" | "message";
export type SubagentStartedEvent = BaseEvent & {
  type: "SUBAGENT_STARTED";
  subagentRunId: SubagentRunId;
  name: string;
  description?: string;
  parentSubagentRunId?: SubagentRunId;
  parentToolCallId?: string;
  parentMessageId?: string;
};
export type SubagentFinishedEvent = BaseEvent & {
  type: "SUBAGENT_FINISHED";
  subagentRunId: SubagentRunId;
  result?: {
    [k: string]: unknown;
  };
  outcome?: SubagentFinishedOutcome;
};
export type SubagentFinishedOutcome = SubagentFinishedSuccessOutcome | SubagentFinishedSuspendedOutcome;
export type SubagentErrorEvent = BaseEvent & {
  type: "SUBAGENT_ERROR";
  subagentRunId: SubagentRunId;
  message: string;
  code?: string;
};
export type SessionId = string;
export type Timestamp = string;
export type ErrorCode = string;
export type LiveViewKind = string;
export type WorkspaceKind = "git_remote" | "local_path";
export type SessionStatus =
  "queued" | "starting" | "idle" | "running" | "awaiting_interrupt" | "hibernated" | "closed" | "error";
export type OnIdle = "close" | "hibernate";
export type SessionOptions = {
  profile?: string | null;
  workspace?: {
    workspaceId: string;
    ref?: string;
    branchPrefix?: string;
  } | null;
  lifecycle?: {
    runTimeoutSeconds?: number;
    idleTtlSeconds?: number;
    maxLifetimeSeconds?: number;
    onIdle?: OnIdle;
  } | null;
} | null;
export type RunAgentRequest = RunAgentInput & {
  threadId?: SessionId;
  forwardedProps?: {
    session?: SessionOptions;
  };
};
export type RunStatus =
  "queued" | "running" | "succeeded" | "interrupted" | "cancelled" | "failed" | "timed_out";
export type SessionUpdatedEvent = FleetEventBase & {
  type?: "session.updated";
  status: SessionStatus;
  activeRunId?: string | null;
  pendingInterruptCount?: number;
};
export type RunUpdatedEvent = FleetEventBase & {
  type?: "run.updated";
  runId: string;
  status: RunStatus;
};
export type InterruptCreatedEvent = FleetEventBase & {
  type?: "interrupt.created";
  runId: string;
  interruptId: string;
  reason: string;
};
export type InterruptResolvedEvent = FleetEventBase & {
  type?: "interrupt.resolved";
  runId?: string;
  interruptId: string;
  status: "resolved" | "cancelled";
};
export type ViewUpdatedEvent = FleetEventBase & {
  type?: "view.updated";
  viewId: string;
  kind: LiveViewKind;
  status: string;
};
export type ArtifactCreatedEvent = FleetEventBase & {
  type?: "artifact.created";
  runId?: string;
  artifactId: string;
  name: string;
  mimeType: string;
};
export type FleetEvent =
  | SessionUpdatedEvent
  | RunUpdatedEvent
  | InterruptCreatedEvent
  | InterruptResolvedEvent
  | ViewUpdatedEvent
  | ArtifactCreatedEvent;

export interface Tars {
  AgUiEvent: AgUiEvent;
  AgUiRunAgentInput: RunAgentInput;
  AgUiMessage: AgUiMessage;
  AgUiInterrupt: Interrupt;
  AgUiRunFinishedOutcome: AgUiRunFinishedOutcome;
  AgUiTokenUsage: TokenUsage;
  AgUiAgentCapabilities: AgentCapabilities;
  SessionId: SessionId;
  Timestamp: Timestamp;
  ErrorCode: ErrorCode;
  ErrorEnvelope: ErrorEnvelope;
  CapabilitiesResponse: CapabilitiesResponse;
  Profile: Profile;
  ProfileList: ProfileList;
  WorkspaceKind: WorkspaceKind;
  Workspace: Workspace;
  WorkspaceList: WorkspaceList;
  SessionStatus: SessionStatus;
  OnIdle: OnIdle;
  Lifecycle: Lifecycle;
  SessionWorkspace: SessionWorkspace;
  Session: Session;
  SessionList: SessionList;
  SessionTreeNode: SessionTreeNode;
  SessionOptions: SessionOptions;
  RunAgentRequest: RunAgentRequest;
  MessagesSnapshot: MessagesSnapshot;
  RunStatus: RunStatus;
  RunError: RunError;
  Run: Run;
  RunList: RunList;
  SessionAndRun: SessionAndRun;
  CancelRequest: CancelRequest;
  PendingInterrupt: PendingInterrupt;
  PendingInterruptList: PendingInterruptList;
  LiveViewKind: LiveViewKind;
  LiveView: LiveView;
  LiveViewList: LiveViewList;
  LiveViewToken: LiveViewToken;
  Artifact: Artifact;
  ArtifactList: ArtifactList;
  ArtifactDownload: ArtifactDownload;
  FleetEventBase: FleetEventBase;
  SessionUpdatedEvent: SessionUpdatedEvent;
  RunUpdatedEvent: RunUpdatedEvent;
  InterruptCreatedEvent: InterruptCreatedEvent;
  InterruptResolvedEvent: InterruptResolvedEvent;
  ViewUpdatedEvent: ViewUpdatedEvent;
  ArtifactCreatedEvent: ArtifactCreatedEvent;
  FleetEvent: FleetEvent;
}
export interface BaseEvent {
  type: EventType;
  timestamp?: number;
  rawEvent?: {
    [k: string]: unknown;
  };
  metadata?: Metadata;
}
export interface Metadata {
  [k: string]: unknown;
}
export interface Attributable {
  subagentRunId?: SubagentRunId;
}
export interface TextPart {
  type: "text";
  id?: string;
  text: string;
  metadata?: {
    [k: string]: unknown;
  };
}
export interface ImagePart {
  type: "image";
  id?: string;
  source: PartSource;
  metadata?: {
    [k: string]: unknown;
  };
}
export interface DataSource {
  type: "data";
  value: string;
  mimeType: string;
}
export interface UrlSource {
  type: "url";
  value: string;
  mimeType?: string;
}
export interface FileSource {
  type: "file";
  value: string;
  provider?: string;
  mimeType?: string;
}
export interface AudioPart {
  type: "audio";
  id?: string;
  source: PartSource;
  metadata?: {
    [k: string]: unknown;
  };
}
export interface VideoPart {
  type: "video";
  id?: string;
  source: PartSource;
  metadata?: {
    [k: string]: unknown;
  };
}
export interface DocumentPart {
  type: "document";
  id?: string;
  source: PartSource;
  metadata?: {
    [k: string]: unknown;
  };
}
export interface State {
  [k: string]: unknown;
}
export interface AddOperation {
  op: "add";
  path: JsonPointer;
  value: unknown;
}
export interface RemoveOperation {
  op: "remove";
  path: JsonPointer;
}
export interface ReplaceOperation {
  op: "replace";
  path: JsonPointer;
  value: unknown;
}
export interface MoveOperation {
  op: "move";
  from: JsonPointer;
  path: JsonPointer;
}
export interface CopyOperation {
  op: "copy";
  from: JsonPointer;
  path: JsonPointer;
}
export interface TestOperation {
  op: "test";
  path: JsonPointer;
  value: unknown;
}
export interface ToolCall {
  id: string;
  type: "function";
  function: FunctionCall;
  encryptedValue?: string;
  metadata?: Metadata;
}
export interface FunctionCall {
  name: string;
  arguments: string;
}
export interface RunAgentInput {
  threadId: string;
  runId: string;
  protocolVersion?: string;
  parentRunId?: string;
  state?: {
    [k: string]: unknown;
  };
  messages: AgUiMessage[];
  tools?: Tool[];
  context?: Context[];
  forwardedProps?: {
    [k: string]: unknown;
  };
  resume?: ResumeEntry[];
}
export interface Tool {
  name: string;
  description: string;
  parameters?: {
    [k: string]: unknown;
  };
  metadata?: Metadata;
}
export interface Context {
  description: string;
  value: string;
}
export interface ResumeEntry {
  interruptId: string;
  status: "resolved" | "cancelled";
  payload?: {
    [k: string]: unknown;
  };
  metadata?: Metadata;
}
export interface RunFinishedSuccessOutcome {
  type: "success";
  pendingToolCallIds?: string[];
}
export interface RunFinishedInterruptOutcome {
  type: "interrupt";
  /**
   * @minItems 1
   */
  interrupts: [Interrupt, ...Interrupt[]];
}
export interface RunFinishedCancelledOutcome {
  type: "cancelled";
}
export interface TokenUsage {
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
}
export interface SubagentFinishedSuccessOutcome {
  type: "success";
}
export interface SubagentFinishedSuspendedOutcome {
  type: "suspended";
  interruptIds?: string[];
}
export interface AgentCapabilities {
  identity?: IdentityCapabilities;
  transport?: TransportCapabilities;
  tools?: ToolsCapabilities;
  output?: OutputCapabilities;
  state?: StateCapabilities;
  multiAgent?: MultiAgentCapabilities;
  reasoning?: ReasoningCapabilities;
  multimodal?: MultimodalCapabilities;
  execution?: ExecutionCapabilities;
  humanInTheLoop?: HumanInTheLoopCapabilities;
  custom?: {
    [k: string]: unknown;
  };
}
export interface IdentityCapabilities {
  name?: string;
  type?: string;
  description?: string;
  version?: string;
  provider?: string;
  documentationUrl?: string;
  metadata?: Metadata;
}
export interface TransportCapabilities {
  streaming?: boolean;
  websocket?: boolean;
  httpBinary?: boolean;
  pushNotifications?: boolean;
  resumable?: boolean;
}
export interface ToolsCapabilities {
  supported?: boolean;
  items?: Tool[];
  parallelCalls?: boolean;
  clientProvided?: boolean;
}
export interface OutputCapabilities {
  structuredOutput?: boolean;
  supportedMimeTypes?: string[];
}
export interface StateCapabilities {
  snapshots?: boolean;
  deltas?: boolean;
  memory?: boolean;
  persistentState?: boolean;
}
export interface MultiAgentCapabilities {
  supported?: boolean;
  delegation?: boolean;
  handoffs?: boolean;
  subagents?: SubagentInfo[];
}
export interface SubagentInfo {
  name: string;
  description?: string;
}
export interface ReasoningCapabilities {
  supported?: boolean;
  streaming?: boolean;
  encrypted?: boolean;
}
export interface MultimodalCapabilities {
  input?: MultimodalInputCapabilities;
  output?: MultimodalOutputCapabilities;
}
export interface MultimodalInputCapabilities {
  image?: boolean;
  audio?: boolean;
  video?: boolean;
  pdf?: boolean;
  file?: boolean;
}
export interface MultimodalOutputCapabilities {
  image?: boolean;
  audio?: boolean;
}
export interface ExecutionCapabilities {
  codeExecution?: boolean;
  sandboxed?: boolean;
  maxIterations?: number;
  maxExecutionTime?: number;
}
export interface HumanInTheLoopCapabilities {
  supported?: boolean;
  approvals?: boolean;
  interventions?: boolean;
  feedback?: boolean;
  interrupts?: boolean;
  approveWithEdits?: boolean;
}
export interface ErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    details?: {};
  };
}
export interface CapabilitiesResponse {
  apiVersion: "1";
  backend: string;
  version: string;
  eventProtocol: "ag-ui/1.0";
  capabilities: {
    sessions: boolean;
    sessionTrees: boolean;
    hibernation: boolean;
    interrupts: boolean;
    workspaces: boolean;
    artifacts: boolean;
    historyEditing: false;
    liveViews: LiveViewKind[];
  };
}
export interface Profile {
  name: string;
  description?: string;
  runnable: boolean;
  problems?: string[];
  warnings?: string[];
  capabilities: AgentCapabilities;
  outputSchema?: {};
  limits: {
    defaultRunTimeoutSeconds: number;
    maxRunTimeoutSeconds: number;
    defaultIdleTtlSeconds: number;
    maxIdleTtlSeconds: number;
    maxLifetimeSeconds: number;
  };
  orchestration: {
    allowSpawn: boolean;
    allowedChildProfiles: string[];
    maxChildren: number;
  };
  metadata?: {};
}
export interface ProfileList {
  items: Profile[];
  nextCursor?: string;
}
export interface Workspace {
  workspaceId: string;
  name: string;
  kind: WorkspaceKind;
  location: string;
  defaultRef?: string;
  metadata?: {};
}
export interface WorkspaceList {
  items: Workspace[];
  nextCursor?: string;
}
export interface Lifecycle {
  runTimeoutSeconds: number;
  idleTtlSeconds: number;
  maxLifetimeSeconds: number;
  onIdle: OnIdle;
}
export interface SessionWorkspace {
  workspaceId: string;
  location?: string;
  ref?: string;
  branchPrefix?: string;
  branchName?: string;
}
export interface Session {
  sessionId: SessionId;
  parentSessionId?: SessionId | null;
  depth: number;
  profile: string;
  status: SessionStatus;
  workspace?: SessionWorkspace;
  lifecycle: Lifecycle;
  activeRunId?: string | null;
  latestRunId?: string | null;
  pendingInterruptCount: number;
  usage?: TokenUsage[];
  createdBy?: string;
  createdAt: Timestamp;
  startedAt?: Timestamp | null;
  lastActivityAt?: Timestamp | null;
  expiresAt?: Timestamp | null;
  closedAt?: Timestamp | null;
  errorMessage?: string | null;
  runtime?: {};
}
export interface SessionList {
  items: Session[];
  fleetSeq: number;
  nextCursor?: string;
}
export interface SessionTreeNode {
  session: Session;
  children: SessionTreeNode[];
}
export interface MessagesSnapshot {
  sessionId: SessionId;
  latestRunId: string | null;
  seq: number;
  messages: AgUiMessage[];
}
export interface RunError {
  code?: string;
  message: string;
}
export interface Run {
  runId: string;
  sessionId: SessionId;
  parentRunId?: string | null;
  status: RunStatus;
  startSeq?: number | null;
  outcome?: AgUiRunFinishedOutcome | null;
  result?: unknown;
  usage?: TokenUsage[];
  error?: RunError | null;
  createdAt: Timestamp;
  startedAt?: Timestamp | null;
  finishedAt?: Timestamp | null;
}
export interface RunList {
  items: Run[];
  nextCursor?: string;
}
export interface SessionAndRun {
  session: Session;
  run: Run;
}
export interface CancelRequest {
  runId?: string;
}
export interface PendingInterrupt {
  sessionId: SessionId;
  runId: string;
  interrupt: Interrupt;
}
export interface PendingInterruptList {
  items: PendingInterrupt[];
  fleetSeq: number;
  nextCursor?: string;
}
export interface LiveView {
  viewId: string;
  sessionId: SessionId;
  kind: LiveViewKind;
  interactive: false;
  status: string;
  metadata?: {};
}
export interface LiveViewList {
  items: LiveView[];
}
export interface LiveViewToken {
  viewId: string;
  streamUrl: string;
  token: string;
  expiresAt: Timestamp;
}
export interface Artifact {
  artifactId: string;
  sessionId: SessionId;
  runId?: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  sha256?: string;
  createdAt: Timestamp;
  downloadUrl: string;
}
export interface ArtifactList {
  items: Artifact[];
  nextCursor?: string;
}
export interface ArtifactDownload {
  artifactId: string;
  presignedUrl: string;
  expiresAt: Timestamp;
}
export interface FleetEventBase {
  seq: number;
  type: string;
  sessionId: SessionId;
  timestamp: Timestamp;
}
