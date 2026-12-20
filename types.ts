
declare global {
  interface Window {
    deferredPrompt: any;
  }
}

// Enums anфd Basic Types first
export enum Priority {
  LOW = 'Low',
  MEDIUM = 'Medium',
  HIGH = 'High'
}

export type ChatCategory = 'general' | 'strategy' | 'productivity' | 'learning' | 'mental';
export type LinkType = 'related' | 'cause' | 'effect' | 'hypothesis' | 'blocker';
export type ViewState = 'dashboard' | 'chat' | 'journal' | 'thoughts' | 'memories' | 'planner' | 'settings' | 'projects' | 'analytics';
export type MemoryCategory = 'identity' | 'people' | 'work' | 'health' | 'places' | 'preferences' | 'other';
export type ThemeKey = 'emerald' | 'amber' | 'neon' | 'ocean' | 'obsidian' | 'crimson' | 'cloud' | 'paper' | 'deep-purple' | 'matrix' | 'cyber-sunset' | 'mint' | 'latte' | 'turquoise' | 'ash';
export type FontFamily = 'JetBrains Mono' | 'Inter' | 'SF Pro Text' | 'Roboto' | 'Outfit' | 'Space Grotesk' | 'Playfair Display' | 'Fira Code' | 'system-ui';
export type IconWeight = '1px' | '1.5px' | '2px' | '2.5px' | '3px';
export type TextureType = 'custom' | 'none';
export type CalendarMode = 'week' | 'month';
export type GeminiModel = 'flash' | 'pro';

// Interfaces depending on Basic Types
export interface Attachment {
  id: string;
  type: 'link' | 'file' | 'image' | 'audio';
  content: string; // URL or Base64
  name: string;
}

export interface NodeLink {
  targetId: string;
  type: LinkType;
  color?: string;
}

export interface ProjectColumn {
  id: string;
  title: string;
  order: number;
  color?: string;
}

export interface ProjectBoard {
  id: string;
  title: string;
}

export interface Project {
  id: string;
  title: string;
  description?: string;
  color: string;
  createdAt: number;
  columns?: ProjectColumn[];
  boards?: ProjectBoard[];
  embedding?: number[];
}

export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface TaskSubtask {
  id: string;
  title: string;
  isCompleted: boolean;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  dueDate: string | null;
  reminderTime?: string;
  isCompleted: boolean;
  status?: TaskStatus;
  priority: Priority;
  projectId?: string;
  columnId?: string;
  subtasks?: TaskSubtask[];
  attachments?: Attachment[];
  createdAt: number;
  completedAt?: string;
  calendarEventId?: string;
  embedding?: number[];
}

export interface AnalyticsAIReport {
  title: string;
  summary: string;
  strengths: string[];
  bottlenecks: string[];
  recommendations: string[];
  generatedAt: string;
  productivityScore: number;
}

export interface ChecklistItem {
  id: string;
  text: string;
  quantity?: string;
  checked: boolean;
  updatedAt: number;
}

export interface ThoughtSection {
  id: string;
  title: string;
  content: string;
  mode?: 'text' | 'checklist';
  items?: ChecklistItem[];
}

export interface Thought {
  id: string;
  content: string;
  notes?: string;
  type: 'thought' | 'idea' | 'insight' | 'quote' | 'link' | 'file' | 'task_node' | 'image' | 'annotation';
  tags: string[];
  author?: string;
  projectId?: string;
  boardId?: string;
  category?: string;
  sections?: ThoughtSection[];
  createdAt: number;
  x?: number;
  y?: number;
  width?: number;
  linkedIds?: string[];
  links?: NodeLink[];
  attachments?: Attachment[];
  isArchived?: boolean; 
  metadata?: {
    url?: string;
    fileName?: string;
    fileType?: string;
    fileData?: string;
    isTaskSynced?: boolean;
    taskStatus?: boolean;
    imageSrc?: string;
  };
  embedding?: number[];
}

export interface DailyReflection {
  mainFocus: string;
  gratitude: string;
  blockers: string;
  tomorrowGoal: string;
}

export interface JournalEntry {
  id: string;
  date: string;
  content: string;
  notes?: string;
  mood?: string;
  tags?: string[];
  reflection?: DailyReflection;
  createdAt?: number;
  embedding?: number[];
}

export interface Habit {
  id: string;
  title: string;
  color: string;
  completedDates: string[];
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  image?: string;
  timestamp: number;
  createdAt?: number;
  quoteContext?: { text: string; messageId?: string; sender?: 'user' | 'model' };
}

export interface ChatSession {
  id: string;
  title: string;
  category: ChatCategory;
  projectId?: string;
  messages: ChatMessage[];
  lastInteraction: number;
  createdAt: number;
  summary?: string;
}

export interface Memory {
  id: string;
  content: string;
  type: 'short_term' | 'long_term';
  category?: MemoryCategory;
  isPinned?: boolean;
  importance?: number; // 1-5
  createdAt: number;
  embedding?: number[];
}

export interface AppState {
  tasks: Task[];
  thoughts: Thought[];
  journal: JournalEntry[];
  projects: Project[];
  habits: Habit[];
  view: ViewState;
}

export interface TrashItem {
  id: string; // original id
  storeName: string; // e.g. 'tasks', 'thoughts', etc.
  originalItem: any; // the whole object
  deletedAt: string;
}

export interface FocusConfig {
  duration: number;
  label?: string;
  autoStart: boolean;
  triggerId: number;
}

