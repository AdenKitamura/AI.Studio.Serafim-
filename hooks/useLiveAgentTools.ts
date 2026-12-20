import { FunctionDeclaration } from '@google/genai';
import { Priority, ThemeKey, Task, Thought, Project, Habit, Memory, JournalEntry } from '../types';
import { UNIFIED_AI_TOOLS, executeUnifiedTool, UnifiedToolContext } from '../services/aiToolsRegistry';

interface LiveToolHandlers {
  onAddTask: (task: Task) => void;
  onUpdateTask: (id: string, updates: Partial<Task>) => void;
  onDeleteTask: (id: string) => void;
  onAddThought: (thought: Thought) => void;
  onUpdateThought: (id: string, updates: Partial<Thought>) => void;
  onDeleteThought: (id: string) => void;
  onAddJournal: (entry: Partial<JournalEntry>) => void;
  onAddProject: (project: Project) => void;
  onUpdateProject: (id: string, updates: Partial<Project>) => void;
  onDeleteProject?: (id: string) => void;
  onAddHabit?: (habit: Habit) => void;
  onToggleHabit?: (id: string, date: string) => void;
  onDeleteHabit?: (id: string) => void;
  onAddMemory: (memory: Memory) => void;
  onUpdateMemory: (id: string, updates: Partial<Memory>) => void;
  onDeleteMemory: (id: string) => void;
  onSetTheme: (theme: ThemeKey) => void;
  onStartFocus: (minutes: number, title?: string) => void;
  onApplyASMR?: () => void;
  onSwitchVoice?: (voice: string) => void;
  onSendChatMessage?: (text: string, title?: string) => void;
  getCurrentTasks: () => Task[];
  getCurrentThoughts: () => Thought[];
  getCurrentJournal: () => JournalEntry[];
  getCurrentProjects: () => Project[];
  getCurrentHabits: () => Habit[];
  getCurrentMemories: () => Memory[];
}

export const useLiveAgentTools = ({
  onAddTask, onUpdateTask, onDeleteTask,
  onAddThought, onUpdateThought, onDeleteThought,
  onAddJournal,
  onAddProject, onUpdateProject, onDeleteProject,
  onAddHabit, onToggleHabit, onDeleteHabit,
  onAddMemory, onUpdateMemory, onDeleteMemory,
  onSetTheme, onStartFocus, onApplyASMR, onSwitchVoice, onSendChatMessage,
  getCurrentTasks, getCurrentThoughts, getCurrentJournal,
  getCurrentProjects, getCurrentHabits, getCurrentMemories
}: LiveToolHandlers) => {

  const tools: FunctionDeclaration[] = UNIFIED_AI_TOOLS;

  const executeTool = async (callName: string, args: any): Promise<Record<string, any>> => {
    const context: UnifiedToolContext = {
      tasks: getCurrentTasks(),
      thoughts: getCurrentThoughts(),
      journal: getCurrentJournal(),
      projects: getCurrentProjects(),
      habits: getCurrentHabits(),
      memories: getCurrentMemories(),
      onAddTask,
      onUpdateTask,
      onDeleteTask,
      onAddThought,
      onUpdateThought,
      onDeleteThought,
      onAddProject,
      onUpdateProject,
      onDeleteProject,
      onAddHabit,
      onToggleHabit,
      onDeleteHabit,
      onAddJournal,
      onAddMemory,
      onUpdateMemory,
      onDeleteMemory,
      onSetTheme,
      onStartFocus,
      onApplyASMR,
      onSwitchVoice,
      onSendChatMessage
    };

    const res = await executeUnifiedTool(callName, args, context);
    return {
      result: res.message,
      success: res.success,
      data: res.data
    };
  };

  return { tools, executeTool };
};
