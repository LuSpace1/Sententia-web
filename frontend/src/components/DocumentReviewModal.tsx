import { useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle, AlertTriangle, BookOpen, Check, CheckCircle2, ChevronDown,
  Copy, Download, ExternalLink, FileSearch, ListChecks, Loader2, RefreshCw, ShieldCheck, X,
} from 'lucide-react';
import { chatService } from '../services/api';
import { downloadMarkdown } from '../utils';
import type {
  DocumentFinding,
  DocumentReview,
  FindingSeverity,
  Source,
  UserDocument,
} from '../types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  document: UserDocument | null;
}

const SEVERITY_STYLES: Record<FindingSeverity, {
  label: string;
  badge: string;
  border: string;
  dot: string;
}> = {
  high: {
    label: 'Alta',
    badge: 'border-danger/20 bg-danger/[0.08] text-danger/80',
    border: 'border-danger/12',
    dot: 'bg-danger',
  },
  medium: {
    label: 'Media',
    badge: 'border-accent/20 bg-accent/[0.08] text-accent/80',
    border: 'border-accent/10',
    dot: 'bg-accent',
  },
  low: {
    label: 'Baja',
    badge: 'border-white/[0.08] bg-white/[0.03] text-text-muted/65',
    border: 'border-white/[0.05]',
    dot: 'bg-text-muted/50',
  },
};

function formatDate(timestamp?: number) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleString('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function FindingCard({ finding, index }: { finding: DocumentFinding; index: number }) {
  const style = SEVERITY_STYLES[finding.severity] ?? SEVERITY_STYLES.low;

  return (
    <article className={`rounded-xl border ${style.border} bg-white/[0.012] px-4 py-3.5`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`grid h-5 w-5 place-items-center rounded-md border text-[9px] font-emphasized ${style.badge}`}>
          {index + 1}
        </span>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[8px] uppercase tracking-[0.12em] ${style.badge}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
          Prioridad {style.label}
        </span>
        <span className="text-[9px] uppercase tracking-[0.12em] text-text-muted/45">
          {finding.category}
        </span>
      </div>

      <h4 className="mt-2 text-[12.5px] font-normal leading-snug text-text-main/90">
        {finding.title}
      </h4>

      {finding.excerpt && (
        <blockquote className="mt-2 rounded-lg border-l-2 border-white/[0.12] bg-black/20 px-3 py-2 text-[10.5px] font-subtle leading-relaxed text-text-sub/70">
          {finding.excerpt}
        </blockquote>
      )}

      <div className="mt-2.5 grid gap-2 text-[10.5px] font-subtle leading-relaxed">
        <p className="text-text-sub/70">
          <span className="text-text-muted/55">Por qué importa: </span>
          {finding.explanation}
        </p>
        <p className="text-text-main/75">
          <span className="text-accent/65">Recomendación: </span>
          {finding.recommendation}
        </p>
        {finding.legalBasis && (
          <p className="text-text-muted/55">
            <span className="text-text-muted/40">Base jurídica a verificar: </span>
            {finding.legalBasis}
          </p>
        )}
      </div>
    </article>
  );
}

function ReviewSources({ sources }: { sources: Source[] }) {
  const [isOpen, setIsOpen] = useState(false);
  if (sources.length === 0) return null;

  return (
    <div className="rounded-xl border border-white/[0.05] bg-white/[0.012] px-4 py-3">
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="inline-flex w-full items-center gap-2 border-none bg-transparent p-0 text-left text-[10px] font-subtle text-text-muted/65 transition-all hover:text-accent"
        aria-expanded={isOpen}>
        <BookOpen size={12} className="text-accent/60" />
        <span>{sources.length} {sources.length === 1 ? 'fuente legal recuperada' : 'fuentes legales recuperadas'}</span>
        <ChevronDown size={11} className={`ml-auto transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <ul className="mt-2.5 flex flex-col gap-1.5">
          {sources.map((source, index) => (
            <li key={source.id} className="rounded-lg border border-white/[0.04] bg-black/15 px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="grid h-4 w-4 place-items-center rounded border border-accent/15 bg-accent/[0.06] text-[8px] font-emphasized text-accent/75">
                  {index + 1}
                </span>
                <span className="text-[10px] text-text-main/75">{source.document}</span>
                {source.article && (
                  <span className="text-[9px] text-accent/60">Art. {source.article}</span>
                )}
                {typeof source.page === 'number' && (
                  <span className="text-[9px] text-text-muted/45">pág. {source.page}</span>
                )}
                <span className={`rounded border px-1.5 py-0.5 text-[8px] ${
                  source.status === 'current'
                    ? 'border-accent/12 bg-accent/[0.05] text-accent/65'
                    : source.status === 'repealed'
                      ? 'border-danger/12 bg-danger/[0.05] text-danger/65'
                      : 'border-white/[0.06] bg-white/[0.02] text-text-muted/50'
                }`}>
                  {source.statusLabel || 'Vigencia no registrada'}
                </span>
                {source.url && (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-accent/12 bg-accent/[0.04] px-1.5 py-0.5 text-[8px] text-accent/65 no-underline transition-all hover:bg-accent/[0.08] hover:text-accent"
                    title="Abrir la fuente oficial">
                    <ExternalLink size={8} /> Fuente oficial
                  </a>
                )}
              </div>
              {source.excerpt && (
                <p className="mt-1.5 line-clamp-3 text-[9.5px] font-subtle leading-relaxed text-text-sub/55">
                  {source.excerpt}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function DocumentReviewModal({ isOpen, onClose, document }: Props) {
  const [review, setReview] = useState<DocumentReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showFullReport, setShowFullReport] = useState(false);

  const documentId = document?.id ?? null;

  const loadOrGenerate = useCallback(async (signal: { cancelled: boolean }) => {
    if (!documentId) return;
    setError('');
    setReview(null);
    setLoading(true);
    try {
      const { data } = await chatService.getDocumentReview(documentId);
      if (!signal.cancelled) setReview(data);
    } catch (err) {
      const axiosErr = err as { response?: { status?: number; data?: { error?: string } } };
      if (signal.cancelled) return;
      if (axiosErr?.response?.status !== 404) {
        setError(
          axiosErr?.response?.data?.error
          || 'No se pudo cargar la revisión del documento.',
        );
        return;
      }

      setGenerating(true);
      try {
        const { data } = await chatService.reviewDocument(documentId);
        if (!signal.cancelled) setReview(data);
      } catch (generateErr) {
        const generateAxiosErr = generateErr as { response?: { data?: { error?: string } } };
        if (!signal.cancelled) {
          setError(
            generateAxiosErr?.response?.data?.error
            || 'No se pudo revisar el documento. Inténtalo nuevamente.',
          );
        }
      } finally {
        if (!signal.cancelled) setGenerating(false);
      }
    } finally {
      if (!signal.cancelled) setLoading(false);
    }
  }, [documentId]);

  useEffect(() => {
    if (!isOpen || !documentId) return;
    const signal = { cancelled: false };
    void loadOrGenerate(signal);
    return () => { signal.cancelled = true; };
  }, [isOpen, documentId, loadOrGenerate]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !generating) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, generating, onClose]);

  const counts = useMemo(() => {
    const result: Record<FindingSeverity, number> = { high: 0, medium: 0, low: 0 };
    for (const finding of review?.findings ?? []) result[finding.severity] += 1;
    return result;
  }, [review]);

  if (!isOpen || !document) return null;

  const handleRegenerate = async () => {
    if (generating || !documentId) return;
    setGenerating(true);
    setError('');
    try {
      const { data } = await chatService.reviewDocument(documentId);
      setReview(data);
    } catch (err) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(
        axiosErr?.response?.data?.error
        || 'No se pudo actualizar la revisión.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!review) return;
    try {
      await navigator.clipboard.writeText(review.markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('No se pudo copiar el informe al portapapeles.');
    }
  };

  const busy = loading || generating;

  return (
    <div
      className="fixed inset-0 z-[1300] flex items-center justify-center animate-fade-in"
      onClick={() => !busy && onClose()}>
      <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" />
      <div
        className="relative flex max-h-[90vh] w-[820px] max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-white/[0.05] bg-surface shadow-[0_32px_80px_rgba(0,0,0,0.7)] animate-modal"
        onClick={(event) => event.stopPropagation()}>

        <header className="flex items-start justify-between gap-4 border-b border-white/[0.04] px-6 py-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-accent/15 bg-accent/[0.07] text-accent">
              <FileSearch size={16} />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-normal tracking-[-0.015em] text-text-main">
                Revisión de documento
              </h2>
              <p className="mt-1 max-w-[520px] truncate text-[11px] font-subtle text-text-sub/70">
                {document.name}
                {review?.documentType ? ` · ${review.documentType}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-text-main disabled:cursor-not-allowed disabled:opacity-40"
            title="Cerrar" aria-label="Cerrar">
            <X size={15} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
          {busy && !review ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="grid h-12 w-12 place-items-center rounded-2xl border border-accent/15 bg-accent/[0.06]">
                <Loader2 size={22} className="animate-spin text-accent" />
              </div>
              <div>
                <p className="text-[12px] font-subtle text-text-main/80">
                  {generating ? 'Revisando cláusulas, obligaciones y formalidades…' : 'Cargando revisión…'}
                </p>
                <p className="mt-1 max-w-[360px] text-[10px] font-subtle leading-relaxed text-text-muted/50">
                  La primera revisión puede tardar unos segundos. El documento se procesa en el backend de Sententia y no se usa para entrenar el corpus.
                </p>
              </div>
            </div>
          ) : error && !review ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-danger/12 bg-danger/[0.05] px-5 py-10 text-center">
              <AlertCircle size={22} className="text-danger/70" />
              <p className="max-w-[420px] text-[11px] font-subtle leading-relaxed text-danger/80">
                {error}
              </p>
              <button
                type="button"
                onClick={() => void loadOrGenerate({ cancelled: false })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent/10 px-3 py-1.5 text-[10px] font-emphasized text-accent transition-all hover:bg-accent/15">
                <RefreshCw size={11} /> Reintentar
              </button>
            </div>
          ) : review ? (
            <div className="flex flex-col gap-4">
              <section className="rounded-xl border border-accent/10 bg-accent/[0.022] px-4 py-3.5">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <ShieldCheck size={13} className="text-accent/70" />
                  <span className="text-[9px] uppercase tracking-[0.16em] text-accent/65">
                    Resumen de la revisión
                  </span>
                  <span className="ml-auto text-[9px] font-subtle text-text-muted/45">
                    {formatDate(review.createdAt)}
                  </span>
                </div>
                <div className="text-[11px] font-subtle leading-relaxed text-text-main/80 prose-legal">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{review.summary}</ReactMarkdown>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(['high', 'medium', 'low'] as FindingSeverity[]).map(severity => (
                    <span
                      key={severity}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[8.5px] uppercase tracking-[0.1em] ${SEVERITY_STYLES[severity].badge}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_STYLES[severity].dot}`} />
                      {counts[severity]} {SEVERITY_STYLES[severity].label.toLowerCase()}
                    </span>
                  ))}
                  <span className="ml-auto inline-flex items-center gap-1 text-[8.5px] font-subtle text-text-muted/40">
                    {review.usedLlm ? 'Informe redactado con modelo local' : 'Informe determinista, sin LLM'}
                  </span>
                </div>
              </section>

              <section>
                <div className="mb-2 flex items-center gap-2">
                  <AlertTriangle size={13} className="text-accent/65" />
                  <h3 className="text-[9px] uppercase tracking-[0.18em] text-text-muted/65">
                    Hallazgos
                  </h3>
                  <span className="text-[9px] font-subtle text-text-muted/40">
                    {review.findings.length}
                  </span>
                </div>
                {review.findings.length === 0 ? (
                  <div className="rounded-xl border border-white/[0.05] bg-white/[0.012] px-4 py-6 text-center">
                    <CheckCircle2 size={20} className="mx-auto mb-2 text-accent/60" />
                    <p className="text-[11px] font-subtle text-text-muted/60">
                      No se detectaron señales de alerta con las reglas automáticas.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {review.findings.map((finding, index) => (
                      <FindingCard key={finding.id} finding={finding} index={index} />
                    ))}
                  </div>
                )}
              </section>

              {review.nextSteps.length > 0 && (
                <section className="rounded-xl border border-white/[0.05] bg-white/[0.012] px-4 py-3.5">
                  <div className="mb-2 flex items-center gap-2">
                    <ListChecks size={13} className="text-accent/65" />
                    <h3 className="text-[9px] uppercase tracking-[0.18em] text-text-muted/65">
                      Próximos pasos
                    </h3>
                  </div>
                  <ol className="flex flex-col gap-1.5">
                    {review.nextSteps.map((step, index) => (
                      <li key={`${index}-${step.slice(0, 24)}`} className="flex items-start gap-2">
                        <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-accent/15 bg-accent/[0.05] text-[8px] text-accent/70">
                          {index + 1}
                        </span>
                        <span className="text-[10.5px] font-subtle leading-relaxed text-text-main/75">
                          {step}
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              <ReviewSources sources={review.sources} />

              <section className="rounded-xl border border-white/[0.05] bg-white/[0.012]">
                <button
                  type="button"
                  onClick={() => setShowFullReport(prev => !prev)}
                  className="flex w-full items-center gap-2 px-4 py-3 text-left text-[10px] font-subtle text-text-muted/65 transition-all hover:text-accent"
                  aria-expanded={showFullReport}>
                  <FileSearch size={12} className="text-accent/60" />
                  <span>Informe completo</span>
                  <ChevronDown size={11} className={`ml-auto transition-transform ${showFullReport ? 'rotate-180' : ''}`} />
                </button>
                {showFullReport && (
                  <div className="border-t border-white/[0.04] px-4 py-3">
                    <div className="max-h-[340px] overflow-y-auto pr-1 text-[11px] font-subtle leading-relaxed text-text-main/80 prose-legal scrollbar-thin">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{review.markdown}</ReactMarkdown>
                    </div>
                  </div>
                )}
              </section>

              {error && (
                <div className="flex items-start gap-2 rounded-lg bg-danger/[0.07] px-3 py-2.5 text-[10.5px] font-subtle leading-relaxed text-danger/80">
                  <AlertCircle size={13} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <p className="text-[9px] font-subtle leading-relaxed text-text-muted/40">
                Revisión automatizada. No constituye asesoría jurídica ni certifica la validez del documento.
                Verifica la vigencia de las normas en BCN/LeyChile y consulta a un profesional antes de firmar.
              </p>
            </div>
          ) : null}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.04] px-6 py-3">
          <div className="flex items-center gap-1.5 text-[9px] font-subtle text-text-muted/40">
            <Check size={10} className="text-accent/50" />
            Documento privado · no se agrega al corpus compartido
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {review && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 rounded-lg border-none bg-transparent px-2.5 py-1.5 text-[9.5px] font-subtle text-text-muted/55 transition-all hover:bg-white/[0.04] hover:text-text-main">
                  {copied ? <Check size={11} className="text-accent" /> : <Copy size={11} />}
                  {copied ? 'Copiado' : 'Copiar'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadMarkdown(`Revisión - ${document.name}`, review.markdown)}
                  className="inline-flex items-center gap-1.5 rounded-lg border-none bg-transparent px-2.5 py-1.5 text-[9.5px] font-subtle text-text-muted/55 transition-all hover:bg-white/[0.04] hover:text-text-main">
                  <Download size={11} /> Descargar
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleRegenerate()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border-none bg-transparent px-2.5 py-1.5 text-[9.5px] font-subtle text-text-muted/55 transition-all hover:bg-white/[0.04] hover:text-text-main disabled:cursor-not-allowed disabled:opacity-40">
              {generating ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
              {review ? 'Actualizar' : 'Revisar'}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-lg border-none bg-accent/10 px-3 py-1.5 text-[9.5px] font-emphasized text-accent transition-all hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-40">
              Cerrar
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
