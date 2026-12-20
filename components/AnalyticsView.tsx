import React, { useState, useMemo, useEffect, useCallback, Component, ErrorInfo, ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Task, 
  Thought, 
  JournalEntry, 
  Project, 
  Habit, 
  Priority, 
  ViewState,
  AnalyticsAIReport
} from '../types';
import { 
  CheckCircle2, 
  Clock, 
  Zap, 
  Flame, 
  Smile, 
  Folder, 
  ArrowUpRight, 
  BrainCircuit, 
  Layers, 
  Target, 
  AlertCircle, 
  Share2, 
  RefreshCw,
  ChevronRight,
  Menu,
  BarChart3,
  Sparkles,
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import { subDays, startOfDay, isSameDay, format } from 'date-fns';
import { ru } from 'date-fns/locale/ru';
import NavigationPill from './NavigationPill';
import { 
  safeParseDate, 
  safeFormat, 
  safeIsAfter, 
  normalizeHabitDates 
} from '../lib/dateUtils';
import { generateAnalyticsInsight } from '../services/geminiService';

interface AnalyticsViewProps {
  tasks: Task[];
  thoughts: Thought[];
  journal: JournalEntry[];
  projects: Project[];
  habits?: Habit[];
  userName?: string;
  onNavigate: (view: ViewState) => void;
  onStartFocus?: () => void;
}

type Period = '7d' | '30d' | 'all';

// Local Error Boundary to prevent full application crash
interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AnalyticsErrorBoundary extends Component<{ children: ReactNode; onReset: () => void }, ErrorBoundaryState> {
  constructor(props: { children: ReactNode; onReset: () => void }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'Ошибка рендеринга аналитики' };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('AnalyticsView render error caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mb-4">
            <ShieldAlert size={28} />
          </div>
          <h2 className="text-lg font-bold text-[var(--text-main)] mb-2">Не удалось загрузить аналитику</h2>
          <p className="text-xs text-[var(--text-muted)] max-w-md mb-6 leading-relaxed">
            Произошла ошибка при обработке записей или расчете метрик. Данные сохранены в безопасности.
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                this.props.onReset();
              }}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--text-on-accent)] text-xs font-bold transition-transform active:scale-95"
            >
              Перезагрузить аналитику
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const AnalyticsViewContent: React.FC<AnalyticsViewProps> = ({
  tasks = [],
  thoughts = [],
  journal = [],
  projects = [],
  habits = [],
  userName = 'Пользователь',
  onNavigate,
  onStartFocus
}) => {
  const [period, setPeriod] = useState<Period>('7d');
  const [copiedReport, setCopiedReport] = useState(false);
  const [aiReport, setAiReport] = useState<AnalyticsAIReport | null>(null);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Safe data wrappers
  const safeTasks = useMemo(() => Array.isArray(tasks) ? tasks : [], [tasks]);
  const safeThoughts = useMemo(() => Array.isArray(thoughts) ? thoughts : [], [thoughts]);
  const safeJournal = useMemo(() => Array.isArray(journal) ? journal : [], [journal]);
  const safeProjects = useMemo(() => Array.isArray(projects) ? projects : [], [projects]);
  const safeHabits = useMemo(() => Array.isArray(habits) ? habits : [], [habits]);

  // Time filter boundary
  const filterDate = useMemo(() => {
    const now = new Date();
    if (period === '7d') return subDays(now, 7);
    if (period === '30d') return subDays(now, 30);
    return new Date(0); // All time
  }, [period]);

  // Filtered dataset
  const filteredTasks = useMemo(() => {
    return safeTasks.filter(t => {
      // If task was completed, check completedAt
      const completedDate = safeParseDate(t.completedAt);
      if (completedDate && safeIsAfter(completedDate, filterDate)) return true;

      // Otherwise check creation or due date
      const createdDate = safeParseDate(t.createdAt);
      if (createdDate && safeIsAfter(createdDate, filterDate)) return true;

      const dueDate = safeParseDate(t.dueDate);
      if (dueDate && safeIsAfter(dueDate, filterDate)) return true;

      // In "all" period or if no dates are specified, include task
      return period === 'all';
    });
  }, [safeTasks, filterDate, period]);

  const filteredJournal = useMemo(() => {
    return safeJournal.filter(j => {
      if (period === 'all') return true;
      const d = safeParseDate(j.date);
      return d ? safeIsAfter(d, filterDate) : true;
    });
  }, [safeJournal, filterDate, period]);

  // Tasks statistics
  const taskStats = useMemo(() => {
    const total = filteredTasks.length;
    const completed = filteredTasks.filter(t => t.isCompleted).length;
    const pending = total - completed;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    const high = filteredTasks.filter(t => t.priority === Priority.HIGH);
    const highCompleted = high.filter(t => t.isCompleted).length;

    const medium = filteredTasks.filter(t => t.priority === Priority.MEDIUM);
    const mediumCompleted = medium.filter(t => t.isCompleted).length;

    const low = filteredTasks.filter(t => t.priority === Priority.LOW);
    const lowCompleted = low.filter(t => t.isCompleted).length;

    // Check overdue tasks
    const now = new Date();
    const overdue = filteredTasks.filter(t => {
      if (t.isCompleted) return false;
      const due = safeParseDate(t.dueDate);
      return due ? due < now : false;
    }).length;

    return {
      total,
      completed,
      pending,
      rate,
      overdue,
      highTotal: high.length,
      highCompleted,
      mediumTotal: medium.length,
      mediumCompleted,
      lowTotal: low.length,
      lowCompleted,
    };
  }, [filteredTasks]);

  // Daily productivity timeline
  const timelineDays = useMemo(() => {
    const daysCount = period === '7d' ? 7 : (period === '30d' ? 14 : 7);
    const days = [];
    const now = new Date();

    for (let i = daysCount - 1; i >= 0; i--) {
      const d = subDays(now, i);
      const dayStart = startOfDay(d);
      
      // Tasks completed on this specific calendar day
      const dayCompleted = safeTasks.filter(t => {
        if (!t.isCompleted) return false;

        // 1. Check completedAt timestamp (exact completion moment)
        const compDate = safeParseDate(t.completedAt);
        if (compDate) {
          return isSameDay(compDate, dayStart);
        }

        // 2. Fallback for legacy tasks without completedAt: check dueDate or createdAt
        const dueDate = safeParseDate(t.dueDate);
        if (dueDate && isSameDay(dueDate, dayStart)) return true;

        const createDate = safeParseDate(t.createdAt);
        if (createDate && isSameDay(createDate, dayStart)) return true;

        return false;
      }).length;

      // Tasks created on this day
      const dayCreated = safeTasks.filter(t => {
        const createDate = safeParseDate(t.createdAt);
        return createDate ? isSameDay(createDate, dayStart) : false;
      }).length;

      // Habit completions on this day
      const dateStr = format(d, 'yyyy-MM-dd');
      const habitsDone = safeHabits.reduce((acc, h) => {
        const dates = normalizeHabitDates(h.completedDates);
        return acc + (dates.includes(dateStr) ? 1 : 0);
      }, 0);

      days.push({
        date: d,
        dateStr: safeFormat(d, 'd MMM', { locale: ru }, ''),
        dayName: safeFormat(d, 'EEE', { locale: ru }, ''),
        total: dayCreated,
        completed: dayCompleted,
        habitsDone,
        score: dayCompleted * 10 + habitsDone * 5
      });
    }

    return days;
  }, [safeTasks, safeHabits, period]);

  // Habits statistics
  const habitStats = useMemo(() => {
    const totalHabits = safeHabits.length;
    if (totalHabits === 0) return { totalHabits: 0, completionRate: 0, totalCompletions: 0, bestStreak: 0 };

    const getStreak = (completedDatesRaw: unknown) => {
      const dates = normalizeHabitDates(completedDatesRaw);
      if (dates.length === 0) return 0;

      let streak = 0;
      const today = new Date();
      const todayStr = format(today, 'yyyy-MM-dd');
      const isDoneToday = dates.includes(todayStr);
      let checkDate = isDoneToday ? today : subDays(today, 1);

      for (let i = 0; i < 365; i++) {
        const checkStr = format(checkDate, 'yyyy-MM-dd');
        if (dates.includes(checkStr)) {
          streak++;
          checkDate = subDays(checkDate, 1);
        } else {
          break;
        }
      }
      return streak;
    };

    const totalCompletions = safeHabits.reduce((acc, h) => {
      const dates = normalizeHabitDates(h.completedDates);
      return acc + dates.length;
    }, 0);

    const bestStreak = safeHabits.reduce((max, h) => Math.max(max, getStreak(h.completedDates)), 0);
    
    // Today's completion
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const todayDone = safeHabits.filter(h => normalizeHabitDates(h.completedDates).includes(todayStr)).length;
    const todayRate = totalHabits > 0 ? Math.round((todayDone / totalHabits) * 100) : 0;

    return {
      totalHabits,
      completionRate: todayRate,
      totalCompletions,
      bestStreak
    };
  }, [safeHabits]);

  // Journal and Mood analytics
  const moodStats = useMemo(() => {
    const totalEntries = filteredJournal.length;
    const moodCounts: Record<string, number> = {
      great: 0,
      good: 0,
      neutral: 0,
      low: 0,
      tired: 0
    };

    filteredJournal.forEach(entry => {
      const m = (entry.mood || 'neutral').toLowerCase();
      if (moodCounts[m] !== undefined) {
        moodCounts[m]++;
      } else {
        moodCounts['neutral']++;
      }
    });

    const dominantMood = Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'neutral';

    const moodLabels: Record<string, string> = {
      great: 'Отличное',
      good: 'Хорошее',
      neutral: 'Спокойное',
      low: 'Задумчивое',
      tired: 'Усталость'
    };

    return {
      totalEntries,
      dominantMood: moodLabels[dominantMood] || 'Спокойное',
      moodCounts
    };
  }, [filteredJournal]);

  // Projects progress breakdown
  const projectStats = useMemo(() => {
    return safeProjects.map(p => {
      const pTasks = safeTasks.filter(t => t.projectId === p.id);
      const pCompleted = pTasks.filter(t => t.isCompleted).length;
      const progress = pTasks.length > 0 ? Math.round((pCompleted / pTasks.length) * 100) : 0;
      return {
        id: p.id,
        title: p.title || 'Без названия',
        color: p.color || '#10b981',
        totalTasks: pTasks.length,
        completedTasks: pCompleted,
        progress
      };
    });
  }, [safeProjects, safeTasks]);

  // Knowledge / Thoughts breakdown
  const thoughtsStats = useMemo(() => {
    const total = safeThoughts.length;
    const ideas = safeThoughts.filter(t => t.type === 'idea').length;
    const insights = safeThoughts.filter(t => t.type === 'insight').length;
    const quotes = safeThoughts.filter(t => t.type === 'quote').length;
    const notes = Math.max(0, total - (ideas + insights + quotes));

    return {
      total,
      ideas,
      insights,
      quotes,
      notes
    };
  }, [safeThoughts]);

  // Productivity Score Calculation (0 - 100)
  const productivityScore = useMemo(() => {
    let score = 50;
    if (taskStats.rate > 0) score += (taskStats.rate * 0.3);
    if (habitStats.completionRate > 0) score += (habitStats.completionRate * 0.2);
    if (taskStats.overdue === 0 && taskStats.total > 0) score += 10;
    else if (taskStats.overdue > 3) score -= 15;
    return Math.min(Math.max(Math.round(score), 10), 100);
  }, [taskStats, habitStats]);

  // Load cached AI report for period
  useEffect(() => {
    try {
      const cacheKey = `serafim_ai_analytics_${period}`;
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.title && parsed.summary) {
          setAiReport(parsed);
          return;
        }
      }
    } catch {
      // Ignore cache parsing errors
    }
    setAiReport(null);
  }, [period]);

  // Trigger Gemini AI report generation
  const handleGenerateAiInsight = useCallback(async () => {
    setIsGeneratingAi(true);
    setAiError(null);

    const payload = {
      period: period === '7d' ? 'последние 7 дней' : (period === '30d' ? 'последние 30 дней' : 'всё время'),
      productivityScore,
      tasksTotal: taskStats.total,
      tasksCompleted: taskStats.completed,
      tasksPending: taskStats.pending,
      tasksOverdue: taskStats.overdue,
      completionRate: taskStats.rate,
      habitsTotal: habitStats.totalHabits,
      habitsTodayRate: habitStats.completionRate,
      habitsBestStreak: habitStats.bestStreak,
      journalEntriesCount: moodStats.totalEntries,
      dominantMood: moodStats.dominantMood,
      activeProjectsCount: projectStats.length
    };

    try {
      const report = await generateAnalyticsInsight(payload, userName);
      if (report) {
        setAiReport(report);
        try {
          localStorage.setItem(`serafim_ai_analytics_${period}`, JSON.stringify(report));
        } catch {}
      } else {
        // Fallback rule-based insight if Gemini key isn't provided
        const fallbackReport: AnalyticsAIReport = {
          title: productivityScore >= 75 ? 'Высокая динамика и фокус' : 'Рабочий темп и потенциал роста',
          summary: `Процент выполнения задач составляет ${taskStats.rate}%, индекс продуктивности — ${productivityScore}/100. ${taskStats.overdue > 0 ? `Обратите внимание на ${taskStats.overdue} просроченных задач.` : 'Все дедлайны соблюдены в срок.'}`,
          strengths: [
            `Завершено ${taskStats.completed} задач за выбранный период`,
            habitStats.bestStreak > 0 ? `Лучшая серия привычек: ${habitStats.bestStreak} дней подряд` : 'Активно ведется учет задач и проектов',
            `Зафиксировано ${moodStats.totalEntries} записей рефлексии в дневнике`
          ],
          bottlenecks: taskStats.overdue > 0 ? [
            `${taskStats.overdue} задач требуют закрытия или пересмотра дедлайнов`,
            'Рекомендуется запланировать спринт фокусировки'
          ] : [
            'Удерживайте баланс между крупными целями и ежедневной рутиной'
          ],
          recommendations: [
            'Запустите 25-минутную сессию в Фокус-Таймере для приоритетной задачи',
            'Отметьте сегодняшние привычки в трекере для поддержания темпа',
            'Зафиксируйте итоги дня в вечернем дневнике'
          ],
          generatedAt: new Date().toISOString(),
          productivityScore
        };
        setAiReport(fallbackReport);
      }
    } catch (err: any) {
      console.error('Error generating AI analysis:', err);
      setAiError('Не удалось завершить генерацию. Проверьте ключ API в настройках.');
    } finally {
      setIsGeneratingAi(false);
    }
  }, [period, productivityScore, taskStats, habitStats, moodStats, projectStats, userName]);

  const handleCopyReport = () => {
    const summary = `📊 Отчёт продуктивности Serafim OS (${period.toUpperCase()}):
• Выполнено задач: ${taskStats.completed} из ${taskStats.total} (${taskStats.rate}%)
• Привычки за день: ${habitStats.completionRate}%
• Лучшая серия привычки: ${habitStats.bestStreak} дн.
• Записей в дневнике: ${moodStats.totalEntries}
• Индекс продуктивности: ${productivityScore}/100`;

    if (navigator.clipboard) {
      navigator.clipboard.writeText(summary);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    }
  };

  const openMenu = () => {
    const menuBtn = document.getElementById('sidebar-trigger');
    if (menuBtn) menuBtn.click();
  };

  return (
    <div className="flex flex-col h-full bg-transparent overflow-y-auto no-scrollbar pb-36 select-none will-change-scroll">
      
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 app-header-blur border-b border-[var(--border-color)] px-4 sm:px-8 py-3.5 flex items-center justify-between transition-colors" style={{ backgroundColor: 'var(--bg-main)' }}>
        <div className="flex items-center gap-3">
          <button 
            onClick={openMenu}
            className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors active:scale-95 cursor-pointer"
            title="Меню"
            aria-label="Меню"
          >
            <Menu size={20} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-[var(--text-main)] tracking-tight leading-none uppercase">
                Аналитика
              </h1>
            </div>
          </div>
        </div>

        {/* Period Filter Tabs */}
        <div className="flex items-center gap-2">
          <div className="flex p-1 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-xs font-bold">
            <button
              onClick={() => setPeriod('7d')}
              className={`px-3 py-1 rounded-lg transition-all ${
                period === '7d' 
                  ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-sm' 
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              7 дней
            </button>
            <button
              onClick={() => setPeriod('30d')}
              className={`px-3 py-1 rounded-lg transition-all ${
                period === '30d' 
                  ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-sm' 
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              30 дней
            </button>
            <button
              onClick={() => setPeriod('all')}
              className={`px-3 py-1 rounded-lg transition-all ${
                period === 'all' 
                  ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-sm' 
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              Всё время
            </button>
          </div>

          <button
            onClick={handleCopyReport}
            className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--accent)] transition-all active:scale-95"
            title="Скопировать отчёт"
          >
            <Share2 size={16} />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="p-4 sm:p-8 space-y-6 max-w-7xl mx-auto w-full">
        
        {/* Copy Notification Toast */}
        <AnimatePresence>
          {copiedReport && (
            <motion.div 
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="p-3 bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-xl text-xs font-bold flex items-center gap-2"
            >
              <CheckCircle2 size={16} />
              Отчёт продуктивности скопирован в буфер обмена!
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top KPI Cards Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          
          {/* Card 1: Productivity Score */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)] relative overflow-hidden group hover:border-[var(--accent)]/40 transition-all duration-300">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
                Индекс фокуса
              </span>
              <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400">
                <Zap size={18} />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-[var(--text-main)] tabular-nums">
                {productivityScore}
              </span>
              <span className="text-xs font-semibold text-[var(--text-muted)]">/ 100</span>
            </div>
            <div className="w-full h-1.5 bg-white/5 rounded-full mt-3 overflow-hidden">
              <div 
                className="h-full bg-gradient-to-r from-indigo-500 to-[var(--accent)] rounded-full transition-all duration-700" 
                style={{ width: `${productivityScore}%` }} 
              />
            </div>
          </div>

          {/* Card 2: Task Completion */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)] relative overflow-hidden group hover:border-[var(--accent)]/40 transition-all duration-300">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
                Задачи
              </span>
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                <CheckCircle2 size={18} />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-[var(--text-main)] tabular-nums">
                {taskStats.rate}%
              </span>
              <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                ({taskStats.completed}/{taskStats.total})
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/5 rounded-full mt-3 overflow-hidden">
              <div 
                className="h-full bg-emerald-500 rounded-full transition-all duration-700" 
                style={{ width: `${taskStats.rate}%` }} 
              />
            </div>
            {taskStats.overdue > 0 && (
              <p className="text-[10px] font-bold text-[var(--text-muted)] mt-2">
                <span className="text-rose-400 flex items-center gap-1">
                  <AlertCircle size={12} /> {taskStats.overdue} просрочено
                </span>
              </p>
            )}
          </div>

          {/* Card 3: Habits Streak */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)] relative overflow-hidden group hover:border-[var(--accent)]/40 transition-all duration-300">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
                Привычки
              </span>
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400">
                <Flame size={18} />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-[var(--text-main)] tabular-nums">
                {habitStats.bestStreak}
              </span>
              <span className="text-xs font-semibold text-[var(--text-muted)]">дней макс.</span>
            </div>
            <div className="w-full h-1.5 bg-white/5 rounded-full mt-3 overflow-hidden">
              <div 
                className="h-full bg-amber-500 rounded-full transition-all duration-700" 
                style={{ width: `${Math.min(habitStats.bestStreak * 10, 100)}%` }} 
              />
            </div>
            <p className="text-[10px] font-bold text-[var(--text-muted)] mt-2">
              Сегодня: <span className="text-[var(--text-main)] tabular-nums">{habitStats.completionRate}%</span>
            </p>
          </div>

          {/* Card 4: Mindset & Journal */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)] relative overflow-hidden group hover:border-[var(--accent)]/40 transition-all duration-300">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
                Настроение
              </span>
              <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400">
                <Smile size={18} />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-black text-[var(--text-main)] truncate">
                {moodStats.dominantMood}
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/5 rounded-full mt-3 overflow-hidden">
              <div className="h-full bg-purple-500 rounded-full w-4/5" />
            </div>
            <p className="text-[10px] font-bold text-[var(--text-muted)] mt-2">
              Записей: <span className="text-[var(--text-main)] tabular-nums">{moodStats.totalEntries}</span>
            </p>
          </div>

        </div>

        {/* Live Gemini AI Serafim Assessment Card */}
        <div className="p-5 sm:p-6 rounded-2xl bg-gradient-to-br from-[var(--bg-item)] via-[var(--bg-item)]/80 to-[var(--accent)]/5 border border-[var(--border-color)] relative overflow-hidden transition-all">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)] flex items-center justify-center shrink-0">
                <BrainCircuit size={24} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-[var(--text-main)]">
                    {aiReport?.title || 'AI-разбор Серафима'}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/20 flex items-center gap-1">
                    <Sparkles size={11} /> Gemini 3.8 Flash
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end md:self-auto shrink-0">
              <button
                onClick={handleGenerateAiInsight}
                disabled={isGeneratingAi}
                className="px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[var(--text-on-accent)] font-bold text-xs flex items-center gap-2 shadow-md shadow-[var(--accent-glow)] active:scale-95 transition-all disabled:opacity-50"
              >
                <RefreshCw size={14} className={isGeneratingAi ? 'animate-spin' : ''} />
                {isGeneratingAi ? 'Анализирую...' : (aiReport ? 'Обновить анализ' : 'Сгенерировать AI-разбор')}
              </button>
            </div>
          </div>

          {aiError && (
            <div className="p-3 mb-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{aiError}</span>
            </div>
          )}

          {aiReport ? (
            <div className="space-y-4 pt-2 border-t border-[var(--border-color)]/60">
              <p className="text-sm text-[var(--text-main)] leading-relaxed font-medium">
                {aiReport.summary}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {/* Strengths */}
                {aiReport.strengths && aiReport.strengths.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[var(--bg-main)]/60 border border-[var(--border-color)]">
                    <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider block mb-2">
                      Сильные стороны
                    </span>
                    <ul className="space-y-1.5">
                      {aiReport.strengths.map((s, idx) => (
                        <li key={idx} className="text-xs text-[var(--text-main)] flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-1.5 shrink-0" />
                          <span>{s}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Bottlenecks / Risks */}
                {aiReport.bottlenecks && aiReport.bottlenecks.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[var(--bg-main)]/60 border border-[var(--border-color)]">
                    <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider block mb-2">
                      Зоны внимания и риски
                    </span>
                    <ul className="space-y-1.5">
                      {aiReport.bottlenecks.map((b, idx) => (
                        <li key={idx} className="text-xs text-[var(--text-main)] flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Recommendations */}
              {aiReport.recommendations && aiReport.recommendations.length > 0 && (
                <div className="p-3.5 rounded-xl bg-[var(--bg-main)]/40 border border-[var(--border-color)]">
                  <span className="text-[11px] font-bold text-[var(--accent)] uppercase tracking-wider block mb-2">
                    Рекомендованные шаги на ближайшие дни
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {aiReport.recommendations.map((rec, idx) => (
                      <div key={idx} className="p-2.5 rounded-lg bg-[var(--bg-item)] border border-[var(--border-color)] flex items-start gap-2">
                        <span className="text-xs font-mono font-bold text-[var(--accent)] shrink-0">
                          0{idx + 1}.
                        </span>
                        <p className="text-xs text-[var(--text-main)] leading-snug">
                          {rec}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-4 text-center border-t border-[var(--border-color)]/60">
              <div className="flex items-center justify-center gap-3">
                {onStartFocus && (
                  <button
                    onClick={onStartFocus}
                    className="px-3.5 py-1.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--accent)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Clock size={14} /> Фокус-Таймер
                  </button>
                )}
                <button
                  onClick={() => onNavigate('planner')}
                  className="px-3.5 py-1.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--accent)] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  К списку задач <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Middle Section: SVG Activity Timeline Chart & Priority Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Timeline Bar Chart (2 columns) */}
          <div className="lg:col-span-2 p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)] flex flex-col justify-between">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                  <BarChart3 size={16} className="text-[var(--accent)]" />
                  Динамика продуктивности
                </h3>
              </div>
              <div className="flex items-center gap-3 text-xs font-semibold">
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Задачи
                </span>
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> Привычки
                </span>
              </div>
            </div>

            {/* Custom SVG / CSS Chart */}
            <div className="h-52 w-full flex items-end justify-between gap-2 pt-6 pb-2 px-1">
              {timelineDays.map((d, index) => {
                const taskHeight = (d.completed / 6) * 100;
                const habitHeight = (d.habitsDone / (habitStats.totalHabits || 1)) * 100;
                const clampedTask = Math.min(Math.max(isNaN(taskHeight) ? 4 : taskHeight, 4), 85);
                const clampedHabit = Math.min(Math.max(isNaN(habitHeight) ? 4 : habitHeight, 4), 60);

                return (
                  <div key={index} className="flex-1 flex flex-col items-center h-full justify-end group relative cursor-pointer">
                    
                    {/* Hover Tooltip */}
                    <div className="absolute -top-10 opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none z-20 bg-black/90 text-white text-[10px] font-mono px-2 py-1 rounded-md shadow-xl whitespace-nowrap border border-white/10">
                      {d.dateStr}: {d.completed} задач, {d.habitsDone} прив.
                    </div>

                    {/* Bars Stack */}
                    <div className="w-full max-w-[28px] flex items-end justify-center gap-1 h-full">
                      {/* Task Bar */}
                      <div 
                        className="w-1/2 bg-gradient-to-t from-emerald-600 to-emerald-400 rounded-t-sm transition-all duration-500 group-hover:brightness-125"
                        style={{ height: `${clampedTask}%` }} 
                      />
                      {/* Habit Bar */}
                      <div 
                        className="w-1/2 bg-gradient-to-t from-amber-600 to-amber-400 rounded-t-sm transition-all duration-500 group-hover:brightness-125"
                        style={{ height: `${clampedHabit}%` }} 
                      />
                    </div>

                    {/* Day Label */}
                    <div className="mt-2 text-[10px] font-bold text-[var(--text-muted)] group-hover:text-[var(--text-main)] transition-colors">
                      {d.dayName}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Priority Breakdown (1 column) */}
          <div className="p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)] flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2 mb-4">
                <Target size={16} className="text-[var(--accent)]" />
                Приоритеты
              </h3>

              <div className="space-y-4">
                {/* High Priority */}
                <div>
                  <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                    <span className="flex items-center gap-1.5 text-rose-400">
                      <span className="w-2 h-2 rounded-full bg-rose-500" /> Высокий
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {taskStats.highCompleted} / {taskStats.highTotal}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-rose-500 rounded-full transition-all duration-500"
                      style={{ 
                        width: `${taskStats.highTotal > 0 ? (taskStats.highCompleted / taskStats.highTotal) * 100 : 0}%` 
                      }}
                    />
                  </div>
                </div>

                {/* Medium Priority */}
                <div>
                  <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                    <span className="flex items-center gap-1.5 text-amber-400">
                      <span className="w-2 h-2 rounded-full bg-amber-500" /> Средний
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {taskStats.mediumCompleted} / {taskStats.mediumTotal}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-amber-500 rounded-full transition-all duration-500"
                      style={{ 
                        width: `${taskStats.mediumTotal > 0 ? (taskStats.mediumCompleted / taskStats.mediumTotal) * 100 : 0}%` 
                      }}
                    />
                  </div>
                </div>

                {/* Low Priority */}
                <div>
                  <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                    <span className="flex items-center gap-1.5 text-emerald-400">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> Низкий
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {taskStats.lowCompleted} / {taskStats.lowTotal}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                      style={{ 
                        width: `${taskStats.lowTotal > 0 ? (taskStats.lowCompleted / taskStats.lowTotal) * 100 : 0}%` 
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-[var(--border-color)] flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Всего в работе:</span>
              <span className="font-bold text-[var(--text-main)] tabular-nums">{taskStats.pending} задач</span>
            </div>
          </div>

        </div>

        {/* Bottom Grid: Projects Progress & Knowledge Hub */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          
          {/* Projects Progress Card */}
          <div className="p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                <Folder size={16} className="text-[var(--accent)]" />
                Прогресс проектов ({projectStats.length})
              </h3>
              <button 
                onClick={() => onNavigate('projects')}
                className="text-xs font-bold text-[var(--accent)] hover:underline flex items-center gap-0.5"
              >
                Все проекты <ArrowUpRight size={14} />
              </button>
            </div>

            {projectStats.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                Проекты пока не созданы.
              </p>
            ) : (
              <div className="space-y-3.5 max-h-60 overflow-y-auto no-scrollbar pr-1">
                {projectStats.map(p => (
                  <div key={p.id} className="p-3 rounded-xl bg-[var(--bg-main)]/50 border border-[var(--border-color)] hover:border-[var(--accent)]/30 transition-colors">
                    <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                      <div className="flex items-center gap-2 truncate">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="truncate text-[var(--text-main)]">{p.title}</span>
                      </div>
                      <span className="text-[var(--text-muted)] shrink-0 ml-2 tabular-nums">
                        {p.progress}% ({p.completedTasks}/{p.totalTasks})
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div 
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${p.progress}%`, backgroundColor: p.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Thoughts & Knowledge Matrix */}
          <div className="p-5 rounded-2xl bg-[var(--bg-item)]/70 backdrop-blur-md border border-[var(--border-color)]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                <Layers size={16} className="text-[var(--accent)]" />
                База знаний и мысли ({thoughtsStats.total})
              </h3>
              <button 
                onClick={() => onNavigate('thoughts')}
                className="text-xs font-bold text-[var(--accent)] hover:underline flex items-center gap-0.5"
              >
                Заметки <ArrowUpRight size={14} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="p-3 rounded-xl bg-[var(--bg-main)]/50 border border-[var(--border-color)]">
                <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Идеи</span>
                <p className="text-xl font-black text-[var(--text-main)] mt-0.5 tabular-nums">{thoughtsStats.ideas}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)]/50 border border-[var(--border-color)]">
                <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Инсайты</span>
                <p className="text-xl font-black text-amber-400 mt-0.5 tabular-nums">{thoughtsStats.insights}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)]/50 border border-[var(--border-color)]">
                <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Цитаты</span>
                <p className="text-xl font-black text-purple-400 mt-0.5 tabular-nums">{thoughtsStats.quotes}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)]/50 border border-[var(--border-color)]">
                <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Заметки</span>
                <p className="text-xl font-black text-emerald-400 mt-0.5 tabular-nums">{thoughtsStats.notes}</p>
              </div>
            </div>
          </div>

        </div>

      </main>

      {/* Floating Bottom Nav */}
      <NavigationPill 
        currentView="analytics"
        onNavigate={onNavigate}
        onOpenMenu={openMenu}
      />
    </div>
  );
};

export const AnalyticsView: React.FC<AnalyticsViewProps> = (props) => {
  const [resetKey, setResetKey] = useState(0);

  return (
    <AnalyticsErrorBoundary key={resetKey} onReset={() => setResetKey(k => k + 1)}>
      <AnalyticsViewContent {...props} />
    </AnalyticsErrorBoundary>
  );
};

export default AnalyticsView;
