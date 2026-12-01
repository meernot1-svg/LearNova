import React, { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { learningDataService } from '../services/learningData';
import { showToast } from '../lib/toastBus';
import type { MistakeSource, MistakeVaultItem } from '../types';

function toDate(value: unknown): Date {
  if (!value) return new Date(0);
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const sec = (value as { seconds?: unknown }).seconds;
    if (typeof sec === 'number') return new Date(sec * 1000);
  }
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}

function isDueNow(item: MistakeVaultItem): boolean {
  if (item.mastered) return false;
  const due = toDate(item.nextReviewAt);
  return due.getTime() <= Date.now() + 60_000;
}

function formatDueStatus(item: MistakeVaultItem): string {
  if (item.mastered) return 'Mastered';
  const due = toDate(item.nextReviewAt);
  const diffMs = due.getTime() - Date.now();
  if (diffMs <= 60_000) return 'Due Now';
  const days = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  return `In ${days}d`;
}

const SOURCE_LABELS: Record<MistakeSource, string> = {
  mcq: 'MCQ Practice',
  battle: '1v1 Battle',
  grader: 'Paper Grader',
  manual: 'Manual Note',
};

const SUBJECT_CHOICES = [
  'general',
  'physics',
  'chemistry',
  'biology',
  'math',
  'computer',
  'electrical',
];

export default function MistakeVault() {
  const { user } = useAuth();
  const [items, setItems] = useState<MistakeVaultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<'due' | 'all' | 'mastered'>('due');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');

  // Flashcard revision state
  const [reviewIdx, setReviewIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Manual entry modal/form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newSubject, setNewSubject] = useState('physics');
  const [newQuestion, setNewQuestion] = useState('');
  const [newStudentAns, setNewStudentAns] = useState('');
  const [newCorrectAns, setNewCorrectAns] = useState('');
  const [newExplanation, setNewExplanation] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  const loadVault = async () => {
    if (!user?.uid) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await learningDataService.getMistakeVaultItems(user.uid);
      setItems(list);
    } catch (err: any) {
      showToast({
        variant: 'error',
        title: 'Could Not Load Vault',
        message: err?.message || 'Unable to load mistake vault items.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadVault();
  }, [user?.uid]);

  const stats = useMemo(() => {
    const dueCount = items.filter(isDueNow).length;
    const masteredCount = items.filter((i) => i.mastered).length;
    return { total: items.length, dueCount, masteredCount };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (subjectFilter !== 'all' && item.subject.toLowerCase() !== subjectFilter.toLowerCase()) {
        return false;
      }
      if (filterTab === 'due') return isDueNow(item);
      if (filterTab === 'mastered') return item.mastered;
      return true;
    });
  }, [items, filterTab, subjectFilter]);

  const dueQueue = useMemo(() => items.filter(isDueNow), [items]);
  const activeReviewCard = dueQueue[reviewIdx] || dueQueue[0] || null;

  useEffect(() => {
    if (reviewIdx >= dueQueue.length && dueQueue.length > 0) {
      setReviewIdx(0);
    }
    setRevealed(false);
  }, [dueQueue.length]);

  const handleScheduleReview = async (
    item: MistakeVaultItem,
    rating: 'again' | 'good' | 'easy' | 'mastered'
  ) => {
    if (updatingId) return;
    setUpdatingId(item.id);
    const now = Date.now();
    let nextInterval = 1;
    let nextReps = item.repetitions + 1;
    let mastered = false;

    if (rating === 'again') {
      nextInterval = 1;
      nextReps = 0;
    } else if (rating === 'good') {
      nextInterval = item.intervalDays >= 3 ? 7 : 3;
    } else if (rating === 'easy') {
      nextInterval = item.intervalDays >= 7 ? 14 : 7;
    } else if (rating === 'mastered') {
      nextInterval = 30;
      mastered = true;
    }

    const nextReviewDate = new Date(now + nextInterval * 24 * 60 * 60 * 1000);

    try {
      await learningDataService.updateMistakeVaultReview(item.id, {
        intervalDays: nextInterval,
        repetitions: nextReps,
        mastered,
        nextReviewAt: nextReviewDate,
      });

      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? {
                ...row,
                intervalDays: nextInterval,
                repetitions: nextReps,
                mastered,
                nextReviewAt: { seconds: Math.floor(nextReviewDate.getTime() / 1000), nanoseconds: 0 },
              }
            : row
        )
      );
      setRevealed(false);
      showToast({
        variant: 'success',
        title: mastered ? 'Marked Mastered' : 'Review Scheduled',
        message: mastered
          ? 'Moved to Mastered archive.'
          : `Next spaced review in ${nextInterval} day${nextInterval > 1 ? 's' : ''}.`,
      });
    } catch (err: any) {
      showToast({
        variant: 'error',
        title: 'Update Failed',
        message: err?.message || 'Could not update spaced repetition schedule.',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleAddManualMistake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim() || !newCorrectAns.trim() || savingNew) return;
    setSavingNew(true);
    try {
      const created = await learningDataService.createMistakeVaultItem({
        subject: newSubject,
        source: 'manual',
        question: newQuestion.trim(),
        studentAnswer: newStudentAns.trim(),
        correctAnswer: newCorrectAns.trim(),
        explanation: newExplanation.trim(),
      });
      setItems((prev) => [created, ...prev]);
      setNewQuestion('');
      setNewStudentAns('');
      setNewCorrectAns('');
      setNewExplanation('');
      setShowAddForm(false);
      showToast({
        variant: 'success',
        title: 'Added to Mistake Vault',
        message: 'Queued for spaced-repetition review.',
      });
    } catch (err: any) {
      showToast({
        variant: 'error',
        title: 'Save Failed',
        message: err?.message || 'Ensure your email is verified to save mistakes.',
      });
    } finally {
      setSavingNew(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await learningDataService.deleteMistakeVaultItem(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
      showToast({ variant: 'success', title: 'Removed', message: 'Mistake removed from vault.' });
    } catch (err: any) {
      showToast({ variant: 'error', title: 'Delete Failed', message: err?.message || 'Could not delete item.' });
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>Spaced Repetition (1d · 3d · 7d · 14d)</span>
            <span aria-hidden="true">·</span>
            <span>Auto-Captured Weak Spots</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            Mistake Vault &amp; Revision Deck
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Every wrong MCQ, 1v1 Battle slip, or handwritten step error saved here comes back on an optimal memory schedule until you master it.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadVault()}
            disabled={loading}
            className="px-3.5 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5"
          >
            <RotateCcw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus size={15} />
            <span>Log Mistake</span>
          </button>
        </div>
      </header>

      {/* Summary Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-card border border-border rounded-2xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Due for Review Today</p>
            <p className="text-3xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-1">
              {stats.dueCount}
            </p>
          </div>
          <Clock size={24} className="text-amber-500/70" />
        </div>
        <div className="bg-card border border-border rounded-2xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Total Vault Cards</p>
            <p className="text-3xl font-extrabold text-foreground tabular-nums mt-1">{stats.total}</p>
          </div>
          <BookMarked size={24} className="text-primary/70" />
        </div>
        <div className="bg-card border border-border rounded-2xl p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Mastered Concepts</p>
            <p className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
              {stats.masteredCount}
            </p>
          </div>
          <CheckCircle2 size={24} className="text-emerald-500/70" />
        </div>
      </div>

      {/* Add Manual Mistake Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddManualMistake}
          className="bg-card border border-border rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-foreground">Add Custom Mistake Card</h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="mv-subj" className="text-xs font-semibold text-muted-foreground">
                Subject
              </label>
              <select
                id="mv-subj"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm capitalize"
              >
                {SUBJECT_CHOICES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3 space-y-1.5">
              <label htmlFor="mv-q" className="text-xs font-semibold text-muted-foreground">
                Question / Problem
              </label>
              <input
                id="mv-q"
                type="text"
                required
                value={newQuestion}
                onChange={(e) => setNewQuestion(e.target.value)}
                placeholder="e.g. What is the SI unit of magnetic flux?"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="mv-wrong" className="text-xs font-semibold text-muted-foreground">
                My Wrong Answer (Optional)
              </label>
              <input
                id="mv-wrong"
                type="text"
                value={newStudentAns}
                onChange={(e) => setNewStudentAns(e.target.value)}
                placeholder="e.g. Tesla"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="mv-right" className="text-xs font-semibold text-muted-foreground">
                Correct Answer
              </label>
              <input
                id="mv-right"
                type="text"
                required
                value={newCorrectAns}
                onChange={(e) => setNewCorrectAns(e.target.value)}
                placeholder="e.g. Weber (Wb)"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mv-exp" className="text-xs font-semibold text-muted-foreground">
              Simple Memory Note
            </label>
            <textarea
              id="mv-exp"
              rows={2}
              value={newExplanation}
              onChange={(e) => setNewExplanation(e.target.value)}
              placeholder="e.g. Tesla is flux density (Wb/m²); Weber is total magnetic flux."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={savingNew}
            className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-2 hover:bg-primary/90 disabled:opacity-50"
          >
            {savingNew ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            <span>Save to Vault</span>
          </button>
        </form>
      )}

      {/* Active Spaced-Repetition Review Stage */}
      <section className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-primary" />
            <h2 className="text-lg font-bold text-foreground">Active Revision Deck</h2>
          </div>
          {dueQueue.length > 0 && (
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              Card {Math.min(reviewIdx + 1, dueQueue.length)} of {dueQueue.length} due
            </span>
          )}
        </div>

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 size={18} className="animate-spin" />
            <span>Loading spaced-repetition queue...</span>
          </div>
        ) : !activeReviewCard ? (
          <div className="py-10 text-center space-y-2">
            <CheckCircle2 size={32} className="text-emerald-500 mx-auto" />
            <h3 className="text-base font-bold text-foreground">All Due Reviews Complete!</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              You have cleared your review queue. Miss a question in MCQ Practice, 1v1 Quiz Battle, or Handwritten Paper Grader and save it here to keep sharpening weak spots.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-semibold capitalize text-foreground">
                {activeReviewCard.subject} · {SOURCE_LABELS[activeReviewCard.source]}
              </span>
              <span className="tabular-nums">
                Current interval: {activeReviewCard.intervalDays}d · Reviews: {activeReviewCard.repetitions}
              </span>
            </div>

            <div className="p-6 rounded-2xl bg-muted/30 border border-border space-y-4">
              <h3 className="text-lg md:text-xl font-bold text-foreground leading-snug">
                {activeReviewCard.question}
              </h3>

              {activeReviewCard.studentAnswer && (
                <div className="p-3 rounded-xl bg-rose-500/5 border border-rose-500/20 text-xs text-rose-700 dark:text-rose-300">
                  <strong>Past mistake:</strong> {activeReviewCard.studentAnswer}
                </div>
              )}

              {revealed ? (
                <div className="space-y-3 pt-2 border-t border-border">
                  <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-sm text-emerald-800 dark:text-emerald-200">
                    <strong>Correct Answer:</strong> {activeReviewCard.correctAnswer}
                  </div>
                  {activeReviewCard.explanation && (
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {activeReviewCard.explanation}
                    </p>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-2 hover:bg-primary/90"
                >
                  <Eye size={15} />
                  <span>Reveal Answer &amp; Explanation</span>
                </button>
              )}
            </div>

            {revealed && (
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-semibold text-muted-foreground mr-1">How well did you recall it?</span>
                <button
                  type="button"
                  disabled={updatingId === activeReviewCard.id}
                  onClick={() => void handleScheduleReview(activeReviewCard, 'again')}
                  className="px-3.5 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/20"
                >
                  Again (1 day)
                </button>
                <button
                  type="button"
                  disabled={updatingId === activeReviewCard.id}
                  onClick={() => void handleScheduleReview(activeReviewCard, 'good')}
                  className="px-3.5 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/20"
                >
                  Good (3 days)
                </button>
                <button
                  type="button"
                  disabled={updatingId === activeReviewCard.id}
                  onClick={() => void handleScheduleReview(activeReviewCard, 'easy')}
                  className="px-3.5 py-2 rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-semibold hover:bg-sky-500/20"
                >
                  Easy (7+ days)
                </button>
                <button
                  type="button"
                  disabled={updatingId === activeReviewCard.id}
                  onClick={() => void handleScheduleReview(activeReviewCard, 'mastered')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 ml-auto"
                >
                  Mark Mastered
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Browse Full Mistake Vault */}
      <section className="bg-card border border-border rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-muted rounded-xl border border-border">
            {[
              { id: 'due', label: `Due Today (${stats.dueCount})` },
              { id: 'all', label: `All Vault (${stats.total})` },
              { id: 'mastered', label: `Mastered (${stats.masteredCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id as 'due' | 'all' | 'mastered')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  filterTab === tab.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Filter size={14} className="text-muted-foreground" />
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold capitalize"
            >
              <option value="all">All Subjects</option>
              {SUBJECT_CHOICES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            No mistake cards match this filter.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {filteredItems.map((item) => (
              <div key={item.id} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-semibold capitalize text-foreground">{item.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{SOURCE_LABELS[item.source]}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        item.mastered
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isDueNow(item)
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-muted-foreground'
                      }`}
                    >
                      {formatDueStatus(item)}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-foreground">{item.question}</p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">
                    <strong>Correct:</strong> {item.correctAnswer}
                  </p>
                  {item.explanation && (
                    <p className="text-xs text-muted-foreground">{item.explanation}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {item.mastered && (
                    <button
                      type="button"
                      onClick={() => void handleScheduleReview(item, 'again')}
                      className="px-2.5 py-1 rounded-lg border border-border text-xs font-semibold text-foreground hover:bg-muted"
                    >
                      Re-queue
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    title="Delete card"
                    className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
