import { GoogleGenAI, Chat, Type, ThinkingLevel, Modality, GenerateContentResponse } from "@google/genai";
import { Task, Thought, JournalEntry, Project, Habit, Memory, GeminiModel, ChatSession, ChatMessage, AnalyticsAIReport } from "../types";
import { generateStaticSystemInstruction } from "./serafimPersona";
import { buildUnifiedSystemContext, formatMessageWithQuote } from "./contextBuilder";
import { UNIFIED_AI_TOOLS } from "./aiToolsRegistry";
import { logger } from "./logger";

const OFFICIAL_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
const OFFICIAL_GEMINI_HOST = 'generativelanguage.googleapis.com';

export const PRIMARY_MODEL = 'gemini-3.8-flash';
export const FALLBACK_MODEL = 'gemini-3-flash-preview';

interface ResolvedApiKeyInfo {
  apiKey: string;
  source: string;
  isUserKey: boolean;
}

const sanitizeKeyValue = (val?: string | null): string => {
  if (!val) return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return '';
  return trimmed;
};

const getCustomUserApiKeyInfo = (): ResolvedApiKeyInfo | null => {
  if (typeof localStorage === 'undefined') return null;
  try {
    const storageKeys = [
      'gemini_api_key',
      'google_api_key',
      'custom_gemini_api_key',
      'sb_gemini_api_key',
      'serafim_gemini_api_key'
    ];
    for (const key of storageKeys) {
      const trimmed = sanitizeKeyValue(localStorage.getItem(key));
      if (trimmed) {
        return {
          apiKey: trimmed,
          source: `localStorage (${key})`,
          isUserKey: true
        };
      }
    }
  } catch {
    // Ignore localStorage access errors
  }
  return null;
};

export const resolveApiKeyInfo = (explicitApiKey?: string): ResolvedApiKeyInfo => {
  // 1. Strict priority: user-configured key in localStorage (Settings override) over env/proxy key
  const customInfo = getCustomUserApiKeyInfo();
  if (customInfo) return customInfo;

  // 2. Explicit user-supplied key override
  const explicit = sanitizeKeyValue(explicitApiKey);
  if (explicit) {
    return {
      apiKey: explicit,
      source: 'explicit',
      isUserKey: true
    };
  }

  // 3. Check process.env (Node / SSR / Cloud Run / Webpack / Next / Vite define)
  if (typeof process !== 'undefined' && process.env) {
    const k1 = sanitizeKeyValue(process.env.GEMINI_API_KEY);
    if (k1) return { apiKey: k1, source: 'process.env.GEMINI_API_KEY', isUserKey: false };
    const k2 = sanitizeKeyValue(process.env.VITE_GEMINI_API_KEY);
    if (k2) return { apiKey: k2, source: 'process.env.VITE_GEMINI_API_KEY', isUserKey: false };
    const k3 = sanitizeKeyValue(process.env.REACT_APP_GOOGLE_API_KEY);
    if (k3) return { apiKey: k3, source: 'process.env.REACT_APP_GOOGLE_API_KEY', isUserKey: false };
    const k4 = sanitizeKeyValue(process.env.REACT_APP_GEMINI_API_KEY);
    if (k4) return { apiKey: k4, source: 'process.env.REACT_APP_GEMINI_API_KEY', isUserKey: false };
    const k5 = sanitizeKeyValue(process.env.API_KEY);
    if (k5) return { apiKey: k5, source: 'process.env.API_KEY', isUserKey: false };
  }

  // 4. Check import.meta.env (Vite / client-side)
  // @ts-ignore
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    // @ts-ignore
    const m1 = sanitizeKeyValue(import.meta.env.VITE_GEMINI_API_KEY);
    if (m1) return { apiKey: m1, source: 'import.meta.env.VITE_GEMINI_API_KEY', isUserKey: false };
    // @ts-ignore
    const m2 = sanitizeKeyValue(import.meta.env.VITE_GOOGLE_API_KEY);
    if (m2) return { apiKey: m2, source: 'import.meta.env.VITE_GOOGLE_API_KEY', isUserKey: false };
    // @ts-ignore
    const m3 = sanitizeKeyValue(import.meta.env.VITE_API_KEY);
    if (m3) return { apiKey: m3, source: 'import.meta.env.VITE_API_KEY', isUserKey: false };
    // @ts-ignore
    const m4 = sanitizeKeyValue(import.meta.env.GEMINI_API_KEY);
    if (m4) return { apiKey: m4, source: 'import.meta.env.GEMINI_API_KEY', isUserKey: false };
  }

  return { apiKey: '', source: 'none', isUserKey: false };
};

export const getApiKey = (): string => {
  return resolveApiKeyInfo().apiKey;
};

const getTargetBaseUrlLabel = (info: ResolvedApiKeyInfo): string => {
  if (info.apiKey) return OFFICIAL_GEMINI_HOST;
  const envBaseUrl =
    typeof process !== 'undefined' && process.env?.GOOGLE_GEMINI_BASE_URL
      ? process.env.GOOGLE_GEMINI_BASE_URL.replace(/^https?:\/\//, '')
      : '';
  return envBaseUrl || 'env-proxy-default';
};

const logGeminiRequestRoute = (info: ResolvedApiKeyInfo) => {
  const last4 = info.apiKey ? info.apiKey.slice(-4) : 'NONE';
  const target = getTargetBaseUrlLabel(info);
  logger.log(
    'Gemini',
    `Key: ${info.source} (...${last4}) -> ${target}`,
    info.apiKey ? 'success' : 'info'
  );
};

/**
 * Создает свежий клиент GoogleGenAI без кэширования с версией API 'v1beta'.
 * При наличии любого валидного ключа принудительно направляет запросы
 * напрямую на официальный endpoint Google в обход прокси-среды AI Studio.
 */
export const createGenAI = (
  explicitApiKey?: string,
  options?: { silentLog?: boolean }
): GoogleGenAI => {
  const info = resolveApiKeyInfo(explicitApiKey);
  if (!options?.silentLog) {
    logGeminiRequestRoute(info);
  }

  const clientOptions: any = {
    apiKey: info.apiKey,
    apiVersion: 'v1beta'
  };

  if (info.apiKey) {
    clientOptions.httpOptions = {
      baseUrl: OFFICIAL_GEMINI_BASE_URL
    };
  }

  return new GoogleGenAI(clientOptions);
};

// --- SAFETY SETTINGS: UNLEASHED ---
const SAFETY_SETTINGS: any = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
];

export const cleanDuplicateWords = (text: string): string => {
  if (!text || typeof text !== 'string') return '';
  let result = text.trim();
  // 1. Remove repeated consecutive single words: "привет привет" -> "привет"
  result = result.replace(/\b([a-zA-Zа-яА-ЯёЁ0-9_-]+)(?:\s+\1\b)+/gi, '$1');
  // 2. Remove repeated consecutive phrases (2-3 words): "купить хлеб купить хлеб" -> "купить хлеб"
  result = result.replace(/\b([a-zA-Zа-яА-ЯёЁ0-9_-]+(?:\s+[a-zA-Zа-яА-ЯёЁ0-9_-]+){1,2})(?:\s+\1\b)+/gi, '$1');
  // 3. Normalize spaces
  return result.replace(/\s{2,}/g, ' ').trim();
};

const extractErrorMessage = (error: any): string => {
  if (!error) return '';
  if (typeof error === 'string') return error;
  const parts: string[] = [];
  if (error.message) parts.push(String(error.message));
  if (error.status) parts.push(String(error.status));
  if (error.code) parts.push(String(error.code));
  if (error.error?.message) parts.push(String(error.error.message));
  if (error.error?.status) parts.push(String(error.error.status));
  if (error.error?.code) parts.push(String(error.error.code));
  try {
    const serialized = JSON.stringify(error);
    if (serialized && serialized !== '{}') parts.push(serialized);
  } catch {}
  if (parts.length === 0) parts.push(String(error));
  return parts.join(' ');
};

export const isFatalClientError = (error: any): boolean => {
  const msg = extractErrorMessage(error);
  const upper = msg.toUpperCase();
  if (msg.includes('API Key missing')) return true;
  if (msg.includes('400') || upper.includes('INVALID_ARGUMENT')) return true;
  if (msg.includes('401') || upper.includes('UNAUTHENTICATED')) return true;
  if (msg.includes('403') || upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID')) return true;
  return false;
};

export const isQuotaError = (error: any): boolean => {
  const msg = extractErrorMessage(error);
  const upper = msg.toUpperCase();
  return (
    msg.includes('429') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA EXCEEDED') ||
    upper.includes('RATE_LIMIT') ||
    upper.includes('RATE LIMIT')
  );
};

export const isModelNotFoundError = (error: any): boolean => {
  const msg = extractErrorMessage(error);
  const upper = msg.toUpperCase();
  return msg.includes('404') || upper.includes('NOT_FOUND') || upper.includes('NOT FOUND');
};

export const isTransientServerError = (error: any): boolean => {
  if (isFatalClientError(error)) return false;
  const msg = extractErrorMessage(error);
  const upper = msg.toUpperCase();
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('504') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('"STATUS":"INTERNAL"') ||
    upper.includes('FAILED TO FETCH') ||
    upper.includes('NETWORKERROR') ||
    upper.includes('NETWORK ERROR') ||
    upper.includes('FETCH FAILED') ||
    upper.includes('LOAD FAILED') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('SOCKET HANG UP')
  );
};

export interface RetryAndFallbackOptions {
  primaryModel?: string;
  fallbackModel?: string;
  maxRetries?: number;
  retryDelaysMs?: number[];
  label?: string;
  silentLog?: boolean;
}

const getJitteredDelayMs = (baseMs: number): number => {
  const jitter = Math.floor(200 + Math.random() * 301);
  return baseMs + jitter;
};

export const withRetryAndFallback = async <T>(
  operation: (model: string, isFallback: boolean) => Promise<T>,
  options: RetryAndFallbackOptions = {}
): Promise<T> => {
  const primaryModel = options.primaryModel || PRIMARY_MODEL;
  const fallbackModel = options.fallbackModel || FALLBACK_MODEL;
  const maxRetries = options.maxRetries ?? 2;
  const retryDelaysMs = options.retryDelaysMs || [1200, 2500];
  const label = options.label || 'Gemini';
  const silentLog = options.silentLog ?? false;

  let lastError: any = null;
  let shouldFallback = false;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation(primaryModel, false);
    } catch (err: any) {
      lastError = err;

      if (isFatalClientError(err)) {
        throw err;
      }

      if (isQuotaError(err)) {
        shouldFallback = true;
        if (!silentLog) {
          const msg = `[${label}] Исчерпана квота (429) на ${primaryModel}. Переключение на ${fallbackModel}.`;
          console.warn(msg, err);
          logger.log('Gemini', msg, 'warning');
        }
        break;
      }

      if (isModelNotFoundError(err)) {
        shouldFallback = true;
        if (!silentLog) {
          const msg = `[${label}] Модель ${primaryModel} недоступна (404). Переключение на ${fallbackModel}.`;
          console.warn(msg, err);
          logger.log('Gemini', msg, 'warning');
        }
        break;
      }

      if (isTransientServerError(err)) {
        if (attempt < maxRetries) {
          const baseDelay = retryDelaysMs[attempt] ?? retryDelaysMs[retryDelaysMs.length - 1] ?? 2500;
          const totalDelay = getJitteredDelayMs(baseDelay);
          if (!silentLog) {
            const msg = `[${label}] Временная ошибка (${primaryModel}), повтор ${attempt + 1}/${maxRetries} через ${totalDelay} мс...`;
            console.warn(msg, err);
            logger.log('Gemini', msg, 'warning');
          }
          await new Promise((resolve) => setTimeout(resolve, totalDelay));
          continue;
        } else {
          shouldFallback = true;
          if (!silentLog) {
            const msg = `[${label}] ${primaryModel} недоступна после ${maxRetries} повторов. Переключение на резервную модель ${fallbackModel}.`;
            console.warn(msg, err);
            logger.log('Gemini', msg, 'warning');
          }
          break;
        }
      }

      throw err;
    }
  }

  if (shouldFallback && fallbackModel && fallbackModel !== primaryModel) {
    try {
      const result = await operation(fallbackModel, true);
      if (!silentLog) {
        const okMsg = `[${label}] Запрос успешно выполнен через резервную модель ${fallbackModel}.`;
        console.info(okMsg);
        logger.log('Gemini', okMsg, 'info');
      }
      return result;
    } catch (fallbackErr: any) {
      if (!isFatalClientError(fallbackErr) && isTransientServerError(fallbackErr)) {
        const retryDelay = getJitteredDelayMs(1200);
        if (!silentLog) {
          const retryMsg = `[${label}] Временная ошибка на ${fallbackModel}, повтор через ${retryDelay} мс...`;
          console.warn(retryMsg, fallbackErr);
          logger.log('Gemini', retryMsg, 'warning');
        }
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
        return await operation(fallbackModel, true);
      }
      throw fallbackErr;
    }
  }

  throw lastError;
};

export const parseGeminiErrorMessage = (error: any): string => {
  if (!error) return "Неизвестная ошибка";
  const raw = error.message || (typeof error === 'string' ? error : JSON.stringify(error));
  
  try {
    let parsed: any = null;
    if (typeof raw === 'string' && raw.includes('{')) {
      parsed = JSON.parse(raw);
    }
    if (parsed && typeof parsed.error === 'string' && parsed.error.includes('{')) {
      parsed = JSON.parse(parsed.error);
    }
    const err = parsed?.error || parsed;
    if (err) {
      if (
        err.code === 503 ||
        err.status === 'UNAVAILABLE' ||
        (err.message && (String(err.message).includes('503') || String(err.message).toLowerCase().includes('overloaded')))
      ) {
        return "Серверы модели временно перегружены (503). Пожалуйста, повторите отправку через пару секунд.";
      }
      if (err.code === 429 || err.status === 'RESOURCE_EXHAUSTED') {
        return "Превышен лимит запросов к модели (ошибка 429). Пожалуйста, подождите немного.";
      }
      if (err.message && typeof err.message === 'string') {
        const cleanMsg = err.message.replace(/\{[\s\S]*\}/, '').trim();
        if (cleanMsg) return cleanMsg;
      }
    }
  } catch {}

  if (
    raw.includes('503') ||
    raw.includes('high demand') ||
    raw.includes('UNAVAILABLE') ||
    raw.toLowerCase().includes('overloaded')
  ) {
    return "Серверы модели временно перегружены (503). Пожалуйста, повторите отправку через пару секунд.";
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return "Превышен лимит запросов (ошибка 429). Пожалуйста, подождите немного.";
  }
  return raw;
};

/**
 * Очищает историю чата от системных ошибок и обеспечивает строгое чередование user -> model,
 * чтобы контекст не засорялся и не ломал вызовы Gemini 4 Hydrogen.
 */
export const sanitizeChatHistory = (messages: ChatMessage[] = []): { role: 'user' | 'model'; parts: { text: string }[] }[] => {
  const validMessages = messages.filter((m) => {
    if (!m || !m.content || !m.content.trim()) return false;
    if (m.id && m.id.startsWith('err-')) return false;
    const text = m.content.trim();
    if (
      text.startsWith('Ошибка ответа ассистента:') ||
      text.startsWith('⚠️ API-ключ') ||
      text === 'Сервер долго не отвечает. Попробуйте еще раз.'
    ) {
      return false;
    }
    return true;
  });

  // Берем последние 24 сообщения для быстрого отклика без перегрузки контекста
  const recent = validMessages.slice(-24);
  const alternating: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];

  for (const msg of recent) {
    const role: 'user' | 'model' = msg.role === 'model' ? 'model' : 'user';
    const text = formatMessageWithQuote(msg.content, msg.quoteContext);
    if (alternating.length === 0) {
      // История в Gemini Chat должна начинаться с 'user'
      if (role === 'user') {
        alternating.push({ role, parts: [{ text }] });
      }
    } else {
      const prev = alternating[alternating.length - 1];
      if (prev.role === role) {
        // Объединяем подряд идущие сообщения одной роли
        prev.parts[0].text += `\n\n${text}`;
      } else {
        alternating.push({ role, parts: [{ text }] });
      }
    }
  }

  // Если последнее сообщение в истории осталось от 'user' (без ответа модели), убираем его из history,
  // так как текущее сообщение пользователя отправляется отдельно через sendMessageStream
  if (alternating.length > 0 && alternating[alternating.length - 1].role === 'user') {
    alternating.pop();
  }

  return alternating;
};

const disabledStreamingKeys = new Set<string>();

const isProxyStreamingDisabledError = (err: any): boolean => {
  if (!err) return false;
  let combined = '';
  try {
    combined = [
      err.message,
      err.status,
      err.code,
      typeof err === 'string' ? err : JSON.stringify(err),
      String(err)
    ]
      .filter(Boolean)
      .join(' ');
  } catch {
    combined = String(err?.message || err);
  }
  return (
    combined.includes('PROXY_GENERATION_DISABLED') ||
    combined.includes('streamGenerateContent is not supported') ||
    (combined.includes('streamGenerateContent') && combined.includes('not supported'))
  );
};

export const createMentorChat = (
  context: any,
  modelPreference: GeminiModel | 'flash-fallback' = 'flash',
  options?: { disableTools?: boolean }
): Chat => {
  const keyInfo = resolveApiKeyInfo();
  if (!keyInfo.apiKey) throw new Error("API Key missing");
  
  const ai = createGenAI(undefined, { silentLog: true });
  
  const SYSTEM_INSTRUCTION = buildUnifiedSystemContext({
    ...context,
    isLive: false,
    includeRecentMessages: false
  });

  let activeModelName = PRIMARY_MODEL;
  let baseThinkingConfig: { thinkingLevel: ThinkingLevel } | undefined = {
    thinkingLevel: ThinkingLevel.LOW
  };

  if (modelPreference === 'pro') {
    activeModelName = PRIMARY_MODEL;
    baseThinkingConfig = { thinkingLevel: ThinkingLevel.MEDIUM };
  } else if (modelPreference === 'flash-fallback') {
    activeModelName = FALLBACK_MODEL;
    baseThinkingConfig = undefined;
  }

  const buildConfigForModel = (targetModel: string) => {
    const cfg: any = {
      systemInstruction: SYSTEM_INSTRUCTION,
      safetySettings: SAFETY_SETTINGS,
    };

    if (!options?.disableTools) {
      cfg.tools = [{ functionDeclarations: UNIFIED_AI_TOOLS }];
    }

    if (baseThinkingConfig && targetModel === PRIMARY_MODEL) {
      cfg.thinkingConfig = baseThinkingConfig;
    }

    return cfg;
  };

  const initialHistory = sanitizeChatHistory(context.history || []);

  let activeChat: Chat = ai.chats.create({
    model: activeModelName,
    history: initialHistory.length > 0 ? initialHistory : undefined,
    config: buildConfigForModel(activeModelName)
  });

  const recreateChat = (targetModel: string, historyToRestore: any[]) => {
    activeModelName = targetModel;
    activeChat = ai.chats.create({
      model: targetModel,
      history: historyToRestore.length > 0 ? historyToRestore : undefined,
      config: buildConfigForModel(targetModel)
    });
    return activeChat;
  };

  const sendMessageWithRetryAndFallback = async (
    params: Parameters<Chat['sendMessage']>[0]
  ): Promise<GenerateContentResponse> => {
    const preCallHistory = activeChat.getHistory(true).slice();
    let isFirstAttempt = true;

    return withRetryAndFallback(
      async (targetModel) => {
        if (!isFirstAttempt || targetModel !== activeModelName) {
          recreateChat(targetModel, preCallHistory);
        }
        isFirstAttempt = false;
        logGeminiRequestRoute(resolveApiKeyInfo());
        return await activeChat.sendMessage(params);
      },
      {
        primaryModel: activeModelName,
        fallbackModel: FALLBACK_MODEL,
        label: 'MentorChat.sendMessage'
      }
    );
  };

  const sendMessageStreamWithFallback = async (
    params: Parameters<Chat['sendMessageStream']>[0]
  ): Promise<AsyncGenerator<GenerateContentResponse>> => {
    const currentKeyInfo = resolveApiKeyInfo();
    const preCallHistory = activeChat.getHistory(true).slice();

    if (disabledStreamingKeys.has(currentKeyInfo.apiKey)) {
      const response = await sendMessageWithRetryAndFallback(params);
      return (async function* () {
        yield response;
      })();
    }

    let isFirstAttempt = true;

    const streamBootstrap = await withRetryAndFallback<{
      mode: 'stream' | 'unary';
      firstChunk?: GenerateContentResponse;
      firstDone?: boolean;
      iterator?: AsyncIterator<GenerateContentResponse>;
      unaryResponse?: GenerateContentResponse;
    }>(
      async (targetModel) => {
        if (!isFirstAttempt || targetModel !== activeModelName) {
          recreateChat(targetModel, preCallHistory);
        }
        isFirstAttempt = false;
        logGeminiRequestRoute(resolveApiKeyInfo());

        try {
          const rawStream = await activeChat.sendMessageStream(params);
          const iterator = rawStream[Symbol.asyncIterator]();
          const first = await iterator.next();
          return {
            mode: 'stream',
            firstChunk: first.value,
            firstDone: first.done,
            iterator
          };
        } catch (err: any) {
          if (isProxyStreamingDisabledError(err)) {
            disabledStreamingKeys.add(currentKeyInfo.apiKey);
            logger.log(
              'System',
              'Потоковая генерация отключена прокси-средой — переключение на унарный generateContent.',
              'warning'
            );
            recreateChat(targetModel, preCallHistory);
            const unaryResponse = await activeChat.sendMessage(params);
            return {
              mode: 'unary',
              unaryResponse
            };
          }
          throw err;
        }
      },
      {
        primaryModel: activeModelName,
        fallbackModel: FALLBACK_MODEL,
        label: 'MentorChat.sendMessageStream'
      }
    );

    if (streamBootstrap.mode === 'unary') {
      return (async function* () {
        if (streamBootstrap.unaryResponse) {
          yield streamBootstrap.unaryResponse;
        }
      })();
    }

    return (async function* () {
      let hasYieldedMeaningfulChunk = false;

      const isMeaningfulChunk = (chunk?: GenerateContentResponse) =>
        Boolean(chunk && ((chunk.text && chunk.text.length > 0) || (chunk.functionCalls && chunk.functionCalls.length > 0)));

      if (!streamBootstrap.firstDone && streamBootstrap.firstChunk) {
        if (isMeaningfulChunk(streamBootstrap.firstChunk)) {
          hasYieldedMeaningfulChunk = true;
        }
        yield streamBootstrap.firstChunk;
      }

      if (streamBootstrap.firstDone || !streamBootstrap.iterator) {
        return;
      }

      try {
        while (true) {
          const next = await streamBootstrap.iterator.next();
          if (next.done) break;
          if (next.value) {
            if (isMeaningfulChunk(next.value)) {
              hasYieldedMeaningfulChunk = true;
            }
            yield next.value;
          }
        }
      } catch (err: any) {
        if (
          !hasYieldedMeaningfulChunk &&
          (isProxyStreamingDisabledError(err) || isTransientServerError(err) || isQuotaError(err) || isModelNotFoundError(err))
        ) {
          if (isProxyStreamingDisabledError(err)) {
            disabledStreamingKeys.add(currentKeyInfo.apiKey);
            logger.log(
              'System',
              'Потоковая генерация отключена прокси-средой — переключение на унарный generateContent.',
              'warning'
            );
          } else {
            const msg = `[MentorChat.sendMessageStream] Обрыв стрима до получения первых чанков. Переключение на ${FALLBACK_MODEL}.`;
            console.warn(msg, err);
            logger.log('Gemini', msg, 'warning');
          }
          const targetFallbackModel = isProxyStreamingDisabledError(err) ? activeModelName : FALLBACK_MODEL;
          recreateChat(targetFallbackModel, preCallHistory);
          const response = await activeChat.sendMessage(params);
          yield response;
          return;
        }
        throw err;
      }
    })();
  };

  return new Proxy(activeChat, {
    get(_target, prop) {
      if (prop === 'sendMessage') {
        return sendMessageWithRetryAndFallback;
      }
      if (prop === 'sendMessageStream') {
        return sendMessageStreamWithFallback;
      }
      const value = Reflect.get(activeChat, prop, activeChat);
      if (typeof value === 'function') {
        return value.bind(activeChat);
      }
      return value;
    }
  });
};

export const generateToolFollowUpResponse = async (params: {
  userMessage: string;
  history?: ChatMessage[];
  toolExecutions: {
    name: string;
    args: any;
    result: { success: boolean; message: string; data?: any };
  }[];
}): Promise<string> => {
  const apiKey = getApiKey();
  if (!apiKey || params.toolExecutions.length === 0) return '';

  const ai = createGenAI();
  const SYSTEM_INSTRUCTION = generateStaticSystemInstruction(false);
  const history = sanitizeChatHistory(params.history || []);

  const toolResultsPayload = params.toolExecutions.map(exec => ({
    tool: exec.name,
    args: exec.args,
    success: exec.result.success,
    message: exec.result.message,
    data: exec.result.data ?? null
  }));

  const promptText = [
    params.userMessage ? `Запрос пользователя: ${params.userMessage}` : '',
    'Результаты выполненных инструментов (functionResponse):',
    JSON.stringify(toolResultsPayload, null, 2),
    'На основе этих полных данных сформулируй живой, понятный и содержательный финальный ответ пользователю на русском языке. Озвучь суть и конкретные детали найденных записей (задач, заметок, событий, фактов), не ограничиваясь технической фразой о количестве найденных записей.'
  ]
    .filter(Boolean)
    .join('\n\n');

  const contents = [
    ...history,
    { role: 'user' as const, parts: [{ text: promptText }] }
  ];

  const response = await withRetryAndFallback(
    (model, isFallback) =>
      ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          safetySettings: SAFETY_SETTINGS,
          ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } })
        }
      }),
    {
      primaryModel: PRIMARY_MODEL,
      fallbackModel: FALLBACK_MODEL,
      label: 'generateToolFollowUpResponse'
    }
  );

  trackGlobalTokens(response.usageMetadata?.totalTokenCount);
  return response.text?.trim() || '';
};

export const trackGlobalTokens = (totalTokenCount?: number) => {
  if (!totalTokenCount) return;
  const current = parseInt(localStorage.getItem('sb_total_tokens') || '0');
  const val = current + totalTokenCount;
  localStorage.setItem('sb_total_tokens', val.toString());
  window.dispatchEvent(new CustomEvent('tokens_updated', { detail: val }));
};

export const cleanTextForTTS = (text: string): string => {
  if (!text || typeof text !== 'string') return '';
  let cleaned = text
    .replace(/```[\s\S]*?```/g, ' ') // remove code blocks
    .replace(/`([^`]+)`/g, '$1') // inline code
    .replace(/[*_~#]/g, '') // markdown asterisks and hash headers
    .replace(/^>\s*/gm, '') // blockquotes
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // link labels
    .replace(/https?:\/\/\S+/g, '') // links
    .replace(/[✓✔⚠️❌]/g, '') // tool status symbols
    .replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|\uFE0F/gu, '') // emoji
    .replace(/\s+/g, ' ')
    .trim();

  // If the message was only inside a code block, keep the text inside the code block
  if (!cleaned && text.trim()) {
    cleaned = text
      .replace(/```[a-zA-Z]*\n?/g, '')
      .replace(/```/g, '')
      .replace(/[*_~#`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return cleaned;
};

export const VALID_VOICES = [
  'Aoede', 'Kore', 'Zephyr', 'Autonoe', 'Callirrhoe', 'Erinome', 'Laomedeia'
];

export type VoicePresetId = 'intimate' | 'whisper' | 'emotional' | 'super_intimate';

export interface VoicePreset {
  id: VoicePresetId;
  label: string;
  subtitle: string;
  voice: string;
  style: string;
  speed: number;
  pitch: number;
  volume: number;
  color: string;
}

export const VOICE_PRESETS: VoicePreset[] = [
  {
    id: 'intimate',
    label: 'Интимный',
    subtitle: 'Мягкий, бархатный и тёплый женский тембр (Kore)',
    voice: 'Kore',
    style: 'Warm, intimate, velvet, tender and close-mic female voice',
    speed: 0.94,
    pitch: -60,
    volume: 1.15,
    color: 'bg-rose-400'
  },
  {
    id: 'whisper',
    label: 'Шёпот',
    subtitle: 'Тихий, нежный, обволакивающий шёпот на ушко (Zephyr)',
    voice: 'Zephyr',
    style: 'Soft, gentle, breathy female whisper right into the ear, ASMR style',
    speed: 0.88,
    pitch: -100,
    volume: 1.25,
    color: 'bg-teal-400'
  },
  {
    id: 'emotional',
    label: 'Яркий эмоциональный',
    subtitle: 'Живой, страстный и выразительный женский голос (Autonoe)',
    voice: 'Autonoe',
    style: 'Bright, expressive, lively, deeply emotional and enthusiastic female voice',
    speed: 1.03,
    pitch: 30,
    volume: 1.1,
    color: 'bg-amber-400'
  },
  {
    id: 'super_intimate',
    label: 'Супер интимный',
    subtitle: 'Чувственный, томный и максимально близкий голос (Callirrhoe)',
    voice: 'Callirrhoe',
    style: 'Deeply sensual, languid, ultra-intimate, seductive and breathless close-up female voice',
    speed: 0.86,
    pitch: -140,
    volume: 1.3,
    color: 'bg-pink-500'
  }
];

export const sanitizeFemaleVoice = (voiceName?: string | null): string => {
  if (voiceName && VALID_VOICES.includes(voiceName)) {
    return voiceName;
  }
  return 'Aoede';
};

// In-memory LRU cache for synthesized TTS audio (prevents redundant API calls on replay)
const ttsAudioCache = new Map<string, string>();
const MAX_TTS_CACHE_ENTRIES = 40;

const getCachedTTS = (key: string): string | null => {
  return ttsAudioCache.get(key) || null;
};

const setCachedTTS = (key: string, base64Audio: string) => {
  if (ttsAudioCache.size >= MAX_TTS_CACHE_ENTRIES) {
    const firstKey = ttsAudioCache.keys().next().value;
    if (firstKey) ttsAudioCache.delete(firstKey);
  }
  ttsAudioCache.set(key, base64Audio);
};

// Track 429 rate-limit cooldowns per TTS model so we immediately route to working engines
const ttsModelCooldowns = new Map<string, number>();

const isModelCoolingDown = (modelName: string): boolean => {
  const until = ttsModelCooldowns.get(modelName);
  if (until && Date.now() < until) return true;
  if (typeof sessionStorage !== 'undefined') {
    const stored = sessionStorage.getItem(`sb_tts_cooldown_${modelName}`);
    if (stored && Date.now() < Number(stored)) {
      ttsModelCooldowns.set(modelName, Number(stored));
      return true;
    }
  }
  return false;
};

const markModelCooldown = (modelName: string, errMessage: string) => {
  // If daily free-tier quota is hit, cool down for 30 mins; otherwise 2 mins
  const isDailyQuota = errMessage.includes('PerDay') || errMessage.includes('per day');
  const until = Date.now() + (isDailyQuota ? 30 * 60 * 1000 : 2 * 60 * 1000);
  ttsModelCooldowns.set(modelName, until);
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(`sb_tts_cooldown_${modelName}`, String(until));
    } catch {}
  }
};

/**
 * Упаковывает сырые PCM-чанки (24kHz, 16-bit, mono, little-endian) в полноценный WAV (base64).
 */
export const wrapPcmChunksAsWavBase64 = (pcmChunks: Uint8Array[], sampleRate: number = 24000): string => {
  const totalLen = pcmChunks.reduce((acc, c) => acc + c.byteLength, 0);
  const wav = new Uint8Array(44 + totalLen);
  const view = new DataView(wav.buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
  view.setUint16(20, 1, true);  // AudioFormat (1 = PCM)
  view.setUint16(22, 1, true);  // NumChannels (1 = mono)
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, sampleRate * 2, true); // ByteRate (SampleRate * NumChannels * BitsPerSample/8)
  view.setUint16(32, 2, true);  // BlockAlign (NumChannels * BitsPerSample/8)
  view.setUint16(34, 16, true); // BitsPerSample
  writeStr(36, 'data');
  view.setUint32(40, totalLen, true);

  let offset = 44;
  for (const chunk of pcmChunks) {
    wav.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let binary = '';
  const len = wav.byteLength;
  for (let i = 0; i < len; i += 8192) {
    const slice = wav.subarray(i, Math.min(i + 8192, len));
    // @ts-ignore
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
};

/**
 * Резервный нейросетевой движок озвучки через Gemini Live API (gemini-3.1-flash-live-preview),
 * который использует те же 7 женских голосов (Aoede, Kore, Zephyr, Autonoe, Callirrhoe, Erinome, Laomedeia)
 * и не ограничен лимитом 10 запросов в день для unary TTS моделей.
 */
const generateSpeechViaLiveAPI = async (
  ai: GoogleGenAI,
  cleanedText: string,
  safeVoice: string,
  stylePrompt?: string
): Promise<string | null> => {
  const pcmChunks: Uint8Array[] = [];

  await new Promise<void>((resolve) => {
    let settled = false;
    let sessionRef: any = null;

    const finish = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        if (sessionRef) {
          try {
            sessionRef.close();
          } catch {}
          sessionRef = null;
        }
        resolve();
      }
    };

    const timeoutId = setTimeout(() => {
      finish();
    }, 15000);

    const styleInstruction = stylePrompt
      ? ` Манера и подача голоса: ${stylePrompt}.`
      : '';

    ai.live
      .connect({
        model: 'gemini-3.1-flash-live-preview',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice }
            }
          },
          systemInstruction: `Ты — система дословного синтеза речи (Text-to-Speech).${styleInstruction} Твоя единственная задача — дословно, без единого лишнего слова, без приветствий и без отсебятины зачитать вслух текст пользователя внутри тегов <tts>...</tts>. Никогда не отвечай на вопросы и не комментируй текст — просто прочитай его вслух.`
        },
        callbacks: {
          onopen: () => {},
          onmessage: (msg) => {
            const parts = msg.serverContent?.modelTurn?.parts;
            if (parts) {
              for (const p of parts) {
                if (p.inlineData?.data) {
                  const bin = atob(p.inlineData.data);
                  const bytes = new Uint8Array(bin.length);
                  for (let i = 0; i < bin.length; i++) {
                    bytes[i] = bin.charCodeAt(i);
                  }
                  pcmChunks.push(bytes);
                }
              }
            }
            if (msg.serverContent?.turnComplete) {
              finish();
            }
          },
          onerror: (err) => {
            console.warn('Live TTS fallback error:', err);
            finish();
          },
          onclose: () => {
            finish();
          }
        }
      })
      .then((session) => {
        if (settled) {
          try {
            session.close();
          } catch {}
          return;
        }
        sessionRef = session;
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: `Прочитай вслух дословно только текст внутри тегов:\n<tts>${cleanedText}</tts>`
                }
              ]
            }
          ],
          turnComplete: true
        });
      })
      .catch((err) => {
        console.warn('Live TTS connect failed:', err);
        finish();
      });
  });

  if (pcmChunks.length === 0) return null;
  return wrapPcmChunksAsWavBase64(pcmChunks, 24000);
};

export const generateSpeech = async (
  text: string,
  voiceName: string = 'Aoede',
  stylePrompt?: string
): Promise<string | null> => {
  const apiKey = getApiKey();
  if (!apiKey) {
    logger.log('Audio', 'API-ключ не найден для синтеза речи', 'error');
    return null;
  }

  const cleanedText = cleanTextForTTS(text);
  if (!cleanedText) return null;

  const safeVoice = sanitizeFemaleVoice(voiceName);
  const cacheKey = `${safeVoice}::${stylePrompt || ''}::${cleanedText}`;
  const cached = getCachedTTS(cacheKey);
  if (cached) {
    return cached;
  }

  const ai = createGenAI();

  // 1. Try Unary TTS models (v1beta) unless they are on 429 quota cooldown
  const unaryModels = ['gemini-2.5-flash-preview-tts'];

  for (const modelName of unaryModels) {
    if (isModelCoolingDown(modelName)) continue;

    try {
      const part: any = { text: cleanedText };
      if (stylePrompt) {
        part.speechMetadata = { style: stylePrompt };
      }

      const response = await ai.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [part] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice }
            }
          }
        }
      });

      const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (audioData) {
        setCachedTTS(cacheKey, audioData);
        return audioData;
      }
    } catch (e: any) {
      const msg = e?.message || String(e);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Quota exceeded')) {
        markModelCooldown(modelName, msg);
        continue;
      }
      // If speechMetadata caused a 400 error, retry once without speechMetadata on the same model
      if (stylePrompt && (msg.includes('400') || msg.includes('INVALID_ARGUMENT'))) {
        try {
          const fallbackRes = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: [{ text: cleanedText }] }],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: safeVoice }
                }
              }
            }
          });
          const audioData = fallbackRes.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (audioData) {
            setCachedTTS(cacheKey, audioData);
            return audioData;
          }
        } catch (retryErr: any) {
          const retryMsg = retryErr?.message || String(retryErr);
          if (retryMsg.includes('429') || retryMsg.includes('RESOURCE_EXHAUSTED')) {
            markModelCooldown(modelName, retryMsg);
          }
        }
      }
    }
  }

  // 2. High-quota neural fallback via Gemini Live Audio API (same female voice & style)
  for (let liveAttempt = 1; liveAttempt <= 2; liveAttempt++) {
    try {
      const liveWav = await generateSpeechViaLiveAPI(ai, cleanedText, safeVoice, stylePrompt);
      if (liveWav) {
        setCachedTTS(cacheKey, liveWav);
        return liveWav;
      }
    } catch (liveErr) {
      console.warn(`Live TTS attempt ${liveAttempt} failed:`, liveErr);
    }
  }

  return null;
};

export const generateProactiveMessage = async (context: any) => {
  const apiKey = getApiKey();
  if (!apiKey) return null;

  const ai = createGenAI();
  const timeOfDay = new Date().getHours();
  let timeContext = "день";
  if (timeOfDay < 12) timeContext = "утро";
  else if (timeOfDay > 18) timeContext = "вечер";

  const prompt = `Пользователь: ${context.userName}. Время: ${timeContext}. Напиши ОДНО приветствие (макс 6 слов). Живое, дерзкое или теплое.`;

  try {
    const response = await withRetryAndFallback(
      (model, isFallback) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            safetySettings: SAFETY_SETTINGS,
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } })
          }
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'generateProactiveMessage'
      }
    );
    trackGlobalTokens(response.usageMetadata?.totalTokenCount);
    return response.text;
  } catch {
    return null;
  }
};

export const getSystemAnalysis = async (tasks: Task[], habits: Habit[], journal: JournalEntry[]) => {
  const apiKey = getApiKey();
  if (!apiKey) return {};

  const ai = createGenAI();
  const journalLog = journal.slice(0, 14).map(j => `Date: ${j.date}, Mood: ${j.mood}, Text: ${j.content}`).join('\n');
  const contents = `
        Данные пользователя:
        Задачи: ${tasks.length} всего.
        Дневник: ${journalLog}
        Верни JSON: { "status": "короткий статус", "insight": "одно предложение инсайта", "focusArea": "одно слово-фокус" }
      `;
  const schema = {
    type: Type.OBJECT,
    properties: { status: { type: Type.STRING }, insight: { type: Type.STRING }, focusArea: { type: Type.STRING } },
    required: ["status", "insight", "focusArea"]
  };

  try {
    const response = await withRetryAndFallback(
      (model, isFallback) =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            responseMimeType: "application/json",
            responseSchema: schema,
            safetySettings: SAFETY_SETTINGS,
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } })
          }
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'getSystemAnalysis'
      }
    );
    trackGlobalTokens(response.usageMetadata?.totalTokenCount);
    return JSON.parse(response.text || "{}");
  } catch {
    return {};
  }
};

export const fixGrammar = async (text: string) => {
  const apiKey = getApiKey();
  if (!apiKey || text.length < 2) return text;
  const ai = createGenAI();
  try {
    const response = await withRetryAndFallback(
      (model, isFallback) =>
        ai.models.generateContent({
          model,
          contents: `Fix grammar. Return ONLY fixed text. Text: "${text}"`,
          config: {
            safetySettings: SAFETY_SETTINGS,
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } })
          }
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'fixGrammar'
      }
    );
    return response.text?.trim() || text;
  } catch {
    return text;
  }
};

export const polishText = async (text: string): Promise<string> => {
  const apiKey = getApiKey();
  if (!apiKey || text.length < 2) return text;
  
  const ai = createGenAI();
  const prompt = `
    Ты редактор текста.
    Твоя задача: 
    1. УДАЛИТЬ повторяющиеся слова и фразы.
    2. Исправить пунктуацию, орфографию и регистр.
    3. Убрать слова-паразиты.
    4. Сделай текст читаемым и естественным, но НЕ меняй смысл.
    
    Входной текст: "${text}"
    
    Верни ТОЛЬКО исправленный текст без кавычек и комментариев.
  `;
  try {
    const response = await withRetryAndFallback(
      (model, isFallback) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            safetySettings: SAFETY_SETTINGS,
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } })
          }
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'polishText'
      }
    );
    trackGlobalTokens(response.usageMetadata?.totalTokenCount);
    return response.text?.trim() || text;
  } catch {
    return text;
  }
};

export const refineTextFragment = async (
  fullMessage: string,
  selectedText: string,
  mode: 'shorter' | 'longer' | 'custom',
  customInstruction?: string
): Promise<string> => {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('API Key missing');
  if (!selectedText || !selectedText.trim()) return selectedText;

  const ai = createGenAI();

  let taskDescription = '';
  if (mode === 'shorter') {
    taskDescription =
      'Сократи выделенный фрагмент, сделав его более сжатым, ёмким и лаконичным, сохранив ключевой смысл.';
  } else if (mode === 'longer') {
    taskDescription =
      'Расширь и дополни выделенный фрагмент полезными деталями, аргументами или более развёрнутой формулировкой, органично вписывающейся в остальное сообщение.';
  } else {
    const instr = (customInstruction || '').trim();
    taskDescription = instr
      ? `Измени выделенный фрагмент согласно инструкции пользователя: "${instr}".`
      : 'Улучши формулировку выделенного фрагмента, сохранив смысл и стиль.';
  }

  const prompt = `Ты — точный текстовый редактор. Тебе дан полный текст сообщения и выделенный в нём фрагмент, который нужно заменить на месте (in-place).

Задача: ${taskDescription}

Правила (СТРОГО):
1. Верни ТОЛЬКО переписанный фрагмент на замену выделенному тексту.
2. Запрещены любые вводные фразы («Вот обновлённый вариант:», «Конечно:» и т.п.), пояснения, комментарии и обрамляющие кавычки, если их не было в исходном фрагменте.
3. Полностью сохрани стиль, тон, язык, форматирование и смысловую связность с остальным сообщением.

Полное сообщение для контекста:
"""
${fullMessage}
"""

Выделенный фрагмент для замены:
"""
${selectedText}
"""`;

  const response = await withRetryAndFallback(
    (model, isFallback) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          safetySettings: SAFETY_SETTINGS,
          ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } })
        }
      }),
    {
      primaryModel: PRIMARY_MODEL,
      fallbackModel: FALLBACK_MODEL,
      label: 'refineTextFragment'
    }
  );

  trackGlobalTokens(response.usageMetadata?.totalTokenCount);
  let refined = (response.text || '').trim();

  if (
    refined.length >= 2 &&
    ((refined.startsWith('"') &&
      refined.endsWith('"') &&
      !(selectedText.startsWith('"') && selectedText.endsWith('"'))) ||
      (refined.startsWith('«') &&
        refined.endsWith('»') &&
        !(selectedText.startsWith('«') && selectedText.endsWith('»'))))
  ) {
    refined = refined.slice(1, -1).trim();
  }

  return refined || selectedText;
};

export const transcribeAudio = async (base64Audio: string, mimeType: string): Promise<string> => {
  try {
    const apiKey = getApiKey();
    if (!apiKey) throw new Error("API Key missing");
    const ai = createGenAI();

    const cleanMimeType = (mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    const promptText = 'Транскрибируй русскую речь из этого аудио точно и дословно. Верни ТОЛЬКО распознанный текст без лишних комментариев, пояснений и кавычек. Если на записи тишина, неразборчивый шум или нет слов, верни пустую строку или слово ТИШИНА.';

    const audioPart = {
      inlineData: {
        mimeType: cleanMimeType,
        data: base64Audio
      }
    };
    const textPart = { text: promptText };
    const requestContents = [audioPart, textPart];

    const response = await withRetryAndFallback(
      (model, isFallback) =>
        ai.models.generateContent({
          model,
          contents: requestContents,
          ...(isFallback ? {} : { config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } })
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'transcribeAudio'
      }
    );

    trackGlobalTokens(response.usageMetadata?.totalTokenCount);
    const transcribedText = response.text || '';

    const trimmed = (transcribedText || '').trim();
    if (trimmed.toUpperCase() === 'ТИШИНА' || trimmed.toUpperCase() === '[ТИШИНА]' || trimmed === '""') {
      return '';
    }

    return cleanDuplicateWords(trimmed);
  } catch (error: any) {
    console.error("❌ Ошибка Gemini transcribeAudio:", error);
    throw error;
  }
};

export const generateSessionSummary = async (transcript: ChatMessage[]): Promise<string> => {
  if (!transcript || transcript.length === 0) return "";

  const apiKey = getApiKey();
  if (!apiKey) return "";

  const ai = createGenAI();
  const conversationText = transcript.map(m => `${m.role === 'user' ? 'User' : 'Serafim'}: ${m.content}`).join('\n');

  const prompt = `
  Ты — ассистент, который подводит итоги голосовой сессии.
  Твоя задача: Сжать этот диалог в короткий, информативный конспект (summary).
  
  Правила:
  1. Пиши от третьего лица ("Пользователь обсудил...", "Серафим создал задачу...").
  2. Выдели главные темы и принятые решения.
  3. Если были созданы задачи или заметки, обязательно упомяни их.
  4. Будь краток. Максимум 3-4 предложения.
  5. Язык: Русский.

  Диалог:
  ${conversationText}
  `;

  try {
    const response = await withRetryAndFallback(
      (model) =>
        ai.models.generateContent({
          model,
          contents: prompt
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'generateSessionSummary'
      }
    );
    trackGlobalTokens(response.usageMetadata?.totalTokenCount);
    return response.text?.trim() || "Голосовая сессия завершена.";
  } catch (e) {
    console.error("Summary generation failed", e);
    return "Голосовая сессия завершена (не удалось создать конспект).";
  }
};

export const generateAnalyticsInsight = async (
  stats: {
    period: string;
    productivityScore: number;
    tasksTotal: number;
    tasksCompleted: number;
    tasksPending: number;
    tasksOverdue: number;
    completionRate: number;
    habitsTotal: number;
    habitsTodayRate: number;
    habitsBestStreak: number;
    journalEntriesCount: number;
    dominantMood: string;
    activeProjectsCount: number;
  },
  userName: string = 'Пользователь'
): Promise<AnalyticsAIReport | null> => {
  const apiKey = getApiKey();
  if (!apiKey) return null;

  const ai = createGenAI();

  const prompt = `
Ты — Серафим, персональный AI-стратег и ментор личной эффективности пользователя ${userName}.
Проанализируй текущую аналитику пользователя за период "${stats.period}":
- Индекс продуктивности: ${stats.productivityScore}/100
- Задачи: всего ${stats.tasksTotal}, выполнено ${stats.tasksCompleted} (${stats.completionRate}%), в процессе ${stats.tasksPending}, просрочено ${stats.tasksOverdue}
- Привычки: активных ${stats.habitsTotal}, выполнено сегодня ${stats.habitsTodayRate}%, лучшая серия: ${stats.habitsBestStreak} дн.
- Дневник: ${stats.journalEntriesCount} записей, доминирующее настроение: ${stats.dominantMood}
- Проектов в работе: ${stats.activeProjectsCount}

Сформируй глубокий, конструктивный и вдохновляющий разбор продуктивности на русском языке.
Требования к ответу:
- title: емкий вдохновляющий заголовок анализа (до 6-8 слов)
- summary: емкий аналитический вывод (2-3 предложения) о темпе, фокусе и распределении энергии
- strengths: массив из 2-3 сильных сторон и достижений за период
- bottlenecks: массив из 1-3 узких мест, рисков перегрузки или зависших хвостов
- recommendations: массив ровно из 3 конкретных, реализуемых шагов на ближайшие дни
`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      summary: { type: Type.STRING },
      strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
      bottlenecks: { type: Type.ARRAY, items: { type: Type.STRING } },
      recommendations: { type: Type.ARRAY, items: { type: Type.STRING } }
    },
    required: ['title', 'summary', 'strengths', 'bottlenecks', 'recommendations']
  };

  try {
    const response = await withRetryAndFallback(
      (model, isFallback) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema,
            ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } })
          }
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'generateAnalyticsInsight'
      }
    );

    trackGlobalTokens(response.usageMetadata?.totalTokenCount);
    const text = response.text?.trim();
    if (!text) return null;

    const parsed = JSON.parse(text);
    return {
      title: parsed.title || 'Анализ продуктивности',
      summary: parsed.summary || 'Стабильный прогресс в достижении целей.',
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
      bottlenecks: Array.isArray(parsed.bottlenecks) ? parsed.bottlenecks : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      generatedAt: new Date().toISOString(),
      productivityScore: stats.productivityScore
    };
  } catch (error) {
    console.error('Ошибка генерации аналитического отчета Gemini:', error);
    return null;
  }
};
