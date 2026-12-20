import { Type } from '@google/genai';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale/ru';
import {
  ChatMessage,
  ChatSession,
  Habit,
  JournalEntry,
  Memory,
  MemoryCategory,
  Project,
  Task,
  Thought
} from '../types';
import { generateStaticSystemInstruction } from './serafimPersona';
import {
  FALLBACK_MODEL,
  PRIMARY_MODEL,
  createGenAI,
  getApiKey,
  trackGlobalTokens,
  withRetryAndFallback
} from './geminiService';
import { hybridSearchWorkspace } from './semanticSearchService';

export const CORE_MEMORY_LIMIT = 20;

export const MEMORY_CATEGORY_ORDER: MemoryCategory[] = [
  'identity',
  'people',
  'work',
  'health',
  'places',
  'preferences',
  'other'
];

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  identity: 'Личность',
  people: 'Окружение',
  work: 'Работа',
  health: 'Здоровье и тело',
  places: 'Места и адреса',
  preferences: 'Предпочтения',
  other: 'Прочее'
};

export const normalizeMemoryCategory = (cat?: string): MemoryCategory => {
  if (cat && cat in MEMORY_CATEGORY_LABELS) {
    return cat as MemoryCategory;
  }
  return 'other';
};

export const selectCoreMemories = (memories: Memory[] = []): Memory[] => {
  return [...memories]
    .filter(m => m.isPinned === true || m.importance === 5)
    .sort(
      (a, b) =>
        (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) ||
        (b.importance || 3) - (a.importance || 3) ||
        (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
    )
    .slice(0, CORE_MEMORY_LIMIT);
};

const formatCoreMemoriesGrouped = (coreMemories: Memory[]): string => {
  if (coreMemories.length === 0) {
    return 'Факты ядра личности пока не зафиксированы';
  }

  const grouped = new Map<MemoryCategory, Memory[]>();
  for (const m of coreMemories) {
    const cat = normalizeMemoryCategory(m.category);
    const list = grouped.get(cat) || [];
    list.push(m);
    grouped.set(cat, list);
  }

  const lines: string[] = [];
  for (const cat of MEMORY_CATEGORY_ORDER) {
    const items = grouped.get(cat);
    if (!items || items.length === 0) continue;
    lines.push(`[${MEMORY_CATEGORY_LABELS[cat]}]`);
    for (const m of items) {
      lines.push(`- ${m.content} (ID: ${m.id})`);
    }
  }
  return lines.join('\n');
};

export interface UnifiedSystemContextParams {
  isLive?: boolean;
  includeRecentMessages?: boolean;
  userName?: string;
  tasks?: Task[];
  habits?: Habit[];
  projects?: Project[];
  memories?: Memory[];
  journal?: JournalEntry[];
  activeSession?: ChatSession | null;
  history?: ChatMessage[];
}

const isValidDialogMessage = (m?: ChatMessage | null): m is ChatMessage => {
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
};

export const formatMessageWithQuote = (
  text: string,
  quoteContext?: ChatMessage['quoteContext']
): string => {
  const cleanText = (text || '').trim();
  const quoteText = quoteContext?.text?.trim();
  if (!quoteText) return cleanText;
  return `[Пользователь отвечает на конкретную цитату: "${quoteText}"]\n\n${cleanText}`;
};

const cleanMessageTextForContext = (content: string, maxLength: number = 500): string => {
  // Remove embedded base64 data URIs or overly long encoded blobs
  const stripped = content
    .replace(/data:[^;\s]+;base64,[A-Za-z0-9+/=]+/gi, '[вложение]')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length <= maxLength) return stripped;
  return `${stripped.slice(0, maxLength)}...`;
};

/**
 * Единый строитель системного контекста для текстового чата (Mentorship)
 * и голосового режима (LiveAudioAgent).
 */
export const buildUnifiedSystemContext = (params: UnifiedSystemContextParams = {}): string => {
  const staticPersona = generateStaticSystemInstruction(Boolean(params.isLive));

  const now = new Date();
  const todayFormatted = format(now, 'eeee, d MMMM yyyy, HH:mm', { locale: ru });
  const todayYmd = format(now, 'yyyy-MM-dd');
  const nowMs = now.getTime();

  // 1. Активные и просроченные задачи
  const activeTasks = (params.tasks || []).filter(t => !t.isCompleted);
  const overdueTasks: Task[] = [];
  const upcomingTasks: Task[] = [];

  for (const t of activeTasks) {
    let isOverdue = false;
    if (t.dueDate) {
      if (t.dueDate.length <= 10) {
        isOverdue = t.dueDate < todayYmd;
      } else {
        const parsed = Date.parse(t.dueDate);
        isOverdue = Number.isFinite(parsed) ? parsed < nowMs : t.dueDate.slice(0, 10) < todayYmd;
      }
    }
    if (isOverdue) {
      overdueTasks.push(t);
    } else {
      upcomingTasks.push(t);
    }
  }

  const prioritizedTasks = [...overdueTasks, ...upcomingTasks].slice(0, 18);
  const taskLines =
    prioritizedTasks.length > 0
      ? prioritizedTasks
          .map(t => {
            const isOver = overdueTasks.includes(t);
            const dueLabel = t.dueDate ? `, срок: ${t.dueDate}` : '';
            const tag = isOver ? '[ПРОСРОЧЕНО] ' : '';
            return `- ${tag}${t.title} (приоритет: ${t.priority}${dueLabel}, ID: ${t.id})`;
          })
          .join('\n')
      : 'Активных задач нет';

  // 2. Привычки
  const habitsList = params.habits || [];
  const habitLines =
    habitsList.length > 0
      ? habitsList
          .slice(0, 15)
          .map(h => {
            const doneToday = Array.isArray(h.completedDates) && h.completedDates.includes(todayYmd);
            return `- ${h.title} (${doneToday ? 'выполнена сегодня' : 'ожидает выполнения'}, ID: ${h.id})`;
          })
          .join('\n')
      : 'Привычки не заданы';

  // 3. Проекты
  const projectsList = params.projects || [];
  const projectLines =
    projectsList.length > 0
      ? projectsList
          .slice(0, 12)
          .map(p => {
            const desc = p.description ? ` — ${cleanMessageTextForContext(p.description, 100)}` : '';
            return `- ${p.title}${desc} (ID: ${p.id})`;
          })
          .join('\n')
      : 'Проектов нет';

  // 4. Уровень 1 — Ядро личности (isPinned === true || importance === 5, до 20 фактов, сгруппированных по категориям)
  const allMemories = params.memories || [];
  const coreMemories = selectCoreMemories(allMemories);
  const coreIds = new Set(coreMemories.map(m => m.id));
  const coreMemoryBlock = formatCoreMemoriesGrouped(coreMemories);

  // Для Live-режима дополнительно передаём до 10 свежих short_term фактов + подсказку для глубокого поиска
  const liveShortTermSection: string[] = [];
  if (params.isLive) {
    const recentShortTerm = allMemories
      .filter(m => m.type === 'short_term' && !coreIds.has(m.id))
      .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
      .slice(0, 10);

    if (recentShortTerm.length > 0) {
      liveShortTermSection.push(
        'Свежая краткосрочная память (до 10):',
        recentShortTerm.map(m => `- [${MEMORY_CATEGORY_LABELS[normalizeMemoryCategory(m.category)]}] ${m.content} (ID: ${m.id})`).join('\n')
      );
    }
    liveShortTermSection.push(
      "Напоминание: для глубокого поиска по остальной памяти (кроме Ядра и свежих фактов) вызывай query_workspace(scope: 'memories', query: '...')."
    );
  }

  // 5. Последние записи дневника (компактный срез, если передан)
  const recentJournal = [...(params.journal || [])]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 2);

  const journalSection =
    recentJournal.length > 0
      ? [
          'Последние записи дневника:',
          recentJournal
            .map(
              j =>
                `- ${j.date}${j.mood ? ` (${j.mood})` : ''}: ${cleanMessageTextForContext(j.content || '', 180)}`
            )
            .join('\n')
        ]
      : [];

  const dynamicStateBlock = [
    '[ЕДИНОЕ СОСТОЯНИЕ РАБОЧЕГО ПРОСТРАНСТВА]',
    `Пользователь: ${params.userName || 'Архитектор'}`,
    `Текущая дата и время: ${todayFormatted} (${todayYmd})`,
    `Задачи (активных: ${activeTasks.length}, просрочено: ${overdueTasks.length}):`,
    taskLines,
    'Привычки:',
    habitLines,
    'Проекты:',
    projectLines,
    `Ядро личности (память, ${coreMemories.length}/${CORE_MEMORY_LIMIT}):`,
    coreMemoryBlock,
    ...liveShortTermSection,
    ...journalSection,
    '[КОНЕЦ СОСТОЯНИЯ РАБОЧЕГО ПРОСТРАНСТВА]'
  ].join('\n');

  const blocks: string[] = [staticPersona, dynamicStateBlock];

  // 6. Последние 12 сообщений активной сессии (для бесшовного старта Live-сессии)
  if (params.includeRecentMessages) {
    const rawMessages = params.activeSession?.messages || params.history || [];
    const recentValid = rawMessages.filter(isValidDialogMessage).slice(-12);

    if (recentValid.length > 0) {
      const dialogLines = recentValid
        .map(m => {
          const speaker = m.role === 'user' ? params.userName || 'Пользователь' : 'Серафим';
          const cleanText = cleanMessageTextForContext(
            formatMessageWithQuote(m.content, m.quoteContext),
            500
          );
          return `${speaker}: ${cleanText}`;
        })
        .join('\n');

      blocks.push(
        [
          '[НЕДАВНИЙ КОНТЕКСТ ЕДИНОГО ДИАЛОГА (последние сообщения)]',
          dialogLines,
          '[КОНЕЦ НЕДАВНЕГО КОНТЕКСТА]'
        ].join('\n')
      );
    }
  }

  return blocks.join('\n\n');
};

/**
 * Уровень 2 — Контекстный RAG для текстового чата:
 * подмешивает текущее время/имя, топ-6 релевантных фактов памяти (не входящих в Ядро)
 * через hybridSearchWorkspace, а также архивные заметки и дневник при необходимости.
 */
export const buildContextAwarePrompt = async (
  userMessage: string,
  context: {
    userName?: string;
    memories?: Memory[];
    notes?: Thought[];
    journal?: JournalEntry[];
  }
): Promise<string> => {
  if (!userMessage) return '';

  const lowerMsg = userMessage.toLowerCase();
  const isVerbatimOrBookRequest =
    userMessage.length > 400 ||
    lowerMsg.includes('перешли') ||
    lowerMsg.includes('повтори') ||
    lowerMsg.includes('продублируй') ||
    lowerMsg.includes('верни текст') ||
    lowerMsg.includes('просто скинь') ||
    lowerMsg.includes('озвуч') ||
    lowerMsg.includes('глава ') ||
    lowerMsg.includes('главы ');

  if (isVerbatimOrBookRequest) {
    return userMessage;
  }

  const now = new Date();
  const today = format(now, 'eeee, d MMMM yyyy, HH:mm', { locale: ru });
  const todayYmd = format(now, 'yyyy-MM-dd');

  const allMemories = context.memories || [];
  const coreIds = new Set(selectCoreMemories(allMemories).map(m => m.id));
  const nonCoreMemories = allMemories.filter(m => !coreIds.has(m.id));

  let memoryRagSection = '';
  if (nonCoreMemories.length > 0 && userMessage.trim().length >= 3) {
    try {
      const memoryHits = await hybridSearchWorkspace(
        userMessage,
        { memories: nonCoreMemories },
        { types: ['memory'], limit: 6, minScore: 0.32 }
      );

      if (memoryHits.length > 0) {
        const lines = memoryHits.map(hit => {
          const m = hit.item as Memory;
          const catLabel = MEMORY_CATEGORY_LABELS[normalizeMemoryCategory(m.category)];
          return `- [${catLabel}] ${m.content} (ID: ${m.id})`;
        });
        memoryRagSection = `\n[РЕЛЕВАНТНАЯ ПАМЯТЬ ПО ЗАПРОСУ (RAG)]\n${lines.join('\n')}\n[КОНЕЦ РЕЛЕВАНТНОЙ ПАМЯТИ]\n`;
      }
    } catch {
      // Игнорируем сбой RAG-поиска, чтобы не блокировать отправку сообщения
    }
  }

  const dynamicContext = [
    '[ДИНАМИЧЕСКИЙ КОНТЕКСТ ЗАПРОСА]',
    `Текущая дата и время: ${today} (${todayYmd})`,
    `Пользователь: ${context.userName || 'Архитектор'}`,
    '[КОНЕЦ ДИНАМИЧЕСКОГО КОНТЕКСТА]'
  ].join('\n');

  const stopWords = new Set([
    'я', 'ты', 'мы', 'он', 'она', 'они', 'и', 'в', 'во', 'не', 'что', 'на', 'с', 'со', 'как', 'а', 'то', 'все', 'так',
    'его', 'но', 'да', 'к', 'у', 'же', 'вы', 'за', 'бы', 'по', 'только', 'ее', 'мне', 'было', 'вот', 'от', 'меня',
    'еще', 'нет', 'о', 'из', 'ему', 'теперь', 'когда', 'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни',
    'быть', 'был', 'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там', 'потом', 'себя', 'ничего',
    'ей', 'может', 'тут', 'где', 'есть', 'надо', 'ней', 'для', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб', 'без',
    'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'ж', 'тогда', 'кто', 'этот', 'того', 'потому', 'этого',
    'какой', 'совсем', 'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее', 'сейчас', 'были',
    'куда', 'зачем', 'всех', 'никогда', 'можно', 'при', 'наконец', 'два', 'об', 'другой', 'хоть', 'после', 'над',
    'больше', 'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них', 'какая', 'много', 'разве', 'три', 'эту', 'моя',
    'впрочем', 'хорошо', 'свою', 'этой', 'перед', 'иногда', 'лучше', 'чуть', 'том', 'нельзя', 'такой', 'им', 'более',
    'всегда', 'конечно', 'всю', 'между', 'сегодня', 'вчера', 'завтра', 'вечером', 'вечер', 'утром', 'утро', 'днем',
    'день', 'ночью', 'ночь', 'дома', 'дом', 'пока', 'будем', 'жарить', 'варить', 'делать', 'купить', 'хочу', 'хотел',
    'ладно', 'короче', 'кстати', 'вообще', 'дела', 'дело', 'привет', 'спасибо'
  ]);

  const words = lowerMsg.replace(/[^\w\sа-яё]/gi, ' ').split(/\s+/);
  const keywords = words.filter(w => w.length >= 4 && !stopWords.has(w));

  let ragContext = '';
  if (keywords.length >= 2) {
    const relevantNotes = (context.notes || [])
      .map(note => {
        const textToSearch = (note.content + ' ' + (note.notes || '') + ' ' + (note.tags || []).join(' ')).toLowerCase();
        const score = keywords.filter(kw => textToSearch.includes(kw)).length;
        return { note, score };
      })
      .filter(item => item.score >= 3)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map(item => `- Заметка (ID: ${item.note.id}): "${item.note.content}"\n  Контент: ${item.note.notes?.slice(0, 200) || 'без текста'}...`);

    const relevantJournal = (context.journal || [])
      .map(entry => {
        const textToSearch = (entry.content + ' ' + (entry.notes || '')).toLowerCase();
        const score = keywords.filter(kw => textToSearch.includes(kw)).length;
        return { entry, score };
      })
      .filter(item => item.score >= 3)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map(item => `- Дневник (${item.entry.date}): ${item.entry.content.slice(0, 200)}...`);

    if (relevantNotes.length > 0 || relevantJournal.length > 0) {
      ragContext = `\n[СПРАВОЧНЫЙ АРХИВ (использовать только по вопросу о старых записях)]\n`;
      if (relevantNotes.length > 0) ragContext += `АРХИВНЫЕ ЗАМЕТКИ:\n${relevantNotes.join('\n')}\n`;
      if (relevantJournal.length > 0) ragContext += `АРХИВНЫЙ ДНЕВНИК:\n${relevantJournal.join('\n')}\n`;
      ragContext += `[КОНЕЦ СПРАВОЧНОГО АРХИВА]\n`;
    }
  }

  return `${dynamicContext}${memoryRagSection}${ragContext}\nСообщение пользователя: ${userMessage}`;
};

/**
 * Фоновая дистилляция диалога в долгосрочную память (memories).
 * Извлекает только новые значимые факты, решения, договорённости и предпочтения.
 * Любые ошибки сети или лимитов перехватываются молча.
 */
export const distillConversationToMemory = async (
  messages: ChatMessage[],
  existingMemories: Memory[],
  onAddMemory: (memory: Memory) => void
): Promise<void> => {
  try {
    const apiKey = getApiKey();
    if (!apiKey) return;

    const recentMessages = (messages || []).filter(isValidDialogMessage).slice(-12);
    if (recentMessages.length < 2) return;

    const dialogTranscript = recentMessages
      .map(m => {
        const speaker = m.role === 'user' ? 'Пользователь' : 'Серафим';
        return `${speaker}: ${cleanMessageTextForContext(
          formatMessageWithQuote(m.content, m.quoteContext),
          600
        )}`;
      })
      .join('\n');

    const knownMemoriesText =
      (existingMemories || []).length > 0
        ? existingMemories
            .slice(0, 60)
            .map(m => `- ${m.content}`)
            .join('\n')
        : 'Пока нет сохранённых фактов.';

    const prompt = [
      'Проанализируй фрагмент диалога и извлеки ТОЛЬКО новые важные, долгосрочные факты о пользователе, его окружении, работе, здоровье, местах/адресах и предпочтениях («слепок личности»).',
      'ЖЁСТКИЕ ПРАВИЛА:',
      '1. Игнорируй приветствия, прощания, эмоциональный шум, технические команды («ок», «привет», «проверка», «создай задачу», «удали заметку») и справочную информацию о внешних объектах/книгах/конспектах (это идёт в Заметки, а не в Память).',
      '2. Не дублируй факты, которые уже есть в списке известных фактов ниже.',
      '3. Формулируй каждый факт кратко, атомарно и от третьего лица на русском языке (например: «Пользователь предпочитает работать по утрам»).',
      '4. Для каждого факта укажи category:',
      '   - identity (базовая информация о себе, имя, характер, мировоззрение, ключевые цели)',
      '   - people (семья, друзья, отношения, коллеги)',
      '   - work (профессия, бизнес, проекты, финансы)',
      '   - health (здоровье, тело, сон, спорт, диагнозы, питание)',
      '   - places (город, дом, важные адреса и локации)',
      '   - preferences (вкусы, привычки, стиль общения, предпочтения)',
      '   - other (прочие личные факты)',
      '5. Укажи importance от 1 до 5 (5 — только для фундаментальных базовых фактов о личности, семье или жизни пользователя; 3 — для обычных фактов).',
      '6. Если новых значимых фактов нет — верни пустой массив { "facts": [] }.',
      '',
      'Уже известные факты:',
      knownMemoriesText,
      '',
      'Последние реплики диалога:',
      dialogTranscript
    ].join('\n');

    const ai = createGenAI(undefined, { silentLog: true });
    const response = await withRetryAndFallback(
      (model) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                facts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      content: { type: Type.STRING },
                      category: {
                        type: Type.STRING,
                        enum: ['identity', 'people', 'work', 'health', 'places', 'preferences', 'other']
                      },
                      importance: { type: Type.NUMBER }
                    },
                    required: ['content', 'category', 'importance']
                  }
                }
              },
              required: ['facts']
            }
          }
        }),
      {
        primaryModel: PRIMARY_MODEL,
        fallbackModel: FALLBACK_MODEL,
        label: 'distillConversationToMemory',
        silentLog: true
      }
    );

    trackGlobalTokens(response.usageMetadata?.totalTokenCount);

    const rawText = (response.text || '').trim();
    if (!rawText) return;

    const parsed = JSON.parse(rawText);
    const facts: unknown = parsed?.facts;
    if (!Array.isArray(facts) || facts.length === 0) return;

    const existingNormalized = new Set(
      (existingMemories || []).map(m => (m.content || '').trim().toLowerCase())
    );

    for (const rawFact of facts) {
      let factContent = '';
      let category: MemoryCategory = 'other';
      let importance = 3;

      if (typeof rawFact === 'string') {
        factContent = rawFact.trim();
      } else if (rawFact && typeof rawFact === 'object') {
        const obj = rawFact as { content?: unknown; category?: unknown; importance?: unknown };
        factContent = typeof obj.content === 'string' ? obj.content.trim() : '';
        category = normalizeMemoryCategory(typeof obj.category === 'string' ? obj.category : undefined);
        const rawImp = Number(obj.importance);
        if (Number.isFinite(rawImp)) {
          importance = Math.max(1, Math.min(5, Math.round(rawImp)));
        }
      }

      if (factContent.length < 6) continue;
      if (existingNormalized.has(factContent.toLowerCase())) continue;

      existingNormalized.add(factContent.toLowerCase());
      onAddMemory({
        id: crypto.randomUUID(),
        content: factContent,
        type: 'long_term',
        category,
        importance,
        isPinned: importance === 5,
        createdAt: Date.now()
      });
    }
  } catch {
    // Silent background distillation failure
  }
};
