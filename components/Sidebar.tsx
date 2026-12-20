import React from 'react';
import { ViewState } from '../types';
import { 
  LayoutDashboard, 
  MessageSquare, 
  Calendar, 
  Folder, 
  BookOpen, 
  FileText,
  Brain,
  Settings, 
  History, 
  Activity, 
  LogOut,
  X,
  Mic,
  Clock,
  Trash2
} from 'lucide-react';
import { auth } from '../services/firebaseClient';
import { signOut } from 'firebase/auth';

interface SidebarProps {
  currentView: ViewState;
  onNavigate: (view: ViewState) => void;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
  onOpenTrash: () => void;
  onVoiceChat: () => void;
  onStartFocus: () => void; // New prop
  userName: string;
  isOpen: boolean;
  onClose: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ 
  currentView, 
  onNavigate, 
  onOpenSettings, 
  onOpenHistory, 
  onOpenTrash,
  onVoiceChat,
  onStartFocus,
  userName,
  isOpen,
  onClose
}) => {

  const mainItems = [
    { id: 'dashboard', label: 'Дашборд', icon: <LayoutDashboard size={20} /> },
    { id: 'planner', label: 'Задачи', icon: <Calendar size={20} /> },
    { id: 'projects', label: 'Проекты', icon: <Folder size={20} /> },
    { id: 'thoughts', label: 'Заметки', icon: <FileText size={20} /> },
    { id: 'memories', label: 'Память', icon: <Brain size={20} /> },
    { id: 'journal', label: 'Дневник', icon: <BookOpen size={20} /> },
  ];

  const actionItems = [
    { id: 'focus', label: 'Фокус-Таймер', icon: <Clock size={20} />, action: onStartFocus },
    { id: 'trash', label: 'Корзина', icon: <Trash2 size={20} />, action: onOpenTrash },
    { id: 'chat', label: 'Чат', icon: <MessageSquare size={20} /> },
    { id: 'live', label: 'Live Режим', icon: <Mic size={20} />, action: onVoiceChat },
    { id: 'analytics', label: 'Аналитика', icon: <Activity size={20} /> },
  ];

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleLogout = async () => {
    await signOut(auth);
    window.location.reload();
  };

  const handleItemClick = (item: any) => {
    if (item.action) {
      item.action();
    } else {
      onNavigate(item.id as ViewState);
    }
    if (isOpen) {
      onClose();
    }
  };

  return (
    <>
      {/* Backdrop for mobile & overlays */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[90] animate-in fade-in gpu-layer lg:hidden cursor-pointer"
          onClick={onClose}
          aria-label="Закрыть меню"
        />
      )}

      <aside 
        className={`
          fixed top-0 left-0 z-[100] h-[100dvh] bg-[var(--bg-main)] border-r border-[var(--border-color)] 
          transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] flex flex-col shrink-0 gpu-layer
          lg:static
          ${isOpen 
            ? 'w-72 translate-x-0 shadow-2xl lg:shadow-none opacity-100 pointer-events-auto' 
            : 'w-72 -translate-x-full lg:w-0 lg:translate-x-0 lg:overflow-hidden lg:border-r-0 lg:opacity-0 pointer-events-none'}
        `}
      >
        {/* Glow Effect */}
        <div className="absolute top-0 left-0 w-full h-64 bg-[var(--accent)]/5 blur-3xl pointer-events-none" />

        {/* Header / Logo */}
        <div className="p-6 pb-4 flex items-center justify-between relative z-10 shrink-0 border-b border-[var(--border-color)]/20 min-w-[18rem]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#090d16] border border-white/10 overflow-hidden flex items-center justify-center shadow-lg shadow-[var(--accent-glow)]">
               <img src="/icon-192.png?v=5" alt="Serafim" className="w-full h-full object-cover" />
            </div>
            <div>
               <h1 className="font-bold text-xl tracking-tight text-[var(--text-main)] leading-none">
                 Serafim
               </h1>
               <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest opacity-60">
                 OS v4.9
               </span>
            </div>
          </div>
          {/* Close Button - Always available and clickable */}
          <button 
            onClick={onClose}
            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-item)] rounded-xl transition-all active:scale-95 flex items-center justify-center cursor-pointer"
            title="Закрыть меню (Esc)"
            aria-label="Закрыть меню"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-4 space-y-1 overflow-y-auto min-h-0 no-scrollbar pb-6">
          
          <div className="px-4 mt-2 mb-2 text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)] opacity-40">
             Основное
          </div>

          {mainItems.map((item) => {
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleItemClick(item)}
                className={`
                  w-full flex items-center gap-4 px-4 py-3 rounded-2xl transition-all duration-200 group relative overflow-hidden
                  ${isActive 
                    ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-lg shadow-[var(--accent-glow)]' 
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-item)] hover:text-[var(--text-main)]'}
                `}
              >
                {isActive && (
                   <div className="absolute inset-0 bg-gradient-to-r from-white/20 to-transparent opacity-30 pointer-events-none" />
                )}
                <div className={`transition-transform duration-300 ${isActive ? 'scale-110' : 'group-hover:scale-110'}`}>
                  {item.icon}
                </div>
                <span className="text-sm font-bold tracking-wide">{item.label}</span>
                {isActive && (
                  <div className="ml-auto w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_10px_white]" />
                )}
              </button>
            );
          })}

          <div className="pt-6 px-4 mb-2 text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)] opacity-40">
             Действия
          </div>

          {actionItems.map((item) => {
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleItemClick(item)}
                className={`
                  w-full flex items-center gap-4 px-4 py-3 rounded-2xl transition-all duration-200 group relative overflow-hidden
                  ${isActive 
                    ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-lg shadow-[var(--accent-glow)]' 
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-item)] hover:text-[var(--text-main)]'}
                `}
              >
                {isActive && (
                   <div className="absolute inset-0 bg-gradient-to-r from-white/20 to-transparent opacity-30 pointer-events-none" />
                )}
                <div className={`transition-transform duration-300 ${isActive ? 'scale-110' : 'group-hover:scale-110'}`}>
                  {item.icon}
                </div>
                <span className="text-sm font-bold tracking-wide">{item.label}</span>
                {isActive && (
                  <div className="ml-auto w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_10px_white]" />
                )}
              </button>
            );
          })}

        </nav>

        {/* User Profile Footer - Compact */}
        <div className="p-4 mt-auto shrink-0 border-t border-[var(--border-color)]">
           <div className="flex items-center justify-between px-2">
              <button 
                 onClick={onOpenSettings} 
                 title="Настройки аккаунта"
                 className="flex border-2 border-transparent hover:border-[var(--accent)] rounded-full transition-all"
              >
                 <div className="w-10 h-10 rounded-full bg-[var(--bg-item)] flex items-center justify-center text-[var(--text-main)] font-black text-sm">
                   {userName.charAt(0).toUpperCase()}
                 </div>
              </button>
              
              <button 
                 onClick={handleLogout} 
                 title="Выйти"
                 className="p-2.5 rounded-xl text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-400 transition-colors"
              >
                 <LogOut size={18} />
              </button>
           </div>
        </div>

      </aside>
    </>
  );
};

export default Sidebar;