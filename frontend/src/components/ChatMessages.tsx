import { useRef, useEffect, useState, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowDown, BookOpen, Check, ChevronDown, Copy, ExternalLink, ListChecks,
  Scale, ThumbsDown, ThumbsUp, X,
} from 'lucide-react';
import type {
  Chat,
  DownloadState,
  FeedbackPayload,
  FeedbackReason,
  ModelPrompt,
  Source,
} from '../types';
import ModelDownloadBanner from './ModelDownloadBanner';

const PERSISTED_MESSAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEXT_STEPS_HEADING = /^#{2,4}\s*(?:próximos pasos|siguientes pasos|plan de acción)\s*$/i;
const ANY_HEADING = /^#{2,4}\s+\S/;

function contentWithoutNextSteps(content: string): string {
  const lines = content.split('\n');
  const output: string[] = [];
  let skipping = false;

  for (const line of lines) {
    if (NEXT_STEPS_HEADING.test(line.trim())) {
      skipping = true;
      continue;
    }
    if (skipping && ANY_HEADING.test(line.trim())) {
      skipping = false;
    }
    if (!skipping) output.push(line);
  }

  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function GuidedUserContent({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false);
  const area = content.match(/Área del derecho:\s*(.+)/)?.[1]?.trim();
  const urgency = content.match(/Urgencia:\s*(.+)/)?.[1]?.trim();
  const facts = content.match(/Hechos:\s*([\s\S]*?)\n\nObjetivo:/)?.[1]?.trim();
  const goal = content.match(/Objetivo:\s*([\s\S]*?)\n\nFechas o plazos/)?.[1]?.trim();

  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center gap-1.5 text-[9px] uppercase tracking-[0.14em] text-accent/65">
        <ListChecks size={11} /> Consulta guiada
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {area && (
          <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[9px] font-subtle text-text-sub/70">
            {area}
          </span>
        )}
        {urgency && (
          <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[9px] font-subtle text-text-sub/70">
            {urgency}
          </span>
        )}
      </div>
      {facts && (
        <p className="text-[11px] font-subtle leading-relaxed text-text-main/80">
          <span className="text-text-muted/55">Hechos: </span>{facts}
        </p>
      )}
      {goal && (
        <p className="mt-1 text-[11px] font-subtle leading-relaxed text-text-main/80">
          <span className="text-text-muted/55">Objetivo: </span>{goal}
        </p>
      )}
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        className="mt-2 border-none bg-transparent p-0 text-[9px] font-subtle text-accent/60 transition-all hover:text-accent">
        {expanded ? 'Ocultar consulta completa' : 'Ver consulta completa'}
      </button>
      {expanded && (
        <pre className="mt-2 max-h-[200px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-white/[0.05] bg-black/20 px-2.5 py-2 text-[10px] font-subtle leading-relaxed text-text-sub/65 scrollbar-thin">
          {content}
        </pre>
      )}
    </div>
  );
}

const FEEDBACK_REASONS: { value: FeedbackReason; label: string }[] = [
  { value: 'inaccurate', label: 'Información incorrecta' },
  { value: 'incomplete', label: 'Respuesta incompleta' },
  { value: 'outdated', label: 'Información desactualizada' },
  { value: 'wrong_source', label: 'Fuente incorrecta' },
  { value: 'other', label: 'Otro motivo' },
];

function SourcesBlock({ sources }: { sources: Source[] }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="mt-3 border-t border-white/[0.045] pt-2.5">
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="inline-flex items-center gap-1.5 rounded-md border-none bg-transparent px-1.5 py-1 text-[10px] font-subtle text-text-muted/60 transition-all hover:bg-white/[0.035] hover:text-accent"
        aria-expanded={isOpen}>
        <BookOpen size={12} className="text-accent/60" />
        <span>{sources.length} {sources.length === 1 ? 'fuente' : 'fuentes'}</span>
        <ChevronDown size={11} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {sources.map((source, index) => (
            <li
              key={source.id}
              className="rounded-lg border border-white/[0.045] bg-white/[0.012] px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="grid h-4 w-4 place-items-center rounded border border-accent/15 bg-accent/[0.06] text-[8px] font-emphasized text-accent/75">
                  {index + 1}
                </span>
                <span className="text-[10px] font-normal text-text-main/75">{source.document}</span>
                {source.article && (
                  <span className="text-[9px] font-subtle text-accent/60">Art. {source.article}</span>
                )}
                {typeof source.page === 'number' && (
                  <span className="text-[9px] font-subtle text-text-muted/50">pág. {source.page}</span>
                )}
                {source.scope === 'private' ? (
                  <span className="rounded border border-accent/12 bg-accent/[0.05] px-1.5 py-0.5 text-[8px] uppercase tracking-[0.1em] text-accent/65">
                    Privado
                  </span>
                ) : (
                  <span className={`rounded border px-1.5 py-0.5 text-[8px] ${
                    source.status === 'current'
                      ? 'border-accent/12 bg-accent/[0.05] text-accent/65'
                      : source.status === 'repealed'
                        ? 'border-danger/12 bg-danger/[0.05] text-danger/65'
                        : 'border-white/[0.06] bg-white/[0.02] text-text-muted/55'
                  }`}>
                    {source.statusLabel || 'Vigencia no registrada'}
                  </span>
                )}
                {source.version && (
                  <span className="text-[9px] font-subtle text-text-muted/40">v. {source.version}</span>
                )}
                {source.date && (
                  <span className="text-[9px] font-subtle text-text-muted/45">{source.date}</span>
                )}
                {source.url && (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-accent/12 bg-accent/[0.04] px-1.5 py-0.5 text-[8px] font-subtle text-accent/65 no-underline transition-all hover:bg-accent/[0.08] hover:text-accent"
                    title="Abrir la fuente oficial">
                    <ExternalLink size={9} /> Fuente oficial
                  </a>
                )}
              </div>
              <p className="mt-1.5 text-[10px] font-subtle leading-relaxed text-text-sub/60">
                {source.excerpt}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NextStepsBlock({ steps }: { steps: string[] }) {
  const [checked, setChecked] = useState<Set<number>>(new Set());

  if (steps.length === 0) return null;

  const toggle = (index: number) => {
    setChecked(prev => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  return (
    <div className="mt-3 rounded-xl border border-accent/10 bg-accent/[0.022] px-3.5 py-3">
      <div className="mb-2 flex items-center gap-1.5">
        <ListChecks size={12} className="text-accent/65" />
        <span className="text-[9px] uppercase tracking-[0.16em] text-accent/65">Próximos pasos</span>
        <span className="ml-auto text-[9px] font-subtle text-text-muted/40">
          {checked.size}/{steps.length}
        </span>
      </div>
      <ul className="flex flex-col gap-1">
        {steps.map((step, index) => {
          const isChecked = checked.has(index);
          return (
            <li key={`${index}-${step.slice(0, 20)}`}>
              <button
                type="button"
                onClick={() => toggle(index)}
                aria-pressed={isChecked}
                className="flex w-full items-start gap-2 rounded-md border-none bg-transparent px-1 py-1 text-left transition-all hover:bg-white/[0.025]">
                <span className={`mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded border ${
                  isChecked
                    ? 'border-accent/40 bg-accent/20 text-accent'
                    : 'border-white/[0.12] bg-transparent text-transparent'
                }`}>
                  <Check size={9} strokeWidth={3} />
                </span>
                <span className={`text-[11px] font-subtle leading-relaxed ${
                  isChecked ? 'text-text-muted/45 line-through' : 'text-text-main/75'
                }`}>
                  {step}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface Props {
  activeChat: Chat;
  loading: boolean;
  downloadStates: Record<string, DownloadState>;
  onCopyMessage: (text: string, id: string) => void;
  onDownloadModel: (modelName: string, purpose: string) => void;
  onDownloadMultiple: (models: ModelPrompt[]) => void;
  onSkipDownload: (modelName: string) => void;
  onCancelDownload: (modelName: string) => void;
  onFeedback: (messageId: string, payload: FeedbackPayload) => Promise<void>;
  copiedId: string | null;
}

function formatTime(ts?: number) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
}

export default function ChatMessages({
  activeChat, loading, downloadStates, onCopyMessage,
  onDownloadModel, onDownloadMultiple, onSkipDownload, onCancelDownload,
  onFeedback, copiedId,
}: Props) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messages = useMemo(() => activeChat?.messages || [], [activeChat?.messages]);

  const [feedbackOpenFor, setFeedbackOpenFor] = useState<string | null>(null);
  const [feedbackReason, setFeedbackReason] = useState<FeedbackReason | ''>('');
  const [feedbackSourceId, setFeedbackSourceId] = useState('');
  const [feedbackComment, setFeedbackComment] = useState('');
  const feedbackPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!feedbackOpenFor) return;
    const timer = window.setTimeout(() => {
      feedbackPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [feedbackOpenFor]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      setShowScrollBtn(scrollHeight - scrollTop - clientHeight > 300);
    };
    container.addEventListener('scroll', handleScroll);
    return () => container.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  const isAnyModelDownloading = Object.keys(downloadStates).length > 0;

  const openFeedback = (messageId: string) => {
    if (feedbackOpenFor === messageId) {
      setFeedbackOpenFor(null);
      return;
    }
    const existing = messages.find(message => message.id === messageId)?.feedback;
    setFeedbackReason(
      existing?.rating === 'not_helpful' && existing.reason
        ? existing.reason as FeedbackReason
        : '',
    );
    setFeedbackSourceId(existing?.sourceId ?? '');
    setFeedbackComment(existing?.comment ?? '');
    setFeedbackOpenFor(messageId);
  };

  const submitFeedback = async (messageId: string) => {
    const payload: FeedbackPayload = {
      rating: 'not_helpful',
      reason: feedbackReason || (feedbackComment.trim() ? 'other' : ''),
      ...(feedbackSourceId ? { sourceId: feedbackSourceId } : {}),
      ...(feedbackComment.trim() ? { comment: feedbackComment.trim() } : {}),
    };
    setFeedbackOpenFor(null);
    setFeedbackReason('');
    setFeedbackSourceId('');
    setFeedbackComment('');
    await onFeedback(messageId, payload);
  };

  const markHelpful = async (messageId: string) => {
    setFeedbackOpenFor(null);
    await onFeedback(messageId, { rating: 'helpful' });
  };

  return (
    <>
      <div
        className="flex-1 overflow-y-auto px-4 md:px-8 py-6 scroll-smooth flex flex-col items-center scrollbar-thin"
        ref={messagesContainerRef}>
        <div className="w-full max-w-[760px] flex flex-col gap-7">
          {messages.map((msg, idx) => {
            const canGiveFeedback = PERSISTED_MESSAGE_ID.test(msg.id);
            const displayContent = msg.role === 'assistant' && msg.nextSteps?.length
              ? contentWithoutNextSteps(msg.content)
              : msg.content;
            return (
            <div
              key={msg.id}
              className={`flex w-full animate-message ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              style={{ animationDelay: `${idx * 0.04}s` }}>

              {msg.role === 'assistant' ? (
                <div className="group flex w-full gap-3">
                  <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-accent/15 bg-accent/[0.07] text-accent">
                    <Scale size={13} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="text-[10px] uppercase tracking-[0.16em] text-text-muted/70">Sententia</span>
                      <span className="text-[10px] text-text-muted/50">{formatTime(msg.createdAt)}</span>
                      {Boolean(msg.metadata?.guided) && (
                        <span className="rounded border border-accent/10 bg-accent/[0.04] px-1.5 py-0.5 text-[8px] uppercase tracking-[0.1em] text-accent/55">
                          Guiada
                        </span>
                      )}
                      {Boolean(msg.metadata?.study_mode) && (
                        <span className="rounded border border-white/[0.06] bg-white/[0.02] px-1.5 py-0.5 text-[8px] uppercase tracking-[0.1em] text-text-muted/50">
                          Estudiante
                        </span>
                      )}
                    </div>

                    <div className="text-sm md:text-[0.9rem] font-subtle leading-[1.8] text-text-main/90 prose-legal">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{displayContent}</ReactMarkdown>
                    </div>

                    <NextStepsBlock steps={msg.nextSteps ?? []} />

                    {msg.sources && msg.sources.length > 0 && (
                      <SourcesBlock sources={msg.sources} />
                    )}

                    <div className="mt-2 flex items-center gap-1 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                      <button
                        type="button"
                        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[10px] font-subtle transition-all hover:bg-white/[0.04] hover:text-text-main ${
                          copiedId === msg.id ? 'text-accent' : 'text-text-muted/40'
                        }`}
                        onClick={() => onCopyMessage(msg.content, msg.id)}
                        title="Copiar respuesta"
                        aria-label="Copiar respuesta">
                        {copiedId === msg.id ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedId === msg.id ? 'Copiado' : 'Copiar'}</span>
                      </button>

                      {canGiveFeedback && (
                        <>
                          <span className="mx-1 h-3 w-px bg-white/[0.05]" />

                          <button
                            type="button"
                            onClick={() => void markHelpful(msg.id)}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-all hover:bg-white/[0.04] ${
                              msg.feedback?.rating === 'helpful'
                                ? 'text-accent'
                                : 'text-text-muted/40 hover:text-text-main'
                            }`}
                            title="Respuesta útil"
                            aria-label="Respuesta útil"
                            aria-pressed={msg.feedback?.rating === 'helpful'}>
                            <ThumbsUp size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openFeedback(msg.id)}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-all hover:bg-white/[0.04] ${
                              msg.feedback?.rating === 'not_helpful'
                                ? 'text-danger/80'
                                : 'text-text-muted/40 hover:text-text-main'
                            }`}
                            title="Respuesta no útil"
                            aria-label="Respuesta no útil"
                            aria-pressed={msg.feedback?.rating === 'not_helpful'}>
                            <ThumbsDown size={12} />
                          </button>

                          {msg.feedback && (
                            <span className="ml-1 inline-flex items-center gap-1 text-[9px] font-subtle text-text-muted/40">
                              <Check size={10} className="text-accent/60" /> Registrado
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    {feedbackOpenFor === msg.id && (
                      <div
                        ref={feedbackPanelRef}
                        className="mt-2 rounded-xl border border-white/[0.06] bg-white/[0.015] px-3.5 py-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-[10px] font-subtle text-text-main/75">¿Qué faltó en esta respuesta?</p>
                          <button
                            type="button"
                            onClick={() => setFeedbackOpenFor(null)}
                            className="rounded border-none bg-transparent p-1 text-text-muted/40 transition-all hover:bg-white/[0.04] hover:text-text-main"
                            aria-label="Cerrar feedback">
                            <X size={11} />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {FEEDBACK_REASONS.map(reason => (
                            <button
                              key={reason.value}
                              type="button"
                              onClick={() => setFeedbackReason(reason.value)}
                              className={`rounded-md border px-2 py-1 text-[9.5px] font-subtle transition-all ${
                                feedbackReason === reason.value
                                  ? 'border-accent/25 bg-accent/[0.08] text-accent/80'
                                  : 'border-white/[0.06] bg-transparent text-text-muted/55 hover:border-white/[0.12] hover:text-text-main'
                              }`}>
                              {reason.label}
                            </button>
                          ))}
                        </div>

                        {feedbackReason === 'wrong_source' && msg.sources && msg.sources.length > 0 && (
                          <div className="mt-2.5">
                            <p className="mb-1.5 text-[9px] font-subtle text-text-muted/50">¿Qué fuente fue incorrecta?</p>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.sources.map(source => (
                                <button
                                  key={source.id}
                                  type="button"
                                  onClick={() => setFeedbackSourceId(
                                    feedbackSourceId === source.id ? '' : source.id,
                                  )}
                                  className={`max-w-full truncate rounded-md border px-2 py-1 text-[9px] font-subtle transition-all ${
                                    feedbackSourceId === source.id
                                      ? 'border-danger/20 bg-danger/[0.07] text-danger/75'
                                      : 'border-white/[0.06] text-text-muted/55 hover:border-white/[0.12] hover:text-text-main'
                                  }`}>
                                  {source.document}{typeof source.page === 'number' ? ` · p. ${source.page}` : ''}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <textarea
                          value={feedbackComment}
                          onChange={(event) => setFeedbackComment(event.target.value)}
                          rows={2}
                          placeholder="Comentario opcional para mejorar la respuesta."
                          className="mt-2.5 w-full resize-none rounded-lg border border-white/[0.06] bg-white/[0.012] px-2.5 py-2 text-[10px] font-subtle leading-relaxed text-text-main outline-none placeholder:text-text-muted/35 focus:border-accent/20 scrollbar-thin"
                        />

                        <div className="mt-2 flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setFeedbackOpenFor(null)}
                            className="rounded-md border-none bg-transparent px-2.5 py-1.5 text-[9.5px] font-subtle text-text-muted/55 transition-all hover:bg-white/[0.04] hover:text-text-main">
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => void submitFeedback(msg.id)}
                            className="rounded-md border-none bg-accent/10 px-3 py-1.5 text-[9.5px] font-emphasized text-accent transition-all hover:bg-accent/15">
                            Enviar valoración
                          </button>
                        </div>
                      </div>
                    )}

                    {msg.modelPrompt && (
                      <div className="mt-3 flex flex-wrap gap-2.5">
                        <button type="button"
                          className="rounded-lg px-3.5 py-2 text-micro font-emphasized cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed bg-accent/10 text-accent hover:bg-accent/15 border-none"
                          onClick={() => onDownloadModel(msg.modelPrompt!.model, msg.modelPrompt!.purpose)}
                          disabled={loading || isAnyModelDownloading}>Sí, descargar modelo</button>
                        <button type="button"
                          className="rounded-lg px-3.5 py-2 text-micro font-[400] cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed text-text-muted hover:text-text-sub hover:bg-white/[0.03] border-none bg-transparent"
                          onClick={() => onSkipDownload(msg.modelPrompt!.model)}
                          disabled={loading || isAnyModelDownloading}>No ahora</button>
                      </div>
                    )}

                    {msg.modelPrompts && msg.modelPrompts.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2.5">
                        <button type="button"
                          className="rounded-lg px-3.5 py-2 text-micro font-emphasized cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed bg-accent/10 text-accent hover:bg-accent/15 border-none"
                          onClick={() => onDownloadMultiple(msg.modelPrompts!)}
                          disabled={loading || isAnyModelDownloading}>Sí, descargar {msg.modelPrompts.length} modelos</button>
                        <button type="button"
                          className="rounded-lg px-3.5 py-2 text-micro font-[400] cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed text-text-muted hover:text-text-sub hover:bg-white/[0.03] border-none bg-transparent"
                          onClick={() => onSkipDownload(msg.modelPrompts!.map(m => m.model).join(' y '))}
                          disabled={loading || isAnyModelDownloading}>No ahora</button>
                        <div className="mt-2 flex w-full flex-wrap items-center gap-2 border-t border-white/[0.03] pt-2">
                          <span className="text-[10px] text-text-muted/50 font-subtle">O solo uno:</span>
                          {msg.modelPrompts.map(m => (
                            <button key={m.model} type="button"
                              className="bg-transparent border border-white/[0.04] text-text-muted/60 text-[10px] cursor-pointer px-2 py-1 rounded-md transition-all hover:text-text-sub hover:border-white/10 hover:bg-white/[0.02] disabled:opacity-30 disabled:cursor-not-allowed"
                              onClick={() => onDownloadModel(m.model, m.purpose)}
                              disabled={loading || !!downloadStates[m.model]} title={m.purpose}>{m.model}</button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="group flex max-w-[80%] flex-col items-end md:max-w-[72%]">
                  <div className="rounded-2xl rounded-br-md border border-accent/[0.12] bg-accent/[0.07] px-4 py-3">
                    {msg.metadata?.guided ? (
                      <GuidedUserContent content={msg.content} />
                    ) : (
                      <div className="text-sm md:text-[0.9rem] font-subtle leading-[1.75] text-text-main prose-legal">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 pr-1">
                    <button
                      type="button"
                      className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] transition-all opacity-0 group-hover:opacity-100 hover:bg-white/[0.04] ${
                        copiedId === msg.id ? 'text-accent' : 'text-text-muted/35 hover:text-text-main'
                      }`}
                      onClick={() => onCopyMessage(msg.content, msg.id)}
                      title="Copiar consulta"
                      aria-label="Copiar consulta">
                      {copiedId === msg.id ? <Check size={11} /> : <Copy size={11} />}
                    </button>
                    <span className="text-[10px] font-subtle text-text-muted/55">{formatTime(msg.createdAt)}</span>
                  </div>
                </div>
              )}
            </div>
            );
          })}

          {loading && !messages.some(m => m.status === 'streaming') && (
            <div className="flex w-full gap-3">
              <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-accent/15 bg-accent/[0.07] text-accent">
                <Scale size={13} />
              </div>
              <div className="flex items-center gap-2.5 pt-1">
                <span className="flex gap-1.5">
                  <span className="w-[3px] h-[3px] rounded-full bg-accent/50 animate-pulse" style={{ animationDelay: '0s', animationDuration: '1.5s' }} />
                  <span className="w-[3px] h-[3px] rounded-full bg-accent/50 animate-pulse" style={{ animationDelay: '0.3s', animationDuration: '1.5s' }} />
                  <span className="w-[3px] h-[3px] rounded-full bg-accent/50 animate-pulse" style={{ animationDelay: '0.6s', animationDuration: '1.5s' }} />
                </span>
                <span className="text-[11px] font-subtle tracking-[0.02em] text-text-muted/45">Analizando jurisprudencia…</span>
              </div>
            </div>
          )}

          <ModelDownloadBanner downloadStates={downloadStates} onCancel={onCancelDownload} />
          <div ref={messagesEndRef} />
        </div>
      </div>

      {showScrollBtn && (
        <button
          className="fixed bottom-28 right-6 z-20 grid h-8 w-8 place-items-center rounded-full border border-white/[0.06] bg-panel-2/90 text-text-muted/50 backdrop-blur-md cursor-pointer transition-all hover:border-accent/20 hover:text-accent"
          onClick={scrollToBottom}
          title="Ir al final"
          aria-label="Ir al final">
          <ArrowDown size={14} />
        </button>
      )}
    </>
  );
}
