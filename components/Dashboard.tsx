import React, { useMemo, useState } from 'react';
import { Task, Thought, JournalEntry, Project, Habit, Priority } from '../types';
import { Sparkles, Clock, Target, CheckCircle2, Folder, Zap, ArrowRight, Plus, Lightbulb, Menu, Mic, Activity, FileText } from 'lucide-react';
import { format, isToday, isFuture, differenceInMinutes } from 'date-fns';
import { ru } from 'date-fns/locale/ru';
import HabitTracker from './HabitTracker';
import Ticker from './Ticker';
import NavigationPill from './NavigationPill';

interface DashboardProps {
  tasks: Task[];
  thoughts: Thought[];
  journal: JournalEntry[];
  projects: Project[];
  habits?: Habit[];
  userName?: string;
  onAddTask: (task: Task) => void;
  onAddProject: (project: Project) => void;
  onAddThought: (thought: Thought) => void;
  onNavigate: (view: any) => void;
  onToggleTask: (id: string, updates?: Partial<Task>) => void;
  onDeleteTask: (id: string) => void;
  onAddHabit: (habit: Habit) => void;
  onToggleHabit: (id: string, date: string) => void;
  onDeleteHabit: (id: string) => void;
  onOpenQuotes: () => void;
  onStartLiveAudio: () => void;
}

const Dashboard: React.FC<DashboardProps> = ({ 
    tasks, thoughts, journal, projects, habits = [], userName,
    onAddTask, onAddThought, onNavigate, onToggleTask, onDeleteTask,
    onAddHabit, onToggleHabit, onDeleteHabit, onOpenQuotes, onStartLiveAudio
}) => {
  const upcomingReminders = useMemo(() => tasks.filter(t => !t.isCompleted && t.dueDate && isFuture(new Date(t.dueDate))).sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime()).slice(0, 2), [tasks]);
  const todayTasks = useMemo(() => tasks.filter(t => !t.isCompleted && t.dueDate && isToday(new Date(t.dueDate))).sort((a, b) => (a.priority === Priority.HIGH ? 0 : 1) - (b.priority === Priority.HIGH ? 0 : 1)).slice(0, 4), [tasks]);
  const activeProjects = useMemo(() => projects.slice(0, 6), [projects]);
  
  // Logic for Journal Insight
  const latestJournalEntry = useMemo(() => {
      return [...journal].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
  }, [journal]);

  const insightText = useMemo(() => {
      if (!latestJournalEntry) return null;
      if (latestJournalEntry.reflection?.mainFocus) return latestJournalEntry.reflection.mainFocus;
      if (latestJournalEntry.reflection?.tomorrowGoal) return `Цель: ${latestJournalEntry.reflection.tomorrowGoal}`;
      if (latestJournalEntry.content) return latestJournalEntry.content;
      return null;
  }, [latestJournalEntry]);

  const openMenu = () => {
      const menuBtn = document.getElementById('sidebar-trigger');
      if (menuBtn) menuBtn.click();
  };

  const currentDateFormatted = format(new Date(), 'eeee, d MMMM', { locale: ru });

  return (
    <div className="flex flex-col h-full bg-transparent overflow-y-auto no-scrollbar pb-36">
      
      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 app-header-blur border-b border-[var(--border-color)] px-4 sm:px-8 py-3.5 flex items-center justify-between" style={{ backgroundColor: 'var(--bg-main)' }}>
        <div className="flex items-center gap-3">
          <button 
            onClick={openMenu}
            className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
            title="Меню"
            aria-label="Меню"
          >
            <Menu size={20} />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[var(--text-main)] tracking-tight leading-none uppercase">
              Дашборд
            </h1>
            <p className="text-[11px] font-semibold text-[var(--text-muted)] capitalize mt-1">
              {currentDateFormatted}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate('analytics')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-item)] border border-[var(--border-color)] hover:border-[var(--accent)] text-xs font-bold text-[var(--text-main)] transition-all shadow-sm active:scale-95"
            title="Открыть аналитику"
          >
            <Activity size={14} className="text-[var(--accent)]" />
            <span className="hidden sm:inline">Аналитика</span>
          </button>

          <button
            onClick={onStartLiveAudio}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--bg-item)] border border-[var(--border-color)] hover:border-[var(--accent)] text-xs font-bold text-[var(--text-main)] transition-all shadow-sm active:scale-95"
            title="Серафим Live"
          >
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <Mic size={14} className="text-[var(--accent)]" />
            <span className="hidden sm:inline">Серафим Live</span>
          </button>
          
          <button
            onClick={onOpenQuotes}
            className="p-2 rounded-full bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--accent)] transition-all"
            title="Цитаты и мудрость"
          >
            <Sparkles size={16} />
          </button>
        </div>
      </header>

      {/* Ticker Section */}
      <div className="border-b border-[var(--border-color)]/60">
        <Ticker onClick={onOpenQuotes} />
      </div>

      {/* Main Content Layout */}
      <main className="px-4 sm:px-8 py-6 max-w-7xl mx-auto w-full space-y-6">
        
        {/* Urgent Deadlines Alert */}
        {upcomingReminders.length > 0 && (
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {upcomingReminders.map(task => (
              <div 
                key={task.id} 
                className="glass-panel rounded-2xl p-5 relative overflow-hidden group border border-red-500/20 bg-red-500/5 transition-all hover:border-red-500/40"
              >
                <div className="flex items-center justify-between relative z-10 gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[var(--bg-main)] border border-red-500/30 flex items-center justify-center text-red-400 shrink-0 shadow-sm">
                      <Clock size={18} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-[var(--text-main)] leading-tight truncate">{task.title}</h4>
                      <p className="text-[10px] text-red-400 font-black uppercase tracking-wider mt-1 flex items-center gap-1">
                        Дедлайн: {differenceInMinutes(new Date(task.dueDate!), new Date())} мин
                      </p>
                    </div>
                  </div>
                  <button 
                    onClick={() => onToggleTask(task.id, { isCompleted: !task.isCompleted })} 
                    className="w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--text-on-accent)] flex items-center justify-center shrink-0 shadow-md transition-all active:scale-95 hover:scale-105"
                    title="Завершить задачу"
                  >
                    <CheckCircle2 size={20} />
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Responsive Grid: Tasks/Insights + Habits */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Left Column: Focus & Journal Insight */}
          <div className="lg:col-span-7 space-y-6 flex flex-col">
            
            {/* Priority Card */}
            <section className="glass-panel rounded-3xl p-6 border border-[var(--border-color)] relative">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-[var(--accent)] text-[var(--text-on-accent)] rounded-xl flex items-center justify-center shadow-md">
                    <Target size={18} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-[var(--text-main)] uppercase tracking-wider">Фокус Дня</h3>
                    <p className="text-[10px] text-[var(--text-muted)] font-semibold">Сегодняшние цели</p>
                  </div>
                </div>
                <button 
                  onClick={() => onNavigate('planner')} 
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-item)] text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--accent)] transition-all flex items-center gap-1.5"
                >
                  План <ArrowRight size={12} />
                </button>
              </div>
              
              <div className="space-y-2.5">
                {todayTasks.length > 0 ? (
                  todayTasks.map(task => (
                    <div 
                      key={task.id} 
                      className="flex items-center gap-3.5 p-3 rounded-2xl bg-[var(--bg-item)]/50 hover:bg-[var(--bg-item)] border border-transparent hover:border-[var(--border-color)] transition-all cursor-pointer"
                      onClick={() => onNavigate('planner')}
                    >
                      <button 
                        onClick={(e) => { 
                          e.stopPropagation(); 
                          onToggleTask(task.id, { isCompleted: !task.isCompleted }); 
                        }}
                        className="w-5 h-5 rounded-full border-2 border-[var(--border-color)] flex items-center justify-center shrink-0 hover:border-[var(--accent)] transition-colors"
                      >
                        <div className="w-2.5 h-2.5 rounded-full bg-[var(--accent)] opacity-0 hover:opacity-100 transition-opacity" />
                      </button>
                      <span className="text-sm font-semibold text-[var(--text-main)] truncate flex-1">
                        {task.title}
                      </span>
                      {task.dueDate && (
                        <span className="text-[10px] font-bold text-[var(--text-muted)] shrink-0">
                          {format(new Date(task.dueDate), 'HH:mm')}
                        </span>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="py-8 flex flex-col items-center justify-center text-[var(--text-muted)] text-center">
                    <Target size={28} className="mb-2 opacity-30 text-[var(--accent)]" />
                    <p className="text-xs font-bold text-[var(--text-main)]">Все задачи на сегодня выполнены</p>
                    <p className="text-[10px] text-[var(--text-muted)] mt-1">Отличная работа!</p>
                  </div>
                )}
              </div>
            </section>

            {/* Journal Insight Card */}
            <section className="glass-panel rounded-3xl p-6 border border-[var(--border-color)] relative overflow-hidden bg-gradient-to-br from-[var(--bg-item)]/40 to-transparent">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-center justify-center text-amber-400">
                    <Lightbulb size={18} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-[var(--text-main)] uppercase tracking-wider">Инсайт</h3>
                    <p className="text-[10px] text-[var(--text-muted)] font-semibold">Мысли из дневника</p>
                  </div>
                </div>
                <button 
                  onClick={() => onNavigate('journal')} 
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-item)] text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--accent)] transition-all flex items-center gap-1.5"
                >
                  Дневник <ArrowRight size={12} />
                </button>
              </div>
              
              {insightText ? (
                <div className="space-y-3">
                  <blockquote className="text-sm text-[var(--text-main)] font-medium leading-relaxed pl-3 border-l-2 border-amber-400/60 italic">
                    "{insightText}"
                  </blockquote>
                  <div className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                    {format(new Date(latestJournalEntry.date), 'd MMMM yyyy', { locale: ru })}
                  </div>
                </div>
              ) : (
                <div className="py-6 flex flex-col items-center justify-center text-[var(--text-muted)] text-center">
                  <p className="text-xs font-bold text-[var(--text-main)] mb-3">Дневник еще не заполнен</p>
                  <button 
                    onClick={() => onNavigate('journal')} 
                    className="px-4 py-2 bg-[var(--bg-item)] border border-[var(--border-color)] rounded-xl text-xs font-bold hover:bg-[var(--accent)] hover:text-[var(--text-on-accent)] transition-all"
                  >
                    Записать мысли
                  </button>
                </div>
              )}
            </section>

          </div>

          {/* Right Column: Habit Tracker */}
          <div className="lg:col-span-5 space-y-6">
            <section className="glass-panel rounded-3xl p-6 border border-[var(--border-color)] relative">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent)] shadow-inner">
                    <Zap size={18} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-[var(--text-main)] uppercase tracking-wider">Ритм Дня</h3>
                    <p className="text-[10px] text-[var(--text-muted)] font-semibold">Трекер привычек</p>
                  </div>
                </div>
                <button
                  onClick={() => onNavigate('planner')}
                  className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-item)] transition-colors"
                  title="Все привычки"
                >
                  <Plus size={16} />
                </button>
              </div>

              <div>
                <HabitTracker 
                  habits={habits} 
                  selectedDate={new Date()} 
                  onAdd={onAddHabit} 
                  onToggle={onToggleHabit} 
                  onDelete={onDeleteHabit} 
                />
              </div>
            </section>
          </div>

        </div>

        {/* Projects Section */}
        <section className="glass-panel rounded-3xl p-6 border border-[var(--border-color)]">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent)]">
                <Folder size={18} />
              </div>
              <div>
                <h3 className="text-xs font-black text-[var(--text-main)] uppercase tracking-wider">Проекты</h3>
                <p className="text-[10px] text-[var(--text-muted)] font-semibold">Активные инициативы</p>
              </div>
            </div>
            <button 
              onClick={() => onNavigate('projects')} 
              className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-item)] text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--accent)] transition-all flex items-center gap-1.5"
            >
              Все <ArrowRight size={12} />
            </button>
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeProjects.length > 0 ? (
              activeProjects.map(project => {
                const pTasks = tasks.filter(t => t.projectId === project.id);
                const progress = pTasks.length > 0 ? Math.round((pTasks.filter(t => t.isCompleted).length / pTasks.length) * 100) : 0;
                return (
                  <div 
                    key={project.id} 
                    onClick={() => onNavigate('projects')} 
                    className="glass-panel rounded-2xl p-5 cursor-pointer relative overflow-hidden group hover:border-[var(--accent)]/50 transition-all border border-[var(--border-color)] bg-[var(--bg-item)]/30"
                  >
                    <div className="flex items-center justify-between mb-4">
                      <div 
                        className="w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm text-[var(--text-on-accent)] shadow-md"
                        style={{ backgroundColor: project.color || 'var(--accent)' }}
                      >
                        {project.title.charAt(0).toUpperCase()}
                      </div>
                      <span className="text-[10px] font-black uppercase text-[var(--text-muted)]">
                        {pTasks.length} задач
                      </span>
                    </div>
                    
                    <h4 className="text-sm font-bold text-[var(--text-main)] truncate mb-3">
                      {project.title}
                    </h4>
                    
                    <div className="space-y-1.5">
                      <div className="h-1.5 bg-[var(--bg-main)] rounded-full overflow-hidden border border-[var(--border-color)]">
                        <div 
                          className="h-full transition-all duration-700" 
                          style={{ width: `${progress}%`, backgroundColor: project.color || 'var(--accent)' }}
                        />
                      </div>
                      <div className="flex justify-between items-center text-[9px] font-bold text-[var(--text-muted)] uppercase">
                        <span>Прогресс</span>
                        <span>{progress}%</span>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="col-span-full py-8 border border-dashed border-[var(--border-color)] rounded-2xl flex flex-col items-center justify-center text-[var(--text-muted)] text-center">
                <Folder size={24} className="mb-2 opacity-30 text-[var(--accent)]" />
                <p className="text-xs font-bold text-[var(--text-main)]">Нет активных проектов</p>
                <button 
                  onClick={() => onNavigate('projects')}
                  className="mt-3 px-3 py-1.5 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[11px] font-bold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--text-on-accent)] transition-all"
                >
                  Создать проект
                </button>
              </div>
            )}
          </div>
        </section>

      </main>

      <NavigationPill 
        currentView="dashboard"
        onNavigate={onNavigate}
        onOpenMenu={openMenu}
        toolL={{ icon: <Plus size={22} />, onClick: () => onNavigate('planner') }}
        toolR={{ icon: <FileText size={22} />, onClick: () => onNavigate('thoughts') }}
      />

    </div>
  );
};

export default Dashboard;
