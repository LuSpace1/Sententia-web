import axios from 'axios';
import type {
  ApiConversation,
  AuthResponse,
  ChatHistoryMessage,
  ChatResponse,
  CorpusDocument,
  CorpusResponse,
  DocumentDraft,
  DocumentReview,
  DraftType,
  FeedbackPayload,
  MessageFeedback,
  PullProgressEvent,
  SummaryResponse,
  UserDocument,
  UserPreferences,
} from '../types';

const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  const raw = localStorage.getItem('user');
  if (raw) {
    try {
      const user = JSON.parse(raw);
      if (user?.token) {
        config.headers.Authorization = `Token ${user.token}`;
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return config;
});

const buildAuthHeaders = (): Record<string, string> => {
  const raw = localStorage.getItem('user');
  if (raw) {
    try {
      const user = JSON.parse(raw);
      if (user?.token) {
        return { Authorization: `Token ${user.token}` };
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return {};
};

export const authService = {
  login: (credentials: { username: string; password: string }) =>
    apiClient.post<AuthResponse>('/api/login/', credentials),

  register: (userData: { username: string; email: string; password: string }) =>
    apiClient.post<AuthResponse>('/api/register/', userData),

  demoLogin: () =>
    apiClient.post<AuthResponse & { isDemo: boolean }>('/api/demo-login/'),
};

export const healthService = {
  check: (): Promise<boolean> =>
    fetch(`${API_BASE_URL}/api/health/`, { signal: AbortSignal.timeout(3000) })
      .then(res => res.ok ? res.json().then(data => data.ollama === true) : false)
      .catch(() => false),
};

export const chatService = {
  sendMessage: (
    question: string,
    chatHistory: ChatHistoryMessage[] = [],
    conversationId?: string,
    options: { guided?: boolean } = {},
  ) =>
    apiClient.post<ChatResponse>('/api/chat/', {
      question,
      chat_history: chatHistory,
      ...(conversationId ? { conversation_id: conversationId } : {}),
      ...(options.guided ? { guided: true } : {}),
    }),

  streamMessage: async (
    question: string,
    chatHistory: ChatHistoryMessage[] = [],
    conversationId?: string,
    options: { guided?: boolean; onToken?: (token: string) => void } = {},
  ): Promise<ChatResponse> => {
    const response = await fetch(`${API_BASE_URL}/api/chat/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(),
      },
      body: JSON.stringify({
        question,
        chat_history: chatHistory,
        stream: true,
        ...(conversationId ? { conversation_id: conversationId } : {}),
        ...(options.guided ? { guided: true } : {}),
      }),
    });

    if (!response.ok) {
      let data: unknown = {};
      try {
        data = await response.json();
      } catch {
        // El cuerpo del error no era JSON.
      }
      throw { response: { status: response.status, data } };
    }

    if (!response.body) {
      throw new Error('El servidor no devolvió un stream de respuesta.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResponse: ChatResponse | null = null;

    const handleLine = (line: string) => {
      if (!line.trim()) return;

      const event = JSON.parse(line) as Partial<ChatResponse> & {
        type?: string;
        content?: string;
        error?: string;
        partial?: boolean;
      };

      if (event.type === 'token') {
        options.onToken?.(event.content ?? '');
        return;
      }

      if (event.type === 'done') {
        finalResponse = event as ChatResponse;
        return;
      }

      if (event.type === 'error') {
        throw { response: { status: 500, data: event } };
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(handleLine);
    }

    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);

    if (!finalResponse) {
      throw new Error('El stream terminó sin una respuesta final.');
    }

    return finalResponse;
  },

  listConversations: () =>
    apiClient.get<ApiConversation[]>('/api/conversations/'),

  getConversation: (id: string) =>
    apiClient.get<ApiConversation>(`/api/conversations/${id}/`),

  updateConversation: (
    id: string,
    data: { title?: string; is_pinned?: boolean; is_hidden?: boolean },
  ) => apiClient.patch<ApiConversation>(`/api/conversations/${id}/`, data),

  deleteConversation: (id: string) =>
    apiClient.delete(`/api/conversations/${id}/`),

  listDocuments: () =>
    apiClient.get<UserDocument[]>('/api/documents/'),

  uploadDocument: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiClient.post<UserDocument>('/api/documents/', formData);
  },

  deleteDocument: (id: string) =>
    apiClient.delete(`/api/documents/${id}/`),

  getDocumentReview: (id: string) =>
    apiClient.get<DocumentReview>(`/api/documents/${id}/review/`),

  reviewDocument: (id: string) =>
    apiClient.post<DocumentReview>(`/api/documents/${id}/review/`),

  getPreferences: () =>
    apiClient.get<UserPreferences>('/api/preferences/'),

  updatePreferences: (data: { student_mode?: boolean }) =>
    apiClient.patch<UserPreferences>('/api/preferences/', data),

  listCorpus: () =>
    apiClient.get<CorpusResponse>('/api/corpus/'),

  updateCorpusDocument: (
    id: string,
    data: {
      status?: string;
      version?: string;
      effectiveFrom?: string | null;
      effectiveUntil?: string | null;
      officialUrl?: string;
      notes?: string;
    },
  ) => apiClient.patch<CorpusDocument>(`/api/corpus/${id}/`, data),

  summarizeConversation: (id: string) =>
    apiClient.post<SummaryResponse>(`/api/conversations/${id}/summary/`),

  listDrafts: (conversationId: string) =>
    apiClient.get<DocumentDraft[]>(`/api/conversations/${conversationId}/drafts/`),

  createDraft: (
    conversationId: string,
    data: { document_type: DraftType; instructions?: string },
  ) => apiClient.post<DocumentDraft>(`/api/conversations/${conversationId}/drafts/`, data),

  deleteDraft: (id: string) =>
    apiClient.delete(`/api/drafts/${id}/`),

  sendFeedback: (messageId: string, payload: FeedbackPayload) =>
    apiClient.post<MessageFeedback>(`/api/messages/${messageId}/feedback/`, payload),

  deleteFeedback: (messageId: string) =>
    apiClient.delete(`/api/messages/${messageId}/feedback/`),

  train: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiClient.post<{ message: string }>('/api/train/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  pullModel: async (
    model: string,
    {
      signal,
      onProgress,
    }: { signal?: AbortSignal; onProgress?: (event: PullProgressEvent) => void } = {}
  ): Promise<PullProgressEvent | null> => {
    const response = await fetch(`${API_BASE_URL}/api/models/pull/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(),
      },
      body: JSON.stringify({ model }),
      signal,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(errorText || 'No se pudo iniciar la descarga del modelo.');
    }

    if (!response.body) {
      throw new Error('No se pudo leer el progreso de descarga.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let lastEvent: PullProgressEvent | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmedLine = line.trim();
        if (!trimmedLine) continue;

        const event: PullProgressEvent = JSON.parse(trimmedLine);
        lastEvent = event;

        if (typeof onProgress === 'function') {
          onProgress(event);
        }

        if (event.status === 'error') {
          throw new Error(event.error || 'No se pudo descargar el modelo.');
        }
      }
    }

    const finalLine = buffer.trim();
    if (finalLine) {
      const event: PullProgressEvent = JSON.parse(finalLine);
      lastEvent = event;
      if (typeof onProgress === 'function') {
        onProgress(event);
      }
      if (event.status === 'error') {
        throw new Error(event.error || 'No se pudo descargar el modelo.');
      }
    }

    return lastEvent;
  },
};
