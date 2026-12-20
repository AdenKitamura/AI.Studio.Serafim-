import { format, parseISO, isSameDay, isAfter, subDays, startOfDay } from 'date-fns';
import { ru } from 'date-fns/locale/ru';

/**
 * Safely parses any date representation into a valid Date object or null.
 * Handles ISO strings, millisecond/second timestamps, Firestore Timestamps, and Date instances.
 */
export function safeParseDate(val: unknown): Date | null {
  if (!val) return null;

  try {
    if (val instanceof Date) {
      return isNaN(val.getTime()) ? null : val;
    }

    // Firestore Timestamp or object with toDate()
    if (typeof val === 'object' && val !== null) {
      if ('toDate' in val && typeof (val as any).toDate === 'function') {
        const d = (val as any).toDate();
        return isNaN(d.getTime()) ? null : d;
      }
      if ('seconds' in val && typeof (val as any).seconds === 'number') {
        const d = new Date((val as any).seconds * 1000);
        return isNaN(d.getTime()) ? null : d;
      }
    }

    // Number timestamp
    if (typeof val === 'number') {
      const ms = val < 1e11 ? val * 1000 : val;
      const d = new Date(ms);
      return isNaN(d.getTime()) ? null : d;
    }

    // String timestamp or ISO string
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return null;

      // Pure number string
      if (/^\d+$/.test(trimmed)) {
        const num = Number(trimmed);
        const ms = num < 1e11 ? num * 1000 : num;
        const d = new Date(ms);
        return isNaN(d.getTime()) ? null : d;
      }

      // Try parseISO first
      try {
        const isoDate = parseISO(trimmed);
        if (!isNaN(isoDate.getTime())) return isoDate;
      } catch {
        // Fallback to new Date()
      }

      const standardDate = new Date(trimmed);
      return isNaN(standardDate.getTime()) ? null : standardDate;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Safely formats a date with a fallback string if parsing fails.
 */
export function safeFormat(
  val: unknown, 
  formatStr: string, 
  options?: { locale?: any }, 
  fallback: string = '—'
): string {
  const d = safeParseDate(val);
  if (!d) return fallback;
  try {
    return format(d, formatStr, options || { locale: ru });
  } catch {
    return fallback;
  }
}

/**
 * Safely checks if two dates represent the same calendar day.
 */
export function safeIsSameDay(dateA: unknown, dateB: unknown): boolean {
  const dA = safeParseDate(dateA);
  const dB = safeParseDate(dateB);
  if (!dA || !dB) return false;
  try {
    return isSameDay(dA, dB);
  } catch {
    return false;
  }
}

/**
 * Safely checks if dateA is strictly after dateB.
 */
export function safeIsAfter(dateA: unknown, dateB: unknown): boolean {
  const dA = safeParseDate(dateA);
  const dB = safeParseDate(dateB);
  if (!dA || !dB) return false;
  try {
    return isAfter(dA, dB);
  } catch {
    return false;
  }
}

/**
 * Normalizes habit completion records into an array of 'yyyy-MM-dd' strings.
 * Safely handles arrays, Firestore map objects ({ '2026-10-11': true }), null and undefined.
 */
export function normalizeHabitDates(completedDates: unknown): string[] {
  if (!completedDates) return [];
  if (Array.isArray(completedDates)) {
    return completedDates.filter(item => typeof item === 'string' && item.trim().length > 0);
  }
  if (typeof completedDates === 'object' && completedDates !== null) {
    return Object.entries(completedDates)
      .filter(([_, isDone]) => Boolean(isDone))
      .map(([dateKey]) => dateKey);
  }
  return [];
}
