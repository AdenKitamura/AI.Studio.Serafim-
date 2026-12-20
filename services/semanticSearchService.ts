import { JournalEntry, Memory, Project, Task, Thought } from '../types';
import { createGenAI, getApiKey } from './geminiService';

export type SearchableStoreName = 'thoughts' | 'journal' | 'memories' | 'tasks' | 'projects';
export type SearchEntityType = 'thought' | 'journal' | 'memory' | 'task' | 'project';

export interface SearchWorkspaceCollections {
  tasks?: Task[];
  thoughts?: Thought[];
  journal?: JournalEntry[];
  projects?: Project[];
  memories?: Memory[];
}

export interface HybridSearchOptions {
  types?: SearchEntityType[];
  includeCompleted?: boolean;
  limit?: number;
  minScore?: number;
  queryEmbedding?: number[] | null;
}

export interface HybridSearchResultItem {
  type: SearchEntityType;
  id: string;
  text: string;
  score: number;
  semanticScore: number;
  lexicalScore: number;
  item: Task | Thought | JournalEntry | Project | Memory;
}

export interface SimilarItemMatch<T> {
  item: T;
  similarity: number;
}

export interface SimilarityCheckResult<T> {
  duplicate: SimilarItemMatch<T> | null;
  related: SimilarItemMatch<T>[];
}

export const EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_DIMENSIONS = 768;
export const DUPLICATE_SIMILARITY_THRESHOLD = 0.88;
export const RELATED_MIN_SIMILARITY = 0.74;
export const RELATED_MAX_SIMILARITY = 0.88;

const MAX_EMBEDDING_INPUT_CHARS = 8000;

/**
 * Генерирует 768-мерный вектор эмбеддинга через gemini-embedding-001 напрямую на endpoint Google.
 * При отсутствии ключа, сетевой ошибке или превышении лимита тихо возвращает null.
 */
export const generateEmbedding = async (text: string): Promise<number[] | null> => {
  try {
    const trimmed = (text || '').trim();
    if (!trimmed) return null;

    const apiKey = getApiKey();
    if (!apiKey) return null;

    const ai = createGenAI(undefined, { silentLog: true });
    const response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: trimmed.slice(0, MAX_EMBEDDING_INPUT_CHARS),
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS
      }
    });

    const values = response.embeddings?.[0]?.values;
    if (!Array.isArray(values) || values.length === 0) {
      return null;
    }

    return values;
  } catch {
    return null;
  }
};

/**
 * Склеивает смысловые поля сущности в единый текст для индексации и поиска.
 */
export const buildSearchableText = (storeName: string, item: any): string => {
  if (!item || typeof item !== 'object') return '';

  const normalizedStore = (storeName || '').toLowerCase();
  const parts: string[] = [];

  if (normalizedStore === 'thoughts' || normalizedStore === 'thought' || normalizedStore === 'notes' || normalizedStore === 'note') {
    if (item.content) parts.push(String(item.content));
    if (item.notes) parts.push(String(item.notes));
    if (Array.isArray(item.tags) && item.tags.length > 0) {
      parts.push(item.tags.filter(Boolean).join(' '));
    }
    if (Array.isArray(item.sections) && item.sections.length > 0) {
      const sectionsText = item.sections
        .map((s: any) => {
          const itemsText = Array.isArray(s?.items)
            ? s.items.map((it: any) => `${it?.text || ''} ${it?.quantity || ''}`.trim()).filter(Boolean).join(' ')
            : '';
          return `${s?.title || ''} ${s?.content || ''} ${itemsText}`.trim();
        })
        .filter(Boolean)
        .join(' ');
      if (sectionsText) parts.push(sectionsText);
    }
  } else if (normalizedStore === 'journal' || normalizedStore === 'journal_entry') {
    if (item.date) parts.push(String(item.date));
    if (item.mood) parts.push(String(item.mood));
    if (item.content) parts.push(String(item.content));
    if (item.notes) parts.push(String(item.notes));
    if (item.reflection && typeof item.reflection === 'object') {
      const reflectionParts = [
        item.reflection.mainFocus,
        item.reflection.gratitude,
        item.reflection.blockers,
        item.reflection.tomorrowGoal
      ]
        .filter(Boolean)
        .map(String);
      if (reflectionParts.length > 0) parts.push(reflectionParts.join(' '));
    }
    if (Array.isArray(item.tags) && item.tags.length > 0) {
      parts.push(item.tags.filter(Boolean).join(' '));
    }
  } else if (normalizedStore === 'memories' || normalizedStore === 'memory') {
    if (item.content) parts.push(String(item.content));
  } else if (normalizedStore === 'tasks' || normalizedStore === 'task' || normalizedStore === 'projects' || normalizedStore === 'project') {
    if (item.title) parts.push(String(item.title));
    if (item.description) parts.push(String(item.description));
  } else {
    if (item.title) parts.push(String(item.title));
    if (item.content) parts.push(String(item.content));
    if (item.description) parts.push(String(item.description));
    if (item.notes) parts.push(String(item.notes));
  }

  return parts
    .map(p => p.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Вычисляет косинусное сходство двух числовых векторов.
 */
export const cosineSimilarity = (a: number[], b: number[]): number => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  if (normA === 0 || normB === 0) return 0;
  const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Number.isFinite(sim) ? sim : 0;
};

/**
 * Нормализованный лексический скор [0..1] без учёта регистра.
 */
export const computeLexicalScore = (queryText: string, targetText: string): number => {
  const q = (queryText || '').toLowerCase().trim();
  const d = (targetText || '').toLowerCase();
  if (!q || !d) return 0;

  if (d.includes(q)) return 1;

  const tokens = q
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2);

  if (tokens.length === 0) {
    return d.includes(q) ? 1 : 0;
  }

  let matchedWeight = 0;
  for (const token of tokens) {
    if (d.includes(token)) {
      matchedWeight += 1;
    } else if (token.length >= 5) {
      const stem = token.slice(0, Math.max(4, token.length - 2));
      if (d.includes(stem)) {
        matchedWeight += 0.65;
      }
    }
  }

  return Math.min(1, matchedWeight / tokens.length);
};

/**
 * Гибридный семантический + лексический поиск по рабочему пространству.
 * Итоговый скор: 0.7 * semanticScore + 0.3 * lexicalScore (при отсутствии embedding — lexicalScore).
 */
export const hybridSearchWorkspace = async (
  queryText: string,
  collections: SearchWorkspaceCollections,
  options: HybridSearchOptions = {}
): Promise<HybridSearchResultItem[]> => {
  const trimmedQuery = (queryText || '').trim();
  if (!trimmedQuery) return [];

  const allowedTypes = new Set<SearchEntityType>(
    options.types && options.types.length > 0
      ? options.types
      : ['task', 'thought', 'journal', 'project', 'memory']
  );
  const includeCompleted = options.includeCompleted ?? true;
  const limit = Math.max(1, Math.min(100, options.limit ?? 15));
  const minScore = options.minScore ?? 0.32;

  const candidates: {
    type: SearchEntityType;
    storeName: SearchableStoreName;
    item: Task | Thought | JournalEntry | Project | Memory;
  }[] = [];

  if (allowedTypes.has('task')) {
    for (const task of collections.tasks || []) {
      if (!includeCompleted && task.isCompleted) continue;
      candidates.push({ type: 'task', storeName: 'tasks', item: task });
    }
  }
  if (allowedTypes.has('thought')) {
    for (const thought of collections.thoughts || []) {
      candidates.push({ type: 'thought', storeName: 'thoughts', item: thought });
    }
  }
  if (allowedTypes.has('journal')) {
    for (const entry of collections.journal || []) {
      candidates.push({ type: 'journal', storeName: 'journal', item: entry });
    }
  }
  if (allowedTypes.has('project')) {
    for (const project of collections.projects || []) {
      candidates.push({ type: 'project', storeName: 'projects', item: project });
    }
  }
  if (allowedTypes.has('memory')) {
    for (const memory of collections.memories || []) {
      candidates.push({ type: 'memory', storeName: 'memories', item: memory });
    }
  }

  if (candidates.length === 0) return [];

  const queryEmbedding =
    options.queryEmbedding !== undefined
      ? options.queryEmbedding
      : await generateEmbedding(trimmedQuery);

  const scored: HybridSearchResultItem[] = [];

  for (const candidate of candidates) {
    const text = buildSearchableText(candidate.storeName, candidate.item);
    if (!text) continue;

    const lexicalScore = computeLexicalScore(trimmedQuery, text);
    const hasVectors =
      Array.isArray(queryEmbedding) &&
      queryEmbedding.length > 0 &&
      Array.isArray(candidate.item.embedding) &&
      candidate.item.embedding.length > 0;

    let semanticScore = 0;
    let finalScore = lexicalScore;

    if (hasVectors) {
      semanticScore = Math.max(0, cosineSimilarity(queryEmbedding!, candidate.item.embedding!));
      finalScore = 0.7 * semanticScore + 0.3 * lexicalScore;

      if (finalScore < minScore && lexicalScore < 0.5) {
        continue;
      }
    } else {
      if (lexicalScore < 0.2) {
        continue;
      }
    }

    scored.push({
      type: candidate.type,
      id: candidate.item.id,
      text,
      score: finalScore,
      semanticScore,
      lexicalScore,
      item: candidate.item
    });
  }

  scored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
    if (Math.abs(b.lexicalScore - a.lexicalScore) > 1e-6) return b.lexicalScore - a.lexicalScore;
    return (Number((b.item as any).createdAt) || 0) - (Number((a.item as any).createdAt) || 0);
  });

  return scored.slice(0, limit);
};

/**
 * Проверяет сходство нового/обновлённого вектора с существующими записями:
 * - >= 0.88 -> duplicate (наиболее похожая существующая запись для объединения)
 * - 0.74..0.87 -> related (семантически близкие записи для связки NodeLink)
 */
export const findSimilarItems = <T extends { id?: string; embedding?: number[] }>(
  embedding: number[] | null | undefined,
  existingItems: T[],
  options?: {
    excludeId?: string;
    duplicateThreshold?: number;
    relatedMinThreshold?: number;
    maxRelated?: number;
  }
): SimilarityCheckResult<T> => {
  if (!Array.isArray(embedding) || embedding.length === 0 || !Array.isArray(existingItems)) {
    return { duplicate: null, related: [] };
  }

  const dupThreshold = options?.duplicateThreshold ?? DUPLICATE_SIMILARITY_THRESHOLD;
  const relMin = options?.relatedMinThreshold ?? RELATED_MIN_SIMILARITY;
  const maxRelated = options?.maxRelated ?? 5;

  let bestDuplicate: SimilarItemMatch<T> | null = null;
  const relatedMatches: SimilarItemMatch<T>[] = [];

  for (const item of existingItems) {
    if (!item || (options?.excludeId && item.id === options.excludeId)) continue;
    if (!Array.isArray(item.embedding) || item.embedding.length === 0) continue;

    const similarity = cosineSimilarity(embedding, item.embedding);
    if (similarity >= dupThreshold) {
      if (!bestDuplicate || similarity > bestDuplicate.similarity) {
        bestDuplicate = { item, similarity };
      }
    } else if (similarity >= relMin && similarity < dupThreshold) {
      relatedMatches.push({ item, similarity });
    }
  }

  relatedMatches.sort((a, b) => b.similarity - a.similarity);

  return {
    duplicate: bestDuplicate,
    related: relatedMatches.slice(0, maxRelated)
  };
};

export const mergeDuplicateThoughts = (
  existing: Thought,
  incoming: Partial<Thought>
): Thought => {
  const mergedTags = Array.from(
    new Set(
      [...(existing.tags || []), ...(incoming.tags || [])]
        .map(t => t.trim())
        .filter(Boolean)
    )
  );

  let mergedNotes = existing.notes || '';
  const incomingNotes = (incoming.notes || '').trim();
  const incomingContent = (incoming.content || '').trim();

  if (incomingNotes && !mergedNotes.toLowerCase().includes(incomingNotes.toLowerCase())) {
    mergedNotes = mergedNotes ? `${mergedNotes}\n\n${incomingNotes}` : incomingNotes;
  } else if (
    incomingContent &&
    existing.content.trim().toLowerCase() !== incomingContent.toLowerCase() &&
    !mergedNotes.toLowerCase().includes(incomingContent.toLowerCase()) &&
    !existing.content.toLowerCase().includes(incomingContent.toLowerCase())
  ) {
    mergedNotes = mergedNotes ? `${mergedNotes}\n\n${incomingContent}` : incomingContent;
  }

  let mergedSections = existing.sections ? [...existing.sections] : undefined;
  if (incoming.sections && incoming.sections.length > 0) {
    const baseSections = mergedSections ? [...mergedSections] : [];
    for (const sec of incoming.sections) {
      const secContent = (sec.content || '').trim();
      if (!secContent) continue;
      const sameTitleIdx = baseSections.findIndex(
        s => s.title.trim().toLowerCase() === (sec.title || '').trim().toLowerCase()
      );
      if (sameTitleIdx >= 0) {
        if (!baseSections[sameTitleIdx].content.toLowerCase().includes(secContent.toLowerCase())) {
          baseSections[sameTitleIdx] = {
            ...baseSections[sameTitleIdx],
            content: baseSections[sameTitleIdx].content
              ? `${baseSections[sameTitleIdx].content}\n${secContent}`
              : secContent
          };
        }
      } else {
        baseSections.push(sec);
      }
    }
    mergedSections = baseSections;
  }

  return {
    ...existing,
    notes: mergedNotes || existing.notes,
    tags: mergedTags,
    ...(mergedSections ? { sections: mergedSections } : {}),
    ...(incoming.embedding
      ? { embedding: incoming.embedding }
      : existing.embedding
      ? { embedding: existing.embedding }
      : {})
  };
};

export const mergeDuplicateMemories = (
  existing: Memory,
  incoming: Partial<Memory>
): Memory => {
  const existingText = (existing.content || '').trim();
  const incomingText = (incoming.content || '').trim();

  let mergedContent = existingText;
  if (incomingText) {
    const eLow = existingText.toLowerCase();
    const iLow = incomingText.toLowerCase();
    if (eLow === iLow || eLow.includes(iLow)) {
      mergedContent = existingText;
    } else if (iLow.includes(eLow)) {
      mergedContent = incomingText;
    } else if (incomingText.length > existingText.length) {
      mergedContent = `${existingText} (${incomingText})`;
    } else {
      mergedContent = `${existingText}; ${incomingText}`;
    }
  }

  const mergedImportance = Math.max(existing.importance || 3, incoming.importance || 3);
  const mergedType =
    existing.type === 'long_term' || incoming.type === 'long_term'
      ? 'long_term'
      : 'short_term';
  const mergedCategory =
    incoming.category && incoming.category !== 'other'
      ? incoming.category
      : existing.category || incoming.category || 'other';
  const mergedIsPinned = Boolean(existing.isPinned || incoming.isPinned || mergedImportance === 5);

  return {
    ...existing,
    content: mergedContent,
    importance: mergedImportance,
    type: mergedType,
    category: mergedCategory,
    isPinned: mergedIsPinned,
    ...(incoming.embedding
      ? { embedding: incoming.embedding }
      : existing.embedding
      ? { embedding: existing.embedding }
      : {})
  };
};
