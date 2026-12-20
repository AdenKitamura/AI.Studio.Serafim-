import { useState, useEffect } from 'react';
import { ViewState } from '../types';

export const useAppNavigation = () => {
  const [view, setView] = useState<ViewState>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showTimer, setShowTimer] = useState(false);
  const [showPWAInstall, setShowPWAInstall] = useState(false);
  const [showQuotes, setShowQuotes] = useState(false);
  const [showChatHistory, setShowChatHistory] = useState(false);
  const [showLiveAgent, setShowLiveAgent] = useState(false);
  const [showTrash, setShowTrash] = useState(false);

  useEffect(() => {
    if (!window.history.state?.appState) {
        window.history.replaceState({ appState: true, page: 'dashboard', modal: null }, '', '');
    }

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state;
      if (state && state.appState) {
         setView(state.page || 'dashboard');
         setShowSettings(state.modal === 'settings');
         setShowChatHistory(state.modal === 'chatHistory');
         setShowQuotes(state.modal === 'quotes');
         setShowTimer(state.modal === 'timer');
         setIsSidebarOpen(state.modal === 'sidebar');
         setShowPWAInstall(state.modal === 'pwaInstall');
         setShowTrash(state.modal === 'trash');
      } else {
         // Fallback gracefully without instantly closing if state is unknown (e.g. useBackHandler)
         if (!state || !state.modal_id) {
            setView('dashboard');
            setShowSettings(false);
            setShowChatHistory(false);
            setShowQuotes(false);
            setShowTimer(false);
            setIsSidebarOpen(false);
            setShowTrash(false);
         }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openModal = (modalName: string) => {
    if (modalName === 'liveAgent') {
      setShowLiveAgent(true);
      return; 
    }

    if (modalName === 'sidebar') {
      setIsSidebarOpen(true);
      return;
    }

    try {
      window.history.replaceState({ appState: true, page: view, modal: modalName }, '', '');
    } catch {
      // safe fallback
    }

    setShowSettings(modalName === 'settings');
    setShowChatHistory(modalName === 'chatHistory');
    setShowQuotes(modalName === 'quotes');
    setShowTimer(modalName === 'timer');
    setShowTrash(modalName === 'trash');
    setShowPWAInstall(modalName === 'pwaInstall');
  };

  const closeGlobalModal = () => {
    const wasModalOpen = showSettings || showChatHistory || showQuotes || showTimer || showPWAInstall || showTrash;
    if (!wasModalOpen) return;

    setShowSettings(false);
    setShowChatHistory(false);
    setShowQuotes(false);
    setShowTimer(false);
    setShowTrash(false);
    setShowPWAInstall(false);

    try {
      if (window.history.state?.appState && window.history.state?.modal) {
        window.history.replaceState({ appState: true, page: view, modal: null }, '', '');
      }
    } catch {
      // safe fallback
    }
  };

  const toggleSidebar = () => {
    setIsSidebarOpen(prev => !prev);
  };

  const closeSidebar = () => {
    setIsSidebarOpen(false);
  };

  const navigateTo = (newView: ViewState) => {
    if (newView === view) {
      setIsSidebarOpen(false);
      return;
    }
    
    setShowSettings(false);
    setShowChatHistory(false);
    setShowQuotes(false);
    setShowTimer(false);
    setShowTrash(false);
    setIsSidebarOpen(false);
    setShowPWAInstall(false);
    
    try {
      window.history.replaceState({ appState: true, page: newView, modal: null }, '', '');
    } catch {
      // safe fallback
    }
    
    setView(newView);
  };

  return {
    view, setView,
    isSidebarOpen, setIsSidebarOpen,
    showSettings, setShowSettings,
    showTimer, setShowTimer,
    showPWAInstall, setShowPWAInstall,
    showQuotes, setShowQuotes,
    showChatHistory, setShowChatHistory,
    showLiveAgent, setShowLiveAgent,
    showTrash, setShowTrash,
    openModal,
    closeGlobalModal,
    toggleSidebar,
    closeSidebar,
    navigateTo,
    isModalOpen: showSettings || showChatHistory || showQuotes || showTimer || showTrash
  };
};
