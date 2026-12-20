import React, { useState, useEffect, useRef } from 'react';
import {
  ChatMessage,
  Task,
  Thought,
  JournalEntry,
  Project,
  Habit,
  ChatSession,
  ChatCategory,
  ThemeKey,
  Memory
} from '../types';
import {
  createMentorChat,
  generateToolFollowUpResponse,
  getApiKey,
  isFatalClientError,
  parseGeminiErrorMessage,
  refineTextFragment,
  VOICE_PRESETS
} from '../services/geminiService';
import { buildContextAwarePrompt, distillConversationToMemory, formatMessageWithQuote } from '../services/contextBuilder';
import { executeUnifiedTool } from '../services/aiToolsRegistry';
import { dbService } from '../services/dbService';
import { logger, SystemLog } from '../services/logger';
import {
  Loader2,
  ArrowUp,
  Mic,
  MicOff,
  Terminal,
  Volume2,
  VolumeX,
  Sparkles,
  X,
  Menu,
  Cpu,
  Paperclip,
  SlidersHorizontal,
  Wand2,
  Settings2,
  AudioLines,
  History,
  Check,
  Camera,
  RefreshCw,
  Copy,
  Quote,
  Minimize2,
  Maximize2,
  Pencil,
  RotateCcw,
  Keyboard
} from 'lucide-react';

import { useChatAudio } from '../hooks/useChatAudio';

interface MentorshipProps {
  tasks: Task[];
  thoughts: Thought[];
  journal: JournalEntry[];
  projects: Project[];
  habits: Habit[];
  memories: Memory[];
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onUpdateMessages: (
    messages: ChatMessage[],
    options?: { persist?: boolean; sessionId?: string }
  ) => void;
  onNewSession: (title: string, category: ChatCategory) => void;
  onDeleteSession: (id: string) => void;
  onAddTask: (task: Task) => void;
  onUpdateTask: (id: string, updates: Partial<Task>) => void;
  onDeleteTask: (id: string) => void;
  onAddThought: (thought: Thought) => void;
  onUpdateThought: (id: string, updates: Partial<Thought>) => void;
  onDeleteThought: (id: string) => void;
  onAddProject: (project: Project) => void;
  onUpdateProject: (id: string, updates: Partial<Project>) => void;
  onDeleteProject?: (id: string) => void;
  onAddHabit: (habit: Habit) => void;
  onToggleHabit?: (id: string, date: string) => void;
  onDeleteHabit?: (id: string) => void;
  onAddMemory: (memory: Memory) => void;
  onUpdateMemory: (id: string, updates: Partial<Memory>) => void;
  onDeleteMemory: (id: string) => void;
  onAddJournal: (entry: Partial<JournalEntry>) => void;
  onSetTheme: (theme: ThemeKey) => void;
  onStartFocus: (minutes: number, title?: string) => void;
  hasAiKey: boolean;
  onConnectAI: () => void;
  userName: string;
  voiceTrigger?: number;
  session: any;
  onNavigate?: (view: any) => void;
  onStartLiveAudio: () => void;
  onOpenHistory: () => void;
}

const FEMALE_VOICES = [
  { id: 'Aoede', label: 'Aoede (Естественный и мягкий)', color: 'bg-teal-400' },
  { id: 'Kore', label: 'Kore (Спокойный и бархатный)', color: 'bg-rose-400' },
  { id: 'Zephyr', label: 'Zephyr (Нежный и воздушный)', color: 'bg-pink-400' },
  { id: 'Autonoe', label: 'Autonoe (Яркий и эмоциональный)', color: 'bg-amber-400' },
  { id: 'Callirrhoe', label: 'Callirrhoe (Чувственный и томный)', color: 'bg-fuchsia-500' },
  { id: 'Erinome', label: 'Erinome (Чёткий и утончённый)', color: 'bg-indigo-400' },
  { id: 'Laomedeia', label: 'Laomedeia (Звонкий и игривый)', color: 'bg-cyan-400' }
];

const Mentorship: React.FC<MentorshipProps> = ({
  tasks,
  thoughts,
  journal,
  projects,
  habits,
  memories,
  sessions,
  activeSessionId,
  onUpdateMessages,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  onAddThought,
  onUpdateThought,
  onDeleteThought,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onAddHabit,
  onToggleHabit,
  onDeleteHabit,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onAddJournal,
  onSetTheme,
  onStartFocus,
  userName,
  voiceTrigger,
  onStartLiveAudio,
  onOpenHistory
}) => {
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isStreamingText, setIsStreamingText] = useState(false);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isProcessingTool, setIsProcessingTool] = useState(false);
  const safetyTimeoutRef = useRef<any>(null);

  const updateTokenUsage = (newTokens: number) => {
    const current = parseInt(localStorage.getItem('sb_total_tokens') || '0');
    const val = current + newTokens;
    localStorage.setItem('sb_total_tokens', val.toString());
    window.dispatchEvent(new CustomEvent('tokens_updated', { detail: val }));
  };

  const {
    isRecording,
    isProcessingAudio,
    isSynthesizing,
    isPlaying,
    playingMessageId,
    selectedPreset,
    applyVoicePreset,
    selectedVoice,
    setSelectedVoice,
    autoVoice,
    setAutoVoice,
    applyASMR,
    unlockAudioContext,
    stopAudio,
    playGeminiAudio,
    startRecording,
    stopRecording,
    toggleRecording
  } = useChatAudio();

  const [showVoiceSettings, setShowVoiceSettings] = useState(false);

  // Camera State
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStartingCamera, setIsStartingCamera] = useState(false);

  // Terminal State
  const [showTerminal, setShowTerminal] = useState(false);
  const [systemLogs, setSystemLogs] = useState<SystemLog[]>([]);

  // Selection Toolbar, Quote Context, In-Place Refine & Undo State
  const [activeQuote, setActiveQuote] = useState<{
    text: string;
    messageId?: string;
    sender?: 'user' | 'model';
    startOffset?: number;
    endOffset?: number;
  } | null>(null);
  const [selectionToolbar, setSelectionToolbar] = useState<{
    text: string;
    messageId: string;
    sender: 'user' | 'model';
    startOffset?: number;
    endOffset?: number;
    rect: { top: number; left: number; bottom: number; width: number };
    mode: 'actions' | 'ai-prompt' | 'manual-edit';
  } | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [copiedSelection, setCopiedSelection] = useState(false);
  const [aiEditInstruction, setAiEditInstruction] = useState('');
  const [manualEditDraft, setManualEditDraft] = useState('');
  const [refiningState, setRefiningState] = useState<{
    messageId: string;
    text: string;
    startOffset?: number;
    endOffset?: number;
  } | null>(null);
  const [undoEdits, setUndoEdits] = useState<Record<string, { previousContent: string }>>({});
  const [flashMessageId, setFlashMessageId] = useState<string | null>(null);

  const chatSessionRef = useRef<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const terminalEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const holdTimerRef = useRef<any>(null);
  const isHoldingRef = useRef(false);
  const wasHoldingRef = useRef(false);
  const lastDistilledCountRef = useRef<Record<string, number>>({});
  const messageRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const messageTextRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const undoTimeoutsRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const copyFeedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];
  const getStoredModel = () => (localStorage.getItem('sb_gemini_model') || 'flash') as 'flash' | 'pro';

  // --- LOGGING ---
  useEffect(() => {
    setSystemLogs(logger.getLogs());
    return logger.subscribe((logs) => {
      setSystemLogs([...logs]);
      if (showTerminal) {
        setTimeout(() => terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
      }
    });
  }, [showTerminal]);

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    if (messagesEndRef.current) {
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior });
      });
    }
  };

  useEffect(() => {
    scrollToBottom('auto');
    chatSessionRef.current = null;
    stopAudio();
    setSelectionToolbar(null);
    setActiveQuote(null);
  }, [activeSessionId, stopAudio]);

  useEffect(() => {
    scrollToBottom('smooth');
  }, [(activeSession?.messages || []).length, isThinking, isProcessingTool]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileViewport(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    return () => {
      Object.values(undoTimeoutsRef.current).forEach(clearTimeout);
      if (copyFeedbackTimeoutRef.current) clearTimeout(copyFeedbackTimeoutRef.current);
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
    };
  }, []);

  const selectionToolbarRef = useRef(selectionToolbar);
  selectionToolbarRef.current = selectionToolbar;
  const refiningStateRef = useRef(refiningState);
  refiningStateRef.current = refiningState;
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;

  const evaluateTextSelection = () => {
    const currentToolbar = selectionToolbarRef.current;
    if (refiningStateRef.current) return;
    if (currentToolbar && currentToolbar.mode !== 'actions') return;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      if (currentToolbar && currentToolbar.mode === 'actions') {
        setSelectionToolbar(null);
      }
      return;
    }

    const rawText = sel.toString();
    const trimmedText = rawText.trim();
    if (trimmedText.length < 3) {
      if (currentToolbar && currentToolbar.mode === 'actions') {
        setSelectionToolbar(null);
      }
      return;
    }

    const range = sel.getRangeAt(0);
    const findMsgContainer = (node: Node | null): HTMLElement | null => {
      let curr: Node | null = node;
      while (curr) {
        if (curr instanceof HTMLElement && curr.dataset?.msgTextId) {
          return curr;
        }
        curr = curr.parentNode;
      }
      return null;
    };

    const startContainerEl = findMsgContainer(range.startContainer);
    const endContainerEl = findMsgContainer(range.endContainer);

    if (!startContainerEl || !endContainerEl || startContainerEl !== endContainerEl) {
      if (currentToolbar && currentToolbar.mode === 'actions') {
        setSelectionToolbar(null);
      }
      return;
    }

    const msgId = startContainerEl.dataset.msgTextId;
    const sender = (startContainerEl.dataset.msgRole as 'user' | 'model') || 'model';
    if (!msgId) return;

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;

    let startOffset: number | undefined;
    let endOffset: number | undefined;
    try {
      const preRange = document.createRange();
      preRange.selectNodeContents(startContainerEl);
      preRange.setEnd(range.startContainer, range.startOffset);
      const preLength = preRange.toString().length;
      const leadingSpaces = rawText.length - rawText.trimStart().length;
      const trailingSpaces = rawText.length - rawText.trimEnd().length;
      const candidateStart = preLength + leadingSpaces;
      const candidateEnd = preLength + rawText.length - trailingSpaces;
      const targetMsg = (activeSessionRef.current?.messages || []).find(m => m.id === msgId);
      if (targetMsg && targetMsg.content.slice(candidateStart, candidateEnd) === trimmedText) {
        startOffset = candidateStart;
        endOffset = candidateEnd;
      }
    } catch {
      // Fallback to substring search if range calculation fails
    }

    setCopiedSelection(false);
    setSelectionToolbar({
      text: trimmedText,
      messageId: msgId,
      sender,
      startOffset,
      endOffset,
      rect: {
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        width: rect.width
      },
      mode: 'actions'
    });
  };

  useEffect(() => {
    let selectionTimer: ReturnType<typeof setTimeout> | null = null;

    const handleSelectionChange = () => {
      if (selectionTimer) clearTimeout(selectionTimer);
      selectionTimer = setTimeout(() => {
        evaluateTextSelection();
      }, 90);
    };

    const handlePointerUp = (e: Event) => {
      const target = e.target as Node | null;
      if (target && toolbarRef.current?.contains(target)) {
        return;
      }
      setTimeout(() => {
        evaluateTextSelection();
      }, 15);
    };

    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const currentToolbar = selectionToolbarRef.current;
      if (!currentToolbar || currentToolbar.mode === 'actions') return;
      const target = e.target as Node | null;
      if (target && toolbarRef.current && !toolbarRef.current.contains(target)) {
        setSelectionToolbar(null);
      }
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('mouseup', handlePointerUp);
    document.addEventListener('touchend', handlePointerUp);
    document.addEventListener('mousedown', handlePointerDownOutside);

    return () => {
      if (selectionTimer) clearTimeout(selectionTimer);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('mouseup', handlePointerUp);
      document.removeEventListener('touchend', handlePointerUp);
      document.removeEventListener('mousedown', handlePointerDownOutside);
    };
  }, []);

  const handleScrollToQuotedMessage = (messageId?: string) => {
    if (!messageId) return;
    const targetEl = messageRowRefs.current[messageId];
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashMessageId(messageId);
    if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
    flashTimeoutRef.current = setTimeout(() => setFlashMessageId(null), 1600);
  };

  const applyMessageFragmentReplacement = (
    messageId: string,
    targetText: string,
    replacementText: string,
    startOffset?: number,
    endOffset?: number
  ) => {
    const targetSessionId = activeSession?.id || activeSessionId || undefined;
    const currentMessages = activeSession?.messages || [];
    const targetMsg = currentMessages.find(m => m.id === messageId);
    if (!targetMsg || !targetMsg.content) return;

    const previousContent = targetMsg.content;
    let nextContent = previousContent;

    if (
      startOffset !== undefined &&
      endOffset !== undefined &&
      previousContent.slice(startOffset, endOffset) === targetText
    ) {
      nextContent =
        previousContent.slice(0, startOffset) +
        replacementText +
        previousContent.slice(endOffset);
    } else if (previousContent.includes(targetText)) {
      nextContent = previousContent.replace(targetText, replacementText);
    } else {
      return;
    }

    if (nextContent === previousContent) return;

    // Save Undo state for 10 seconds
    if (undoTimeoutsRef.current[messageId]) {
      clearTimeout(undoTimeoutsRef.current[messageId]);
    }
    setUndoEdits(prev => ({
      ...prev,
      [messageId]: { previousContent }
    }));
    undoTimeoutsRef.current[messageId] = setTimeout(() => {
      setUndoEdits(prev => {
        const copy = { ...prev };
        delete copy[messageId];
        return copy;
      });
      delete undoTimeoutsRef.current[messageId];
    }, 10000);

    const updatedMessages = currentMessages.map(m =>
      m.id === messageId ? { ...m, content: nextContent } : m
    );
    onUpdateMessages(updatedMessages, { persist: false, sessionId: targetSessionId });

    if (targetSessionId) {
      void dbService.updateMessageText(targetSessionId, messageId, nextContent);
    }

    if (activeQuote?.messageId === messageId && activeQuote.text === targetText) {
      setActiveQuote(prev =>
        prev
          ? {
              ...prev,
              text: replacementText,
              endOffset:
                prev.startOffset !== undefined
                  ? prev.startOffset + replacementText.length
                  : undefined
            }
          : null
      );
    }
  };

  const handleUndoEdit = (messageId: string) => {
    const undoEntry = undoEdits[messageId];
    if (!undoEntry) return;

    if (undoTimeoutsRef.current[messageId]) {
      clearTimeout(undoTimeoutsRef.current[messageId]);
      delete undoTimeoutsRef.current[messageId];
    }

    const targetSessionId = activeSession?.id || activeSessionId || undefined;
    const currentMessages = activeSession?.messages || [];
    const updatedMessages = currentMessages.map(m =>
      m.id === messageId ? { ...m, content: undoEntry.previousContent } : m
    );
    onUpdateMessages(updatedMessages, { persist: false, sessionId: targetSessionId });

    if (targetSessionId) {
      void dbService.updateMessageText(targetSessionId, messageId, undoEntry.previousContent);
    }

    setUndoEdits(prev => {
      const copy = { ...prev };
      delete copy[messageId];
      return copy;
    });
  };

  const handleCopySelection = async () => {
    if (!selectionToolbar) return;
    try {
      await navigator.clipboard.writeText(selectionToolbar.text);
    } catch {
      const temp = document.createElement('textarea');
      temp.value = selectionToolbar.text;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      try {
        document.execCommand('copy');
      } catch {}
      document.body.removeChild(temp);
    }
    setCopiedSelection(true);
    if (copyFeedbackTimeoutRef.current) clearTimeout(copyFeedbackTimeoutRef.current);
    copyFeedbackTimeoutRef.current = setTimeout(() => {
      setCopiedSelection(false);
    }, 1500);
  };

  const handleQuoteSelection = () => {
    if (!selectionToolbar) return;
    setActiveQuote({
      text: selectionToolbar.text.slice(0, 1000),
      messageId: selectionToolbar.messageId,
      sender: selectionToolbar.sender,
      startOffset: selectionToolbar.startOffset,
      endOffset: selectionToolbar.endOffset
    });
    setSelectionToolbar(null);
    window.getSelection()?.removeAllRanges();
    setTimeout(() => textareaRef.current?.focus(), 20);
  };

  const handleRefineSelection = async (
    mode: 'shorter' | 'longer' | 'custom',
    customInstruction?: string
  ) => {
    if (!selectionToolbar || refiningState) return;
    const target = selectionToolbar;
    const targetMsg = (activeSession?.messages || []).find(m => m.id === target.messageId);
    if (!targetMsg) return;

    setSelectionToolbar(null);
    window.getSelection()?.removeAllRanges();
    setRefiningState({
      messageId: target.messageId,
      text: target.text,
      startOffset: target.startOffset,
      endOffset: target.endOffset
    });

    try {
      const refined = await refineTextFragment(
        targetMsg.content,
        target.text,
        mode,
        customInstruction
      );
      if (refined && refined.trim()) {
        applyMessageFragmentReplacement(
          target.messageId,
          target.text,
          refined.trim(),
          target.startOffset,
          target.endOffset
        );
      }
    } catch (err: any) {
      logger.log('System', `Refine fragment error: ${parseGeminiErrorMessage(err)}`, 'error');
    } finally {
      setRefiningState(null);
      setAiEditInstruction('');
    }
  };

  const handleSaveManualEdit = () => {
    if (!selectionToolbar) return;
    const trimmed = manualEditDraft.trim();
    if (!trimmed) return;
    applyMessageFragmentReplacement(
      selectionToolbar.messageId,
      selectionToolbar.text,
      trimmed,
      selectionToolbar.startOffset,
      selectionToolbar.endOffset
    );
    setSelectionToolbar(null);
    window.getSelection()?.removeAllRanges();
  };

  const renderMessageContentWithHighlight = (msg: ChatMessage) => {
    const content = msg.content || '';
    if (!content) return null;

    let highlight: {
      text: string;
      startOffset?: number;
      endOffset?: number;
      isPulse: boolean;
    } | null = null;

    if (refiningState && refiningState.messageId === msg.id) {
      highlight = {
        text: refiningState.text,
        startOffset: refiningState.startOffset,
        endOffset: refiningState.endOffset,
        isPulse: true
      };
    } else if (
      selectionToolbar &&
      selectionToolbar.messageId === msg.id &&
      selectionToolbar.mode !== 'actions'
    ) {
      highlight = {
        text: selectionToolbar.text,
        startOffset: selectionToolbar.startOffset,
        endOffset: selectionToolbar.endOffset,
        isPulse: false
      };
    } else if (activeQuote && activeQuote.messageId === msg.id) {
      highlight = {
        text: activeQuote.text,
        startOffset: activeQuote.startOffset,
        endOffset: activeQuote.endOffset,
        isPulse: false
      };
    }

    if (!highlight || !highlight.text) {
      return content;
    }

    let matchStart = -1;
    let matchEnd = -1;

    if (
      highlight.startOffset !== undefined &&
      highlight.endOffset !== undefined &&
      content.slice(highlight.startOffset, highlight.endOffset) === highlight.text
    ) {
      matchStart = highlight.startOffset;
      matchEnd = highlight.endOffset;
    } else {
      const idx = content.indexOf(highlight.text);
      if (idx !== -1) {
        matchStart = idx;
        matchEnd = idx + highlight.text.length;
      }
    }

    if (matchStart === -1 || matchEnd <= matchStart) {
      return content;
    }

    const before = content.slice(0, matchStart);
    const matched = content.slice(matchStart, matchEnd);
    const after = content.slice(matchEnd);

    const markClasses =
      msg.role === 'user'
        ? highlight.isPulse
          ? 'bg-black/40 text-[var(--text-on-accent)] rounded px-0.5 py-0.5 ring-1 ring-white/60 animate-pulse'
          : 'bg-black/25 text-[var(--text-on-accent)] rounded px-0.5 py-0.5 ring-1 ring-white/40 transition-colors'
        : highlight.isPulse
        ? 'bg-[var(--accent)]/40 text-[var(--text-main)] rounded px-0.5 py-0.5 ring-1 ring-[var(--accent)] animate-pulse'
        : 'bg-[var(--accent)]/25 text-[var(--text-main)] rounded px-0.5 py-0.5 ring-1 ring-[var(--accent)]/50 transition-colors';

    return (
      <>
        {before}
        <mark className={markClasses}>{matched}</mark>
        {after}
      </>
    );
  };

  const compressImageDataUrl = (dataUrl: string, maxDim = 1280, quality = 0.84): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && dataUrl.length < 600_000) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  };

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const startCameraStream = async (facing: 'environment' | 'user') => {
    stopCameraStream();
    setCameraError(null);
    setIsStartingCamera(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        cameraStreamRef.current = fallbackStream;
        if (videoRef.current) {
          videoRef.current.srcObject = fallbackStream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: any) {
        setCameraError(
          err?.name === 'NotAllowedError'
            ? 'Нет доступа к камере. Разрешите доступ в настройках браузера или выберите фото вручную.'
            : 'Не удалось запустить камеру внутри приложения. Используйте системную камеру или галерею.'
        );
      }
    } finally {
      setIsStartingCamera(false);
    }
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  const openCamera = () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraInputRef.current?.click();
      return;
    }
    setCapturedPhoto(null);
    setCameraError(null);
    setShowCameraModal(true);
    void startCameraStream(cameraFacing);
  };

  const closeCamera = () => {
    stopCameraStream();
    setShowCameraModal(false);
    setCapturedPhoto(null);
    setCameraError(null);
  };

  const toggleCameraFacing = () => {
    const nextFacing = cameraFacing === 'environment' ? 'user' : 'environment';
    setCameraFacing(nextFacing);
    if (!capturedPhoto) {
      void startCameraStream(nextFacing);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (cameraFacing === 'user') {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setCapturedPhoto(dataUrl);
    stopCameraStream();
  };

  const handleRetakePhoto = () => {
    setCapturedPhoto(null);
    void startCameraStream(cameraFacing);
  };

  const handleAttachCapturedPhoto = () => {
    if (!capturedPhoto) return;
    setAttachedImage(capturedPhoto);
    closeCamera();
    textareaRef.current?.focus();
  };

  const handleSendCapturedPhoto = () => {
    if (!capturedPhoto) return;
    const photo = capturedPhoto;
    closeCamera();
    void handleSend(input, photo);
  };

  const handleImageAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const raw = ev.target?.result as string;
        if (raw) {
          const compressed = await compressImageDataUrl(raw);
          setAttachedImage(compressed);
        }
      };
      reader.readAsDataURL(file);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleInputFocus = () => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 300);
  };

  const handleSend = async (manualText?: string, manualImage?: string) => {
    if (isThinking) return;

    const cleanInput = (manualText !== undefined ? manualText : input).trim();
    const imageToSend = manualImage !== undefined ? manualImage : attachedImage;

    if (!cleanInput && !imageToSend) return;

    const targetSessionId = activeSession?.id || activeSessionId || undefined;
    const currentHistory = (activeSession?.messages || []).filter(
      m => m && (m.content?.trim() || m.image)
    );

    const quoteToSend = activeQuote
      ? {
          text: activeQuote.text.slice(0, 1000),
          ...(activeQuote.messageId ? { messageId: activeQuote.messageId } : {}),
          ...(activeQuote.sender ? { sender: activeQuote.sender } : {})
        }
      : undefined;

    const userMsg: ChatMessage = {
      id: `user-${crypto.randomUUID()}`,
      role: 'user',
      content: cleanInput,
      ...(imageToSend ? { image: imageToSend } : {}),
      ...(quoteToSend ? { quoteContext: quoteToSend } : {}),
      timestamp: Date.now()
    };

    const newHistory = [...currentHistory, userMsg];

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        logger.log('System', 'No API Key', 'error');
        const noKeyMsg: ChatMessage = {
          id: `err-${crypto.randomUUID()}`,
          role: 'model',
          content: '⚠️ API-ключ Gemini не найден. Пожалуйста, откройте профиль / настройки и проверьте подключение.',
          timestamp: Date.now()
        };
        onUpdateMessages([...newHistory, noKeyMsg], { persist: true, sessionId: targetSessionId });
        return;
      }

      stopAudio();
      unlockAudioContext();

      // Persist user message immediately
      onUpdateMessages(newHistory, { persist: true, sessionId: targetSessionId });

      setInput('');
      if (textareaRef.current) {
        textareaRef.current.style.height = '24px';
      }
      setAttachedImage(null);
      setActiveQuote(null);
      setSelectionToolbar(null);
      setIsThinking(true);
      setIsStreamingText(false);

      if (safetyTimeoutRef.current) clearTimeout(safetyTimeoutRef.current);
      safetyTimeoutRef.current = setTimeout(() => {
        setIsThinking(false);
        setIsStreamingText(false);
        setIsProcessingTool(false);
        logger.log('System', 'Request timed out (90s)', 'error');
      }, 90000);

      const lowerClean = cleanInput.toLowerCase();
      const isVerbatimOrLongBook =
        cleanInput.length > 600 ||
        lowerClean.includes('перешли') ||
        lowerClean.includes('повтори') ||
        lowerClean.includes('продублируй') ||
        lowerClean.includes('верни текст') ||
        lowerClean.includes('просто скинь');

      const messageWithQuote = formatMessageWithQuote(cleanInput, quoteToSend);
      const baseExpandedInput = cleanInput
        ? await buildContextAwarePrompt(cleanInput, {
            userName,
            memories,
            notes: thoughts,
            journal
          })
        : '';
      const expandedInput = quoteToSend
        ? baseExpandedInput.includes(`\nСообщение пользователя: ${cleanInput}`)
          ? baseExpandedInput.replace(
              `\nСообщение пользователя: ${cleanInput}`,
              `\nСообщение пользователя: ${messageWithQuote}`
            )
          : formatMessageWithQuote(baseExpandedInput || cleanInput, quoteToSend)
        : baseExpandedInput;

      let contents: any = expandedInput || 'Проанализируй изображение';

      if (userMsg.image) {
        const mimeMatch = userMsg.image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        const base64Data = userMsg.image.includes(',') ? userMsg.image.split(',')[1] : userMsg.image;
        contents = [
          { text: expandedInput || 'Проанализируй изображение' },
          { inlineData: { data: base64Data, mimeType } }
        ];
      }

      const modelMsgId = `model-${crypto.randomUUID()}`;
      let fullResponseText = '';
      let functionCalls: any[] = [];
      let groundingChunks: any[] = [];
      let sessionTokens = 0;

      const maxAttempts = 2;
      let lastStreamError: any = null;
      let streamCompleted = false;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const modelToUse = attempt >= 2 ? 'flash-fallback' : getStoredModel();
          // Static systemInstruction prefix + sanitized history + dynamic context in user message tail
          chatSessionRef.current = createMentorChat(
            {
              history: currentHistory,
              userName,
              tasks,
              habits,
              projects,
              memories,
              journal
            },
            modelToUse,
            { disableTools: isVerbatimOrLongBook }
          );

          const responseStream = await chatSessionRef.current.sendMessageStream({ message: contents });

          for await (const chunk of responseStream) {
            const chunkText = chunk.text;
            if (chunkText) {
              fullResponseText += chunkText;
              setIsStreamingText(true);
              const updatedMsg: ChatMessage = {
                id: modelMsgId,
                role: 'model',
                content: fullResponseText,
                timestamp: Date.now()
              };
              // Update UI smoothly without hammering Firestore on every token
              onUpdateMessages([...newHistory, updatedMsg], {
                persist: false,
                sessionId: targetSessionId
              });
            }
            if (chunk.functionCalls && chunk.functionCalls.length > 0) {
              for (const fc of chunk.functionCalls) {
                const isDup = functionCalls.some(
                  existing =>
                    (fc.id && existing.id === fc.id) ||
                    (existing.name === fc.name && JSON.stringify(existing.args) === JSON.stringify(fc.args))
                );
                if (!isDup) {
                  functionCalls.push(fc);
                }
              }
            }
            const chunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
            if (chunks && chunks.length > 0) {
              groundingChunks = chunks;
            }
            if (chunk.usageMetadata && chunk.usageMetadata.totalTokenCount) {
              sessionTokens = chunk.usageMetadata.totalTokenCount;
            }
          }

          streamCompleted = true;
          break;
        } catch (streamErr: any) {
          lastStreamError = streamErr;
          chatSessionRef.current = null;

          if (fullResponseText.trim().length > 40) {
            streamCompleted = true;
            break;
          }

          fullResponseText = '';
          functionCalls = [];
          setIsStreamingText(false);
          if (attempt < maxAttempts && !isFatalClientError(streamErr)) {
            logger.log(
              'System',
              `Повторное подключение на резервной модели (попытка ${attempt + 1}/${maxAttempts})...`,
              'warning'
            );
            await new Promise(r => setTimeout(r, 400));
          } else {
            throw streamErr;
          }
        }
      }

      if (!streamCompleted) {
        throw lastStreamError || new Error('Не удалось получить ответ от модели.');
      }

      if (sessionTokens > 0) {
        updateTokenUsage(sessionTokens);
      }

      // Extract Google Search grounding metadata
      if (groundingChunks && groundingChunks.length > 0) {
        const links = groundingChunks.map((c: any) => c.web?.uri || c.web?.title).filter(Boolean);
        if (links.length > 0) {
          fullResponseText += '\n\n**Источники:**\n' + links.map((l: string) => `- [${l}](${l})`).join('\n');
          const updatedMsg: ChatMessage = {
            id: modelMsgId,
            role: 'model',
            content: fullResponseText,
            timestamp: Date.now()
          };
          onUpdateMessages([...newHistory, updatedMsg], {
            persist: false,
            sessionId: targetSessionId
          });
        }
      }

      const toolSummaries: string[] = [];
      const executedTools: {
        name: string;
        args: any;
        result: { success: boolean; message: string; data?: any };
      }[] = [];

      if (functionCalls.length > 0) {
        setIsProcessingTool(true);
        let workingTasks = [...tasks];
        let workingThoughts = [...thoughts];
        const workingJournal = [...journal];
        let workingProjects = [...projects];
        let workingMemories = [...memories];

        let pendingCalls = [...functionCalls];
        let toolRound = 0;
        const MAX_TOOL_ROUNDS = 5;
        let toolFollowUpText = '';

        while (pendingCalls.length > 0 && toolRound < MAX_TOOL_ROUNDS) {
          toolRound += 1;
          const functionResponses: any[] = [];

          for (const fc of pendingCalls) {
            const args = fc.args as any;
            const isReadOnlyQuery =
              fc.name === 'query_workspace' || fc.name === 'search_knowledge_base';

            try {
              const result = await executeUnifiedTool(fc.name, args, {
                tasks: workingTasks,
                thoughts: workingThoughts,
                journal: workingJournal,
                projects: workingProjects,
                habits,
                memories: workingMemories,
                onAddTask: (task) => {
                  workingTasks = [task, ...workingTasks];
                  onAddTask(task);
                },
                onUpdateTask: (id, updates) => {
                  workingTasks = workingTasks.map(t => (t.id === id ? { ...t, ...updates } : t));
                  onUpdateTask(id, updates);
                },
                onDeleteTask: (id) => {
                  workingTasks = workingTasks.filter(t => t.id !== id);
                  onDeleteTask(id);
                },
                onAddThought: (thought) => {
                  workingThoughts = [thought, ...workingThoughts];
                  onAddThought(thought);
                },
                onUpdateThought: (id, updates) => {
                  workingThoughts = workingThoughts.map(t => (t.id === id ? { ...t, ...updates } : t));
                  onUpdateThought(id, updates);
                },
                onDeleteThought: (id) => {
                  workingThoughts = workingThoughts.filter(t => t.id !== id);
                  onDeleteThought(id);
                },
                onAddProject: (project) => {
                  workingProjects = [project, ...workingProjects];
                  onAddProject(project);
                },
                onUpdateProject: (id, updates) => {
                  workingProjects = workingProjects.map(p => (p.id === id ? { ...p, ...updates } : p));
                  onUpdateProject(id, updates);
                },
                onDeleteProject: onDeleteProject
                  ? (id) => {
                      workingProjects = workingProjects.filter(p => p.id !== id);
                      onDeleteProject(id);
                    }
                  : undefined,
                onAddHabit,
                onToggleHabit,
                onDeleteHabit,
                onAddJournal,
                onAddMemory: (memory) => {
                  workingMemories = [memory, ...workingMemories];
                  onAddMemory(memory);
                },
                onUpdateMemory: (id, updates) => {
                  workingMemories = workingMemories.map(m => (m.id === id ? { ...m, ...updates } : m));
                  onUpdateMemory(id, updates);
                },
                onDeleteMemory: (id) => {
                  workingMemories = workingMemories.filter(m => m.id !== id);
                  onDeleteMemory(id);
                },
                onSetTheme,
                onStartFocus,
                onApplyASMR: applyASMR,
                onSwitchVoice: (voice) => setSelectedVoice(voice)
              });

              const responsePayload: Record<string, any> = {
                output: result.message,
                success: result.success
              };
              if (result.data !== undefined) {
                responsePayload.data = result.data;
              }

              functionResponses.push({
                functionResponse: {
                  ...(fc.id ? { id: fc.id } : {}),
                  name: fc.name,
                  response: responsePayload
                }
              });

              executedTools.push({
                name: fc.name,
                args,
                result
              });

              if (result.success) {
                if (!isReadOnlyQuery) {
                  toolSummaries.push(`✓ ${result.message}`);
                }
                logger.log('Tool', result.message, 'success');
              } else {
                toolSummaries.push(`⚠️ ${result.message}`);
                logger.log('Tool', result.message, 'warning');
              }
            } catch (e: any) {
              const errResult = { success: false, message: e.message };
              functionResponses.push({
                functionResponse: {
                  ...(fc.id ? { id: fc.id } : {}),
                  name: fc.name,
                  response: { error: e.message, success: false }
                }
              });
              executedTools.push({
                name: fc.name,
                args,
                result: errResult
              });
              toolSummaries.push(`❌ Ошибка выполнения ${fc.name}: ${e.message}`);
              logger.log('Tool', `Error: ${e.message}`, 'error');
            }
          }

          setIsProcessingTool(false);

          // AGENTIC MULTI-TURN LOOP: Send full tool execution results back to Gemini for the final answer
          let nextCalls: any[] = [];
          let roundText = '';
          let roundTokens = 0;

          if (chatSessionRef.current && functionResponses.length > 0) {
            try {
              const followUpStream = await chatSessionRef.current.sendMessageStream({
                message: functionResponses
              });

              for await (const chunk of followUpStream) {
                const chunkText = chunk.text;
                if (chunkText) {
                  if (
                    fullResponseText &&
                    !roundText &&
                    !/\s$/.test(fullResponseText) &&
                    !/^\s/.test(chunkText)
                  ) {
                    fullResponseText += '\n\n';
                  }
                  roundText += chunkText;
                  fullResponseText += chunkText;
                  toolFollowUpText += chunkText;
                  setIsStreamingText(true);
                  const updatedMsg: ChatMessage = {
                    id: modelMsgId,
                    role: 'model',
                    content: fullResponseText,
                    timestamp: Date.now()
                  };
                  onUpdateMessages([...newHistory, updatedMsg], {
                    persist: false,
                    sessionId: targetSessionId
                  });
                }

                if (chunk.functionCalls && chunk.functionCalls.length > 0) {
                  for (const nfc of chunk.functionCalls) {
                    const isDup = nextCalls.some(
                      existing =>
                        (nfc.id && existing.id === nfc.id) ||
                        (existing.name === nfc.name &&
                          JSON.stringify(existing.args) === JSON.stringify(nfc.args))
                    );
                    if (!isDup) {
                      nextCalls.push(nfc);
                    }
                  }
                }

                const chunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
                if (chunks && chunks.length > 0) {
                  groundingChunks = chunks;
                }

                if (chunk.usageMetadata?.totalTokenCount) {
                  roundTokens = chunk.usageMetadata.totalTokenCount;
                }
              }
            } catch (followUpErr) {
              console.warn('Follow-up streaming error, trying unary sendMessage:', followUpErr);
              try {
                const unaryFollowUp = await chatSessionRef.current.sendMessage({
                  message: functionResponses
                });
                const unaryText = unaryFollowUp.text;
                if (unaryText) {
                  if (
                    fullResponseText &&
                    !roundText &&
                    !/\s$/.test(fullResponseText) &&
                    !/^\s/.test(unaryText)
                  ) {
                    fullResponseText += '\n\n';
                  }
                  roundText += unaryText;
                  fullResponseText += unaryText;
                  toolFollowUpText += unaryText;
                  setIsStreamingText(true);
                  const updatedMsg: ChatMessage = {
                    id: modelMsgId,
                    role: 'model',
                    content: fullResponseText,
                    timestamp: Date.now()
                  };
                  onUpdateMessages([...newHistory, updatedMsg], {
                    persist: false,
                    sessionId: targetSessionId
                  });
                }
                if (unaryFollowUp.functionCalls && unaryFollowUp.functionCalls.length > 0) {
                  nextCalls = unaryFollowUp.functionCalls;
                }
                const chunks = unaryFollowUp.candidates?.[0]?.groundingMetadata?.groundingChunks;
                if (chunks && chunks.length > 0) {
                  groundingChunks = chunks;
                }
                if (unaryFollowUp.usageMetadata?.totalTokenCount) {
                  roundTokens = unaryFollowUp.usageMetadata.totalTokenCount;
                }
              } catch (unaryErr) {
                console.warn('Follow-up unary sendMessage error:', unaryErr);
              }
            }
          }

          if (roundTokens > 0) {
            updateTokenUsage(roundTokens);
          }

          if (nextCalls.length > 0) {
            setIsProcessingTool(true);
            pendingCalls = nextCalls;
          } else {
            pendingCalls = [];
          }
        }

        setIsProcessingTool(false);

        // Guaranteed Gemini 3 finalization if chat follow-up produced no text after tool execution
        if (executedTools.length > 0 && !toolFollowUpText.trim()) {
          try {
            const synthesizedAnswer = await generateToolFollowUpResponse({
              userMessage: messageWithQuote || cleanInput,
              history: currentHistory,
              toolExecutions: executedTools
            });
            if (synthesizedAnswer) {
              if (
                fullResponseText &&
                !/\s$/.test(fullResponseText) &&
                !/^\s/.test(synthesizedAnswer)
              ) {
                fullResponseText += '\n\n';
              }
              fullResponseText += synthesizedAnswer;
              setIsStreamingText(true);
              const updatedMsg: ChatMessage = {
                id: modelMsgId,
                role: 'model',
                content: fullResponseText,
                timestamp: Date.now()
              };
              onUpdateMessages([...newHistory, updatedMsg], {
                persist: false,
                sessionId: targetSessionId
              });
            }
          } catch (synthErr) {
            console.warn('Tool follow-up synthesis fallback failed:', synthErr);
          }
        }
      }

      if (!fullResponseText.trim()) {
        if (toolSummaries.length > 0) {
          fullResponseText = toolSummaries.join('\n');
        } else {
          fullResponseText = 'Готово, всё зафиксировала.';
        }
      } else if (toolSummaries.length > 0) {
        const hasSummaries = toolSummaries.some(s => fullResponseText.includes(s));
        if (!hasSummaries) {
          fullResponseText += `\n\n${toolSummaries.map(s => `> ${s}`).join('\n')}`;
        }
      }

      // Finalize and persist the completed assistant message to Firestore & localStorage
      const finalModelMsg: ChatMessage = {
        id: modelMsgId,
        role: 'model',
        content: fullResponseText,
        timestamp: Date.now()
      };
      const completedHistory = [...newHistory, finalModelMsg];
      onUpdateMessages(completedHistory, {
        persist: true,
        sessionId: targetSessionId
      });

      const distillKey = targetSessionId || 'default';
      if (lastDistilledCountRef.current[distillKey] === undefined) {
        lastDistilledCountRef.current[distillKey] = currentHistory.length;
      }
      if (completedHistory.length - lastDistilledCountRef.current[distillKey] >= 6) {
        lastDistilledCountRef.current[distillKey] = completedHistory.length;
        void distillConversationToMemory(completedHistory, memories, onAddMemory);
      }

      if (autoVoice && fullResponseText) {
        setTimeout(() => playGeminiAudio(fullResponseText, modelMsgId), 100);
      }
    } catch (e: any) {
      console.error(e);
      chatSessionRef.current = null;
      logger.log('System', `AI Error: ${e.message}`, 'error');

      const humanError = parseGeminiErrorMessage(e);
      const errorMsg: ChatMessage = {
        id: `err-${crypto.randomUUID()}`,
        role: 'model',
        content: `Ошибка ответа ассистента: ${humanError}`,
        timestamp: Date.now()
      };
      // Preserve user's message in history even when an error occurs
      onUpdateMessages([...newHistory, errorMsg], {
        persist: true,
        sessionId: targetSessionId
      });
    } finally {
      setIsThinking(false);
      setIsStreamingText(false);
      setIsProcessingTool(false);
      if (safetyTimeoutRef.current) clearTimeout(safetyTimeoutRef.current);
      scrollToBottom('smooth');
    }
  };

  // Keep a live ref to handleSend so voice recording callbacks never use stale state
  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;

  useEffect(() => {
    if (voiceTrigger && voiceTrigger > 0 && !isRecording) {
      toggleRecording((text) => {
        if (text && text.trim()) {
          handleSendRef.current(text.trim());
        }
      });
    }
  }, [voiceTrigger]);

  const openMenu = () => {
    const menuBtn = document.getElementById('sidebar-trigger');
    if (menuBtn) menuBtn.click();
  };

  const activePresetObj = VOICE_PRESETS.find(p => p.id === selectedPreset) || VOICE_PRESETS[0];

  return (
    <div className="flex flex-col h-full bg-transparent relative overflow-hidden">
      {/* Top Header Bar */}
      <header
        className="sticky top-0 z-30 app-header-blur border-b border-[var(--border-color)] px-4 sm:px-8 py-3.5 flex items-center justify-between"
        style={{ backgroundColor: 'var(--bg-main)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={openMenu}
            className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors shrink-0 cursor-pointer"
            title="Меню"
            aria-label="Меню"
          >
            <Menu size={20} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-[var(--text-main)] tracking-tight uppercase leading-none truncate">
                {activeSession?.title || 'Серафим'}
              </h2>
              <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            </div>
            <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider mt-1 truncate">
              {isThinking
                ? 'Нейросеть генерирует...'
                : `Голос: ${activePresetObj.label} (${selectedVoice})`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onOpenHistory}
            className="p-2 rounded-xl border bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)] hover:border-[var(--accent)] transition-all cursor-pointer"
            title="История чатов"
          >
            <History size={16} />
          </button>
          <button
            onClick={() => setShowVoiceSettings(!showVoiceSettings)}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              showVoiceSettings
                ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)]'
                : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
            }`}
            title="Настройки озвучки"
          >
            <SlidersHorizontal size={16} />
          </button>
          <button
            onClick={() => setShowTerminal(!showTerminal)}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              showTerminal
                ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)]'
                : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
            }`}
            title="Системный терминал"
          >
            <div className="relative">
              <Terminal size={16} />
              {isThinking && (
                <div className="absolute -top-1 -right-1 w-2 h-2 bg-emerald-500 rounded-full animate-ping" />
              )}
            </div>
          </button>
        </div>
      </header>

      {/* Voice Settings Menu (Female Voices & 4 Presets Only — No Male Voices, No Sliders) */}
      {showVoiceSettings && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setShowVoiceSettings(false)}
            aria-hidden="true"
          />
          <div className="absolute top-16 right-4 z-50 w-80 max-h-[80vh] overflow-y-auto no-scrollbar bg-[#0c0c0c]/95 backdrop-blur-xl border border-[var(--border-color)] rounded-3xl p-5 shadow-2xl animate-in fade-in slide-in-from-right-5">
            <div className="flex justify-between items-center mb-4">
              <div className="flex items-center gap-2 text-[var(--accent)]">
                <Settings2 size={16} />
                <h4 className="text-[10px] font-black uppercase tracking-widest">
                  Настройки Озвучки
                </h4>
              </div>
              <button
                onClick={() => setShowVoiceSettings(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* 4 Female Voice Presets */}
            <div className="space-y-2 mb-5">
              <p className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-wider pl-1">
                Пресеты с женскими голосами
              </p>
              <div className="grid grid-cols-1 gap-2">
                {VOICE_PRESETS.map((preset) => {
                  const isActive = selectedPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyVoicePreset(preset.id)}
                      className={`w-full text-left px-3.5 py-3 rounded-2xl transition-all cursor-pointer border ${
                        isActive
                          ? 'bg-[var(--bg-item)] text-[var(--text-main)] border-[var(--accent)] shadow-[0_0_15px_var(--accent-glow)]'
                          : 'bg-white/[0.03] text-[var(--text-muted)] hover:bg-white/[0.07] hover:text-[var(--text-main)] border-white/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles
                            size={13}
                            className={isActive ? 'text-[var(--accent)]' : 'text-pink-400/70'}
                          />
                          <span className="text-xs font-extrabold tracking-tight text-white">
                            {preset.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-white/10 text-white/80">
                            {preset.voice}
                          </span>
                          {isActive && (
                            <div className="w-4 h-4 rounded-full bg-[var(--accent)] text-black flex items-center justify-center">
                              <Check size={10} strokeWidth={3} />
                            </div>
                          )}
                        </div>
                      </div>
                      <p className="text-[10px] text-[var(--text-muted)] mt-1 leading-snug">
                        {preset.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Female Voice Timbres */}
            <div className="space-y-1 mb-5 pt-4 border-t border-white/10">
              <p className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2 pl-1">
                Женские голоса
              </p>
              {FEMALE_VOICES.map((v) => {
                const isSelected = selectedVoice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVoice(v.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--bg-item)] text-[var(--text-main)] border border-[var(--accent)]'
                        : 'text-[var(--text-muted)] hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <span className="truncate pr-2">{v.label}</span>
                    {isSelected && <div className={`w-2 h-2 rounded-full shrink-0 ${v.color}`} />}
                  </button>
                );
              })}
            </div>

            {/* Auto-voice Toggle & Voice Test */}
            <div className="border-t border-white/10 pt-4 space-y-2">
              <button
                type="button"
                onClick={() =>
                  playGeminiAudio(
                    `Привет! Я Серафим, сейчас активен голос ${selectedVoice}, пресет ${activePresetObj.label}.`,
                    'voice-preview-test'
                  )
                }
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)]/25 transition-all cursor-pointer"
              >
                {playingMessageId === 'voice-preview-test' && isSynthesizing ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Генерация голоса...</span>
                  </>
                ) : playingMessageId === 'voice-preview-test' && isPlaying ? (
                  <>
                    <VolumeX size={14} className="animate-pulse" />
                    <span>Остановить тест</span>
                  </>
                ) : (
                  <>
                    <Volume2 size={14} />
                    <span>Проверить звучание голоса</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !autoVoice;
                  setAutoVoice(next);
                  localStorage.setItem('sb_auto_voice', next.toString());
                }}
                className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  autoVoice
                    ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/30'
                    : 'text-[var(--text-muted)] bg-white/5 border border-transparent'
                }`}
              >
                <span>Авто-озвучка ответов</span>
                <div
                  className={`w-2.5 h-2.5 rounded-full ${
                    autoVoice ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-white/20'
                  }`}
                />
              </button>
            </div>
          </div>
        </>
      )}

      {showTerminal && (
        <div className="absolute top-0 left-0 w-full h-[60%] z-[60] bg-[#0c0c0c]/95 backdrop-blur-xl border-b border-[var(--border-color)] animate-in slide-in-from-top-10 flex flex-col font-mono text-xs shadow-2xl">
          <div className="flex justify-between items-center px-4 py-2 border-b border-white/10 bg-white/5">
            <div className="flex items-center gap-2 text-emerald-500">
              <Terminal size={14} />
              <span className="font-bold uppercase tracking-widest">Serafim Core System</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => logger.clear()}
                className="text-[var(--text-muted)] hover:text-[var(--text-on-accent)] px-2"
              >
                Clear
              </button>
              <button
                onClick={() => setShowTerminal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-on-accent)]"
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-1.5 scrollbar-thin scrollbar-thumb-white/20">
            {systemLogs.map((log) => (
              <div key={log.id} className="flex gap-2 animate-in fade-in">
                <span className="text-[var(--text-on-accent)]/30 shrink-0">[{log.timestamp}]</span>
                <span
                  className={`break-all ${
                    log.type === 'error'
                      ? 'text-red-400'
                      : log.type === 'success'
                      ? 'text-emerald-400'
                      : log.type === 'warning'
                      ? 'text-amber-400'
                      : 'text-blue-300'
                  }`}
                >
                  {log.message}
                </span>
              </div>
            ))}
            {isThinking && (
              <div className="flex gap-2 animate-pulse text-purple-400 mt-2">
                <span className="text-[var(--text-on-accent)]/30">
                  {`[${new Date().toLocaleTimeString()}]`}
                </span>
                <span>
                  {isProcessingTool ? 'EXECUTING KERNEL FUNCTION...' : 'NEURAL PROCESSING...'}
                </span>
              </div>
            )}
            <div ref={terminalEndRef} />
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 relative overflow-hidden z-10">
        <div className="h-full overflow-y-auto p-6 space-y-8 no-scrollbar pb-44">
          {(activeSession?.messages || [])
            .filter(msg => msg && (msg.content?.trim() || msg.image))
            .map((msg) => {
              const isThisSynthesizing = isSynthesizing && playingMessageId === msg.id;
              const isThisPlaying = isPlaying && playingMessageId === msg.id;
              const isThisActive = isThisSynthesizing || isThisPlaying;
              const hasUndo = Boolean(undoEdits[msg.id]);
              const isFlashing = flashMessageId === msg.id;
              return (
                <div
                  key={msg.id}
                  ref={(el) => {
                    messageRowRefs.current[msg.id] = el;
                  }}
                  className={`flex ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  } animate-in fade-in slide-in-from-bottom-2`}
                >
                  <div
                    className={`max-w-[85%] relative group transition-all duration-500 ${
                      msg.role === 'user'
                        ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-xl rounded-t-3xl rounded-bl-3xl p-4'
                        : 'glass-panel text-[var(--text-main)] rounded-t-3xl rounded-br-3xl p-4 border border-[var(--border-color)]'
                    } ${isFlashing ? 'ring-2 ring-[var(--accent)] shadow-[0_0_24px_var(--accent-glow)]' : ''}`}
                  >
                    {msg.quoteContext && msg.quoteContext.text && (
                      <button
                        type="button"
                        onClick={() => handleScrollToQuotedMessage(msg.quoteContext?.messageId)}
                        className={`w-full text-left mb-2.5 flex items-start gap-2 pl-2.5 pr-2.5 py-1.5 rounded-xl transition-all cursor-pointer ${
                          msg.role === 'user'
                            ? 'bg-black/15 hover:bg-black/25 text-[var(--text-on-accent)]'
                            : 'bg-white/[0.05] hover:bg-white/[0.09] text-[var(--text-main)] border border-white/10'
                        }`}
                        title={
                          msg.quoteContext.messageId
                            ? 'Перейти к исходному сообщению'
                            : undefined
                        }
                      >
                        <div
                          className={`w-0.5 self-stretch rounded-full shrink-0 ${
                            msg.role === 'user'
                              ? 'bg-[var(--text-on-accent)]/70'
                              : 'bg-[var(--accent)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          {msg.quoteContext.sender && (
                            <div
                              className={`text-[10px] font-bold uppercase tracking-wider mb-0.5 ${
                                msg.role === 'user' ? 'opacity-75' : 'text-[var(--accent)]'
                              }`}
                            >
                              {msg.quoteContext.sender === 'user' ? 'Вы' : 'Серафим'}
                            </div>
                          )}
                          <p className="text-xs opacity-85 line-clamp-2 leading-snug break-words">
                            {msg.quoteContext.text}
                          </p>
                        </div>
                      </button>
                    )}
                    {msg.image && (
                      <img
                        src={msg.image}
                        className="w-full max-h-80 object-contain rounded-2xl mb-3 opacity-95"
                        alt="input"
                      />
                    )}
                    {msg.content && (
                      <div
                        ref={(el) => {
                          messageTextRefs.current[msg.id] = el;
                        }}
                        data-msg-text-id={msg.id}
                        data-msg-role={msg.role}
                        className="text-sm leading-relaxed whitespace-pre-wrap font-sans font-medium break-words select-text"
                      >
                        {renderMessageContentWithHighlight(msg)}
                      </div>
                    )}
                    {(msg.content && msg.content.trim().length > 0) && (
                      <div
                        className={`absolute -bottom-7 ${
                          msg.role === 'user' ? 'right-1' : 'left-1'
                        } z-20 flex items-center gap-1.5`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            isThisActive ? stopAudio() : playGeminiAudio(msg.content, msg.id)
                          }
                          title={
                            isThisSynthesizing
                              ? 'Отменить генерацию озвучки'
                              : isThisPlaying
                              ? 'Остановить озвучку'
                              : 'Озвучить сообщение'
                          }
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold transition-all cursor-pointer border ${
                            isThisActive
                              ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)] shadow-lg scale-105'
                              : 'bg-[var(--bg-item)]/90 text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)] hover:border-[var(--accent)]/50'
                          }`}
                        >
                          {isThisSynthesizing ? (
                            <>
                              <Loader2 size={12} className="animate-spin" />
                              <span>Озвучиваю...</span>
                            </>
                          ) : isThisPlaying ? (
                            <>
                              <VolumeX size={12} className="animate-pulse" />
                              <span>Стоп</span>
                            </>
                          ) : (
                            <>
                              <Volume2 size={12} />
                              <span>Озвучить</span>
                            </>
                          )}
                        </button>
                        {hasUndo && (
                          <button
                            type="button"
                            onClick={() => handleUndoEdit(msg.id)}
                            title="Вернуть предыдущую версию текста"
                            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#141416]/95 text-[var(--accent)] border border-[var(--accent)]/40 hover:bg-[var(--accent)] hover:text-black shadow-lg transition-all cursor-pointer animate-in fade-in zoom-in-95"
                          >
                            <RotateCcw size={11} />
                            <span>Отменить правку</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

          {isThinking && (!isStreamingText || isProcessingTool) && (
            <div className="flex justify-start animate-in fade-in slide-in-from-bottom-2">
              <div className="glass-panel px-4 py-3 rounded-t-3xl rounded-br-3xl border border-[var(--border-color)] flex items-center gap-3">
                {isProcessingTool ? (
                  <>
                    <Cpu size={16} className="text-[var(--accent)] animate-spin" />
                    <span className="text-xs font-mono text-[var(--text-muted)]">
                      ВЫПОЛНЯЮ КОМАНДУ...
                    </span>
                  </>
                ) : (
                  <>
                    <div className="w-1.5 h-1.5 bg-[var(--text-muted)] rounded-full animate-bounce [animation-delay:-0.3s]" />
                    <div className="w-1.5 h-1.5 bg-[var(--text-muted)] rounded-full animate-bounce [animation-delay:-0.15s]" />
                    <div className="w-1.5 h-1.5 bg-[var(--text-muted)] rounded-full animate-bounce" />
                  </>
                )}
              </div>
            </div>
          )}
          <div ref={messagesEndRef} className="h-4" />
        </div>
      </div>

      {/* Desktop Floating Text Selection Toolbar */}
      {selectionToolbar && !isMobileViewport && (
        <div
          ref={toolbarRef}
          style={{
            position: 'fixed',
            left: `${Math.min(
              Math.max(
                selectionToolbar.rect.left + selectionToolbar.rect.width / 2,
                selectionToolbar.mode === 'actions' ? 210 : 230
              ),
              typeof window !== 'undefined'
                ? window.innerWidth - (selectionToolbar.mode === 'actions' ? 210 : 230)
                : 800
            )}px`,
            top:
              selectionToolbar.rect.top > 125
                ? `${selectionToolbar.rect.top - 10}px`
                : `${selectionToolbar.rect.bottom + 10}px`,
            transform:
              selectionToolbar.rect.top > 125
                ? 'translate(-50%, -100%)'
                : 'translate(-50%, 0)'
          }}
          className="z-[90] max-w-[92vw] bg-[#121216]/90 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.55)] ring-1 ring-white/5 p-1.5 animate-in fade-in zoom-in-95"
        >
          {selectionToolbar.mode === 'actions' && (
            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleCopySelection}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Копировать"
              >
                {copiedSelection ? (
                  <Check size={13} className="text-emerald-400" />
                ) : (
                  <Copy size={13} />
                )}
                <span>{copiedSelection ? 'Скопировано' : 'Копировать'}</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleQuoteSelection}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Цитировать"
              >
                <Quote size={13} className="text-[var(--accent)]" />
                <span>Цитировать</span>
              </button>
              <div className="w-px h-4 bg-white/10 mx-0.5" />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleRefineSelection('shorter')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Уменьшить"
              >
                <Minimize2 size={13} />
                <span>Уменьшить</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleRefineSelection('longer')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Увеличить"
              >
                <Maximize2 size={13} />
                <span>Увеличить</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setAiEditInstruction('');
                  setManualEditDraft(selectionToolbar.text);
                  setSelectionToolbar({ ...selectionToolbar, mode: 'ai-prompt' });
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-colors cursor-pointer"
                title="Править"
              >
                <Pencil size={13} />
                <span>Править</span>
              </button>
            </div>
          )}

          {selectionToolbar.mode === 'ai-prompt' && (
            <div className="flex items-center gap-1.5 p-1 min-w-[320px] max-w-[440px]">
              <Sparkles size={14} className="text-[var(--accent)] shrink-0 ml-1" />
              <input
                type="text"
                autoFocus
                value={aiEditInstruction}
                onChange={(e) => setAiEditInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && aiEditInstruction.trim()) {
                    e.preventDefault();
                    void handleRefineSelection('custom', aiEditInstruction.trim());
                  } else if (e.key === 'Escape') {
                    setSelectionToolbar(null);
                  }
                }}
                placeholder="Как изменить этот фрагмент?"
                className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 outline-none px-1.5 py-1 min-w-0"
              />
              <button
                type="button"
                onClick={() => setSelectionToolbar({ ...selectionToolbar, mode: 'manual-edit' })}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                title="Редактировать вручную"
              >
                <Keyboard size={14} />
              </button>
              <button
                type="button"
                disabled={!aiEditInstruction.trim()}
                onClick={() => void handleRefineSelection('custom', aiEditInstruction.trim())}
                className="p-1.5 rounded-lg bg-[var(--accent)] text-black hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                title="Применить ИИ-правку"
              >
                <ArrowUp size={14} strokeWidth={2.5} />
              </button>
              <button
                type="button"
                onClick={() => setSelectionToolbar(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                title="Закрыть"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {selectionToolbar.mode === 'manual-edit' && (
            <div className="flex flex-col gap-1.5 p-1.5 min-w-[320px] max-w-[440px]">
              <textarea
                autoFocus
                rows={3}
                value={manualEditDraft}
                onChange={(e) => setManualEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    handleSaveManualEdit();
                  } else if (e.key === 'Escape') {
                    setSelectionToolbar(null);
                  }
                }}
                className="w-full bg-white/5 border border-white/10 rounded-xl p-2 text-xs text-white placeholder:text-zinc-500 outline-none resize-none leading-relaxed"
                placeholder="Отредактируйте фрагмент..."
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectionToolbar({ ...selectionToolbar, mode: 'ai-prompt' })}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Sparkles size={12} className="text-[var(--accent)]" />
                  <span>ИИ-правка</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectionToolbar(null)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    disabled={!manualEditDraft.trim()}
                    onClick={handleSaveManualEdit}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[var(--accent)] text-black hover:bg-[var(--accent-hover)] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Input Area */}
      <div className="absolute bottom-6 left-0 w-full z-40 px-4 flex justify-center pointer-events-none pb-[env(safe-area-inset-bottom)]">
        <div className="pointer-events-auto w-full max-w-xl relative">
          {(isRecording || isProcessingAudio) && (
            <div className="absolute -top-16 left-0 w-full px-4 flex justify-center animate-in slide-in-from-bottom-5">
              <div className="bg-[#0c0c0c]/90 backdrop-blur-xl border border-[var(--accent)] text-[var(--text-on-accent)] p-3 rounded-2xl shadow-2xl flex items-center gap-3">
                {isProcessingAudio ? (
                  <>
                    <Wand2 size={18} className="text-[var(--accent)] animate-spin" />
                    <span className="text-xs font-bold text-[var(--text-muted)]">
                      Распознавание речи...
                    </span>
                  </>
                ) : (
                  <>
                    <div className="w-3 h-3 rounded-full bg-red-500 animate-[pulse_1s_infinite] shadow-[0_0_15px_red]" />
                    <span className="text-xs font-bold text-white uppercase tracking-widest">
                      Запись голоса...
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Mobile Pinned Text Selection Toolbar (above input box) */}
          {selectionToolbar && isMobileViewport && (
            <div
              ref={toolbarRef}
              className="mb-2.5 w-full bg-[#121216]/95 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-2xl ring-1 ring-white/5 p-1.5 animate-in fade-in slide-in-from-bottom-2"
            >
              {selectionToolbar.mode === 'actions' && (
                <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleCopySelection}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                  >
                    {copiedSelection ? (
                      <Check size={13} className="text-emerald-400" />
                    ) : (
                      <Copy size={13} />
                    )}
                    <span>{copiedSelection ? 'Готово' : 'Копировать'}</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleQuoteSelection}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                  >
                    <Quote size={13} className="text-[var(--accent)]" />
                    <span>Цитировать</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleRefineSelection('shorter')}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                  >
                    <Minimize2 size={13} />
                    <span>Уменьшить</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleRefineSelection('longer')}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-zinc-200 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                  >
                    <Maximize2 size={13} />
                    <span>Увеличить</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setAiEditInstruction('');
                      setManualEditDraft(selectionToolbar.text);
                      setSelectionToolbar({ ...selectionToolbar, mode: 'ai-prompt' });
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-colors shrink-0 cursor-pointer"
                  >
                    <Pencil size={13} />
                    <span>Править</span>
                  </button>
                </div>
              )}

              {selectionToolbar.mode === 'ai-prompt' && (
                <div className="flex items-center gap-1.5 p-1">
                  <Sparkles size={14} className="text-[var(--accent)] shrink-0 ml-1" />
                  <input
                    type="text"
                    autoFocus
                    value={aiEditInstruction}
                    onChange={(e) => setAiEditInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && aiEditInstruction.trim()) {
                        e.preventDefault();
                        void handleRefineSelection('custom', aiEditInstruction.trim());
                      } else if (e.key === 'Escape') {
                        setSelectionToolbar(null);
                      }
                    }}
                    placeholder="Как изменить этот фрагмент?"
                    className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 outline-none px-1 py-1 min-w-0"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectionToolbar({ ...selectionToolbar, mode: 'manual-edit' })}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                    title="Редактировать вручную"
                  >
                    <Keyboard size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={!aiEditInstruction.trim()}
                    onClick={() => void handleRefineSelection('custom', aiEditInstruction.trim())}
                    className="p-1.5 rounded-lg bg-[var(--accent)] text-black hover:bg-[var(--accent-hover)] disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                    title="Применить ИИ-правку"
                  >
                    <ArrowUp size={14} strokeWidth={2.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectionToolbar(null)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                    title="Закрыть"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {selectionToolbar.mode === 'manual-edit' && (
                <div className="flex flex-col gap-1.5 p-1">
                  <textarea
                    autoFocus
                    rows={3}
                    value={manualEditDraft}
                    onChange={(e) => setManualEditDraft(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 rounded-xl p-2 text-xs text-white placeholder:text-zinc-500 outline-none resize-none leading-relaxed"
                    placeholder="Отредактируйте фрагмент..."
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectionToolbar({ ...selectionToolbar, mode: 'ai-prompt' })}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <Sparkles size={12} className="text-[var(--accent)]" />
                      <span>ИИ-правка</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectionToolbar(null)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        disabled={!manualEditDraft.trim()}
                        onClick={handleSaveManualEdit}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[var(--accent)] text-black hover:bg-[var(--accent-hover)] disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        Сохранить
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div
            className={`w-full bg-[#121212]/90 backdrop-blur-2xl border transition-all duration-300 rounded-[2rem] p-5 shadow-[0_8px_40px_0_rgba(0,0,0,0.45)] relative group hover:border-[var(--accent)]/30 ring-1 ring-white/5 ${
              isRecording
                ? 'border-[var(--accent)] shadow-[0_0_30px_var(--accent-glow)]'
                : 'border-white/10'
            }`}
          >
            {activeQuote && (
              <div className="mb-3 flex items-start gap-2.5 pl-3 pr-2 py-2 rounded-xl bg-white/[0.04] border border-white/10 relative animate-in fade-in slide-in-from-bottom-2">
                <div className="w-0.5 self-stretch rounded-full bg-[var(--accent)] shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)] mb-0.5">
                    {activeQuote.sender === 'user' ? 'Вы' : 'Серафим'}
                  </div>
                  <p className="text-xs text-zinc-300 line-clamp-2 leading-snug break-words">
                    {activeQuote.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveQuote(null)}
                  className="p-1 text-zinc-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                  title="Отменить цитирование"
                  aria-label="Отменить цитирование"
                >
                  <X size={14} />
                </button>
              </div>
            )}
            {attachedImage && (
              <div className="mb-4 relative inline-block animate-in zoom-in slide-in-from-bottom-2">
                <img
                  src={attachedImage}
                  className="h-16 w-16 rounded-xl object-cover border border-white/10 shadow-lg"
                  alt="attachment"
                />
                <button
                  onClick={() => setAttachedImage(null)}
                  className="absolute -top-2 -right-2 bg-rose-500 text-white rounded-full p-1.5 shadow-md hover:bg-rose-600 transition-colors cursor-pointer"
                >
                  <X size={10} strokeWidth={3} />
                </button>
              </div>
            )}
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onFocus={handleInputFocus}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!isThinking && !isRecording && !isProcessingAudio) {
                    handleSend();
                  }
                }
              }}
              placeholder={
                isThinking
                  ? 'Серафим отвечает...'
                  : isRecording
                  ? 'Говорите...'
                  : 'Напишите сообщение...'
              }
              disabled={isThinking || isProcessingAudio || isRecording}
              className="w-full bg-transparent text-[15px] text-white placeholder:text-zinc-500 font-medium outline-none resize-none no-scrollbar min-h-[24px] max-h-[160px] leading-relaxed"
              style={{ height: input ? undefined : '24px' }}
            />
            <div className="flex items-center justify-between mt-4 pt-2">
              <div className="flex items-center gap-1">
                <button
                  onClick={openMenu}
                  className="p-2.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-xl transition-all active:scale-95 cursor-pointer"
                  title="Меню"
                >
                  <Menu size={20} strokeWidth={2} />
                </button>
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  accept="image/*"
                  onChange={handleImageAttach}
                />
                <input
                  type="file"
                  ref={cameraInputRef}
                  className="hidden"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageAttach}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-xl transition-all active:scale-95 cursor-pointer"
                  title="Прикрепить изображение"
                >
                  <Paperclip size={20} strokeWidth={2} />
                </button>
                <button
                  type="button"
                  onClick={openCamera}
                  className="p-2.5 text-zinc-400 hover:text-white hover:bg-white/5 rounded-xl transition-all active:scale-95 cursor-pointer"
                  title="Сделать фото"
                >
                  <Camera size={20} strokeWidth={2} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onStartLiveAudio}
                  className="p-2.5 rounded-xl transition-all active:scale-95 text-emerald-400 hover:text-white hover:bg-emerald-500/20 cursor-pointer"
                  title="Голосовой звонок Live"
                >
                  <AudioLines size={20} />
                </button>
                <button
                  onPointerDown={() => {
                    isHoldingRef.current = false;
                    wasHoldingRef.current = false;
                    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
                    holdTimerRef.current = setTimeout(() => {
                      isHoldingRef.current = true;
                      wasHoldingRef.current = true;
                      if (!isRecording) {
                        startRecording((text) => {
                          if (text && text.trim()) {
                            handleSendRef.current(text.trim());
                          }
                        });
                      }
                    }, 350);
                  }}
                  onPointerUp={() => {
                    if (holdTimerRef.current) {
                      clearTimeout(holdTimerRef.current);
                      holdTimerRef.current = null;
                    }
                    if (isHoldingRef.current) {
                      isHoldingRef.current = false;
                      stopRecording();
                    }
                  }}
                  onPointerLeave={() => {
                    if (holdTimerRef.current) {
                      clearTimeout(holdTimerRef.current);
                      holdTimerRef.current = null;
                    }
                    if (isHoldingRef.current) {
                      isHoldingRef.current = false;
                      stopRecording();
                    }
                  }}
                  onPointerCancel={() => {
                    if (holdTimerRef.current) {
                      clearTimeout(holdTimerRef.current);
                      holdTimerRef.current = null;
                    }
                    if (isHoldingRef.current) {
                      isHoldingRef.current = false;
                      stopRecording();
                    }
                  }}
                  onClick={() => {
                    if (wasHoldingRef.current) {
                      wasHoldingRef.current = false;
                      return;
                    }
                    if (isRecording) {
                      stopRecording();
                    } else {
                      startRecording((text) => {
                        if (text && text.trim()) {
                          handleSendRef.current(text.trim());
                        }
                      });
                    }
                  }}
                  className={`p-2.5 rounded-xl transition-all select-none touch-none active:scale-95 cursor-pointer ${
                    isRecording
                      ? 'bg-rose-500 text-white shadow-lg animate-pulse'
                      : isProcessingAudio
                      ? 'bg-indigo-500 text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-white/5'
                  }`}
                  title="Нажмите для записи или удерживайте для голосового сообщения"
                >
                  {isProcessingAudio ? (
                    <Loader2 size={20} className="animate-spin text-white" />
                  ) : isRecording ? (
                    <MicOff size={20} />
                  ) : (
                    <Mic size={20} />
                  )}
                </button>
                <button
                  onClick={() => {
                    if (isRecording) {
                      stopRecording();
                    } else {
                      handleSend();
                    }
                  }}
                  disabled={!input.trim() && !attachedImage && !isRecording}
                  className={`p-2.5 rounded-xl transition-all active:scale-95 flex items-center justify-center ${
                    !input.trim() && !attachedImage && !isRecording
                      ? 'bg-white/5 text-zinc-600 cursor-not-allowed'
                      : 'bg-[var(--accent)] text-black shadow-[0_0_20px_var(--accent-glow)] hover:bg-[var(--accent-hover)] hover:scale-105 cursor-pointer'
                  }`}
                  title="Отправить"
                >
                  {isThinking ? (
                    <Loader2 size={20} className="animate-spin" />
                  ) : isRecording ? (
                    <ArrowUp size={20} strokeWidth={3} className="animate-bounce" />
                  ) : (
                    <ArrowUp size={20} strokeWidth={3} />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* In-App Camera Modal */}
      {showCameraModal && (
        <div className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-2xl bg-[#111216] border border-white/10 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90dvh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <div className="flex items-center gap-2 text-white">
                <Camera size={18} className="text-[var(--accent)]" />
                <span className="text-xs font-bold uppercase tracking-widest">Камера</span>
              </div>
              <div className="flex items-center gap-2">
                {!capturedPhoto && !cameraError && (
                  <button
                    type="button"
                    onClick={toggleCameraFacing}
                    className="p-2 rounded-xl bg-white/5 text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    title="Переключить камеру"
                  >
                    <RefreshCw size={18} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeCamera}
                  className="p-2 rounded-xl bg-white/5 text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title="Закрыть камеру"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="relative bg-black flex-1 min-h-[260px] flex items-center justify-center overflow-hidden">
              {cameraError ? (
                <div className="p-6 text-center max-w-sm space-y-4">
                  <p className="text-sm text-zinc-300 leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      closeCamera();
                      cameraInputRef.current?.click();
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[var(--accent)] text-black font-bold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Открыть системную камеру
                  </button>
                </div>
              ) : capturedPhoto ? (
                <img
                  src={capturedPhoto}
                  alt="Снимок"
                  className="max-h-[60dvh] w-full object-contain"
                />
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`max-h-[60dvh] w-full object-contain ${
                      cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                  {isStartingCamera && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                      <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
                    </div>
                  )}
                </>
              )}
            </div>

            {!cameraError && (
              <div className="p-4 border-t border-white/10 flex items-center justify-center gap-3 bg-[#111216]">
                {capturedPhoto ? (
                  <>
                    <button
                      type="button"
                      onClick={handleRetakePhoto}
                      className="px-4 py-2.5 rounded-xl bg-white/10 text-white hover:bg-white/15 text-xs font-bold transition-colors cursor-pointer"
                    >
                      Переснять
                    </button>
                    <button
                      type="button"
                      onClick={handleAttachCapturedPhoto}
                      className="px-4 py-2.5 rounded-xl bg-white/10 text-white hover:bg-white/15 text-xs font-bold transition-colors cursor-pointer"
                    >
                      Прикрепить
                    </button>
                    <button
                      type="button"
                      onClick={handleSendCapturedPhoto}
                      className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-black hover:bg-[var(--accent-hover)] text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <ArrowUp size={16} strokeWidth={3} />
                      <span>Отправить в чат</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={capturePhoto}
                    disabled={isStartingCamera}
                    className="w-16 h-16 rounded-full border-4 border-white/30 bg-white hover:scale-105 active:scale-95 transition-all flex items-center justify-center shadow-lg cursor-pointer disabled:opacity-50"
                    title="Сфотографировать"
                  >
                    <div className="w-12 h-12 rounded-full border-2 border-black/20 bg-white" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Mentorship;
