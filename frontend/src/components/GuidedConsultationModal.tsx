import { useEffect, useState } from 'react';
import { ArrowRight, ListChecks, X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (prompt: string) => void;
}

const AREAS = [
  'Laboral',
  'Civil',
  'Penal',
  'Familia',
  'Tributario',
  'Comercial',
  'Administrativo',
  'Otra',
];

const URGENCIES = [
  'Sin urgencia inmediata',
  'Esta semana',
  'Próximos 30 días',
  'Plazo crítico o inminente',
];

const EMPTY_FORM = {
  area: 'Laboral',
  urgency: URGENCIES[0],
  facts: '',
  goal: '',
  deadlines: '',
  evidence: '',
};

export default function GuidedConsultationModal({ isOpen, onClose, onSubmit }: Props) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');

  const closeModal = () => {
    setError('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setError('');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const update = (field: keyof typeof EMPTY_FORM, value: string) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const handleSubmit = () => {
    if (!form.facts.trim()) {
      setError('Describe brevemente qué ocurrió para poder orientar la consulta.');
      return;
    }
    if (!form.goal.trim()) {
      setError('Indica qué necesitas lograr o resolver.');
      return;
    }

    const prompt = [
      'Consulta legal guiada',
      '',
      `Área del derecho: ${form.area}`,
      `Urgencia: ${form.urgency}`,
      '',
      `Hechos: ${form.facts.trim()}`,
      '',
      `Objetivo: ${form.goal.trim()}`,
      '',
      `Fechas o plazos relevantes: ${form.deadlines.trim() || 'No informados'}`,
      '',
      `Documentos o pruebas disponibles: ${form.evidence.trim() || 'No informados'}`,
      '',
      'Analiza esta situación con la legislación disponible. Distingue los hechos ciertos de los que faltan confirmar, identifica los riesgos y entrega un plan de próximos pasos.',
    ].join('\n');

    onSubmit(prompt);
    setForm(EMPTY_FORM);
    setError('');
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center animate-fade-in"
      onClick={closeModal}>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        className="relative flex max-h-[88vh] w-[660px] max-w-[94vw] flex-col overflow-hidden rounded-2xl border border-white/[0.05] bg-surface shadow-[0_32px_80px_rgba(0,0,0,0.65)] animate-modal"
        onClick={(event) => event.stopPropagation()}>

        <header className="flex items-start justify-between gap-4 border-b border-white/[0.04] px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-accent/15 bg-accent/[0.07] text-accent">
              <ListChecks size={16} />
            </div>
            <div>
              <h2 className="font-serif text-lg font-normal tracking-[-0.015em] text-text-main">
                Consulta guiada
              </h2>
              <p className="mt-1 max-w-[430px] text-[11px] font-subtle leading-relaxed text-text-sub/70">
                Ordena los hechos de tu caso. Sententia responderá con un análisis estructurado y un plan de próximos pasos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-none bg-transparent text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-text-main"
            title="Cerrar" aria-label="Cerrar">
            <X size={15} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted/65">Área del derecho</span>
              <select
                value={form.area}
                onChange={(event) => update('area', event.target.value)}
                className="rounded-lg border border-white/[0.06] bg-panel-2 px-3 py-2.5 text-[12px] font-subtle text-text-main outline-none transition-all focus:border-accent/25">
                {AREAS.map(area => <option key={area} value={area}>{area}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted/65">Urgencia</span>
              <select
                value={form.urgency}
                onChange={(event) => update('urgency', event.target.value)}
                className="rounded-lg border border-white/[0.06] bg-panel-2 px-3 py-2.5 text-[12px] font-subtle text-text-main outline-none transition-all focus:border-accent/25">
                {URGENCIES.map(urgency => <option key={urgency} value={urgency}>{urgency}</option>)}
              </select>
            </label>
          </div>

          <label className="mt-4 flex flex-col gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted/65">¿Qué ocurrió?</span>
            <textarea
              value={form.facts}
              onChange={(event) => update('facts', event.target.value)}
              rows={4}
              placeholder="Describe los hechos en orden: fechas, personas involucradas y qué pasó."
              className="resize-none rounded-lg border border-white/[0.06] bg-white/[0.012] px-3.5 py-3 text-[12px] font-subtle leading-relaxed text-text-main outline-none transition-all placeholder:text-text-muted/35 focus:border-accent/25 scrollbar-thin"
            />
          </label>

          <label className="mt-4 flex flex-col gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted/65">¿Qué necesitas lograr?</span>
            <textarea
              value={form.goal}
              onChange={(event) => update('goal', event.target.value)}
              rows={2}
              placeholder="Ej.: saber si corresponde indemnización, preparar un reclamo o revisar un contrato."
              className="resize-none rounded-lg border border-white/[0.06] bg-white/[0.012] px-3.5 py-3 text-[12px] font-subtle leading-relaxed text-text-main outline-none transition-all placeholder:text-text-muted/35 focus:border-accent/25 scrollbar-thin"
            />
          </label>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted/65">Fechas o plazos</span>
              <textarea
                value={form.deadlines}
                onChange={(event) => update('deadlines', event.target.value)}
                rows={2}
                placeholder="Ej.: despido el 12 de mayo; plazo de 30 días."
                className="resize-none rounded-lg border border-white/[0.06] bg-white/[0.012] px-3.5 py-3 text-[12px] font-subtle leading-relaxed text-text-main outline-none transition-all placeholder:text-text-muted/35 focus:border-accent/25 scrollbar-thin"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted/65">Documentos o pruebas</span>
              <textarea
                value={form.evidence}
                onChange={(event) => update('evidence', event.target.value)}
                rows={2}
                placeholder="Contrato, correos, mensajes, liquidaciones…"
                className="resize-none rounded-lg border border-white/[0.06] bg-white/[0.012] px-3.5 py-3 text-[12px] font-subtle leading-relaxed text-text-main outline-none transition-all placeholder:text-text-muted/35 focus:border-accent/25 scrollbar-thin"
              />
            </label>
          </div>

          {error && (
            <p className="mt-3 rounded-lg bg-danger/[0.07] px-3 py-2 text-[11px] font-subtle text-danger/80">
              {error}
            </p>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-white/[0.04] px-6 py-4">
          <p className="text-[9px] font-subtle leading-relaxed text-text-muted/45">
            Podrás revisar y editar la consulta antes de enviarla.
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={closeModal}
              className="rounded-lg border-none bg-transparent px-3.5 py-2 text-[11px] font-subtle text-text-muted/60 transition-all hover:bg-white/[0.04] hover:text-text-main">
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 rounded-lg border-none bg-accent/10 px-4 py-2 text-[11px] font-emphasized text-accent transition-all hover:bg-accent/15">
              Preparar consulta <ArrowRight size={12} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
