import { useEffect, useState } from 'react';
import {
  X, Database, UploadCloud, Settings as SettingsIcon,
  Palette, EyeOff, Trash2, Scale, BookMarked, GraduationCap,
  Loader2, Save, ShieldCheck, ExternalLink,
} from 'lucide-react';
import type {
  Chat,
  CorpusDocument,
  CorpusStatus,
  TrainingStatus,
} from '../types';
import { chatService } from '../services/api';

type SettingsTab = 'general' | 'train' | 'customization' | 'hidden' | 'corpus';

interface Props {
  chats: Chat[];
  isSettingsOpen: boolean;
  initialTab?: SettingsTab;
  isTraining?: boolean;
  trainingStatus?: TrainingStatus | null;
  canTrain: boolean;
  studentMode: boolean;
  onToggleStudentMode: (enabled: boolean) => void | Promise<void>;
  onClose: () => void;
  onSetHiddenMode: () => void;
  onDeleteChat: (e: React.MouseEvent, id: string) => void;
  onRestoreChat: (id: string) => void;
}

const CORPUS_STATUS_OPTIONS: { value: CorpusStatus; label: string }[] = [
  { value: 'unknown', label: 'Vigencia no registrada' },
  { value: 'current', label: 'Vigente' },
  { value: 'partial', label: 'Vigencia parcial' },
  { value: 'repealed', label: 'Derogado' },
];

export default function SettingsModal({
  chats,
  isSettingsOpen,
  initialTab = 'general',
  isTraining,
  trainingStatus,
  canTrain,
  studentMode,
  onToggleStudentMode,
  onClose,
  onSetHiddenMode,
  onDeleteChat,
  onRestoreChat,
}: Props) {
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(initialTab);
  const [trainingFile, setTrainingFile] = useState<File | null>(null);
  const [localTrainingStatus, setLocalTrainingStatus] = useState<TrainingStatus | null>(null);
  const [localIsTraining, setLocalIsTraining] = useState(false);
  const [corpus, setCorpus] = useState<CorpusDocument[]>([]);
  const [canEditCorpus, setCanEditCorpus] = useState(false);
  const [corpusLoading, setCorpusLoading] = useState(false);
  const [corpusError, setCorpusError] = useState('');
  const [editingCorpusId, setEditingCorpusId] = useState<string | null>(null);
  const [savingCorpus, setSavingCorpus] = useState(false);
  const [corpusForm, setCorpusForm] = useState({
    status: 'unknown' as CorpusStatus,
    version: '',
    effectiveFrom: '',
    effectiveUntil: '',
    officialUrl: '',
    notes: '',
  });

  const resolvedTrainingStatus = trainingStatus || localTrainingStatus;
  const resolvedIsTraining = isTraining || localIsTraining;

  useEffect(() => {
    if (!isSettingsOpen) return;
    setSettingsTab(!canTrain && initialTab === 'train' ? 'general' : initialTab);
  }, [isSettingsOpen, initialTab, canTrain]);

  useEffect(() => {
    if (!isSettingsOpen || settingsTab !== 'corpus') return;
    let cancelled = false;
    setCorpusLoading(true);
    setCorpusError('');
    chatService.listCorpus()
      .then(({ data }) => {
        if (cancelled) return;
        setCorpus(data.documents);
        setCanEditCorpus(data.canEdit);
      })
      .catch(() => {
        if (!cancelled) setCorpusError('No se pudo cargar el corpus legal.');
      })
      .finally(() => {
        if (!cancelled) setCorpusLoading(false);
      });
    return () => { cancelled = true; };
  }, [isSettingsOpen, settingsTab]);

  const startEditCorpus = (document: CorpusDocument) => {
    setEditingCorpusId(document.id);
    setCorpusForm({
      status: document.status,
      version: document.version || '',
      effectiveFrom: document.effectiveFrom || '',
      effectiveUntil: document.effectiveUntil || '',
      officialUrl: document.officialUrl || '',
      notes: document.notes || '',
    });
    setCorpusError('');
  };

  const saveCorpus = async (documentId: string) => {
    setSavingCorpus(true);
    setCorpusError('');
    try {
      const { data } = await chatService.updateCorpusDocument(documentId, {
        status: corpusForm.status,
        version: corpusForm.version.trim(),
        effectiveFrom: corpusForm.effectiveFrom || null,
        effectiveUntil: corpusForm.effectiveUntil || null,
        officialUrl: corpusForm.officialUrl.trim(),
        notes: corpusForm.notes.trim(),
      });
      setCorpus(prev => prev.map(document => document.id === data.id ? data : document));
      setEditingCorpusId(null);
    } catch (err) {
      const axiosErr = err as { response?: { data?: Record<string, string[] | string> } };
      const detail = axiosErr?.response?.data;
      const firstError = detail
        ? Object.values(detail).flat().join(' ')
        : '';
      setCorpusError(firstError || 'No se pudo guardar la vigencia.');
    } finally {
      setSavingCorpus(false);
    }
  };

  const handleTrainFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setTrainingFile(file);
      setLocalTrainingStatus(null);
    }
  };

  const handleTrainSubmit = async () => {
    if (!trainingFile) return;
    setLocalIsTraining(true);
    setLocalTrainingStatus(null);
    try {
      const response = await chatService.train(trainingFile);
      setLocalTrainingStatus({ type: 'success', message: response.data.message });
      setTrainingFile(null);
    } catch (err) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setLocalTrainingStatus({
        type: 'error',
        message: axiosErr?.response?.data?.error || 'Error al procesar el documento legal.',
      });
    } finally {
      setLocalIsTraining(false);
    }
  };

  if (!isSettingsOpen) return null;

  const tabs: { id: SettingsTab; icon: React.ReactNode; label: string }[] = [
    { id: 'general', icon: <SettingsIcon size={16} />, label: 'General' },
    ...(canTrain
      ? [{ id: 'train' as SettingsTab, icon: <Database size={16} />, label: 'Entrenar' }]
      : []),
    { id: 'corpus', icon: <BookMarked size={16} />, label: 'Corpus' },
    { id: 'customization', icon: <Palette size={16} />, label: 'Personalizar' },
    { id: 'hidden', icon: <EyeOff size={16} />, label: 'Ocultos' },
  ];

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center animate-fade-in"
      onClick={() => !resolvedIsTraining && onClose()}>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        className="relative flex flex-row w-[840px] max-w-[94vw] h-[600px] overflow-hidden bg-surface border border-white/[0.04] rounded-2xl shadow-[0_32px_80px_rgba(0,0,0,0.6)] animate-modal"
        onClick={(e) => e.stopPropagation()}>
        <nav className="w-[200px] min-w-[200px] bg-white/[0.01] border-r border-white/[0.03] flex flex-col p-3 gap-0.5">
          <div className="flex items-center justify-between px-3 pb-3 mb-2 border-b border-white/[0.03]">
            <div className="flex items-center gap-2.5">
              <Scale size={15} className="text-accent" />
              <span className="font-serif text-sm font-emphasized text-text-main">Configuración</span>
            </div>
            <button
              className="bg-none border-none text-text-muted/50 cursor-pointer flex items-center justify-center rounded-lg p-1 transition-all hover:bg-white/[0.04] hover:text-text-main"
              onClick={onClose}
              title="Cerrar">
              <X size={14} />
            </button>
          </div>
          {tabs.map(tab => (
            <button
              key={tab.id}
              className={`flex items-center gap-2.5 bg-none border-none text-text-sub px-3 py-[9px] w-full rounded-xl cursor-pointer text-[12px] font-normal text-left transition-all hover:bg-white/[0.02] hover:text-text-main ${
                settingsTab === tab.id ? '!bg-accent/8 !text-accent' : ''
              }`}
              onClick={() => setSettingsTab(tab.id)}>
              <span className={settingsTab === tab.id ? 'text-accent' : 'text-text-muted/50'}>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>

        <div className="flex-1 p-8 overflow-y-auto max-h-[80vh] scrollbar-thin">
          {settingsTab === 'general' && (
            <div className="flex flex-col gap-5 max-w-[520px]">
              <h3 className="font-serif text-lg font-normal text-text-main tracking-[-0.01em]">General</h3>

              <div className="rounded-xl border border-white/[0.04] bg-white/[0.01] p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.05] bg-white/[0.02] text-accent/70">
                      <GraduationCap size={15} />
                    </span>
                    <div>
                      <p className="text-sm font-subtle text-text-main">Modo estudiante</p>
                      <p className="mt-1 text-[11px] font-subtle leading-relaxed text-text-muted/60">
                        Añade definiciones de conceptos clave y preguntas de repaso al final de cada respuesta.
                        Se guarda en tu cuenta.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={studentMode}
                    onClick={() => void onToggleStudentMode(!studentMode)}
                    className={`relative mt-0.5 h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-all ${
                      studentMode
                        ? 'border-accent/30 bg-accent/25'
                        : 'border-white/[0.08] bg-white/[0.04]'
                    }`}
                    title={studentMode ? 'Desactivar modo estudiante' : 'Activar modo estudiante'}>
                    <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${
                      studentMode ? 'left-[18px] bg-accent' : 'left-0.5 bg-text-muted/50'
                    }`} />
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.04] bg-white/[0.01] p-5">
                <div className="flex items-start gap-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.05] bg-white/[0.02] text-accent/70">
                    <ShieldCheck size={15} />
                  </span>
                  <div>
                    <p className="text-sm font-subtle text-text-main">Privacidad y alcance</p>
                    <p className="mt-1 text-[11px] font-subtle leading-relaxed text-text-muted/60">
                      Tus documentos privados se indexan en una colección separada y no alimentan el corpus compartido.
                      Sententia funciona con modelos locales, pero la privacidad efectiva depende del despliegue del servidor.
                      Las respuestas no reemplazan la asesoría de un profesional.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {settingsTab === 'train' && (
            <div className="flex flex-col gap-5 max-w-[520px]">
              <h3 className="font-serif text-lg font-normal text-text-main tracking-[-0.01em]">Entrenar Sententia</h3>
              <div className="bg-accent/[0.02] border border-accent/8 rounded-xl p-5">
                <p className="text-sm text-text-sub font-subtle leading-relaxed">
                  Sube documentos legales chilenos para alimentar el <span className="text-text-main font-normal">corpus compartido</span> de esta instalación.
                  Sententia soporta archivos <span className="text-text-main font-normal">PDF, TXT y MD</span>.
                </p>
                <p className="mt-2 text-[11px] font-subtle leading-relaxed text-text-muted/60">
                  Para analizar un contrato o documento personal sin compartirlo, usa el botón <span className="text-accent/80">+</span> del chat y súbelo como documento privado.
                </p>
              </div>
              <div className={`border-2 border-dashed border-white/[0.04] rounded-xl p-8 text-center transition-all cursor-pointer flex flex-col items-center gap-3 relative hover:border-accent/20 hover:bg-accent/[0.01] ${
                trainingFile ? '!border-solid !border-accent/20 !bg-accent/[0.02]' : ''
              }`}>
                <input
                  type="file"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  accept=".pdf,.txt,.md"
                  onChange={handleTrainFileChange}
                  disabled={resolvedIsTraining}
                />
                <UploadCloud size={28} strokeWidth={1.5} className={trainingFile ? 'text-accent' : 'text-text-muted/30'} />
                {trainingFile ? (
                  <span className="font-normal text-accent text-sm break-all">{trainingFile.name}</span>
                ) : (
                  <div>
                    <p className="text-sm text-text-sub font-subtle">Haga clic para seleccionar archivo</p>
                    <small className="text-micro text-text-muted/50 font-subtle">PDF, TXT o MD</small>
                  </div>
                )}
              </div>
              <button
                className="w-full py-3 rounded-xl bg-accent/8 border border-accent/15 text-accent font-emphasized cursor-pointer transition-all hover:bg-accent/12 hover:border-accent/22 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2.5 text-sm"
                onClick={handleTrainSubmit}
                disabled={!trainingFile || resolvedIsTraining}>
                {resolvedIsTraining ? (
                  <div className="flex gap-1.5 py-0">
                    {[0, 1, 2].map(i => (
                      <span key={i} className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce"
                        style={{ animationDelay: `${i * 0.16}s` }} />
                    ))}
                  </div>
                ) : (
                  <>Procesar Documento Legal</>
                )}
              </button>
              {resolvedTrainingStatus && (
                <div className={`text-sm text-center p-3.5 rounded-xl font-subtle ${
                  resolvedTrainingStatus.type === 'success'
                    ? 'bg-accent/6 text-accent'
                    : 'bg-danger/8 text-danger/80'
                }`}>
                  {resolvedTrainingStatus.message}
                </div>
              )}
            </div>
          )}

          {settingsTab === 'corpus' && (
            <div className="flex flex-col gap-4 max-w-[560px]">
              <h3 className="flex items-center gap-2 font-serif text-lg font-normal text-text-main tracking-[-0.01em]">
                <BookMarked size={16} className="text-accent/70" /> Corpus legal
              </h3>
              <div className="rounded-xl border border-accent/8 bg-accent/[0.02] p-4">
                <p className="text-[12px] font-subtle leading-relaxed text-text-sub/80">
                  Registra la versión y vigencia de cada documento compartido. Esa información se muestra junto a las fuentes
                  y se entrega al modelo para que no afirme una vigencia que no consta.
                </p>
                {!canEditCorpus && (
                  <p className="mt-2 text-[10px] font-subtle leading-relaxed text-text-muted/55">
                    Solo el equipo administrador puede editar estos metadatos. Aquí puedes consultarlos.
                  </p>
                )}
              </div>

              {corpusError && (
                <p className="rounded-lg bg-danger/[0.07] px-3 py-2 text-[11px] font-subtle text-danger/80">
                  {corpusError}
                </p>
              )}

              {corpusLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-[11px] font-subtle text-text-muted/50">
                  <Loader2 size={14} className="animate-spin" /> Cargando corpus…
                </div>
              ) : corpus.length === 0 ? (
                <p className="rounded-xl border border-white/[0.04] bg-white/[0.01] px-4 py-6 text-center text-[11px] font-subtle text-text-muted/50">
                  No se encontraron documentos en la carpeta data/.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {corpus.map(document => {
                    const isEditing = editingCorpusId === document.id;
                    return (
                      <div
                        key={document.id}
                        className="rounded-xl border border-white/[0.04] bg-white/[0.012] px-4 py-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-subtle text-text-main/85">{document.title}</p>
                            <p className="mt-0.5 truncate text-[9px] font-subtle text-text-muted/40">{document.filename}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className={`rounded-full border px-2 py-0.5 text-[8px] font-subtle ${
                              document.status === 'current'
                                ? 'border-accent/15 bg-accent/[0.06] text-accent/75'
                                : document.status === 'repealed'
                                  ? 'border-danger/15 bg-danger/[0.06] text-danger/70'
                                  : 'border-white/[0.06] bg-white/[0.02] text-text-muted/55'
                            }`}>
                              {document.statusLabel}
                            </span>
                            {canEditCorpus && !isEditing && (
                              <button
                                type="button"
                                onClick={() => startEditCorpus(document)}
                                className="rounded-md border-none bg-transparent px-2 py-1 text-[9px] font-subtle text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-accent">
                                Editar
                              </button>
                            )}
                          </div>
                        </div>

                        {!isEditing && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] font-subtle text-text-muted/45">
                            {document.version && <span>Versión {document.version}</span>}
                            {document.effectiveFrom && <span>Desde {document.effectiveFrom}</span>}
                            {document.effectiveUntil && <span>Hasta {document.effectiveUntil}</span>}
                            {document.officialUrl && (
                              <a
                                href={document.officialUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-accent/60 no-underline transition-all hover:text-accent">
                                <ExternalLink size={9} /> Fuente oficial
                              </a>
                            )}
                            {!document.isPresent && <span className="text-danger/60">Archivo no encontrado en data/</span>}
                            {document.notes && <span className="text-text-sub/55">{document.notes}</span>}
                          </div>
                        )}

                        {isEditing && (
                          <div className="mt-3 border-t border-white/[0.04] pt-3">
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <label className="flex flex-col gap-1">
                                <span className="text-[9px] uppercase tracking-[0.12em] text-text-muted/55">Estado</span>
                                <select
                                  value={corpusForm.status}
                                  onChange={(event) => setCorpusForm(prev => ({ ...prev, status: event.target.value as CorpusStatus }))}
                                  className="rounded-lg border border-white/[0.06] bg-panel-2 px-2 py-1.5 text-[10px] font-subtle text-text-main outline-none focus:border-accent/25">
                                  {CORPUS_STATUS_OPTIONS.map(option => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                  ))}
                                </select>
                              </label>
                              <label className="flex flex-col gap-1">
                                <span className="text-[9px] uppercase tracking-[0.12em] text-text-muted/55">Versión</span>
                                <input
                                  type="text"
                                  value={corpusForm.version}
                                  onChange={(event) => setCorpusForm(prev => ({ ...prev, version: event.target.value }))}
                                  placeholder="Ej.: texto refundido 2026"
                                  className="rounded-lg border border-white/[0.06] bg-white/[0.012] px-2 py-1.5 text-[10px] font-subtle text-text-main outline-none placeholder:text-text-muted/30 focus:border-accent/25"
                                />
                              </label>
                              <label className="flex flex-col gap-1">
                                <span className="text-[9px] uppercase tracking-[0.12em] text-text-muted/55">Vigente desde</span>
                                <input
                                  type="date"
                                  value={corpusForm.effectiveFrom}
                                  onChange={(event) => setCorpusForm(prev => ({ ...prev, effectiveFrom: event.target.value }))}
                                  className="rounded-lg border border-white/[0.06] bg-white/[0.012] px-2 py-1.5 text-[10px] font-subtle text-text-main outline-none focus:border-accent/25"
                                />
                              </label>
                              <label className="flex flex-col gap-1">
                                <span className="text-[9px] uppercase tracking-[0.12em] text-text-muted/55">Vigente hasta</span>
                                <input
                                  type="date"
                                  value={corpusForm.effectiveUntil}
                                  onChange={(event) => setCorpusForm(prev => ({ ...prev, effectiveUntil: event.target.value }))}
                                  className="rounded-lg border border-white/[0.06] bg-white/[0.012] px-2 py-1.5 text-[10px] font-subtle text-text-main outline-none focus:border-accent/25"
                                />
                              </label>
                            </div>
                            <label className="mt-2.5 flex flex-col gap-1">
                              <span className="text-[9px] uppercase tracking-[0.12em] text-text-muted/55">URL de la fuente oficial</span>
                              <input
                                type="url"
                                value={corpusForm.officialUrl}
                                onChange={(event) => setCorpusForm(prev => ({ ...prev, officialUrl: event.target.value }))}
                                placeholder="https://www.bcn.cl/leychile/..."
                                className="rounded-lg border border-white/[0.06] bg-white/[0.012] px-2 py-1.5 text-[10px] font-subtle text-text-main outline-none placeholder:text-text-muted/30 focus:border-accent/25"
                              />
                              <span className="text-[8.5px] font-subtle leading-relaxed text-text-muted/35">
                                Opcional. Si se registra, aparecerá como “Fuente oficial” junto a las citas. No se inventan enlaces.
                              </span>
                            </label>
                            <label className="mt-2.5 flex flex-col gap-1">
                              <span className="text-[9px] uppercase tracking-[0.12em] text-text-muted/55">Notas</span>
                              <textarea
                                value={corpusForm.notes}
                                onChange={(event) => setCorpusForm(prev => ({ ...prev, notes: event.target.value }))}
                                rows={2}
                                placeholder="Observaciones sobre reformas, alcance o fuente oficial."
                                className="resize-none rounded-lg border border-white/[0.06] bg-white/[0.012] px-2 py-1.5 text-[10px] font-subtle leading-relaxed text-text-main outline-none placeholder:text-text-muted/30 focus:border-accent/25 scrollbar-thin"
                              />
                            </label>
                            <div className="mt-2 flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingCorpusId(null)}
                                disabled={savingCorpus}
                                className="rounded-md border-none bg-transparent px-2.5 py-1.5 text-[9.5px] font-subtle text-text-muted/55 transition-all hover:bg-white/[0.04] hover:text-text-main disabled:opacity-40">
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => void saveCorpus(document.id)}
                                disabled={savingCorpus}
                                className="inline-flex items-center gap-1 rounded-md border-none bg-accent/10 px-3 py-1.5 text-[9.5px] font-emphasized text-accent transition-all hover:bg-accent/15 disabled:opacity-40">
                                {savingCorpus ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                                Guardar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {settingsTab === 'customization' && (
            <div className="flex flex-col gap-5 max-w-[520px]">
              <h3 className="font-serif text-lg font-normal text-text-main tracking-[-0.01em]">Personalización</h3>
              <div className="bg-white/[0.01] border border-white/[0.04] rounded-xl p-5">
                <p className="text-sm text-text-sub font-subtle leading-relaxed">
                  Ajustes de apariencia y personalización. Más opciones próximamente.
                </p>
              </div>
            </div>
          )}

          {settingsTab === 'hidden' && (
            <div className="flex flex-col gap-4 max-w-[520px]">
              <h3 className="flex items-center gap-2 font-serif text-lg font-normal text-text-main tracking-[-0.01em]">
                <EyeOff size={16} className="text-text-muted/50" /> Chats Ocultos
              </h3>
              <div className="bg-white/[0.01] border border-white/[0.04] rounded-xl p-5">
                <p className="text-sm text-text-sub font-subtle leading-relaxed">
                  Los chats ocultos no aparecen en el historial ni en la búsqueda.
                </p>
              </div>
              <button
                className="w-full py-2.5 rounded-xl bg-accent/8 border border-accent/12 text-accent font-emphasized cursor-pointer transition-all hover:bg-accent/12 hover:border-accent/18 flex items-center justify-center gap-2 text-sm"
                onClick={onSetHiddenMode}>
                <EyeOff size={13} /> Ver chats ocultos
              </button>
              <div className="flex flex-col gap-1 max-h-[240px] overflow-y-auto scrollbar-thin mt-2">
                {chats.filter(c => c.isHidden).length === 0 ? (
                  <p className="text-sm text-text-muted/50 font-subtle">No hay chats ocultos.</p>
                ) : (
                  chats.filter(c => c.isHidden).map(chat => (
                    <div key={chat.id} className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.01] border border-white/[0.03]">
                      <span className="flex-1 text-sm text-text-main font-subtle truncate">{chat.title}</span>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          className="px-3 py-1.5 rounded-lg bg-accent/8 border border-accent/12 text-accent text-micro font-emphasized cursor-pointer transition-all hover:bg-accent/12 hover:border-accent/18"
                          onClick={() => onRestoreChat(chat.id)}>
                          Mostrar
                        </button>
                        <button
                          className="px-2 py-1.5 rounded-lg border border-danger/12 text-danger/50 text-micro cursor-pointer transition-all hover:bg-danger/6"
                          onClick={(e) => onDeleteChat(e, chat.id)}>
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
