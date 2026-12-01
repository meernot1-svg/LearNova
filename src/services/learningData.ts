import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import { app, db, auth, OperationType, handleFirestoreError } from '../lib/firebase';
import type {
  SavedQuiz,
  QuizQuestionItem,
  CreateSavedQuizInput,
  UpdateSavedQuizInput,
  LabResult,
  LabSubject,
  CreateLabResultInput,
  UpdateLabResultInput,
  PlannerSubject,
  StudyPriority,
  ExamSchedule,
  CreateExamScheduleInput,
  UpdateExamScheduleInput,
  StudyChecklistItem,
  CreateStudyChecklistInput,
  UpdateStudyChecklistInput,
  MistakeSource,
  MistakeVaultItem,
  CreateMistakeVaultInput,
  UpdateMistakeVaultInput,
} from '../types';

const READ_TIMEOUT = 20000;
const WRITE_TIMEOUT = 20000;
const isBrowser = typeof window !== 'undefined';
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const PLAN_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_LAB_SUBJECTS: readonly LabSubject[] = [
  'chemistry',
  'physics',
  'biology',
  'computer',
  'math',
  'electrical',
];
const VALID_PLANNER_SUBJECTS: readonly PlannerSubject[] = [
  'chemistry',
  'physics',
  'biology',
  'computer',
  'math',
  'electrical',
  'general',
];
const VALID_PRIORITIES: readonly StudyPriority[] = ['high', 'medium', 'low'];
const VALID_MISTAKE_SOURCES: readonly MistakeSource[] = ['mcq', 'battle', 'grader', 'manual'];

export function initializeLearningFirestore(): {
  app: FirebaseApp;
  db: Firestore;
  auth: Auth;
} {
  return { app, db, auth };
}

export const learningFirebaseApp = app;
export const learningDb = db;
export const learningAuth = auth;

export async function verifyLearningFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(learningDb, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore connection offline. Please check your Firebase configuration.');
    }
    return false;
  }
}

function getLocalCache<T>(key: string): T[] {
  if (!isBrowser) return [];
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function setLocalCache<T>(key: string, items: T[]): void {
  if (!isBrowser) return;
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, 60)));
  } catch {
    // Ignore storage quota errors
  }
}

function isOfflineOrTimeoutError(error: unknown): boolean {
  if (isBrowser && !navigator.onLine) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('timed out') ||
    msg.includes('network') ||
    msg.includes('unavailable')
  );
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timerId: ReturnType<typeof setTimeout>;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error(`Firestore operation timed out (${timeoutMs}ms)`));
    }, timeoutMs);
  });

  return Promise.race([
    promise.then((res) => {
      clearTimeout(timerId);
      return res;
    }),
    timeoutPromise,
  ]);
}

function requireSignedInUid(): string {
  const uid = learningAuth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required. Please sign in to access saved learning data.');
  }
  return uid;
}

function generateRecordId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${randomPart}`.slice(0, 128);
}

function assertValidId(id: string, label: string): string {
  const cleaned = id.trim();
  if (!VALID_ID_REGEX.test(cleaned)) {
    throw new Error(`Invalid ${label} identifier.`);
  }
  return cleaned;
}

function sanitizeQuestions(items: QuizQuestionItem[]): QuizQuestionItem[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('At least one question is required to save a quiz.');
  }

  return items.slice(0, 100).map((item) => {
    const cleanOptions = Array.isArray(item.options)
      ? item.options.slice(0, 8).map((opt) => String(opt ?? '').trim().slice(0, 300))
      : [];

    const maxIdx = Math.max(0, cleanOptions.length - 1);
    const correctIndex = Math.min(maxIdx, Math.max(0, Math.round(Number(item.correctIndex) || 0)));

    const sanitized: QuizQuestionItem = {
      question: String(item.question ?? '').trim().slice(0, 500) || 'Untitled question',
      options: cleanOptions,
      correctIndex,
    };

    if (typeof item.selectedIndex === 'number' && Number.isFinite(item.selectedIndex)) {
      sanitized.selectedIndex = Math.min(maxIdx, Math.max(0, Math.round(item.selectedIndex)));
    }
    if (typeof item.explanation === 'string' && item.explanation.trim()) {
      sanitized.explanation = item.explanation.trim().slice(0, 600);
    }

    return sanitized;
  });
}

function getTimestampSeconds(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const sec = (value as { seconds?: unknown }).seconds;
    return typeof sec === 'number' ? sec : 0;
  }
  if (value instanceof Date) {
    return Math.floor(value.getTime() / 1000);
  }
  return 0;
}

export const learningDataService = {
  // =========================================================================
  // SAVED QUIZZES CRUD (/savedQuizzes/{quizId})
  // =========================================================================

  async createSavedQuiz(input: CreateSavedQuizInput): Promise<SavedQuiz> {
    const uid = requireSignedInUid();
    const quizId = generateRecordId('quiz');
    const path = `savedQuizzes/${quizId}`;

    const sanitizedQuestions = sanitizeQuestions(input.questions);
    const totalQuestions = Math.min(
      100,
      Math.max(1, Math.round(input.totalQuestions ?? sanitizedQuestions.length))
    );
    const score = Math.min(totalQuestions, Math.max(0, Math.round(Number(input.score) || 0)));
    const timeSpentSeconds = Math.min(
      86400,
      Math.max(0, Math.round(Number(input.timeSpentSeconds) || 0))
    );
    const title = String(input.title ?? '').trim().slice(0, 120) || 'Untitled Quiz';
    const subject = String(input.subject ?? 'general').trim().slice(0, 60) || 'general';
    const notes = String(input.notes ?? '').trim().slice(0, 1000);

    const payload = {
      id: quizId,
      userId: uid,
      title,
      subject,
      questions: sanitizedQuestions,
      score,
      totalQuestions,
      timeSpentSeconds,
      isExamMode: Boolean(input.isExamMode),
      notes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await withTimeout(setDoc(doc(learningDb, 'savedQuizzes', quizId), payload), WRITE_TIMEOUT);
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        ...payload,
        createdAt: { seconds: nowSec, nanoseconds: 0 },
        updatedAt: { seconds: nowSec, nanoseconds: 0 },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async getSavedQuizzes(userId?: string): Promise<SavedQuiz[]> {
    const targetUid = userId ? assertValidId(userId, 'user') : requireSignedInUid();
    const path = 'savedQuizzes';
    const cacheKey = `local_saved_quizzes_${targetUid}`;

    try {
      const q = query(collection(learningDb, 'savedQuizzes'), where('userId', '==', targetUid));
      const snap = await withTimeout(getDocs(q), READ_TIMEOUT);
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as SavedQuiz))
        .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
      setLocalCache(cacheKey, items);
      return items;
    } catch (error) {
      if (isOfflineOrTimeoutError(error)) {
        return getLocalCache<SavedQuiz>(cacheKey);
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async getSavedQuizById(quizId: string): Promise<SavedQuiz | null> {
    requireSignedInUid();
    const validId = assertValidId(quizId, 'quiz');
    const path = `savedQuizzes/${validId}`;

    try {
      const snap = await withTimeout(getDoc(doc(learningDb, 'savedQuizzes', validId)), READ_TIMEOUT);
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as SavedQuiz;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  },

  async updateSavedQuiz(quizId: string, updates: UpdateSavedQuizInput): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(quizId, 'quiz');
    const path = `savedQuizzes/${validId}`;
    const docRef = doc(learningDb, 'savedQuizzes', validId);

    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };

    if (typeof updates.title === 'string') {
      const cleanedTitle = updates.title.trim().slice(0, 120);
      if (!cleanedTitle) throw new Error('Quiz title cannot be empty.');
      patch.title = cleanedTitle;
    }
    if (typeof updates.subject === 'string') {
      const cleanedSubject = updates.subject.trim().slice(0, 60);
      if (!cleanedSubject) throw new Error('Quiz subject cannot be empty.');
      patch.subject = cleanedSubject;
    }
    if (typeof updates.notes === 'string') {
      patch.notes = updates.notes.trim().slice(0, 1000);
    }
    if (typeof updates.timeSpentSeconds === 'number' && Number.isFinite(updates.timeSpentSeconds)) {
      patch.timeSpentSeconds = Math.min(86400, Math.max(0, Math.round(updates.timeSpentSeconds)));
    }
    if (Array.isArray(updates.questions)) {
      patch.questions = sanitizeQuestions(updates.questions);
    }
    if (typeof updates.score === 'number' && Number.isFinite(updates.score)) {
      patch.score = Math.min(100, Math.max(0, Math.round(updates.score)));
    }

    try {
      await withTimeout(updateDoc(docRef, patch), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteSavedQuiz(quizId: string): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(quizId, 'quiz');
    const path = `savedQuizzes/${validId}`;

    try {
      await withTimeout(deleteDoc(doc(learningDb, 'savedQuizzes', validId)), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // =========================================================================
  // LAB RESULTS CRUD (/labResults/{resultId})
  // =========================================================================

  async createLabResult(input: CreateLabResultInput): Promise<LabResult> {
    const uid = requireSignedInUid();
    const resultId = generateRecordId('lab');
    const path = `labResults/${resultId}`;

    if (!VALID_LAB_SUBJECTS.includes(input.subject)) {
      throw new Error('Invalid lab subject selected.');
    }

    const experimentTitle =
      String(input.experimentTitle ?? '').trim().slice(0, 120) || 'Virtual Lab Observation';
    const outcome = String(input.outcome ?? '').trim().slice(0, 1000);
    if (!outcome) {
      throw new Error('Lab outcome is required.');
    }

    const payload = {
      id: resultId,
      userId: uid,
      experimentTitle,
      subject: input.subject,
      outcome,
      formula: String(input.formula ?? '').trim().slice(0, 200),
      measurements: String(input.measurements ?? '').trim().slice(0, 1000),
      notes: String(input.notes ?? '').trim().slice(0, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await withTimeout(setDoc(doc(learningDb, 'labResults', resultId), payload), WRITE_TIMEOUT);
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        ...payload,
        createdAt: { seconds: nowSec, nanoseconds: 0 },
        updatedAt: { seconds: nowSec, nanoseconds: 0 },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async getLabResults(userId?: string, subject?: LabSubject): Promise<LabResult[]> {
    const targetUid = userId ? assertValidId(userId, 'user') : requireSignedInUid();
    const path = 'labResults';
    const cacheKey = `local_lab_results_${targetUid}`;

    try {
      const q = query(collection(learningDb, 'labResults'), where('userId', '==', targetUid));
      const snap = await withTimeout(getDocs(q), READ_TIMEOUT);
      const allItems = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as LabResult))
        .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
      setLocalCache(cacheKey, allItems);
      return subject ? allItems.filter((item) => item.subject === subject) : allItems;
    } catch (error) {
      if (isOfflineOrTimeoutError(error)) {
        const cached = getLocalCache<LabResult>(cacheKey);
        return subject ? cached.filter((item) => item.subject === subject) : cached;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async getLabResultById(resultId: string): Promise<LabResult | null> {
    requireSignedInUid();
    const validId = assertValidId(resultId, 'lab result');
    const path = `labResults/${validId}`;

    try {
      const snap = await withTimeout(getDoc(doc(learningDb, 'labResults', validId)), READ_TIMEOUT);
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as LabResult;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  },

  async updateLabResult(resultId: string, updates: UpdateLabResultInput): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(resultId, 'lab result');
    const path = `labResults/${validId}`;
    const docRef = doc(learningDb, 'labResults', validId);

    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };

    if (typeof updates.experimentTitle === 'string') {
      const cleanedTitle = updates.experimentTitle.trim().slice(0, 120);
      if (!cleanedTitle) throw new Error('Experiment title cannot be empty.');
      patch.experimentTitle = cleanedTitle;
    }
    if (updates.subject !== undefined) {
      if (!VALID_LAB_SUBJECTS.includes(updates.subject)) {
        throw new Error('Invalid lab subject.');
      }
      patch.subject = updates.subject;
    }
    if (typeof updates.outcome === 'string') {
      const cleanedOutcome = updates.outcome.trim().slice(0, 1000);
      if (!cleanedOutcome) throw new Error('Lab outcome cannot be empty.');
      patch.outcome = cleanedOutcome;
    }
    if (typeof updates.formula === 'string') {
      patch.formula = updates.formula.trim().slice(0, 200);
    }
    if (typeof updates.measurements === 'string') {
      patch.measurements = updates.measurements.trim().slice(0, 1000);
    }
    if (typeof updates.notes === 'string') {
      patch.notes = updates.notes.trim().slice(0, 1000);
    }

    try {
      await withTimeout(updateDoc(docRef, patch), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteLabResult(resultId: string): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(resultId, 'lab result');
    const path = `labResults/${validId}`;

    try {
      await withTimeout(deleteDoc(doc(learningDb, 'labResults', validId)), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // =========================================================================
  // EXAM SCHEDULES CRUD (/examSchedules/{examId})
  // =========================================================================

  async getExamSchedules(userId?: string): Promise<ExamSchedule[]> {
    const targetUid = userId ? assertValidId(userId, 'user') : requireSignedInUid();
    const path = 'examSchedules';
    const cacheKey = `local_exam_schedules_${targetUid}`;

    try {
      const q = query(collection(learningDb, 'examSchedules'), where('userId', '==', targetUid));
      const snap = await withTimeout(getDocs(q), READ_TIMEOUT);
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as ExamSchedule))
        .sort((a, b) => getTimestampSeconds(a.examDate) - getTimestampSeconds(b.examDate));
      setLocalCache(cacheKey, items);
      return items;
    } catch (error) {
      if (isOfflineOrTimeoutError(error)) {
        return getLocalCache<ExamSchedule>(cacheKey);
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async createExamSchedule(input: CreateExamScheduleInput): Promise<ExamSchedule> {
    const uid = requireSignedInUid();
    const examId = generateRecordId('exam');
    const path = `examSchedules/${examId}`;
    const subject: PlannerSubject = VALID_PLANNER_SUBJECTS.includes(input.subject)
      ? input.subject
      : 'general';
    const title = String(input.title ?? '').trim().slice(0, 120);
    if (!title) {
      throw new Error('Exam title is required.');
    }
    const examDate = input.examDate instanceof Date ? input.examDate : new Date(input.examDate);
    if (Number.isNaN(examDate.getTime())) {
      throw new Error('Valid exam date is required.');
    }

    const payload = {
      id: examId,
      userId: uid,
      subject,
      title,
      examDate,
      notes: String(input.notes ?? '').trim().slice(0, 500),
      completed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await withTimeout(setDoc(doc(learningDb, 'examSchedules', examId), payload), WRITE_TIMEOUT);
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        ...payload,
        examDate: { seconds: Math.floor(examDate.getTime() / 1000), nanoseconds: 0 },
        createdAt: { seconds: nowSec, nanoseconds: 0 },
        updatedAt: { seconds: nowSec, nanoseconds: 0 },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async updateExamSchedule(examId: string, updates: UpdateExamScheduleInput): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(examId, 'exam schedule');
    const path = `examSchedules/${validId}`;
    const docRef = doc(learningDb, 'examSchedules', validId);

    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };

    if (updates.subject !== undefined) {
      patch.subject = VALID_PLANNER_SUBJECTS.includes(updates.subject) ? updates.subject : 'general';
    }
    if (typeof updates.title === 'string') {
      const cleanedTitle = updates.title.trim().slice(0, 120);
      if (!cleanedTitle) throw new Error('Exam title cannot be empty.');
      patch.title = cleanedTitle;
    }
    if (updates.examDate !== undefined) {
      const dt = updates.examDate instanceof Date ? updates.examDate : new Date(updates.examDate);
      if (Number.isNaN(dt.getTime())) throw new Error('Invalid exam date.');
      patch.examDate = dt;
    }
    if (typeof updates.notes === 'string') {
      patch.notes = updates.notes.trim().slice(0, 500);
    }
    if (typeof updates.completed === 'boolean') {
      patch.completed = updates.completed;
    }

    try {
      await withTimeout(updateDoc(docRef, patch), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteExamSchedule(examId: string): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(examId, 'exam schedule');
    const path = `examSchedules/${validId}`;

    try {
      await withTimeout(deleteDoc(doc(learningDb, 'examSchedules', validId)), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // =========================================================================
  // STUDY CHECKLIST ITEMS CRUD (/studyChecklistItems/{taskId})
  // =========================================================================

  async getStudyChecklistItems(userId?: string): Promise<StudyChecklistItem[]> {
    const targetUid = userId ? assertValidId(userId, 'user') : requireSignedInUid();
    const path = 'studyChecklistItems';
    const cacheKey = `local_study_checklist_${targetUid}`;

    try {
      const q = query(collection(learningDb, 'studyChecklistItems'), where('userId', '==', targetUid));
      const snap = await withTimeout(getDocs(q), READ_TIMEOUT);
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as StudyChecklistItem))
        .sort((a, b) => getTimestampSeconds(a.createdAt) - getTimestampSeconds(b.createdAt));
      setLocalCache(cacheKey, items);
      return items;
    } catch (error) {
      if (isOfflineOrTimeoutError(error)) {
        return getLocalCache<StudyChecklistItem>(cacheKey);
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async createStudyChecklistItem(input: CreateStudyChecklistInput): Promise<StudyChecklistItem> {
    const uid = requireSignedInUid();
    const taskId = generateRecordId('task');
    const path = `studyChecklistItems/${taskId}`;

    const planDate = String(input.planDate ?? '').trim();
    if (!PLAN_DATE_REGEX.test(planDate)) {
      throw new Error('Plan date must follow YYYY-MM-DD format.');
    }
    const title = String(input.title ?? '').trim().slice(0, 160);
    if (!title) {
      throw new Error('Checklist task title is required.');
    }
    const subject: PlannerSubject = VALID_PLANNER_SUBJECTS.includes(input.subject)
      ? input.subject
      : 'general';
    const rawDuration = Number(input.durationMinutes);
    const durationMinutes = Number.isFinite(rawDuration)
      ? Math.min(240, Math.max(5, Math.round(rawDuration)))
      : 25;
    const priority: StudyPriority =
      input.priority && VALID_PRIORITIES.includes(input.priority) ? input.priority : 'medium';

    const payload = {
      id: taskId,
      userId: uid,
      planDate,
      title,
      subject,
      durationMinutes,
      priority,
      focusReason: String(input.focusReason ?? '').trim().slice(0, 300),
      actionRoute: String(input.actionRoute ?? '').trim().slice(0, 120) || (subject === 'general' ? '/mcqs' : `/subject/${subject}?tab=tool`),
      completed: false,
      isAiSuggested: Boolean(input.isAiSuggested),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await withTimeout(setDoc(doc(learningDb, 'studyChecklistItems', taskId), payload), WRITE_TIMEOUT);
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        ...payload,
        createdAt: { seconds: nowSec, nanoseconds: 0 },
        updatedAt: { seconds: nowSec, nanoseconds: 0 },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async createStudyChecklistBatch(inputs: CreateStudyChecklistInput[]): Promise<StudyChecklistItem[]> {
    const created: StudyChecklistItem[] = [];
    for (const item of inputs.slice(0, 10)) {
      const saved = await this.createStudyChecklistItem(item);
      created.push(saved);
    }
    return created;
  },

  async updateStudyChecklistItem(taskId: string, updates: UpdateStudyChecklistInput): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(taskId, 'checklist task');
    const path = `studyChecklistItems/${validId}`;
    const docRef = doc(learningDb, 'studyChecklistItems', validId);

    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };

    if (typeof updates.planDate === 'string') {
      const cleanedDate = updates.planDate.trim();
      if (!PLAN_DATE_REGEX.test(cleanedDate)) throw new Error('Invalid plan date format.');
      patch.planDate = cleanedDate;
    }
    if (typeof updates.title === 'string') {
      const cleanedTitle = updates.title.trim().slice(0, 160);
      if (!cleanedTitle) throw new Error('Task title cannot be empty.');
      patch.title = cleanedTitle;
    }
    if (updates.subject !== undefined) {
      patch.subject = VALID_PLANNER_SUBJECTS.includes(updates.subject) ? updates.subject : 'general';
    }
    if (typeof updates.durationMinutes === 'number' && Number.isFinite(updates.durationMinutes)) {
      patch.durationMinutes = Math.min(240, Math.max(5, Math.round(updates.durationMinutes)));
    }
    if (updates.priority !== undefined) {
      patch.priority = VALID_PRIORITIES.includes(updates.priority) ? updates.priority : 'medium';
    }
    if (typeof updates.focusReason === 'string') {
      patch.focusReason = updates.focusReason.trim().slice(0, 300);
    }
    if (typeof updates.actionRoute === 'string') {
      patch.actionRoute = updates.actionRoute.trim().slice(0, 120);
    }
    if (typeof updates.completed === 'boolean') {
      patch.completed = updates.completed;
    }

    try {
      await withTimeout(updateDoc(docRef, patch), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteStudyChecklistItem(taskId: string): Promise<void> {
    requireSignedInUid();
    const validId = assertValidId(taskId, 'checklist task');
    const path = `studyChecklistItems/${validId}`;

    try {
      await withTimeout(deleteDoc(doc(learningDb, 'studyChecklistItems', validId)), WRITE_TIMEOUT);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // =========================================================================
  // MISTAKE VAULT & SPACED-REPETITION DECK (/mistakeVault/{mistakeId})
  // =========================================================================

  async getMistakeVaultItems(userId?: string): Promise<MistakeVaultItem[]> {
    const targetUid = userId ? assertValidId(userId, 'user') : requireSignedInUid();
    const path = 'mistakeVault';
    const cacheKey = `local_mistake_vault_${targetUid}`;

    try {
      const q = query(collection(learningDb, 'mistakeVault'), where('userId', '==', targetUid));
      const snap = await withTimeout(getDocs(q), READ_TIMEOUT);
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as MistakeVaultItem))
        .sort((a, b) => getTimestampSeconds(a.nextReviewAt) - getTimestampSeconds(b.nextReviewAt));
      setLocalCache(cacheKey, items);
      return items;
    } catch (error) {
      if (isOfflineOrTimeoutError(error)) {
        return getLocalCache<MistakeVaultItem>(cacheKey);
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async createMistakeVaultItem(input: CreateMistakeVaultInput): Promise<MistakeVaultItem> {
    const uid = requireSignedInUid();
    const mistakeId = generateRecordId('mistake');
    const path = `mistakeVault/${mistakeId}`;

    const subject = String(input.subject ?? 'general').trim().slice(0, 60) || 'general';
    const source: MistakeSource = VALID_MISTAKE_SOURCES.includes(input.source) ? input.source : 'manual';
    const question = String(input.question ?? '').trim().slice(0, 600);
    if (!question) {
      throw new Error('Question text is required to save a mistake.');
    }
    const correctAnswer = String(input.correctAnswer ?? '').trim().slice(0, 400);
    if (!correctAnswer) {
      throw new Error('Correct answer is required to save a mistake.');
    }
    const studentAnswer = String(input.studentAnswer ?? '').trim().slice(0, 400);
    const explanation = String(input.explanation ?? '').trim().slice(0, 800);
    const nextReviewDate = new Date(); // Due immediately for first review

    const payload = {
      id: mistakeId,
      userId: uid,
      subject,
      source,
      question,
      studentAnswer,
      correctAnswer,
      explanation,
      intervalDays: 1,
      repetitions: 0,
      mastered: false,
      nextReviewAt: nextReviewDate,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await withTimeout(setDoc(doc(learningDb, 'mistakeVault', mistakeId), payload), WRITE_TIMEOUT);
      const nowSec = Math.floor(Date.now() / 1000);
      const created: MistakeVaultItem = {
        ...payload,
        nextReviewAt: { seconds: Math.floor(nextReviewDate.getTime() / 1000), nanoseconds: 0 },
        createdAt: { seconds: nowSec, nanoseconds: 0 },
        updatedAt: { seconds: nowSec, nanoseconds: 0 },
      };
      const cacheKey = `local_mistake_vault_${uid}`;
      const existingCache = getLocalCache<MistakeVaultItem>(cacheKey);
      setLocalCache(cacheKey, [created, ...existingCache]);
      return created;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async batchSaveMistakesToVault(inputs: CreateMistakeVaultInput[]): Promise<MistakeVaultItem[]> {
    if (!Array.isArray(inputs) || inputs.length === 0) return [];
    const uid = requireSignedInUid();
    let existingQuestions = new Set<string>();
    try {
      const current = await this.getMistakeVaultItems(uid);
      existingQuestions = new Set(current.map((item) => item.question.trim().toLowerCase()));
    } catch {
      existingQuestions = new Set<string>();
    }

    const saved: MistakeVaultItem[] = [];
    for (const item of inputs.slice(0, 15)) {
      const normalizedQ = String(item.question ?? '').trim().toLowerCase();
      if (!normalizedQ || existingQuestions.has(normalizedQ)) continue;
      existingQuestions.add(normalizedQ);
      const created = await this.createMistakeVaultItem(item);
      saved.push(created);
    }
    return saved;
  },

  async updateMistakeVaultReview(mistakeId: string, updates: UpdateMistakeVaultInput): Promise<void> {
    const uid = requireSignedInUid();
    const validId = assertValidId(mistakeId, 'mistake');
    const path = `mistakeVault/${validId}`;
    const docRef = doc(learningDb, 'mistakeVault', validId);

    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };

    if (typeof updates.intervalDays === 'number' && Number.isFinite(updates.intervalDays)) {
      patch.intervalDays = Math.min(365, Math.max(0, Math.round(updates.intervalDays)));
    }
    if (typeof updates.repetitions === 'number' && Number.isFinite(updates.repetitions)) {
      patch.repetitions = Math.min(100, Math.max(0, Math.round(updates.repetitions)));
    }
    if (typeof updates.mastered === 'boolean') {
      patch.mastered = updates.mastered;
    }
    if (updates.nextReviewAt instanceof Date && !Number.isNaN(updates.nextReviewAt.getTime())) {
      patch.nextReviewAt = updates.nextReviewAt;
    }
    if (typeof updates.explanation === 'string') {
      patch.explanation = updates.explanation.trim().slice(0, 800);
    }

    try {
      await withTimeout(updateDoc(docRef, patch), WRITE_TIMEOUT);
      const cacheKey = `local_mistake_vault_${uid}`;
      const cached = getLocalCache<MistakeVaultItem>(cacheKey);
      if (cached.length > 0) {
        const nextCached = cached.map((item) =>
          item.id === validId
            ? {
                ...item,
                ...(typeof patch.intervalDays === 'number' ? { intervalDays: patch.intervalDays } : {}),
                ...(typeof patch.repetitions === 'number' ? { repetitions: patch.repetitions } : {}),
                ...(typeof patch.mastered === 'boolean' ? { mastered: patch.mastered } : {}),
                ...(typeof patch.explanation === 'string' ? { explanation: patch.explanation } : {}),
                ...(updates.nextReviewAt instanceof Date
                  ? { nextReviewAt: { seconds: Math.floor(updates.nextReviewAt.getTime() / 1000), nanoseconds: 0 } }
                  : {}),
              }
            : item
        );
        setLocalCache(cacheKey, nextCached);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteMistakeVaultItem(mistakeId: string): Promise<void> {
    const uid = requireSignedInUid();
    const validId = assertValidId(mistakeId, 'mistake');
    const path = `mistakeVault/${validId}`;

    try {
      await withTimeout(deleteDoc(doc(learningDb, 'mistakeVault', validId)), WRITE_TIMEOUT);
      const cacheKey = `local_mistake_vault_${uid}`;
      const cached = getLocalCache<MistakeVaultItem>(cacheKey);
      if (cached.length > 0) {
        setLocalCache(
          cacheKey,
          cached.filter((item) => item.id !== validId)
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },
};
