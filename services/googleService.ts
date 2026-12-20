import { logger } from './logger';
import { auth } from './firebaseClient';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

const GOOGLE_WAS_CONNECTED_KEY = 'sb_google_was_connected';
const DEFAULT_TOKEN_TTL_MS = 55 * 60 * 1000;
const REFRESH_THRESHOLD_MS = 2 * 60 * 1000;

// In-memory token cache (Zero token storage in localStorage/sessionStorage as required by Workspace guidelines)
let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;
let inFlightSilentRefresh: Promise<string | null> | null = null;
let gisScriptPromise: Promise<void> | null = null;

const markGoogleConnectedFlag = () => {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(GOOGLE_WAS_CONNECTED_KEY, 'true');
    } catch {}
  }
};

export const wasGoogleConnected = (): boolean => {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(GOOGLE_WAS_CONNECTED_KEY) === 'true';
  } catch {
    return false;
  }
};

export const setCachedAccessToken = (token: string | null, expiresInSeconds?: number) => {
  cachedAccessToken = token;
  if (token) {
    const ttlMs =
      typeof expiresInSeconds === 'number' && Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
        ? expiresInSeconds * 1000
        : DEFAULT_TOKEN_TTL_MS;
    tokenExpiresAt = Date.now() + ttlMs;
    markGoogleConnectedFlag();
    logger.log('Google', 'Access token cached in memory', 'info');
  } else {
    tokenExpiresAt = 0;
    logger.log('Google', 'Access token cleared from memory', 'info');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('google_token_changed', { detail: { isConnected: Boolean(token) } }));
  }
};

export const disconnectGoogleAccount = () => {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(GOOGLE_WAS_CONNECTED_KEY);
    } catch {}
  }
  setCachedAccessToken(null);
};

export const getCachedAccessToken = (): string | null => {
  if (!cachedAccessToken) return null;
  if (tokenExpiresAt > 0 && Date.now() >= tokenExpiresAt) {
    return null;
  }
  return cachedAccessToken;
};

export const initAndAuth = async () => {
  return await connectGoogleServices();
};

export const shouldUseRedirectAuth = (): boolean => {
  if (typeof window === 'undefined') return false;
  const isStandalone =
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
    (window.navigator as any).standalone === true;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return Boolean(isStandalone || isMobile);
};

export const preloadGISScript = (): Promise<void> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve();
  }
  if ((window as any).google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existingScript) {
      if ((window as any).google?.accounts?.oauth2) {
        resolve();
        return;
      }
      existingScript.addEventListener('load', () => resolve(), { once: true });
      existingScript.addEventListener(
        'error',
        () => {
          gisScriptPromise = null;
          reject(new Error('Не удалось загрузить скрипт Google Identity'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Не удалось загрузить скрипт Google Identity'));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
};

export const consumeGoogleRedirectHash = (): string | null => {
  if (typeof window === 'undefined') return null;

  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length <= 1) return null;

  const hashParams = new URLSearchParams(rawHash.startsWith('#') ? rawHash.slice(1) : rawHash);
  const accessToken = hashParams.get('access_token');
  const error = hashParams.get('error');

  if (accessToken) {
    const expiresIn = hashParams.get('expires_in');
    const parsedExpiresIn = Number(expiresIn || 3300);
    const effectiveExpiresIn =
      Number.isFinite(parsedExpiresIn) && parsedExpiresIn > 120 ? parsedExpiresIn : 3300;

    setCachedAccessToken(accessToken);
    tokenExpiresAt = Date.now() + (effectiveExpiresIn - 120) * 1000;

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(GOOGLE_WAS_CONNECTED_KEY, 'true');
      } catch {}
    }

    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    logger.log('Google', 'Google Workspace подключен успешно (Redirect)', 'success');
    return accessToken;
  }

  if (error) {
    const errorDescription = hashParams.get('error_description');
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const readableError = errorDescription ? `${error}: ${errorDescription}` : error;
    logger.log('Google', `Ошибка авторизации Google (Redirect): ${readableError}`, 'error');
    return null;
  }

  return null;
};

if (typeof window !== 'undefined') {
  void preloadGISScript().catch(() => {});
  consumeGoogleRedirectHash();
  getRedirectResult(auth)
    .then((result) => {
      if (result) {
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          setCachedAccessToken(credential.accessToken);
          logger.log('Google', 'Google Workspace подключен успешно (Firebase Redirect)', 'success');
        }
      }
    })
    .catch((error: any) => {
      if (error?.code !== 'auth/popup-closed-by-user') {
        logger.log('Google', `Ошибка возврата авторизации Firebase: ${error?.message || error}`, 'error');
      }
    });
}

// --- DATA TYPES ---
export interface GoogleUserProfile {
  name: string;
  email: string;
  picture: string;
}

export interface CalendarEvent {
  id: string;
  summary: string;
  description?: string;
  start: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  htmlLink?: string;
}

// Scopes required for Google Calendar integration
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.events',
];

export const isGoogleConnected = (): boolean => {
  return Boolean(getCachedAccessToken());
};

const addOneDayYmd = (ymd: string): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
};

/**
 * Connect directly via Google Identity Services (GIS).
 * Bypasses firebaseapp.com/__/auth/handler entirely, preventing
 * 'missing initial state' errors, white screen hangs, and Safari cross-origin tracking drops.
 */
export const connectViaGIS = (promptParam: string = 'select_account'): Promise<string | null> => {
  const isSilent = promptParam === '';
  if (isSilent && inFlightSilentRefresh) {
    return inFlightSilentRefresh;
  }

  const promise = new Promise<string | null>((resolve, reject) => {
    if (typeof window === 'undefined') return resolve(null);
    const clientId = (firebaseConfig as any).oAuthClientId;
    if (!clientId) {
      if (isSilent) return resolve(null);
      return reject(new Error('OAuth Client ID is not configured'));
    }

    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const finishResolve = (val: string | null) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      resolve(val);
    };

    const finishReject = (err: any) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      if (isSilent) {
        resolve(null);
      } else {
        reject(err);
      }
    };

    if (isSilent) {
      timeoutId = setTimeout(() => {
        finishResolve(null);
      }, 8000);
    }

    const startClient = () => {
      try {
        const google = (window as any).google;
        if (!google?.accounts?.oauth2) {
          return finishReject(new Error('Google Identity Services not loaded'));
        }

        const useRedirect = !isSilent && shouldUseRedirectAuth();
        const clientConfig: Record<string, any> = {
          client_id: clientId,
          scope: WORKSPACE_SCOPES.join(' '),
          callback: (response: any) => {
            if (response.error) {
              if (isSilent) return finishResolve(null);
              logger.log('Google', 'GIS Error: ' + response.error, 'error');
              return finishReject(new Error(response.error_description || response.error));
            }
            if (response.access_token) {
              const expiresIn = response.expires_in ? Number(response.expires_in) : undefined;
              setCachedAccessToken(response.access_token, expiresIn);
              logger.log('Google', 'Google Workspace подключен успешно (Google Identity Services)', 'success');
              return finishResolve(response.access_token);
            }
            finishResolve(null);
          },
          error_callback: (err: any) => {
            if (isSilent) return finishResolve(null);
            logger.log('Google', 'GIS Token error: ' + JSON.stringify(err), 'error');
            finishReject(new Error(err?.message || 'Окно авторизации Google закрыто или заблокировано'));
          }
        };

        if (useRedirect) {
          clientConfig.ux_mode = 'redirect';
          clientConfig.redirect_uri = window.location.origin;
        }

        const tokenClient = google.accounts.oauth2.initTokenClient(clientConfig);

        tokenClient.requestAccessToken({ prompt: promptParam });
      } catch (e) {
        finishReject(e);
      }
    };

    if ((window as any).google?.accounts?.oauth2) {
      startClient();
    } else {
      preloadGISScript()
        .then(() => startClient())
        .catch((err) => {
          finishReject(err instanceof Error ? err : new Error('Не удалось загрузить скрипт Google Identity'));
        });
    }
  });

  if (isSilent) {
    inFlightSilentRefresh = promise.finally(() => {
      inFlightSilentRefresh = null;
    });
    return inFlightSilentRefresh;
  }

  return promise;
};

/**
 * Initiates Google OAuth consent flow to obtain an access token with Calendar scopes
 */
export const connectGoogleServices = async (): Promise<string | null> => {
  // 1. Try Google Identity Services first (safe from firebaseapp.com missing initial state)
  try {
    const token = await connectViaGIS('select_account');
    if (token) return token;
  } catch (gisError: any) {
    logger.log('Google', 'Google Identity не сработал, резервный вход через Firebase: ' + (gisError?.message || ''), 'warning');
  }

  // 2. Fallback to Firebase signInWithPopup / signInWithRedirect
  try {
    const provider = new GoogleAuthProvider();
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'select_account'
    });

    if (shouldUseRedirectAuth()) {
      await signInWithRedirect(auth, provider);
      return null;
    }

    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      setCachedAccessToken(credential.accessToken);
      logger.log('Google', 'Google Workspace подключен успешно (Firebase)', 'success');
      return credential.accessToken;
    }
    return null;
  } catch (error: any) {
    if (error.code === 'auth/popup-closed-by-user') {
      logger.log('Google', 'Окно авторизации закрыто пользователем', 'info');
      return null;
    }
    logger.log('Google', 'Ошибка авторизации Google: ' + error.message, 'error');
    throw error;
  }
};

/**
 * Ensures a valid access token is available.
 * If missing or expiring in less than 2 minutes and user was previously connected,
 * attempts silent refresh via connectViaGIS('') first.
 */
export const ensureAccessToken = async (promptIfMissing = false): Promise<string | null> => {
  const now = Date.now();
  const isExpiringSoon = !cachedAccessToken || !tokenExpiresAt || (tokenExpiresAt - now < REFRESH_THRESHOLD_MS);

  if (!isExpiringSoon && cachedAccessToken) {
    return cachedAccessToken;
  }

  if (wasGoogleConnected()) {
    try {
      const silentToken = await connectViaGIS('');
      if (silentToken) {
        return silentToken;
      }
    } catch {
      // Silent refresh failed; fall through to interactive prompt if allowed
    }
  }

  if (promptIfMissing) {
    return await connectGoogleServices();
  }

  return cachedAccessToken && tokenExpiresAt > Date.now() ? cachedAccessToken : null;
};

// ==========================================
// GOOGLE CALENDAR API OPERATIONS
// ==========================================

/**
 * Wrapper for Calendar API requests with automatic 401 token reset and single silent refresh retry
 */
const calendarFetch = async (
  url: string,
  init: RequestInit = {},
  explicitToken?: string
): Promise<Response | null> => {
  const accessToken = explicitToken || (await ensureAccessToken(false));
  if (!accessToken) {
    return null;
  }

  const execute = (bearerToken: string) =>
    fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${bearerToken}`,
      },
    });

  let res = await execute(accessToken);

  if (res.status === 401) {
    setCachedAccessToken(null);
    let refreshedToken: string | null = null;
    try {
      refreshedToken = await connectViaGIS('');
    } catch {
      refreshedToken = null;
    }
    if (refreshedToken) {
      res = await execute(refreshedToken);
    }
  }

  return res;
};

/**
 * List upcoming calendar events from Google Calendar
 */
export const listCalendarEvents = async (
  token?: string,
  timeMin?: string,
  timeMax?: string
): Promise<CalendarEvent[]> => {
  try {
    const min = encodeURIComponent(timeMin || new Date().toISOString());
    let url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${min}&singleEvents=true&orderBy=startTime&maxResults=50`;
    if (timeMax) {
      url += `&timeMax=${encodeURIComponent(timeMax)}`;
    }

    const res = await calendarFetch(url, {}, token);
    if (!res || !res.ok) {
      return [];
    }

    const data = await res.json();
    return (data.items || []).map((item: any) => ({
      id: item.id,
      summary: item.summary || 'Без названия',
      description: item.description,
      start: item.start,
      end: item.end,
      htmlLink: item.htmlLink,
    }));
  } catch (e: any) {
    logger.log('Calendar', `Ошибка получения событий: ${e.message}`, 'warning');
    return [];
  }
};

/**
 * Create an event in primary Google Calendar with customizable pop-up notification reminders.
 * Ensures notifications pop up on the user's phone/desktop even when Serafim is completely closed.
 * Default reminders: 120 minutes (2 hours prior) and 10 minutes prior.
 */
export const createCalendarEvent = async (
  title: string,
  startTime: string,
  endTime?: string,
  description: string = '',
  token?: string,
  reminderMinutes: number[] = [120, 10]
): Promise<{ success: boolean; eventId?: string; error?: string }> => {
  try {
    // If only a date string is provided (e.g. YYYY-MM-DD), create an all-day event
    const isAllDay = /^\d{4}-\d{2}-\d{2}$/.test(startTime);

    let startObj: any;
    let endObj: any;

    if (isAllDay) {
      startObj = { date: startTime };
      endObj = { date: endTime ? endTime.slice(0, 10) : addOneDayYmd(startTime) };
    } else {
      const startDt = new Date(startTime);
      const endDt = endTime ? new Date(endTime) : new Date(startDt.getTime() + 60 * 60 * 1000); // 1 hour duration default
      startObj = {
        dateTime: startDt.toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      endObj = {
        dateTime: endDt.toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    }

    // Prepare reminders with overrides
    const safeReminderMinutes = reminderMinutes && reminderMinutes.length > 0 ? reminderMinutes : [120, 10];
    const overrides = safeReminderMinutes.map(mins => ({
      method: 'popup',
      minutes: Math.max(0, Math.round(mins)),
    }));

    const eventPayload: any = {
      summary: title,
      description: description || 'Синхронизировано из Serafim OS',
      start: startObj,
      end: endObj,
      reminders: {
        useDefault: false,
        overrides: overrides,
      },
    };

    const res = await calendarFetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(eventPayload),
      },
      token
    );

    if (!res) {
      return { success: false, error: 'Google Calendar не подключен' };
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      logger.log('Calendar', `Ошибка создания события: ${err.error?.message || res.status}`, 'error');
      return { success: false, error: err.error?.message || 'Ошибка API Календаря' };
    }

    const created = await res.json();
    const remindersText = safeReminderMinutes.map(m => m >= 60 ? `${Math.round(m / 60)} ч.` : `${m} мин.`).join(', ');
    logger.log('Calendar', `Событие "${title}" добавлено в Google Calendar с напоминанием за [${remindersText}]`, 'success');
    return { success: true, eventId: created.id };
  } catch (e: any) {
    logger.log('Calendar', `Ошибка Google Calendar: ${e.message}`, 'error');
    return { success: false, error: e.message };
  }
};

/**
 * Update an existing event in primary Google Calendar via PATCH
 */
export const updateCalendarEvent = async (
  eventId: string,
  updates: {
    title?: string;
    startTime?: string;
    endTime?: string;
    description?: string;
    reminderMinutes?: number[];
  },
  token?: string
): Promise<boolean> => {
  if (!eventId) return false;

  try {
    const payload: Record<string, any> = {};
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    if (updates.title !== undefined) {
      payload.summary = updates.title;
    }

    if (updates.description !== undefined) {
      payload.description = updates.description;
    }

    if (updates.startTime !== undefined) {
      const isAllDay = /^\d{4}-\d{2}-\d{2}$/.test(updates.startTime);
      if (isAllDay) {
        payload.start = { date: updates.startTime, dateTime: null };
        const endDate = updates.endTime
          ? (/^\d{4}-\d{2}-\d{2}$/.test(updates.endTime) ? updates.endTime : updates.endTime.slice(0, 10))
          : addOneDayYmd(updates.startTime);
        payload.end = { date: endDate, dateTime: null };
      } else {
        const startDt = new Date(updates.startTime);
        const endDt = updates.endTime
          ? new Date(updates.endTime)
          : new Date(startDt.getTime() + 60 * 60 * 1000);
        payload.start = {
          dateTime: startDt.toISOString(),
          timeZone,
          date: null,
        };
        payload.end = {
          dateTime: endDt.toISOString(),
          timeZone,
          date: null,
        };
      }
    } else if (updates.endTime !== undefined) {
      const isEndAllDay = /^\d{4}-\d{2}-\d{2}$/.test(updates.endTime);
      if (isEndAllDay) {
        payload.end = { date: updates.endTime, dateTime: null };
      } else {
        payload.end = {
          dateTime: new Date(updates.endTime).toISOString(),
          timeZone,
          date: null,
        };
      }
    }

    if (updates.reminderMinutes !== undefined) {
      const safeReminderMinutes = updates.reminderMinutes.length > 0 ? updates.reminderMinutes : [120, 10];
      payload.reminders = {
        useDefault: false,
        overrides: safeReminderMinutes.map(mins => ({
          method: 'popup',
          minutes: Math.max(0, Math.round(mins)),
        })),
      };
    }

    if (Object.keys(payload).length === 0) {
      return true;
    }

    const res = await calendarFetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      token
    );

    if (!res || !res.ok) {
      if (res) {
        const err = await res.json().catch(() => ({}));
        logger.log('Calendar', `Ошибка обновления события: ${err.error?.message || res.status}`, 'warning');
      }
      return false;
    }

    logger.log('Calendar', `Событие Google Calendar (${eventId}) обновлено`, 'success');
    return true;
  } catch (e: any) {
    logger.log('Calendar', `Ошибка обновления события Google Calendar: ${e.message}`, 'warning');
    return false;
  }
};

/**
 * Synchronize a Serafim Task to Google Calendar with 2-hour and 10-minute reminders
 */
export const syncTaskToCalendar = async (
  task: {
    id: string;
    title: string;
    dueDate?: string | null;
    reminderTime?: string;
    projectId?: string;
    description?: string;
  },
  token?: string,
  reminderMinutes: number[] = [120, 10]
): Promise<string | null> => {
  if (!task.dueDate) return null;
  if (task.projectId && !task.dueDate && !task.reminderTime) return null;
  const accessToken = token || (await ensureAccessToken(false));
  if (!accessToken) return null;

  try {
    const res = await createCalendarEvent(
      `[Serafim] ${task.title}`,
      task.dueDate,
      undefined,
      task.description ? `${task.description}\n\nЗадача в Serafim OS` : 'Задача в Serafim OS',
      accessToken,
      reminderMinutes
    );
    return res.eventId || null;
  } catch {
    return null;
  }
};

/**
 * Delete an event from Google Calendar
 */
export const deleteCalendarEvent = async (
  eventId: string,
  token?: string
): Promise<boolean> => {
  if (!eventId) return false;

  try {
    const res = await calendarFetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      { method: 'DELETE' },
      token
    );
    return Boolean(res && (res.ok || res.status === 204 || res.status === 404 || res.status === 410));
  } catch {
    return false;
  }
};