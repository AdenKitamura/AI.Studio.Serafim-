import React, { useEffect, useRef, useState } from 'react';
import { LiveServerMessage, Modality } from '@google/genai';
import { 
  Mic, MicOff, X, Loader2, Minimize2, Maximize2, Activity, CheckCircle, 
  Volume2, Volume1, VolumeX, Check, Sparkles, ChevronDown, SlidersHorizontal 
} from 'lucide-react';
import { logger } from '../services/logger';
import { Task, Thought, JournalEntry, Project, Habit, Memory, ThemeKey, ChatMessage, ChatSession } from '../types';
import { buildUnifiedSystemContext, distillConversationToMemory } from '../services/contextBuilder';
import { createGenAI, generateSessionSummary, getApiKey, VOICE_PRESETS } from '../services/geminiService';
import { useLiveAgentTools } from '../hooks/useLiveAgentTools';

export const VALID_LIVE_VOICES = [
  'Aoede', 'Kore', 'Zephyr', 'Autonoe', 'Callirrhoe', 'Erinome', 'Laomedeia'
];

export const FEMALE_VOICES = [
  { id: 'Aoede', name: 'Aoede', desc: 'Естественный, живой, мягкий тембр (рекомендуется)', badge: 'Мягкий' },
  { id: 'Kore', name: 'Kore', desc: 'Спокойный, бархатный, умиротворяющий', badge: 'Интимный' },
  { id: 'Zephyr', name: 'Zephyr', desc: 'Нежный, теплый, воздушный', badge: 'Шёпот' },
  { id: 'Autonoe', name: 'Autonoe', desc: 'Яркий, открытый, выразительный', badge: 'Эмоциональный' },
  { id: 'Callirrhoe', name: 'Callirrhoe', desc: 'Чувственный, томный, утонченный', badge: 'Супер интимный' },
  { id: 'Erinome', name: 'Erinome', desc: 'Интеллигентный, четкий, уверенный', badge: 'Четкий' },
  { id: 'Laomedeia', name: 'Laomedeia', desc: 'Игривый, звонкий, позитивный', badge: 'Звонкий' },
];

interface LiveAudioAgentProps {
  onClose: () => void;
  userName: string;
  tasks: Task[];
  thoughts: Thought[];
  journal: JournalEntry[];
  projects: Project[];
  habits: Habit[];
  memories: Memory[];
  sessions?: ChatSession[];
  activeSessionId?: string | null;
  onUpdateMessages?: (
    messages: ChatMessage[],
    options?: { persist?: boolean; sessionId?: string }
  ) => void;
  chatHistory?: ChatMessage[];
  onLiveSessionEnd?: (summary: string) => void;
  onAddTask: (task: Task) => void;
  onUpdateTask: (id: string, updates: Partial<Task>) => void;
  onAddThought: (thought: Thought) => void;
  onUpdateThought: (id: string, updates: Partial<Thought>) => void;
  onDeleteThought: (id: string) => void;
  onAddJournal: (entry: Partial<JournalEntry>) => void;
  onAddProject: (project: Project) => void;
  onUpdateProject: (id: string, updates: Partial<Project>) => void;
  onAddMemory: (memory: Memory) => void;
  onUpdateMemory: (id: string, updates: Partial<Memory>) => void;
  onDeleteMemory: (id: string) => void;
  onSetTheme: (theme: ThemeKey) => void;
  onStartFocus: (minutes: number, title?: string) => void;
  onDeleteTask: (id: string) => void;
  onLiveTextStream?: (text: string) => void;
  onAddHabit?: (habit: Habit) => void;
  onToggleHabit?: (id: string, date: string) => void;
  onDeleteHabit?: (id: string) => void;
  onDeleteProject?: (id: string) => void;
}

const LiveAudioAgent: React.FC<LiveAudioAgentProps> = ({ 
  onClose, userName, 
  tasks, thoughts, journal, projects, habits, memories,
  sessions, activeSessionId, onUpdateMessages,
  onLiveSessionEnd,
  onAddTask, onUpdateTask, onDeleteTask, 
  onAddThought, onUpdateThought, onDeleteThought, 
  onAddJournal, onAddProject, onUpdateProject, onDeleteProject,
  onAddHabit, onToggleHabit, onDeleteHabit,
  onAddMemory, onUpdateMemory, onDeleteMemory, 
  onSetTheme, onStartFocus, onLiveTextStream
}) => {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolume] = useState(0);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);

  // Voice Management State: 7 female voices and 3 male voices
  const [currentVoice, setCurrentVoice] = useState<string>(() => {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('sb_voice') : null;
    return raw && VALID_LIVE_VOICES.includes(raw) ? raw : 'Aoede';
  });
  const [showVoicePicker, setShowVoicePicker] = useState(false);
  const [showVolumeModal, setShowVolumeModal] = useState(false);
  const isSwitchingVoiceRef = useRef(false);

  // Loudspeaker Volume & Amplification Boost (stored in localStorage)
  const [volumeBoost, setVolumeBoost] = useState<number>(() => {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('sb_live_volume_boost') : null;
    return raw ? Math.max(0.5, Math.min(2.5, parseFloat(raw))) : 1.4; // 140% loud boost by default
  });
  const volumeBoostRef = useRef<number>(volumeBoost);
  volumeBoostRef.current = volumeBoost;

  const updateVolumeBoost = (val: number) => {
    const clamped = Math.max(0.5, Math.min(2.5, Math.round(val * 100) / 100));
    setVolumeBoost(clamped);
    volumeBoostRef.current = clamped;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('sb_live_volume_boost', clamped.toString());
    }
    if (gainNodeRef.current && outputAudioCtxRef.current) {
      try {
        gainNodeRef.current.gain.setValueAtTime(clamped, outputAudioCtxRef.current.currentTime);
      } catch (e) {
        gainNodeRef.current.gain.value = clamped;
      }
    }
    showActionToast(`Громкость: ${Math.round(clamped * 100)}%`);
  };

  const sessionRef = useRef<any>(null);
  const sessionEpochRef = useRef<number>(0);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sessionTranscriptRef = useRef<ChatMessage[]>([]);
  const pendingUserTranscriptRef = useRef<string>('');
  const pendingModelTranscriptRef = useRef<string>('');
  const pendingModelFallbackTextRef = useRef<string>('');
  const turnHasOutputTranscriptionRef = useRef<boolean>(false);
  const hasFinalizedSessionRef = useRef<boolean>(false);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const isPlayingRef = useRef(false);
  const isMutedRef = useRef(false);
  const nextPlayTimeRef = useRef(0);
  const reconnectAttemptsRef = useRef(0);
  const startTimeRef = useRef<number>(0);
  const isManualCloseRef = useRef(false);
  const lastVolumeUpdateRef = useRef<number>(0);
  const actionTimeoutRef = useRef<any>(null);

  // Sync refs for tool execution & latest state
  const tasksRef = useRef(tasks);
  const thoughtsRef = useRef(thoughts);
  const projectsRef = useRef(projects);
  const habitsRef = useRef(habits);
  const memoriesRef = useRef(memories);
  const journalRef = useRef(journal);
  const sessionsRef = useRef(sessions);
  const activeSessionIdRef = useRef(activeSessionId);
  const onUpdateMessagesRef = useRef(onUpdateMessages);
  const onAddMemoryRef = useRef(onAddMemory);

  sessionsRef.current = sessions;
  activeSessionIdRef.current = activeSessionId;
  onUpdateMessagesRef.current = onUpdateMessages;
  onAddMemoryRef.current = onAddMemory;

  useEffect(() => {
    isMutedRef.current = isMuted;
    if (isMuted && sessionRef.current) {
      try {
        sessionRef.current.sendRealtimeInput({
          audioStreamEnd: true
        });
      } catch (e) {
        // Ignore
      }
    }
  }, [isMuted]);

  useEffect(() => {
    tasksRef.current = tasks;
    thoughtsRef.current = thoughts;
    projectsRef.current = projects;
    habitsRef.current = habits;
    memoriesRef.current = memories;
    journalRef.current = journal;
  }, [tasks, thoughts, projects, habits, memories, journal]);

  const showActionToast = (text: string) => {
    setActionToast(text);
    if (actionTimeoutRef.current) clearTimeout(actionTimeoutRef.current);
    actionTimeoutRef.current = setTimeout(() => {
      setActionToast(null);
    }, 4000);
  };

  const switchVoiceLive = async (newVoiceName: string) => {
    const safeVoice = VALID_LIVE_VOICES.includes(newVoiceName) ? newVoiceName : 'Aoede';

    if (safeVoice === currentVoice && sessionRef.current) {
      showActionToast(`Голос ${safeVoice} уже активен`);
      return;
    }

    isSwitchingVoiceRef.current = true;
    setCurrentVoice(safeVoice);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('sb_voice', safeVoice);
    }
    showActionToast(`✓ Смена голоса на ${safeVoice}...`);
    logger.log('LiveAPI', `Switching voice to ${safeVoice} live on the fly...`, 'info');

    stopAudioPlayback();

    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch (e) {}
      sessionRef.current = null;
    }

    try {
      await connectToGemini(safeVoice, true);
    } finally {
      isSwitchingVoiceRef.current = false;
    }
  };

  // Sync external voice changed events (e.g. from text chat tool or settings)
  useEffect(() => {
    const handleVoiceChanged = (e: any) => {
      const v = e.detail?.voice;
      if (v && v !== currentVoice && VALID_LIVE_VOICES.includes(v)) {
        switchVoiceLive(v);
      }
    };
    window.addEventListener('voice_changed', handleVoiceChanged);
    return () => {
      window.removeEventListener('voice_changed', handleVoiceChanged);
    };
  }, [currentVoice]);

  const { tools, executeTool } = useLiveAgentTools({
    onAddTask: (task) => {
      tasksRef.current = [task, ...tasksRef.current];
      onAddTask(task);
      showActionToast(`✓ Задача: ${task.title}`);
    },
    onUpdateTask: (id, updates) => {
      tasksRef.current = tasksRef.current.map(t => (t.id === id ? { ...t, ...updates } : t));
      onUpdateTask(id, updates);
      showActionToast(`✓ Задача обновлена`);
    },
    onDeleteTask: (id) => {
      tasksRef.current = tasksRef.current.filter(t => t.id !== id);
      onDeleteTask(id);
      showActionToast(`✓ Задача удалена`);
    },
    onAddThought: (thought) => {
      thoughtsRef.current = [thought, ...thoughtsRef.current];
      onAddThought(thought);
      showActionToast(`✓ Заметка: ${thought.content}`);
    },
    onUpdateThought: (id, updates) => {
      thoughtsRef.current = thoughtsRef.current.map(t => (t.id === id ? { ...t, ...updates } : t));
      onUpdateThought(id, updates);
      showActionToast(`✓ Заметка обновлена`);
    },
    onDeleteThought: (id) => {
      thoughtsRef.current = thoughtsRef.current.filter(t => t.id !== id);
      onDeleteThought(id);
      showActionToast(`✓ Заметка удалена`);
    },
    onAddJournal: (entry) => {
      onAddJournal(entry);
      showActionToast(`✓ Запись в дневник сохранена`);
    },
    onAddProject: (project) => {
      projectsRef.current = [project, ...projectsRef.current];
      onAddProject(project);
      showActionToast(`✓ Проект: ${project.title}`);
    },
    onUpdateProject: (id, updates) => {
      projectsRef.current = projectsRef.current.map(p => (p.id === id ? { ...p, ...updates } : p));
      onUpdateProject(id, updates);
      showActionToast(`✓ Проект обновлен`);
    },
    onDeleteProject: (id) => {
      projectsRef.current = projectsRef.current.filter(p => p.id !== id);
      if (onDeleteProject) onDeleteProject(id);
      showActionToast(`✓ Проект удален`);
    },
    onAddHabit: (habit) => {
      if (onAddHabit) onAddHabit(habit);
      showActionToast(`✓ Привычка: ${habit.title}`);
    },
    onToggleHabit: (id, date) => {
      if (onToggleHabit) {
        onToggleHabit(id, date);
        showActionToast(`✓ Привычка отмечена`);
      }
    },
    onDeleteHabit: (id) => {
      if (onDeleteHabit) onDeleteHabit(id);
      showActionToast(`✓ Привычка удалена`);
    },
    onAddMemory: (memory) => {
      memoriesRef.current = [memory, ...memoriesRef.current];
      onAddMemory(memory);
      showActionToast(`✓ Запомнил факт`);
    },
    onUpdateMemory: (id, updates) => {
      memoriesRef.current = memoriesRef.current.map(m => (m.id === id ? { ...m, ...updates } : m));
      onUpdateMemory(id, updates);
      showActionToast(`✓ Память обновлена`);
    },
    onDeleteMemory: (id) => {
      memoriesRef.current = memoriesRef.current.filter(m => m.id !== id);
      onDeleteMemory(id);
    },
    onSetTheme: (theme) => {
      onSetTheme(theme);
      showActionToast(`✓ Тема изменена`);
    },
    onStartFocus: (minutes, title) => {
      onStartFocus(minutes, title);
      showActionToast(`✓ Запущен таймер фокуса (${minutes} мин)`);
    },
    onSwitchVoice: (voice) => {
      switchVoiceLive(voice);
    },
    onSendChatMessage: (text, title) => {
      const currentSessions = sessionsRef.current || [];
      const targetSession =
        currentSessions.find(s => s.id === activeSessionIdRef.current) || currentSessions[0];
      const existingMessages = targetSession?.messages || [];
      const content = title ? `**${title}**\n\n${text}` : text;
      const newMsg: ChatMessage = {
        id: `msg-${crypto.randomUUID()}`,
        role: 'model',
        content,
        timestamp: Date.now()
      };
      const updatedMessages = [...existingMessages, newMsg];
      if (targetSession) {
        sessionsRef.current = currentSessions.map(s =>
          s.id === targetSession.id ? { ...s, messages: updatedMessages } : s
        );
      }
      if (onUpdateMessagesRef.current) {
        onUpdateMessagesRef.current(updatedMessages, {
          persist: true,
          sessionId: targetSession?.id
        });
      }
      showActionToast(`✓ Отправлено в чат${title ? `: ${title}` : ''}`);
    },
    getCurrentTasks: () => tasksRef.current,
    getCurrentThoughts: () => thoughtsRef.current,
    getCurrentJournal: () => journalRef.current,
    getCurrentProjects: () => projectsRef.current,
    getCurrentHabits: () => habitsRef.current,
    getCurrentMemories: () => memoriesRef.current
  });

  const stopAudioPlayback = () => {
    activeSourcesRef.current.forEach(source => {
      try {
        source.stop();
      } catch (e) {
        // Ignore errors from already stopped sources
      }
    });
    activeSourcesRef.current = [];
    
    if (outputAudioCtxRef.current) {
      nextPlayTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
    
    isPlayingRef.current = false;
    setIsSpeaking(false);
  };

  const flushPendingUserTranscript = () => {
    const text = pendingUserTranscriptRef.current.trim();
    pendingUserTranscriptRef.current = '';
    if (text) {
      sessionTranscriptRef.current.push({
        id: `usr-${crypto.randomUUID()}`,
        role: 'user',
        content: text,
        timestamp: Date.now()
      });
    }
  };

  const flushPendingModelTranscript = () => {
    const mainText = pendingModelTranscriptRef.current.trim();
    const fallbackText = pendingModelFallbackTextRef.current.trim();
    const text = mainText || fallbackText;
    pendingModelTranscriptRef.current = '';
    pendingModelFallbackTextRef.current = '';
    turnHasOutputTranscriptionRef.current = false;
    if (text) {
      sessionTranscriptRef.current.push({
        id: `mod-${crypto.randomUUID()}`,
        role: 'model',
        content: text,
        timestamp: Date.now()
      });
    }
  };

  const finalizeLiveSession = () => {
    if (hasFinalizedSessionRef.current) return;
    hasFinalizedSessionRef.current = true;

    flushPendingUserTranscript();
    flushPendingModelTranscript();

    const turns = sessionTranscriptRef.current.filter(m => m.content && m.content.trim());
    if (turns.length === 0) return;

    const voiceMessages: ChatMessage[] = turns.map(m => {
      const trimmed = m.content.trim();
      const content = trimmed.startsWith('[Голос] ') ? trimmed : `[Голос] ${trimmed}`;
      return {
        id: m.id || `voice-${crypto.randomUUID()}`,
        role: m.role,
        content,
        timestamp: m.timestamp || Date.now()
      };
    });

    const currentSessions = sessionsRef.current || [];
    const targetSession =
      currentSessions.find(s => s.id === activeSessionIdRef.current) || currentSessions[0];
    const existingMessages = targetSession?.messages || [];
    const mergedMessages = [...existingMessages, ...voiceMessages];

    if (onUpdateMessagesRef.current) {
      onUpdateMessagesRef.current(mergedMessages, {
        persist: true,
        sessionId: targetSession?.id
      });
    }

    void distillConversationToMemory(
      mergedMessages,
      memoriesRef.current,
      onAddMemoryRef.current
    );
  };

  const handleClose = async () => {
    isManualCloseRef.current = true;
    finalizeLiveSession();
    if (sessionTranscriptRef.current.length > 0 && onLiveSessionEnd) {
      setStatusMessage("Сохраняю итоги диалога...");
      try {
        const summary = await generateSessionSummary(sessionTranscriptRef.current);
        onLiveSessionEnd(summary);
      } catch (e) {
        console.error("Failed to summarize session", e);
      }
    }
    stopLiveSession();
    onClose();
  };

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isConnected) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
  
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isConnected]);

  useEffect(() => {
    connectToGemini();
    return () => {
      isManualCloseRef.current = true;
      finalizeLiveSession();
      stopLiveSession();
    };
  }, []);

  const connectToGemini = async (explicitVoice?: string, isSwitch: boolean = false) => {
    const currentEpoch = ++sessionEpochRef.current;

    try {
      setIsConnecting(true);
      setError(null);
      const apiKey = getApiKey();
      if (!apiKey) throw new Error("API Key missing");

      const ai = createGenAI();

      // Audio contexts setup: 16kHz for mic capture, 24kHz for model playback
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      
      // Clean loudspeaker audio graph: gainNode connects DIRECTLY and ONLY to outputAudioCtx destination.
      // No secondary HTML5 <audio> tag or MediaStreamDestination to prevent echoing/doubling!
      if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
        outputAudioCtxRef.current = new AudioContextClass({ 
          sampleRate: 24000,
          latencyHint: 'playback'
        });
        gainNodeRef.current = outputAudioCtxRef.current.createGain();
        gainNodeRef.current.gain.value = volumeBoostRef.current;
        gainNodeRef.current.connect(outputAudioCtxRef.current.destination);
      } else {
        if (gainNodeRef.current) {
          gainNodeRef.current.gain.value = volumeBoostRef.current;
        }
      }
      if (outputAudioCtxRef.current.state === 'suspended') {
        await outputAudioCtxRef.current.resume();
      }

      if (!inputAudioCtxRef.current || inputAudioCtxRef.current.state === 'closed') {
        inputAudioCtxRef.current = new AudioContextClass({ sampleRate: 16000 });
      }
      if (inputAudioCtxRef.current.state === 'suspended') {
        await inputAudioCtxRef.current.resume();
      }

      if (!isSwitch || !streamRef.current) {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(track => track.stop());
        }

        // Standard microphone capture:
        // Automatically uses Bluetooth microphone if paired, or phone built-in microphone otherwise.
        const stream = await navigator.mediaDevices.getUserMedia({ 
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          } 
        });
        streamRef.current = stream;

        if (sourceRef.current) sourceRef.current.disconnect();
        if (processorRef.current) processorRef.current.disconnect();

        sourceRef.current = inputAudioCtxRef.current.createMediaStreamSource(stream);
        // 2048 buffer size at 16000Hz = 128ms per packet
        processorRef.current = inputAudioCtxRef.current.createScriptProcessor(2048, 1, 1);

        sourceRef.current.connect(processorRef.current);
        processorRef.current.connect(inputAudioCtxRef.current.destination);
      }

      const currentSessions = sessionsRef.current || [];
      const activeSession =
        currentSessions.find(s => s.id === activeSessionIdRef.current) || currentSessions[0] || null;

      const SYSTEM_INSTRUCTION = buildUnifiedSystemContext({
        isLive: true,
        includeRecentMessages: true,
        userName,
        tasks: tasksRef.current,
        habits: habitsRef.current,
        projects: projectsRef.current,
        memories: memoriesRef.current,
        journal: journalRef.current,
        activeSession
      });

      const rawVoice = explicitVoice || localStorage.getItem('sb_voice') || 'Aoede';
      const savedVoice = VALID_LIVE_VOICES.includes(rawVoice) ? rawVoice : 'Aoede';

      const resampleTo16k = (inputData: Float32Array, inputSampleRate: number): Float32Array => {
        if (!inputSampleRate || inputSampleRate === 16000) {
          return inputData;
        }
        const ratio = inputSampleRate / 16000;
        const targetLength = Math.round(inputData.length / ratio);
        const result = new Float32Array(targetLength);
        for (let i = 0; i < targetLength; i++) {
          const origIndex = i * ratio;
          const i1 = Math.floor(origIndex);
          const i2 = Math.min(i1 + 1, inputData.length - 1);
          const frac = origIndex - i1;
          result[i] = inputData[i1] * (1 - frac) + inputData[i2] * frac;
        }
        return result;
      };

      const sessionPromise = ai.live.connect({
        model: "gemini-3.1-flash-live-preview",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: savedVoice } },
          },
          systemInstruction: SYSTEM_INSTRUCTION,
          tools: [{ functionDeclarations: tools }],
          // Request automatic speech transcription so text stream is accurate
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            if (currentEpoch !== sessionEpochRef.current) return;
            setIsConnected(true);
            setIsConnecting(false);
            startTimeRef.current = Date.now();
            
            setTimeout(() => {
              if (Date.now() - startTimeRef.current > 4000) {
                reconnectAttemptsRef.current = 0;
              }
            }, 5000);
            
            logger.log('LiveAPI', `Connected to Gemini Live (${savedVoice})`, 'success');

            // Welcoming greeting turn with awareness of unified dialog context
            const greetingPrompt = isSwitch
              ? `Системная команда: Ты только что переключился на новый голос (${savedVoice}). Скажи ровно одну короткую, живую фразу новым голосом, подтверждая, что ты переключился и отлично звучишь.`
              : `Системная команда: Сессия голосового режима начата. Поприветствуй пользователя по имени (${userName || 'друг'}) и коротко скажи, что ты на связи и готов слушать.`;

            sessionPromise.then((session) => {
              if (currentEpoch !== sessionEpochRef.current) return;
              session.sendClientContent({ 
                turns: [{ role: 'user', parts: [{ text: greetingPrompt }] }], 
                turnComplete: true 
              });
            });

            // Audio processor callback
            processorRef.current!.onaudioprocess = (e) => {
              if (currentEpoch !== sessionEpochRef.current) return;
              const currentSession = sessionRef.current;
              if (!currentSession) return;

              // Mute speaker loopback from ScriptProcessor
              const outBuffer = e.outputBuffer.getChannelData(0);
              outBuffer.fill(0);

              const inputData = e.inputBuffer.getChannelData(0);

              // RMS calculation for UI visualizer
              let sum = 0;
              for (let i = 0; i < inputData.length; i++) {
                sum += inputData[i] * inputData[i];
              }
              const currentRms = Math.sqrt(sum / inputData.length);

              const now = Date.now();
              if (now - lastVolumeUpdateRef.current > 50) {
                setVolume(Number.isFinite(currentRms) ? currentRms : 0);
                lastVolumeUpdateRef.current = now;
              }

              // If microphone is muted in UI, do not send audio
              if (isMutedRef.current) {
                return;
              }

              // Audio stream transmission during agent speaking:
              // Let neural VAD trigger interruption when the user genuinely speaks.
              if (isPlayingRef.current && currentRms < 0.06) {
                // Soft gate: filter out low acoustic background bleed from speaker
                return;
              }

              // Resample to 16kHz if audio context runs at a different rate
              const inRate = inputAudioCtxRef.current?.sampleRate || 16000;
              const data16k = resampleTo16k(inputData, inRate);

              // Convert Float32 to Int16 PCM (16kHz)
              const pcm16 = new Int16Array(data16k.length);
              for (let i = 0; i < data16k.length; i++) {
                const s = Math.max(-1, Math.min(1, data16k[i]));
                pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
              }

              // Convert PCM buffer to base64
              const buffer = new Uint8Array(pcm16.buffer);
              let binary = '';
              const len = buffer.byteLength;
              for (let i = 0; i < len; i += 8192) {
                const slice = buffer.subarray(i, Math.min(i + 8192, len));
                // @ts-ignore
                binary += String.fromCharCode.apply(null, slice);
              }
              const base64Data = btoa(binary);

              try {
                currentSession.sendRealtimeInput({
                  audio: {
                    mimeType: 'audio/pcm;rate=16000',
                    data: base64Data
                  }
                });
              } catch (e) {
                // Ignore transient send failures
              }
            };
          },
          onmessage: async (message: LiveServerMessage) => {
            if (currentEpoch !== sessionEpochRef.current) return;

            // Interruption signal from server
            if (message.serverContent?.interrupted) {
              logger.log('LiveAPI', 'User interrupted playback', 'info');
              flushPendingModelTranscript();
              stopAudioPlayback();
            }

            // Capture user transcript from speech recognition (accumulate within turn)
            const userText = 
              message.serverContent?.inputTranscription?.text ||
              // @ts-ignore
              message.serverContent?.turnComplete?.inputAudioTranscription?.transcript ||
              // @ts-ignore
              message.serverContent?.inputAudioTranscription?.transcript;

            if (userText) {
              if (pendingModelTranscriptRef.current.trim() || pendingModelFallbackTextRef.current.trim()) {
                flushPendingModelTranscript();
              }
              pendingUserTranscriptRef.current += userText;
            }

            // Capture output speech transcription (accumulate within turn)
            const outputTranscript = message.serverContent?.outputTranscription?.text;
            if (outputTranscript) {
              if (pendingUserTranscriptRef.current.trim()) {
                flushPendingUserTranscript();
              }
              turnHasOutputTranscriptionRef.current = true;
              pendingModelTranscriptRef.current += outputTranscript;
              if (onLiveTextStream) {
                onLiveTextStream(outputTranscript);
              }
            }

            // Capture text responses from modelTurn (fallback when outputTranscription isn't emitted)
            const textParts = (message.serverContent?.modelTurn?.parts || []).filter(
              (p: any) => p?.text && !p?.thought
            );
            if (textParts.length > 0) {
              if (pendingUserTranscriptRef.current.trim()) {
                flushPendingUserTranscript();
              }
              const combinedPartText = textParts.map((p: any) => p.text).join('');
              if (combinedPartText && !turnHasOutputTranscriptionRef.current) {
                pendingModelFallbackTextRef.current += combinedPartText;
                if (onLiveTextStream && !outputTranscript) {
                  onLiveTextStream(combinedPartText);
                }
              }
            }

            // Playback incoming audio chunks from model turn
            const parts = message.serverContent?.modelTurn?.parts;
            if (parts && parts.length > 0 && !message.serverContent?.interrupted) {
              if (pendingUserTranscriptRef.current.trim()) {
                flushPendingUserTranscript();
              }
              for (const part of parts) {
                if (part.inlineData?.data) {
                  playAudioChunk(part.inlineData.data);
                }
              }
            }

            // Turn complete signal from server
            if (message.serverContent?.turnComplete) {
              flushPendingUserTranscript();
              flushPendingModelTranscript();
              if (activeSourcesRef.current.length === 0) {
                isPlayingRef.current = false;
                setIsSpeaking(false);
              }
            }

            // Tool Calls execution
            const toolCalls = message.toolCall?.functionCalls;
            if (toolCalls && toolCalls.length > 0) {
              const session = sessionRef.current || await sessionPromise;
              if (currentEpoch !== sessionEpochRef.current) return;
              const responses = [];
              
              for (const call of toolCalls) {
                logger.log('LiveTool', `Executing ${call.name}`, 'info');
                let result: Record<string, any> = { result: "Success" };
                const args = call.args as any;

                try {
                  result = await executeTool(call.name || '', args);
                } catch (e: any) {
                  logger.log('LiveTool', `Error executing tool: ${e.message}`, 'error');
                  result = { error: e.message, result: `Error: ${e.message}` };
                }
                
                responses.push({
                  id: call.id || `call_${crypto.randomUUID()}`,
                  name: call.name,
                  response: { output: result }
                });
              }
              
              try {
                session.sendToolResponse({ functionResponses: responses });
              } catch (e) {
                console.error("Failed to send tool response", e);
              }
            }
          },
          onclose: () => {
            if (currentEpoch !== sessionEpochRef.current) return;
            if (isSwitchingVoiceRef.current) {
              logger.log('LiveAPI', 'Voice switch session rotation', 'info');
              return;
            }
            setIsConnected(false);
            logger.log('LiveAPI', 'Connection closed', 'warning');
            
            if (!isManualCloseRef.current && reconnectAttemptsRef.current < 4) {
              reconnectAttemptsRef.current += 1;
              const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 6000);
              logger.log('LiveAPI', `Reconnecting in ${delay}ms... (Attempt ${reconnectAttemptsRef.current})`, 'info');
              setTimeout(() => connectToGemini(currentVoice, false), delay);
            } else if (isManualCloseRef.current) {
              // Intentionally closed
            } else {
              handleClose();
            }
          },
          onerror: (err: any) => {
            if (currentEpoch !== sessionEpochRef.current) return;
            console.error("Live API Error:", err);
            setError("Ошибка голосового соединения");
          }
        }
      });

      const session = await sessionPromise;
      if (currentEpoch !== sessionEpochRef.current || isManualCloseRef.current) {
        try { session.close(); } catch (e) {}
        return;
      }
      sessionRef.current = session;

    } catch (err: any) {
      if (currentEpoch !== sessionEpochRef.current) return;
      if (isSwitchingVoiceRef.current) return;

      logger.log('LiveAPI', `Connection failed: ${err.message}`, 'error');
      setError(err.message || "Не удалось запустить голосовой режим");
      setIsConnecting(false);
      
      if (!isManualCloseRef.current && reconnectAttemptsRef.current < 4) {
        reconnectAttemptsRef.current += 1;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 6000);
        setTimeout(() => connectToGemini(currentVoice, false), delay);
      }
    }
  };

  const playAudioChunk = (base64Audio: string) => {
    const ctx = outputAudioCtxRef.current;
    if (!ctx || ctx.state === 'closed') return;

    try {
      const binaryString = atob(base64Audio);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      
      const int16Data = new Int16Array(bytes.buffer);
      const float32Data = new Float32Array(int16Data.length);
      for (let i = 0; i < int16Data.length; i++) {
        float32Data[i] = int16Data[i] / 32768.0;
      }

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const buffer = ctx.createBuffer(1, float32Data.length, 24000);
      buffer.copyToChannel(float32Data, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      // Connect solely to gainNode (which connects to ctx.destination).
      // Never double-connect to an audio tag or media destination.
      source.connect(gainNodeRef.current || ctx.destination);

      const currentTime = ctx.currentTime;
      if (nextPlayTimeRef.current < currentTime) {
        nextPlayTimeRef.current = currentTime + 0.025; // 25ms lead-in jitter buffer
      }

      const startTime = nextPlayTimeRef.current;
      source.start(startTime);
      nextPlayTimeRef.current = startTime + buffer.duration;

      activeSourcesRef.current.push(source);
      isPlayingRef.current = true;
      setIsSpeaking(true);

      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter(s => s !== source);
        if (activeSourcesRef.current.length === 0) {
          if (outputAudioCtxRef.current && nextPlayTimeRef.current <= outputAudioCtxRef.current.currentTime + 0.04) {
            isPlayingRef.current = false;
            setIsSpeaking(false);
            nextPlayTimeRef.current = outputAudioCtxRef.current.currentTime;
          }
        }
      };
    } catch (err) {
      console.error("Audio playback decode error:", err);
    }
  };

  const stopLiveSession = () => {
    sessionEpochRef.current++;
    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch (e) {}
      sessionRef.current = null;
    }
    if (processorRef.current) {
      try { processorRef.current.disconnect(); } catch (e) {}
      processorRef.current = null;
    }
    if (sourceRef.current) {
      try { sourceRef.current.disconnect(); } catch (e) {}
      sourceRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== 'closed') {
      try { inputAudioCtxRef.current.close(); } catch (e) {}
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== 'closed') {
      try { outputAudioCtxRef.current.close(); } catch (e) {}
      outputAudioCtxRef.current = null;
    }
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'none';
      } catch (e) {}
    }
    stopAudioPlayback();
  };

  // --- MINIMIZED FLOATING WIDGET ---
  if (isMinimized) {
    return (
      <aside 
        aria-label="Голосовой помощник Серафим"
        className="fixed bottom-24 right-5 md:bottom-8 md:right-8 z-[100] flex flex-col items-end gap-2 animate-in zoom-in-90 slide-in-from-bottom-6 duration-200 select-none"
      >
        {/* Action / Tool Toast Notification */}
        {actionToast && (
          <div className="bg-black/90 backdrop-blur-xl border border-emerald-500/40 text-emerald-400 text-xs font-mono px-3.5 py-2 rounded-2xl shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-right-4">
            <CheckCircle size={14} className="shrink-0" />
            <span className="font-bold">{actionToast}</span>
          </div>
        )}

        {/* Compact Floating Capsule */}
        <div className="flex items-center gap-2 bg-black/85 backdrop-blur-2xl border border-white/15 px-3 py-2 rounded-full shadow-[0_12px_40px_rgba(0,0,0,0.7)] group hover:border-[var(--accent)]/50 transition-all">
          
          {/* Audio Pulsing Sphere */}
          <button 
            onClick={() => setIsMinimized(false)}
            title="Развернуть голосовой интерфейс"
            className="relative w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95 overflow-hidden"
          >
            {/* Status Glow */}
            <div 
              className={`absolute inset-0 rounded-full transition-all duration-300 ${
                isSpeaking 
                  ? 'bg-emerald-500/40 scale-125 blur-sm' 
                  : isConnected 
                    ? 'bg-[var(--accent)]/30 scale-110 blur-xs' 
                    : 'bg-red-500/30'
              }`}
              style={{
                transform: !isSpeaking && isConnected ? `scale(${1 + Math.min(volume * 4, 0.8)})` : undefined
              }}
            />

            {/* Inner Core */}
            <div className="relative z-10 w-8 h-8 rounded-full bg-black/90 border border-white/20 flex items-center justify-center">
              {isSpeaking ? (
                <div className="flex gap-0.5 items-end h-4">
                  {[...Array(3)].map((_, i) => (
                    <div 
                      key={i} 
                      className="w-1 bg-emerald-400 rounded-full animate-[pulse_0.6s_ease-in-out_infinite]"
                      style={{ height: '100%', animationDelay: `${i * 0.15}s` }} 
                    />
                  ))}
                </div>
              ) : isMuted ? (
                <MicOff size={15} className="text-red-400" />
              ) : (
                <Activity 
                  size={16} 
                  className={`text-[var(--accent)] transition-transform duration-75 ${volume > 0.02 ? 'scale-125 text-emerald-400' : 'opacity-80'}`} 
                />
              )}
            </div>
          </button>

          {/* Status Label & Title */}
          <div 
            onClick={() => setIsMinimized(false)} 
            className="cursor-pointer pr-1 flex flex-col justify-center"
          >
            <span className="text-[11px] font-bold text-white tracking-wide leading-none">
              Серафим
            </span>
            <span className="text-[9px] font-mono text-white/50 leading-tight mt-0.5">
              {isSpeaking ? 'Отвечает...' : isMuted ? 'Микрофон выключен' : volume > 0.02 ? 'Слышит голос...' : 'Слушает фоном'}
            </span>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-1 pl-1 border-l border-white/10">
            {/* Quick Voice / Volume Open */}
            <button
              onClick={() => {
                setIsMinimized(false);
                setShowVoicePicker(true);
              }}
              className="p-1.5 rounded-full text-white/60 hover:text-emerald-400 hover:bg-emerald-500/20 transition-colors cursor-pointer"
              title={`Голос: ${currentVoice} (нажмите для выбора)`}
            >
              <Sparkles size={14} className="text-emerald-400" />
            </button>

            {/* Mute/Unmute */}
            <button
              onClick={() => setIsMuted(!isMuted)}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                isMuted 
                  ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' 
                  : 'text-white/60 hover:text-white hover:bg-white/10'
              }`}
              title={isMuted ? 'Включить микрофон' : 'Отключить микрофон'}
            >
              {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
            </button>

            {/* Expand */}
            <button
              onClick={() => setIsMinimized(false)}
              className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Развернуть на весь экран"
            >
              <Maximize2 size={14} />
            </button>

            {/* Close */}
            <button
              onClick={handleClose}
              className="p-1.5 rounded-full text-white/60 hover:text-rose-400 hover:bg-rose-500/20 transition-colors cursor-pointer"
              title="Завершить сессию"
            >
              <X size={14} />
            </button>
          </div>

        </div>
      </aside>
    );
  }

  // --- FULL SCREEN IMMERSIVE VIEW ---
  return (
    <div className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-3xl flex flex-col items-center justify-between p-6 sm:p-10 animate-in fade-in duration-200 select-none">
      
      {/* Top Header Navigation: REAL CLICKABLE BUTTONS */}
      <header className="w-full max-w-2xl flex items-center justify-between gap-3 flex-wrap">
        {/* Left: Status Badge */}
        <div className="flex items-center gap-2.5">
          <div className={`w-3 h-3 rounded-full ${
            error ? 'bg-red-500' : isConnecting ? 'bg-amber-400 animate-spin' : 'bg-emerald-500 animate-pulse'
          }`} />
          <span className="text-xs font-mono font-bold text-white/70 uppercase tracking-widest">
            Serafim Live
          </span>
        </div>

        {/* Right: Functional Control Buttons */}
        <div className="flex items-center gap-2">
          
          {/* 1. REAL VOICE BUTTON: Click to open voice selection modal */}
          <button 
            type="button"
            onClick={() => {
              setShowVoicePicker(true);
              setShowVolumeModal(false);
            }}
            className={`px-3 py-2 rounded-2xl border text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95 ${
              showVoicePicker 
                ? 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.3)]' 
                : 'bg-white/5 hover:bg-white/10 text-white/90 border-white/15 hover:border-emerald-500/40'
            }`}
            title="Нажмите, чтобы открыть выбор голоса (7 женских, 3 мужских)"
          >
            <Sparkles size={14} className="text-emerald-400 shrink-0" />
            <span className="hidden xs:inline text-white/50 text-[11px] font-normal">Голос:</span>
            <span className="text-white font-bold">{currentVoice}</span>
            <ChevronDown size={13} className="text-white/40 shrink-0" />
          </button>

          {/* 2. REAL SOUND/VOLUME BUTTON: Click to open volume booster modal */}
          <button 
            type="button"
            onClick={() => {
              setShowVolumeModal(true);
              setShowVoicePicker(false);
            }}
            className={`px-3 py-2 rounded-2xl border text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95 ${
              showVolumeModal 
                ? 'bg-cyan-500/25 text-cyan-300 border-cyan-500/50 shadow-[0_0_15px_rgba(6,182,212,0.3)]' 
                : 'bg-white/5 hover:bg-white/10 text-white/90 border-white/15 hover:border-cyan-500/40'
            }`}
            title="Нажмите, чтобы открыть настройки звука и громкости"
          >
            {volumeBoost >= 1.8 ? (
              <Volume2 size={14} className="text-emerald-400 shrink-0" />
            ) : volumeBoost >= 1.0 ? (
              <Volume2 size={14} className="text-white/80 shrink-0" />
            ) : (
              <Volume1 size={14} className="text-white/60 shrink-0" />
            )}
            <span className="hidden xs:inline text-white/50 text-[11px] font-normal">Звук:</span>
            <span className="text-white font-bold">{Math.round(volumeBoost * 100)}%</span>
            <ChevronDown size={13} className="text-white/40 shrink-0" />
          </button>

          {/* 3. MUTE MICROPHONE BUTTON */}
          <button 
            type="button"
            onClick={() => setIsMuted(!isMuted)}
            className={`p-2.5 rounded-2xl border transition-all cursor-pointer active:scale-95 ${
              isMuted 
                ? 'bg-red-500/20 text-red-400 border-red-500/40 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                : 'bg-white/5 hover:bg-white/10 text-white/70 hover:text-white border-white/15'
            }`}
            title={isMuted ? 'Включить микрофон' : 'Отключить микрофон'}
          >
            {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
          </button>

          {/* 4. MINIMIZE BUTTON */}
          <button 
            type="button"
            onClick={() => setIsMinimized(true)}
            className="p-2.5 bg-white/5 hover:bg-white/10 rounded-2xl text-white/70 hover:text-white border border-white/15 transition-all cursor-pointer active:scale-95"
            title="Свернуть в фоновый режим"
          >
            <Minimize2 size={18} />
          </button>

          {/* 5. CLOSE BUTTON */}
          <button 
            type="button"
            onClick={handleClose}
            className="p-2.5 bg-white/5 hover:bg-red-500/20 hover:text-red-400 rounded-2xl text-white/70 border border-white/15 transition-all cursor-pointer active:scale-95"
            title="Завершить сессию"
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* ========================================================
          MAIN SCREEN CENTER:
          ONLY GORGEOUS AUDIO ANIMATION (HEARING USER / SYSTEM RESPONDING)
          NO EXTRA SETTINGS OR SLIDERS CLUTTERING THE MIDDLE!
          ======================================================== */}
      <main className="flex flex-col items-center justify-center my-auto w-full max-w-lg text-center select-none py-6">
        
        {/* Dynamic Voice & Audio Animation Core */}
        <div className="relative w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center">
          
          {/* Ambient Glowing Aura */}
          <div 
            className={`absolute inset-0 rounded-full blur-[100px] transition-all duration-300 ${
              isSpeaking 
                ? 'bg-emerald-500/40 scale-125' 
                : isMuted
                  ? 'bg-red-500/20 scale-100'
                  : volume > 0.02
                    ? 'bg-cyan-500/35'
                    : 'bg-[var(--accent)]/20'
            }`}
            style={{ 
              transform: !isSpeaking && !isMuted ? `scale(${1 + Math.min(volume * 4, 0.75)})` : undefined 
            }}
          />
          
          {/* Dynamic Audio Ripple Waves (Shows user voice being heard / recorded) */}
          {isConnected && !isSpeaking && !isMuted && volume > 0.02 && (
            <>
              <div 
                className="absolute inset-0 border border-cyan-400/40 rounded-full animate-ping" 
                style={{ animationDuration: '1.8s', opacity: Math.min(1, volume * 5) }}
              />
              <div 
                className="absolute inset-6 border border-emerald-400/30 rounded-full animate-ping" 
                style={{ animationDuration: '2.4s', animationDelay: '0.4s', opacity: Math.min(0.8, volume * 4) }}
              />
            </>
          )}

          {/* AI Responding Acoustic Rings (Shows Serafim is speaking) */}
          {isSpeaking && (
            <>
              <div 
                className="absolute -inset-4 border border-emerald-500/40 rounded-full animate-[ping_2.2s_cubic-bezier(0,0,0.2,1)_infinite]"
              />
              <div 
                className="absolute -inset-10 border border-emerald-400/20 rounded-full animate-[ping_2.8s_cubic-bezier(0,0,0.2,1)_infinite_0.6s]"
              />
            </>
          )}

          {/* Central Holographic Sphere with Responsive Waves */}
          <div className={`relative z-10 w-44 h-44 sm:w-52 sm:h-52 rounded-full bg-black/90 border flex items-center justify-center shadow-[0_0_90px_rgba(0,0,0,0.9)] overflow-hidden transition-all duration-300 ${
            isSpeaking 
              ? 'border-emerald-500/60 shadow-[0_0_50px_rgba(16,185,129,0.3)]' 
              : isMuted
                ? 'border-red-500/40 shadow-[0_0_30px_rgba(239,68,68,0.2)]'
                : volume > 0.02
                  ? 'border-cyan-400/60 shadow-[0_0_50px_rgba(6,182,212,0.3)]'
                  : 'border-white/15'
          }`}>
            
            {/* Connecting State */}
            {isConnecting ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 size={54} className="animate-spin text-emerald-400" />
                <span className="text-[10px] font-mono text-white/50 tracking-widest uppercase">Подключение...</span>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center gap-2">
                <MicOff size={52} className="text-rose-400" />
                <span className="text-[11px] font-mono text-rose-300">Ошибка связи</span>
              </div>
            ) : isSpeaking ? (
              /* Serafim Speaking Animation: 6 vibrant animated equalizer bars */
              <div className="flex gap-2 items-center h-24">
                {[...Array(6)].map((_, i) => (
                  <div 
                    key={i} 
                    className="w-2.5 bg-gradient-to-t from-emerald-500 to-teal-300 rounded-full animate-[pulse_0.65s_ease-in-out_infinite] shadow-[0_0_12px_rgba(16,185,129,0.6)]"
                    style={{ 
                      height: `${35 + (i % 3) * 28}%`, 
                      animationDelay: `${i * 0.12}s` 
                    }} 
                  />
                ))}
              </div>
            ) : isMuted ? (
              <div className="flex flex-col items-center gap-2">
                <MicOff size={48} className="text-rose-400/80" />
                <span className="text-[10px] font-mono text-rose-400/70 uppercase">Микрофон выкл</span>
              </div>
            ) : volume > 0.02 ? (
              /* User Speaking / Listening Animation: Responsive Soundwave Bars that jump with user voice */
              <div className="flex gap-1.5 items-center h-24">
                {[...Array(7)].map((_, i) => {
                  const factor = Math.sin((i / 6) * Math.PI) * 1.5 + 0.5;
                  const dynamicH = Math.max(15, Math.min(95, volume * 350 * factor));
                  return (
                    <div 
                      key={i} 
                      className="w-2 bg-gradient-to-t from-cyan-500 to-emerald-400 rounded-full transition-all duration-75 shadow-[0_0_10px_rgba(6,182,212,0.6)]"
                      style={{ height: `${dynamicH}%` }} 
                    />
                  );
                })}
              </div>
            ) : (
              /* Idle Listening Animation: Gentle Breathing Activity */
              <div className="flex flex-col items-center justify-center gap-2">
                <Activity 
                  size={50} 
                  className="text-white/60 animate-[pulse_3s_ease-in-out_infinite]" 
                />
                <span className="text-[10px] font-mono text-white/40 tracking-wider">СЛУШАЕТ</span>
              </div>
            )}
          </div>
        </div>

        {/* Status Typography */}
        <div className="space-y-1.5 mt-6">
          <h2 className={`text-2xl sm:text-3xl font-black tracking-wider uppercase font-mono transition-colors duration-200 ${
            isSpeaking 
              ? 'text-emerald-400 drop-shadow-[0_0_20px_rgba(16,185,129,0.4)]' 
              : isMuted 
                ? 'text-red-400' 
                : volume > 0.02 
                  ? 'text-cyan-300 drop-shadow-[0_0_20px_rgba(6,182,212,0.4)]' 
                  : 'text-white'
          }`}>
            {isSpeaking 
              ? 'Серафим отвечает' 
              : isMuted 
                ? 'Микрофон отключен' 
                : volume > 0.02 
                  ? 'Слышу ваш голос...' 
                  : 'Серафим слушает'}
          </h2>

          <p className="text-white/50 font-mono text-xs sm:text-sm max-w-sm mx-auto leading-relaxed">
            {actionToast ? (
              <span className="text-emerald-400 font-bold">{actionToast}</span>
            ) : statusMessage ? (
              statusMessage
            ) : isConnecting ? (
              'Установка аудиосвязи с ассистентом...'
            ) : error ? (
              error
            ) : isMuted ? (
              'Микрофон выключен. Нажмите значок микрофона вверху, чтобы продолжить.'
            ) : isSpeaking ? (
              'Серафим говорит в динамик. Вы можете перебить в любой момент.'
            ) : volume > 0.02 ? (
              'Записываю вашу речь. Сделайте паузу, чтобы получить ответ.'
            ) : (
              'Говорите свободно — звук идет через динамики вашего устройства.'
            )}
          </p>
        </div>

        {/* Sound Waveform Visualization Bar (Pure Visual Indicator) */}
        {isConnected && !isMuted && (
          <div className="flex justify-center gap-1.5 h-8 items-end opacity-80 mt-6 max-w-xs w-full">
            {[...Array(20)].map((_, i) => {
              const barFactor = Math.sin((i / 19) * Math.PI);
              const height = isSpeaking 
                ? Math.max(15, (Math.sin(Date.now() / 150 + i * 0.4) * 0.5 + 0.5) * 85)
                : volume > 0.02
                  ? Math.max(12, Math.min(100, volume * 400 * barFactor))
                  : 8;

              return (
                <div 
                  key={i}
                  className={`w-1 rounded-full transition-all duration-75 ${
                    isSpeaking 
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.5)]' 
                      : volume > 0.02
                        ? 'bg-cyan-400 shadow-[0_0_8px_rgba(6,182,212,0.5)]'
                        : 'bg-white/20'
                  }`}
                  style={{ height: `${height}%` }}
                />
              );
            })}
          </div>
        )}

      </main>

      {/* Bottom Floating Control Bar */}
      <footer className="w-full max-w-md flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => setIsMinimized(true)}
          className="px-6 py-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 hover:text-white text-xs font-mono font-bold tracking-wider uppercase transition-all flex items-center gap-2 cursor-pointer active:scale-95 shadow-lg"
        >
          <Minimize2 size={15} />
          Свернуть в фон
        </button>
      </footer>

      {/* ========================================================
          MODAL 1: VOICE SELECTION MODAL
          Opens when user clicks the Voice button in the top bar!
          ======================================================== */}
      {showVoicePicker && (
        <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div 
            className="absolute inset-0 cursor-pointer" 
            onClick={() => setShowVoicePicker(false)} 
            aria-hidden="true" 
          />
          <div className="relative w-full max-w-lg bg-[#14161a] border border-white/20 rounded-3xl p-6 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col z-10 animate-in zoom-in-95">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white font-mono uppercase tracking-wide">
                    Выбор голоса Серафима
                  </h3>
                  <p className="text-xs text-white/50 font-sans">
                    Переключение применяется мгновенно
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowVoicePicker(false)}
                className="p-2 rounded-xl text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Scrollable Content */}
            <div className="overflow-y-auto no-scrollbar py-4 space-y-5 pr-1">
              
              {/* FEMALE VOICE PRESETS (4 VARIATIONS) */}
              <div>
                <div className="flex items-center justify-between px-1 mb-2.5">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-pink-400">
                    Пресеты женского голоса
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {VOICE_PRESETS.map(p => {
                    const isSelected = currentVoice === p.voice;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          localStorage.setItem('sb_voice_preset', p.id);
                          switchVoiceLive(p.voice);
                          setShowVoicePicker(false);
                        }}
                        className={`p-3 rounded-2xl text-left transition-all cursor-pointer border ${
                          isSelected
                            ? 'bg-pink-500/15 border-pink-500/50 shadow-[0_0_15px_rgba(236,72,153,0.2)]'
                            : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white text-xs">{p.label}</span>
                          <div className={`w-2 h-2 rounded-full ${p.color}`} />
                        </div>
                        <p className="text-[11px] text-white/50 mt-1 leading-snug">
                          {p.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* FEMALE VOICES (7 VARIATIONS) */}
              <div>
                <div className="flex items-center justify-between px-1 mb-2.5">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <span>Все женские голоса (7 тембров)</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {FEMALE_VOICES.map(v => {
                    const isSelected = currentVoice === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          switchVoiceLive(v.id);
                          setShowVoicePicker(false);
                        }}
                        className={`w-full flex items-center justify-between p-3 rounded-2xl text-left transition-all cursor-pointer border ${
                          isSelected
                            ? 'bg-emerald-500/15 border-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.2)]'
                            : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                        }`}
                      >
                        <div className="flex-1 pr-2">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-white text-sm">{v.name}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-300 border border-pink-500/30 font-medium">
                              {v.badge}
                            </span>
                          </div>
                          <p className="text-xs text-white/60 mt-1 leading-snug">
                            {v.desc}
                          </p>
                        </div>
                        {isSelected ? (
                          <div className="w-7 h-7 rounded-full bg-emerald-500 flex items-center justify-center text-black shrink-0 shadow-md">
                            <Check size={16} strokeWidth={3} />
                          </div>
                        ) : (
                          <div className="w-7 h-7 rounded-full border border-white/20 flex items-center justify-center text-white/20 shrink-0">
                            <div className="w-2 h-2 rounded-full bg-white/20" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="pt-3 border-t border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => setShowVoicePicker(false)}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-mono text-xs font-bold transition-all cursor-pointer"
              >
                Закрыть
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 2: SOUND & VOLUME SETTINGS MODAL
          Opens when user clicks the Sound/Volume button in the top bar!
          ======================================================== */}
      {showVolumeModal && (
        <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div 
            className="absolute inset-0 cursor-pointer" 
            onClick={() => setShowVolumeModal(false)} 
            aria-hidden="true" 
          />
          <div className="relative w-full max-w-md bg-[#14161a] border border-white/20 rounded-3xl p-6 shadow-2xl overflow-hidden flex flex-col gap-5 z-10 animate-in zoom-in-95">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-400">
                  <SlidersHorizontal size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white font-mono uppercase tracking-wide">
                    Настройки звука
                  </h3>
                  <p className="text-xs text-white/50 font-sans">
                    Громкость внешних динамиков
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowVolumeModal(false)}
                className="p-2 rounded-xl text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Volume Status & Slider */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-white/80">Громкость речи:</span>
                <span className="text-sm font-mono font-bold text-emerald-400 px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30">
                  {Math.round(volumeBoost * 100)}% {volumeBoost > 1.0 ? '⚡ Усилено' : ''}
                </span>
              </div>

              {/* Slider */}
              <div className="flex items-center gap-3">
                <Volume1 size={18} className="text-white/40 shrink-0" />
                <input
                  type="range"
                  min="0.5"
                  max="2.5"
                  step="0.05"
                  value={volumeBoost}
                  onChange={(e) => updateVolumeBoost(parseFloat(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer h-2.5 bg-white/15 rounded-lg appearance-none"
                />
                <Volume2 size={22} className="text-emerald-400 shrink-0" />
              </div>

              {/* Quick Presets */}
              <div className="grid grid-cols-4 gap-2 pt-1">
                {[
                  { label: '100% Норма', val: 1.0 },
                  { label: '140% Громко', val: 1.4 },
                  { label: '180% Турбо', val: 1.8 },
                  { label: '250% МАКС', val: 2.5 },
                ].map(preset => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => updateVolumeBoost(preset.val)}
                    className={`py-2 px-1 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer text-center border ${
                      Math.abs(volumeBoost - preset.val) < 0.05
                        ? 'bg-emerald-500 text-black border-emerald-400 shadow-md font-extrabold'
                        : 'bg-white/5 text-white/70 border-white/10 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Explanation Note */}
            <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-white/60 space-y-1.5 leading-relaxed font-sans">
              <div className="font-bold text-white/80 font-mono text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                <span>🔊 Аудио-маршрутизация:</span>
              </div>
              <p>
                Звук воспроизводится напрямую через обычные медиа-динамики устройства (STREAM_MUSIC).
              </p>
              <p>
                При подключении Bluetooth-наушников или гарнитуры звук и микрофон автоматически идут через них.
              </p>
            </div>

            {/* Modal Footer */}
            <div className="pt-2 border-t border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => setShowVolumeModal(false)}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono text-xs font-bold transition-all cursor-pointer shadow-lg"
              >
                Готово
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

export default LiveAudioAgent;
