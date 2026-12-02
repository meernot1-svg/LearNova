import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format, differenceInCalendarDays, startOfDay } from 'date-fns';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  Loader2,
  Plus,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../hooks/useLanguage';
import { dbService } from '../services/db';
import { learningDataService } from '../services/learningData';
import { aiService } from '../services/ai';
import { buildLearningTwinSnapshot } from '../lib/learningAnalytics';
import { showToast } from '../lib/toastBus';
import { cn } from '../lib/utils';
import type {
  ExamSchedule,
  LabResult,
  LabSubject,
  PlannerSubject,
  Progress,
  SavedQuiz,
  StudyChecklistItem,
  StudyPriority,
} from '../types';

const SUBJECT_OPTIONS: Array<{ id: PlannerSubject; label: string; badgeClass: string }> = [
  { id: 'physics', label: 'Physics', badgeClass: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20' },
  { id: 'chemistry', label: 'Chemistry', badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' },
  { id: 'biology', label: 'Biology', badgeClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
  { id: 'math', label: 'Mathematics', badgeClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' },
  { id: 'computer', label: 'Computer Science', badgeClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20' },
  { id: 'electrical', label: 'Electrical Eng.', badgeClass: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20' },
  { id: 'general', label: 'General STEM', badgeClass: 'bg-muted text-muted-foreground border-border' },
];

const PRIORITY_STYLES: Record<StudyPriority, string> = {
  high: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25',
  medium: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25',
  low: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
};

function toDateObj(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const sec = (value as { seconds?: unknown }).seconds;
    if (typeof sec === 'number') {
      const d = new Date(sec * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function getSubjectMeta(subj: PlannerSubject) {
  return SUBJECT_OPTIONS.find((s) => s.id === subj) || SUBJECT_OPTIONS[6];
}

function getTodayIso(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function formatCountdown(daysUntil: number, completed: boolean): { text: string; toneClass: string } {
  if (completed) {
    return { text: 'Completed', toneClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' };
  }
  if (daysUntil < 0) {
    return { text: `${Math.abs(daysUntil)}d ago`, toneClass: 'bg-muted text-muted-foreground border-border' };
  }
  if (daysUntil === 0) {
    return { text: 'Today', toneClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' };
  }
  if (daysUntil === 1) {
    return { text: 'Tomorrow', toneClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' };
  }
  if (daysUntil <= 5) {
    return { text: `In ${daysUntil} days`, toneClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' };
  }
  return { text: `In ${daysUntil} days`, toneClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20' };
}

export default function StudyPlanner({ embedded = false }: { embedded?: boolean }) {
  const { user } = useAuth();
  const { language } = useLanguage();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [exams, setExams] = useState<ExamSchedule[]>([]);
  const [checklist, setChecklist] = useState<StudyChecklistItem[]>([]);
  const [savedQuizzes, setSavedQuizzes] = useState<SavedQuiz[]>([]);
  const [labResults, setLabResults] = useState<LabResult[]>([]);
  const [progress, setProgress] = useState<Progress[]>([]);

  const [manualFocusSubjects, setManualFocusSubjects] = useState<LabSubject[]>([]);
  const [selectedPlanDate, setSelectedPlanDate] = useState<string>(getTodayIso);
  const [dailyBudgetMinutes, setDailyBudgetMinutes] = useState<number>(90);
  const [aiStrategySummary, setAiStrategySummary] = useState<string | null>(null);
  const [generatingAiPlan, setGeneratingAiPlan] = useState(false);

  const [showExamModal, setShowExamModal] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamSchedule | null>(null);
  const [examSubject, setExamSubject] = useState<PlannerSubject>('physics');
  const [examTitle, setExamTitle] = useState('');
  const [examDateStr, setExamDateStr] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return format(d, 'yyyy-MM-dd');
  });
  const [examNotes, setExamNotes] = useState('');
  const [savingExam, setSavingExam] = useState(false);
  const [examFormError, setExamFormError] = useState<string | null>(null);

  const [customTaskTitle, setCustomTaskTitle] = useState('');
  const [customTaskSubject, setCustomTaskSubject] = useState<PlannerSubject>('physics');
  const [customTaskMinutes, setCustomTaskMinutes] = useState<number>(25);
  const [addingCustomTask, setAddingCustomTask] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    try {
      const raw = localStorage.getItem(`study_planner_focus_${user.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setManualFocusSubjects(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, [user]);

  const toggleManualFocus = (subj: LabSubject) => {
    const next = manualFocusSubjects.includes(subj)
      ? manualFocusSubjects.filter((s) => s !== subj)
      : [...manualFocusSubjects, subj];
    setManualFocusSubjects(next);
    if (user) {
      try {
        localStorage.setItem(`study_planner_focus_${user.uid}`, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
    }
  };

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    setLoadError(null);

    Promise.all([
      learningDataService.getExamSchedules(user.uid),
      learningDataService.getStudyChecklistItems(user.uid),
      learningDataService.getSavedQuizzes(user.uid).catch(() => []),
      learningDataService.getLabResults(user.uid).catch(() => []),
      dbService.getStudentProgress(user.uid).catch(() => []),
    ])
      .then(([examRows, taskRows, quizRows, labRows, progressRows]) => {
        if (!active) return;
        setExams(examRows);
        setChecklist(taskRows);
        setSavedQuizzes(quizRows);
        setLabResults(labRows);
        setProgress(progressRows);
      })
      .catch((err: any) => {
        if (!active) return;
        console.error('Study Planner load error:', err);
        setLoadError('Could not load your saved study planner data. Please refresh or check your connection.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user]);

  const twinSnapshot = useMemo(
    () => buildLearningTwinSnapshot(savedQuizzes, labResults, progress),
    [savedQuizzes, labResults, progress]
  );

  const rankedWeakSubjects = useMemo(() => {
    return [...twinSnapshot.nodes]
      .sort((a, b) => {
        const aManual = manualFocusSubjects.includes(a.subject as LabSubject) ? -25 : 0;
        const bManual = manualFocusSubjects.includes(b.subject as LabSubject) ? -25 : 0;
        return a.masteryScore + aManual - (b.masteryScore + bManual);
      })
      .slice(0, 3);
  }, [twinSnapshot.nodes, manualFocusSubjects]);

  const sortedExams = useMemo(() => {
    const today = startOfDay(new Date());
    return [...exams]
      .map((exam) => {
        const dt = toDateObj(exam.examDate) || today;
        const daysUntil = differenceInCalendarDays(startOfDay(dt), today);
        return { exam, dateObj: dt, daysUntil };
      })
      .sort((a, b) => {
        if (a.exam.completed !== b.exam.completed) return a.exam.completed ? 1 : -1;
        return a.daysUntil - b.daysUntil;
      });
  }, [exams]);

  const nextUpcomingExam = useMemo(
    () => sortedExams.find((item) => !item.exam.completed && item.daysUntil >= 0) || null,
    [sortedExams]
  );

  const dayChecklist = useMemo(
    () => checklist.filter((task) => task.planDate === selectedPlanDate),
    [checklist, selectedPlanDate]
  );

  const checklistStats = useMemo(() => {
    const total = dayChecklist.length;
    const completed = dayChecklist.filter((t) => t.completed).length;
    const remainingMinutes = dayChecklist
      .filter((t) => !t.completed)
      .reduce((sum, t) => sum + (t.durationMinutes || 0), 0);
    const totalMinutes = dayChecklist.reduce((sum, t) => sum + (t.durationMinutes || 0), 0);
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, remainingMinutes, totalMinutes, pct };
  }, [dayChecklist]);

  const openNewExamModal = () => {
    setEditingExam(null);
    setExamSubject((rankedWeakSubjects[0]?.subject as PlannerSubject) || 'physics');
    setExamTitle('');
    const d = new Date();
    d.setDate(d.getDate() + 7);
    setExamDateStr(format(d, 'yyyy-MM-dd'));
    setExamNotes('');
    setExamFormError(null);
    setShowExamModal(true);
  };

  const openEditExamModal = (exam: ExamSchedule) => {
    const dt = toDateObj(exam.examDate) || new Date();
    setEditingExam(exam);
    setExamSubject(exam.subject);
    setExamTitle(exam.title);
    setExamDateStr(format(dt, 'yyyy-MM-dd'));
    setExamNotes(exam.notes || '');
    setExamFormError(null);
    setShowExamModal(true);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTitle = examTitle.trim();
    if (!cleanedTitle || !examDateStr) {
      setExamFormError('Exam title and date are required.');
      return;
    }

    const parsedDate = new Date(`${examDateStr}T09:00:00`);
    if (Number.isNaN(parsedDate.getTime())) {
      setExamFormError('Please select a valid exam date.');
      return;
    }

    setSavingExam(true);
    setExamFormError(null);

    try {
      if (editingExam) {
        await learningDataService.updateExamSchedule(editingExam.id, {
          subject: examSubject,
          title: cleanedTitle,
          examDate: parsedDate,
          notes: examNotes.trim(),
        });
        setExams((prev) =>
          prev.map((item) =>
            item.id === editingExam.id
              ? {
                  ...item,
                  subject: examSubject,
                  title: cleanedTitle,
                  examDate: { seconds: Math.floor(parsedDate.getTime() / 1000), nanoseconds: 0 },
                  notes: examNotes.trim(),
                }
              : item
          )
        );
        showToast({ variant: 'success', title: 'Exam Updated', message: `"${cleanedTitle}" saved to your schedule.` });
      } else {
        const created = await learningDataService.createExamSchedule({
          subject: examSubject,
          title: cleanedTitle,
          examDate: parsedDate,
          notes: examNotes.trim(),
        });
        setExams((prev) => [...prev, created]);
        showToast({ variant: 'success', title: 'Exam Scheduled', message: `"${cleanedTitle}" added to your calendar.` });
      }
      setShowExamModal(false);
    } catch (err: any) {
      setExamFormError(err?.message || 'Could not save exam schedule.');
    } finally {
      setSavingExam(false);
    }
  };

  const handleToggleExamCompleted = async (exam: ExamSchedule) => {
    const nextVal = !exam.completed;
    setExams((prev) => prev.map((item) => (item.id === exam.id ? { ...item, completed: nextVal } : item)));
    try {
      await learningDataService.updateExamSchedule(exam.id, { completed: nextVal });
    } catch (err: any) {
      setExams((prev) => prev.map((item) => (item.id === exam.id ? { ...item, completed: !nextVal } : item)));
      showToast({ variant: 'error', title: 'Update Failed', message: err?.message || 'Could not update exam status.' });
    }
  };

  const handleDeleteExam = async (examId: string) => {
    const snapshot = exams;
    setExams((prev) => prev.filter((item) => item.id !== examId));
    try {
      await learningDataService.deleteExamSchedule(examId);
    } catch (err: any) {
      setExams(snapshot);
      showToast({ variant: 'error', title: 'Delete Failed', message: err?.message || 'Could not delete exam.' });
    }
  };

  const handleGenerateAiChecklist = async () => {
    if (generatingAiPlan) return;
    setGeneratingAiPlan(true);

    try {
      const upcomingPayload = sortedExams
        .filter((e) => !e.exam.completed && e.daysUntil >= -1)
        .slice(0, 10)
        .map((e) => ({
          subject: e.exam.subject,
          title: e.exam.title,
          examDate: format(e.dateObj, 'yyyy-MM-dd'),
          daysUntil: e.daysUntil,
          notes: e.exam.notes,
        }));

      const weakPayload = rankedWeakSubjects.map((node) => ({
        subject: String(node.subject),
        label: node.label,
        masteryScore: node.masteryScore,
        quizAverage: node.quizAverage,
        labsCompleted: node.labsCompleted,
        weakTopics:
          manualFocusSubjects.includes(node.subject as LabSubject) && !node.weakTopics.includes('Student flagged weak area')
            ? ['Student flagged weak area', ...node.weakTopics]
            : node.weakTopics,
      }));

      const strongPayload = twinSnapshot.nodes
        .filter((n) => !weakPayload.some((w) => w.subject === String(n.subject)))
        .map((n) => ({
          subject: String(n.subject),
          label: n.label,
          masteryScore: n.masteryScore,
        }));

      const plan = await aiService.generateStudyPlan({
        exams: upcomingPayload,
        weakSubjects: weakPayload,
        strongSubjects: strongPayload,
        dailyStudyMinutes: dailyBudgetMinutes,
        language,
      });

      const createdTasks = await learningDataService.createStudyChecklistBatch(
        plan.checklist.map((item) => ({
          planDate: selectedPlanDate,
          title: item.title,
          subject: (SUBJECT_OPTIONS.some((s) => s.id === item.subject) ? item.subject : 'general') as PlannerSubject,
          durationMinutes: item.durationMinutes,
          priority: item.priority,
          focusReason: item.focusReason,
          actionRoute: item.actionRoute,
          isAiSuggested: true,
        }))
      );

      setAiStrategySummary(plan.summary);
      setChecklist((prev) => [...prev, ...createdTasks]);
      showToast({
        variant: 'success',
        title: 'Study Checklist Ready',
        message: `Added ${createdTasks.length} AI-prioritized tasks for ${selectedPlanDate === getTodayIso() ? 'today' : selectedPlanDate}.`,
      });
    } catch (err: any) {
      console.error('AI Study Plan error:', err);
    } finally {
      setGeneratingAiPlan(false);
    }
  };

  const handleAddCustomTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customTaskTitle.trim();
    if (!cleaned || addingCustomTask) return;

    setAddingCustomTask(true);
    try {
      const created = await learningDataService.createStudyChecklistItem({
        planDate: selectedPlanDate,
        title: cleaned,
        subject: customTaskSubject,
        durationMinutes: customTaskMinutes,
        priority: 'medium',
        focusReason: 'Custom study task added to your daily plan',
        actionRoute: customTaskSubject === 'general' ? '/mcqs' : `/subject/${customTaskSubject}?tab=tool`,
        isAiSuggested: false,
      });
      setChecklist((prev) => [...prev, created]);
      setCustomTaskTitle('');
    } catch (err: any) {
      showToast({ variant: 'error', title: 'Could Not Add Task', message: err?.message || 'Failed to save task.' });
    } finally {
      setAddingCustomTask(false);
    }
  };

  const handleToggleChecklistItem = async (item: StudyChecklistItem) => {
    const nextVal = !item.completed;
    setChecklist((prev) => prev.map((t) => (t.id === item.id ? { ...t, completed: nextVal } : t)));
    try {
      await learningDataService.updateStudyChecklistItem(item.id, { completed: nextVal });
    } catch (err: any) {
      setChecklist((prev) => prev.map((t) => (t.id === item.id ? { ...t, completed: !nextVal } : t)));
      showToast({ variant: 'error', title: 'Update Failed', message: err?.message || 'Could not update checklist item.' });
    }
  };

  const handleDeleteChecklistItem = async (taskId: string) => {
    const snapshot = checklist;
    setChecklist((prev) => prev.filter((t) => t.id !== taskId));
    try {
      await learningDataService.deleteStudyChecklistItem(taskId);
    } catch (err: any) {
      setChecklist(snapshot);
      showToast({ variant: 'error', title: 'Delete Failed', message: err?.message || 'Could not delete task.' });
    }
  };

  return (
    <div
      id="dashboard-study-planner"
      className={cn(
        embedded
          ? 'bg-card/40 border border-border rounded-3xl p-5 sm:p-7 space-y-6'
          : 'max-w-7xl mx-auto space-y-8 pb-16'
      )}
    >
      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <CalendarDays size={20} />
            </div>
            {embedded ? (
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                Study Planner &amp; Exam Schedule
              </h2>
            ) : (
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Study Planner
              </h1>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Schedule upcoming exam dates and generate AI-prioritized daily study checklists tailored to your weak subjects.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={openNewExamModal}
            className="px-4 py-2.5 rounded-xl bg-card border border-border text-sm font-semibold text-foreground hover:bg-muted transition-colors flex items-center gap-2 cursor-pointer"
          >
            <Plus size={16} />
            <span>Add Exam Date</span>
          </button>
          <button
            type="button"
            onClick={() => void handleGenerateAiChecklist()}
            disabled={generatingAiPlan || loading}
            className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity flex items-center gap-2 shadow-lg shadow-primary/20 disabled:opacity-50 cursor-pointer"
          >
            {generatingAiPlan ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            <span>{generatingAiPlan ? 'Planning Checklist...' : 'Generate AI Checklist'}</span>
          </button>
        </div>
      </header>

      {loadError && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Top Overview Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Next Exam Countdown */}
        <div className="bg-card border border-border rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Next Scheduled Exam</span>
            <CalendarDays size={16} className="text-primary" />
          </div>
          {nextUpcomingExam ? (
            <>
              <p className="text-lg font-bold text-foreground truncate">{nextUpcomingExam.exam.title}</p>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  {getSubjectMeta(nextUpcomingExam.exam.subject).label} · {format(nextUpcomingExam.dateObj, 'MMM d, yyyy')}
                </span>
                <span
                  className={cn(
                    'px-2 py-0.5 rounded-md border font-bold tabular-nums',
                    formatCountdown(nextUpcomingExam.daysUntil, false).toneClass
                  )}
                >
                  {formatCountdown(nextUpcomingExam.daysUntil, false).text}
                </span>
              </div>
            </>
          ) : (
            <>
              <p className="text-lg font-bold text-foreground">No upcoming exams</p>
              <p className="text-xs text-muted-foreground">
                Add your next test or board exam date to tune daily priorities.
              </p>
            </>
          )}
        </div>

        {/* Weak Subjects Focus */}
        <div className="bg-card border border-border rounded-2xl p-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Detected Weak Subjects</span>
            <Target size={16} className="text-amber-500" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {rankedWeakSubjects.map((node) => (
              <span
                key={String(node.subject)}
                className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-bold tabular-nums"
              >
                {node.label} ({node.masteryScore}%)
              </span>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Calculated from your quiz scores &amp; lab completions. Toggle focus subjects below anytime.
          </p>
        </div>

        {/* Daily Checklist Progress */}
        <div className="bg-card border border-border rounded-2xl p-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Checklist Progress ({selectedPlanDate === getTodayIso() ? 'Today' : selectedPlanDate})</span>
            <CheckCircle2 size={16} className="text-emerald-500" />
          </div>
          <div className="flex items-baseline justify-between">
            <p className="text-2xl font-bold text-foreground tabular-nums">
              {checklistStats.completed} / {checklistStats.total} tasks
            </p>
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              {checklistStats.remainingMinutes} min left
            </span>
          </div>
          <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${checklistStats.pct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Main Two-Column Planner Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Exam Dates & Weak Subject Controls */}
        <section className="lg:col-span-5 space-y-6">
          {/* Upcoming Exam Dates Card */}
          <div className="bg-card border border-border rounded-3xl p-6 space-y-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-foreground">Upcoming Exam Dates</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  AI schedules extra revision as exam dates get closer
                </p>
              </div>
              <button
                type="button"
                onClick={openNewExamModal}
                className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Plus size={14} />
                <span>Add</span>
              </button>
            </div>

            {loading ? (
              <div className="py-10 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                <Loader2 size={22} className="animate-spin text-primary" />
                <span>Loading your exam schedule...</span>
              </div>
            ) : sortedExams.length === 0 ? (
              <div className="py-10 px-4 text-center border border-dashed border-border rounded-2xl space-y-3">
                <CalendarDays size={28} className="mx-auto text-muted-foreground opacity-60" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">No exam dates scheduled yet</p>
                  <p className="text-xs text-muted-foreground">
                    Add upcoming tests, midterms, or finals so your daily checklist prioritizes what matters most.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openNewExamModal}
                  className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
                >
                  Schedule First Exam
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {sortedExams.map(({ exam, dateObj, daysUntil }) => {
                  const subjMeta = getSubjectMeta(exam.subject);
                  const countdown = formatCountdown(daysUntil, exam.completed);
                  return (
                    <div
                      key={exam.id}
                      className={cn(
                        'p-4 rounded-2xl border transition-all space-y-2.5',
                        exam.completed
                          ? 'bg-muted/30 border-border/70 opacity-70'
                          : 'bg-muted/20 border-border hover:border-primary/40'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleExamCompleted(exam)}
                            aria-label={exam.completed ? 'Mark exam active' : 'Mark exam completed'}
                            className="mt-0.5 text-muted-foreground hover:text-primary transition-colors shrink-0 cursor-pointer"
                          >
                            {exam.completed ? (
                              <CheckCircle2 size={18} className="text-emerald-500" />
                            ) : (
                              <Circle size={18} />
                            )}
                          </button>
                          <div className="min-w-0">
                            <p className={cn('text-sm font-bold text-foreground truncate', exam.completed && 'line-through')}>
                              {exam.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <span className={cn('px-2 py-0.5 rounded-md border text-[11px] font-semibold', subjMeta.badgeClass)}>
                                {subjMeta.label}
                              </span>
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {format(dateObj, 'EEE, MMM d, yyyy')}
                              </span>
                            </div>
                          </div>
                        </div>

                        <span className={cn('px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 tabular-nums', countdown.toneClass)}>
                          {countdown.text}
                        </span>
                      </div>

                      {exam.notes && (
                        <p className="text-xs text-muted-foreground pl-7 leading-relaxed">{exam.notes}</p>
                      )}

                      <div className="flex items-center justify-end gap-1.5 pl-7">
                        <button
                          type="button"
                          onClick={() => openEditExamModal(exam)}
                          className="px-2.5 py-1 rounded-lg bg-background border border-border text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 size={12} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteExam(exam.id)}
                          aria-label={`Delete exam ${exam.title}`}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Weak Subject Priority Tuning Card */}
          <div className="bg-card border border-border rounded-3xl p-6 space-y-4 shadow-sm">
            <div>
              <h2 className="text-base font-bold text-foreground">Subject Mastery &amp; Extra Focus</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Click any subject to flag or unflag it as a personal weak area for your next AI checklist.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {twinSnapshot.nodes.map((node) => {
                const subjKey = node.subject as LabSubject;
                const flagged = manualFocusSubjects.includes(subjKey);
                return (
                  <button
                    key={String(node.subject)}
                    type="button"
                    onClick={() => toggleManualFocus(subjKey)}
                    className={cn(
                      'p-3 rounded-2xl border text-left transition-all cursor-pointer space-y-1.5',
                      flagged
                        ? 'bg-amber-500/10 border-amber-500/40'
                        : 'bg-muted/25 border-border hover:border-primary/40'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground truncate">{node.label}</span>
                      <span className="text-xs font-bold tabular-nums text-muted-foreground">
                        {node.masteryScore}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground">
                        {node.quizzesCount} quizzes · {node.labsCompleted} labs
                      </span>
                      <span className={cn('font-bold', flagged ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')}>
                        {flagged ? 'Extra Focus' : node.status}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right Column: AI Daily Study Checklist */}
        <section className="lg:col-span-7 bg-card border border-border rounded-3xl p-6 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground">Daily Study Checklist</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                AI builds focused study blocks from your exam timeline and weak subjects
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={selectedPlanDate}
                onChange={(e) => setSelectedPlanDate(e.target.value || getTodayIso())}
                aria-label="Checklist plan date"
                className="px-3 py-1.5 rounded-xl bg-muted border border-border text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <select
                value={dailyBudgetMinutes}
                onChange={(e) => setDailyBudgetMinutes(Number(e.target.value))}
                aria-label="Daily study minutes budget"
                className="px-3 py-1.5 rounded-xl bg-muted border border-border text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value={45}>45 min / day</option>
                <option value={90}>90 min / day</option>
                <option value={120}>2 hrs / day</option>
                <option value={180}>3 hrs / day</option>
              </select>
            </div>
          </div>

          {aiStrategySummary && (
            <div className="p-4 rounded-2xl bg-primary/10 border border-primary/25 flex items-start gap-3">
              <Sparkles size={18} className="text-primary shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">AI Study Strategy</p>
                <p className="text-sm text-foreground leading-relaxed">{aiStrategySummary}</p>
              </div>
            </div>
          )}

          {/* Checklist Items */}
          {loading ? (
            <div className="py-12 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
              <Loader2 size={24} className="animate-spin text-primary" />
              <span>Loading daily study checklist...</span>
            </div>
          ) : dayChecklist.length === 0 ? (
            <div className="py-12 px-6 text-center border border-dashed border-border rounded-2xl space-y-4">
              <BookOpen size={30} className="mx-auto text-muted-foreground opacity-60" />
              <div className="space-y-1 max-w-md mx-auto">
                <p className="text-base font-bold text-foreground">
                  No tasks planned for {selectedPlanDate === getTodayIso() ? 'today' : selectedPlanDate}
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Click &ldquo;Generate AI Checklist&rdquo; to automatically create a study plan focused on your upcoming exams and weakest subjects, or add a custom task below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateAiChecklist()}
                disabled={generatingAiPlan}
                className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
              >
                {generatingAiPlan ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                <span>{generatingAiPlan ? 'Generating...' : 'Generate AI Daily Checklist'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {dayChecklist.map((task) => {
                const subjMeta = getSubjectMeta(task.subject);
                return (
                  <div
                    key={task.id}
                    className={cn(
                      'p-4 rounded-2xl border transition-all flex items-start justify-between gap-3',
                      task.completed
                        ? 'bg-muted/25 border-border/60 opacity-70'
                        : 'bg-background/60 border-border hover:border-primary/40'
                    )}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleChecklistItem(task)}
                        aria-label={task.completed ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`}
                        className="mt-0.5 text-muted-foreground hover:text-primary transition-colors shrink-0 cursor-pointer"
                      >
                        {task.completed ? (
                          <CheckCircle2 size={20} className="text-emerald-500" />
                        ) : (
                          <Circle size={20} />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={cn('text-sm font-bold text-foreground', task.completed && 'line-through text-muted-foreground')}>
                            {task.title}
                          </p>
                          {task.isAiSuggested && (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                              AI
                            </span>
                          )}
                        </div>

                        {task.focusReason && (
                          <p className="text-xs text-muted-foreground leading-relaxed">{task.focusReason}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <span className={cn('px-2 py-0.5 rounded-md border text-[11px] font-semibold', subjMeta.badgeClass)}>
                            {subjMeta.label}
                          </span>
                          <span className={cn('px-2 py-0.5 rounded-md border text-[11px] font-semibold capitalize', PRIORITY_STYLES[task.priority])}>
                            {task.priority} priority
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground tabular-nums">
                            <Clock size={12} />
                            {task.durationMinutes} min
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {task.actionRoute && (
                        <button
                          type="button"
                          onClick={() => navigate(task.actionRoute)}
                          className="px-2.5 py-1.5 rounded-xl bg-muted hover:bg-primary hover:text-primary-foreground text-xs font-bold transition-colors inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Start</span>
                          <ArrowRight size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteChecklistItem(task.id)}
                        aria-label={`Delete task ${task.title}`}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Add Custom Study Task Bar */}
          <form onSubmit={handleAddCustomTask} className="pt-4 border-t border-border space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Add Custom Checklist Task
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={customTaskTitle}
                onChange={(e) => setCustomTaskTitle(e.target.value)}
                maxLength={160}
                placeholder="e.g. Solve 15 Ohm's Law numericals"
                className="sm:col-span-6 px-3.5 py-2.5 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <select
                value={customTaskSubject}
                onChange={(e) => setCustomTaskSubject(e.target.value as PlannerSubject)}
                aria-label="Custom task subject"
                className="sm:col-span-3 px-3 py-2.5 rounded-xl bg-muted border border-border text-xs font-semibold text-foreground focus:outline-none"
              >
                {SUBJECT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                value={customTaskMinutes}
                onChange={(e) => setCustomTaskMinutes(Number(e.target.value))}
                aria-label="Custom task duration"
                className="sm:col-span-3 px-3 py-2.5 rounded-xl bg-muted border border-border text-xs font-semibold text-foreground focus:outline-none"
              >
                <option value={15}>15 min</option>
                <option value={25}>25 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!customTaskTitle.trim() || addingCustomTask}
                className="px-4 py-2 rounded-xl bg-card border border-border hover:border-primary text-xs font-bold text-foreground transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {addingCustomTask ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                <span>Add Task</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Add / Edit Exam Modal */}
      {showExamModal && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center bg-background/80 backdrop-blur-md p-4">
          <div className="max-w-md w-full bg-card border border-border p-6 rounded-3xl shadow-2xl relative space-y-5">
            <button
              type="button"
              onClick={() => setShowExamModal(false)}
              aria-label="Close exam schedule dialog"
              className="absolute top-5 right-5 p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>

            <div>
              <h3 className="text-lg font-bold tracking-tight text-foreground">
                {editingExam ? 'Edit Exam Date' : 'Schedule Upcoming Exam'}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Used to prioritize your daily AI study checklist
              </p>
            </div>

            {examFormError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-semibold">
                {examFormError}
              </div>
            )}

            <form onSubmit={handleSaveExam} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Subject</label>
                <select
                  value={examSubject}
                  onChange={(e) => setExamSubject(e.target.value as PlannerSubject)}
                  className="w-full px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  {SUBJECT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Exam Title</label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. Physics Midterm — Optics & Waves"
                  className="w-full px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Exam Date</label>
                <input
                  type="date"
                  value={examDateStr}
                  onChange={(e) => setExamDateStr(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Syllabus Topics / Notes (Optional)</label>
                <textarea
                  value={examNotes}
                  onChange={(e) => setExamNotes(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="e.g. Chapters 4–6, convex lenses, Ohm's law derivations"
                  className="w-full px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingExam}
                className="w-full py-3 bg-primary text-primary-foreground rounded-xl text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
              >
                {savingExam ? 'Saving Exam...' : editingExam ? 'Save Changes' : 'Schedule Exam'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
