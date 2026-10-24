import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import {
  Menu, Search, X, FileText, EyeOff, Settings, SquarePen,
  PanelLeftOpen, Scale, Building2, House,
  Briefcase, ShieldCheck, Database, Paperclip, ClipboardList,
  ListChecks, GraduationCap,
} from 'lucide-react';
import { chatService, healthService } from '../services/api';
import { useAuth } from '../context/useAuth';
import { downloadMarkdown, generateId } from '../utils';
import ChatSidebar from '../components/ChatSidebar';
import ChatMessages from '../components/ChatMessages';
import ChatInput from '../components/ChatInput';
import SettingsModal from '../components/SettingsModal';
import DocumentsModal from '../components/DocumentsModal';
import GuidedConsultationModal from '../components/GuidedConsultationModal';
import CaseToolsModal from '../components/CaseToolsModal';
import type { CaseToolsTab } from '../components/CaseToolsModal';
import CustomAlert from '../components/CustomAlert';
import type {
  ApiConversation,
  Chat as ChatType,
  FeedbackPayload,
  Message,
  DownloadState,
  CustomAlert as CustomAlertType,
  ModelPrompt,
} from '../types';

const LOCAL_CHAT_PREFIX = 'local-';

const createInitialChat = (): ChatType => ({
  id: `${LOCAL_CHAT_PREFIX}${generateId()}`,
  title: 'Nueva Consulta Legal',
  isPinned: false,
  isHidden: false,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  messages: [],
});

const isPersistedChat = (id: string) => !id.startsWith(LOCAL_CHAT_PREFIX);

const mapApiConversation = (conversation: ApiConversation): ChatType => ({
  id: conversation.id,
  title: conversation.title,
  isPinned: conversation.isPinned,
  isHidden: conversation.isHidden,
  createdAt: conversation.createdAt,
  updatedAt: conversation.updatedAt,
  messages: conversation.messages.map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    sources: message.sources ?? [],
    nextSteps: message.nextSteps ?? [],
    metadata: message.metadata ?? {},
    feedback: message.feedback ?? null,
    createdAt: message.createdAt,
  })),
});

const chatMatchesQuery = (chat: ChatType, query: string) => {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return (
    chat.title.toLowerCase().includes(normalized) ||
    chat.messages.some(message => message.content.toLowerCase().includes(normalized))
  );
};

const SUGGESTIONS = [
  {
    title: 'Libertad de expresión',
    desc: 'Qué garantiza el Artículo 19',
    prompt: '¿Qué dice el Artículo 19 sobre la libertad de expresión?',
    icon: Scale,
  },
  {
    title: 'Formar una sociedad',
    desc: 'Requisitos y pasos legales',
    prompt: 'Explícame los requisitos para formar una sociedad',
    icon: Building2,
  },
  {
    title: 'Derechos del arrendatario',
    desc: 'Obligaciones y protección legal',
    prompt: '¿Cuáles son mis derechos como arrendatario?',
    icon: House,
  },
  {
    title: 'Despido injustificado',
    desc: 'Causales e indemnizaciones',
    prompt: '¿Qué indemnización corresponde por un despido injustificado?',
    icon: Briefcase,
  },
];

type SettingsTab = 'general' | 'train' | 'customization' | 'hidden';

const SIDEBAR_WIDTH = 280;

export default function Chat() {
  const { user } = useAuth();
  const [chats, setChats] = useState<ChatType[]>([createInitialChat()]);
  const [activeChatId, setActiveChatId] = useState(chats[0].id);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadStates, setDownloadStates] = useState<Record<string, DownloadState>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showSidebar, setShowSidebar] = useState(true);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [isHiddenMode, setIsHiddenMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [hiddenSearchQuery, setHiddenSearchQuery] = useState('');
  const [renameModal, setRenameModal] = useState<{ id: string } | null>(null);
  const [renameBuffer, setRenameBuffer] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [isDocumentsOpen, setIsDocumentsOpen] = useState(false);
  const [privateDocCount, setPrivateDocCount] = useState(0);
  const [isGuidedOpen, setIsGuidedOpen] = useState(false);
  const [guidedMode, setGuidedMode] = useState(false);
  const [studentMode, setStudentMode] = useState(false);
  const [caseTools, setCaseTools] = useState<{ chatId: string; tab: CaseToolsTab } | null>(null);
  const [customAlert, setCustomAlert] = useState<CustomAlertType | null>(null);
  const [ollamaOnline, setOllamaOnline] = useState(false);
  const downloadAbortRefs = useRef<Record<string, AbortController>>({});

  const openSettings = useCallback((tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setIsSettingsOpen(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    chatService.listConversations()
      .then(({ data }) => {
        if (cancelled) return;
        const loaded = data.map(mapApiConversation);
        if (loaded.length > 0) {
          setChats(loaded);
          setActiveChatId(loaded[0].id);
        }
      })
      .catch(() => {
        // Sin conexión se conserva el chat local; el usuario puede seguir escribiendo.
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    chatService.listDocuments()
      .then(({ data }) => {
        if (!cancelled) {
          setPrivateDocCount(data.filter(document => document.status === 'ready').length);
        }
      })
      .catch(() => {
        // El contador es informativo; no bloquea el chat.
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    chatService.getPreferences()
      .then(({ data }) => {
        if (!cancelled) setStudentMode(Boolean(data.studentMode));
      })
      .catch(() => {
        // La preferencia es opcional; el chat sigue funcionando sin ella.
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let mounted = true;
    const check = () => healthService.check().then(ok => { if (mounted) setOllamaOnline(ok); });
    check();
    const id = setInterval(check, 15000);
    return () => { mounted = false; clearInterval(id); };
  }, []);

  const activeChat = chats.find(c => c.id === activeChatId) || chats[0];
  const messages = useMemo(() => activeChat?.messages || [], [activeChat?.messages]);
  const caseToolsChat = useMemo(
    () => (caseTools ? chats.find(chat => chat.id === caseTools.chatId) ?? null : null),
    [caseTools, chats],
  );
  const searchResults = useMemo(
    () => chats.filter(chat => !chat.isHidden && chatMatchesQuery(chat, searchQuery)),
    [chats, searchQuery],
  );
  const hiddenResults = useMemo(
    () => chats.filter(chat => chat.isHidden && chatMatchesQuery(chat, hiddenSearchQuery)),
    [chats, hiddenSearchQuery],
  );

  const handleNewChat = useCallback(() => {
    if (activeChat.messages.length === 0 && activeChat.title === 'Nueva Consulta Legal') {
      setIsSearchMode(false);
      return;
    }
    const newChat = createInitialChat();
    setChats(prev => [newChat, ...prev]);
    setActiveChatId(newChat.id);
    setIsSearchMode(false);
    if (window.innerWidth <= 860) setIsMobileOpen(false);
  }, [activeChat]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsSearchMode(true);
        setIsHiddenMode(false);
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        handleNewChat();
      }
      if (event.key === 'Escape') {
        setIsSearchMode(false);
        setSearchQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewChat]);

  const handleSelectChat = useCallback((id: string) => {
    setActiveChatId(id);
    setIsSearchMode(false);
    if (window.innerWidth <= 860) setIsMobileOpen(false);
  }, []);

  const handleTogglePin = useCallback((e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const chat = chats.find(item => item.id === id);
    if (!chat) return;
    const nextPinned = !chat.isPinned;
    setChats(prev => prev.map(item =>
      item.id === id ? { ...item, isPinned: nextPinned } : item
    ));
    if (isPersistedChat(id)) {
      void chatService.updateConversation(id, { is_pinned: nextPinned }).catch(() => {
        // Si falla, se revierte el estado local.
        setChats(prev => prev.map(item =>
          item.id === id ? { ...item, isPinned: chat.isPinned } : item
        ));
      });
    }
  }, [chats]);

  const handleDeleteChat = useCallback((e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setCustomAlert({
      title: '¿Eliminar chat?',
      text: 'Esta acción es permanente y no se puede deshacer.',
      confirmText: 'Sí, eliminar',
      isDanger: true,
      onConfirm: async () => {
        try {
          if (isPersistedChat(id)) {
            await chatService.deleteConversation(id);
          }
          const newChats = chats.filter(c => c.id !== id);
          if (newChats.length === 0) {
            const initial = createInitialChat();
            setChats([initial]);
            setActiveChatId(initial.id);
          } else {
            setChats(newChats);
            if (activeChatId === id) setActiveChatId(newChats.find(c => !c.isHidden)?.id || newChats[0].id);
          }
          setCustomAlert(null);
        } catch {
          setCustomAlert({
            title: 'No se pudo eliminar',
            text: 'Revisa la conexión con el servidor e inténtalo nuevamente.',
            confirmText: 'Entendido',
            onConfirm: () => setCustomAlert(null),
          });
        }
      },
      onCancel: () => setCustomAlert(null),
    });
  }, [chats, activeChatId]);

  const handleHideChat = useCallback((e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setCustomAlert({
      title: '¿Ocultar conversación?',
      text: 'Podrás recuperarla en Configuración → Chats Ocultos.',
      confirmText: 'Sí, ocultar',
      isDanger: false,
      onConfirm: async () => {
        try {
          if (isPersistedChat(id)) {
            await chatService.updateConversation(id, { is_hidden: true });
          }
          setChats(prev => prev.map(chat =>
            chat.id === id ? { ...chat, isHidden: true } : chat
          ));
          if (activeChatId === id) {
            const available = chats.filter(c => c.id !== id && !c.isHidden);
            if (available.length > 0) setActiveChatId(available[0].id);
            else handleNewChat();
          }
          setCustomAlert(null);
        } catch {
          setCustomAlert({
            title: 'No se pudo ocultar',
            text: 'Revisa la conexión con el servidor e inténtalo nuevamente.',
            confirmText: 'Entendido',
            onConfirm: () => setCustomAlert(null),
          });
        }
      },
      onCancel: () => setCustomAlert(null),
    });
  }, [chats, activeChatId, handleNewChat]);

  const startRenameModal = useCallback((_e: React.MouseEvent, chat: ChatType) => {
    setRenameModal({ id: chat.id });
    setRenameBuffer(chat.title);
  }, []);

  const confirmRename = useCallback(async () => {
    if (!renameBuffer.trim() || !renameModal) return;
    const title = renameBuffer.trim();
    const id = renameModal.id;
    try {
      if (isPersistedChat(id)) {
        await chatService.updateConversation(id, { title });
      }
      setChats(prev => prev.map(chat =>
        chat.id === id ? { ...chat, title } : chat
      ));
      setRenameModal(null);
      setRenameBuffer('');
    } catch {
      setRenameModal(null);
      setRenameBuffer('');
      setCustomAlert({
        title: 'No se pudo renombrar',
        text: 'Revisa la conexión con el servidor e inténtalo nuevamente.',
        confirmText: 'Entendido',
        onConfirm: () => setCustomAlert(null),
      });
    }
  }, [renameBuffer, renameModal]);

  const copyToClipboard = useCallback(async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.error('Error al copiar:', err);
    }
  }, []);

  const handleModelDownload = useCallback(async (modelName: string, purpose: string) => {
    if (!modelName || downloadStates[modelName]) return;
    const abortController = new AbortController();
    downloadAbortRefs.current[modelName] = abortController;

    setDownloadStates(prev => ({
      ...prev,
      [modelName]: { purpose, status: 'Conectando con Ollama...', progress: 0, indeterminate: true },
    }));

    try {
      const finalEvent = await chatService.pullModel(modelName, {
        signal: abortController.signal,
        onProgress: (event) => {
          const completed = Number(event.completed);
          const total = Number(event.total);
          const hasProgress = Number.isFinite(completed) && Number.isFinite(total) && total > 0;
          setDownloadStates(prev => ({
            ...prev,
            [modelName]: {
              purpose,
              status: event.status || prev[modelName]?.status || 'Descargando...',
              progress: hasProgress ? Math.max(0, Math.min(100, Math.round((completed / total) * 100))) : (prev[modelName]?.progress ?? 0),
              indeterminate: !hasProgress,
            },
          }));
        },
      });

      if (finalEvent?.status !== 'success') {
        throw new Error('Ollama no confirmó la descarga del modelo.');
      }

      const successMessage: Message = {
        id: generateId(),
        role: 'assistant',
        content: `### Modelo instalado\nEl modelo **${modelName}** ya quedó disponible.\n\nSe usa para ${purpose || 'habilitar esta parte del sistema'}.\n\nHaz tu consulta nuevamente y el RAG podrá continuar.`,
      };
      setChats(prev => prev.map(c => {
        if (c.id === activeChatId) return { ...c, messages: [...c.messages, successMessage], updatedAt: Date.now() };
        return c;
      }));
    } catch (err) {
      const error = err as Error & { name?: string; code?: string; response?: { data?: { error?: string } } };
      if (error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED') {
        const cancelMessage: Message = {
          id: generateId(), role: 'assistant',
          content: `### Descarga cancelada\nNo se descargó **${modelName}**. Puedes volver a intentarlo cuando quieras.`,
        };
        setChats(prev => prev.map(c => {
          if (c.id === activeChatId) return { ...c, messages: [...c.messages, cancelMessage], updatedAt: Date.now() };
          return c;
        }));
        return;
      }
      const downloadError: Message = {
        id: generateId(), role: 'assistant',
        content: `### No se pudo descargar el modelo\n${error.response?.data?.error || 'Ocurrió un error al intentar descargarlo.'}`,
      };
      setChats(prev => prev.map(c => {
        if (c.id === activeChatId) return { ...c, messages: [...c.messages, downloadError], updatedAt: Date.now() };
        return c;
      }));
    } finally {
      delete downloadAbortRefs.current[modelName];
      setDownloadStates(prev => { const next = { ...prev }; delete next[modelName]; return next; });
    }
  }, [downloadStates, activeChatId]);

  const handleMultipleModelsDownload = useCallback((models: ModelPrompt[]) => {
    models.forEach(({ model, purpose }) => handleModelDownload(model, purpose));
  }, [handleModelDownload]);

  const handleCancelModelDownload = useCallback((modelName: string) => {
    downloadAbortRefs.current[modelName]?.abort();
  }, []);

  const handleSkipModelDownload = useCallback((modelName: string) => {
    const skipMessage: Message = {
      id: generateId(), role: 'assistant',
      content: `### Entendido\nNo descargaré **${modelName}** por ahora.\n\nCuando quieras, puedes volver a intentar la consulta o instalar el modelo desde este mismo chat.`,
    };
    setChats(prev => prev.map(c => {
      if (c.id === activeChatId) return { ...c, messages: [...c.messages, skipMessage], updatedAt: Date.now() };
      return c;
    }));
  }, [activeChatId]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMsgContent = input;
    const wasGuided = guidedMode;
    const userMessage: Message = {
      id: generateId(),
      role: 'user',
      content: userMsgContent,
      metadata: wasGuided ? { guided: true } : {},
    };

    let newTitle = activeChat.title;
    if (messages.length === 0 && newTitle === 'Nueva Consulta Legal') {
      newTitle = wasGuided
        ? 'Consulta guiada'
        : userMsgContent.substring(0, 30) + (userMsgContent.length > 30 ? '...' : '');
    }

    const assistantId = generateId();
    const assistantPlaceholder: Message = {
      id: assistantId,
      role: 'assistant',
      content: 'Generando respuesta…',
      status: 'streaming',
      createdAt: Date.now(),
    };

    setChats(prev => prev.map(c => {
      if (c.id === activeChatId) return { ...c, title: newTitle, messages: [...c.messages, userMessage, assistantPlaceholder], updatedAt: Date.now() };
      return c;
    }));
    setInput('');
    setGuidedMode(false);
    setLoading(true);

    let accumulated = '';

    const patchAssistant = (patch: Partial<Message>) => {
      setChats(prev => prev.map(c => {
        if (c.id !== activeChatId) return c;
        return {
          ...c,
          messages: c.messages.map(m => m.id === assistantId ? { ...m, ...patch } : m),
          updatedAt: Date.now(),
        };
      }));
    };

    try {
      const historyMessages = messages
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .slice(-8)
        .map(m => ({ role: m.role, content: m.content }));
      const conversationId = isPersistedChat(activeChat.id) ? activeChat.id : undefined;
      const finalResponse = await chatService.streamMessage(
        userMsgContent,
        historyMessages,
        conversationId,
        {
          guided: wasGuided,
          onToken: (token) => {
            accumulated += token;
            patchAssistant({ content: accumulated, status: 'streaming' });
          },
        },
      );
      const { answer, sources, next_steps, conversation_id, message_id, title } = finalResponse;

      const assistantMessage: Message = {
        id: message_id || assistantId,
        role: 'assistant',
        content: answer || accumulated,
        sources: sources ?? [],
        nextSteps: next_steps ?? [],
        metadata: { guided: wasGuided, study_mode: studentMode },
        feedback: null,
        status: 'completed',
        createdAt: Date.now(),
      };

      setChats(prev => prev.map(c => {
        if (c.id !== activeChatId) return c;
        return {
          ...c,
          id: conversation_id || c.id,
          title: title || c.title,
          messages: c.messages.map(m => m.id === assistantId ? assistantMessage : m),
          updatedAt: Date.now(),
        };
      }));

      if (conversation_id && conversation_id !== activeChatId) {
        setActiveChatId(conversation_id);
      }
    } catch (err) {
      const axiosErr = err as { response?: { status?: number; data?: { code?: string; model?: string; purpose?: string; error?: string; models?: ModelPrompt[]; partial?: boolean; conversation_id?: string } } };
      const errData = axiosErr?.response?.data;
      const statusCode = axiosErr?.response?.status;
      const errorCode = errData?.code;
      const modelName = errData?.model;
      const purpose = errData?.purpose;
      const missingModels = errData?.models;

      if (errData?.partial) {
        const partialContent = `${accumulated}\n\n> ⚠️ La respuesta se interrumpió antes de finalizar. Intenta nuevamente.`;
        setChats(prev => prev.map(c => {
          if (c.id !== activeChatId) return c;
          return {
            ...c,
            id: errData.conversation_id || c.id,
            messages: c.messages.map(m => m.id === assistantId ? { ...m, content: partialContent, status: 'error' } : m),
            updatedAt: Date.now(),
          };
        }));
        if (errData.conversation_id && errData.conversation_id !== activeChatId) {
          setActiveChatId(errData.conversation_id);
        }
        return;
      }

      let errorContent: string;
      let modelPrompt: ModelPrompt | null = null;
      let modelPrompts: ModelPrompt[] | null = null;

      if (errorCode === 'ollama_models_missing' && missingModels?.length) {
        const modelList = missingModels.map(m => `- **${m.model}**: ${m.purpose}`).join('\n');
        errorContent = `### Faltan modelos locales\nLos siguientes modelos no están instalados en Ollama:\n\n${modelList}\n\n¿Quieres que los descargue ahora?`;
        modelPrompts = missingModels;
      } else if (errorCode === 'ollama_model_missing') {
        errorContent = `### Falta un modelo local\nEl modelo **${modelName}** no está instalado.\n\nSe usa para ${purpose}.\n\n¿Quieres que lo descargue ahora?`;
        modelPrompt = modelName && purpose ? { model: modelName, purpose } : null;
      } else if (statusCode === 401 || statusCode === 403) {
        errorContent = '### Sesión no autorizada\nNo se pudo validar tu sesión. Vuelve a iniciar sesión o activa el modo demo desde el inicio.';
      } else {
        errorContent = `### Falla Sistémica\n${errData?.error || 'No fue posible contactar con los servidores de Sententia. Reintente en unos momentos, recuerde encender Ollama.'}`;
      }

      const errorMessage: Message = {
        id: assistantId,
        role: 'assistant',
        content: errorContent,
        modelPrompt,
        modelPrompts,
        status: 'error',
        createdAt: Date.now(),
      };
      setChats(prev => prev.map(c => {
        if (c.id !== activeChatId) return c;
        return {
          ...c,
          messages: c.messages.map(m => m.id === assistantId ? errorMessage : m),
          updatedAt: Date.now(),
        };
      }));
    } finally {
      setLoading(false);
    }
  }, [input, loading, activeChat, messages, activeChatId, guidedMode, studentMode]);

  const handleRestoreChat = useCallback((id: string) => {
    setChats(prev => prev.map(c => c.id === id ? { ...c, isHidden: false } : c));
    if (isPersistedChat(id)) {
      void chatService.updateConversation(id, { is_hidden: false }).catch(() => {
        setChats(prev => prev.map(c => c.id === id ? { ...c, isHidden: true } : c));
      });
    }
  }, []);

  const handleToggleStudentMode = useCallback(async (enabled: boolean) => {
    const previous = studentMode;
    setStudentMode(enabled);
    try {
      await chatService.updatePreferences({ student_mode: enabled });
    } catch {
      setStudentMode(previous);
      setCustomAlert({
        title: 'No se pudo guardar la preferencia',
        text: 'Revisa la conexión con el servidor e inténtalo nuevamente.',
        confirmText: 'Entendido',
        onConfirm: () => setCustomAlert(null),
      });
    }
  }, [studentMode]);

  const handleGuidedSubmit = useCallback((prompt: string) => {
    setInput(prompt);
    setGuidedMode(true);
    setIsGuidedOpen(false);
  }, []);

  const handleOpenCaseTools = useCallback((e: React.MouseEvent, id: string, tab: CaseToolsTab) => {
    e.stopPropagation();
    if (!isPersistedChat(id)) {
      setCustomAlert({
        title: 'Conversación aún no guardada',
        text: 'El resumen y los borradores están disponibles cuando la conversación tiene respuestas guardadas en el servidor.',
        confirmText: 'Entendido',
        onConfirm: () => setCustomAlert(null),
      });
      return;
    }
    setCaseTools({ chatId: id, tab });
  }, []);

  const handleOpenCaseToolsForActive = useCallback(() => {
    if (!isPersistedChat(activeChat.id)) {
      setCustomAlert({
        title: 'Conversación aún no guardada',
        text: 'El resumen y los borradores están disponibles cuando la conversación tiene respuestas guardadas en el servidor.',
        confirmText: 'Entendido',
        onConfirm: () => setCustomAlert(null),
      });
      return;
    }
    setCaseTools({ chatId: activeChat.id, tab: 'summary' });
  }, [activeChat.id]);

  const handleFeedback = useCallback(async (messageId: string, payload: FeedbackPayload) => {
    try {
      const { data } = await chatService.sendFeedback(messageId, payload);
      setChats(prev => prev.map(chat => ({
        ...chat,
        messages: chat.messages.map(message =>
          message.id === messageId ? { ...message, feedback: data } : message,
        ),
      })));
    } catch {
      setCustomAlert({
        title: 'No se pudo registrar la valoración',
        text: 'Revisa la conexión con el servidor e inténtalo nuevamente.',
        confirmText: 'Entendido',
        onConfirm: () => setCustomAlert(null),
      });
    }
  }, []);

  const handleExportChat = useCallback((e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const chat = chats.find(item => item.id === id);
    if (!chat) return;

    const lines: string[] = [
      `# ${chat.title}`,
      '',
      `Exportado desde Sententia · ${new Date().toLocaleString('es-CL')}`,
      '',
    ];

    chat.messages.forEach(message => {
      lines.push(`## ${message.role === 'user' ? 'Consulta' : 'Sententia'}`, '');
      lines.push(message.content, '');
      if (message.sources && message.sources.length > 0) {
        lines.push('**Fuentes**', '');
        message.sources.forEach((source, index) => {
          const page = typeof source.page === 'number' ? `, pág. ${source.page}` : '';
          const official = source.url ? ` · Fuente oficial: ${source.url}` : '';
          lines.push(`${index + 1}. ${source.document}${page} — ${source.excerpt}${official}`);
        });
        lines.push('');
      }
    });

    downloadMarkdown(chat.title, lines.join('\n'));
  }, [chats]);

  const handleSuggestionClick = useCallback((text: string) => {
    setInput(text);
  }, []);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-surface">
      <ChatSidebar
        chats={chats}
        activeChatId={activeChatId}
        showSidebar={showSidebar}
        isMobileOpen={isMobileOpen}
        ollamaOnline={ollamaOnline}
        onSelectChat={handleSelectChat}
        onNewChat={handleNewChat}
        onTogglePin={handleTogglePin}
        onDeleteChat={handleDeleteChat}
        onHideChat={handleHideChat}
        onRenameChat={startRenameModal}
        onExportChat={handleExportChat}
        onOpenCaseTools={handleOpenCaseTools}
        onToggleSidebar={() => setShowSidebar(prev => !prev)}
        onCloseMobile={() => setIsMobileOpen(false)}
        onOpenSettings={() => openSettings()}
        onOpenSearch={() => setIsSearchMode(true)}
      />

      <main className="relative flex h-screen min-w-0 flex-1 flex-col overflow-hidden bg-surface">
        <header className="relative z-10 flex h-[58px] shrink-0 items-center justify-between border-b border-white/[0.035] bg-surface/75 px-3 backdrop-blur-xl md:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              className="flex items-center justify-center rounded-lg border-none bg-transparent p-2 text-text-muted/55 transition-all hover:bg-white/[0.045] hover:text-text-main md:hidden"
              onClick={() => setIsMobileOpen(true)} title="Abrir historial" aria-label="Abrir historial">
              <Menu size={16} />
            </button>
            {!showSidebar && (
              <button
                className="hidden items-center justify-center rounded-lg border-none bg-transparent p-2 text-text-muted/50 transition-all hover:bg-white/[0.045] hover:text-text-main md:flex"
                onClick={() => setShowSidebar(true)} title="Mostrar panel" aria-label="Mostrar panel">
                <PanelLeftOpen size={15} />
              </button>
            )}
            <span className="truncate text-[12px] font-subtle text-text-main/75">
              {isSearchMode ? 'Buscar en tus consultas' : isHiddenMode ? 'Chats ocultos' : activeChat.title}
            </span>
            <span className="hidden h-4 w-px bg-white/[0.07] sm:block" />
            <span className="hidden items-center gap-1.5 text-[10px] font-subtle text-text-muted/65 sm:inline-flex">
              <Scale size={11} className="text-accent/60" /> Asistente legal
            </span>
            {studentMode && (
              <span className="hidden items-center gap-1 rounded-full border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 text-[9px] font-subtle text-text-sub/60 sm:inline-flex">
                <GraduationCap size={10} className="text-accent/60" /> Estudiante
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-subtle sm:inline-flex ${
              ollamaOnline ? 'border-accent/10 bg-accent/[0.035] text-accent/65' : 'border-danger/10 bg-danger/[0.035] text-danger/60'
            }`} title={ollamaOnline ? 'Ollama conectado' : 'Ollama no disponible'}>
              <span className={`h-1.5 w-1.5 rounded-full ${ollamaOnline ? 'bg-accent animate-pulse-soft' : 'bg-danger'}`} />
              {ollamaOnline ? 'Local' : 'Offline'}
            </span>
            <button
              className="flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.045] hover:text-text-main"
              onClick={() => setIsDocumentsOpen(true)}
              title="Documentos privados" aria-label="Documentos privados">
              <Paperclip size={14} />
            </button>
            <button
              className="flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.045] hover:text-text-main disabled:cursor-not-allowed disabled:opacity-30"
              onClick={handleOpenCaseToolsForActive}
              disabled={messages.length === 0}
              title="Resumen y borradores del caso" aria-label="Resumen y borradores del caso">
              <ClipboardList size={15} />
            </button>
            <button
              className="flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.045] hover:text-text-main"
              onClick={handleNewChat} title="Nueva consulta" aria-label="Nueva consulta">
              <SquarePen size={15} />
            </button>
            <button
              className="flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.045] hover:text-text-main"
              onClick={() => openSettings()} title="Configuración" aria-label="Configuración">
              <Settings size={15} />
            </button>
          </div>
        </header>

        {isSearchMode ? (
          <div className="flex flex-col flex-1 px-6 pt-8 pb-6 overflow-hidden max-w-[640px] mx-auto w-full">
            <div className="mb-5">
              <h2 className="font-serif text-lg font-normal text-text-main tracking-[-0.01em] mb-4">Historial</h2>
              <div className="relative flex items-center bg-white/[0.01] border border-white/[0.04] rounded-xl px-4 py-2.5 transition-all focus-within:border-accent/18">
                <Search size={14} className="text-text-muted/40 mr-2.5 shrink-0" />
                <input type="text" placeholder="Buscar conversaciones..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 bg-transparent border-none text-text-main text-sm outline-none font-subtle placeholder:text-text-muted/40" autoFocus />
                <button className="bg-transparent border-none text-text-muted/30 cursor-pointer p-1 rounded-lg hover:bg-white/[0.04] hover:text-text-main transition-all"
                  onClick={() => { setIsSearchMode(false); setSearchQuery(''); }}><X size={13} /></button>
              </div>
            </div>
            <div className="flex flex-col gap-px overflow-y-auto pr-1 scrollbar-thin">
              {searchResults.map(chat => (
                <div key={chat.id} className="flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all hover:bg-white/[0.01]"
                  onClick={() => handleSelectChat(chat.id)}>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-text-main text-sm font-subtle">{chat.title}</span>
                    <span className="text-text-muted/40 text-micro font-subtle">{new Date(chat.updatedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
              {searchResults.length === 0 && (
                <div className="text-text-muted/40 text-center py-8 text-sm font-subtle">No se encontraron conversaciones.</div>
              )}
            </div>
          </div>
        ) : isHiddenMode ? (
          <div className="flex flex-col flex-1 px-6 pt-8 pb-6 overflow-hidden max-w-[640px] mx-auto w-full">
            <div className="mb-5">
              <h2 className="flex items-center gap-2 font-serif text-lg font-normal text-text-main tracking-[-0.01em] mb-4">
                <EyeOff size={15} className="text-text-muted/40" /> Chats Ocultos
              </h2>
              <div className="relative flex items-center bg-white/[0.01] border border-white/[0.04] rounded-xl px-4 py-2.5 transition-all focus-within:border-accent/18">
                <Search size={14} className="text-text-muted/40 mr-2.5 shrink-0" />
                <input type="text" placeholder="Buscar en ocultos..." value={hiddenSearchQuery} onChange={(e) => setHiddenSearchQuery(e.target.value)}
                  className="flex-1 bg-transparent border-none text-text-main text-sm outline-none font-subtle placeholder:text-text-muted/40" autoFocus />
                <button className="bg-transparent border-none text-text-muted/30 cursor-pointer p-1 rounded-lg hover:bg-white/[0.04] hover:text-text-main transition-all"
                  onClick={() => { setIsHiddenMode(false); setHiddenSearchQuery(''); }}><X size={13} /></button>
              </div>
            </div>
            <div className="flex flex-col gap-px overflow-y-auto pr-1 scrollbar-thin">
              {hiddenResults.length === 0 ? (
                <div className="text-text-muted/40 text-center py-8 text-sm font-subtle">{hiddenSearchQuery ? 'Sin coincidencias.' : 'No hay chats ocultos.'}</div>
              ) : (
                hiddenResults.map(chat => (
                  <div key={chat.id} className="flex items-center gap-3 p-3 rounded-lg">
                    <div className="flex flex-col gap-0.5 flex-1">
                      <span className="text-text-main text-sm font-subtle">{chat.title}</span>
                      <span className="text-text-muted/40 text-micro font-subtle">{new Date(chat.updatedAt).toLocaleDateString()}</span>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button className="px-3 py-1.5 rounded-lg bg-accent/8 text-accent text-micro font-emphasized cursor-pointer transition-all hover:bg-accent/12 border-none"
                        title="Restaurar al historial" onClick={() => handleRestoreChat(chat.id)}>Mostrar</button>
                      <button className="px-2 py-1.5 rounded-lg border border-danger/10 text-danger/40 text-micro cursor-pointer transition-all hover:bg-danger/5"
                        title="Eliminar permanentemente" onClick={(e) => handleDeleteChat(e, chat.id)}><FileText size={11} /></button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <>
            {messages.length === 0 ? (
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8 md:px-8">
                <div className="pointer-events-none absolute left-1/2 top-[24%] h-[360px] w-[520px] -translate-x-1/2 rounded-full bg-accent/[0.035] blur-[110px]" />
                <div className="relative z-[1] flex w-full max-w-[760px] flex-col items-center">
                  <div className="mb-7 flex flex-col items-center text-center sm:mb-9">
                    <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl border border-accent/15 bg-accent/[0.07] text-accent shadow-[0_0_44px_-20px_rgba(201,168,76,0.5)]">
                      <Scale size={21} strokeWidth={1.5} />
                    </div>
                    <p className="mb-2 text-[9px] uppercase tracking-[0.24em] text-accent/60">Sententia · Derecho chileno</p>
                    <h1 className="font-serif text-[2rem] font-normal leading-tight tracking-[-0.035em] text-text-main sm:text-[2.6rem]">
                      ¿En qué te puedo ayudar?
                    </h1>
                    <p className="mt-2 max-w-[440px] text-xs font-subtle leading-relaxed text-text-sub/75 sm:text-[13px]">
                      Cuéntame tu situación. Te ayudaré a explorar la legislación chilena con fuentes locales.
                    </p>
                  </div>

                  <div className="mb-4 w-full">
                    <ChatInput
                      input={input}
                      loading={loading}
                      onSubmit={handleSubmit}
                      onChange={setInput}
                      online={ollamaOnline}
                      privateDocCount={privateDocCount}
                      studentMode={studentMode}
                      guidedMode={guidedMode}
                      onCancelGuided={() => setGuidedMode(false)}
                      onAttach={() => setIsDocumentsOpen(true)}
                      onGuided={() => setIsGuidedOpen(true)}
                      placeholder="Describe tu consulta legal…"
                    />
                  </div>

                  <div className="mb-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[9px] font-subtle text-text-sub/70">
                    <button
                      type="button"
                      onClick={() => setIsGuidedOpen(true)}
                      className="inline-flex items-center gap-1.5 border-none bg-transparent p-0 text-[9px] font-subtle text-text-sub/70 transition-colors hover:text-accent cursor-pointer">
                      <ListChecks size={11} className="text-accent/50" /> Consulta guiada por problema
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDocumentsOpen(true)}
                      className="inline-flex items-center gap-1.5 border-none bg-transparent p-0 text-[9px] font-subtle text-text-sub/70 transition-colors hover:text-accent cursor-pointer">
                      <ShieldCheck size={11} className="text-accent/50" />
                      {privateDocCount > 0
                        ? `${privateDocCount} ${privateDocCount === 1 ? 'documento privado activo' : 'documentos privados activos'}`
                        : 'Analizar un documento privado'}
                    </button>
                    <span className="inline-flex items-center gap-1.5"><Database size={11} className="text-accent/50" /> Fuentes verificables en cada respuesta</span>
                  </div>

                  <div className="w-full">
                    <div className="mb-3 flex items-center justify-between px-1">
                      <span className="text-[9px] uppercase tracking-[0.19em] text-text-muted/70">Para empezar</span>
                      <span className="text-[9px] font-subtle text-text-muted/55">Elige un tema</span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {SUGGESTIONS.map(({ title, desc, prompt, icon: Icon }) => (
                        <button key={title}
                          onClick={() => handleSuggestionClick(prompt)}
                          className="group flex min-h-[66px] items-center gap-3 rounded-xl border border-white/[0.045] bg-white/[0.012] px-3.5 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/15 hover:bg-accent/[0.025]">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.045] bg-white/[0.02] text-text-muted/45 transition-colors group-hover:border-accent/15 group-hover:text-accent/80">
                            <Icon size={15} strokeWidth={1.6} />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[11px] font-subtle text-text-main/75 group-hover:text-text-main">{title}</span>
                            <span className="mt-0.5 block truncate text-[9px] font-subtle text-text-sub/60">{desc}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <ChatMessages
                  activeChat={activeChat}
                  loading={loading}
                  downloadStates={downloadStates}
                  onCopyMessage={copyToClipboard}
                  onDownloadModel={handleModelDownload}
                  onDownloadMultiple={handleMultipleModelsDownload}
                  onSkipDownload={handleSkipModelDownload}
                  onCancelDownload={handleCancelModelDownload}
                  onFeedback={handleFeedback}
                  copiedId={copiedId}
                />
                <footer className="relative z-10 flex flex-col items-center border-t border-white/[0.025] bg-surface/85 px-4 pb-3 pt-3 backdrop-blur-xl md:px-6">
                  <ChatInput
                    input={input}
                    loading={loading}
                    onSubmit={handleSubmit}
                    onChange={setInput}
                    online={ollamaOnline}
                    privateDocCount={privateDocCount}
                    studentMode={studentMode}
                    guidedMode={guidedMode}
                    onCancelGuided={() => setGuidedMode(false)}
                    onAttach={() => setIsDocumentsOpen(true)}
                    onGuided={() => setIsGuidedOpen(true)}
                    footerText="Sententia puede cometer errores · No reemplaza asesoría jurídica profesional"
                  />
                </footer>
              </>
            )}
          </>
        )}
      </main>

      {renameModal && (
        <div className="fixed inset-0 z-[2000] flex items-center bg-black/60"
          style={{ paddingLeft: showSidebar ? `${SIDEBAR_WIDTH}px` : '0' }}
          onClick={() => setRenameModal(null)}>
          <div className="bg-surface border border-white/[0.04] rounded-xl p-6 w-full max-w-[380px] mx-auto shadow-[0_24px_64px_rgba(0,0,0,0.6)]" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-serif text-base font-normal text-text-main mb-3 tracking-[-0.01em]">Renombrar conversación</h3>
            <input type="text"
              className="w-full bg-white/[0.01] border border-white/[0.04] rounded-lg px-4 py-2.5 text-text-main text-sm outline-none transition-all focus:border-accent/18 font-subtle"
              value={renameBuffer}
              onChange={(e) => setRenameBuffer(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') confirmRename(); if (e.key === 'Escape') setRenameModal(null); }}
              autoFocus />
            <div className="flex gap-2.5 justify-end mt-4">
              <button className="px-4 py-2 rounded-lg text-text-muted/50 text-[12px] cursor-pointer transition-all hover:bg-white/[0.03] hover:text-text-sub bg-transparent border-none font-subtle"
                onClick={() => setRenameModal(null)}>Cancelar</button>
              <button className="px-4 py-2 rounded-lg bg-accent/8 text-accent text-[12px] font-emphasized cursor-pointer transition-all hover:bg-accent/12 border-none"
                onClick={confirmRename}>Guardar</button>
            </div>
          </div>
        </div>
      )}

      <DocumentsModal
        isOpen={isDocumentsOpen}
        onClose={() => setIsDocumentsOpen(false)}
        onCountChange={setPrivateDocCount}
      />

      <GuidedConsultationModal
        isOpen={isGuidedOpen}
        onClose={() => setIsGuidedOpen(false)}
        onSubmit={handleGuidedSubmit}
      />

      <CaseToolsModal
        isOpen={Boolean(caseTools && caseToolsChat)}
        onClose={() => setCaseTools(null)}
        chat={caseToolsChat}
        initialTab={caseTools?.tab ?? 'summary'}
      />

      <SettingsModal
        chats={chats}
        isSettingsOpen={isSettingsOpen}
        initialTab={settingsTab}
        isTraining={false}
        trainingStatus={null}
        canTrain={Boolean(user?.is_staff)}
        studentMode={studentMode}
        onToggleStudentMode={handleToggleStudentMode}
        onClose={() => setIsSettingsOpen(false)}
        onSetHiddenMode={() => { setIsSettingsOpen(false); setIsHiddenMode(true); setIsSearchMode(false); setHiddenSearchQuery(''); }}
        onDeleteChat={handleDeleteChat}
        onRestoreChat={handleRestoreChat}
      />

      {customAlert && <CustomAlert alert={customAlert} />}
    </div>
  );
}
