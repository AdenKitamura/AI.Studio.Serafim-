import { useState, useRef, useEffect, useCallback } from 'react';
import { logger } from '../services/logger';
import {
  generateSpeech,
  transcribeAudio,
  cleanDuplicateWords,
  cleanTextForTTS,
  parseGeminiErrorMessage,
  VOICE_PRESETS,
  VoicePresetId,
  sanitizeFemaleVoice
} from '../services/geminiService';

export const splitTextIntoTTSChunks = (text: string, maxChunkLength: number = 700): string[] => {
  const cleaned = text.trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChunkLength) return [cleaned];

  const chunks: string[] = [];
  // Split by paragraphs or sentence boundaries (. ! ? …)
  const sentences = cleaned.split(/(?<=[.!?…\n])\s+/);
  let current = '';

  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    if (sentence.length > maxChunkLength) {
      if (current.trim()) {
        chunks.push(current.trim());
        current = '';
      }
      // Split very long sentence by words
      const words = sentence.split(/\s+/);
      for (const word of words) {
        if ((current + ' ' + word).trim().length > maxChunkLength) {
          if (current.trim()) chunks.push(current.trim());
          current = word;
        } else {
          current = (current + ' ' + word).trim();
        }
      }
    } else if ((current + ' ' + sentence).trim().length > maxChunkLength) {
      if (current.trim()) chunks.push(current.trim());
      current = sentence;
    } else {
      current = (current + ' ' + sentence).trim();
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }
  return chunks;
};

const safeFloat = (raw: string | null, fallback: number, min: number, max: number): number => {
  if (!raw) return fallback;
  const num = parseFloat(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
};

export const useChatAudio = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessingAudio, setIsProcessingAudio] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);

  // Initialize preset and female voice (migrating away from any legacy male voice)
  const [selectedPreset, setSelectedPreset] = useState<VoicePresetId>(() => {
    const saved = localStorage.getItem('sb_voice_preset') as VoicePresetId | null;
    if (saved && VOICE_PRESETS.some(p => p.id === saved)) {
      return saved;
    }
    return 'intimate';
  });

  const [selectedVoice, setSelectedVoiceState] = useState<string>(() => {
    const raw = localStorage.getItem('sb_voice');
    const safe = sanitizeFemaleVoice(raw);
    if (raw !== safe) {
      localStorage.setItem('sb_voice', safe);
    }
    return safe;
  });

  const [autoVoice, setAutoVoice] = useState<boolean>(() => localStorage.getItem('sb_auto_voice') !== 'false');

  const initialPresetObj = VOICE_PRESETS.find(p => p.id === selectedPreset) || VOICE_PRESETS[0];

  const [voiceSpeed, setVoiceSpeed] = useState<number>(() =>
    safeFloat(localStorage.getItem('sb_voice_speed'), initialPresetObj.speed, 0.5, 2.0)
  );
  const [voiceVolume, setVoiceVolume] = useState<number>(() =>
    safeFloat(localStorage.getItem('sb_voice_volume'), initialPresetObj.volume, 0.1, 2.5)
  );
  const [voicePitch, setVoicePitch] = useState<number>(() =>
    safeFloat(localStorage.getItem('sb_voice_pitch'), initialPresetObj.pitch, -1200, 1200)
  );
  const [voiceStyle, setVoiceStyle] = useState<string>(() => {
    return localStorage.getItem('sb_voice_style') || initialPresetObj.style;
  });

  // Live refs so ongoing audio playback and callbacks always use current settings
  const selectedVoiceRef = useRef(selectedVoice);
  selectedVoiceRef.current = selectedVoice;

  const voiceSpeedRef = useRef(voiceSpeed);
  voiceSpeedRef.current = voiceSpeed;

  const voiceVolumeRef = useRef(voiceVolume);
  voiceVolumeRef.current = voiceVolume;

  const voicePitchRef = useRef(voicePitch);
  voicePitchRef.current = voicePitch;

  const voiceStyleRef = useRef(voiceStyle);
  voiceStyleRef.current = voiceStyle;

  // Web Audio Refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const playbackSessionIdRef = useRef<number>(0);

  // MediaRecorder Refs
  const isRecordingRef = useRef<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const mimeTypeRef = useRef<string>('audio/webm');
  const callbackRef = useRef<((text: string) => void) | null>(null);
  const hasDispatchedCallbackRef = useRef<boolean>(false);

  const setSelectedVoice = useCallback((voiceId: string) => {
    const safe = sanitizeFemaleVoice(voiceId);
    setSelectedVoiceState(safe);
    selectedVoiceRef.current = safe;
    localStorage.setItem('sb_voice', safe);
    window.dispatchEvent(new CustomEvent('voice_changed', { detail: { voice: safe } }));
  }, []);

  const applyVoicePreset = useCallback((presetId: VoicePresetId) => {
    const preset = VOICE_PRESETS.find(p => p.id === presetId) || VOICE_PRESETS[0];
    setSelectedPreset(preset.id);
    setSelectedVoiceState(preset.voice);
    setVoiceSpeed(preset.speed);
    setVoicePitch(preset.pitch);
    setVoiceVolume(preset.volume);
    setVoiceStyle(preset.style);

    selectedVoiceRef.current = preset.voice;
    voiceSpeedRef.current = preset.speed;
    voicePitchRef.current = preset.pitch;
    voiceVolumeRef.current = preset.volume;
    voiceStyleRef.current = preset.style;

    localStorage.setItem('sb_voice_preset', preset.id);
    localStorage.setItem('sb_voice', preset.voice);
    localStorage.setItem('sb_voice_speed', preset.speed.toString());
    localStorage.setItem('sb_voice_pitch', preset.pitch.toString());
    localStorage.setItem('sb_voice_volume', preset.volume.toString());
    localStorage.setItem('sb_voice_style', preset.style);

    // Update active Web Audio nodes immediately if playing
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.playbackRate.value = preset.speed;
        activeSourceRef.current.detune.value = preset.pitch;
      } catch {}
    }
    if (gainNodeRef.current && audioContextRef.current) {
      try {
        gainNodeRef.current.gain.setValueAtTime(preset.volume, audioContextRef.current.currentTime);
      } catch {}
    }

    window.dispatchEvent(new CustomEvent('voice_changed', { detail: { voice: preset.voice, preset: preset.id } }));
    window.dispatchEvent(
      new CustomEvent('speech_settings_changed', {
        detail: {
          preset: preset.id,
          voice: preset.voice,
          speed: preset.speed,
          pitch: preset.pitch,
          volume: preset.volume,
          style: preset.style
        }
      })
    );
    logger.log('Audio', `Пресет озвучки: ${preset.label} (${preset.voice})`, 'info');
  }, []);

  // Sync state when external events (e.g. AI tool manage_speech_settings or UI) change settings
  useEffect(() => {
    const handleVoiceChanged = (e: any) => {
      const v = sanitizeFemaleVoice(e.detail?.voice || localStorage.getItem('sb_voice'));
      setSelectedVoiceState(v);
      selectedVoiceRef.current = v;
      if (e.detail?.preset) {
        setSelectedPreset(e.detail.preset);
      }
    };
    const handleSettingsChanged = (e: any) => {
      const d = e.detail || {};
      if (d.preset && VOICE_PRESETS.some(p => p.id === d.preset)) {
        setSelectedPreset(d.preset);
      }
      if (d.voice) {
        const safe = sanitizeFemaleVoice(d.voice);
        setSelectedVoiceState(safe);
        selectedVoiceRef.current = safe;
      }
      if (d.speed !== undefined && Number.isFinite(Number(d.speed))) {
        const s = Math.max(0.5, Math.min(2.0, Number(d.speed)));
        setVoiceSpeed(s);
        voiceSpeedRef.current = s;
      }
      if (d.volume !== undefined && Number.isFinite(Number(d.volume))) {
        const v = Math.max(0.1, Math.min(2.5, Number(d.volume)));
        setVoiceVolume(v);
        voiceVolumeRef.current = v;
      }
      if (d.pitch !== undefined && Number.isFinite(Number(d.pitch))) {
        const p = Math.max(-1200, Math.min(1200, Number(d.pitch)));
        setVoicePitch(p);
        voicePitchRef.current = p;
      }
      if (d.style !== undefined) {
        setVoiceStyle(d.style);
        voiceStyleRef.current = d.style;
      }
      if (d.autoVoice !== undefined) {
        setAutoVoice(d.autoVoice);
      }
    };
    window.addEventListener('voice_changed', handleVoiceChanged);
    window.addEventListener('speech_settings_changed', handleSettingsChanged);
    return () => {
      window.removeEventListener('voice_changed', handleVoiceChanged);
      window.removeEventListener('speech_settings_changed', handleSettingsChanged);
    };
  }, []);

  const applyASMR = useCallback(() => {
    applyVoicePreset('whisper');
  }, [applyVoicePreset]);

  const initAudioContext = useCallback(() => {
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      try {
        audioContextRef.current = new AudioContextClass({ sampleRate: 24000 });
      } catch {
        audioContextRef.current = new AudioContextClass();
      }
      gainNodeRef.current = audioContextRef.current.createGain();
      const safeVol = Number.isFinite(voiceVolumeRef.current) ? voiceVolumeRef.current : 1.15;
      gainNodeRef.current.gain.value = safeVol;
      // Direct single path to destination (prevents double-routing echo)
      gainNodeRef.current.connect(audioContextRef.current.destination);
    }
    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume().catch(() => {});
    }
    return audioContextRef.current;
  }, []);

  /**
   * Вызывается синхронно в момент клика пользователя (например, при отправке сообщения или клике на динамик),
   * чтобы мобильные браузеры (iOS Safari / Chrome Android) разблокировали AudioContext для последующей автоозвучки.
   */
  const unlockAudioContext = useCallback(() => {
    try {
      const ctx = initAudioContext();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const silentBuffer = ctx.createBuffer(1, 1, 24000);
      const src = ctx.createBufferSource();
      src.buffer = silentBuffer;
      src.connect(ctx.destination);
      src.start(0);
    } catch {}
  }, [initAudioContext]);

  const stopAudio = useCallback(() => {
    playbackSessionIdRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (activeSourceRef.current) {
      try {
        if (gainNodeRef.current && audioContextRef.current) {
          const now = audioContextRef.current.currentTime;
          gainNodeRef.current.gain.cancelScheduledValues(now);
          gainNodeRef.current.gain.linearRampToValueAtTime(0.0001, now + 0.02);
          const srcToStop = activeSourceRef.current;
          activeSourceRef.current = null;
          setTimeout(() => {
            try {
              srcToStop.stop();
            } catch {}
          }, 25);
        } else {
          activeSourceRef.current.stop();
          activeSourceRef.current = null;
        }
      } catch {
        activeSourceRef.current = null;
      }
    }
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'none';
      } catch {}
    }
    setIsSynthesizing(false);
    setIsPlaying(false);
    setPlayingMessageId(null);
  }, []);

  /**
   * Надежный декодер WAV / PCM 24kHz 16-bit mono:
   * Напрямую извлекает PCM-сэмплы из секции 'data' RIFF WAV (обходя баг Safari с 0x7fffffff длиной в заголовках Gemini TTS),
   * а для нестандартных контейнеров использует ctx.decodeAudioData.
   */
  const decodeBase64ToAudioBuffer = async (ctx: AudioContext, base64Audio: string): Promise<AudioBuffer> => {
    const binaryString = atob(base64Audio);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    const isRiff =
      len > 44 &&
      bytes[0] === 0x52 && // 'R'
      bytes[1] === 0x49 && // 'I'
      bytes[2] === 0x46 && // 'F'
      bytes[3] === 0x46;   // 'F'

    if (isRiff) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const audioFormat = view.getUint16(20, true);
      const numChannels = view.getUint16(22, true) || 1;
      const sampleRate = view.getUint32(24, true) || 24000;
      const bitsPerSample = view.getUint16(34, true) || 16;

      // Find 'data' chunk offset
      let dataOffset = 44;
      for (let i = 12; i < Math.min(len - 8, 256); i++) {
        if (
          bytes[i] === 0x64 &&     // 'd'
          bytes[i + 1] === 0x61 && // 'a'
          bytes[i + 2] === 0x74 && // 't'
          bytes[i + 3] === 0x61    // 'a'
        ) {
          dataOffset = i + 8;
          break;
        }
      }

      if (audioFormat === 1 && bitsPerSample === 16 && numChannels === 1) {
        const pcmByteLength = len - dataOffset;
        const numSamples = Math.floor(pcmByteLength / 2);
        const float32Data = new Float32Array(numSamples);
        for (let i = 0; i < numSamples; i++) {
          const sample = view.getInt16(dataOffset + i * 2, true);
          float32Data[i] = sample / 32768.0;
        }
        const audioBuffer = ctx.createBuffer(1, float32Data.length, sampleRate);
        audioBuffer.copyToChannel(float32Data, 0);
        return audioBuffer;
      }
    }

    try {
      return await ctx.decodeAudioData(bytes.buffer.slice(0));
    } catch {
      let offset = isRiff ? 44 : 0;
      const pcmByteLength = len - offset;
      const numSamples = Math.floor(pcmByteLength / 2);
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset, numSamples * 2);
      const float32Data = new Float32Array(numSamples);
      for (let i = 0; i < numSamples; i++) {
        float32Data[i] = view.getInt16(i * 2, true) / 32768.0;
      }
      const audioBuffer = ctx.createBuffer(1, float32Data.length, 24000);
      audioBuffer.copyToChannel(float32Data, 0);
      return audioBuffer;
    }
  };

  const playSingleAudioBuffer = (ctx: AudioContext, audioBuffer: AudioBuffer, sessionId: number): Promise<void> => {
    return new Promise((resolve) => {
      if (playbackSessionIdRef.current !== sessionId) {
        resolve();
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const safeSpeed = Number.isFinite(voiceSpeedRef.current) ? voiceSpeedRef.current : 0.94;
      const safePitch = Number.isFinite(voicePitchRef.current) ? voicePitchRef.current : 0;
      const safeVol = Number.isFinite(voiceVolumeRef.current) ? voiceVolumeRef.current : 1.15;

      source.playbackRate.value = safeSpeed;
      source.detune.value = safePitch;

      if (gainNodeRef.current) {
        const now = ctx.currentTime;
        gainNodeRef.current.gain.cancelScheduledValues(now);
        gainNodeRef.current.gain.setValueAtTime(0.0001, now);
        gainNodeRef.current.gain.linearRampToValueAtTime(safeVol, now + 0.015);
        source.connect(gainNodeRef.current);
      } else {
        source.connect(ctx.destination);
      }

      source.onended = () => {
        if (activeSourceRef.current === source) {
          activeSourceRef.current = null;
        }
        resolve();
      };

      activeSourceRef.current = source;
      source.start(0);
    });
  };

  const speakWithBrowserFallback = (text: string, sessionId: number): Promise<boolean> => {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve(false);
        return;
      }
      const cleaned = cleanTextForTTS(text);
      if (!cleaned) {
        resolve(false);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(cleaned);
        utterance.lang = 'ru-RU';
        utterance.rate = Math.max(0.7, Math.min(1.5, voiceSpeedRef.current || 1.0));
        utterance.volume = Math.max(0.2, Math.min(1.0, voiceVolumeRef.current || 1.0));

        const voices = window.speechSynthesis.getVoices();
        const ruVoices = voices.filter(v => v.lang.toLowerCase().startsWith('ru'));
        const femaleRuVoice =
          ruVoices.find(v => /milena|katya|irina|elena|svetlana|female|google/i.test(v.name)) ||
          ruVoices[0];
        if (femaleRuVoice) {
          utterance.voice = femaleRuVoice;
        }

        utterance.onend = () => resolve(true);
        utterance.onerror = () => resolve(false);

        if (playbackSessionIdRef.current !== sessionId) {
          resolve(false);
          return;
        }
        window.speechSynthesis.speak(utterance);
      } catch {
        resolve(false);
      }
    });
  };

  const playGeminiAudio = useCallback(async (text: string, messageId?: string) => {
    // If clicking the same message that is currently synthesizing or playing, stop it
    if ((isPlaying || isSynthesizing) && messageId && playingMessageId === messageId) {
      stopAudio();
      return;
    }
    if (isPlaying || isSynthesizing) {
      stopAudio();
    }

    unlockAudioContext();
    const ctx = initAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const currentSessionId = ++playbackSessionIdRef.current;
    const chunks = splitTextIntoTTSChunks(text, 700);
    if (chunks.length === 0) return;

    let playedAnyChunk = false;

    try {
      setPlayingMessageId(messageId || null);
      setIsSynthesizing(true);

      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: 'Серафим — Озвучка',
            artist: selectedVoiceRef.current,
            album: 'Serafim OS'
          });
          navigator.mediaSession.playbackState = 'playing';
        } catch {}
      }

      let nextChunkPromise: Promise<string | null> | null = generateSpeech(
        chunks[0],
        selectedVoiceRef.current,
        voiceStyleRef.current
      );

      for (let i = 0; i < chunks.length; i++) {
        if (playbackSessionIdRef.current !== currentSessionId) break;

        const currentAudioPromise = nextChunkPromise;
        if (i + 1 < chunks.length) {
          nextChunkPromise = generateSpeech(
            chunks[i + 1],
            selectedVoiceRef.current,
            voiceStyleRef.current
          );
        } else {
          nextChunkPromise = null;
        }

        const base64Audio = await currentAudioPromise;
        if (playbackSessionIdRef.current !== currentSessionId) break;
        if (!base64Audio) continue;

        const audioBuffer = await decodeBase64ToAudioBuffer(ctx, base64Audio);
        if (playbackSessionIdRef.current !== currentSessionId) break;

        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }

        playedAnyChunk = true;
        setIsSynthesizing(false);
        setIsPlaying(true);

        await playSingleAudioBuffer(ctx, audioBuffer, currentSessionId);
      }

      // If neural TTS returned no audio (e.g. offline), use Web Speech API fallback so the user always hears the message
      if (!playedAnyChunk && playbackSessionIdRef.current === currentSessionId) {
        logger.log('Audio', 'Использую системный синтезатор речи (резервный канал)', 'warning');
        setIsSynthesizing(false);
        setIsPlaying(true);
        await speakWithBrowserFallback(text, currentSessionId);
      }
    } catch (e: any) {
      console.error('Audio Playback Error:', e);
      logger.log('Audio', `Ошибка воспроизведения: ${e?.message || 'неизвестная ошибка'}`, 'error');
    } finally {
      if (playbackSessionIdRef.current === currentSessionId) {
        setIsSynthesizing(false);
        setIsPlaying(false);
        setPlayingMessageId(null);
        if ('mediaSession' in navigator) {
          try {
            navigator.mediaSession.playbackState = 'none';
          } catch {}
        }
      }
    }
  }, [isPlaying, isSynthesizing, playingMessageId, stopAudio, unlockAudioContext, initAudioContext]);

  const startRecording = useCallback(async (onTranscriptionResult?: (text: string) => void) => {
    if (isRecordingRef.current) return;

    if (onTranscriptionResult) {
      callbackRef.current = onTranscriptionResult;
    }
    hasDispatchedCallbackRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;
      audioChunksRef.current = [];

      const options = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
        'audio/aac'
      ];

      let selectedType = 'audio/webm';
      for (const type of options) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
          selectedType = type;
          break;
        }
      }
      mimeTypeRef.current = selectedType;

      const recorder = new MediaRecorder(stream, { mimeType: selectedType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        setIsProcessingAudio(true);
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(t => t.stop());
          streamRef.current = null;
        }

        try {
          const audioBlob = new Blob(audioChunksRef.current, { type: mimeTypeRef.current });
          if (audioBlob.size < 150) {
            setIsProcessingAudio(false);
            logger.log('Voice', 'Запись слишком короткая.', 'warning');
            return;
          }
          const fileReader = new FileReader();

          fileReader.onloadend = async () => {
            try {
              const resStr = fileReader.result as string;
              const base64Data = resStr.includes(',') ? resStr.split(',')[1] : resStr;
              const text = await transcribeAudio(base64Data, mimeTypeRef.current);
              const cleanText = cleanDuplicateWords(text || '');
              if (!hasDispatchedCallbackRef.current) {
                hasDispatchedCallbackRef.current = true;
                if (cleanText && callbackRef.current) {
                  const cb = callbackRef.current;
                  callbackRef.current = null;
                  cb(cleanText);
                } else {
                  logger.log('Voice', 'Ничего не распознано (тишина).', 'warning');
                }
              }
            } catch (e: any) {
              const errMsg = parseGeminiErrorMessage(e);
              logger.log('Voice', `Ошибка распознавания: ${errMsg}`, 'error');
              hasDispatchedCallbackRef.current = true;
              callbackRef.current = null;
            } finally {
              setIsProcessingAudio(false);
            }
          };

          fileReader.readAsDataURL(audioBlob);
        } catch (e: any) {
          setIsProcessingAudio(false);
          logger.log('Voice', 'Ошибка обработки аудио', 'error');
        }
      };

      recorder.start(100);
      isRecordingRef.current = true;
      setIsRecording(true);
      logger.log('Voice', 'Запись микрофона началась...', 'info');
    } catch (e: any) {
      console.error('Mic access error:', e);
      isRecordingRef.current = false;
      setIsRecording(false);
      logger.log('Voice', 'Нет доступа к микрофону. Проверьте разрешения браузера.', 'error');
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (!isRecordingRef.current) return;
    isRecordingRef.current = false;
    setIsRecording(false);

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        if (mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.requestData();
        }
        mediaRecorderRef.current.stop();
      } catch (e) {
        console.warn('Error stopping MediaRecorder:', e);
      }
    }
  }, []);

  const toggleRecording = useCallback(async (onTranscriptionResult?: (text: string) => void) => {
    if (isRecordingRef.current) {
      stopRecording();
    } else {
      await startRecording(onTranscriptionResult);
    }
  }, [startRecording, stopRecording]);

  return {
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
    voiceSpeed,
    setVoiceSpeed,
    voiceVolume,
    setVoiceVolume,
    voicePitch,
    setVoicePitch,
    applyASMR,
    unlockAudioContext,
    stopAudio,
    playGeminiAudio,
    startRecording,
    stopRecording,
    toggleRecording
  };
};
