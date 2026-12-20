import { ChatMessage } from '../types';
import { db, auth } from './firebaseClient';
import { logger } from './logger';
import { 
  collection, doc, setDoc, deleteDoc, getDoc, getDocs,
  onSnapshot, query, where, orderBy, limit, writeBatch, getDocFromServer, QueryConstraint 
} from 'firebase/firestore';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

// Validate connection to Firestore on initialization
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    logger.log('DB', 'Firestore cloud connection verified.', 'success');
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn("Firestore client is offline or network unreachable.");
    }
  }
}
testConnection();

function sanitizeForFirestore(data: any): any {
  if (data === null || data === undefined) {
    return null;
  }
  if (Array.isArray(data)) {
    return data
      .filter(item => item !== undefined)
      .map(item => sanitizeForFirestore(item));
  }
  if (typeof data === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        cleaned[key] = sanitizeForFirestore(value);
      }
    }
    return cleaned;
  }
  return data;
}

const SNAKE_TO_CAMEL_MAP: Record<string, string> = {
  is_completed: 'isCompleted',
  due_date: 'dueDate',
  reminder_time: 'reminderTime',
  project_id: 'projectId',
  column_id: 'columnId',
  created_at: 'createdAt',
  completed_at: 'completedAt',
  calendar_event_id: 'calendarEventId',
  board_id: 'boardId',
  linked_ids: 'linkedIds',
  is_archived: 'isArchived',
  completed_dates: 'completedDates',
  last_interaction: 'lastInteraction',
  store_name: 'storeName',
  original_item: 'originalItem',
  deleted_at: 'deletedAt',
  main_focus: 'mainFocus',
  tomorrow_goal: 'tomorrowGoal',
  file_name: 'fileName',
  file_type: 'fileType',
  file_data: 'fileData',
  is_task_synced: 'isTaskSynced',
  task_status: 'taskStatus',
  image_src: 'imageSrc',
  target_id: 'targetId',
};

function convertKeysToCamelCase(input: any): { data: any; changed: boolean } {
  if (input === null || input === undefined || typeof input !== 'object') {
    return { data: input, changed: false };
  }
  if (Array.isArray(input)) {
    let anyChanged = false;
    const mapped = input.map(item => {
      const res = convertKeysToCamelCase(item);
      if (res.changed) anyChanged = true;
      return res.data;
    });
    return { data: mapped, changed: anyChanged };
  }

  let changed = false;
  const output: Record<string, any> = {};

  for (const [key, rawVal] of Object.entries(input)) {
    const nested = convertKeysToCamelCase(rawVal);
    if (nested.changed) changed = true;

    if (key === 'user_id') {
      output.user_id = nested.data;
      continue;
    }

    const camelKey = SNAKE_TO_CAMEL_MAP[key] || (key.includes('_') ? key.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase()) : key);
    if (camelKey !== key) {
      changed = true;
      // Only set if the camelCase equivalent wasn't already explicitly defined
      if (input[camelKey] === undefined) {
        output[camelKey] = nested.data;
      }
    } else {
      output[key] = nested.data;
    }
  }

  return { data: output, changed };
}

function toUnixMs(val: unknown): number | null {
  if (val === null || val === undefined) return null;

  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return null;
    return val > 0 && val < 1e11 ? Math.floor(val * 1000) : Math.floor(val);
  }

  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  if (typeof val === 'object') {
    const obj = val as any;
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      if (d instanceof Date && Number.isFinite(d.getTime())) return d.getTime();
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return Math.floor(obj.seconds * 1000);
    }
    return null;
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num)) return null;
      return num > 0 && num < 1e11 ? Math.floor(num * 1000) : Math.floor(num);
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function normalizeStoreDocument(
  storeName: string,
  docId: string,
  rawData: Record<string, any>,
  userId: string
): { normalized: Record<string, any>; needsMigration: boolean; legacyMessages: ChatMessage[] } {
  const { data: converted, changed } = convertKeysToCamelCase(rawData);
  let needsMigration = changed;
  let legacyMessages: ChatMessage[] = [];

  const normalized: Record<string, any> = {
    ...converted,
    id: docId,
    user_id: rawData.user_id || userId,
    userId: rawData.userId || rawData.user_id || userId,
  };

  const parsedCreatedAt = toUnixMs(normalized.createdAt);
  if (parsedCreatedAt === null || typeof rawData.createdAt !== 'number') {
    normalized.createdAt =
      parsedCreatedAt ??
      toUnixMs(normalized.deletedAt) ??
      toUnixMs(normalized.date) ??
      toUnixMs(normalized.lastInteraction) ??
      toUnixMs(normalized.timestamp) ??
      Date.now();
    needsMigration = true;
  } else {
    normalized.createdAt = parsedCreatedAt;
  }

  if (storeName === 'tasks' && typeof normalized.isCompleted !== 'boolean') {
    normalized.isCompleted = Boolean(rawData.is_completed ?? false);
    needsMigration = true;
  }

  if (storeName === 'habits' && !Array.isArray(normalized.completedDates)) {
    normalized.completedDates = Array.isArray(rawData.completed_dates) ? rawData.completed_dates : [];
    needsMigration = true;
  }

  if (storeName === 'chat_sessions' && Array.isArray(normalized.messages)) {
    if (normalized.messages.length > 0) {
      legacyMessages = normalized.messages;
    }
    delete normalized.messages;
    needsMigration = true;
  }

  return {
    normalized: sanitizeForFirestore(normalized),
    needsMigration,
    legacyMessages
  };
}

const MIGRATION_STORES = [
  'tasks',
  'thoughts',
  'journal',
  'projects',
  'habits',
  'chat_sessions',
  'memories',
  'trash'
] as const;

const CURRENT_SCHEMA_VERSION = 5;
const BATCH_CHUNK_LIMIT = 400;

class DBService {
  private userId: string | null = null;
  private isGuestMode: boolean = false;
  private unsubscribers: Map<string, () => void> = new Map();
  private migratedDocKeys: Set<string> = new Set();
  private migrationRunningForUser: string | null = null;
  private verifiedSchemaVersionUsers: Set<string> = new Set();

  public isLocalOnly(): boolean {
    return this.isGuestMode || !this.userId || this.userId === 'guest-local-user' || this.userId === 'local_guest';
  }

  public async setAuth(userId: string | null, isGuest: boolean = false) {
    this.userId = userId;
    this.isGuestMode = isGuest || userId === 'guest-local-user' || userId === 'local_guest';

    // Clean up previous subscriptions
    this.unsubscribers.forEach(unsub => unsub());
    this.unsubscribers.clear();

    if (userId && !this.isGuestMode) {
      logger.log('DB', `Authenticated Cloud Sync user ${userId.substring(0, 6)}...`, 'info');
      void this.runOneTimeMigration(userId);
    } else if (this.isGuestMode) {
      logger.log('DB', 'Running in In-Memory Guest Mode', 'info');
    }
  }

  public async runOneTimeMigration(targetUserId?: string): Promise<void> {
    const uid = targetUserId || this.userId;
    if (!uid || this.isLocalOnly()) return;

    if (this.verifiedSchemaVersionUsers.has(uid)) return;

    const migrationKey = `serafim_schema_version_v${CURRENT_SCHEMA_VERSION}_${uid}`;
    try {
      if (typeof window !== 'undefined' && localStorage.getItem(migrationKey) === 'done') {
        this.verifiedSchemaVersionUsers.add(uid);
        return;
      }
    } catch {
      // Ignore storage access issues
    }

    if (this.migrationRunningForUser === uid) return;
    this.migrationRunningForUser = uid;

    try {
      // Check persistent schemaVersion flag in user profile document (1 single read instead of 8 collection scans)
      const userProfileRef = doc(db, 'users', uid);
      try {
        const profileSnap = await getDoc(userProfileRef);
        if (profileSnap.exists() && (profileSnap.data()?.schemaVersion ?? 0) >= CURRENT_SCHEMA_VERSION) {
          this.verifiedSchemaVersionUsers.add(uid);
          try {
            if (typeof window !== 'undefined') {
              localStorage.setItem(migrationKey, 'done');
            }
          } catch {}
          return;
        }
      } catch (profileErr) {
        handleFirestoreError(profileErr, OperationType.GET, `users/${uid}`);
      }

      let totalMigratedDocs = 0;
      let totalMigratedMessages = 0;

      let batch = writeBatch(db);
      let opsInBatch = 0;

      const commitBatchIfNeeded = async (force = false) => {
        if (opsInBatch > 0 && (force || opsInBatch >= BATCH_CHUNK_LIMIT)) {
          await batch.commit();
          batch = writeBatch(db);
          opsInBatch = 0;
        }
      };

      for (const storeName of MIGRATION_STORES) {
        const q = query(collection(db, storeName), where('user_id', '==', uid));
        const snapshot = await getDocs(q);
        if (snapshot.empty) continue;

        for (const docSnap of snapshot.docs) {
          const rawData = docSnap.data();
          const { normalized, needsMigration, legacyMessages } = normalizeStoreDocument(
            storeName,
            docSnap.id,
            rawData,
            uid
          );

          if (needsMigration) {
            this.migratedDocKeys.add(`${storeName}/${docSnap.id}`);
            batch.set(doc(db, storeName, docSnap.id), normalized);
            opsInBatch++;
            totalMigratedDocs++;
            await commitBatchIfNeeded(false);
          }

          if (storeName === 'chat_sessions') {
            if (legacyMessages.length > 0) {
              for (const msg of legacyMessages) {
                const msgId = String(msg.id || crypto.randomUUID());
                const convertedMsg = convertKeysToCamelCase(msg).data;
                const ts = typeof convertedMsg.timestamp === 'number'
                  ? convertedMsg.timestamp
                  : (toUnixMs(convertedMsg.createdAt) ?? Date.now());
                const msgPayload = sanitizeForFirestore({
                  ...convertedMsg,
                  id: msgId,
                  timestamp: ts,
                  createdAt: toUnixMs(convertedMsg.createdAt) ?? ts,
                  user_id: uid,
                  userId: uid
                });
                batch.set(doc(db, 'chat_sessions', docSnap.id, 'messages', msgId), msgPayload, { merge: true });
                opsInBatch++;
                totalMigratedMessages++;
                await commitBatchIfNeeded(false);
              }
            }

            // Normalize any existing subcollection messages with string/missing createdAt to Unix ms
            const existingMsgSnap = await getDocs(
              query(collection(db, 'chat_sessions', docSnap.id, 'messages'), where('user_id', '==', uid))
            );
            for (const msgDoc of existingMsgSnap.docs) {
              const rawMsg = msgDoc.data();
              const parsedCreatedAt = toUnixMs(rawMsg.createdAt);
              if (typeof rawMsg.createdAt !== 'number' || parsedCreatedAt === null) {
                const convertedMsg = convertKeysToCamelCase(rawMsg).data;
                const ts = typeof convertedMsg.timestamp === 'number'
                  ? convertedMsg.timestamp
                  : (parsedCreatedAt ?? Date.now());
                batch.set(
                  doc(db, 'chat_sessions', docSnap.id, 'messages', msgDoc.id),
                  sanitizeForFirestore({
                    ...convertedMsg,
                    id: msgDoc.id,
                    timestamp: ts,
                    createdAt: parsedCreatedAt ?? ts,
                    user_id: uid,
                    userId: uid
                  }),
                  { merge: true }
                );
                opsInBatch++;
                totalMigratedMessages++;
                await commitBatchIfNeeded(false);
              }
            }
          }
        }
      }

      // Persist schemaVersion: 5 lock on the user profile document
      batch.set(
        userProfileRef,
        {
          id: uid,
          user_id: uid,
          userId: uid,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          migratedAt: new Date().toISOString()
        },
        { merge: true }
      );
      opsInBatch++;
      await commitBatchIfNeeded(true);

      this.verifiedSchemaVersionUsers.add(uid);
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem(migrationKey, 'done');
        }
      } catch {
        // Ignore storage errors
      }

      if (totalMigratedDocs > 0 || totalMigratedMessages > 0) {
        logger.log(
          'DB',
          `Migrated ${totalMigratedDocs} docs and ${totalMigratedMessages} chat messages to Unix ms createdAt (schemaVersion: ${CURRENT_SCHEMA_VERSION}).`,
          'success'
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'migration');
    } finally {
      if (this.migrationRunningForUser === uid) {
        this.migrationRunningForUser = null;
      }
    }
  }

  private prepareDocument(storeName: string, item: any): any {
    const { data: camelItem } = convertKeysToCamelCase(item);
    const res: any = { ...camelItem };
    // Never store messages array inside the parent chat_sessions document (prevent 1 MiB limit)
    if (storeName === 'chat_sessions') {
      delete res.messages;
    }
    res.createdAt =
      toUnixMs(res.createdAt) ??
      toUnixMs(res.deletedAt) ??
      toUnixMs(res.date) ??
      toUnixMs(res.lastInteraction) ??
      toUnixMs(res.timestamp) ??
      Date.now();
    if (this.userId && !this.isLocalOnly()) {
      res.user_id = this.userId;
      res.userId = this.userId;
    }
    return sanitizeForFirestore(res);
  }

  private async commitDocsMigrationChunked(
    storeName: string,
    docsToMigrate: { id: string; data: Record<string, any>; legacyMessages: ChatMessage[] }[],
    currentUserId: string
  ): Promise<void> {
    try {
      let batch = writeBatch(db);
      let opsInBatch = 0;

      const flushIfNeeded = async (force = false) => {
        if (opsInBatch > 0 && (force || opsInBatch >= BATCH_CHUNK_LIMIT)) {
          await batch.commit();
          batch = writeBatch(db);
          opsInBatch = 0;
        }
      };

      for (const item of docsToMigrate) {
        batch.set(doc(db, storeName, item.id), item.data);
        opsInBatch++;
        await flushIfNeeded(false);

        if (storeName === 'chat_sessions' && item.legacyMessages.length > 0) {
          for (const msg of item.legacyMessages) {
            const msgId = String(msg.id || crypto.randomUUID());
            const convertedMsg = convertKeysToCamelCase(msg).data;
            const ts = typeof convertedMsg.timestamp === 'number'
              ? convertedMsg.timestamp
              : (toUnixMs(convertedMsg.createdAt) ?? Date.now());
            batch.set(
              doc(db, 'chat_sessions', item.id, 'messages', msgId),
              sanitizeForFirestore({
                ...convertedMsg,
                id: msgId,
                timestamp: ts,
                createdAt: toUnixMs(convertedMsg.createdAt) ?? ts,
                user_id: currentUserId,
                userId: currentUserId
              }),
              { merge: true }
            );
            opsInBatch++;
            await flushIfNeeded(false);
          }
        }
      }

      await flushIfNeeded(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, storeName);
    }
  }

  subscribe<T extends { id: string }>(
    storeName: string,
    onUpdate: (items: T[]) => void,
    extraConstraints: QueryConstraint[] = []
  ): () => void {
    if (!this.userId) return () => {};

    if (this.unsubscribers.has(storeName)) {
      this.unsubscribers.get(storeName)!();
    }

    if (this.isLocalOnly()) {
      onUpdate([]);
      return () => {};
    }

    const currentUserId = this.userId;

    try {
      const hasOrderBy = extraConstraints.some(c => (c as any).type === 'orderBy');
      const hasLimit = extraConstraints.some(c => (c as any).type === 'limit');
      const storeDefaultLimit = storeName === 'memories' ? 250 : 50;

      const constraints: QueryConstraint[] = [
        where('user_id', '==', currentUserId),
        ...(hasOrderBy ? [] : [orderBy('createdAt', 'desc')]),
        ...extraConstraints,
        ...(hasLimit ? [] : [limit(storeDefaultLimit)])
      ];

      const handleSnapshot = (snapshot: any, sortDescClientSide = false) => {
        const docsToMigrate: { id: string; data: Record<string, any>; legacyMessages: ChatMessage[] }[] = [];

        const items = snapshot.docs.map((docSnap: any) => {
          const { normalized, needsMigration, legacyMessages } = normalizeStoreDocument(
            storeName,
            docSnap.id,
            docSnap.data(),
            currentUserId
          );
          const cacheKey = `${storeName}/${docSnap.id}`;
          if (needsMigration && !this.migratedDocKeys.has(cacheKey)) {
            this.migratedDocKeys.add(cacheKey);
            docsToMigrate.push({ id: docSnap.id, data: normalized, legacyMessages });
          }
          return normalized;
        }) as any[];

        if (sortDescClientSide) {
          items.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
        }

        onUpdate(items as unknown as T[]);

        if (docsToMigrate.length > 0) {
          void this.commitDocsMigrationChunked(storeName, docsToMigrate, currentUserId);
        }
      };

      const q = query(collection(db, storeName), ...constraints);
      let activeUnsub: () => void = () => {};
      let fallbackActive = false;

      activeUnsub = onSnapshot(
        q,
        (snapshot) => handleSnapshot(snapshot, false),
        (error: any) => {
          const isIndexError =
            error?.code === 'failed-precondition' ||
            String(error?.message || '').toLowerCase().includes('index');

          if (isIndexError && !fallbackActive) {
            fallbackActive = true;
            logger.log(
              'DB',
              `Composite index missing for "${storeName}" (where user_id + orderBy createdAt). Falling back to unordered query + client sort.`,
              'warning'
            );
            const fallbackQ = query(
              collection(db, storeName),
              where('user_id', '==', currentUserId),
              limit(storeDefaultLimit)
            );
            const fallbackUnsub = onSnapshot(
              fallbackQ,
              (snap) => handleSnapshot(snap, true),
              (fallbackErr) => handleFirestoreError(fallbackErr, OperationType.GET, storeName)
            );
            activeUnsub = fallbackUnsub;
            this.unsubscribers.set(storeName, () => activeUnsub());
            return;
          }

          handleFirestoreError(error, OperationType.GET, storeName);
        }
      );

      this.unsubscribers.set(storeName, () => activeUnsub());
      return () => activeUnsub();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, storeName);
      return () => {};
    }
  }

  subscribeMessages(sessionId: string, onUpdate: (messages: ChatMessage[]) => void): () => void {
    const subKey = `messages_${sessionId}`;
    if (this.unsubscribers.has(subKey)) {
      this.unsubscribers.get(subKey)!();
      this.unsubscribers.delete(subKey);
    }

    if (!this.userId || !sessionId || this.isLocalOnly()) {
      return () => {};
    }

    const currentUserId = this.userId;
    const path = `chat_sessions/${sessionId}/messages`;
    try {
      const mapMessagesChronological = (snapshot: any, fromDescQuery: boolean) => {
        const mapped = snapshot.docs.map((docSnap: any) => {
          const converted = convertKeysToCamelCase(docSnap.data()).data;
          const parsedCreatedAt = toUnixMs(converted.createdAt);
          const ts = typeof converted.timestamp === 'number'
            ? converted.timestamp
            : (parsedCreatedAt ?? Date.now());
          return {
            ...converted,
            id: docSnap.id,
            timestamp: ts,
            createdAt: parsedCreatedAt ?? ts
          } as ChatMessage;
        });

        // desc returns newest -> oldest; reverse to restore chronological chat order before rendering & sanitizeChatHistory
        const chronological = fromDescQuery ? mapped.reverse() : mapped;
        return chronological.sort(
          (a: ChatMessage, b: ChatMessage) =>
            (Number(a.createdAt ?? a.timestamp ?? 0)) - (Number(b.createdAt ?? b.timestamp ?? 0))
        );
      };

      const q = query(
        collection(db, 'chat_sessions', sessionId, 'messages'),
        where('user_id', '==', currentUserId),
        orderBy('createdAt', 'desc'),
        limit(50)
      );

      let activeUnsub: () => void = () => {};
      let fallbackActive = false;

      activeUnsub = onSnapshot(
        q,
        (snapshot) => {
          onUpdate(mapMessagesChronological(snapshot, true));
        },
        (error: any) => {
          const isIndexError =
            error?.code === 'failed-precondition' ||
            String(error?.message || '').toLowerCase().includes('index');

          if (isIndexError && !fallbackActive) {
            fallbackActive = true;
            logger.log(
              'DB',
              `Composite index missing for "${path}". Falling back to unordered query + client sort.`,
              'warning'
            );
            const fallbackQ = query(
              collection(db, 'chat_sessions', sessionId, 'messages'),
              where('user_id', '==', currentUserId),
              limit(50)
            );
            const fallbackUnsub = onSnapshot(
              fallbackQ,
              (snap) => onUpdate(mapMessagesChronological(snap, false)),
              (fallbackErr) => handleFirestoreError(fallbackErr, OperationType.GET, path)
            );
            activeUnsub = fallbackUnsub;
            this.unsubscribers.set(subKey, () => activeUnsub());
            return;
          }

          handleFirestoreError(error, OperationType.GET, path);
        }
      );

      this.unsubscribers.set(subKey, () => activeUnsub());
      return () => activeUnsub();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
      return () => {};
    }
  }

  async saveMessage(sessionId: string, message: ChatMessage, syncCloud = true): Promise<void> {
    if (!this.userId || !sessionId || this.isLocalOnly() || !syncCloud) return;
    const msgId = String(message.id || crypto.randomUUID());
    const path = `chat_sessions/${sessionId}/messages/${msgId}`;
    try {
      const ts = typeof message.timestamp === 'number' ? message.timestamp : Date.now();
      const sanitizedQuoteContext = message.quoteContext?.text
        ? {
            text: String(message.quoteContext.text).slice(0, 1000),
            ...(message.quoteContext.messageId ? { messageId: String(message.quoteContext.messageId) } : {}),
            ...(message.quoteContext.sender ? { sender: message.quoteContext.sender } : {})
          }
        : undefined;
      const payload = sanitizeForFirestore({
        ...message,
        ...(sanitizedQuoteContext ? { quoteContext: sanitizedQuoteContext } : {}),
        id: msgId,
        timestamp: ts,
        createdAt: toUnixMs((message as any).createdAt) ?? ts,
        user_id: this.userId,
        userId: this.userId
      });
      if (!sanitizedQuoteContext) {
        delete payload.quoteContext;
      }
      const docRef = doc(db, 'chat_sessions', sessionId, 'messages', msgId);
      await setDoc(docRef, payload, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async updateMessageText(sessionId: string, msgId: string, newText: string, syncCloud = true): Promise<void> {
    if (!this.userId || !sessionId || !msgId || this.isLocalOnly() || !syncCloud) return;
    const path = `chat_sessions/${sessionId}/messages/${msgId}`;
    try {
      const docRef = doc(db, 'chat_sessions', sessionId, 'messages', msgId);
      await setDoc(
        docRef,
        sanitizeForFirestore({
          content: newText,
          user_id: this.userId,
          userId: this.userId
        }),
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async saveItem(storeName: string, item: any, syncCloud = true): Promise<void> {
    if (!this.userId || this.isLocalOnly() || !syncCloud) return;

    const itemId = String(item.id || crypto.randomUUID());
    const path = `${storeName}/${itemId}`;
    try {
      const docData = this.prepareDocument(storeName, { ...item, id: itemId });
      const docRef = doc(db, storeName, itemId);
      await setDoc(docRef, docData, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async deleteItem(storeName: string, id: string, syncCloud = true): Promise<void> {
    if (!this.userId || this.isLocalOnly() || !syncCloud) return;

    const path = `${storeName}/${String(id)}`;
    try {
      const docRef = doc(db, storeName, String(id));
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async saveAll(storeName: string, items: any[], syncCloud = true): Promise<void> {
    if (!this.userId || items.length === 0 || this.isLocalOnly() || !syncCloud) return;

    try {
      let batch = writeBatch(db);
      let opsInBatch = 0;

      for (const item of items) {
        const itemId = String(item.id || crypto.randomUUID());
        const docData = this.prepareDocument(storeName, { ...item, id: itemId });
        const docRef = doc(db, storeName, itemId);
        batch.set(docRef, docData, { merge: true });
        opsInBatch++;

        if (opsInBatch >= BATCH_CHUNK_LIMIT) {
          await batch.commit();
          batch = writeBatch(db);
          opsInBatch = 0;
        }
      }

      if (opsInBatch > 0) {
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, storeName);
    }
  }
}

export const dbService = new DBService();

