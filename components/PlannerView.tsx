
import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Task, Priority, Project, Habit, Thought } from '../types';
import CalendarView from './CalendarView';
import HabitTracker from './HabitTracker';
import { format, isSameDay } from 'date-fns';
import { ru } from 'date-fns/locale/ru';
import { Plus, Check, Zap, Target, Clock, X, ChevronDown, Trash2, Calendar as CalendarIcon, Save, Menu, Cloud, CalendarCheck } from 'lucide-react';
import NavigationPill from './NavigationPill';
import { useBackHandler } from '../hooks/useBackHandler';
import { listCalendarEvents, syncTaskToCalendar, ensureAccessToken, isGoogleConnected as checkGoogleConnected, connectGoogleServices, CalendarEvent } from '../services/googleService';

interface PlannerViewProps {
  tasks: Task[];
  projects: Project[];
  habits?: Habit[];
  thoughts: Thought[];
  onAddTask: (task: Task) => void;
  onToggleTask: (id: string, updates?: Partial<Task>) => void; 
  onDeleteTask: (id: string) => void;
  onAddHabit?: (habit: Habit) => void;
  onToggleHabit?: (id: string, date: string) => void;
  onDeleteHabit?: (id: string) => void;
  onAddThought: (thought: Thought) => void;
  onUpdateThought: (id: string, updates: Partial<Thought>) => void;
  onDeleteThought: (id: string) => void;
  onNavigate?: (view: any) => void; 
}

const PlannerView: React.FC<PlannerViewProps> = ({ 
    tasks, projects, habits = [], thoughts,
    onAddTask, onToggleTask, onDeleteTask,
    onAddHabit, onToggleHabit, onDeleteHabit, onNavigate
}) => {
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [isAdding, setIsAdding] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskTime, setNewTaskTime] = useState('');
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editDate, setEditDate] = useState('');

  const [googleConnected, setGoogleConnected] = useState(() => checkGoogleConnected());

  const loadCalendarEvents = async () => {
    setSyncingCalendar(true);
    try {
      const token = await ensureAccessToken(false);
      if (token) {
        setGoogleConnected(true);
        const events = await listCalendarEvents(token);
        setCalendarEvents(events);
      } else {
        setGoogleConnected(false);
      }
    } catch {} finally {
      setSyncingCalendar(false);
    }
  };

  // Fetch Google Calendar events when connected (including silent refresh after reload)
  useEffect(() => {
    loadCalendarEvents();
    const handleTokenChange = (e: any) => {
      setGoogleConnected(Boolean(e.detail?.isConnected));
    };
    window.addEventListener('google_token_changed', handleTokenChange);
    return () => window.removeEventListener('google_token_changed', handleTokenChange);
  }, []);

  const handleConnectCalendar = async () => {
    setSyncingCalendar(true);
    try {
      const token = await connectGoogleServices();
      if (token) {
        setGoogleConnected(true);
        const events = await listCalendarEvents(token);
        setCalendarEvents(events);
      }
    } catch {} finally {
      setSyncingCalendar(false);
    }
  };

  useBackHandler(showCalendar, () => setShowCalendar(false));
  useBackHandler(isAdding, () => setIsAdding(false));
  useBackHandler(!!editingTask, () => setEditingTask(null));

  const dateStr = format(selectedDate, 'yyyy-MM-dd');
  const tasksForSelected = useMemo(() => tasks.filter(t => {
    if (!t.dueDate) return false;
    const taskDateStr = t.dueDate.slice(0, 10);
    return taskDateStr === dateStr;
  }).sort((a, b) => Number(a.isCompleted) - Number(b.isCompleted)), [tasks, dateStr]);

  const googleEventsForSelected = useMemo(() => {
    return calendarEvents.filter(e => {
      const start = e.start?.dateTime || e.start?.date;
      if (!start) return false;
      return isSameDay(new Date(start), selectedDate);
    });
  }, [calendarEvents, selectedDate]);

  const handleAddTask = async () => {
    if(!newTaskTitle.trim()) return;
    let dueString: string;
    if (newTaskTime) {
      const due = new Date(selectedDate);
      const [h, m] = newTaskTime.split(':').map(Number);
      due.setHours(h, m, 0, 0);
      dueString = due.toISOString();
    } else {
      // Date only: YYYY-MM-DD (prevents arbitrary 02:00 or midnight formatting)
      dueString = format(selectedDate, 'yyyy-MM-dd');
    }

    const newTask: Task = {
      id: crypto.randomUUID(),
      title: newTaskTitle,
      isCompleted: false,
      priority: Priority.MEDIUM,
      dueDate: dueString,
      createdAt: Date.now()
    };

    // Auto sync to Google Calendar if access token available (including silent refresh)
    try {
      const token = await ensureAccessToken(false);
      if (token) {
        const calId = await syncTaskToCalendar(newTask, token);
        if (calId) newTask.calendarEventId = calId;
      }
    } catch {}

    onAddTask(newTask);
    setNewTaskTitle(''); 
    setNewTaskTime(''); 
    setIsAdding(false);
  };

  const openEditModal = (task: Task) => {
    setEditingTask(task);
    setEditTitle(task.title);
    if (!task.dueDate) {
      setEditDate(format(selectedDate, 'yyyy-MM-dd'));
      setEditTime('');
      return;
    }
    const isAllDay = /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate);
    if (isAllDay) {
      setEditDate(task.dueDate);
      setEditTime('');
    } else {
      const d = new Date(task.dueDate);
      setEditDate(format(d, 'yyyy-MM-dd'));
      const hasExplicitTime = task.dueDate.includes('T') && !task.dueDate.endsWith('T00:00:00.000Z') && !task.dueDate.endsWith('T00:00:00Z');
      setEditTime(hasExplicitTime ? format(d, 'HH:mm') : '');
    }
  };

  const handleSaveEdit = () => {
    if (!editingTask) return;
    let newDueDate = editingTask.dueDate;
    if (editDate) {
      if (editTime) {
        const [y, mo, da] = editDate.split('-').map(Number);
        const [h, m] = editTime.split(':').map(Number);
        const d = new Date(y, mo - 1, da, h, m, 0, 0);
        newDueDate = d.toISOString();
      } else {
        newDueDate = editDate;
      }
    }
    onToggleTask(editingTask.id, { title: editTitle, dueDate: newDueDate });
    setEditingTask(null);
  };

  const handleDeleteTask = () => {
      if (!editingTask) return;
      onDeleteTask(editingTask.id);
      setEditingTask(null);
  };

  const openMenu = () => {
      const menuBtn = document.getElementById('sidebar-trigger');
      if(menuBtn) menuBtn.click();
  };

  return (
    <div className="h-full overflow-y-auto no-scrollbar bg-transparent flex flex-col relative pb-36">
      <div className="px-4 sm:px-8 py-4 sticky top-0 z-30 app-header-blur border-b border-[var(--border-color)] transition-all duration-200 flex items-center justify-between" style={{ backgroundColor: 'var(--bg-main)' }}>
        <div className="flex items-center gap-3">
          <button 
            onClick={openMenu}
            className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
            title="Меню"
            aria-label="Меню"
          >
            <Menu size={20} />
          </button>
          <div className="cursor-pointer group" onClick={() => setShowCalendar(!showCalendar)}>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl sm:text-3xl font-black text-[var(--text-main)] tracking-tighter uppercase leading-none">
                {format(selectedDate, 'LLLL', { locale: ru })}
              </h2>
              <div className={`p-1.5 rounded-full bg-[var(--bg-item)] border border-[var(--border-color)] transition-transform duration-300 ${showCalendar ? 'rotate-180 bg-[var(--accent)] border-[var(--accent)] text-[var(--text-on-accent)]' : 'text-[var(--text-muted)]'}`}>
                  <ChevronDown size={16} />
              </div>
            </div>
            <p className="text-xs font-bold uppercase text-[var(--text-muted)] tracking-wider mt-1.5 pl-0.5">
              {format(selectedDate, 'eeee, d MMMM', { locale: ru })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!googleConnected ? (
            <button
              onClick={handleConnectCalendar}
              disabled={syncingCalendar}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-item)] border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 text-xs font-bold transition-all active:scale-95"
              title="Синхронизировать Google Calendar"
            >
              <Cloud size={14} className={syncingCalendar ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Google Calendar</span>
            </button>
          ) : (
            <button
              onClick={loadCalendarEvents}
              disabled={syncingCalendar}
              className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-emerald-400 transition-colors"
              title="Обновить события Google Calendar"
            >
              <CalendarCheck size={16} className={syncingCalendar ? 'animate-spin text-emerald-400' : 'text-emerald-400'} />
            </button>
          )}
        </div>

        {showCalendar && (
          <div className="animate-in slide-in-from-top-4 duration-200 bg-[var(--bg-card)]/95 backdrop-blur-3xl border-b border-[var(--border-color)] absolute top-full left-0 w-full shadow-[0_20px_50px_rgba(0,0,0,0.8)] z-40 p-6">
            <CalendarView tasks={tasks} calendarEvents={calendarEvents} onDateClick={(d) => { setSelectedDate(d); setShowCalendar(false); }} />
          </div>
        )}
      </div>

      <div className="px-4 sm:px-8 py-6 max-w-4xl mx-auto w-full flex-1 space-y-8">
        <section>
          <div className="flex items-baseline justify-between mb-4">
            <span className="text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)] opacity-70">
              {tasksForSelected.length} {tasksForSelected.length === 1 ? 'цель' : 'целей'}
            </span>
          </div>
          <div className="space-y-3">
            {tasksForSelected.length === 0 ? (
              <div className="glass-panel py-12 rounded-[2rem] flex flex-col items-center justify-center opacity-70 border border-[var(--border-color)]">
                <Target size={32} className="text-[var(--text-muted)] mb-3 opacity-30" />
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] opacity-60 text-center px-8">План чист</span>
              </div>
            ) : (
              tasksForSelected.map((task) => (
                <div key={task.id} onClick={() => openEditModal(task)} className={`glass-panel flex items-center gap-4 p-4 sm:p-5 rounded-2xl active:scale-[0.99] transition-all cursor-pointer border border-[var(--border-color)] hover:border-[var(--accent)]/50 ${task.isCompleted ? 'opacity-40 grayscale' : ''}`}>
                  <button onClick={(e) => { e.stopPropagation(); onToggleTask(task.id, { isCompleted: !task.isCompleted }); }} className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full border-2 flex items-center justify-center transition-all shrink-0 ${task.isCompleted ? 'bg-[var(--accent)] border-[var(--accent)]' : 'border-[var(--border-color)] hover:border-[var(--accent)]'}`}>{task.isCompleted && <Check size={14} strokeWidth={4} className="text-[var(--text-on-accent)]" />}</button>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm sm:text-base font-bold text-[var(--text-main)] truncate ${task.isCompleted ? 'line-through' : ''}`}>{task.title}</p>
                    {task.dueDate && (() => {
                      const hasExplicitTime = task.dueDate.includes('T') && !task.dueDate.endsWith('T00:00:00.000Z') && !task.dueDate.endsWith('T00:00:00Z');
                      return (
                        <p className="text-[10px] font-black uppercase tracking-widest text-[var(--accent)] mt-1 flex items-center gap-1.5 flex-wrap">
                          <Clock size={10} /> 
                          <span>{hasExplicitTime ? format(new Date(task.dueDate), 'HH:mm') : 'Весь день'}</span>
                          {task.calendarEventId && (
                            <span className="text-emerald-400 bg-emerald-500/10 px-1.5 py-0.2 rounded border border-emerald-500/20 text-[9px]">
                              Google Calendar
                            </span>
                          )}
                        </p>
                      );
                    })()}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Google Calendar Events for selected date */}
        {googleEventsForSelected.length > 0 && (
          <section>
            <div className="flex items-center gap-2 mb-3 px-1">
              <CalendarCheck size={15} className="text-emerald-400" />
              <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Google Calendar ({googleEventsForSelected.length})
              </h4>
            </div>
            <div className="space-y-2">
              {googleEventsForSelected.map(ev => {
                const startTimeStr = ev.start?.dateTime ? format(new Date(ev.start.dateTime), 'HH:mm') : 'Весь день';
                return (
                  <div key={ev.id} className="p-3.5 rounded-2xl bg-[var(--bg-item)] border border-emerald-500/20 flex items-center justify-between gap-3 shadow-sm">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-main)] truncate">{ev.summary}</p>
                      <p className="text-[10px] text-emerald-400 mt-1 flex items-center gap-1 font-semibold">
                        <Clock size={10} /> {startTimeStr}
                      </p>
                    </div>
                    {ev.htmlLink && (
                      <a href={ev.htmlLink} target="_blank" rel="noopener noreferrer" className="text-[11px] font-bold text-emerald-400 hover:underline shrink-0">
                        Открыть
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        <section>
          <div className="flex items-center gap-3 mb-4 px-1">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-500">
              <Zap size={16} />
            </div>
            <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-[var(--text-muted)]">Привычки</h4>
          </div>
          <HabitTracker habits={habits} selectedDate={selectedDate} onAdd={onAddHabit!} onToggle={onToggleHabit!} onDelete={onDeleteHabit!} />
        </section>
      </div>

      <NavigationPill 
        currentView="planner"
        onNavigate={onNavigate!}
        onOpenMenu={openMenu}
        toolL={{ icon: <Plus size={22} />, onClick: () => setIsAdding(true) }}
        toolR={{ icon: <CalendarIcon size={22} />, onClick: () => setShowCalendar(!showCalendar), active: showCalendar }}
      />

      {isAdding && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-in zoom-in-95 duration-200"
          onClick={() => setIsAdding(false)}
        >
          <div 
            className="w-full max-w-sm my-auto max-h-[90dvh] overflow-y-auto glass-card rounded-[2.5rem] p-6 sm:p-8 shadow-2xl border border-white/10 bg-[#0d0d0d]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-6">
              <span className="text-[10px] font-black text-[var(--accent)] uppercase tracking-[0.2em]">Новая задача</span>
              <button onClick={() => setIsAdding(false)} className="text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer">
                <X size={22} />
              </button>
            </div>
            <input 
              autoFocus 
              value={newTaskTitle} 
              onChange={(e) => setNewTaskTitle(e.target.value)} 
              placeholder="Что запланируем?" 
              className="w-full bg-transparent text-xl sm:text-2xl font-black text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)]/20 mb-6 border-b border-[var(--border-color)] pb-3" 
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newTaskTitle.trim()) {
                  handleAddTask();
                }
              }}
            />
            <div className="flex gap-4 mb-8">
              <div className="flex-1 flex items-center gap-3 bg-[var(--bg-main)] rounded-2xl px-4 py-3 border border-[var(--border-color)]">
                <Clock size={18} className="text-[var(--accent)]" />
                <input type="time" value={newTaskTime} onChange={(e) => setNewTaskTime(e.target.value)} className="bg-transparent text-sm font-bold text-[var(--text-main)] outline-none w-full" />
              </div>
            </div>
            <button onClick={handleAddTask} disabled={!newTaskTitle.trim()} className="w-full py-4 bg-[var(--accent)] text-[var(--text-on-accent)] rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-[var(--accent-glow)] active:scale-95 transition-all disabled:opacity-20 cursor-pointer">Зафиксировать</button>
          </div>
        </div>,
        document.body
      )}

      {editingTask && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-in zoom-in-95 duration-200"
          onClick={() => setEditingTask(null)}
        >
          <div 
            className="w-full max-w-sm my-auto max-h-[90dvh] overflow-y-auto glass-card rounded-[2.5rem] p-6 sm:p-8 shadow-2xl border border-white/10 bg-[#0d0d0d]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-6">
              <span className="text-[10px] font-black text-[var(--accent)] uppercase tracking-[0.2em]">Редактирование</span>
              <button onClick={() => setEditingTask(null)} className="text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer">
                <X size={22} />
              </button>
            </div>
            <div className="space-y-6">
              <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="w-full bg-transparent text-lg sm:text-xl font-black text-[var(--text-main)] outline-none border-b border-[var(--border-color)] pb-3 placeholder:text-[var(--text-muted)]/20" />
              <div className="flex flex-col gap-2">
                <label className="text-[9px] font-bold uppercase text-[var(--text-muted)]">Дата и Время</label>
                <div className="flex gap-2.5">
                  <div className="flex-1 flex items-center gap-2 bg-[var(--bg-main)] rounded-2xl px-3.5 py-2.5 border border-[var(--border-color)]">
                    <CalendarIcon size={15} className="text-[var(--accent)]" />
                    <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="bg-transparent text-xs font-bold text-[var(--text-main)] outline-none w-full" />
                  </div>
                  <div className="flex-1 flex items-center gap-2 bg-[var(--bg-main)] rounded-2xl px-3.5 py-2.5 border border-[var(--border-color)]">
                    <Clock size={15} className="text-[var(--accent)]" />
                    <input type="time" value={editTime} onChange={(e) => setEditTime(e.target.value)} className="bg-transparent text-xs font-bold text-[var(--text-main)] outline-none w-full" />
                  </div>
                </div>
              </div>
            </div>
            <div className="flex gap-3 mt-8">
              <button onClick={handleDeleteTask} className="px-4 py-3.5 bg-red-500/10 text-red-500 rounded-2xl flex items-center justify-center hover:bg-red-500 hover:text-[var(--text-on-accent)] transition-all cursor-pointer">
                <Trash2 size={18} />
              </button>
              <button onClick={handleSaveEdit} className="flex-1 py-3.5 bg-[var(--accent)] text-[var(--text-on-accent)] rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-[var(--accent-glow)] active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer">
                <Save size={16} /> Сохранить
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default PlannerView;
