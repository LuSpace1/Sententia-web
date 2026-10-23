import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LogOut, MessageSquarePlus, Search, Trash2,
  Settings, Pin, MoreVertical, Edit3, EyeOff,
  PanelLeftClose, Scale, X, Download, ClipboardList, FileSignature,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import type { Chat } from '../types';
import type { CaseToolsTab } from './CaseToolsModal';

interface Props {
  chats: Chat[];
  activeChatId: string;
  showSidebar: boolean;
  isMobileOpen: boolean;
  ollamaOnline: boolean;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onTogglePin: (e: React.MouseEvent, id: string) => void;
  onDeleteChat: (e: React.MouseEvent, id: string) => void;
  onHideChat: (e: React.MouseEvent, id: string) => void;
  onRenameChat: (e: React.MouseEvent, chat: Chat) => void;
  onExportChat: (e: React.MouseEvent, id: string) => void;
  onOpenCaseTools: (e: React.MouseEvent, id: string, tab: CaseToolsTab) => void;
  onToggleSidebar: () => void;
  onCloseMobile: () => void;
  onOpenSettings: () => void;
  onOpenSearch: () => void;
}

const DAY = 86_400_000;

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function groupByDate(chats: Chat[]) {
  const today = startOfDay(new Date());
  const groups: { label: string; items: Chat[] }[] = [
    { label: 'Hoy', items: [] },
    { label: 'Ayer', items: [] },
    { label: 'Últimos 7 días', items: [] },
    { label: 'Anteriores', items: [] },
  ];

  for (const chat of chats) {
    const day = startOfDay(new Date(chat.updatedAt));
    if (day >= today) groups[0].items.push(chat);
    else if (day >= today - DAY) groups[1].items.push(chat);
    else if (day >= today - 7 * DAY) groups[2].items.push(chat);
    else groups[3].items.push(chat);
  }

  return groups.filter(group => group.items.length > 0);
}

export default function ChatSidebar({
  chats, activeChatId, showSidebar, isMobileOpen, ollamaOnline,
  onSelectChat, onNewChat, onTogglePin, onDeleteChat, onHideChat,
  onRenameChat, onExportChat, onOpenCaseTools, onToggleSidebar, onCloseMobile,
  onOpenSettings, onOpenSearch,
}: Props) {
  const { user, handleLogout } = useAuth();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; isPinned: boolean } | null>(null);

  const visibleChats = useMemo(() => chats.filter(c => !c.isHidden), [chats]);
  const pinnedChats = useMemo(
    () => visibleChats.filter(c => c.isPinned).sort((a, b) => b.updatedAt - a.updatedAt),
    [visibleChats],
  );
  const recentGroups = useMemo(
    () => groupByDate(visibleChats.filter(c => !c.isPinned).sort((a, b) => b.updatedAt - a.updatedAt)),
    [visibleChats],
  );

  const renderChatItem = (chat: Chat, isPinned: boolean) => (
    <div key={chat.id}
      className={`group relative flex items-center justify-between gap-1 rounded-lg py-[6px] pl-2.5 pr-1.5 cursor-pointer transition-all duration-150 ${
        activeChatId === chat.id
          ? 'bg-white/[0.055] text-text-main shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'
          : 'text-text-sub/80 hover:bg-white/[0.025] hover:text-text-main'
      }`}
      onClick={() => onSelectChat(chat.id)}>
      {activeChatId === chat.id && (
        <div className="absolute left-0 top-[6px] bottom-[6px] w-[2px] rounded-full bg-accent" />
      )}
      <span className="truncate flex-1 text-[12.5px] font-subtle tracking-[0.005em]">{chat.title}</span>
      <div className={`relative flex gap-0.5 transition-opacity duration-150 ${
        openMenuId === chat.id ? '!opacity-100' : ''
      } opacity-0 group-hover:opacity-100 group-focus-within:opacity-100`}>
        <button
          className="bg-transparent border-none text-text-muted p-1 rounded-md cursor-pointer flex items-center justify-center transition-all hover:bg-white/[0.06] hover:text-text-main"
          title="Opciones de la conversación"
          aria-label="Opciones de la conversación"
          onClick={(e) => {
            e.stopPropagation();
            if (openMenuId === chat.id) { setOpenMenuId(null); setMenuPos(null); }
            else { const rect = e.currentTarget.getBoundingClientRect(); setMenuPos({ top: rect.top, left: rect.right + 12, isPinned }); setOpenMenuId(chat.id); }
          }}>
          <MoreVertical size={12} />
        </button>
      </div>
    </div>
  );

  const sidebarContent = (
    <div className="flex flex-col h-full select-none relative">
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <Link to="/" className="flex items-center gap-2.5 no-underline text-text-main" onClick={onCloseMobile}>
          <span className="grid h-7 w-7 place-items-center rounded-[10px] border border-accent/15 bg-accent/10 text-accent">
            <Scale size={14} />
          </span>
          <span className="font-serif text-[15px] tracking-[0.01em]">Sententia</span>
        </Link>
        <div className="flex items-center gap-0.5">
          <button
            className="bg-transparent border-none text-text-muted/50 cursor-pointer p-1.5 rounded-lg transition-all hover:bg-white/[0.04] hover:text-text-main flex items-center justify-center"
            onClick={onOpenSearch} title="Buscar conversaciones (Ctrl+K)" aria-label="Buscar conversaciones">
            <Search size={14} />
          </button>
          <button
            className="hidden md:flex bg-transparent border-none text-text-muted/50 cursor-pointer p-1.5 rounded-lg transition-all hover:bg-white/[0.04] hover:text-text-main items-center justify-center"
            onClick={onToggleSidebar} title="Ocultar panel" aria-label="Ocultar panel">
            <PanelLeftClose size={14} />
          </button>
          <button
            className="md:hidden bg-transparent border-none text-text-muted/50 cursor-pointer p-1.5 rounded-lg transition-all hover:bg-white/[0.04] hover:text-text-main flex items-center justify-center"
            onClick={onCloseMobile} title="Cerrar panel" aria-label="Cerrar panel">
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="px-4 pb-3">
        <div className="flex items-center gap-2 rounded-lg border border-white/[0.04] bg-white/[0.015] px-2.5 py-1.5">
          <span className={`h-1.5 w-1.5 rounded-full ${ollamaOnline ? 'bg-accent' : 'bg-danger'}`} />
            <span className="text-[9px] uppercase tracking-[0.14em] text-text-muted/70">Espacio jurídico</span>
          <span className="ml-auto text-[9px] font-subtle text-text-muted/30">{ollamaOnline ? 'local' : 'offline'}</span>
        </div>
      </div>

      <div className="px-3 pb-2">
        <button onClick={onNewChat}
          className="group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-text-main/90 cursor-pointer transition-all hover:bg-white/[0.045]">
          <span className="grid h-5 w-5 place-items-center text-accent/90">
            <MessageSquarePlus size={15} />
          </span>
          <span>Nuevo chat</span>
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden scrollbar-thin px-3 py-2">
        {pinnedChats.length > 0 && (
          <div className="flex flex-col gap-px">
            <div className="mb-1 flex items-center gap-1.5 px-2 text-[9px] uppercase tracking-[0.18em] text-text-muted/65">
              <Pin size={9} /> Fijados
            </div>
            {pinnedChats.map(chat => renderChatItem(chat, true))}
          </div>
        )}

        {recentGroups.map(group => (
          <div key={group.label} className="flex flex-col gap-px">
            <div className="mb-1 px-2 text-[9px] uppercase tracking-[0.18em] text-text-muted/65">{group.label}</div>
            {group.items.map(chat => renderChatItem(chat, false))}
          </div>
        ))}

        {visibleChats.length === 0 && (
          <div className="px-4 py-10 text-center text-xs font-subtle leading-relaxed text-text-muted/35">
            Aún no hay conversaciones.<br />Empieza con una consulta legal.
          </div>
        )}
      </div>

      <div className="mt-auto px-3 pb-3 pt-2">
        <div className="rounded-xl border border-white/[0.05] bg-white/[0.012] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted/65">Sistema</span>
            <span className={`flex items-center gap-1.5 text-[9px] font-subtle uppercase tracking-[0.1em] ${
              ollamaOnline ? 'text-accent/70' : 'text-danger/60'
            }`}>
              <span className={`h-1.5 w-1.5 rounded-full ${
                ollamaOnline ? 'bg-accent shadow-[0_0_6px_rgba(201,168,76,0.45)] animate-pulse-soft' : 'bg-danger'
              }`} />
              {ollamaOnline ? 'En línea' : 'Sin conexión'}
            </span>
          </div>
            <p className="mt-1.5 text-[11px] font-subtle text-text-sub/80">
            {ollamaOnline ? 'Ollama conectado · RAG local' : 'Ollama no disponible'}
          </p>
          <div className="mt-2 flex items-center justify-between border-t border-white/[0.03] pt-2">
              <span className="text-[10px] font-subtle text-text-muted/60">
              {visibleChats.length} {visibleChats.length === 1 ? 'conversación' : 'conversaciones'}
            </span>
            <button
              className="bg-transparent border-none text-[10px] font-subtle text-text-muted/40 cursor-pointer transition-all hover:text-accent"
              onClick={onOpenSettings}>
              Ajustes
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-2 px-1">
          <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.05] bg-white/[0.03] font-serif text-[10px] text-text-sub">
            {user?.username?.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 overflow-hidden">
            <p className="truncate text-[11px] font-normal text-text-sub/80">{user?.username}</p>
            <p className="text-[8px] uppercase tracking-[0.12em] text-text-muted/35 font-subtle">{user?.isDemo ? 'Demo' : 'Socio'}</p>
          </div>
          <button className="bg-transparent border-none flex shrink-0 cursor-pointer items-center justify-center rounded-md p-1 text-text-muted/50 transition-all hover:bg-white/[0.04] hover:text-text-sub"
            title="Configuración" aria-label="Configuración" onClick={onOpenSettings}><Settings size={13} /></button>
          <button className="bg-transparent border-none flex shrink-0 cursor-pointer items-center justify-center rounded-md p-1 text-text-muted/50 transition-all hover:bg-danger/8 hover:text-danger/60"
            title="Finalizar sesión" aria-label="Finalizar sesión" onClick={handleLogout}><LogOut size={13} /></button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {openMenuId && menuPos && (
        <>
          <div className="fixed inset-0 z-[8000] bg-transparent" onClick={() => { setOpenMenuId(null); setMenuPos(null); }} />
          <div className="fixed z-[8001] bg-panel border border-white/[0.06] rounded-xl p-1 flex flex-col gap-0.5 min-w-[150px] shadow-[0_24px_64px_rgba(0,0,0,0.8)] animate-dropdown"
            style={{ top: menuPos.top, left: menuPos.left }}
            onClick={(e) => e.stopPropagation()}>
            <button className="bg-transparent border-none text-text-sub px-3 py-[7px] rounded-lg flex items-center gap-2.5 cursor-pointer text-left text-micro font-normal transition-all hover:bg-white/[0.03] hover:text-text-main"
              onClick={(e) => { onTogglePin(e, openMenuId); setOpenMenuId(null); setMenuPos(null); }}>
              <Pin size={11} /> {menuPos.isPinned ? 'Desfijar' : 'Fijar'}
            </button>
            <button className="bg-transparent border-none text-text-sub px-3 py-[7px] rounded-lg flex items-center gap-2.5 cursor-pointer text-left text-micro font-normal transition-all hover:bg-white/[0.03] hover:text-text-main"
              onClick={(e) => { const chat = chats.find(c => c.id === openMenuId); if (chat) onRenameChat(e, chat); setOpenMenuId(null); setMenuPos(null); }}>
              <Edit3 size={11} /> Renombrar
            </button>
            <button className="bg-transparent border-none text-text-sub px-3 py-[7px] rounded-lg flex items-center gap-2.5 cursor-pointer text-left text-micro font-normal transition-all hover:bg-white/[0.03] hover:text-text-main"
              onClick={(e) => { onOpenCaseTools(e, openMenuId, 'summary'); setOpenMenuId(null); setMenuPos(null); }}>
              <ClipboardList size={11} /> Resumen del caso
            </button>
            <button className="bg-transparent border-none text-text-sub px-3 py-[7px] rounded-lg flex items-center gap-2.5 cursor-pointer text-left text-micro font-normal transition-all hover:bg-white/[0.03] hover:text-text-main"
              onClick={(e) => { onOpenCaseTools(e, openMenuId, 'drafts'); setOpenMenuId(null); setMenuPos(null); }}>
              <FileSignature size={11} /> Generar borrador
            </button>
            <button className="bg-transparent border-none text-text-sub px-3 py-[7px] rounded-lg flex items-center gap-2.5 cursor-pointer text-left text-micro font-normal transition-all hover:bg-white/[0.03] hover:text-text-main"
              onClick={(e) => { onExportChat(e, openMenuId); setOpenMenuId(null); setMenuPos(null); }}>
              <Download size={11} /> Exportar
            </button>
            <button className="bg-transparent border-none text-text-sub px-3 py-[7px] rounded-lg flex items-center gap-2.5 cursor-pointer text-left text-micro font-normal transition-all hover:bg-white/[0.03] hover:text-text-main"
              onClick={(e) => { onHideChat(e, openMenuId); setOpenMenuId(null); setMenuPos(null); }}>
              <EyeOff size={11} /> Ocultar
            </button>
            <div className="h-px bg-white/[0.03] mx-2 my-0.5" />
            <button className="bg-transparent border-none text-danger/50 px-3 py-[7px] rounded-lg flex items-center gap-2.5 cursor-pointer text-left text-micro font-normal transition-all hover:bg-danger/6 hover:text-danger/70"
              onClick={(e) => { onDeleteChat(e, openMenuId); setOpenMenuId(null); setMenuPos(null); }}>
              <Trash2 size={11} /> Eliminar
            </button>
          </div>
        </>
      )}

      <div className={`hidden md:flex h-full transition-all duration-400 ease-[cubic-bezier(0.22,0.1,0.25,1)] overflow-hidden shrink-0 ${
        showSidebar ? 'w-[280px]' : 'w-0'
      }`}>
        <aside className="w-[280px] min-w-[280px] h-full flex flex-col border-r border-white/[0.04] bg-panel"
          aria-label="Panel de historial">
          {sidebarContent}
        </aside>
      </div>

      <div className={`fixed inset-0 bg-black/60 backdrop-blur-sm z-[150] opacity-0 pointer-events-none transition-opacity md:hidden ${isMobileOpen ? '!opacity-100 !pointer-events-auto' : ''}`}
        onClick={onCloseMobile} aria-hidden="true" />

      <aside className={`md:hidden fixed left-0 top-0 h-full w-[280px] z-[200] bg-panel border-r border-white/[0.04] transition-transform duration-300 ${
        isMobileOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
        aria-label="Panel de historial">
        {sidebarContent}
      </aside>
    </>
  );
}
