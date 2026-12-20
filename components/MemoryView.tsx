import React, { useMemo, useState } from 'react';
import { Memory, MemoryCategory, ViewState } from '../types';
import {
  Brain,
  Check,
  Menu,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
  FileText
} from 'lucide-react';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale/ru';
import NavigationPill from './NavigationPill';
import {
  CORE_MEMORY_LIMIT,
  MEMORY_CATEGORY_LABELS,
  MEMORY_CATEGORY_ORDER,
  normalizeMemoryCategory,
  selectCoreMemories
} from '../services/contextBuilder';

interface MemoryViewProps {
  memories: Memory[];
  onAddMemory: (memory: Memory) => void;
  onUpdateMemory: (id: string, updates: Partial<Memory>) => void;
  onDeleteMemory: (id: string) => void;
  onNavigate?: (view: ViewState) => void;
}

const IMPORTANCE_LEVELS = [1, 2, 3, 4, 5] as const;

const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onNavigate
}) => {
  const [activeCategory, setActiveCategory] = useState<MemoryCategory | 'all'>('all');
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Manual creation state
  const [isAdding, setIsAdding] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('identity');
  const [newType, setNewType] = useState<'long_term' | 'short_term'>('long_term');
  const [newImportance, setNewImportance] = useState<number>(3);
  const [newIsPinned, setNewIsPinned] = useState<boolean>(false);

  // Inline editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('other');
  const [editType, setEditType] = useState<'long_term' | 'short_term'>('long_term');
  const [editImportance, setEditImportance] = useState<number>(3);

  const openMenu = () => {
    document.getElementById('sidebar-trigger')?.click();
  };

  const isCoreFact = (m: Memory): boolean => Boolean(m.isPinned) || m.importance === 5;

  const coreMemories = useMemo(() => selectCoreMemories(memories), [memories]);
  const totalCoreCandidates = useMemo(
    () => memories.filter(isCoreFact).length,
    [memories]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<MemoryCategory, number> = {
      identity: 0,
      people: 0,
      work: 0,
      health: 0,
      places: 0,
      preferences: 0,
      other: 0
    };
    for (const m of memories) {
      counts[normalizeMemoryCategory(m.category)] += 1;
    }
    return counts;
  }, [memories]);

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...memories]
      .filter(m => {
        if (onlyPinned && !isCoreFact(m)) return false;
        const cat = normalizeMemoryCategory(m.category);
        if (activeCategory !== 'all' && cat !== activeCategory) return false;
        if (q && !(m.content || '').toLowerCase().includes(q)) return false;
        return true;
      })
      .sort(
        (a, b) =>
          (isCoreFact(b) ? 1 : 0) - (isCoreFact(a) ? 1 : 0) ||
          (b.importance || 3) - (a.importance || 3) ||
          (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
      );
  }, [memories, onlyPinned, activeCategory, searchQuery]);

  const groupedMemories = useMemo(() => {
    const groups: { category: MemoryCategory; label: string; items: Memory[] }[] = [];
    for (const cat of MEMORY_CATEGORY_ORDER) {
      if (activeCategory !== 'all' && activeCategory !== cat) continue;
      const items = filteredMemories.filter(m => normalizeMemoryCategory(m.category) === cat);
      if (items.length > 0) {
        groups.push({ category: cat, label: MEMORY_CATEGORY_LABELS[cat], items });
      }
    }
    return groups;
  }, [filteredMemories, activeCategory]);

  const resetAddForm = () => {
    setNewContent('');
    setNewCategory(activeCategory !== 'all' ? activeCategory : 'identity');
    setNewType('long_term');
    setNewImportance(3);
    setNewIsPinned(false);
    setIsAdding(false);
  };

  const handleCreateMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newContent.trim();
    if (!trimmed) return;

    const importance = Math.max(1, Math.min(5, Math.round(newImportance)));
    onAddMemory({
      id: crypto.randomUUID(),
      content: trimmed,
      type: newType,
      category: newCategory,
      importance,
      isPinned: newIsPinned || importance === 5,
      createdAt: Date.now()
    });
    resetAddForm();
  };

  const startEditing = (m: Memory) => {
    setEditingId(m.id);
    setEditContent(m.content || '');
    setEditCategory(normalizeMemoryCategory(m.category));
    setEditType(m.type || 'long_term');
    setEditImportance(m.importance || 3);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditContent('');
  };

  const saveEditing = (m: Memory) => {
    const trimmed = editContent.trim();
    if (!trimmed) return;
    const nextImportance = Math.max(1, Math.min(5, Math.round(editImportance)));
    onUpdateMemory(m.id, {
      content: trimmed,
      category: editCategory,
      type: editType,
      importance: nextImportance,
      isPinned: nextImportance === 5 ? true : m.isPinned
    });
    setEditingId(null);
  };

  const handleTogglePin = (m: Memory) => {
    const currentlyInCore = isCoreFact(m);
    if (currentlyInCore) {
      onUpdateMemory(m.id, {
        isPinned: false,
        ...(m.importance === 5 ? { importance: 4 } : {})
      });
    } else {
      onUpdateMemory(m.id, { isPinned: true });
    }
  };

  const renderMemoryCard = (m: Memory) => {
    const inCore = isCoreFact(m);
    const importance = Math.max(1, Math.min(5, Math.round(m.importance || 3)));
    const isEditing = editingId === m.id;
    const category = normalizeMemoryCategory(m.category);
    const createdLabel = m.createdAt
      ? format(new Date(m.createdAt), 'd MMM yyyy', { locale: ru })
      : '';

    return (
      <div
        key={m.id}
        className={`rounded-2xl border p-4 transition-colors ${
          inCore
            ? 'bg-[var(--bg-item)] border-[var(--accent)]/40'
            : 'bg-[var(--bg-item)]/70 border-[var(--border-color)] hover:border-[var(--accent)]/25'
        }`}
      >
        {isEditing ? (
          <div className="space-y-3">
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              rows={3}
              autoFocus
              className="w-full rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] px-3 py-2 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent)] resize-y"
              placeholder="Текст факта о пользователе..."
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Категория
                </label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                  className="w-full rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-[var(--accent)]"
                >
                  {MEMORY_CATEGORY_ORDER.map(cat => (
                    <option key={cat} value={cat}>
                      {MEMORY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Тип памяти
                </label>
                <select
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as 'long_term' | 'short_term')}
                  className="w-full rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="long_term">Долгосрочная</option>
                  <option value="short_term">Краткосрочная</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Важность (1–5)
                </label>
                <div className="flex items-center gap-1">
                  {IMPORTANCE_LEVELS.map(lvl => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setEditImportance(lvl)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold tabular-nums border transition-colors ${
                        editImportance === lvl
                          ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)]'
                          : 'bg-[var(--bg-main)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={cancelEditing}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => saveEditing(m)}
                disabled={!editContent.trim()}
                className="px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--text-on-accent)] text-xs font-bold flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 transition-opacity"
              >
                <Check size={14} />
                Сохранить
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-muted)]">
                <span className="font-bold text-[var(--text-main)]">
                  {MEMORY_CATEGORY_LABELS[category]}
                </span>
                <span>·</span>
                <span>{m.type === 'short_term' ? 'Краткосрочная' : 'Долгосрочная'}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1.5" title={`Важность ${importance} из 5`}>
                  <span className="inline-flex items-center gap-0.5">
                    {IMPORTANCE_LEVELS.map(lvl => (
                      <span
                        key={lvl}
                        className={`w-2 h-1.5 rounded-sm ${
                          lvl <= importance
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--border-color)]'
                        }`}
                      />
                    ))}
                  </span>
                  <span className="tabular-nums font-semibold">{importance}/5</span>
                </span>
                {inCore && (
                  <>
                    <span>·</span>
                    <span className="text-[var(--accent)] font-bold">Ядро</span>
                  </>
                )}
                {createdLabel && (
                  <>
                    <span>·</span>
                    <span>{createdLabel}</span>
                  </>
                )}
              </div>

              <p
                onDoubleClick={() => startEditing(m)}
                className="text-sm text-[var(--text-main)] leading-relaxed break-words cursor-text"
                title="Двойной клик для редактирования"
              >
                {m.content}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleTogglePin(m)}
                title={inCore ? 'Открепить из Ядра контекста' : 'Закрепить в Ядре контекста'}
                aria-label={inCore ? 'Открепить из Ядра' : 'Закрепить в Ядре'}
                className={`p-2 rounded-xl border transition-colors ${
                  inCore
                    ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)]'
                    : 'bg-[var(--bg-main)]/60 text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
                }`}
              >
                <Pin size={15} className={inCore ? 'fill-current' : ''} />
              </button>
              <button
                type="button"
                onClick={() => startEditing(m)}
                title="Редактировать факт"
                aria-label="Редактировать факт"
                className="p-2 rounded-xl bg-[var(--bg-main)]/60 border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                onClick={() => onDeleteMemory(m.id)}
                title="Удалить факт"
                aria-label="Удалить факт"
                className="p-2 rounded-xl bg-[var(--bg-main)]/60 border border-[var(--border-color)] text-[var(--text-muted)] hover:text-red-400 hover:border-red-500/40 transition-colors"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-transparent">
      {/* Sticky Header */}
      <div
        className="sticky top-0 z-40 app-header-blur border-b border-[var(--border-color)] px-4 sm:px-8 py-4 flex flex-col gap-3 transition-all duration-200"
        style={{ backgroundColor: 'var(--bg-main)' }}
      >
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={openMenu}
              className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
              title="Меню"
              aria-label="Меню"
            >
              <Menu size={20} />
            </button>
            <h2 className="text-2xl sm:text-3xl font-black text-[var(--text-main)] tracking-tighter uppercase leading-none">
              Память
            </h2>
            <div className="p-1.5 rounded-full bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--accent)]">
              <Brain size={16} />
            </div>
          </div>

          {/* Search Bar */}
          <div className="flex-1 min-w-[200px] max-w-md relative">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              size={16}
            />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск фактов памяти..."
              className="w-full bg-[var(--bg-item)] border border-[var(--border-color)] rounded-xl py-2 pl-10 pr-8 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent)] transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                aria-label="Очистить поиск"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="px-3 py-1.5 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-main)] tabular-nums">
              В ядре контекста: {coreMemories.length} / {CORE_MEMORY_LIMIT}
              {totalCoreCandidates > CORE_MEMORY_LIMIT && (
                <span className="text-[var(--text-muted)] ml-1">
                  (всего {totalCoreCandidates})
                </span>
              )}
            </div>
            <button
              onClick={() => {
                setNewCategory(activeCategory !== 'all' ? activeCategory : 'identity');
                setIsAdding(prev => !prev);
              }}
              className="p-2 bg-[var(--accent)] rounded-full text-[var(--text-on-accent)] shadow-lg hover:opacity-90 transition-all shrink-0"
              title="Добавить факт памяти"
              aria-label="Добавить факт памяти"
            >
              <Plus size={20} className={isAdding ? 'rotate-45 transition-transform' : 'transition-transform'} />
            </button>
          </div>
        </div>

        {/* Category Filters & Pinned Toggle */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 items-center">
          <button
            onClick={() => setOnlyPinned(prev => !prev)}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-[11px] font-bold transition-all whitespace-nowrap border ${
              onlyPinned
                ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)] shadow-md'
                : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
            }`}
          >
            <Pin size={12} className={onlyPinned ? 'fill-current' : ''} />
            Только закреплённые (Ядро)
          </button>

          <div className="w-px h-4 bg-[var(--border-color)] shrink-0 mx-0.5" />

          <button
            onClick={() => setActiveCategory('all')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap border tabular-nums ${
              activeCategory === 'all'
                ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)] shadow-md'
                : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
            }`}
          >
            Все ({memories.length})
          </button>

          {MEMORY_CATEGORY_ORDER.map(cat => (
            <button
              key={cat}
              onClick={() => setActiveCategory(activeCategory === cat ? 'all' : cat)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap border tabular-nums ${
                activeCategory === cat
                  ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)] shadow-md'
                  : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
              }`}
            >
              {MEMORY_CATEGORY_LABELS[cat]} ({categoryCounts[cat]})
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 pb-32 space-y-6">
        {/* Manual Add Form */}
        {isAdding && (
          <form
            onSubmit={handleCreateMemory}
            className="rounded-2xl bg-[var(--bg-item)] border border-[var(--accent)]/40 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-main)]">
                Новый факт памяти
              </h3>
              <button
                type="button"
                onClick={resetAddForm}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
                aria-label="Закрыть форму"
              >
                <X size={16} />
              </button>
            </div>

            <textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              rows={2}
              autoFocus
              placeholder="Краткий атомарный факт о тебе, окружении, работе, здоровье или предпочтениях..."
              className="w-full rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] px-3.5 py-2.5 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent)] resize-y"
            />

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Категория
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                  className="w-full rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-[var(--accent)]"
                >
                  {MEMORY_CATEGORY_ORDER.map(cat => (
                    <option key={cat} value={cat}>
                      {MEMORY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Тип
                </label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as 'long_term' | 'short_term')}
                  className="w-full rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="long_term">Долгосрочная</option>
                  <option value="short_term">Краткосрочная</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Важность (1–5)
                </label>
                <div className="flex items-center gap-1">
                  {IMPORTANCE_LEVELS.map(lvl => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => {
                        setNewImportance(lvl);
                        if (lvl === 5) setNewIsPinned(true);
                      }}
                      className={`flex-1 py-2 rounded-lg text-xs font-bold tabular-nums border transition-colors ${
                        newImportance === lvl
                          ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)]'
                          : 'bg-[var(--bg-main)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setNewIsPinned(prev => !prev)}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    newIsPinned || newImportance === 5
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--bg-main)] border-[var(--border-color)] text-[var(--text-muted)]'
                  }`}
                >
                  <Pin size={13} className={newIsPinned || newImportance === 5 ? 'fill-current' : ''} />
                  В Ядро
                </button>

                <button
                  type="submit"
                  disabled={!newContent.trim()}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--text-on-accent)] text-xs font-bold hover:opacity-90 disabled:opacity-40 transition-opacity"
                >
                  Добавить
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Facts List */}
        {groupedMemories.length > 0 ? (
          <div className="space-y-6">
            {groupedMemories.map(group => (
              <section key={group.category} className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">
                    {group.label}
                  </h3>
                  <span className="text-xs font-bold text-[var(--text-muted)] tabular-nums">
                    {group.items.length}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {group.items.map(renderMemoryCard)}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="py-16 border border-dashed border-[var(--border-color)] rounded-2xl flex flex-col items-center justify-center text-center px-4">
            <Brain size={28} className="mb-3 opacity-30 text-[var(--accent)]" />
            <p className="text-sm font-bold text-[var(--text-main)]">
              {memories.length === 0
                ? 'Память пока пуста'
                : 'Ничего не найдено по текущим фильтрам'}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1 max-w-md">
              Здесь хранятся факты о тебе, окружении, работе, здоровье, адресах и предпочтениях, которые Серафим использует как слепок личности.
            </p>
            {memories.length === 0 && !isAdding && (
              <button
                type="button"
                onClick={() => setIsAdding(true)}
                className="mt-4 px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--text-on-accent)] text-xs font-bold hover:opacity-90 transition-opacity"
              >
                Добавить первый факт
              </button>
            )}
          </div>
        )}
      </div>

      {onNavigate && (
        <NavigationPill
          currentView="memories"
          onNavigate={onNavigate}
          onOpenMenu={openMenu}
          toolL={{
            icon: <Plus size={22} />,
            onClick: () => setIsAdding(true)
          }}
          toolR={{
            icon: <FileText size={22} />,
            onClick: () => onNavigate('thoughts')
          }}
        />
      )}
    </div>
  );
};

export default MemoryView;
