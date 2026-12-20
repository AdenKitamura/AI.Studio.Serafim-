import React, { useState, useMemo, useRef } from 'react';
import { Task, Thought, ChatSession, ChatMessage, FocusConfig } from './types';
import Mentorship from './components/Mentorship';
import PlannerView from './components/PlannerView';
import JournalView from './components/JournalView';
import ProjectsView from './components/ProjectsView';
import ThoughtsView from './components/ThoughtsView';
import MemoryView from './components/MemoryView';
import ProfileModal from './components/ProfileModal';
import FocusTimer from './components/FocusTimer';
import Dashboard from './components/Dashboard';
import PWAInstallPrompt from './components/PWAInstallPrompt';
import QuotesLibrary from './components/QuotesLibrary';
import ChatHistoryModal from './components/ChatHistoryModal';
import Login from './components/Login'; 
import Sidebar from './components/Sidebar'; 
import BackgroundGlow from './components/BackgroundGlow';
import { Loader2 } from 'lucide-react';
import LiveAudioAgent from './components/LiveAudioAgent';
import TrashModal from './components/TrashModal';
import AnalyticsView from './components/AnalyticsView';

import { useAuth } from './hooks/useAuth';
import { useThemeManager } from './hooks/useThemeManager';
import { useAppNavigation } from './hooks/useAppNavigation';
import { useAppData } from './hooks/useAppData';
import { getApiKey } from './services/geminiService';
import { dbService } from './services/dbService';

const App = () => {
  const { session, authLoading, userId, userName, continueAsGuest } = useAuth();
  const { currentTheme, setCurrentTheme, currentFont, setCurrentFont, iconWeight, setIconWeight, geminiModel, setGeminiModel } = useThemeManager();
  const {
      view, isSidebarOpen, showSettings, showTimer, showPWAInstall, showQuotes, 
      showChatHistory, showLiveAgent, showTrash, 
      setShowLiveAgent, openModal, closeGlobalModal, toggleSidebar, closeSidebar, navigateTo, isModalOpen
  } = useAppNavigation();

  const {
      isDataReady,
      tasks, setTasks,
      thoughts, setThoughts,
      journal, setJournal,
      projects, setProjects,
      habits, setHabits,
      sessions, setSessions,
      memories, setMemories,
      activeSessionId, setActiveSessionId,
      handleAddMemory,
      handleUpdateMemory,
      handleDeleteMemory,
      handleSelectSession,
      handleAddTask,
      handleUpdateTask,
      handleDeleteTask,
      handleAddProject,
      handleUpdateProject,
      handleDeleteProject,
      handleAddThought,
      handleUpdateThought,
      handleDeleteThought,
      handleAddHabit,
      handleToggleHabit,
      handleDeleteHabit,
      handleRestoreTrash,
      handleAddJournalEntry,
      handleSaveJournalEntry,
      removeToTrash,
      persist,
      remove
  } = useAppData(userId, authLoading);

  const [voiceTrigger, setVoiceTrigger] = useState(0);
  const [focusConfig, setFocusConfig] = useState<FocusConfig | null>(null);
  const [liveStreamText, setLiveStreamText] = useState<string>('');
  const liveTextTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleLiveTextStream = (text: string) => {
      setLiveStreamText(prev => {
          const newText = prev + text;
          return newText.length > 200 ? newText.slice(-200) : newText; 
      });
      
      if (liveTextTimeoutRef.current) clearTimeout(liveTextTimeoutRef.current);
      liveTextTimeoutRef.current = setTimeout(() => setLiveStreamText(''), 4000);
  };

  const handleStartFocus = (mins?: number, label?: string) => {
      if (typeof mins === 'number' && Number.isFinite(mins) && mins > 0) {
          setFocusConfig({
              duration: Math.round(mins),
              label: label?.trim() || undefined,
              autoStart: true,
              triggerId: Date.now()
          });
      } else {
          setFocusConfig(null);
      }
      openModal('timer');
  };

  const handleUpdateSessionMessages = (
    msgs: ChatMessage[],
    options?: { persist?: boolean; sessionId?: string }
  ) => {
    const shouldPersist = options?.persist !== false;
    const lastMsg = msgs[msgs.length - 1];
    setSessions(prev => {
      const targetId = options?.sessionId || activeSessionId || prev[0]?.id;
      if (!targetId) {
        const ns: ChatSession = {
          id: crypto.randomUUID(),
          title: 'Серафим',
          category: 'general',
          messages: msgs,
          lastInteraction: Date.now(),
          createdAt: Date.now()
        };
        setActiveSessionId(ns.id);
        if (shouldPersist) {
          persist('chat_sessions', ns);
          for (const m of msgs) {
            dbService.saveMessage(ns.id, m);
          }
        }
        return [ns];
      }
      const sessionIndex = prev.findIndex(s => s.id === targetId);
      if (sessionIndex === -1) {
        const ns: ChatSession = {
          id: targetId,
          title: 'Серафим',
          category: 'general',
          messages: msgs,
          lastInteraction: Date.now(),
          createdAt: Date.now()
        };
        setActiveSessionId(ns.id);
        if (shouldPersist) {
          persist('chat_sessions', ns);
          for (const m of msgs) {
            dbService.saveMessage(ns.id, m);
          }
        }
        return [ns, ...prev];
      }
      const prevMsgs = prev[sessionIndex].messages || [];
      const prevMap = new Map(prevMsgs.map(m => [m.id, m]));
      const updatedSession = {
        ...prev[sessionIndex],
        messages: msgs,
        lastInteraction: Date.now()
      };
      const newSessions = [...prev];
      newSessions[sessionIndex] = updatedSession;
      if (shouldPersist) {
        persist('chat_sessions', updatedSession);
        const msgsToSave = msgs.filter(m => {
          const existing = prevMap.get(m.id);
          return !existing || existing.content !== m.content || m.id === lastMsg?.id;
        });
        for (const m of msgsToSave) {
          dbService.saveMessage(updatedSession.id, m);
        }
      }
      return newSessions;
    });
  };

  const hasAiKey = Boolean(getApiKey());

  if (authLoading) return <div className="h-screen w-full flex items-center justify-center bg-black text-white"><Loader2 className="animate-spin text-emerald-500" size={48} /></div>;

  if (!session) {
    return <Login onContinueAsGuest={continueAsGuest} />;
  }

  if (!isDataReady) return <div className="h-full w-full flex items-center justify-center bg-black text-white"><Loader2 className="animate-spin text-indigo-500" size={48} /></div>;

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-transparent relative selection:bg-[var(--accent)]/30 flex flex-col md:flex-row">
      <BackgroundGlow />
      
      {showLiveAgent && (
        <LiveAudioAgent 
          onClose={() => setShowLiveAgent(false)} 
          userName={userName}
          tasks={tasks}
          thoughts={thoughts}
          journal={journal}
          projects={projects}
          habits={habits}
          memories={memories}
          sessions={sessions}
          activeSessionId={activeSessionId}
          onUpdateMessages={handleUpdateSessionMessages}
          onAddTask={handleAddTask}
          onUpdateTask={handleUpdateTask}
          onDeleteTask={handleDeleteTask}
          onLiveTextStream={handleLiveTextStream}
          onAddThought={handleAddThought}
          onUpdateThought={handleUpdateThought}
          onDeleteThought={handleDeleteThought}
          onAddJournal={handleAddJournalEntry}
          onAddProject={handleAddProject}
          onUpdateProject={handleUpdateProject}
          onDeleteProject={handleDeleteProject}
          onAddHabit={handleAddHabit}
          onToggleHabit={handleToggleHabit}
          onDeleteHabit={handleDeleteHabit}
          onAddMemory={handleAddMemory}
          onUpdateMemory={handleUpdateMemory}
          onDeleteMemory={handleDeleteMemory}
          onSetTheme={setCurrentTheme}
          onStartFocus={handleStartFocus}
        />
      )}

      {showLiveAgent && liveStreamText && (
          <div className="fixed top-24 left-1/2 -translate-x-1/2 z-[60] bg-black/60 backdrop-blur-md border border-white/10 px-6 py-3 rounded-full shadow-2xl pointer-events-none max-w-md w-full text-center animate-in fade-in slide-in-from-top-4">
              <p className="text-emerald-400 text-sm font-mono tracking-wide mb-1">СЕРАФИМ ПИШЕТ...</p>
              <p className="text-white/90 text-sm leading-relaxed">{liveStreamText}</p>
          </div>
      )}

      <button id="sidebar-trigger" className="hidden" onClick={toggleSidebar} aria-hidden="true"></button>

      <Sidebar 
        currentView={view} 
        onNavigate={navigateTo} 
        onOpenSettings={() => openModal('settings')}
        onOpenHistory={() => openModal('chatHistory')}
        onOpenTrash={() => openModal('trash')}
        onVoiceChat={() => openModal('liveAgent')} 
        onStartFocus={handleStartFocus}
        userName={userName}
        isOpen={isSidebarOpen}
        onClose={closeSidebar}
      />

      <div 
        className="flex-1 h-full flex flex-col bg-transparent relative min-w-0 transition-all duration-300"
      >
        <main className="flex-1 relative overflow-hidden z-10 md:pb-0">
          {view === 'dashboard' && (
            <div key="dashboard" className="h-full w-full view-enter-active gpu-layer">
              <Dashboard 
                  userName={userName}
                  tasks={tasks} 
                  thoughts={thoughts} 
                  journal={journal} 
                  projects={projects} 
                  habits={habits} 
                  onAddTask={handleAddTask} 
                  onAddProject={handleAddProject} 
                  onAddThought={handleAddThought} 
                  onNavigate={navigateTo} 
                  onToggleTask={(id, updates) => handleUpdateTask(id, updates || { isCompleted: !tasks.find(t=>t.id===id)?.isCompleted })}
                  onDeleteTask={handleDeleteTask}
                  onAddHabit={handleAddHabit}
                  onToggleHabit={handleToggleHabit}
                  onDeleteHabit={handleDeleteHabit}
                  onOpenQuotes={() => openModal('quotes')}
                  onStartLiveAudio={() => openModal('liveAgent')}
              />
            </div>
          )}
          {view === 'chat' && (
            <div key="chat" className="h-full w-full view-enter-active gpu-layer">
              <Mentorship 
                tasks={tasks} thoughts={thoughts} journal={journal} projects={projects} habits={habits} memories={memories}
                sessions={sessions} activeSessionId={activeSessionId} onSelectSession={handleSelectSession}
                onUpdateMessages={handleUpdateSessionMessages}
                onNewSession={(title, cat) => { const ns = { id: crypto.randomUUID(), title, category: cat, messages: [], lastInteraction: Date.now(), createdAt: Date.now() }; setSessions(prev => [ns, ...prev]); setActiveSessionId(ns.id); persist('chat_sessions', ns); }}
                onDeleteSession={id => { setSessions(prev => { removeToTrash('chat_sessions', id, prev); return prev.filter(s => s.id !== id); }); if(activeSessionId === id) setActiveSessionId(null); }}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
                onAddThought={handleAddThought}
                onUpdateThought={handleUpdateThought}
                onDeleteThought={handleDeleteThought}
                onAddProject={handleAddProject}
                onUpdateProject={handleUpdateProject}
                onDeleteProject={handleDeleteProject}
                onAddHabit={handleAddHabit}
                onToggleHabit={handleToggleHabit}
                onDeleteHabit={handleDeleteHabit}
                onAddMemory={handleAddMemory}
                onUpdateMemory={handleUpdateMemory}
                onDeleteMemory={handleDeleteMemory}
                onAddJournal={handleAddJournalEntry} 
                onSetTheme={setCurrentTheme}
                onStartFocus={handleStartFocus}
                hasAiKey={hasAiKey}
                onConnectAI={() => openModal('settings')}
                voiceTrigger={voiceTrigger}
                userName={userName}
                session={session}
                onStartLiveAudio={() => openModal('liveAgent')} 
                onOpenHistory={() => openModal('chatHistory')}
              />
            </div>
          )}
          {view === 'journal' && (
            <div key="journal" className="h-full w-full view-enter-active gpu-layer">
              <JournalView 
                  journal={journal} 
                  tasks={tasks} 
                  onNavigate={navigateTo}
                  onSave={handleSaveJournalEntry} 
              />
            </div>
          )}
          {view === 'thoughts' && (
            <div key="thoughts" className="h-full w-full view-enter-active gpu-layer">
              <ThoughtsView 
                thoughts={thoughts} 
                onAdd={(c, t, tags, metadata) => { 
                    handleAddThought({
                      id: crypto.randomUUID(), 
                      content: c, 
                      type: t, 
                      tags, 
                      category: metadata?.category,
                      createdAt: Date.now(), 
                      metadata
                    });
                }} 
                onUpdate={handleUpdateThought}
                onDelete={id => { setThoughts(thoughts.filter(t => t.id !== id)); removeToTrash('thoughts', id, thoughts); }} 
                onNavigate={navigateTo}
              />
            </div>
          )}
          {view === 'memories' && (
            <div key="memories" className="h-full w-full view-enter-active gpu-layer">
              <MemoryView
                memories={memories}
                onAddMemory={handleAddMemory}
                onUpdateMemory={handleUpdateMemory}
                onDeleteMemory={handleDeleteMemory}
                onNavigate={navigateTo}
              />
            </div>
          )}
          {view === 'planner' && (
            <div key="planner" className="h-full w-full view-enter-active gpu-layer">
              <PlannerView 
                tasks={tasks} 
                projects={projects} 
                habits={habits} 
                thoughts={thoughts}
                onAddTask={handleAddTask} 
                onToggleTask={(id, updates) => handleUpdateTask(id, updates || { isCompleted: !tasks.find(t=>t.id===id)?.isCompleted })} 
                onDeleteTask={handleDeleteTask}
                onAddThought={handleAddThought}
                onUpdateThought={handleUpdateThought}
                onDeleteThought={id => { setThoughts(prev => prev.filter(t => t.id !== id)); removeToTrash('thoughts', id, thoughts); }}
                onAddHabit={handleAddHabit}
                onToggleHabit={handleToggleHabit}
                onDeleteHabit={handleDeleteHabit}
                onNavigate={navigateTo}
              />
            </div>
          )}
          {view === 'projects' && (
            <div key="projects" className="h-full w-full view-enter-active gpu-layer">
              <ProjectsView 
                projects={projects} 
                tasks={tasks} 
                thoughts={thoughts} 
                onAddProject={handleAddProject} 
                onUpdateProject={handleUpdateProject}
                onDeleteProject={id => { setProjects(prev => prev.filter(p => p.id !== id)); removeToTrash('projects', id, projects); }}
                onAddTask={handleAddTask} 
                onUpdateTask={handleUpdateTask} 
                onToggleTask={id => handleUpdateTask(id, { isCompleted: !tasks.find(t=>t.id===id)?.isCompleted })} 
                onDeleteTask={handleDeleteTask} 
                onAddThought={handleAddThought}
                onUpdateThought={handleUpdateThought}
                onDeleteThought={id => { setThoughts(prev => prev.filter(t => t.id !== id)); removeToTrash('thoughts', id, thoughts); }} 
                onNavigate={navigateTo}
              />
            </div>
          )}
          {view === 'analytics' && (
            <div key="analytics" className="h-full w-full view-enter-active gpu-layer">
              <AnalyticsView 
                tasks={tasks}
                thoughts={thoughts}
                journal={journal}
                projects={projects}
                habits={habits}
                userName={userName}
                onNavigate={navigateTo}
                onStartFocus={() => handleStartFocus()}
              />
            </div>
          )}
        </main>
      </div>

      {showTimer && (
        <FocusTimer
          onClose={() => {
            setFocusConfig(null);
            closeGlobalModal();
          }}
          focusConfig={focusConfig}
        />
      )}
      {showQuotes && (
          <QuotesLibrary 
            myQuotes={thoughts} 
            onAddQuote={(text, author, cat) => { 
                handleAddThought({ 
                  id: crypto.randomUUID(), 
                  content: text, 
                  notes: author,
                  type: 'quote', 
                  tags: [cat], 
                  category: 'Wisdom',
                  createdAt: Date.now() 
                }); 
            }} 
            onDeleteQuote={(id) => { setThoughts(thoughts.filter(t => t.id !== id)); removeToTrash('thoughts', id, thoughts); }} 
            onClose={closeGlobalModal} 
          />
      )}
      
      {showChatHistory && (
        <ChatHistoryModal 
          sessions={sessions} 
          activeSessionId={activeSessionId}
          projects={projects}
          onSelectSession={(id) => { handleSelectSession(id); navigateTo('chat'); }}
          onNewSession={(title, projectId) => {
             const ns: ChatSession = { id: crypto.randomUUID(), title, category: 'general', projectId: projectId, messages: [], lastInteraction: Date.now(), createdAt: Date.now() };
             setSessions(prev => [ns, ...prev]); setActiveSessionId(ns.id); persist('chat_sessions', ns); navigateTo('chat');
          }}
          onDeleteSession={(id) => { setSessions(prev => prev.filter(s => s.id !== id)); if(activeSessionId === id) setActiveSessionId(null); removeToTrash('chat_sessions', id, sessions); }}
          onClose={closeGlobalModal}
        />
      )}

      {showTrash && (
        <TrashModal 
          onClose={closeGlobalModal} 
          onRestore={handleRestoreTrash} 
        />
      )}

      {showSettings && (
        <ProfileModal 
          appState={{tasks, thoughts, journal, projects, habits, view}} 
          userName={userName} 
          currentTheme={currentTheme} 
          setTheme={setCurrentTheme} 
          geminiModel={geminiModel}
          setGeminiModel={setGeminiModel}
          onClose={closeGlobalModal} 
          onImport={d => {setTasks(d.tasks || []); setThoughts(d.thoughts || []); dbService.saveAll('tasks', d.tasks || []); dbService.saveAll('thoughts', d.thoughts || []);}} 
          hasAiKey={hasAiKey}
          session={session}
          customization={{ font: currentFont, setFont: setCurrentFont, iconWeight, setIconWeight, texture: 'none', setTexture: () => {} }}
        />
      )}

      {showPWAInstall && <PWAInstallPrompt onClose={closeGlobalModal} />}
    </div>
  );
};

export default App;
