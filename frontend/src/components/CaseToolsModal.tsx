import { useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle, Check, ClipboardList, Copy, Download, FileSignature,
  Loader2, Sparkles, Trash2, X,
} from 'lucide-react';
import { chatService } from '../services/api';
import { downloadMarkdown } from '../utils';
import type {
  Chat,
  DocumentDraft,
  DraftType,
  SummaryResponse,
} from '../types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  chat: Chat | null;
  initialTab?: CaseToolsTab;
}

export type CaseToolsTab = 'summary' | 'drafts';

const DRAFT_TYPES: { value: DraftType; label: string }[] = [
  { value: 'claim_letter', label: 'Carta de reclamo' },
  { value: 'demand', label: 'Demanda' },
  { value: 'protection', label: 'Recurso de protección' },
  { value: 'contract', label: 'Contrato' },
  { value: 'power', label: 'Poder' },
  { value: 'other', label: 'Otro documento' },
];

function formatDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function CaseToolsModal({
  isOpen,
  onClose,
  chat,
  initialTab = 'summary',
}: Props) {
  const [tab, setTab] = useState<CaseToolsTab>(initialTab);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [drafts, setDrafts] = useState<DocumentDraft[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [draftType, setDraftType] = useState<DraftType>('claim_letter');
  const [instructions, setInstructions] = useState('');
  const [generating, setGenerating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const chatId = chat?.id ?? null;
  const selectedDraft = useMemo(
    () => drafts.find(draft => draft.id === selectedDraftId) ?? drafts[0] ?? null,
    [drafts, selectedDraftId],
  );

  const refreshDrafts = useCallback(async (conversationId: string) => {
    setDraftsLoading(true);
    try {
      const { data } = await chatService.listDrafts(conversationId);
      setDrafts(data);
      setSelectedDraftId(prev => prev ?? data[0]?.id ?? null);
    } catch {
      setError('No se pudieron cargar los borradores de esta conversación.');
    } finally {
      setDraftsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setError('');
    setSummary(null);
    setCopied(false);
    setPendingDelete(null);
    if (chatId) void refreshDrafts(chatId);
    else setDrafts([]);
  }, [isOpen, initialTab, chatId, refreshDrafts]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !generating && !summaryLoading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, generating, summaryLoading, onClose]);

  if (!isOpen || !chat) return null;

  const handleGenerateSummary = async () => {
    setSummaryLoading(true);
    setError('');
    try {
      const { data } = await chatService.summarizeConversation(chat.id);
      setSummary(data);
    } catch (err) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(axiosErr?.response?.data?.error || 'No se pudo generar el resumen.');
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleGenerateDraft = async () => {
    setGenerating(true);
    setError('');
    try {
      const { data } = await chatService.createDraft(chat.id, {
        document_type: draftType,
        instructions: instructions.trim(),
      });
      setDrafts(prev => [data, ...prev]);
      setSelectedDraftId(data.id);
      setInstructions('');
      setTab('drafts');
    } catch (err) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(axiosErr?.response?.data?.error || 'No se pudo generar el borrador.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteDraft = async (draft: DocumentDraft) => {
    setDeletingId(draft.id);
    setError('');
    try {
      await chatService.deleteDraft(draft.id);
      setDrafts(prev => {
        const next = prev.filter(item => item.id !== draft.id);
        if (selectedDraftId === draft.id) setSelectedDraftId(next[0]?.id ?? null);
        return next;
      });
      setPendingDelete(null);
    } catch {
      setError('No se pudo eliminar el borrador.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('No se pudo copiar al portapapeles.');
    }
  };

  const downloadContent = tab === 'summary'
    ? (summary ? { title: `Resumen ${chat.title}`, content: summary.markdown } : null)
    : (selectedDraft ? { title: selectedDraft.title, content: selectedDraft.content } : null);

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center animate-fade-in"
      onClick={() => !generating && !summaryLoading && onClose()}>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        className="relative flex max-h-[88vh] w-[780px] max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-white/[0.05] bg-surface shadow-[0_32px_80px_rgba(0,0,0,0.65)] animate-modal"
        onClick={(event) => event.stopPropagation()}>

        <header className="flex items-start justify-between gap-4 border-b border-white/[0.04] px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-accent/15 bg-accent/[0.07] text-accent">
              {tab === 'summary' ? <ClipboardList size={16} /> : <FileSignature size={16} />}
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-normal tracking-[-0.015em] text-text-main">
                Herramientas del caso
              </h2>
              <p className="mt-1 max-w-[470px] truncate text-[11px] font-subtle leading-relaxed text-text-sub/70">
                {chat.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={generating || summaryLoading}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-text-main disabled:cursor-not-allowed disabled:opacity-40"
            title="Cerrar" aria-label="Cerrar">
            <X size={15} />
          </button>
        </header>

        <div className="flex items-center gap-1 border-b border-white/[0.03] px-6 pt-3">
          <button
            type="button"
            onClick={() => setTab('summary')}
            className={`border-0 border-b-2 bg-transparent px-3 py-2 text-[11px] font-subtle transition-all ${
              tab === 'summary'
                ? 'border-accent text-accent'
                : 'border-transparent text-text-muted/60 hover:text-text-main'
            }`}>
            Resumen para asesoría
          </button>
          <button
            type="button"
            onClick={() => setTab('drafts')}
            className={`border-0 border-b-2 bg-transparent px-3 py-2 text-[11px] font-subtle transition-all ${
              tab === 'drafts'
                ? 'border-accent text-accent'
                : 'border-transparent text-text-muted/60 hover:text-text-main'
            }`}>
            Borradores {drafts.length > 0 && <span className="ml-1 text-text-muted/45">({drafts.length})</span>}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg bg-danger/[0.07] px-3 py-2.5 text-[11px] font-subtle text-danger/80">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'summary' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.04] bg-white/[0.012] px-4 py-3.5">
                <div>
                  <p className="text-[12px] font-subtle text-text-main/85">Resumen exportable del caso</p>
                  <p className="mt-0.5 text-[10px] font-subtle leading-relaxed text-text-muted/55">
                    Hechos, normativa citada, puntos abiertos y próximos pasos para revisión profesional.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleGenerateSummary()}
                  disabled={summaryLoading}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border-none bg-accent/10 px-3.5 py-2 text-[11px] font-emphasized text-accent transition-all hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50">
                  {summaryLoading ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                  {summary ? 'Regenerar' : 'Generar resumen'}
                </button>
              </div>

              {!summary && !summaryLoading && (
                <div className="rounded-xl border border-white/[0.04] bg-white/[0.01] px-5 py-10 text-center">
                  <ClipboardList size={22} strokeWidth={1.4} className="mx-auto mb-2 text-text-muted/30" />
                  <p className="text-[11px] font-subtle text-text-muted/55">
                    Genera un resumen cuando la conversación tenga los antecedentes suficientes.
                  </p>
                </div>
              )}

              {summary && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[9px] font-subtle ${
                      summary.usedLlm
                        ? 'border-accent/12 bg-accent/[0.05] text-accent/70'
                        : 'border-white/[0.06] bg-white/[0.02] text-text-muted/55'
                    }`}>
                      {summary.usedLlm ? 'Generado con el modelo local' : 'Resumen determinista sin modelo'}
                    </span>
                    <span className="text-[9px] font-subtle text-text-muted/40">
                      {new Date(summary.generatedAt).toLocaleString('es-CL')}
                    </span>
                    <div className="ml-auto flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCopy(summary.markdown)}
                        className="inline-flex items-center gap-1.5 rounded-md border-none bg-transparent px-2 py-1 text-[10px] font-subtle text-text-muted/55 transition-all hover:bg-white/[0.04] hover:text-text-main">
                        {copied ? <Check size={11} className="text-accent" /> : <Copy size={11} />}
                        {copied ? 'Copiado' : 'Copiar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadMarkdown(`Resumen ${chat.title}`, summary.markdown)}
                        className="inline-flex items-center gap-1.5 rounded-md border-none bg-transparent px-2 py-1 text-[10px] font-subtle text-text-muted/55 transition-all hover:bg-white/[0.04] hover:text-text-main">
                        <Download size={11} /> Descargar .md
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.04] bg-white/[0.012] px-5 py-4">
                    <div className="prose-legal text-[12px] font-subtle leading-[1.75] text-text-main/85">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{summary.markdown}</ReactMarkdown>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'drafts' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_1fr]">
              <div className="flex flex-col gap-4">
                <div className="rounded-xl border border-white/[0.04] bg-white/[0.012] p-4">
                  <p className="mb-3 text-[9px] uppercase tracking-[0.16em] text-text-muted/65">Nuevo borrador</p>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-subtle text-text-muted/55">Tipo de documento</span>
                    <select
                      value={draftType}
                      onChange={(event) => setDraftType(event.target.value as DraftType)}
                      className="rounded-lg border border-white/[0.06] bg-panel-2 px-2.5 py-2 text-[11px] font-subtle text-text-main outline-none focus:border-accent/25">
                      {DRAFT_TYPES.map(type => (
                        <option key={type.value} value={type.value}>{type.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="mt-3 flex flex-col gap-1.5">
                    <span className="text-[10px] font-subtle text-text-muted/55">Instrucciones (opcional)</span>
                    <textarea
                      value={instructions}
                      onChange={(event) => setInstructions(event.target.value)}
                      rows={3}
                      placeholder="Ej.: dirigido al empleador, incluir petitorio de indemnización."
                      className="resize-none rounded-lg border border-white/[0.06] bg-white/[0.012] px-2.5 py-2 text-[11px] font-subtle leading-relaxed text-text-main outline-none placeholder:text-text-muted/35 focus:border-accent/25 scrollbar-thin"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleGenerateDraft()}
                    disabled={generating}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border-none bg-accent/10 px-3 py-2 text-[11px] font-emphasized text-accent transition-all hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50">
                    {generating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                    {generating ? 'Redactando…' : 'Generar borrador'}
                  </button>
                  <p className="mt-2 text-[9px] font-subtle leading-relaxed text-text-muted/40">
                    Se usarán los hechos y fuentes de esta conversación. Los datos faltantes quedarán marcados para completar.
                  </p>
                </div>

                <div>
                  <p className="mb-2 text-[9px] uppercase tracking-[0.16em] text-text-muted/65">Guardados</p>
                  {draftsLoading ? (
                    <div className="flex items-center gap-2 py-4 text-[10px] font-subtle text-text-muted/50">
                      <Loader2 size={12} className="animate-spin" /> Cargando…
                    </div>
                  ) : drafts.length === 0 ? (
                    <p className="rounded-lg border border-white/[0.04] bg-white/[0.01] px-3 py-4 text-[10px] font-subtle leading-relaxed text-text-muted/45">
                      Aún no hay borradores en esta conversación.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {drafts.map(draft => (
                        <div
                          key={draft.id}
                          className={`group flex items-start gap-2 rounded-lg border px-2.5 py-2 transition-all ${
                            selectedDraft?.id === draft.id
                              ? 'border-accent/18 bg-accent/[0.04]'
                              : 'border-white/[0.04] bg-white/[0.01] hover:border-white/[0.08]'
                          }`}>
                          <button
                            type="button"
                            onClick={() => setSelectedDraftId(draft.id)}
                            className="min-w-0 flex-1 border-none bg-transparent p-0 text-left">
                            <p className="truncate text-[10.5px] font-subtle text-text-main/80">{draft.documentTypeLabel}</p>
                            <p className="mt-0.5 text-[9px] font-subtle text-text-muted/40">{formatDate(draft.createdAt)}</p>
                          </button>
                          {pendingDelete === draft.id ? (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteDraft(draft)}
                                disabled={deletingId === draft.id}
                                className="rounded border-none bg-danger/10 px-1.5 py-0.5 text-[9px] text-danger/80">
                                {deletingId === draft.id ? '…' : 'Sí'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDelete(null)}
                                className="rounded border-none bg-transparent px-1 py-0.5 text-[9px] text-text-muted/50">
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDelete(draft.id)}
                              className="shrink-0 rounded border-none bg-transparent p-1 text-text-muted/30 opacity-0 transition-all hover:bg-danger/[0.07] hover:text-danger/70 group-hover:opacity-100"
                              title="Eliminar borrador" aria-label="Eliminar borrador">
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="min-w-0">
                {selectedDraft ? (
                  <div className="flex h-full flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-subtle text-text-main/70">{selectedDraft.title}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[8px] font-subtle ${
                        selectedDraft.usedLlm
                          ? 'border-accent/12 bg-accent/[0.05] text-accent/65'
                          : 'border-white/[0.06] bg-white/[0.02] text-text-muted/50'
                      }`}>
                        {selectedDraft.usedLlm ? 'Modelo local' : 'Plantilla base'}
                      </span>
                      <div className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleCopy(selectedDraft.content)}
                          className="inline-flex items-center gap-1 rounded-md border-none bg-transparent px-1.5 py-1 text-[9px] font-subtle text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-text-main">
                          {copied ? <Check size={10} className="text-accent" /> : <Copy size={10} />}
                          {copied ? 'Copiado' : 'Copiar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadMarkdown(selectedDraft.title, selectedDraft.content)}
                          className="inline-flex items-center gap-1 rounded-md border-none bg-transparent px-1.5 py-1 text-[9px] font-subtle text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-text-main">
                          <Download size={10} /> .md
                        </button>
                      </div>
                    </div>
                    <div className="max-h-[430px] overflow-y-auto rounded-xl border border-white/[0.04] bg-white/[0.012] px-4 py-4 scrollbar-thin">
                      <div className="prose-legal text-[11.5px] font-subtle leading-[1.7] text-text-main/85">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{selectedDraft.content}</ReactMarkdown>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-xl border border-white/[0.04] bg-white/[0.01] px-5 text-center">
                    <FileSignature size={22} strokeWidth={1.4} className="mb-2 text-text-muted/30" />
                    <p className="text-[11px] font-subtle text-text-muted/50">
                      Genera un borrador o selecciona uno guardado para verlo aquí.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-white/[0.04] px-6 py-3">
          <p className="text-[9px] font-subtle leading-relaxed text-text-muted/45">
            {downloadContent
              ? 'Contenido generado con IA. Requiere revisión y firma de un profesional del derecho.'
              : 'Los borradores se guardan asociados a esta conversación.'}
          </p>
          <span className="text-[9px] font-subtle text-text-muted/35">
            {chat.messages.length} mensajes
          </span>
        </footer>
      </div>
    </div>
  );
}
