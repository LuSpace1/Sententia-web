import { useRef, useEffect } from 'react';
import {
  ArrowUp, Database, GraduationCap, ListChecks, Loader2, Lock, Plus, X,
} from 'lucide-react';

interface Props {
  input: string;
  loading: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onChange: (value: string) => void;
  placeholder?: string;
  footerText?: string;
  online?: boolean;
  privateDocCount?: number;
  studentMode?: boolean;
  guidedMode?: boolean;
  onAttach?: () => void;
  onGuided?: () => void;
  onCancelGuided?: () => void;
}

export default function ChatInput({
  input, loading, onSubmit, onChange,
  placeholder = 'Describa su situación aquí...',
  footerText,
  online = true,
  privateDocCount = 0,
  studentMode = false,
  guidedMode = false,
  onAttach,
  onGuided,
  onCancelGuided,
}: Props) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (window.innerWidth > 860) inputRef.current?.focus();
  }, []);

  // Auto-resize del composer, como en la app de ChatGPT.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  return (
    <>
      <form
        className="w-full max-w-[760px] rounded-[22px] border border-white/[0.07] bg-panel-2/85 backdrop-blur-2xl px-4 pt-3.5 pb-2.5 transition-all duration-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_24px_60px_-32px_rgba(0,0,0,0.9)] focus-within:border-accent/25 focus-within:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_0_0_1px_rgba(201,168,76,0.08),0_28px_70px_-34px_rgba(201,168,76,0.18)]"
        onSubmit={onSubmit}>
        <textarea
          ref={inputRef}
          className="block w-full bg-transparent border-none text-text-main text-sm resize-none max-h-[180px] min-h-[26px] outline-none leading-relaxed font-subtle placeholder:text-text-sub/55 placeholder:font-[300] transition-all scrollbar-thin"
          rows={1}
          placeholder={placeholder}
          value={input}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onSubmit(e);
            }
          }}
          disabled={loading}
          aria-label="Consulta legal"
        />

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {onAttach && (
              <button
                type="button"
                onClick={onAttach}
                className="w-8 h-8 rounded-lg bg-transparent border-none text-text-muted/50 cursor-pointer flex items-center justify-center transition-all hover:bg-white/[0.05] hover:text-text-main"
                title="Analizar un documento privado">
                <Plus size={16} />
              </button>
            )}
            {onGuided && (
              <button
                type="button"
                onClick={onGuided}
                className={`w-8 h-8 rounded-lg border-none cursor-pointer flex items-center justify-center transition-all hover:bg-white/[0.05] ${
                  guidedMode ? 'bg-accent/[0.08] text-accent' : 'bg-transparent text-text-muted/50 hover:text-text-main'
                }`}
                title="Consulta guiada por problema">
                <ListChecks size={15} />
              </button>
            )}
            {guidedMode && onCancelGuided && (
              <span className="inline-flex h-7 items-center gap-1 rounded-full border border-accent/15 bg-accent/[0.05] px-2 text-[9px] font-subtle text-accent/70">
                Guiada
                <button
                  type="button"
                  onClick={onCancelGuided}
                  className="border-none bg-transparent p-0 text-accent/60 transition-all hover:text-accent"
                  title="Quitar modo guiado"
                  aria-label="Quitar modo guiado">
                  <X size={10} />
                </button>
              </span>
            )}
            <span
              className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-white/[0.05] bg-white/[0.015] text-[10px] font-subtle text-text-sub/55 select-none"
              title={online ? 'Ollama está conectado' : 'Ollama no está disponible'}>
              <Database size={11} className="text-accent/70" />
              <span>RAG local</span>
              <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-accent' : 'bg-danger'} ${online ? 'animate-pulse-soft' : ''}`} />
            </span>
            {privateDocCount > 0 && (
              <button
                type="button"
                onClick={onAttach}
                className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-accent/10 bg-accent/[0.035] text-[10px] font-subtle text-accent/70 cursor-pointer transition-all hover:border-accent/20 hover:bg-accent/[0.06]"
                title="Documentos privados activos">
                <Lock size={10} />
                <span>{privateDocCount} {privateDocCount === 1 ? 'privado' : 'privados'}</span>
              </button>
            )}
            {studentMode && (
              <span
                className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-white/[0.06] bg-white/[0.02] text-[10px] font-subtle text-text-sub/60 select-none"
                title="Modo estudiante activo">
                <GraduationCap size={11} className="text-accent/60" />
                <span>Estudiante</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
              <span className="hidden md:inline text-[9px] uppercase tracking-[0.14em] text-text-muted/60 select-none">
              Enter envía · Shift+Enter salto
            </span>
            <button
              type="submit"
              className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer disabled:cursor-not-allowed ${
                input.trim() && !loading
                  ? 'bg-accent text-surface opacity-100 hover:bg-accent-light hover:shadow-[0_0_28px_-8px_rgba(201,168,76,0.55)]'
                  : 'bg-white/[0.04] text-text-muted/25 opacity-60'
              }`}
              disabled={!input.trim() || loading}
              aria-label="Enviar consulta">
              {loading ? <Loader2 size={15} className="animate-spin" /> : <ArrowUp size={15} strokeWidth={2.5} />}
            </button>
          </div>
        </div>
      </form>
      {footerText && (
        <p className="mt-2.5 text-2xs text-text-muted/60 uppercase tracking-[0.15em] font-[300] text-center">
          {footerText}
        </p>
      )}
    </>
  );
}
