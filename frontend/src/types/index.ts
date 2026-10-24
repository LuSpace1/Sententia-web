export interface User {
  username: string;
  token: string;
  isDemo?: boolean;
  is_staff?: boolean;
}

export interface AuthResponse {
  token: string;
  username: string;
  isDemo?: boolean;
  is_staff?: boolean;
}

export type MessageRole = 'user' | 'assistant';

export type MessageStatus = 'sending' | 'streaming' | 'completed' | 'error';

export type ChatStatus = 'active' | 'archived';

export interface Citation {
  id: string;
  sourceId: string;
  text: string;
  relevance?: number;
  title?: string;
  url?: string;
  page?: number;
}

export interface Source {
  id: string;
  document: string;
  page?: number | null;
  excerpt: string;
  scope?: 'corpus' | 'private' | string;
  date?: string | null;
  article?: string | null;
  status?: 'unknown' | 'current' | 'partial' | 'repealed' | string | null;
  statusLabel?: string | null;
  version?: string | null;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
  url?: string | null;
}

export interface MessageFeedback {
  id: string;
  rating: 'helpful' | 'not_helpful';
  reason?: string | null;
  sourceId?: string | null;
  comment?: string;
  createdAt?: number;
}

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  status?: MessageStatus;
  createdAt?: number;
  citations?: Citation[];
  sources?: Source[];
  nextSteps?: string[];
  metadata?: Record<string, unknown>;
  feedback?: MessageFeedback | null;
  modelPrompt?: ModelPrompt | null;
  modelPrompts?: ModelPrompt[] | null;
}

export interface ApiMessage {
  id: string;
  role: MessageRole;
  content: string;
  sources?: Source[];
  nextSteps?: string[];
  metadata?: Record<string, unknown>;
  feedback?: MessageFeedback | null;
  createdAt?: number;
}

export interface ApiConversation {
  id: string;
  title: string;
  isPinned: boolean;
  isHidden: boolean;
  createdAt: number;
  updatedAt: number;
  messages: ApiMessage[];
}

export interface ChatResponse {
  answer: string;
  sources: Source[];
  next_steps: string[];
  conversation_id: string;
  message_id: string;
  title: string;
  guided?: boolean;
  study_mode?: boolean;
  citation_report?: {
    cited_sources?: number[];
    invalid_sources?: number[];
    unsupported_articles?: string[];
    misattributed_articles?: Array<{ article: string; sources: number[] }>;
    missing_citations?: boolean;
    sanitized?: boolean;
  } | null;
}

export interface UserDocument {
  id: string;
  name: string;
  size: number;
  chunkCount: number;
  status: 'processing' | 'ready' | 'error';
  error?: string;
  createdAt: number;
}

export interface UserPreferences {
  studentMode: boolean;
  updated_at?: string;
}

export type FindingSeverity = 'high' | 'medium' | 'low';

export interface DocumentFinding {
  id: string;
  severity: FindingSeverity;
  category: string;
  title: string;
  excerpt?: string;
  explanation: string;
  recommendation: string;
  legalBasis?: string;
}

export interface DocumentReview {
  id: string;
  documentId: string;
  documentName: string;
  documentType: string;
  summary: string;
  findings: DocumentFinding[];
  nextSteps: string[];
  sources: Source[];
  markdown: string;
  usedLlm: boolean;
  createdAt: number;
}

export type CorpusStatus = 'unknown' | 'current' | 'partial' | 'repealed';

export interface CorpusDocument {
  id: string;
  filename: string;
  title: string;
  version: string;
  status: CorpusStatus;
  statusLabel: string;
  effectiveFrom: string | null;
  effectiveUntil: string | null;
  officialUrl: string;
  notes: string;
  isPresent: boolean;
  updatedAt: number;
}

export interface CorpusResponse {
  documents: CorpusDocument[];
  canEdit: boolean;
}

export type DraftType =
  | 'claim_letter'
  | 'demand'
  | 'protection'
  | 'contract'
  | 'power'
  | 'other';

export interface DocumentDraft {
  id: string;
  conversation: string;
  documentType: DraftType;
  documentTypeLabel: string;
  title: string;
  content: string;
  instructions: string;
  createdAt: number;
  usedLlm?: boolean;
}

export interface SummaryResponse {
  markdown: string;
  usedLlm: boolean;
  title: string;
  generatedAt: string;
}

export interface ModelPrompt {
  model: string;
  purpose: string;
}

export interface Chat {
  id: string;
  title: string;
  isPinned: boolean;
  isHidden: boolean;
  createdAt: number;
  updatedAt: number;
  status?: ChatStatus;
  messages: Message[];
}

export interface DownloadState {
  purpose: string;
  status: string;
  progress: number;
  indeterminate: boolean;
}

export interface CustomAlert {
  title: string;
  text: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
}

export interface TrainingStatus {
  type: 'success' | 'error';
  message: string;
}

export interface PullProgressEvent {
  status?: string;
  error?: string;
  completed?: number;
  total?: number;
}

export type ChatHistoryMessage = Pick<Message, 'role' | 'content'>;

export type FeedbackReason =
  | 'inaccurate'
  | 'incomplete'
  | 'outdated'
  | 'wrong_source'
  | 'other';

export interface FeedbackPayload {
  rating: 'helpful' | 'not_helpful';
  reason?: FeedbackReason | '';
  sourceId?: string;
  comment?: string;
}
