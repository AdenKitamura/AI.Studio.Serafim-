import { FunctionDeclaration, Type } from '@google/genai';
import { format } from 'date-fns';
import { Priority, ThemeKey, Task, TaskStatus, TaskSubtask, Thought, ThoughtSection, ChecklistItem, Project, Habit, Memory, JournalEntry } from '../types';
import { logger } from './logger';
import {
  buildSearchableText,
  findSimilarItems,
  generateEmbedding,
  hybridSearchWorkspace,
  mergeDuplicateMemories,
  mergeDuplicateThoughts
} from './semanticSearchService';

export interface VoiceProfile {
  id: string;
  name: string;
  gender: 'female' | 'male';
  genderRu: string;
  toneRu: string;
  description: string;
}

export const VOICE_PROFILES: Record<string, VoiceProfile> = {
  // --- Женские голоса ---
  Aoede: {
    id: 'Aoede',
    name: 'Aoede',
    gender: 'female',
    genderRu: 'Женский',
    toneRu: 'Естественный, живой, мягкий, выразительный',
    description: 'Aoede (Женский) — естественный, мягкий, живой и душевный женский тембр'
  },
  Kore: {
    id: 'Kore',
    name: 'Kore',
    gender: 'female',
    genderRu: 'Женский',
    toneRu: 'Спокойный, бархатный, умиротворяющий',
    description: 'Kore (Женский) — спокойный, бархатный, умиротворяющий женский голос'
  },
  Zephyr: {
    id: 'Zephyr',
    name: 'Zephyr',
    gender: 'female',
    genderRu: 'Женский',
    toneRu: 'Нежный, теплый, живой, приветливый',
    description: 'Zephyr (Женский) — нежный, теплый, приветливый женский голос'
  },
  Autonoe: {
    id: 'Autonoe',
    name: 'Autonoe',
    gender: 'female',
    genderRu: 'Женский',
    toneRu: 'Яркий, открытый, жизнерадостный, лучезарный',
    description: 'Autonoe (Женский) — яркий, открытый, жизнерадостный женский голос'
  },
  Callirrhoe: {
    id: 'Callirrhoe',
    name: 'Callirrhoe',
    gender: 'female',
    genderRu: 'Женский',
    toneRu: 'Лирический, утонченный, мелодичный, душевный',
    description: 'Callirrhoe (Женский) — утонченный, лирический, красивый женский голос'
  },
  Erinome: {
    id: 'Erinome',
    name: 'Erinome',
    gender: 'female',
    genderRu: 'Женский',
    toneRu: 'Интеллигентный, четкий, уверенный, элегантный',
    description: 'Erinome (Женский) — интеллигентный, собранный, ясный женский тембр'
  },
  Laomedeia: {
    id: 'Laomedeia',
    name: 'Laomedeia',
    gender: 'female',
    genderRu: 'Женский',
    toneRu: 'Игривый, бодрый, звонкий, позитивный',
    description: 'Laomedeia (Женский) — игривый, звонкий, позитивный женский голос'
  }
};

export const resolveVoice = (
  query?: string,
  fallbackCurrent?: string
): {
  voice: string;
  profile: VoiceProfile;
  note: string;
  presetId?: 'intimate' | 'whisper' | 'emotional' | 'super_intimate';
} => {
  const rawCurrent = fallbackCurrent || (typeof localStorage !== 'undefined' ? localStorage.getItem('sb_voice') : null) || 'Aoede';
  const current = VOICE_PROFILES[rawCurrent] ? rawCurrent : 'Aoede';
  const q = (query || '').trim().toLowerCase();

  if (!q) {
    const prof = VOICE_PROFILES[current] || VOICE_PROFILES.Aoede;
    return { voice: prof.id, profile: prof, note: 'Текущий активный женский голос' };
  }

  // Preset matching first
  if (q.includes('супер интим') || q.includes('super_intimate') || q.includes('томн') || q.includes('соблазн')) {
    return { voice: 'Callirrhoe', profile: VOICE_PROFILES.Callirrhoe, note: 'Пресет «Супер интимный» (Callirrhoe)', presetId: 'super_intimate' };
  }
  if (q.includes('интим') || q.includes('intimate') || q.includes('бархат')) {
    return { voice: 'Kore', profile: VOICE_PROFILES.Kore, note: 'Пресет «Интимный» (Kore)', presetId: 'intimate' };
  }
  if (q.includes('шепот') || q.includes('шёпот') || q.includes('whisper') || q.includes('asmr') || q.includes('асмр')) {
    return { voice: 'Zephyr', profile: VOICE_PROFILES.Zephyr, note: 'Пресет «Шёпот» (Zephyr)', presetId: 'whisper' };
  }
  if (q.includes('эмоциональн') || q.includes('ярк') || q.includes('emotional') || q.includes('страстн')) {
    return { voice: 'Autonoe', profile: VOICE_PROFILES.Autonoe, note: 'Пресет «Яркий эмоциональный» (Autonoe)', presetId: 'emotional' };
  }

  // Exact ID match or transliteration
  const translitMap: Record<string, string> = {
    'aoede': 'Aoede', 'аоэде': 'Aoede', 'аэда': 'Aoede', 'аоеде': 'Aoede',
    'kore': 'Kore', 'коре': 'Kore', 'кора': 'Kore',
    'zephyr': 'Zephyr', 'зефир': 'Zephyr',
    'autonoe': 'Autonoe', 'автоноя': 'Autonoe', 'автоное': 'Autonoe',
    'callirrhoe': 'Callirrhoe', 'каллиррое': 'Callirrhoe', 'каллироя': 'Callirrhoe',
    'erinome': 'Erinome', 'эриноме': 'Erinome', 'эринома': 'Erinome',
    'laomedeia': 'Laomedeia', 'лаомедея': 'Laomedeia', 'лаомедия': 'Laomedeia'
  };

  if (translitMap[q]) {
    const key = translitMap[q];
    return { voice: key, profile: VOICE_PROFILES[key], note: `Выбран женский голос ${key}` };
  }

  for (const key of Object.keys(VOICE_PROFILES)) {
    if (key.toLowerCase() === q) {
      return { voice: key, profile: VOICE_PROFILES[key], note: `Выбран по имени ${key}` };
    }
  }

  const femaleVoices = ['Aoede', 'Kore', 'Zephyr', 'Autonoe', 'Callirrhoe', 'Erinome', 'Laomedeia'];

  if (q.includes('живой') || q.includes('естественн')) {
    return { voice: 'Aoede', profile: VOICE_PROFILES.Aoede, note: 'Выбран живой естественный женский голос Aoede' };
  }
  if (q.includes('спокойн') || q.includes('релакс')) {
    return { voice: 'Kore', profile: VOICE_PROFILES.Kore, note: 'Выбран спокойный бархатный женский голос Kore', presetId: 'intimate' };
  }
  if (q.includes('нежн') || q.includes('тепл') || q.includes('ласков') || q.includes('мил')) {
    return { voice: 'Zephyr', profile: VOICE_PROFILES.Zephyr, note: 'Выбран нежный теплый женский голос Zephyr' };
  }
  if (q.includes('весел') || q.includes('радост')) {
    return { voice: 'Autonoe', profile: VOICE_PROFILES.Autonoe, note: 'Выбран яркий жизнерадостный женский голос Autonoe', presetId: 'emotional' };
  }
  if (q.includes('лирич') || q.includes('красив') || q.includes('мелодич') || q.includes('утончен')) {
    return { voice: 'Callirrhoe', profile: VOICE_PROFILES.Callirrhoe, note: 'Выбран утонченный женский голос Callirrhoe' };
  }
  if (q.includes('четк') || q.includes('интеллект') || q.includes('строг') || q.includes('собран')) {
    return { voice: 'Erinome', profile: VOICE_PROFILES.Erinome, note: 'Выбран четкий интеллектуальный женский голос Erinome' };
  }
  if (q.includes('игрив') || q.includes('звонк')) {
    return { voice: 'Laomedeia', profile: VOICE_PROFILES.Laomedeia, note: 'Выбран звонкий игривый женский голос Laomedeia' };
  }

  const available = femaleVoices.filter(v => v !== current);
  const picked = available[Math.floor(Math.random() * available.length)] || 'Aoede';
  return { voice: picked, profile: VOICE_PROFILES[picked], note: `Выбран женский голос ${picked}` };
};

export interface UnifiedToolContext {
  tasks: Task[];
  thoughts: Thought[];
  journal: JournalEntry[];
  projects: Project[];
  habits: Habit[];
  memories: Memory[];
  onAddTask: (task: Task) => void;
  onUpdateTask: (id: string, updates: Partial<Task>) => void;
  onDeleteTask: (id: string) => void;
  onAddThought: (thought: Thought) => void;
  onUpdateThought: (id: string, updates: Partial<Thought>) => void;
  onDeleteThought: (id: string) => void;
  onAddProject: (project: Project) => void;
  onUpdateProject: (id: string, updates: Partial<Project>) => void;
  onDeleteProject?: (id: string) => void;
  onAddHabit?: (habit: Habit) => void;
  onToggleHabit?: (id: string, date: string) => void;
  onDeleteHabit?: (id: string) => void;
  onAddJournal: (entry: Partial<JournalEntry>) => void;
  onAddMemory: (memory: Memory) => void;
  onUpdateMemory: (id: string, updates: Partial<Memory>) => void;
  onDeleteMemory: (id: string) => void;
  onSetTheme: (theme: ThemeKey) => void;
  onStartFocus: (minutes: number, label?: string) => void;
  onApplyASMR?: () => void;
  onSwitchVoice?: (voice: string) => void;
  onSendChatMessage?: (text: string, title?: string) => void;
}

// Sanitized 9-tool registry (Pull architecture + separated structured vs freeform + safe exact-UUID mutations)
export const UNIFIED_AI_TOOLS: FunctionDeclaration[] = [
  {
    name: "query_workspace",
    description: "Получить актуальные данные из базы пользователя (задачи, проекты, привычки, заметки, дневник, память) и выполнить гибридный семантический + лексический поиск по смыслу и ключевым словам. Всегда вызывай, когда диалог касается планов, расписания, трекинга, прошлых записей или нужен точный UUID (id) перед обновлением/удалением.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        scope: {
          type: Type.STRING,
          enum: ["overview", "tasks", "notes", "journal", "habits", "projects", "memories", "all"],
          description: "Срез данных: overview (активные задачи, привычки на сегодня, проекты), tasks, notes, journal, habits, projects, memories, all"
        },
        query: { type: Type.STRING, description: "Поисковый запрос (по смыслу и ключевым словам)" },
        includeCompleted: { type: Type.BOOLEAN, description: "Включать ли выполненные задачи (по умолчанию false)" },
        limit: { type: Type.NUMBER, description: "Максимум записей на категорию (по умолчанию 15)" }
      },
      required: ["scope"]
    }
  },
  {
    name: "manage_task",
    description: "Управление задачами и тикетами проектов (create, complete, update, delete). Поддерживает карточки проектов (description, status: 'todo' | 'in_progress' | 'done', priority, projectId/projectName, subtasks). При передаче projectId или projectName задача привязывается к проекту и проверяется на дубли. Задачи проекта без явной даты/времени НЕ отправляются в Google Календарь, а остаются в бэклоге проекта (todo). Для update/complete можно искать задачу по id ИЛИ по частичному совпадению title внутри проекта; для delete обязателен точный UUID (id).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: ["create", "complete", "update", "delete"],
          description: "Действие над задачей"
        },
        id: { type: Type.STRING, description: "Точный UUID задачи (обязателен для delete; для update/complete может быть заменён поиском по title внутри проекта)" },
        title: { type: Type.STRING, description: "Название задачи/тикета (или часть названия при поиске внутри проекта)" },
        newTitle: { type: Type.STRING, description: "Новое название задачи при переименовании через поиск по title" },
        description: { type: Type.STRING, description: "Подробное описание бага, задачи, шаги воспроизведения или критерии приёмки" },
        status: {
          type: Type.STRING,
          enum: ["todo", "in_progress", "done"],
          description: "Колонка/статус тикета в проекте: todo (нужно сделать), in_progress (в работе), done (готово)"
        },
        priority: { type: Type.STRING, enum: ["High", "Medium", "Low"], description: "Приоритет" },
        dueDate: { type: Type.STRING, description: "Срок: YYYY-MM-DD или YYYY-MM-DDTHH:mm:00. НЕ передавай для задач бэклога проекта, если дата явно не названа пользователем." },
        dueTime: { type: Type.STRING, description: "Время выполнения HH:mm (опционально, используется вместе с dueDate)" },
        projectId: { type: Type.STRING, description: "UUID проекта (или его название — сопоставляется нечётким поиском)" },
        projectName: { type: Type.STRING, description: "Название проекта (или категория), автоматически сопоставляется с существующим проектом через findMatchingProject" },
        isCompleted: { type: Type.BOOLEAN, description: "Статус выполнения (синхронизируется со status='done')" },
        subtasks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING, description: "UUID подзадачи (опционально)" },
              title: { type: Type.STRING, description: "Название подзадачи" },
              isCompleted: { type: Type.BOOLEAN, description: "Отметка выполнения подзадачи" }
            },
            required: ["title"]
          },
          description: "Список подзадач (чек-лист). При update по умолчанию объединяется с существующими (создание, обновление, отметка выполнения)."
        },
        subtasksMode: {
          type: Type.STRING,
          enum: ["merge", "replace"],
          description: "Режим обновления subtasks: merge (по умолчанию — добавляет/обновляет по названию или id) или replace (полная замена)"
        },
        addSubtasks: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Быстрое добавление новых подзадач по названиям"
        },
        completeSubtasks: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Отметить существующие подзадачи выполненными (по названию, части названия или id)"
        }
      },
      required: ["action"]
    }
  },
  {
    name: "manage_project",
    description: "Управление проектами (create, update, delete). При create выполняет нечёткий поиск и при наличии похожего проекта возвращает существующий без создания дубля. Для update и delete обязателен точный UUID (id).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: ["create", "update", "delete"],
          description: "Действие над проектом"
        },
        id: { type: Type.STRING, description: "Точный UUID проекта (обязателен для update/delete)" },
        title: { type: Type.STRING, description: "Название проекта" },
        description: { type: Type.STRING, description: "Описание и цели проекта" },
        color: { type: Type.STRING, description: "Цвет в hex" }
      },
      required: ["action"]
    }
  },
  {
    name: "manage_habit",
    description: "Управление привычками (create, toggle на сегодня, delete). Для delete обязателен точный UUID (id).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: ["create", "toggle", "delete"],
          description: "Действие: create, toggle (отметить/снять на сегодня), delete"
        },
        id: { type: Type.STRING, description: "Точный UUID привычки (обязателен для delete)" },
        title: { type: Type.STRING, description: "Название привычки" },
        color: { type: Type.STRING, description: "Цвет в hex (например #10b981)" }
      },
      required: ["action"]
    }
  },
  {
    name: "manage_knowledge",
    description: "Единый инструмент для раздела «Заметки» (target='note') и ежедневного дневника (target='journal'). Использовать ТОЛЬКО для справочных материалов, идей, конспектов, списков, чек-листов и информации о внешних объектах. НЕ использовать для багов, доработок, этапов и задач со статусами ('todo'/'in_progress'/'done') — для них есть Проекты и manage_task! НЕ использовать для личных фактов о пользователе, его окружении, работе, адресах, здоровье и предпочтениях (для них есть manage_memory). Для списков и покупок используй action='update_checklist' (один батч-вызов с разбивкой по категориям sectionTitle и отделением quantity от text). Для обычного update/delete заметки обязателен точный UUID (id).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: {
          type: Type.STRING,
          enum: ["note", "journal"],
          description: "note — свободная заметка/идея/чек-лист в базе знаний; journal — запись в дневник за день с настроением и рефлексией"
        },
        action: {
          type: Type.STRING,
          enum: ["create", "update", "delete", "delete_section", "update_checklist"],
          description: "Для journal используется create; для note: create, update, delete, delete_section, update_checklist (пакетное обновление чек-листов с умным Upsert)"
        },
        id: { type: Type.STRING, description: "Точный UUID заметки (обязателен для update/delete/delete_section заметки)" },
        thoughtId: { type: Type.STRING, description: "UUID существующей заметки для action='update_checklist' (опционально)" },
        noteTitle: { type: Type.STRING, description: "Заголовок заметки для action='update_checklist' (например, 'Покупки')" },
        operations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              action: {
                type: Type.STRING,
                enum: ["add", "check", "uncheck", "remove"],
                description: "Действие над пунктом чек-листа"
              },
              sectionTitle: {
                type: Type.STRING,
                description: "Категория/отдел списка (например, 'Продукты', 'Хозтовары', 'Зоотовары')"
              },
              text: {
                type: Type.STRING,
                description: "Чистое название пункта без количества (например, 'Молоко')"
              },
              quantity: {
                type: Type.STRING,
                description: "Количество, вес или объём (например, '2 л', '500 г', '3 шт')"
              }
            },
            required: ["action", "text"]
          },
          description: "Массив операций над чек-листом для action='update_checklist'"
        },
        title: { type: Type.STRING, description: "Заголовок заметки (для target='note')" },
        content: { type: Type.STRING, description: "Текст заметки или записи в дневник" },
        sectionTitle: { type: Type.STRING, description: "Название раздела заметки (по умолчанию 'Заметки')" },
        newSectionTitle: { type: Type.STRING, description: "Новое название существующего раздела (sectionTitle) при переименовании" },
        deleteSection: { type: Type.BOOLEAN, description: "Удалить указанный раздел (sectionTitle) при обновлении заметки" },
        allowNewSection: { type: Type.BOOLEAN, description: "Разрешить создание нового раздела при обновлении, если раздел не найден. Передавать true ТОЛЬКО для принципиально новой категории, которой ещё нет в списке разделов." },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: "Название раздела/вкладки" },
              content: { type: Type.STRING, description: "Содержимое раздела" }
            },
            required: ["title", "content"]
          },
          description: "Массив разделов (вкладок) при создании заметки сразу с несколькими разделами"
        },
        mode: { type: Type.STRING, enum: ["append", "replace"], description: "Режим обновления заметки: append (разделяет блоки через \\n\\n) или replace" },
        tags: { type: Type.ARRAY, items: { type: Type.STRING }, description: "1-3 русских тега строчными буквами без #" },
        mood: { type: Type.STRING, enum: ["😔", "😐", "🙂", "😃", "🤩"], description: "Настроение для дневника" },
        date: { type: Type.STRING, description: "Дата дневника YYYY-MM-DD (по умолчанию сегодня)" },
        mainFocus: { type: Type.STRING, description: "Главный фокус дня (дневник)" },
        gratitude: { type: Type.STRING, description: "Благодарность (дневник)" },
        blockers: { type: Type.STRING, description: "Трудности/блокеры (дневник)" },
        tomorrowGoal: { type: Type.STRING, description: "Цель на завтра (дневник)" }
      },
      required: ["target"]
    }
  },
  {
    name: "manage_memory",
    description: "Фиксированная структура памяти («слепок личности»): ИСКЛЮЧИТЕЛЬНО факты о пользователе, его окружении (люди, отношения), работе, здоровье, адресах/местах, привычках и предпочтениях. НЕ сохранять сюда конспекты и справочную информацию о внешних объектах (для этого есть manage_knowledge). Для update/delete обязателен точный UUID (id).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: ["create", "update", "delete"],
          description: "Действие над фактом памяти"
        },
        id: { type: Type.STRING, description: "Точный UUID факта памяти (обязателен для update/delete)" },
        content: { type: Type.STRING, description: "Краткий атомарный факт (1-2 предложения)" },
        type: { type: Type.STRING, enum: ["short_term", "long_term"], description: "Тип памяти" },
        category: {
          type: Type.STRING,
          enum: ["identity", "people", "work", "health", "places", "preferences", "other"],
          description: "Категория факта: identity (Личность), people (Окружение), work (Работа), health (Здоровье и тело), places (Места и адреса), preferences (Предпочтения), other (Прочее)"
        },
        importance: { type: Type.NUMBER, description: "Важность от 1 до 5 (5 — базовый факт Ядра личности)" },
        isPinned: { type: Type.BOOLEAN, description: "Закрепить факт в Ядре личности (автоматически true для importance=5)" }
      },
      required: ["action"]
    }
  },
  {
    name: "manage_calendar_event",
    description: "Управление событиями в Google Calendar с push-напоминаниями (по умолчанию за 120 и 10 мин). Если точное время не названо — уточни у пользователя.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ["create", "update", "delete", "list"], description: "Действие в календаре" },
        id: { type: Type.STRING, description: "ID события календаря (при обновлении или удалении)" },
        title: { type: Type.STRING, description: "Название события" },
        startTime: { type: Type.STRING, description: "Время начала ISO 'YYYY-MM-DDTHH:mm:00' или дата 'YYYY-MM-DD'" },
        endTime: { type: Type.STRING, description: "Время окончания ISO 'YYYY-MM-DDTHH:mm:00'" },
        description: { type: Type.STRING, description: "Описание события" },
        reminderMinutes: { type: Type.ARRAY, items: { type: Type.NUMBER }, description: "Минуты напоминаний (по умолчанию [120, 10])" }
      },
      required: ["action"]
    }
  },
  {
    name: "google_maps_places_and_routes",
    description: "Google Карты: поиск заведений, отзывы посетителей, рейтинг, часы работы, а также расчет маршрутов и расписания транспорта (transit/walking/driving).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ["search_places", "get_directions", "get_reviews"], description: "Действие" },
        query: { type: Type.STRING, description: "Название места/заведения или запрос" },
        location: { type: Type.STRING, description: "Город или район" },
        origin: { type: Type.STRING, description: "Точка отправления" },
        destination: { type: Type.STRING, description: "Точка назначения" },
        travelMode: { type: Type.STRING, enum: ["transit", "walking", "driving"], description: "Способ передвижения (по умолчанию transit)" }
      },
      required: ["action"]
    }
  },
  {
    name: "manage_interface",
    description: "Единое управление голосом/озвучкой (7 женских голосов: Aoede, Kore, Zephyr, Autonoe, Callirrhoe, Erinome, Laomedeia; 4 пресета: 'Интимный', 'Шёпот', 'Яркий эмоциональный', 'Супер интимный') и интерфейсом (тема оформления, таймер фокуса, ASMR).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: [
            "set_voice",
            "list_available_voices",
            "get_current_settings",
            "set_speed",
            "set_volume",
            "set_pitch",
            "toggle_auto_voice",
            "reset_defaults",
            "set_theme",
            "start_focus",
            "enable_asmr"
          ],
          description: "Действие для голоса или интерфейса"
        },
        voice: { type: Type.STRING, description: "Пресет или имя женского голоса" },
        speed: { type: Type.NUMBER, description: "Скорость речи (0.5..2.0)" },
        volume: { type: Type.NUMBER, description: "Громкость (0.1..1.5)" },
        pitch: { type: Type.NUMBER, description: "Высота тона (-1200..+1200)" },
        autoVoice: { type: Type.BOOLEAN, description: "Автоозвучка ответов" },
        theme: { type: Type.STRING, description: "Ключ темы оформления" },
        duration: { type: Type.NUMBER, description: "Длительность таймера фокуса в минутах (по умолчанию 25)" },
        title: { type: Type.STRING, description: "Название задачи или сессии фокуса (опционально)" }
      },
      required: ["action"]
    }
  },
  {
    name: "send_chat_message",
    description: "Отправить готовое текстовое сообщение (структурированный список, отчёт, текст, инструкцию) от имени ассистента прямо в активную сессию текстового чата. Используй в голосовом режиме, когда пользователь просит скинуть или написать текст в чат.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: { type: Type.STRING, description: "Текст сообщения для отправки в чат" },
        title: { type: Type.STRING, description: "Необязательный заголовок сообщения" }
      },
      required: ["text"]
    }
  }
];

export interface ExecutionResult {
  success: boolean;
  message: string;
  data?: any;
}

const normalizeNoteString = (value: string): string =>
  (value || '')
    .toLowerCase()
    .replace(/serafim/g, 'серафим')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const extractKeywordStems = (value: string): string[] => {
  const normalized = normalizeNoteString(value);
  if (!normalized) return [];
  const words = normalized.split(' ').filter(w => w.length >= 3);
  return Array.from(new Set(words.map(w => (w.length > 4 ? w.slice(0, 4) : w))));
};

export const findMatchingNote = (thoughts: Thought[], queryTitle: string): Thought | undefined => {
  const normQuery = normalizeNoteString(queryTitle);
  if (!normQuery || !Array.isArray(thoughts) || thoughts.length === 0) return undefined;

  for (const thought of thoughts) {
    if (normalizeNoteString(thought.content) === normQuery) {
      return thought;
    }
  }

  const queryStems = extractKeywordStems(queryTitle);
  if (queryStems.length === 0) return undefined;
  const queryStemSet = new Set(queryStems);

  for (const thought of thoughts) {
    const noteStems = extractKeywordStems(thought.content);
    if (noteStems.length === 0) continue;
    const noteStemSet = new Set(noteStems);

    if (queryStems.length === noteStems.length && queryStems.every(s => noteStemSet.has(s))) {
      return thought;
    }

    const smaller = queryStems.length <= noteStems.length ? queryStems : noteStems;
    const largerSet = queryStems.length <= noteStems.length ? noteStemSet : queryStemSet;
    if (smaller.length >= 2 && smaller.every(s => largerSet.has(s))) {
      return thought;
    }
  }

  return undefined;
};

export const findMatchingProject = (projects: Project[], queryTitle: string): Project | undefined => {
  const normQuery = normalizeNoteString(queryTitle);
  if (!normQuery || !Array.isArray(projects) || projects.length === 0) return undefined;

  for (const project of projects) {
    if (normalizeNoteString(project.title) === normQuery) {
      return project;
    }
  }

  const queryStems = extractKeywordStems(queryTitle);
  if (queryStems.length === 0) return undefined;
  const queryStemSet = new Set(queryStems);

  for (const project of projects) {
    const projStems = extractKeywordStems(project.title);
    if (projStems.length === 0) continue;
    const projStemSet = new Set(projStems);

    if (queryStems.length === projStems.length && queryStems.every(s => projStemSet.has(s))) {
      return project;
    }

    const smaller = queryStems.length <= projStems.length ? queryStems : projStems;
    const largerSet = queryStems.length <= projStems.length ? projStemSet : queryStemSet;
    if (smaller.length >= 2 && smaller.every(s => largerSet.has(s))) {
      return project;
    }
  }

  const genericStems = new Set(['прое', 'proj']);
  const meaningfulQueryStems = queryStems.filter(s => !genericStems.has(s));
  if (meaningfulQueryStems.length > 0) {
    const meaningfulQuerySet = new Set(meaningfulQueryStems);
    const partialMatches: Project[] = [];

    for (const project of projects) {
      const normProj = normalizeNoteString(project.title);
      if (normQuery.length >= 4 && (normProj.includes(normQuery) || normQuery.includes(normProj))) {
        partialMatches.push(project);
        continue;
      }

      const projStems = extractKeywordStems(project.title).filter(s => !genericStems.has(s));
      if (projStems.length === 0) continue;
      const projStemSet = new Set(projStems);

      if (
        meaningfulQueryStems.length === projStems.length &&
        meaningfulQueryStems.every(s => projStemSet.has(s))
      ) {
        return project;
      }

      const smaller = meaningfulQueryStems.length <= projStems.length ? meaningfulQueryStems : projStems;
      const largerSet = meaningfulQueryStems.length <= projStems.length ? projStemSet : meaningfulQuerySet;
      if (smaller.every(s => largerSet.has(s))) {
        partialMatches.push(project);
      }
    }

    if (partialMatches.length === 1) {
      return partialMatches[0];
    }
  }

  return undefined;
};

const DEFAULT_PROJECT_COLUMNS = [
  { id: 'c1', title: 'Нужно сделать', order: 0, color: '#6366f1' },
  { id: 'c2', title: 'В работе', order: 1, color: '#f59e0b' },
  { id: 'c3', title: 'Готово', order: 2, color: '#10b981' }
];

const resolveTaskStatus = (task: Task, project?: Project): TaskStatus => {
  if (task.status === 'todo' || task.status === 'in_progress' || task.status === 'done') {
    if (task.isCompleted && task.status !== 'done') return 'done';
    return task.status;
  }
  if (task.isCompleted) return 'done';

  const colId = task.columnId;
  if (colId) {
    const col = project?.columns?.find(c => c.id === colId);
    const colTitle = (col?.title || '').toLowerCase();
    if (colId === 'c3' || /готов|done|выполн|заверш/i.test(colTitle)) return 'done';
    if (colId === 'c2' || /работ|progress|doing|процесс/i.test(colTitle)) return 'in_progress';
    if (colId === 'c1' || /сделать|todo|бэклог|backlog|нов/i.test(colTitle)) return 'todo';
    if (project?.columns && project.columns.length > 0) {
      const idx = project.columns.findIndex(c => c.id === colId);
      if (idx === project.columns.length - 1 && project.columns.length >= 2) return 'done';
      if (idx === 1) return 'in_progress';
    }
  }

  return 'todo';
};

const resolveColumnIdForStatus = (status: TaskStatus, project?: Project): string => {
  const columns = project?.columns;
  if (columns && columns.length > 0) {
    const sorted = [...columns].sort((a, b) => a.order - b.order);
    if (status === 'done') {
      const found = sorted.find(c => c.id === 'c3' || /готов|done|выполн|заверш/i.test(c.title));
      return (found || sorted[sorted.length - 1]).id;
    }
    if (status === 'in_progress') {
      const found = sorted.find(c => c.id === 'c2' || /работ|progress|doing|процесс/i.test(c.title));
      return (found || sorted[Math.min(1, sorted.length - 1)]).id;
    }
    const found = sorted.find(c => c.id === 'c1' || /сделать|todo|бэклог|backlog|нов/i.test(c.title));
    return (found || sorted[0]).id;
  }
  return status === 'done' ? 'c3' : status === 'in_progress' ? 'c2' : 'c1';
};

const resolveProjectFromArgs = (projects: Project[], args: any): Project | undefined => {
  if (!Array.isArray(projects) || projects.length === 0) return undefined;

  if (args.projectId && typeof args.projectId === 'string') {
    const byId = projects.find(p => p.id === args.projectId);
    if (byId) return byId;
  }

  const candidateNames = [
    args.projectName,
    args.projectTitle,
    args.project,
    args.category,
    args.projectId
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map(v => v.trim());

  for (const name of candidateNames) {
    const matched = findMatchingProject(projects, name);
    if (matched) return matched;
  }

  return undefined;
};

const buildDueDateFromArgs = (dueDate: unknown, dueTime: unknown): string | null => {
  const rawDate = typeof dueDate === 'string' ? dueDate.trim() : '';
  if (!rawDate) return null;
  if (rawDate.includes('T')) return rawDate;
  const rawTime = typeof dueTime === 'string' ? dueTime.trim() : '';
  if (rawTime && /^\d{1,2}:\d{2}(:\d{2})?$/.test(rawTime)) {
    const paddedTime = rawTime.length === 4 ? `0${rawTime}:00` : rawTime.length === 5 ? `${rawTime}:00` : rawTime;
    return `${rawDate}T${paddedTime}`;
  }
  return rawDate;
};

const normalizeIncomingSubtasks = (rawSubtasks: unknown, rawAddSubtasks?: unknown): TaskSubtask[] => {
  const result: TaskSubtask[] = [];
  const seenTitles = new Set<string>();

  const pushSubtask = (titleRaw: unknown, isCompletedRaw?: unknown, idRaw?: unknown) => {
    const title = String(titleRaw || '').trim();
    if (!title) return;
    const norm = normalizeNoteString(title);
    if (norm && seenTitles.has(norm)) return;
    if (norm) seenTitles.add(norm);
    result.push({
      id: typeof idRaw === 'string' && idRaw.trim() ? idRaw.trim() : crypto.randomUUID(),
      title,
      isCompleted: Boolean(isCompletedRaw)
    });
  };

  if (Array.isArray(rawSubtasks)) {
    for (const item of rawSubtasks) {
      if (typeof item === 'string') {
        pushSubtask(item, false);
      } else if (item && typeof item === 'object') {
        pushSubtask((item as any).title ?? (item as any).name, (item as any).isCompleted ?? (item as any).done, (item as any).id);
      }
    }
  }

  if (Array.isArray(rawAddSubtasks)) {
    for (const item of rawAddSubtasks) {
      if (typeof item === 'string') {
        pushSubtask(item, false);
      } else if (item && typeof item === 'object') {
        pushSubtask((item as any).title ?? (item as any).name, (item as any).isCompleted, (item as any).id);
      }
    }
  }

  return result;
};

const mergeSubtasks = (existingSubtasks: TaskSubtask[] | undefined, args: any): TaskSubtask[] => {
  const existing = (existingSubtasks || []).map(st => ({ ...st }));
  const mode = args.subtasksMode === 'replace' ? 'replace' : 'merge';

  if (mode === 'replace' && Array.isArray(args.subtasks)) {
    const replaced = normalizeIncomingSubtasks(args.subtasks, args.addSubtasks);
    if (Array.isArray(args.completeSubtasks)) {
      for (const query of args.completeSubtasks) {
        const qNorm = normalizeNoteString(String(query || ''));
        for (const st of replaced) {
          if (st.id === query || (qNorm && normalizeNoteString(st.title).includes(qNorm))) {
            st.isCompleted = true;
          }
        }
      }
    }
    return replaced;
  }

  const merged = existing;
  const findExistingIndex = (id?: unknown, title?: unknown): number => {
    if (typeof id === 'string' && id.trim()) {
      const byId = merged.findIndex(s => s.id === id.trim());
      if (byId !== -1) return byId;
    }
    const normTitle = normalizeNoteString(String(title || ''));
    if (!normTitle) return -1;
    const exactIdx = merged.findIndex(s => normalizeNoteString(s.title) === normTitle);
    if (exactIdx !== -1) return exactIdx;

    const qStems = extractKeywordStems(normTitle);
    if (qStems.length === 0) return -1;
    const partialIndices: number[] = [];
    merged.forEach((s, idx) => {
      const sNorm = normalizeNoteString(s.title);
      if (sNorm.includes(normTitle) || normTitle.includes(sNorm)) {
        partialIndices.push(idx);
        return;
      }
      const sStems = extractKeywordStems(s.title);
      if (qStems.length > 0 && qStems.every(qs => sStems.includes(qs))) {
        partialIndices.push(idx);
      }
    });
    return partialIndices.length === 1 ? partialIndices[0] : -1;
  };

  if (Array.isArray(args.subtasks)) {
    for (const item of args.subtasks) {
      const rawTitle = typeof item === 'string' ? item : (item?.title ?? item?.name);
      const rawCompleted = typeof item === 'object' && item !== null ? (item.isCompleted ?? item.done) : undefined;
      const rawId = typeof item === 'object' && item !== null ? item.id : undefined;
      const idx = findExistingIndex(rawId, rawTitle);
      if (idx !== -1) {
        merged[idx] = {
          ...merged[idx],
          ...(typeof rawTitle === 'string' && rawTitle.trim() && rawCompleted === undefined ? { title: rawTitle.trim() } : {}),
          ...(rawCompleted !== undefined ? { isCompleted: Boolean(rawCompleted) } : {})
        };
      } else if (typeof rawTitle === 'string' && rawTitle.trim()) {
        merged.push({
          id: typeof rawId === 'string' && rawId.trim() ? rawId.trim() : crypto.randomUUID(),
          title: rawTitle.trim(),
          isCompleted: Boolean(rawCompleted)
        });
      }
    }
  }

  if (Array.isArray(args.addSubtasks)) {
    for (const item of args.addSubtasks) {
      const rawTitle = typeof item === 'string' ? item : (item?.title ?? item?.name);
      const title = String(rawTitle || '').trim();
      if (!title) continue;
      if (findExistingIndex(undefined, title) === -1) {
        merged.push({
          id: crypto.randomUUID(),
          title,
          isCompleted: false
        });
      }
    }
  }

  if (Array.isArray(args.completeSubtasks)) {
    for (const query of args.completeSubtasks) {
      const idx = findExistingIndex(query, query);
      if (idx !== -1) {
        merged[idx] = { ...merged[idx], isCompleted: true };
      } else {
        const qNorm = normalizeNoteString(String(query || ''));
        if (qNorm) {
          merged.forEach((st, i) => {
            if (normalizeNoteString(st.title).includes(qNorm)) {
              merged[i] = { ...st, isCompleted: true };
            }
          });
        }
      }
    }
  }

  return merged;
};

const findMatchingTaskInPool = (pool: Task[], queryTitle: string): Task[] => {
  const normQuery = normalizeNoteString(queryTitle);
  const rawLower = String(queryTitle || '').toLowerCase().trim();
  if (!normQuery && !rawLower) return [];

  const exactNorm = pool.filter(t => normalizeNoteString(t.title) === normQuery);
  if (exactNorm.length > 0) return exactNorm;

  const substringMatches = pool.filter(t => {
    const tLower = t.title.toLowerCase();
    const tNorm = normalizeNoteString(t.title);
    return (rawLower && tLower.includes(rawLower)) || (normQuery && tNorm.includes(normQuery));
  });
  if (substringMatches.length > 0) return substringMatches;

  const qStems = extractKeywordStems(queryTitle);
  if (qStems.length === 0) return [];

  return pool.filter(t => {
    const tStems = extractKeywordStems(`${t.title} ${t.description || ''}`);
    if (tStems.length === 0) return false;
    const tStemSet = new Set(tStems);
    return qStems.every(qs => tStemSet.has(qs));
  });
};

const findDuplicateTaskInProject = async (
  projectTasks: Task[],
  candidateTitle: string,
  candidateDescription?: string
): Promise<{ duplicate: Task; embedding: number[] | null } | { duplicate: null; embedding: number[] | null }> => {
  if (projectTasks.length === 0) {
    return { duplicate: null, embedding: null };
  }

  const orderedPool = [
    ...projectTasks.filter(t => !t.isCompleted && t.status !== 'done'),
    ...projectTasks.filter(t => t.isCompleted || t.status === 'done')
  ];

  const normCandidate = normalizeNoteString(candidateTitle);
  if (normCandidate) {
    const exactMatch = orderedPool.find(t => normalizeNoteString(t.title) === normCandidate);
    if (exactMatch) {
      return { duplicate: exactMatch, embedding: null };
    }

    const candStems = extractKeywordStems(candidateTitle);
    if (candStems.length > 0) {
      const candStemSet = new Set(candStems);
      for (const task of orderedPool) {
        const taskStems = extractKeywordStems(task.title);
        if (taskStems.length === 0) continue;
        const taskStemSet = new Set(taskStems);

        if (candStems.length === taskStems.length && candStems.every(s => taskStemSet.has(s))) {
          return { duplicate: task, embedding: null };
        }

        const smaller = candStems.length <= taskStems.length ? candStems : taskStems;
        const largerSet = candStems.length <= taskStems.length ? taskStemSet : candStemSet;
        if (smaller.length >= 2 && smaller.every(s => largerSet.has(s))) {
          return { duplicate: task, embedding: null };
        }

        const unionCount = new Set([...candStems, ...taskStems]).size;
        const intersectionCount = candStems.filter(s => taskStemSet.has(s)).length;
        if (unionCount >= 2 && intersectionCount / unionCount >= 0.75) {
          return { duplicate: task, embedding: null };
        }
      }
    }
  }

  const searchableText = buildSearchableText('tasks', {
    title: candidateTitle,
    description: candidateDescription
  });
  const embedding = await generateEmbedding(searchableText);
  if (embedding) {
    const { duplicate } = findSimilarItems(embedding, orderedPool);
    if (duplicate) {
      return { duplicate: duplicate.item, embedding };
    }
  }

  return { duplicate: null, embedding };
};

const formatProjectWithTasks = (project: Project, allTasks: Task[], relevance?: number) => {
  const projectTasks = allTasks.filter(t => t.projectId === project.id);
  const formattedTasks = projectTasks.map(t => {
    const status = resolveTaskStatus(t, project);
    return {
      id: t.id,
      title: t.title,
      description: t.description || '',
      status,
      priority: t.priority,
      dueDate: t.dueDate,
      isCompleted: status === 'done' || Boolean(t.isCompleted),
      subtasks: (t.subtasks || []).map(st => ({
        id: st.id,
        title: st.title,
        isCompleted: Boolean(st.isCompleted)
      }))
    };
  });

  const tasksByStatus = {
    todo: formattedTasks.filter(t => t.status === 'todo'),
    in_progress: formattedTasks.filter(t => t.status === 'in_progress'),
    done: formattedTasks.filter(t => t.status === 'done')
  };

  return {
    id: project.id,
    title: project.title,
    description: project.description?.slice(0, 200) || '',
    color: project.color,
    taskCounts: {
      total: formattedTasks.length,
      todo: tasksByStatus.todo.length,
      in_progress: tasksByStatus.in_progress.length,
      done: tasksByStatus.done.length
    },
    tasks: formattedTasks,
    tasksByStatus,
    ...(relevance !== undefined ? { relevance } : {})
  };
};

const findSectionMatch = (
  sections: ThoughtSection[],
  sectionTitle: string
): { index: number; matchType: 'exact' | 'stem' | 'none' } => {
  const raw = String(sectionTitle || '').trim();
  if (!raw) return { index: -1, matchType: 'none' };

  const normalizedSpace = raw.toLowerCase().replace(/\s+/g, ' ');
  const normalizedNoSpace = raw.toLowerCase().replace(/\s+/g, '');

  const exactIdx = sections.findIndex(s => {
    const titleLower = s.title.trim().toLowerCase();
    return (
      titleLower.replace(/\s+/g, ' ') === normalizedSpace ||
      titleLower.replace(/\s+/g, '') === normalizedNoSpace
    );
  });
  if (exactIdx !== -1) {
    return { index: exactIdx, matchType: 'exact' };
  }

  const queryStems = extractKeywordStems(raw);
  if (queryStems.length === 0) {
    return { index: -1, matchType: 'none' };
  }

  const stemMatches: number[] = [];
  sections.forEach((sec, idx) => {
    const secStems = extractKeywordStems(sec.title);
    if (secStems.length === 0) return;
    const secStemSet = new Set(secStems);
    const queryStemSet = new Set(queryStems);
    const matches =
      queryStems.every(qs => secStemSet.has(qs)) ||
      secStems.every(ss => queryStemSet.has(ss));
    if (matches) {
      stemMatches.push(idx);
    }
  });

  if (stemMatches.length === 1) {
    return { index: stemMatches[0], matchType: 'stem' };
  }

  return { index: -1, matchType: 'none' };
};

const normalizeChecklistText = (value: string): string =>
  (value || '').trim().toLowerCase().replace(/\s+/g, ' ');

const isShoppingListQuery = (value: string): boolean =>
  /покуп|магазин|продукт|супермаркет|хозтовар|еда|корзин|shop|grocer|market|cart/i.test(value || '');

const isGenericListQuery = (value: string): boolean =>
  /список|чеклист|чек-лист|list|checklist/i.test(value || '');

const appendBlockText = (existingText: string, incomingText: string): string => {
  const existing = existingText || '';
  const incoming = incomingText || '';
  if (!incoming) return existing;
  if (!existing) return incoming;
  if (existing.includes(incoming)) return existing;
  return `${existing.trimEnd()}\n\n${incoming.trimStart()}`;
};

export const executeUnifiedTool = async (
  callName: string,
  args: any,
  context: UnifiedToolContext
): Promise<ExecutionResult> => {
  const {
    tasks, thoughts, journal, projects, habits, memories,
    onAddTask, onUpdateTask, onDeleteTask,
    onAddThought, onUpdateThought, onDeleteThought,
    onAddProject, onUpdateProject, onDeleteProject,
    onAddHabit, onToggleHabit, onDeleteHabit,
    onAddJournal,
    onAddMemory, onUpdateMemory, onDeleteMemory,
    onSetTheme, onStartFocus, onApplyASMR, onSendChatMessage
  } = context;

  const cleanUpdates = (obj: any) => {
    const res: any = {};
    for (const key of Object.keys(obj)) {
      if (obj[key] !== undefined) res[key] = obj[key];
    }
    return res;
  };

  const buildCandidateError = (
    entityLabel: string,
    candidates: { id: string; label: string; extra?: string }[]
  ): ExecutionResult => {
    if (candidates.length === 0) {
      return {
        success: false,
        message: `${entityLabel} с указанным UUID не найдена. Сначала вызови query_workspace, чтобы получить актуальные ID.`,
        data: { requiresExactId: true, candidates: [] }
      };
    }
    const listStr = candidates
      .map(c => `- [${c.id}] ${c.label}${c.extra ? ` (${c.extra})` : ''}`)
      .join('\n');
    return {
      success: false,
      message: `Для изменения или удаления требуется точный UUID (id). Возможные кандидаты:\n${listStr}`,
      data: { requiresExactId: true, candidates }
    };
  };

  switch (callName) {
    case 'query_workspace':
    case 'search_knowledge_base': {
      const scope = args.scope || args.target || 'overview';
      const rawQuery = String(args.query || '').trim();
      const q = rawQuery.toLowerCase();
      const limitCount = Math.max(1, Math.min(50, Number(args.limit) || 15));
      const includeCompleted = Boolean(args.includeCompleted);
      const todayStr = format(new Date(), 'yyyy-MM-dd');

      const results: Record<string, any> = {};

      const projectById = new Map<string, Project>(projects.map(p => [p.id, p]));

      if (scope === 'overview') {
        if (rawQuery) {
          const hybridHits = await hybridSearchWorkspace(
            rawQuery,
            { tasks, projects },
            { types: ['task', 'project'], includeCompleted: false, limit: limitCount }
          );

          results.activeTasks = hybridHits
            .filter(h => h.type === 'task')
            .map(h => {
              const t = h.item as Task;
              const proj = t.projectId ? projectById.get(t.projectId) : undefined;
              return {
                id: t.id,
                title: t.title,
                description: t.description || '',
                status: resolveTaskStatus(t, proj),
                priority: t.priority,
                dueDate: t.dueDate,
                projectId: t.projectId,
                subtasks: (t.subtasks || []).map(st => ({
                  id: st.id,
                  title: st.title,
                  isCompleted: Boolean(st.isCompleted)
                })),
                relevance: Number(h.score.toFixed(3))
              };
            });

          const matchedProjects = hybridHits
            .filter(h => h.type === 'project')
            .map(h => formatProjectWithTasks(h.item as Project, tasks, Number(h.score.toFixed(3))));

          if (matchedProjects.length === 0) {
            const fuzzyProj = findMatchingProject(projects, rawQuery);
            if (fuzzyProj) {
              matchedProjects.push(formatProjectWithTasks(fuzzyProj, tasks, 1));
            }
          }
          results.projects = matchedProjects;

          results.rankedMatches = hybridHits.map(h => ({
            type: h.type,
            id: h.id,
            text: h.text.slice(0, 220),
            relevance: Number(h.score.toFixed(3))
          }));
        } else {
          results.activeTasks = tasks
            .filter(t => !t.isCompleted)
            .slice(0, limitCount)
            .map(t => {
              const proj = t.projectId ? projectById.get(t.projectId) : undefined;
              return {
                id: t.id,
                title: t.title,
                description: t.description || '',
                status: resolveTaskStatus(t, proj),
                priority: t.priority,
                dueDate: t.dueDate,
                projectId: t.projectId,
                subtasks: (t.subtasks || []).map(st => ({
                  id: st.id,
                  title: st.title,
                  isCompleted: Boolean(st.isCompleted)
                }))
              };
            });

          results.projects = projects
            .slice(0, limitCount)
            .map(p => formatProjectWithTasks(p, tasks));
        }

        results.habitsToday = habits
          .filter(h => !q || h.title.toLowerCase().includes(q))
          .slice(0, limitCount)
          .map(h => ({
            id: h.id,
            title: h.title,
            completedToday: (h.completedDates || []).includes(todayStr)
          }));

        results.counts = {
          activeTasks: tasks.filter(t => !t.isCompleted).length,
          totalTasks: tasks.length,
          notes: thoughts.length,
          journal: journal.length,
          habits: habits.length,
          projects: projects.length,
          memories: memories.length
        };

        logger.log('Tool', `Запрос workspace (overview${rawQuery ? `, "${rawQuery}"` : ''}): ${results.activeTasks.length} активных задач`, 'info');
        return {
          success: true,
          message: `Актуальная сводка workspace получена.`,
          data: results
        };
      }

      if (rawQuery && scope !== 'habits') {
        const typeMap: Record<string, ('task' | 'thought' | 'journal' | 'project' | 'memory')[]> = {
          tasks: ['task'],
          notes: ['thought'],
          journal: ['journal'],
          projects: ['project'],
          memories: ['memory'],
          all: ['task', 'thought', 'journal', 'project', 'memory']
        };
        const targetTypes = typeMap[scope] || ['task', 'thought', 'journal', 'project', 'memory'];

        const hybridHits = await hybridSearchWorkspace(
          rawQuery,
          { tasks, thoughts, journal, projects, memories },
          {
            types: targetTypes,
            includeCompleted,
            limit: scope === 'all' ? Math.max(limitCount, 20) : limitCount
          }
        );

        if (targetTypes.includes('task')) {
          results.tasks = hybridHits
            .filter(h => h.type === 'task')
            .slice(0, limitCount)
            .map(h => {
              const t = h.item as Task;
              const proj = t.projectId ? projectById.get(t.projectId) : undefined;
              return {
                id: t.id,
                title: t.title,
                description: t.description || '',
                status: resolveTaskStatus(t, proj),
                priority: t.priority,
                dueDate: t.dueDate,
                projectId: t.projectId,
                isCompleted: t.isCompleted,
                subtasks: (t.subtasks || []).map(st => ({
                  id: st.id,
                  title: st.title,
                  isCompleted: Boolean(st.isCompleted)
                })),
                relevance: Number(h.score.toFixed(3))
              };
            });
        }

        if (targetTypes.includes('thought')) {
          results.notes = hybridHits
            .filter(h => h.type === 'thought')
            .slice(0, limitCount)
            .map(h => {
              const t = h.item as Thought;
              return {
                id: t.id,
                title: t.content,
                content: t.notes?.slice(0, 300) || '',
                sections: (t.sections || []).map(s => ({
                  id: s.id,
                  title: s.title,
                  content: s.content,
                  ...(s.mode ? { mode: s.mode } : {}),
                  ...(s.items ? { items: s.items } : {})
                })),
                tags: t.tags,
                relevance: Number(h.score.toFixed(3))
              };
            });
        }

        if (targetTypes.includes('journal')) {
          results.journal = hybridHits
            .filter(h => h.type === 'journal')
            .slice(0, limitCount)
            .map(h => {
              const j = h.item as JournalEntry;
              return {
                id: j.id,
                date: j.date,
                mood: j.mood,
                content: j.content.slice(0, 300),
                reflection: j.reflection,
                relevance: Number(h.score.toFixed(3))
              };
            });
        }

        if (targetTypes.includes('project')) {
          const matchedProjects = hybridHits
            .filter(h => h.type === 'project')
            .slice(0, limitCount)
            .map(h => formatProjectWithTasks(h.item as Project, tasks, Number(h.score.toFixed(3))));

          if (matchedProjects.length === 0) {
            const fuzzyProj = findMatchingProject(projects, rawQuery);
            if (fuzzyProj) {
              matchedProjects.push(formatProjectWithTasks(fuzzyProj, tasks, 1));
            } else {
              const projectsWithMatchingTasks = projects.filter(p =>
                findMatchingTaskInPool(
                  tasks.filter(t => t.projectId === p.id),
                  rawQuery
                ).length > 0
              );
              for (const p of projectsWithMatchingTasks.slice(0, limitCount)) {
                matchedProjects.push(formatProjectWithTasks(p, tasks, 0.8));
              }
            }
          }

          results.projects = matchedProjects;
        }

        if (targetTypes.includes('memory')) {
          results.memories = hybridHits
            .filter(h => h.type === 'memory')
            .slice(0, limitCount)
            .map(h => {
              const m = h.item as Memory;
              return {
                id: m.id,
                content: m.content,
                type: m.type,
                category: m.category || 'other',
                isPinned: Boolean(m.isPinned),
                importance: m.importance,
                relevance: Number(h.score.toFixed(3))
              };
            });
        }

        if (scope === 'all') {
          results.habits = habits
            .filter(h => h.title.toLowerCase().includes(q))
            .slice(0, limitCount)
            .map(h => ({
              id: h.id,
              title: h.title,
              completedToday: (h.completedDates || []).includes(todayStr),
              totalCompletions: (h.completedDates || []).length
            }));
        }

        results.rankedMatches = hybridHits.map(h => ({
          type: h.type,
          id: h.id,
          text: h.text.slice(0, 220),
          relevance: Number(h.score.toFixed(3))
        }));
      } else {
        if (scope === 'all' || scope === 'tasks') {
          results.tasks = tasks
            .filter(t => includeCompleted || !t.isCompleted)
            .slice(0, limitCount)
            .map(t => {
              const proj = t.projectId ? projectById.get(t.projectId) : undefined;
              return {
                id: t.id,
                title: t.title,
                description: t.description || '',
                status: resolveTaskStatus(t, proj),
                priority: t.priority,
                dueDate: t.dueDate,
                projectId: t.projectId,
                isCompleted: t.isCompleted,
                subtasks: (t.subtasks || []).map(st => ({
                  id: st.id,
                  title: st.title,
                  isCompleted: Boolean(st.isCompleted)
                }))
              };
            });
        }

        if (scope === 'all' || scope === 'notes') {
          results.notes = thoughts
            .slice(0, limitCount)
            .map(t => ({
              id: t.id,
              title: t.content,
              content: t.notes?.slice(0, 300) || '',
              sections: (t.sections || []).map(s => ({
                id: s.id,
                title: s.title,
                content: s.content,
                ...(s.mode ? { mode: s.mode } : {}),
                ...(s.items ? { items: s.items } : {})
              })),
              tags: t.tags
            }));
        }

        if (scope === 'all' || scope === 'journal') {
          results.journal = journal
            .slice(0, limitCount)
            .map(j => ({
              id: j.id,
              date: j.date,
              mood: j.mood,
              content: j.content.slice(0, 300),
              reflection: j.reflection
            }));
        }

        if (scope === 'all' || scope === 'habits') {
          results.habits = habits
            .filter(h => !q || h.title.toLowerCase().includes(q))
            .slice(0, limitCount)
            .map(h => ({
              id: h.id,
              title: h.title,
              completedToday: (h.completedDates || []).includes(todayStr),
              totalCompletions: (h.completedDates || []).length
            }));
        }

        if (scope === 'all' || scope === 'projects') {
          results.projects = projects
            .slice(0, limitCount)
            .map(p => formatProjectWithTasks(p, tasks));
        }

        if (scope === 'all' || scope === 'memories') {
          results.memories = memories
            .slice(0, limitCount)
            .map(m => ({
              id: m.id,
              content: m.content,
              type: m.type,
              category: m.category || 'other',
              isPinned: Boolean(m.isPinned),
              importance: m.importance
            }));
        }
      }

      const totalFound =
        (results.tasks?.length || 0) +
        (results.notes?.length || 0) +
        (results.journal?.length || 0) +
        (results.habits?.length || 0) +
        (results.projects?.length || 0) +
        (results.memories?.length || 0);

      logger.log('Tool', `query_workspace (${scope}${rawQuery ? `, "${rawQuery}"` : ''}): ${totalFound} записей`, 'info');
      return {
        success: true,
        message: `Найдено записей: ${totalFound}`,
        data: results
      };
    }

    case 'manage_task': {
      const action = args.action || 'create';
      const matchedProject = resolveProjectFromArgs(projects, args);
      const explicitProjectId =
        matchedProject?.id ||
        (typeof args.projectId === 'string' && projects.some(p => p.id === args.projectId)
          ? args.projectId
          : typeof args.projectId === 'string' && args.projectId.trim() && !args.projectName
          ? args.projectId.trim()
          : undefined);

      if (action === 'create') {
        const title = String(args.title || '').trim() || 'Новая задача';
        const description = typeof args.description === 'string' ? args.description.trim() : undefined;
        const combinedDueDate = buildDueDateFromArgs(args.dueDate, args.dueTime);
        const rawDueTime = typeof args.dueTime === 'string' && args.dueTime.trim() ? args.dueTime.trim() : undefined;
        const initialStatus: TaskStatus =
          args.status === 'todo' || args.status === 'in_progress' || args.status === 'done'
            ? args.status
            : args.isCompleted
            ? 'done'
            : 'todo';
        const isDone = initialStatus === 'done' || Boolean(args.isCompleted);
        const normalizedSubtasks = normalizeIncomingSubtasks(args.subtasks, args.addSubtasks);

        let computedEmbedding: number[] | undefined;
        if (explicitProjectId) {
          const projectTasks = tasks.filter(t => t.projectId === explicitProjectId);
          const { duplicate, embedding } = await findDuplicateTaskInProject(projectTasks, title, description);
          if (embedding) computedEmbedding = embedding;

          if (duplicate) {
            const dupUpdates: Partial<Task> = {};
            if (description) {
              if (!duplicate.description) {
                dupUpdates.description = description;
              } else if (!duplicate.description.includes(description)) {
                dupUpdates.description = appendBlockText(duplicate.description, description);
              }
            }
            if (normalizedSubtasks.length > 0) {
              dupUpdates.subtasks = mergeSubtasks(duplicate.subtasks, {
                subtasks: normalizedSubtasks,
                subtasksMode: 'merge'
              });
            }
            if (
              args.status &&
              (args.status === 'todo' || args.status === 'in_progress' || args.status === 'done') &&
              resolveTaskStatus(duplicate, matchedProject) !== args.status
            ) {
              dupUpdates.status = args.status;
              dupUpdates.isCompleted = args.status === 'done';
              dupUpdates.columnId = resolveColumnIdForStatus(args.status, matchedProject);
              if (args.status === 'done') {
                dupUpdates.completedAt = duplicate.completedAt || new Date().toISOString();
              }
            }

            if (Object.keys(dupUpdates).length > 0) {
              onUpdateTask(duplicate.id, dupUpdates);
            }

            const finalStatus = (dupUpdates.status as TaskStatus) || resolveTaskStatus(duplicate, matchedProject);
            logger.log(
              'Tool',
              `Найден дубликат задачи в проекте "${matchedProject?.title || explicitProjectId}": "${duplicate.title}"`,
              'info'
            );
            return {
              success: true,
              message: `В проекте уже есть похожая задача "${duplicate.title}" (ID: ${duplicate.id}, статус: ${finalStatus}). Дубликат не создан${Object.keys(dupUpdates).length > 0 ? ', детали дополнены' : ''}.`,
              data: {
                id: duplicate.id,
                mergedIntoExistingTask: true,
                title: duplicate.title,
                projectId: explicitProjectId,
                status: finalStatus
              }
            };
          }
        }

        const newId = crypto.randomUUID();
        const newTask: Task = {
          id: newId,
          title,
          ...(description ? { description } : {}),
          priority: (args.priority as Priority) || Priority.MEDIUM,
          dueDate: combinedDueDate,
          ...(!combinedDueDate && rawDueTime && !explicitProjectId ? { reminderTime: rawDueTime } : {}),
          ...(explicitProjectId ? { projectId: explicitProjectId } : {}),
          status: initialStatus,
          ...(explicitProjectId ? { columnId: resolveColumnIdForStatus(initialStatus, matchedProject) } : {}),
          ...(normalizedSubtasks.length > 0 ? { subtasks: normalizedSubtasks } : {}),
          isCompleted: isDone,
          ...(isDone ? { completedAt: new Date().toISOString() } : {}),
          ...(computedEmbedding ? { embedding: computedEmbedding } : {}),
          createdAt: Date.now()
        };

        const isProjectBacklogWithoutDate = Boolean(newTask.projectId && !newTask.dueDate);
        let calNotice = '';
        if (!isProjectBacklogWithoutDate && newTask.dueDate && !newTask.isCompleted) {
          try {
            const { syncTaskToCalendar, ensureAccessToken } = await import('./googleService');
            const token = await ensureAccessToken(false);
            if (token) {
              const calId = await syncTaskToCalendar(newTask, token);
              if (calId) {
                newTask.calendarEventId = calId;
                calNotice = ' (синхронизировано с Google Calendar)';
              }
            }
          } catch {}
        }

        onAddTask(newTask);
        const projLabel = matchedProject ? ` в проект "${matchedProject.title}" [${initialStatus}]` : '';
        logger.log('Tool', `Задача создана${projLabel}: "${newTask.title}"${calNotice}`, 'success');
        return {
          success: true,
          message: `Задача "${newTask.title}" создана${projLabel}${calNotice}.`,
          data: {
            id: newId,
            title: newTask.title,
            projectId: newTask.projectId,
            status: newTask.status,
            columnId: newTask.columnId,
            subtasks: newTask.subtasks || []
          }
        };
      }

      const exactTask = args.id ? tasks.find(t => t.id === args.id) : undefined;

      if (action === 'complete') {
        let targetTask = exactTask;
        if (!targetTask && args.title) {
          const pool = explicitProjectId ? tasks.filter(t => t.projectId === explicitProjectId) : tasks;
          const activePool = pool.filter(t => !t.isCompleted && t.status !== 'done');
          const matches = findMatchingTaskInPool(activePool.length > 0 ? activePool : pool, String(args.title));
          if (matches.length === 1) {
            targetTask = matches[0];
          } else {
            return buildCandidateError(
              'Задача',
              matches.slice(0, 10).map(t => ({ id: t.id, label: t.title, extra: t.dueDate || 'без срока' }))
            );
          }
        }
        if (!targetTask) {
          const pool = explicitProjectId ? tasks.filter(t => t.projectId === explicitProjectId) : tasks;
          return buildCandidateError(
            'Задача',
            pool.filter(t => !t.isCompleted).slice(0, 10).map(t => ({ id: t.id, label: t.title }))
          );
        }
        const effectiveProjId = explicitProjectId || targetTask.projectId;
        const effectiveProj = effectiveProjId ? projects.find(p => p.id === effectiveProjId) || matchedProject : undefined;
        onUpdateTask(targetTask.id, {
          isCompleted: true,
          status: 'done',
          completedAt: new Date().toISOString(),
          ...(effectiveProjId ? { projectId: effectiveProjId, columnId: resolveColumnIdForStatus('done', effectiveProj) } : {})
        });
        logger.log('Tool', `Задача выполнена: "${targetTask.title}"`, 'success');
        return {
          success: true,
          message: `Задача "${targetTask.title}" отмечена как выполненная (status: done).`,
          data: { id: targetTask.id, status: 'done', projectId: effectiveProjId }
        };
      }

      if (action === 'update') {
        let targetTask = exactTask;
        const foundViaSearch = !exactTask;

        if (!targetTask && args.title) {
          const pool = explicitProjectId ? tasks.filter(t => t.projectId === explicitProjectId) : tasks;
          const matches = findMatchingTaskInPool(pool, String(args.title));
          if (matches.length === 1) {
            targetTask = matches[0];
          } else {
            const candidateSource = matches.length > 0 ? matches : pool;
            return buildCandidateError(
              'Задача',
              candidateSource.slice(0, 10).map(t => ({
                id: t.id,
                label: t.title,
                extra: resolveTaskStatus(t, projects.find(p => p.id === t.projectId))
              }))
            );
          }
        }

        if (!targetTask) {
          const pool = explicitProjectId ? tasks.filter(t => t.projectId === explicitProjectId) : tasks;
          return buildCandidateError(
            'Задача',
            pool.slice(0, 10).map(t => ({
              id: t.id,
              label: t.title,
              extra: resolveTaskStatus(t, projects.find(p => p.id === t.projectId))
            }))
          );
        }

        const effectiveProjectId = explicitProjectId ?? targetTask.projectId;
        const effectiveProject = effectiveProjectId
          ? projects.find(p => p.id === effectiveProjectId) || matchedProject
          : undefined;

        const updates: Partial<Task> = {};
        if (typeof args.newTitle === 'string' && args.newTitle.trim()) {
          updates.title = args.newTitle.trim();
        } else if (!foundViaSearch && typeof args.title === 'string' && args.title.trim()) {
          updates.title = args.title.trim();
        }

        if (args.description !== undefined) {
          updates.description = String(args.description);
        }
        if (args.priority !== undefined) {
          updates.priority = args.priority as Priority;
        }
        if (effectiveProjectId !== targetTask.projectId && effectiveProjectId !== undefined) {
          updates.projectId = effectiveProjectId;
        }

        if (args.dueDate !== undefined || args.dueTime !== undefined) {
          if (args.dueDate === null || args.dueDate === '') {
            updates.dueDate = null;
          } else if (args.dueDate !== undefined) {
            updates.dueDate = buildDueDateFromArgs(args.dueDate, args.dueTime);
          } else if (typeof args.dueTime === 'string' && args.dueTime.trim()) {
            const baseDate = targetTask.dueDate ? targetTask.dueDate.split('T')[0] : '';
            if (baseDate) {
              updates.dueDate = buildDueDateFromArgs(baseDate, args.dueTime);
            } else {
              updates.reminderTime = args.dueTime.trim();
            }
          }
        }

        if (args.status === 'todo' || args.status === 'in_progress' || args.status === 'done') {
          updates.status = args.status;
          updates.isCompleted = args.status === 'done';
          if (args.status === 'done') {
            updates.completedAt = targetTask.completedAt || new Date().toISOString();
          }
          if (effectiveProjectId) {
            updates.columnId = resolveColumnIdForStatus(args.status, effectiveProject);
          }
        } else if (args.isCompleted !== undefined) {
          const nextDone = Boolean(args.isCompleted);
          const currentStatus = resolveTaskStatus(targetTask, effectiveProject);
          const nextStatus: TaskStatus = nextDone ? 'done' : currentStatus === 'done' ? 'todo' : currentStatus;
          updates.isCompleted = nextDone;
          updates.status = nextStatus;
          if (nextDone) {
            updates.completedAt = targetTask.completedAt || new Date().toISOString();
          }
          if (effectiveProjectId) {
            updates.columnId = resolveColumnIdForStatus(nextStatus, effectiveProject);
          }
        } else if (effectiveProjectId && effectiveProjectId !== targetTask.projectId) {
          const currentStatus = resolveTaskStatus(targetTask, effectiveProject);
          updates.status = currentStatus;
          updates.columnId = resolveColumnIdForStatus(currentStatus, effectiveProject);
        }

        if (
          args.subtasks !== undefined ||
          args.addSubtasks !== undefined ||
          args.completeSubtasks !== undefined
        ) {
          updates.subtasks = mergeSubtasks(targetTask.subtasks, args);
        }

        const cleaned = cleanUpdates(updates);
        onUpdateTask(targetTask.id, cleaned);
        const finalStatus =
          (cleaned.status as TaskStatus) || resolveTaskStatus(targetTask, effectiveProject);
        logger.log('Tool', `Задача обновлена: "${cleaned.title || targetTask.title}" [${finalStatus}]`, 'success');
        return {
          success: true,
          message: `Задача "${cleaned.title || targetTask.title}" обновлена (статус: ${finalStatus}).`,
          data: {
            id: targetTask.id,
            title: cleaned.title || targetTask.title,
            projectId: effectiveProjectId,
            status: finalStatus,
            columnId: cleaned.columnId || targetTask.columnId,
            subtasks: cleaned.subtasks || targetTask.subtasks || []
          }
        };
      }

      // Strict exact-UUID lookup for destructive delete
      if (!exactTask) {
        const pool = explicitProjectId ? tasks.filter(t => t.projectId === explicitProjectId) : tasks;
        const q = String(args.title || args.id || '').toLowerCase().trim();
        const filtered = q ? pool.filter(t => t.title.toLowerCase().includes(q)) : pool;
        return buildCandidateError(
          'Задача',
          filtered.slice(0, 10).map(t => ({
            id: t.id,
            label: t.title,
            extra: t.isCompleted ? 'выполнена' : 'активна'
          }))
        );
      }

      if (action === 'delete') {
        onDeleteTask(exactTask.id);
        logger.log('Tool', `Задача удалена: "${exactTask.title}"`, 'success');
        return { success: true, message: `Задача "${exactTask.title}" удалена.` };
      }

      return { success: false, message: `Неизвестное действие над задачей: ${action}` };
    }

    case 'manage_knowledge':
    case 'manage_note':
    case 'save_journal':
    case 'save_journal_entry': {
      const target =
        callName === 'save_journal' || callName === 'save_journal_entry'
          ? 'journal'
          : callName === 'manage_note'
          ? 'note'
          : (args.target || 'note');

      if (target === 'journal') {
        const entryDate = args.date || format(new Date(), 'yyyy-MM-dd');
        const reflection =
          args.mainFocus || args.gratitude || args.blockers || args.tomorrowGoal
            ? {
                mainFocus: args.mainFocus || '',
                gratitude: args.gratitude || '',
                blockers: args.blockers || '',
                tomorrowGoal: args.tomorrowGoal || ''
              }
            : undefined;

        onAddJournal({
          date: entryDate,
          content: args.content || '',
          mood: args.mood || '😐',
          tags: args.tags || [],
          reflection
        });
        logger.log('Tool', `Запись в дневник сохранена за ${entryDate}`, 'success');
        return { success: true, message: `Запись сохранена в дневник за ${entryDate}.` };
      }

      // target === 'note'
      const action = args.action || 'create';

      if (action === 'update_checklist') {
        const rawOps = Array.isArray(args.operations) ? args.operations : [];
        if (rawOps.length === 0) {
          return {
            success: false,
            message: 'Не переданы операции (operations) для update_checklist.'
          };
        }

        const nonQuoteThoughts = thoughts.filter(t => t.type !== 'quote');
        const rawThoughtId =
          typeof args.thoughtId === 'string' && args.thoughtId.trim()
            ? args.thoughtId.trim()
            : typeof args.id === 'string' && args.id.trim()
            ? args.id.trim()
            : '';
        const rawNoteTitle = String(args.noteTitle || args.title || '').trim();
        const rawNoteTitleLower = rawNoteTitle.toLowerCase();

        let existingNote: Thought | undefined = rawThoughtId
          ? nonQuoteThoughts.find(t => t.id === rawThoughtId) || thoughts.find(t => t.id === rawThoughtId)
          : undefined;

        if (!existingNote && rawNoteTitle) {
          existingNote =
            nonQuoteThoughts.find(t => t.content.trim().toLowerCase() === rawNoteTitleLower) ||
            findMatchingNote(nonQuoteThoughts, rawNoteTitle);
        }

        if (!existingNote) {
          const incomingTags = Array.isArray(args.tags)
            ? args.tags.map((t: string) => String(t).toLowerCase().trim())
            : [];
          const wantsShopping =
            !rawNoteTitle ||
            isShoppingListQuery(rawNoteTitle) ||
            incomingTags.includes('shopping');
          const wantsList =
            !rawNoteTitle ||
            isGenericListQuery(rawNoteTitle) ||
            wantsShopping ||
            incomingTags.includes('list');

          if (wantsShopping) {
            existingNote = nonQuoteThoughts.find(t =>
              t.tags?.some(tag => tag.toLowerCase().trim() === 'shopping')
            );
          }
          if (!existingNote && wantsList) {
            existingNote = nonQuoteThoughts.find(t =>
              t.tags?.some(tag => ['shopping', 'list'].includes(tag.toLowerCase().trim()))
            );
          }
        }

        const baseSections: ThoughtSection[] = existingNote
          ? existingNote.sections && existingNote.sections.length > 0
            ? existingNote.sections.map(s => ({
                ...s,
                items: Array.isArray(s.items) ? s.items.map(it => ({ ...it })) : s.items
              }))
            : existingNote.notes && existingNote.notes.trim()
            ? [{ id: 'default', title: 'Заметки', content: existingNote.notes, mode: 'text' }]
            : []
          : [];

        const findChecklistItem = (
          sectionsList: ThoughtSection[],
          rawText: string,
          preferredSectionIdx: number,
          allowPartialMatch: boolean
        ): { sectionIdx: number; itemIdx: number } | null => {
          const norm = normalizeChecklistText(rawText);
          if (!norm) return null;

          if (preferredSectionIdx !== -1) {
            const prefItems = sectionsList[preferredSectionIdx].items || [];
            const idx = prefItems.findIndex(it => normalizeChecklistText(it.text) === norm);
            if (idx !== -1) return { sectionIdx: preferredSectionIdx, itemIdx: idx };
          }

          for (let sIdx = 0; sIdx < sectionsList.length; sIdx++) {
            const items = sectionsList[sIdx].items || [];
            const idx = items.findIndex(it => normalizeChecklistText(it.text) === norm);
            if (idx !== -1) return { sectionIdx: sIdx, itemIdx: idx };
          }

          if (!allowPartialMatch) return null;

          const partialHits: { sectionIdx: number; itemIdx: number }[] = [];
          for (let sIdx = 0; sIdx < sectionsList.length; sIdx++) {
            const items = sectionsList[sIdx].items || [];
            items.forEach((it, itemIdx) => {
              const itNorm = normalizeChecklistText(it.text);
              if (itNorm && (itNorm.includes(norm) || norm.includes(itNorm))) {
                partialHits.push({ sectionIdx: sIdx, itemIdx });
              }
            });
          }

          if (partialHits.length === 1) return partialHits[0];
          if (partialHits.length > 1 && preferredSectionIdx !== -1) {
            const inPref = partialHits.filter(h => h.sectionIdx === preferredSectionIdx);
            if (inPref.length === 1) return inPref[0];
          }
          return null;
        };

        const now = Date.now();
        let addedCount = 0;
        let updatedQtyCount = 0;
        let reanimatedCount = 0;
        let checkedCount = 0;
        let uncheckedCount = 0;
        let removedCount = 0;
        const skippedItems: string[] = [];
        const notFoundItems: string[] = [];

        for (const op of rawOps) {
          if (!op || typeof op !== 'object') continue;
          const opAction = op.action as 'add' | 'check' | 'uncheck' | 'remove';
          const opText = String(op.text || '').trim();
          if (!opText) continue;
          const opQuantity = typeof op.quantity === 'string' && op.quantity.trim() ? op.quantity.trim() : undefined;
          const opSectionTitle = typeof op.sectionTitle === 'string' ? op.sectionTitle.trim() : '';

          const secMatch = opSectionTitle
            ? findSectionMatch(baseSections, opSectionTitle)
            : { index: -1, matchType: 'none' as const };
          const preferredSecIdx = secMatch.index;

          if (opAction === 'add') {
            const existingHit = findChecklistItem(baseSections, opText, preferredSecIdx, false);
            if (existingHit) {
              const targetSec = baseSections[existingHit.sectionIdx];
              targetSec.mode = 'checklist';
              targetSec.items = targetSec.items || [];
              const existingItem = targetSec.items[existingHit.itemIdx];

              if (!existingItem.checked) {
                if (opQuantity !== undefined) {
                  targetSec.items[existingHit.itemIdx] = {
                    ...existingItem,
                    quantity: opQuantity,
                    updatedAt: now
                  };
                  updatedQtyCount++;
                } else {
                  skippedItems.push(existingItem.text);
                }
              } else {
                targetSec.items[existingHit.itemIdx] = {
                  ...existingItem,
                  checked: false,
                  updatedAt: now,
                  ...(opQuantity !== undefined ? { quantity: opQuantity } : {})
                };
                reanimatedCount++;
              }
              continue;
            }

            let targetSecIdx = preferredSecIdx;
            if (targetSecIdx === -1 && !opSectionTitle) {
              const firstChecklistIdx = baseSections.findIndex(s => s.mode === 'checklist');
              if (firstChecklistIdx !== -1) {
                targetSecIdx = firstChecklistIdx;
              }
            }

            if (targetSecIdx === -1) {
              const newSecTitle = opSectionTitle || 'Список';
              baseSections.push({
                id: baseSections.length === 0 ? 'default' : crypto.randomUUID(),
                title: newSecTitle,
                content: '',
                mode: 'checklist',
                items: []
              });
              targetSecIdx = baseSections.length - 1;
            } else {
              baseSections[targetSecIdx].mode = 'checklist';
              if (!Array.isArray(baseSections[targetSecIdx].items)) {
                baseSections[targetSecIdx].items = [];
              }
            }

            const newItem: ChecklistItem = {
              id: crypto.randomUUID(),
              text: opText,
              ...(opQuantity ? { quantity: opQuantity } : {}),
              checked: false,
              updatedAt: now
            };
            baseSections[targetSecIdx].items!.push(newItem);
            addedCount++;
          } else if (opAction === 'check' || opAction === 'uncheck') {
            const existingHit = findChecklistItem(baseSections, opText, preferredSecIdx, true);
            if (!existingHit) {
              notFoundItems.push(opText);
              continue;
            }
            const targetSec = baseSections[existingHit.sectionIdx];
            const existingItem = targetSec.items![existingHit.itemIdx];
            const nextChecked = opAction === 'check';
            targetSec.items![existingHit.itemIdx] = {
              ...existingItem,
              checked: nextChecked,
              updatedAt: now,
              ...(opQuantity !== undefined ? { quantity: opQuantity } : {})
            };
            if (nextChecked) checkedCount++;
            else uncheckedCount++;
          } else if (opAction === 'remove') {
            const existingHit = findChecklistItem(baseSections, opText, preferredSecIdx, true);
            if (!existingHit) {
              notFoundItems.push(opText);
              continue;
            }
            const targetSec = baseSections[existingHit.sectionIdx];
            targetSec.items = (targetSec.items || []).filter((_, idx) => idx !== existingHit.itemIdx);
            removedCount++;
          }
        }

        const resolvedTitle = existingNote?.content || rawNoteTitle || 'Покупки';
        const defaultTags = isShoppingListQuery(resolvedTitle) ? ['shopping', 'list'] : ['list'];
        const incomingTags = Array.isArray(args.tags)
          ? args.tags.map((t: string) => String(t).toLowerCase().trim()).filter(Boolean)
          : [];

        if (existingNote) {
          const mergedTags = Array.from(
            new Set([
              ...(existingNote.tags || []),
              ...incomingTags,
              ...(existingNote.tags?.length ? [] : defaultTags)
            ])
          );
          onUpdateThought(existingNote.id, {
            sections: baseSections,
            ...(mergedTags.length > 0 ? { tags: mergedTags } : {})
          });
        } else {
          const newId = crypto.randomUUID();
          const finalTags = Array.from(new Set([...defaultTags, ...incomingTags]));
          const newThought: Thought = {
            id: newId,
            content: resolvedTitle,
            notes: '',
            sections: baseSections,
            type: 'idea',
            tags: finalTags,
            createdAt: now
          };
          onAddThought(newThought);
          existingNote = newThought;
        }

        const summaryParts: string[] = [];
        if (addedCount > 0) summaryParts.push(`добавлено: ${addedCount}`);
        if (reanimatedCount > 0) summaryParts.push(`возвращено в активные: ${reanimatedCount}`);
        if (updatedQtyCount > 0) summaryParts.push(`обновлено количество: ${updatedQtyCount}`);
        if (checkedCount > 0) summaryParts.push(`отмечено: ${checkedCount}`);
        if (uncheckedCount > 0) summaryParts.push(`снята отметка: ${uncheckedCount}`);
        if (removedCount > 0) summaryParts.push(`удалено: ${removedCount}`);
        if (skippedItems.length > 0) summaryParts.push(`уже в списке: ${skippedItems.join(', ')}`);
        if (notFoundItems.length > 0) summaryParts.push(`не найдены: ${notFoundItems.join(', ')}`);

        logger.log('Tool', `Чек-лист "${resolvedTitle}" обновлён (${summaryParts.join('; ') || 'без изменений'})`, 'success');
        return {
          success: true,
          message: `Чек-лист «${resolvedTitle}» обновлён (${summaryParts.join('; ') || 'без изменений'}).`,
          data: {
            noteId: existingNote.id,
            title: resolvedTitle,
            sections: baseSections.map(s => ({
              id: s.id,
              title: s.title,
              mode: s.mode || 'text',
              itemsCount: s.items?.length || 0,
              activeCount: (s.items || []).filter(i => !i.checked).length
            })),
            stats: {
              addedCount,
              reanimatedCount,
              updatedQtyCount,
              checkedCount,
              uncheckedCount,
              removedCount,
              notFoundItems
            }
          }
        };
      }

      if (action === 'create') {
        const hasCustomSections = Array.isArray(args.sections) && args.sections.length > 0;
        const noteSections = hasCustomSections
          ? args.sections.map((s: { title?: string; content?: string }, idx: number) => ({
              id: idx === 0 ? 'default' : crypto.randomUUID(),
              title: String(s?.title || 'Раздел').trim() || 'Раздел',
              content: String(s?.content || '')
            }))
          : [
              {
                id: 'default',
                title: args.sectionTitle || 'Заметки',
                content: args.content || ''
              }
            ];
        const firstSectionContent = noteSections[0]?.content || '';
        const title =
          args.title ||
          (firstSectionContent
            ? firstSectionContent.slice(0, 50) + (firstSectionContent.length > 50 ? '...' : '')
            : 'Новая заметка');

        const existingNote = findMatchingNote(thoughts, title);
        if (existingNote) {
          const updatedSections =
            existingNote.sections && existingNote.sections.length > 0
              ? existingNote.sections.map(s => ({ ...s }))
              : [{ id: 'default', title: 'Заметки', content: existingNote.notes || '' }];

          if (hasCustomSections) {
            for (const incomingSec of noteSections) {
              const incomingContent = String(incomingSec.content || '');
              const match = findSectionMatch(updatedSections, incomingSec.title);
              if (match.index !== -1) {
                updatedSections[match.index] = {
                  ...updatedSections[match.index],
                  content: appendBlockText(updatedSections[match.index].content, incomingContent)
                };
              } else {
                updatedSections.push({
                  id: crypto.randomUUID(),
                  title: incomingSec.title,
                  content: incomingContent
                });
              }
            }
          } else {
            const incomingContent = String(args.content || '');
            if (args.sectionTitle) {
              const match = findSectionMatch(updatedSections, String(args.sectionTitle));
              if (match.index !== -1) {
                updatedSections[match.index] = {
                  ...updatedSections[match.index],
                  content: appendBlockText(updatedSections[match.index].content, incomingContent)
                };
              } else {
                updatedSections.push({
                  id: crypto.randomUUID(),
                  title: String(args.sectionTitle).trim(),
                  content: incomingContent
                });
              }
            } else {
              const defaultMatch = findSectionMatch(updatedSections, 'Заметки');
              const targetIdx = defaultMatch.index !== -1 ? defaultMatch.index : 0;
              updatedSections[targetIdx] = {
                ...updatedSections[targetIdx],
                content: appendBlockText(updatedSections[targetIdx].content, incomingContent)
              };
            }
          }

          const mergedTags = Array.isArray(args.tags)
            ? Array.from(
                new Set([
                  ...(existingNote.tags || []),
                  ...args.tags.map((t: string) => t.toLowerCase().trim()).filter(Boolean)
                ])
              )
            : existingNote.tags;

          onUpdateThought(existingNote.id, {
            sections: updatedSections,
            notes: updatedSections[0]?.content || '',
            ...(mergedTags ? { tags: mergedTags } : {})
          });

          const existingSectionTitles = updatedSections.map(s => s.title);
          logger.log('Tool', `Запись добавлена в существующую заметку "${existingNote.content}"`, 'success');
          return {
            success: true,
            message: `Найдена существующая заметка "${existingNote.content}" (ID: ${existingNote.id}). Дубликат не создан — контент добавлен в неё.`,
            data: {
              mergedIntoExistingNote: true,
              noteId: existingNote.id,
              title: existingNote.content,
              existingSections: existingSectionTitles
            }
          };
        }

        const newId = crypto.randomUUID();
        const candidateThought: Thought = {
          id: newId,
          content: title,
          notes: firstSectionContent,
          sections: noteSections,
          type: 'idea',
          tags: (args.tags || []).map((t: string) => t.toLowerCase().trim()),
          createdAt: Date.now()
        };

        const searchableText = buildSearchableText('thoughts', candidateThought);
        const embedding = await generateEmbedding(searchableText);
        if (embedding) {
          const { duplicate, related } = findSimilarItems(embedding, thoughts);
          if (duplicate) {
            const existing = duplicate.item;
            const merged = mergeDuplicateThoughts(existing, { ...candidateThought, embedding });
            onUpdateThought(existing.id, {
              notes: merged.notes,
              tags: merged.tags,
              sections: merged.sections,
              embedding: merged.embedding
            });
            const simPct = Math.round(duplicate.similarity * 100);
            logger.log('Tool', `Заметка объединена с существующей "${existing.content}" (${simPct}%)`, 'success');
            return {
              success: true,
              message: `Найдена семантически похожая заметка ("${existing.content}", сходство ${simPct}%). Вместо создания дубликата новая запись объединена с существующей заметкой (ID: ${existing.id}).`,
              data: { id: existing.id, merged: true, similarity: duplicate.similarity }
            };
          }

          candidateThought.embedding = embedding;
          if (related.length > 0) {
            candidateThought.links = related.map(r => ({
              targetId: r.item.id,
              type: 'related' as const
            }));
          }
        }

        onAddThought(candidateThought);
        logger.log('Tool', `Заметка создана: "${title}"`, 'success');
        return {
          success: true,
          message: `Заметка "${title}" создана.`,
          data: { id: newId, relatedCount: candidateThought.links?.length || 0 }
        };
      }

      // Strict exact-UUID lookup for update / delete / delete_section
      const exactNote = args.id ? thoughts.find(t => t.id === args.id) : undefined;
      if (!exactNote) {
        const q = String(args.title || args.content || args.id || '').toLowerCase().trim();
        const filtered = q
          ? thoughts.filter(
              t =>
                t.content.toLowerCase().includes(q) ||
                (t.notes && t.notes.toLowerCase().includes(q))
            )
          : thoughts;
        return buildCandidateError(
          'Заметка',
          filtered.slice(0, 10).map(t => ({ id: t.id, label: t.content }))
        );
      }

      if (action === 'delete') {
        onDeleteThought(exactNote.id);
        logger.log('Tool', `Заметка удалена: "${exactNote.content}"`, 'success');
        return { success: true, message: `Заметка "${exactNote.content}" удалена.` };
      }

      if (action === 'update' || action === 'delete_section') {
        const mode = args.mode || 'append';
        const updates: Partial<Thought> = {};
        if (args.title) updates.content = args.title;
        if (args.tags) updates.tags = args.tags.map((t: string) => t.toLowerCase().trim());

        const isDeletingSection = action === 'delete_section' || Boolean(args.deleteSection);
        const hasSectionChange =
          isDeletingSection ||
          args.content !== undefined ||
          Boolean(args.newSectionTitle);

        if (hasSectionChange) {
          const sections =
            exactNote.sections && exactNote.sections.length > 0
              ? exactNote.sections.map(s => ({ ...s }))
              : [{ id: 'default', title: 'Заметки', content: exactNote.notes || '' }];

          const hasExplicitSectionTitle = Boolean(args.sectionTitle && String(args.sectionTitle).trim());
          const matchResult = findSectionMatch(sections, String(args.sectionTitle || 'Заметки'));
          let sectionIdx = matchResult.index;
          const effectiveMode = matchResult.matchType === 'stem' ? 'append' : mode;

          if (sectionIdx === -1 && !hasExplicitSectionTitle && !isDeletingSection) {
            sectionIdx = 0;
          }

          if (isDeletingSection) {
            if (sectionIdx === -1) {
              return {
                success: false,
                message: `Раздел "${args.sectionTitle || 'Заметки'}" не найден в заметке "${exactNote.content}". Доступные разделы: ${sections.map(s => s.title).join(', ')}.`
              };
            }
            const nextSections = sections.filter((_, idx) => idx !== sectionIdx);
            if (nextSections.length === 0) {
              nextSections.push({ id: 'default', title: 'Заметки', content: '' });
            }
            updates.sections = nextSections;
            updates.notes = nextSections[0]?.content || '';
          } else {
            if (sectionIdx !== -1) {
              const section = sections[sectionIdx];
              let newText = section.content;
              if (args.content !== undefined) {
                const incomingContent = String(args.content);
                if (effectiveMode === 'append') {
                  newText = appendBlockText(section.content, incomingContent);
                } else {
                  newText = incomingContent;
                }
              }
              const updatedTitle = args.newSectionTitle
                ? String(args.newSectionTitle).trim()
                : section.title;
              sections[sectionIdx] = { ...section, title: updatedTitle, content: newText };
            } else {
              if (hasExplicitSectionTitle && args.allowNewSection !== true) {
                const existingSectionTitles = sections.map(s => s.title);
                const instruction =
                  "Раздел не найден. Проверь список existingSections: если новый текст относится к одной из существующих тем/категорий — вызови manage_knowledge повторно с точным названием из existingSections и mode: 'append'. Передавай allowNewSection: true ТОЛЬКО если это принципиально новая категория, которой ещё нет в списке.";
                return {
                  success: false,
                  message: `${instruction} Существующие разделы: ${existingSectionTitles.join(', ')}.`,
                  data: {
                    error: 'SECTION_NOT_FOUND',
                    noteId: exactNote.id,
                    existingSections: existingSectionTitles,
                    instruction
                  }
                };
              }

              const createdTitle = String(args.newSectionTitle || args.sectionTitle || 'Заметки').trim();
              sections.push({
                id: crypto.randomUUID(),
                title: createdTitle,
                content: args.content !== undefined ? String(args.content) : ''
              });
            }

            updates.sections = sections;
            updates.notes = sections[0]?.content || '';
          }
        }

        onUpdateThought(exactNote.id, updates);
        logger.log('Tool', `Заметка обновлена: "${exactNote.content}"`, 'success');
        return {
          success: true,
          message: `Заметка "${exactNote.content}" обновлена.`,
          data: {
            noteId: exactNote.id,
            existingSections: (updates.sections || exactNote.sections || []).map(s => s.title)
          }
        };
      }

      return { success: false, message: `Неизвестное действие над заметкой: ${action}` };
    }

    case 'manage_habit': {
      const action = args.action || 'toggle';
      if (action === 'create') {
        if (!onAddHabit) return { success: false, message: `Функция создания привычек недоступна.` };
        const newId = crypto.randomUUID();
        const newHabit: Habit = {
          id: newId,
          title: args.title || 'Новая привычка',
          color: args.color || '#10b981',
          completedDates: [],
          createdAt: Date.now()
        };
        onAddHabit(newHabit);
        logger.log('Tool', `Привычка создана: "${newHabit.title}"`, 'success');
        return { success: true, message: `Привычка "${newHabit.title}" создана.`, data: { id: newId } };
      }

      const exactHabit = args.id ? habits.find(h => h.id === args.id) : undefined;

      if (action === 'toggle') {
        if (!onToggleHabit) return { success: false, message: `Функция отметки привычек недоступна.` };
        let targetHabit = exactHabit;
        if (!targetHabit && args.title) {
          const q = String(args.title).toLowerCase().trim();
          const matches = habits.filter(h => h.title.toLowerCase().includes(q));
          if (matches.length === 1) {
            targetHabit = matches[0];
          } else {
            return buildCandidateError(
              'Привычка',
              matches.slice(0, 10).map(h => ({ id: h.id, label: h.title }))
            );
          }
        }
        if (!targetHabit) {
          return buildCandidateError(
            'Привычка',
            habits.slice(0, 10).map(h => ({ id: h.id, label: h.title }))
          );
        }
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        onToggleHabit(targetHabit.id, todayStr);
        logger.log('Tool', `Привычка отмечена: "${targetHabit.title}"`, 'success');
        return { success: true, message: `Привычка "${targetHabit.title}" переключена на сегодня.` };
      }

      if (action === 'delete') {
        if (!onDeleteHabit) return { success: false, message: `Функция удаления привычек недоступна.` };
        if (!exactHabit) {
          const q = String(args.title || args.id || '').toLowerCase().trim();
          const filtered = q ? habits.filter(h => h.title.toLowerCase().includes(q)) : habits;
          return buildCandidateError(
            'Привычка',
            filtered.slice(0, 10).map(h => ({ id: h.id, label: h.title }))
          );
        }
        onDeleteHabit(exactHabit.id);
        logger.log('Tool', `Привычка удалена: "${exactHabit.title}"`, 'success');
        return { success: true, message: `Привычка "${exactHabit.title}" удалена.` };
      }

      return { success: false, message: `Неизвестное действие над привычкой: ${action}` };
    }

    case 'manage_project': {
      const action = args.action || 'create';
      if (action === 'create') {
        const title = String(args.title || '').trim() || 'Новый проект';
        const existingProject = findMatchingProject(projects, title);
        if (existingProject) {
          logger.log('Tool', `Найден существующий проект "${existingProject.title}"`, 'info');
          return {
            success: true,
            message: `Проект "${existingProject.title}" уже существует (ID: ${existingProject.id}). Дубликат не создан.`,
            data: {
              mergedIntoExistingProject: true,
              projectId: existingProject.id,
              title: existingProject.title
            }
          };
        }

        const newId = crypto.randomUUID();
        const newProject: Project = {
          id: newId,
          title,
          description: args.description || '',
          color: args.color || '#6366f1',
          columns: DEFAULT_PROJECT_COLUMNS.map(col => ({ ...col })),
          createdAt: Date.now()
        };
        onAddProject(newProject);
        logger.log('Tool', `Проект создан: "${newProject.title}"`, 'success');
        return {
          success: true,
          message: `Проект "${newProject.title}" создан.`,
          data: { id: newId, projectId: newId, title: newProject.title }
        };
      }

      const exactProject = args.id ? projects.find(p => p.id === args.id) : undefined;
      if (!exactProject) {
        const q = String(args.title || args.id || '').toLowerCase().trim();
        const filtered = q ? projects.filter(p => p.title.toLowerCase().includes(q)) : projects;
        return buildCandidateError(
          'Проект',
          filtered.slice(0, 10).map(p => ({ id: p.id, label: p.title }))
        );
      }

      if (action === 'update') {
        const updates = cleanUpdates({
          title: args.title,
          description: args.description,
          color: args.color
        });
        onUpdateProject(exactProject.id, updates);
        logger.log('Tool', `Проект обновлен: "${exactProject.title}"`, 'success');
        return { success: true, message: `Проект "${exactProject.title}" обновлен.` };
      }

      if (action === 'delete') {
        if (onDeleteProject) {
          onDeleteProject(exactProject.id);
          logger.log('Tool', `Проект удален: "${exactProject.title}"`, 'success');
          return { success: true, message: `Проект "${exactProject.title}" удален.` };
        }
        return { success: false, message: `Удаление проектов недоступно.` };
      }

      return { success: false, message: `Неизвестное действие над проектом: ${action}` };
    }

    case 'manage_memory':
    case 'remember_fact': {
      const action = args.action || 'create';
      const factContent = args.content || args.fact || '';
      const validCategories = ['identity', 'people', 'work', 'health', 'places', 'preferences', 'other'] as const;
      const resolveCategory = (rawCat: unknown, fallback: Memory['category'] = 'other'): Memory['category'] => {
        if (typeof rawCat === 'string' && (validCategories as readonly string[]).includes(rawCat)) {
          return rawCat as Memory['category'];
        }
        return fallback;
      };
      const normalizeImportance = (rawImp: unknown, fallback = 3): number => {
        const parsed = Number(rawImp);
        if (Number.isFinite(parsed)) {
          return Math.max(1, Math.min(5, Math.round(parsed)));
        }
        return fallback;
      };

      if (action === 'create') {
        if (!factContent.trim()) {
          return { success: false, message: `Текст факта отсутствует.` };
        }
        const newId = crypto.randomUUID();
        const importance = normalizeImportance(args.importance, 3);
        const category = resolveCategory(args.category, 'other');
        const isPinned = typeof args.isPinned === 'boolean' ? args.isPinned : importance === 5;
        const candidateMemory: Memory = {
          id: newId,
          content: factContent.trim(),
          type: (args.type as 'short_term' | 'long_term') || 'long_term',
          category,
          importance,
          isPinned,
          createdAt: Date.now()
        };

        const embedding = await generateEmbedding(candidateMemory.content);
        if (embedding) {
          const { duplicate } = findSimilarItems(embedding, memories);
          if (duplicate) {
            const existing = duplicate.item;
            const merged = mergeDuplicateMemories(existing, { ...candidateMemory, embedding });
            onUpdateMemory(existing.id, {
              content: merged.content,
              type: merged.type,
              category: merged.category,
              isPinned: merged.isPinned,
              importance: merged.importance,
              embedding: merged.embedding
            });
            const simPct = Math.round(duplicate.similarity * 100);
            logger.log('Tool', `Память объединена с существующим фактом (${simPct}%)`, 'success');
            return {
              success: true,
              message: `Найден похожий факт в памяти ("${existing.content}", сходство ${simPct}%). Вместо создания дубликата запись объединена с существующим фактом (ID: ${existing.id}).`,
              data: { id: existing.id, merged: true, similarity: duplicate.similarity }
            };
          }
          candidateMemory.embedding = embedding;
        }

        onAddMemory(candidateMemory);
        logger.log('Tool', `Память обновлена: "${factContent}"`, 'success');
        return { success: true, message: `Запомнил: "${factContent}".`, data: { id: newId } };
      }

      const exactMemory = args.id ? memories.find(m => m.id === args.id) : undefined;
      if (!exactMemory) {
        const q = String(args.content || args.id || '').toLowerCase().trim();
        const filtered = q ? memories.filter(m => m.content.toLowerCase().includes(q)) : memories;
        return buildCandidateError(
          'Запись памяти',
          filtered.slice(0, 10).map(m => ({ id: m.id, label: m.content }))
        );
      }

      if (action === 'update') {
        const nextImportance = args.importance !== undefined
          ? normalizeImportance(args.importance, exactMemory.importance || 3)
          : (exactMemory.importance || 3);
        const nextCategory = args.category !== undefined
          ? resolveCategory(args.category, exactMemory.category || 'other')
          : (exactMemory.category || 'other');
        const nextIsPinned = typeof args.isPinned === 'boolean'
          ? args.isPinned
          : (exactMemory.isPinned ?? (nextImportance === 5));

        onUpdateMemory(exactMemory.id, {
          content: args.content || exactMemory.content,
          type: args.type || exactMemory.type,
          category: nextCategory,
          importance: nextImportance,
          isPinned: nextIsPinned
        });
        logger.log('Tool', `Память изменена: "${exactMemory.id}"`, 'success');
        return { success: true, message: `Запись памяти обновлена.` };
      }

      if (action === 'delete') {
        onDeleteMemory(exactMemory.id);
        logger.log('Tool', `Память удалена: "${exactMemory.content}"`, 'success');
        return { success: true, message: `Факт удален из памяти.` };
      }

      return { success: false, message: `Неизвестное действие над памятью: ${action}` };
    }

    case 'manage_interface':
    case 'manage_speech_settings':
    case 'ui_control': {
      const action = args.action || args.command || 'get_current_settings';

      if (action === 'set_theme' && (args.theme || args.value || args.themeName)) {
        onSetTheme((args.theme || args.value || args.themeName) as ThemeKey);
        return { success: true, message: `Тема оформления изменена.` };
      }
      if (action === 'start_focus') {
        const rawDuration = args.duration ?? args.minutes ?? args.value ?? 25;
        const parsedDuration = typeof rawDuration === 'number' ? rawDuration : parseInt(String(rawDuration), 10);
        const minutes = Number.isFinite(parsedDuration) && parsedDuration > 0 ? Math.round(parsedDuration) : 25;
        const rawLabel = args.title ?? args.label ?? args.taskName;
        const label = typeof rawLabel === 'string' && rawLabel.trim() ? rawLabel.trim() : undefined;
        onStartFocus(minutes, label);
        return {
          success: true,
          message: `Таймер фокуса${label ? ` («${label}»)` : ''} запущен на ${minutes} мин.`
        };
      }
      if (action === 'enable_asmr' && onApplyASMR) {
        onApplyASMR();
        return { success: true, message: `Пресет «Шёпот» (ASMR) активирован.` };
      }

      const rawCurVoice = (typeof localStorage !== 'undefined' ? localStorage.getItem('sb_voice') : null) || 'Aoede';
      const curVoice = VOICE_PROFILES[rawCurVoice] ? rawCurVoice : 'Aoede';
      const curPreset = (typeof localStorage !== 'undefined' ? localStorage.getItem('sb_voice_preset') : null) || 'intimate';
      const curSpeed = (typeof localStorage !== 'undefined' ? localStorage.getItem('sb_voice_speed') : null) || '0.94';
      const curVolume = (typeof localStorage !== 'undefined' ? localStorage.getItem('sb_voice_volume') : null) || '1.15';
      const curPitch = (typeof localStorage !== 'undefined' ? localStorage.getItem('sb_voice_pitch') : null) || '-60';
      const curAutoVoice = (typeof localStorage !== 'undefined' ? localStorage.getItem('sb_auto_voice') : null) !== 'false';

      if (action === 'list_available_voices') {
        const listText = Object.values(VOICE_PROFILES).map(vp => {
          const isCur = vp.id.toLowerCase() === curVoice.toLowerCase();
          return `• ${vp.id} (${vp.genderRu}) — ${vp.toneRu}${isCur ? ' [АКТИВЕН СЕЙЧАС]' : ''}`;
        }).join('\n');
        return {
          success: true,
          message: `Доступны 4 женских пресета озвучки:\n• Интимный (Kore)\n• Шёпот (Zephyr)\n• Яркий эмоциональный (Autonoe)\n• Супер интимный (Callirrhoe)\n\nА также 7 женских голосов:\n${listText}`,
          data: { voices: VOICE_PROFILES, currentVoice: curVoice, currentPreset: curPreset }
        };
      }

      if (action === 'get_current_settings') {
        const prof = VOICE_PROFILES[curVoice] || VOICE_PROFILES.Aoede;
        return {
          success: true,
          message: `Текущие настройки озвучки:\n• Женский голос: ${prof.id} (${prof.toneRu})\n• Активный пресет: ${curPreset}\n• Автоозвучка ответов: ${curAutoVoice ? 'Включена' : 'Выключена'}`,
          data: { voice: curVoice, preset: curPreset, speed: curSpeed, volume: curVolume, pitch: curPitch, autoVoice: curAutoVoice }
        };
      }

      if (action === 'set_voice' || action === 'change_voice') {
        const resolved = resolveVoice(args.voice || args.value, curVoice);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('sb_voice', resolved.voice);
          if (resolved.presetId) {
            localStorage.setItem('sb_voice_preset', resolved.presetId);
          }
        }
        if (context.onSwitchVoice) {
          context.onSwitchVoice(resolved.voice);
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('voice_changed', { detail: { voice: resolved.voice, preset: resolved.presetId } }));
          window.dispatchEvent(new CustomEvent('speech_settings_changed', { detail: { voice: resolved.voice, preset: resolved.presetId } }));
        }
        return {
          success: true,
          message: `Женский голос переключен: ${resolved.note} (${resolved.profile.toneRu.toLowerCase()}). Настройки применились мгновенно.`,
          data: { voice: resolved.voice, profile: resolved.profile, preset: resolved.presetId }
        };
      }

      if (action === 'set_speed') {
        const rawSpeed = typeof args.speed === 'number' ? args.speed : parseFloat(args.value || '1.0');
        const clampedSpeed = Math.max(0.5, Math.min(2.0, rawSpeed || 1.0));
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('sb_voice_speed', clampedSpeed.toFixed(2));
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('speech_settings_changed', { detail: { speed: clampedSpeed } }));
        }
        return {
          success: true,
          message: `Скорость озвучки установлена на ${clampedSpeed.toFixed(2)}x.`,
          data: { speed: clampedSpeed }
        };
      }

      if (action === 'set_volume') {
        const rawVol = typeof args.volume === 'number' ? args.volume : parseFloat(args.value || '1.0');
        const clampedVol = Math.max(0.1, Math.min(1.5, rawVol || 1.0));
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('sb_voice_volume', clampedVol.toFixed(2));
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('speech_settings_changed', { detail: { volume: clampedVol } }));
        }
        return {
          success: true,
          message: `Громкость озвучки установлена на ${Math.round(clampedVol * 100)}%.`,
          data: { volume: clampedVol }
        };
      }

      if (action === 'set_pitch') {
        const rawPitch = typeof args.pitch === 'number' ? args.pitch : parseFloat(args.value || '0');
        const clampedPitch = Math.max(-1200, Math.min(1200, rawPitch || 0));
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('sb_voice_pitch', clampedPitch.toString());
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('speech_settings_changed', { detail: { pitch: clampedPitch } }));
        }
        return {
          success: true,
          message: `Высота тона речи установлена на ${clampedPitch > 0 ? '+' : ''}${clampedPitch}.`,
          data: { pitch: clampedPitch }
        };
      }

      if (action === 'toggle_auto_voice') {
        const nextVal = typeof args.autoVoice === 'boolean' ? args.autoVoice : !curAutoVoice;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('sb_auto_voice', nextVal.toString());
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('speech_settings_changed', { detail: { autoVoice: nextVal } }));
        }
        return {
          success: true,
          message: `Автоозвучка ответов в текстовом чате ${nextVal ? 'включена' : 'выключена'}.`,
          data: { autoVoice: nextVal }
        };
      }

      if (action === 'reset_defaults') {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('sb_voice', 'Kore');
          localStorage.setItem('sb_voice_preset', 'intimate');
          localStorage.setItem('sb_voice_speed', '0.94');
          localStorage.setItem('sb_voice_volume', '1.15');
          localStorage.setItem('sb_voice_pitch', '-60');
          localStorage.setItem('sb_auto_voice', 'true');
        }
        if (context.onSwitchVoice) {
          context.onSwitchVoice('Kore');
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('voice_changed', { detail: { voice: 'Kore', preset: 'intimate' } }));
          window.dispatchEvent(new CustomEvent('speech_settings_changed', { detail: { voice: 'Kore', preset: 'intimate', speed: 0.94, volume: 1.15, pitch: -60, autoVoice: true } }));
        }
        return {
          success: true,
          message: `Настройки озвучки сброшены к пресету «Интимный» (женский голос Kore).`,
          data: { voice: 'Kore', preset: 'intimate', speed: 0.94, volume: 1.15, pitch: -60 }
        };
      }

      return { success: true, message: `Настройки интерфейса и озвучки обновлены.` };
    }

    case 'manage_calendar_event': {
      try {
        const {
          createCalendarEvent,
          updateCalendarEvent,
          deleteCalendarEvent,
          listCalendarEvents,
          ensureAccessToken
        } = await import('./googleService');
        const token = await ensureAccessToken(false);
        if (!token) {
          return {
            success: false,
            message: 'Google Calendar не подключен в этой сессии. Пользователю нужно открыть настройки аккаунта и нажать "Подключить Google".'
          };
        }

        const action = args.action || 'create';
        if (action === 'create') {
          const title = args.title || 'Встреча / Событие';
          const startTime = args.startTime;
          if (!startTime) {
            return { success: false, message: 'Не указано время начала события. Уточни у пользователя, во сколько именно поставить встречу.' };
          }

          const reminders = Array.isArray(args.reminderMinutes) && args.reminderMinutes.length > 0
            ? args.reminderMinutes
            : [120, 10];

          const res = await createCalendarEvent(title, startTime, args.endTime, args.description || '', token, reminders);
          if (res.success) {
            const remindersDesc = reminders.map((m: number) => m >= 60 ? `${Math.round(m / 60)} ч.` : `${m} мин.`).join(' и ');
            return {
              success: true,
              message: `Событие "${title}" успешно добавлено в Google Календарь на ${startTime} с напоминанием за [${remindersDesc}]. Push-уведомление придет на телефон/ПК даже при закрытом приложении.`,
              data: { eventId: res.eventId }
            };
          } else {
            return { success: false, message: `Не удалось создать событие: ${res.error}` };
          }
        }

        if (action === 'update') {
          if (!args.id) return { success: false, message: 'Не указан ID события для обновления.' };
          const ok = await updateCalendarEvent(
            args.id,
            {
              title: args.title,
              startTime: args.startTime,
              endTime: args.endTime,
              description: args.description,
              reminderMinutes: Array.isArray(args.reminderMinutes) ? args.reminderMinutes : undefined
            },
            token
          );
          return {
            success: ok,
            message: ok ? 'Событие в Google Calendar обновлено.' : 'Не удалось обновить событие в Google Calendar.'
          };
        }

        if (action === 'delete') {
          if (!args.id) return { success: false, message: 'Не указан ID события для удаления.' };
          const ok = await deleteCalendarEvent(args.id, token);
          return { success: ok, message: ok ? 'Событие удалено из Google Calendar.' : 'Не удалось удалить событие.' };
        }

        if (action === 'list') {
          const events = await listCalendarEvents(token);
          const summary = events.slice(0, 10).map(e => `- ${e.summary} (${e.start?.dateTime || e.start?.date}) [ID: ${e.id}]`).join('\n');
          return { success: true, message: summary ? `Ближайшие события из Google Календаря:\n${summary}` : 'В Google Календаре нет предстоящих событий.' };
        }

        return { success: false, message: `Неизвестное действие: ${action}` };
      } catch (e: any) {
        return { success: false, message: `Ошибка работы с Google Calendar: ${e.message}` };
      }
    }

    case 'google_maps_places_and_routes': {
      try {
        const { searchPlaces, getDirectionsAndETA } = await import('./googleMapsService');
        const action = args.action || 'search_places';

        if (action === 'search_places' || action === 'get_reviews') {
          const res = await searchPlaces(args.query || 'заведение', args.location);
          const placesText = res.places.map(p => {
            const ratingLine = p.rating > 0
              ? `\n- Оценка: ⭐ ${p.rating}${p.userRatingsTotal > 0 ? ` (${p.userRatingsTotal} отзывов)` : ''}`
              : '';
            const reviewsBlock = p.reviews && p.reviews.length > 0
              ? `\n\n💬 Что говорят посетители (отзывы):\n` + p.reviews.map(r => `• "${r.text}" (${r.author}, ${r.rating}⭐, ${r.timeAgo})`).join('\n')
              : '';
            const highlightsBlock = p.highlights && p.highlights.length > 0
              ? `\nОсобенности: ${p.highlights.join(' • ')}`
              : '';
            const summaryBlock = p.summary ? `\nОписание: ${p.summary}` : '';

            return `📍 ${p.name}\n- Адрес: ${p.address}\n- Категория: ${p.category}${ratingLine}\n- Чек: ${p.priceLevel}\n- Режим работы: ${p.openingHours}${summaryBlock}${highlightsBlock}${reviewsBlock}\n🔗 Google Maps: ${p.googleMapsUrl}`;
          }).join('\n\n---\n\n');

          const sourcesBlock = res.sources && res.sources.length > 0
            ? `\n\nИсточники Google Поиска:\n` + res.sources.map(s => `- [${s.title}](${s.url})`).join('\n')
            : '';

          return {
            success: true,
            message: `Результаты поиска по "${args.query}":\n\n${placesText}${sourcesBlock}`,
            data: res
          };
        }

        if (action === 'get_directions') {
          const mode = args.travelMode || 'transit';
          const res = await getDirectionsAndETA(
            args.origin || 'Текущее местоположение',
            args.destination || args.query || 'Место назначения',
            mode
          );
          const stepsText = res.steps.map((s, idx) => `${idx + 1}. ${s}`).join('\n');
          const transitDetails = [
            res.transitLine || 'Общественный транспорт',
            res.nextDeparture ? `отправление: ${res.nextDeparture}` : null,
            res.transitInterval ? `интервал: ${res.transitInterval}` : null
          ].filter(Boolean).join(', ');
          const transitHeader = res.travelMode === 'transit'
            ? `🚌 ${transitDetails}`
            : res.travelMode === 'driving' ? '🚗 Автомобиль' : '🚶 Пешком';

          const sourcesBlock = res.sources && res.sources.length > 0
            ? `\n\nИсточники:\n` + res.sources.map(s => `- [${s.title}](${s.url})`).join('\n')
            : '';

          return {
            success: true,
            message: `Маршрут Google Maps (${transitHeader}):\n- Время в пути: ${res.duration}\n- Расстояние: ${res.distance}\n- Маршрут: ${res.routeSummary}\n\nПошагово:\n${stepsText}\n\n💡 Совет по отправлению: ${res.departureAdvice}\n🔗 Ссылка на маршрут: ${res.googleMapsUrl}${sourcesBlock}`,
            data: res
          };
        }

        return { success: false, message: `Неизвестное действие: ${action}` };
      } catch (e: any) {
        return { success: false, message: `Ошибка работы с Google Maps: ${e.message}` };
      }
    }

    case 'send_chat_message': {
      const rawText = String(args.text || '').trim();
      if (!rawText) {
        return { success: false, message: 'Текст сообщения не может быть пустым.' };
      }
      if (!onSendChatMessage) {
        return { success: false, message: 'Отправка сообщений в чат недоступна в текущем режиме.' };
      }
      const title = args.title ? String(args.title).trim() : undefined;
      onSendChatMessage(rawText, title);
      logger.log('Tool', `Сообщение отправлено в чат${title ? `: "${title}"` : ''}`, 'success');
      return {
        success: true,
        message: `Сообщение${title ? ` («${title}»)` : ''} отправлено в активную сессию чата.`
      };
    }

    default:
      return { success: false, message: `Неизвестный инструмент: ${callName}` };
  }
};
