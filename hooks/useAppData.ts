import { useState, useEffect, useRef } from 'react';
import { Task, Thought, JournalEntry, Project, Habit, ChatSession, ChatMessage, Memory, TrashItem, NodeLink, DailyReflection } from '../types';
import { dbService } from '../services/dbService';
import { logger } from '../services/logger';
import { orderBy, limit } from 'firebase/firestore';
import {
  buildSearchableText,
  findSimilarItems,
  generateEmbedding,
  mergeDuplicateMemories,
  mergeDuplicateThoughts
} from '../services/semanticSearchService';

const mergeThoughtLinks = (existingLinks: NodeLink[] = [], newLinks: NodeLink[] = []): NodeLink[] => {
  const seen = new Set(existingLinks.map(l => `${l.targetId}:${l.type}`));
  const merged = [...existingLinks];
  for (const link of newLinks) {
    const key = `${link.targetId}:${link.type}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(link);
    }
  }
  return merged;
};

export const useAppData = (userId: string | undefined, authLoading: boolean) => {
  const [isDataReady, setIsDataReady] = useState(false);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [thoughts, setThoughts] = useState<Thought[]>([]);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const tasksRef = useRef<Task[]>(tasks);
  const thoughtsRef = useRef<Thought[]>(thoughts);
  const journalRef = useRef<JournalEntry[]>(journal);
  const projectsRef = useRef<Project[]>(projects);
  const memoriesRef = useRef<Memory[]>(memories);

  tasksRef.current = tasks;
  thoughtsRef.current = thoughts;
  journalRef.current = journal;
  projectsRef.current = projects;
  memoriesRef.current = memories;

  // --- DATA SYNC (Native persistentLocalCache, <200ms instant start, zero double reads) ---
  useEffect(() => {
    let isSubscribed = true;

    if (userId && !authLoading) {
      dbService.setAuth(userId);

      const defaultProjId = `proj_${userId}_default`;
      const defaultSessionId = `session_${userId}_init`;

      setProjects(prev => prev.length > 0 ? prev : [{ id: defaultProjId, title: 'Личное', color: '#10b981', createdAt: Date.now() }]);
      setSessions(prev => {
        if (prev.length > 0) return prev;
        const initS: ChatSession = {
          id: defaultSessionId,
          title: 'Серафим',
          category: 'general',
          messages: [],
          lastInteraction: Date.now(),
          createdAt: Date.now()
        };
        return [initS];
      });
      setActiveSessionId(prev => prev || defaultSessionId);
      setIsDataReady(true);

      logger.log('Sync', 'Initializing Firebase Realtime Sync with persistentLocalCache...', 'info');

      dbService.subscribe<Task>(
        'tasks',
        (tList) => {
          if (!isSubscribed) return;
          const sanitized = tList.map(task => task.projectId === 'p1' ? { ...task, projectId: defaultProjId } : task);
          setTasks(sanitized);
        },
        [orderBy('createdAt', 'desc'), limit(50)]
      );

      dbService.subscribe<Thought>(
        'thoughts',
        (thList) => {
          if (!isSubscribed) return;
          setThoughts(thList);
        },
        [orderBy('createdAt', 'desc'), limit(50)]
      );

      dbService.subscribe<JournalEntry>(
        'journal',
        (jList) => {
          if (!isSubscribed) return;
          setJournal(jList);
        },
        [orderBy('createdAt', 'desc'), limit(50)]
      );

      dbService.subscribe<Project>(
        'projects',
        (pList) => {
          if (!isSubscribed) return;
          const sanitized = pList.map(proj => proj.id === 'p1' ? { ...proj, id: defaultProjId } : proj);
          setProjects(sanitized.length > 0 ? sanitized : [{ id: defaultProjId, title: 'Личное', color: '#10b981', createdAt: Date.now() }]);
        },
        [orderBy('createdAt', 'desc'), limit(50)]
      );

      dbService.subscribe<Habit>(
        'habits',
        (hList) => {
          if (!isSubscribed) return;
          setHabits(hList);
        },
        [orderBy('createdAt', 'desc'), limit(50)]
      );

      dbService.subscribe<ChatSession>(
        'chat_sessions',
        (sList) => {
          if (!isSubscribed) return;
          const sanitized = sList.map(sess => sess.id === 'init' ? { ...sess, id: defaultSessionId } : sess);
          if (sanitized.length > 0) {
            setSessions(prev => {
              const prevMap = new Map<string, ChatSession>(prev.map(s => [s.id, s]));
              const merged = sanitized.map(remote => {
                const local = prevMap.get(remote.id);
                return {
                  ...remote,
                  messages: local?.messages || remote.messages || [],
                  lastInteraction: Math.max(local?.lastInteraction || 0, remote.lastInteraction || 0)
                };
              });
              for (const local of prev) {
                if (!merged.some(m => m.id === local.id)) {
                  merged.push(local);
                }
              }
              return merged.sort((a, b) => (b.lastInteraction || 0) - (a.lastInteraction || 0));
            });
            setActiveSessionId(curr => curr || sanitized[0].id);
          }
        },
        [orderBy('createdAt', 'desc'), limit(50)]
      );

      dbService.subscribe<Memory>(
        'memories',
        (mList) => {
          if (!isSubscribed) return;
          setMemories(mList);
        },
        [orderBy('createdAt', 'desc'), limit(250)]
      );
    } else {
      setIsDataReady(false);
      dbService.setAuth(null);
    }

    return () => {
      isSubscribed = false;
    };
  }, [userId, authLoading]);

  // Subscribe to subcollection chat_sessions/{id}/messages/{msgId} with limit(50)
  useEffect(() => {
    if (!userId || authLoading || !activeSessionId) return;
    const unsub = dbService.subscribeMessages(activeSessionId, (msgs: ChatMessage[]) => {
      setSessions(prev => prev.map(s => {
        if (s.id !== activeSessionId) return s;
        // Preserve in-flight streaming messages if local has newer unpersisted content
        const remoteMap = new Map(msgs.map(m => [m.id, m]));
        const localOnly = (s.messages || []).filter(m => !remoteMap.has(m.id));
        const combined = [...msgs, ...localOnly].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        return {
          ...s,
          messages: combined
        };
      }));
    });
    return () => unsub();
  }, [userId, authLoading, activeSessionId]);

  const persist = (store: string, item: any) => { dbService.saveItem(store, item); };
  const remove = (store: string, id: string) => { dbService.deleteItem(store, id); };

  const removeToTrash = (store: string, id: string, itemList: any[]) => {
      const item = itemList.find(i => i.id === id);
      if (item) {
          const trashItem: TrashItem = {
              id: item.id,
              storeName: store,
              originalItem: item,
              deletedAt: new Date().toISOString()
          };
          dbService.saveItem('trash', trashItem, true);
      }
      remove(store, id);
  };

  // --- BACKGROUND EMBEDDING INDEXERS ---
  const indexSimpleItemInBackground = <T extends { id: string; embedding?: number[] }>(
    storeName: 'tasks' | 'projects' | 'journal',
    itemSnapshot: T,
    ref: React.MutableRefObject<T[]>,
    setter: React.Dispatch<React.SetStateAction<T[]>>
  ) => {
    const searchable = buildSearchableText(storeName, itemSnapshot);
    if (!searchable) return;

    void (async () => {
      const embedding = await generateEmbedding(searchable);
      if (!embedding) return;

      const current = ref.current.find(el => el.id === itemSnapshot.id);
      if (!current) return;

      const updated: T = { ...current, embedding };
      ref.current = ref.current.map(el => (el.id === itemSnapshot.id ? updated : el));
      setter(prev => prev.map(el => (el.id === itemSnapshot.id ? { ...el, embedding } : el)));
      persist(storeName, updated);
    })();
  };

  const indexThoughtInBackground = (thoughtSnapshot: Thought, checkDuplicates: boolean) => {
    const searchable = buildSearchableText('thoughts', thoughtSnapshot);
    if (!searchable) return;

    void (async () => {
      const embedding = await generateEmbedding(searchable);
      if (!embedding) return;

      const current = thoughtsRef.current.find(t => t.id === thoughtSnapshot.id);
      if (!current) return;

      const { duplicate, related } = findSimilarItems(embedding, thoughtsRef.current, {
        excludeId: thoughtSnapshot.id
      });

      if (checkDuplicates && duplicate) {
        const existing = duplicate.item;
        const mergedThought = mergeDuplicateThoughts(existing, { ...current, embedding });
        thoughtsRef.current = thoughtsRef.current
          .filter(t => t.id !== thoughtSnapshot.id)
          .map(t => (t.id === existing.id ? mergedThought : t));
        setThoughts(prev =>
          prev
            .filter(t => t.id !== thoughtSnapshot.id)
            .map(t => (t.id === existing.id ? mergedThought : t))
        );
        persist('thoughts', mergedThought);
        remove('thoughts', thoughtSnapshot.id);
        logger.log(
          'Semantic',
          `Объединён дубликат мысли "${current.content.slice(0, 36)}" с "${existing.content.slice(0, 36)}"`,
          'info'
        );
        return;
      }

      const relatedLinks: NodeLink[] = related.map(r => ({
        targetId: r.item.id,
        type: 'related'
      }));
      const mergedLinks = mergeThoughtLinks(current.links || [], relatedLinks);
      const updatedThought: Thought = {
        ...current,
        embedding,
        ...(mergedLinks.length > 0 ? { links: mergedLinks } : {})
      };

      thoughtsRef.current = thoughtsRef.current.map(t =>
        t.id === thoughtSnapshot.id ? updatedThought : t
      );
      setThoughts(prev =>
        prev.map(t =>
          t.id === thoughtSnapshot.id
            ? {
                ...t,
                embedding,
                ...(mergedLinks.length > 0 ? { links: mergedLinks } : {})
              }
            : t
        )
      );
      persist('thoughts', updatedThought);
    })();
  };

  const indexMemoryInBackground = (memorySnapshot: Memory, checkDuplicates: boolean) => {
    const searchable = buildSearchableText('memories', memorySnapshot);
    if (!searchable) return;

    void (async () => {
      const embedding = await generateEmbedding(searchable);
      if (!embedding) return;

      const current = memoriesRef.current.find(m => m.id === memorySnapshot.id);
      if (!current) return;

      if (checkDuplicates) {
        const { duplicate } = findSimilarItems(embedding, memoriesRef.current, {
          excludeId: memorySnapshot.id
        });
        if (duplicate) {
          const existing = duplicate.item;
          const mergedMemory = mergeDuplicateMemories(existing, { ...current, embedding });
          memoriesRef.current = memoriesRef.current
            .filter(m => m.id !== memorySnapshot.id)
            .map(m => (m.id === existing.id ? mergedMemory : m));
          setMemories(prev =>
            prev
              .filter(m => m.id !== memorySnapshot.id)
              .map(m => (m.id === existing.id ? mergedMemory : m))
          );
          persist('memories', mergedMemory);
          remove('memories', memorySnapshot.id);
          logger.log(
            'Semantic',
            `Объединён дубликат факта памяти с "${existing.content.slice(0, 40)}"`,
            'info'
          );
          return;
        }
      }

      const updatedMemory: Memory = { ...current, embedding };
      memoriesRef.current = memoriesRef.current.map(m =>
        m.id === memorySnapshot.id ? updatedMemory : m
      );
      setMemories(prev =>
        prev.map(m => (m.id === memorySnapshot.id ? { ...m, embedding } : m))
      );
      persist('memories', updatedMemory);
    })();
  };

  const handleAddMemory = (memory: Memory) => {
    const newMemory: Memory = {
      ...memory,
      id: memory.id || crypto.randomUUID(),
      createdAt: memory.createdAt || Date.now()
    };
    memoriesRef.current = [newMemory, ...memoriesRef.current.filter(m => m.id !== newMemory.id)];
    setMemories(prev => [newMemory, ...prev]);
    persist('memories', newMemory);

    if (!newMemory.embedding || newMemory.embedding.length === 0) {
      indexMemoryInBackground(newMemory, true);
    }
  };

  const handleUpdateMemory = (id: string, updates: Partial<Memory>) => {
    const existing = memoriesRef.current.find(m => m.id === id);
    if (!existing) return;
    const updated: Memory = { ...existing, ...updates };
    memoriesRef.current = memoriesRef.current.map(m => (m.id === id ? updated : m));
    setMemories(prev => prev.map(m => (m.id === id ? { ...m, ...updates } : m)));
    persist('memories', updated);

    if (updates.embedding === undefined && (!existing.embedding || updates.content !== undefined)) {
      indexMemoryInBackground(updated, false);
    }
  };

  const handleDeleteMemory = (id: string) => {
    setMemories(prev => {
      removeToTrash('memories', id, prev);
      return prev.filter(m => m.id !== id);
    });
  };

  const handleSelectSession = async (newId: string) => {
      const oldSessionId = activeSessionId;
      setActiveSessionId(newId);

      if (oldSessionId && oldSessionId !== newId) {
          const oldSession = sessions.find(s => s.id === oldSessionId);
          if (oldSession && (oldSession.messages || []).length >= 4 && !oldSession.summary) {
              logger.log('Memory', `Compressing session ${oldSession.title}...`, 'info');
              import('../services/geminiService').then(({ generateSessionSummary }) => {
                generateSessionSummary(oldSession.messages).then(summary => {
                    if (summary) {
                        setSessions(prev => prev.map(s => {
                            if (s.id === oldSessionId) {
                                const updated = { ...s, summary };
                                persist('chat_sessions', updated);
                                return updated;
                            }
                            return s;
                        }));
                        logger.log('Memory', 'Session compressed and saved.', 'success');
                    }
                });
              });
          }
      }
  };

  const formatTaskCalendarTitle = (task: Pick<Task, 'title' | 'isCompleted'>) =>
    `${task.isCompleted ? '✓ ' : ''}[Serafim] ${task.title}`;

  const formatTaskCalendarDescription = (task: Pick<Task, 'description'>) =>
    task.description ? `${task.description}\n\nЗадача в Serafim OS` : 'Задача в Serafim OS';

  const handleAddTask = (task: Task) => { 
      const initialStatus = task.status || (task.isCompleted ? 'done' : 'todo');
      const newTask: Task = {
        ...task,
        id: task.id || crypto.randomUUID(),
        status: initialStatus,
        isCompleted: task.isCompleted || initialStatus === 'done',
        columnId: task.columnId || (task.projectId ? (initialStatus === 'done' ? 'c3' : initialStatus === 'in_progress' ? 'c2' : 'c1') : undefined),
        completedAt: (task.isCompleted || initialStatus === 'done') ? (task.completedAt || new Date().toISOString()) : undefined
      };
      tasksRef.current = [newTask, ...tasksRef.current.filter(t => t.id !== newTask.id)];
      setTasks(prev => [newTask, ...prev]); 
      persist('tasks', newTask); 

      if (!newTask.embedding || newTask.embedding.length === 0) {
        indexSimpleItemInBackground('tasks', newTask, tasksRef, setTasks);
      }

      const isProjectBacklogWithoutDate = Boolean(newTask.projectId && !newTask.dueDate && !newTask.reminderTime);
      if (!isProjectBacklogWithoutDate && newTask.dueDate && !newTask.calendarEventId && !newTask.isCompleted) {
        void (async () => {
          try {
            const { ensureAccessToken, syncTaskToCalendar } = await import('../services/googleService');
            const token = await ensureAccessToken(false);
            if (!token) return;
            const calId = await syncTaskToCalendar(newTask, token);
            if (!calId) return;
            const current = tasksRef.current.find(t => t.id === newTask.id);
            if (!current || current.calendarEventId) return;
            const syncedTask: Task = { ...current, calendarEventId: calId };
            tasksRef.current = tasksRef.current.map(t => (t.id === newTask.id ? syncedTask : t));
            setTasks(prev => prev.map(t => (t.id === newTask.id ? { ...t, calendarEventId: calId } : t)));
            persist('tasks', syncedTask);
          } catch {}
        })();
      }
  };
  
  const handleUpdateTask = (id: string, updates: Partial<Task>) => {
    const currentTask = tasksRef.current.find(t => t.id === id);
    if (!currentTask) return;

    const finalUpdates: Partial<Task> = { ...updates };
    if (updates.status !== undefined && updates.isCompleted === undefined) {
      finalUpdates.isCompleted = updates.status === 'done';
    } else if (updates.isCompleted !== undefined && updates.status === undefined) {
      finalUpdates.status = updates.isCompleted
        ? 'done'
        : currentTask.status === 'done'
        ? 'todo'
        : currentTask.status || 'todo';
    } else if (updates.columnId !== undefined && updates.status === undefined) {
      if (updates.columnId === 'c3' || updates.isCompleted) {
        finalUpdates.status = 'done';
      } else if (updates.columnId === 'c2') {
        finalUpdates.status = 'in_progress';
      } else if (updates.columnId === 'c1') {
        finalUpdates.status = 'todo';
      }
    }

    const nextIsCompleted = finalUpdates.isCompleted !== undefined ? finalUpdates.isCompleted : currentTask.isCompleted;
    if (finalUpdates.isCompleted !== undefined && updates.completedAt === undefined) {
      if (nextIsCompleted && !currentTask.isCompleted) {
        finalUpdates.completedAt = new Date().toISOString();
      } else if (!nextIsCompleted && currentTask.isCompleted) {
        finalUpdates.completedAt = undefined;
      }
    }

    const dueDateRemoved = Boolean(currentTask.calendarEventId && updates.dueDate !== undefined && !updates.dueDate);
    if (dueDateRemoved) {
      finalUpdates.calendarEventId = undefined;
    }

    const updatedTask: Task = { ...currentTask, ...finalUpdates };
    tasksRef.current = tasksRef.current.map(t => (t.id === id ? updatedTask : t));
    setTasks(prev => prev.map(t => (t.id === id ? { ...t, ...finalUpdates } : t)));
    persist('tasks', updatedTask);

    if (
      updates.embedding === undefined &&
      (!currentTask.embedding || updates.title !== undefined || updates.description !== undefined)
    ) {
      indexSimpleItemInBackground('tasks', updatedTask, tasksRef, setTasks);
    }

    const titleChanged = updates.title !== undefined && updates.title !== currentTask.title;
    const dueDateChanged = updates.dueDate !== undefined && updates.dueDate !== currentTask.dueDate;
    const descChanged = updates.description !== undefined && updates.description !== currentTask.description;
    const completedChanged = updates.isCompleted !== undefined && updates.isCompleted !== currentTask.isCompleted;

    const isProjectBacklogWithoutDate = Boolean(updatedTask.projectId && !updatedTask.dueDate && !updatedTask.reminderTime);
    if (currentTask.calendarEventId && (dueDateRemoved || titleChanged || dueDateChanged || descChanged || completedChanged)) {
      const eventId = currentTask.calendarEventId;
      void (async () => {
        try {
          const { ensureAccessToken, updateCalendarEvent, deleteCalendarEvent } = await import('../services/googleService');
          const token = await ensureAccessToken(false);
          if (!token) return;
          if (dueDateRemoved) {
            await deleteCalendarEvent(eventId, token);
          } else {
            const eventUpdates: {
              title?: string;
              startTime?: string;
              description?: string;
            } = {};
            if (titleChanged || completedChanged) {
              eventUpdates.title = formatTaskCalendarTitle(updatedTask);
            }
            if (dueDateChanged && updatedTask.dueDate) {
              eventUpdates.startTime = updatedTask.dueDate;
            }
            if (descChanged) {
              eventUpdates.description = formatTaskCalendarDescription(updatedTask);
            }
            if (Object.keys(eventUpdates).length > 0) {
              await updateCalendarEvent(eventId, eventUpdates, token);
            }
          }
        } catch {}
      })();
    } else if (!isProjectBacklogWithoutDate && !currentTask.calendarEventId && updatedTask.dueDate && !updatedTask.isCompleted && (dueDateChanged || completedChanged)) {
      void (async () => {
        try {
          const { ensureAccessToken, syncTaskToCalendar } = await import('../services/googleService');
          const token = await ensureAccessToken(false);
          if (!token) return;
          const calId = await syncTaskToCalendar(updatedTask, token);
          if (!calId) return;
          const current = tasksRef.current.find(t => t.id === id);
          if (!current || current.calendarEventId) return;
          const syncedTask: Task = { ...current, calendarEventId: calId };
          tasksRef.current = tasksRef.current.map(t => (t.id === id ? syncedTask : t));
          setTasks(prev => prev.map(t => (t.id === id ? { ...t, calendarEventId: calId } : t)));
          persist('tasks', syncedTask);
        } catch {}
      })();
    }
  };

  const handleDeleteTask = (id: string) => {
      const taskToDelete = tasksRef.current.find(t => t.id === id);
      if (taskToDelete?.calendarEventId) {
        const eventId = taskToDelete.calendarEventId;
        void (async () => {
          try {
            const { ensureAccessToken, deleteCalendarEvent } = await import('../services/googleService');
            const token = await ensureAccessToken(false);
            if (token) {
              await deleteCalendarEvent(eventId, token);
            }
          } catch {}
        })();
      }
      tasksRef.current = tasksRef.current.filter(t => t.id !== id);
      setTasks(prev => {
          removeToTrash('tasks', id, prev);
          return prev.filter(t => t.id !== id);
      });
  };

  const handleAddProject = (project: Project) => {
    const newProj: Project = {
      ...project,
      id: project.id || crypto.randomUUID(),
      createdAt: project.createdAt || Date.now()
    };
    projectsRef.current = [newProj, ...projectsRef.current.filter(p => p.id !== newProj.id)];
    setProjects(prev => [newProj, ...prev]);
    persist('projects', newProj);

    if (!newProj.embedding || newProj.embedding.length === 0) {
      indexSimpleItemInBackground('projects', newProj, projectsRef, setProjects);
    }
  };

  const handleUpdateProject = (id: string, updates: Partial<Project>) => {
    const existing = projectsRef.current.find(p => p.id === id);
    if (!existing) return;
    const newProj: Project = { ...existing, ...updates };
    projectsRef.current = projectsRef.current.map(p => (p.id === id ? newProj : p));
    setProjects(prev => prev.map(p => (p.id === id ? { ...p, ...updates } : p)));
    persist('projects', newProj);

    if (
      updates.embedding === undefined &&
      (!existing.embedding || updates.title !== undefined || updates.description !== undefined)
    ) {
      indexSimpleItemInBackground('projects', newProj, projectsRef, setProjects);
    }
  };

  const handleDeleteProject = (id: string) => {
    setProjects(prev => {
      removeToTrash('projects', id, prev);
      return prev.filter(p => p.id !== id);
    });
  };

  const handleAddThought = (thought: Thought) => {
    const newThought: Thought = {
      ...thought,
      id: thought.id || crypto.randomUUID(),
      createdAt: thought.createdAt || Date.now()
    };
    thoughtsRef.current = [newThought, ...thoughtsRef.current.filter(t => t.id !== newThought.id)];
    setThoughts(prev => [newThought, ...prev]);
    persist('thoughts', newThought);

    if (!newThought.embedding || newThought.embedding.length === 0) {
      indexThoughtInBackground(newThought, true);
    }
  };

  const handleUpdateThought = (id: string, updates: Partial<Thought>) => {
    const existing = thoughtsRef.current.find(t => t.id === id);
    if (!existing) return;
    const newThought: Thought = { ...existing, ...updates };
    thoughtsRef.current = thoughtsRef.current.map(t => (t.id === id ? newThought : t));
    setThoughts(prev => prev.map(t => (t.id === id ? { ...t, ...updates } : t)));
    persist('thoughts', newThought);

    if (
      updates.embedding === undefined &&
      (!existing.embedding ||
        updates.content !== undefined ||
        updates.notes !== undefined ||
        updates.tags !== undefined ||
        updates.sections !== undefined)
    ) {
      indexThoughtInBackground(newThought, false);
    }
  };

  const handleDeleteThought = (id: string) => {
    setThoughts(prev => {
      removeToTrash('thoughts', id, prev);
      return prev.filter(t => t.id !== id);
    });
  };

  const handleAddHabit = (habit: Habit) => { setHabits(prev => [habit, ...prev]); persist('habits', habit); };
  const handleToggleHabit = (id: string, date: string) => {
    setHabits(prev => {
      const habit = prev.find(h => h.id === id);
      if (!habit) return prev;
      const exists = habit.completedDates.includes(date);
      const newHabit = { ...habit, completedDates: exists ? habit.completedDates.filter(d => d !== date) : [...habit.completedDates, date] };
      persist('habits', newHabit);
      return prev.map(h => h.id === id ? newHabit : h);
    });
  };
  const handleDeleteHabit = (id: string) => {
    setHabits(prev => {
      removeToTrash('habits', id, prev);
      return prev.filter(h => h.id !== id);
    });
  };
  
  const handleRestoreTrash = (item: TrashItem) => {
     if (item.storeName === 'tasks') {
       const restoredTask: Task = { ...item.originalItem, calendarEventId: undefined };
       dbService.saveItem(item.storeName, restoredTask);
       tasksRef.current = [restoredTask, ...tasksRef.current.filter(t => t.id !== restoredTask.id)];
       setTasks(prev => [...prev, restoredTask]);
       const isProjectBacklogWithoutDate = Boolean(restoredTask.projectId && !restoredTask.dueDate && !restoredTask.reminderTime);
       if (!isProjectBacklogWithoutDate && restoredTask.dueDate && !restoredTask.isCompleted) {
         void (async () => {
           try {
             const { ensureAccessToken, syncTaskToCalendar } = await import('../services/googleService');
             const token = await ensureAccessToken(false);
             if (!token) return;
             const calId = await syncTaskToCalendar(restoredTask, token);
             if (!calId) return;
             const current = tasksRef.current.find(t => t.id === restoredTask.id);
             if (!current || current.calendarEventId) return;
             const syncedTask: Task = { ...current, calendarEventId: calId };
             tasksRef.current = tasksRef.current.map(t => (t.id === restoredTask.id ? syncedTask : t));
             setTasks(prev => prev.map(t => (t.id === restoredTask.id ? { ...t, calendarEventId: calId } : t)));
             persist('tasks', syncedTask);
           } catch {}
         })();
       }
     } else {
       dbService.saveItem(item.storeName, item.originalItem);
       switch(item.storeName) {
          case 'thoughts': setThoughts(prev => [...prev, item.originalItem]); break;
          case 'projects': setProjects(prev => [...prev, item.originalItem]); break;
          case 'habits': setHabits(prev => [...prev, item.originalItem]); break;
          case 'memories': setMemories(prev => [...prev, item.originalItem]); break;
          case 'chat_sessions': setSessions(prev => [...prev, item.originalItem]); break;
          case 'journal': setJournal(prev => [...prev, item.originalItem]); break;
       }
     }
     dbService.deleteItem('trash', item.id, true);
  };

  const handleAddJournalEntry = (entry: Partial<JournalEntry>) => {
      const date = entry.date || new Date().toISOString().split('T')[0];
      const existing = journalRef.current.find(j => j.date === date);
      let newEntry: JournalEntry;

      if (existing) {
          newEntry = {
              ...existing,
              content: existing.content ? existing.content + '\n\n' + (entry.content || '') : (entry.content || ''),
              mood: entry.mood || existing.mood,
              tags: Array.from(new Set([...(existing.tags || []), ...(entry.tags || [])])),
              reflection: entry.reflection || existing.reflection
          };
          journalRef.current = journalRef.current.map(j => (j.id === existing.id ? newEntry : j));
          setJournal(prev => prev.map(j => (j.date === date ? { ...j, ...newEntry } : j)));
      } else {
          newEntry = {
              id: crypto.randomUUID(),
              date: date,
              content: entry.content || '',
              mood: entry.mood || '😐',
              tags: entry.tags || [],
              notes: '',
              reflection: entry.reflection,
              createdAt: Date.now()
          };
          journalRef.current = [newEntry, ...journalRef.current];
          setJournal(prev => [newEntry, ...prev]);
      }

      persist('journal', newEntry);
      indexSimpleItemInBackground('journal', newEntry, journalRef, setJournal);
  };

  const handleSaveJournalEntry = (
    date: string,
    content: string,
    notes: string,
    mood: string,
    reflection?: DailyReflection,
    tags?: string[]
  ) => {
    const existing = journalRef.current.find(j => j.date === date);
    let newEntry: JournalEntry;

    if (existing) {
      newEntry = {
        ...existing,
        content,
        notes,
        mood,
        reflection,
        tags
      };
      journalRef.current = journalRef.current.map(j => (j.id === existing.id ? newEntry : j));
      setJournal(prev => prev.map(j => (j.date === date ? { ...j, content, notes, mood, reflection, tags } : j)));
    } else {
      newEntry = {
        id: crypto.randomUUID(),
        date,
        content,
        notes,
        mood,
        reflection,
        tags,
        createdAt: Date.now()
      };
      journalRef.current = [...journalRef.current, newEntry];
      setJournal(prev => [...prev, newEntry]);
    }

    persist('journal', newEntry);
    indexSimpleItemInBackground('journal', newEntry, journalRef, setJournal);
  };

  return {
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
  };
};
