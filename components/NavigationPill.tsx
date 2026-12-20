
import React from 'react';
import { Menu, Mic, Folder, LayoutGrid, LayoutDashboard, AudioLines } from 'lucide-react';
import { ViewState } from '../types';

interface ToolAction {
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}

interface NavigationPillProps {
  currentView: ViewState;
  onNavigate: (view: ViewState) => void;
  onOpenMenu: () => void;
  toolL?: ToolAction;
  toolR?: ToolAction;
  centerAction?: () => void;
}

const NavigationPill: React.FC<NavigationPillProps> = ({ 
  currentView, 
  onNavigate, 
  onOpenMenu, 
  toolL, 
  toolR,
  centerAction
}) => {
  return (
    <div className="fixed bottom-6 inset-x-0 mx-auto z-50 flex justify-center pointer-events-none pb-[env(safe-area-inset-bottom)] px-4 transition-all duration-300">
      <div className="pointer-events-auto relative flex items-center justify-between gap-1 p-2 rounded-[2.5rem] bg-black/90 backdrop-blur-[40px] border border-white/10 shadow-[0_20px_60px_-10px_rgba(0,0,0,0.8)] transition-all duration-300 w-full max-w-sm">
        
        {/* 1. Menu (Fixed Left) */}
        <button 
          onClick={onOpenMenu}
          className="w-12 h-12 rounded-full flex items-center justify-center text-[var(--text-on-accent)]/40 hover:text-[var(--text-on-accent)] transition-colors active:scale-95 hover:bg-white/5 cursor-pointer"
          title="Меню"
          aria-label="Меню"
        >
          <Menu size={22} strokeWidth={2.5} />
        </button>

        {/* 2. Dynamic Tool L */}
        <div className="w-12 h-12 flex items-center justify-center">
            {toolL && (
                <button 
                    onClick={toolL.onClick}
                    disabled={toolL.disabled}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-90 ${toolL.active ? 'bg-white text-black shadow-lg scale-105' : 'text-[var(--text-on-accent)] hover:bg-white/10 hover:text-[var(--text-on-accent)]'}`}
                >
                    {toolL.icon}
                </button>
            )}
        </div>

        {/* 3. Mic / Live Audio (Fixed Center) - Main Action */}
        <button 
          onClick={() => centerAction ? centerAction() : onNavigate('chat')}
          className="w-16 h-16 rounded-full flex items-center justify-center bg-[var(--accent)] text-black shadow-[0_0_50px_-10px_rgba(var(--accent),0.5)] hover:scale-105 active:scale-95 transition-all mx-1 border-[6px] border-black/50 relative z-10"
        >
          {centerAction ? <AudioLines size={28} strokeWidth={2.5} /> : <Mic size={28} strokeWidth={2.5} />}
        </button>

        {/* 4. Dynamic Tool R */}
        <div className="w-12 h-12 flex items-center justify-center">
            {toolR && (
                <button 
                    onClick={toolR.onClick}
                    disabled={toolR.disabled}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-90 ${toolR.active ? 'bg-white text-black shadow-lg scale-105' : 'text-[var(--text-on-accent)] hover:bg-white/10 hover:text-[var(--text-on-accent)]'} ${toolR.disabled ? 'opacity-30' : ''}`}
                >
                    {toolR.icon}
                </button>
            )}
        </div>

        {/* 5. Navigation Anchor (Right) */}
        <button 
          onClick={() => onNavigate(currentView === 'dashboard' ? 'projects' : 'dashboard')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors active:scale-95 hover:bg-white/5 ${currentView === 'projects' ? 'text-[var(--accent)]' : 'text-[var(--text-on-accent)]/40 hover:text-[var(--text-on-accent)]'}`}
        >
          {currentView === 'dashboard' ? <Folder size={22} strokeWidth={2.5} /> : <LayoutGrid size={22} strokeWidth={2.5} />}
        </button>

      </div>
    </div>
  );
};

export default NavigationPill;
