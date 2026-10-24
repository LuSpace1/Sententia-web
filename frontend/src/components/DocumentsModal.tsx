import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle, Check, FileSearch, FileText, Loader2, Lock, Trash2,
  UploadCloud, X,
} from 'lucide-react';
import { chatService } from '../services/api';
import type { UserDocument } from '../types';
import DocumentReviewModal from './DocumentReviewModal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onCountChange: (count: number) => void;
}

function formatSize(bytes: number) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function DocumentsModal({ isOpen, onClose, onCountChange }: Props) {
  const [documents, setDocuments] = useState<UserDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<UserDocument | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const readyCount = documents.filter(document => document.status === 'ready').length;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await chatService.listDocuments();
      setDocuments(data);
      onCountChange(data.filter(document => document.status === 'ready').length);
    } catch {
      setMessage({
        type: 'error',
        text: 'No se pudieron cargar tus documentos. Revisa la conexión con el servidor.',
      });
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    if (!isOpen) {
      setMessage(null);
      setPendingDelete(null);
      setReviewing(null);
      return;
    }
    void refresh();
  }, [isOpen, refresh]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !uploading && !reviewing) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, uploading, reviewing, onClose]);

  const handleFile = async (file: File | undefined) => {
    if (!file || uploading) return;
    if (!/\.(pdf|txt|md)$/i.test(file.name)) {
      setMessage({ type: 'error', text: 'Formato no soportado. Usa PDF, TXT o MD.' });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'El documento supera el límite de 20 MB.' });
      return;
    }

    setUploading(true);
    setMessage(null);
    try {
      const { data } = await chatService.uploadDocument(file);
      setDocuments(prev => [data, ...prev]);
      onCountChange(
        [data, ...documents].filter(document => document.status === 'ready').length,
      );
      setMessage({
        type: 'success',
        text: `“${data.name}” quedó indexado como documento privado. Ya puedes consultarlo en el chat.`,
      });
    } catch (err) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setMessage({
        type: 'error',
        text: axiosErr?.response?.data?.error || 'No se pudo procesar el documento.',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (document: UserDocument) => {
    setDeletingId(document.id);
    setMessage(null);
    try {
      await chatService.deleteDocument(document.id);
      const next = documents.filter(item => item.id !== document.id);
      setDocuments(next);
      onCountChange(next.filter(item => item.status === 'ready').length);
      setPendingDelete(null);
      setMessage({ type: 'success', text: `“${document.name}” fue eliminado por completo.` });
    } catch {
      setMessage({
        type: 'error',
        text: 'No se pudo eliminar el documento. Revisa la conexión e inténtalo nuevamente.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <>
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center animate-fade-in"
      onClick={() => !uploading && !reviewing && onClose()}>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        className="relative flex max-h-[86vh] w-[620px] max-w-[94vw] flex-col overflow-hidden rounded-2xl border border-white/[0.05] bg-surface shadow-[0_32px_80px_rgba(0,0,0,0.65)] animate-modal"
        onClick={(event) => event.stopPropagation()}>

        <header className="flex items-start justify-between gap-4 border-b border-white/[0.04] px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-accent/15 bg-accent/[0.07] text-accent">
              <Lock size={16} />
            </div>
            <div>
              <h2 className="font-serif text-lg font-normal tracking-[-0.015em] text-text-main">
                Documentos privados
              </h2>
              <p className="mt-1 max-w-[420px] text-[11px] font-subtle leading-relaxed text-text-sub/70">
                Solo tú puedes consultarlos. Se indexan en una colección separada y no se agregan al corpus compartido.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-text-main disabled:cursor-not-allowed disabled:opacity-40"
            title="Cerrar" aria-label="Cerrar">
            <X size={15} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
          <label
            className={`relative flex cursor-pointer flex-col items-center gap-2.5 rounded-xl border border-dashed px-5 py-7 text-center transition-all ${
              uploading
                ? 'cursor-wait border-accent/20 bg-accent/[0.025]'
                : 'border-white/[0.07] bg-white/[0.012] hover:border-accent/20 hover:bg-accent/[0.02]'
            }`}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md"
              className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
              onChange={(event) => void handleFile(event.target.files?.[0])}
              disabled={uploading}
            />
            {uploading ? (
              <Loader2 size={24} className="animate-spin text-accent" />
            ) : (
              <UploadCloud size={24} strokeWidth={1.5} className="text-accent/70" />
            )}
            <span className="text-[12px] font-subtle text-text-main/80">
              {uploading ? 'Indexando documento…' : 'Sube un contrato, carta o documento legal'}
            </span>
            <span className="text-[10px] font-subtle text-text-muted/55">
              PDF, TXT o MD · máximo 20 MB
            </span>
          </label>

          {message && (
            <div className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2.5 text-[11px] font-subtle leading-relaxed ${
              message.type === 'success'
                ? 'bg-accent/[0.06] text-accent/85'
                : 'bg-danger/[0.07] text-danger/80'
            }`}>
              {message.type === 'success'
                ? <Check size={13} className="mt-0.5 shrink-0" />
                : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
              <span>{message.text}</span>
            </div>
          )}

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[9px] uppercase tracking-[0.18em] text-text-muted/65">
                Tus documentos
              </h3>
              <span className="text-[9px] font-subtle text-text-muted/45">
                {readyCount} {readyCount === 1 ? 'activo' : 'activos'}
              </span>
            </div>

            {loading && documents.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[11px] font-subtle text-text-muted/50">
                <Loader2 size={14} className="animate-spin" /> Cargando documentos…
              </div>
            ) : documents.length === 0 ? (
              <div className="rounded-xl border border-white/[0.04] bg-white/[0.01] px-4 py-7 text-center">
                <FileText size={20} strokeWidth={1.4} className="mx-auto mb-2 text-text-muted/30" />
                <p className="text-[11px] font-subtle text-text-muted/55">
                  Aún no has subido documentos privados.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {documents.map(document => {
                  const isPending = pendingDelete === document.id;
                  return (
                    <div
                      key={document.id}
                      className="flex items-center gap-3 rounded-xl border border-white/[0.04] bg-white/[0.012] px-3.5 py-3">
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${
                        document.status === 'error'
                          ? 'border-danger/15 bg-danger/[0.05] text-danger/70'
                          : 'border-accent/10 bg-accent/[0.04] text-accent/75'
                      }`}>
                        <FileText size={14} />
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-subtle text-text-main/85">{document.name}</p>
                        <p className="mt-0.5 text-[9px] font-subtle text-text-muted/50">
                          {formatSize(document.size)} · {formatDate(document.createdAt)}
                          {document.status === 'ready' && ` · ${document.chunkCount} fragmentos`}
                          {document.status === 'processing' && ' · procesando'}
                          {document.status === 'error' && ' · error de indexación'}
                        </p>
                        {document.status === 'error' && document.error && (
                          <p className="mt-1 line-clamp-2 text-[9px] font-subtle text-danger/60">{document.error}</p>
                        )}
                      </div>

                      {!isPending && document.status === 'ready' && (
                        <button
                          type="button"
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border-none bg-accent/[0.05] px-2 py-1 text-[9px] font-subtle text-accent/70 transition-all hover:bg-accent/[0.1] hover:text-accent"
                          onClick={() => setReviewing(document)}
                          title="Revisar documento y detectar riesgos"
                          aria-label={`Revisar ${document.name}`}>
                          <FileSearch size={11} /> Revisar
                        </button>
                      )}

                      {isPending ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className="rounded-md border-none bg-danger/10 px-2 py-1 text-[9px] font-emphasized text-danger/80 transition-all hover:bg-danger/15"
                            onClick={() => void handleDelete(document)}
                            disabled={deletingId === document.id}>
                            {deletingId === document.id ? <Loader2 size={11} className="animate-spin" /> : 'Sí'}
                          </button>
                          <button
                            type="button"
                            className="rounded-md border-none bg-transparent px-2 py-1 text-[9px] font-subtle text-text-muted/60 transition-all hover:bg-white/[0.04] hover:text-text-main"
                            onClick={() => setPendingDelete(null)}
                            disabled={deletingId === document.id}>
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-md border-none bg-transparent text-text-muted/35 transition-all hover:bg-danger/[0.07] hover:text-danger/70"
                          onClick={() => setPendingDelete(document.id)}
                          title="Eliminar documento"
                          aria-label={`Eliminar ${document.name}`}>
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <footer className="border-t border-white/[0.04] px-6 py-3">
          <p className="text-[9px] font-subtle leading-relaxed text-text-muted/45">
            Al eliminar un documento se borran también sus fragmentos del índice y sus revisiones. Las conversaciones no se eliminan.
          </p>
        </footer>
      </div>
    </div>
    <DocumentReviewModal
      isOpen={Boolean(reviewing)}
      onClose={() => setReviewing(null)}
      document={reviewing}
    />
    </>
  );
}
