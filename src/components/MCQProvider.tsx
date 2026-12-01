import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Upload,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCcw,
  Loader2,
  Sparkles,
  BrainCircuit,
  X,
  Lightbulb,
  FileText,
  Clock,
  ShieldCheck,
  Save,
  Trash2,
  Edit3,
  Play,
  BookOpen,
  ShieldAlert,
  ArrowRight,
  BookmarkPlus,
} from 'lucide-react';
import Markdown from 'react-markdown';
import { useNavigate } from 'react-router-dom';
import { aiService } from '../services/ai';
import { learningDataService } from '../services/learningData';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../hooks/useLanguage';
import { showToast } from '../lib/toastBus';
import { SavedQuiz } from '../types';
import { cn } from '../lib/utils';

export default function MCQProvider() {
  const [inputText, setInputText] = useState('');
  const [fileData, setFileData] = useState<{ b64: string; mime: string; name: string } | null>(null);
  const [mcqs, setMcqs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingMessage, setLoadingMessage] = useState('Synthesizing MCQs...');
  const [currentIdx, setCurrentIdx] = useState(0);

  useEffect(() => {
    let msgInterval: ReturnType<typeof setInterval>;
    if (loading) {
      const messages = [
        'Analyzing source material...',
        'Extracting key concepts...',
        'Formulating challenge questions...',
        'Calibrating answer choices...',
      ];
      let i = 0;
      setLoadingMessage(messages[0]);
      msgInterval = setInterval(() => {
        i = (i + 1) % messages.length;
        setLoadingMessage(messages[i]);
      }, 2800);
    }
    return () => clearInterval(msgInterval);
  }, [loading]);

  const { user } = useAuth();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const [userAnswers, setUserAnswers] = useState<Record<number, number>>({});
  const [misconceptionReport, setMisconceptionReport] = useState('');
  const [diagnosingMisc, setDiagnosingMisc] = useState(false);
  const [savingVault, setSavingVault] = useState(false);
  const [savedToVault, setSavedToVault] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [timer, setTimer] = useState(0);
  const [isExamMode, setIsExamMode] = useState(false);
  const [questionTimer, setQuestionTimer] = useState(30);
  const [mcqCount, setMcqCount] = useState<number>(10);
  const [customCountInput, setCustomCountInput] = useState<string>('10');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [savedQuizzes, setSavedQuizzes] = useState<SavedQuiz[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const [quizSavedId, setQuizSavedId] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [quizTitleInput, setQuizTitleInput] = useState('');
  const [quizSubjectInput, setQuizSubjectInput] = useState('general');
  const [quizNotesInput, setQuizNotesInput] = useState('');
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const fetchSavedQuizzes = async () => {
    if (!user?.uid) {
      setSavedQuizzes([]);
      return;
    }
    setLoadingSaved(true);
    try {
      const data = await learningDataService.getSavedQuizzes(user.uid);
      setSavedQuizzes(data);
    } catch (err: any) {
      console.error('Failed to load saved quizzes:', err);
    } finally {
      setLoadingSaved(false);
    }
  };

  useEffect(() => {
    fetchSavedQuizzes();
  }, [user?.uid]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (mcqs.length > 0 && !showResults) {
      interval = setInterval(() => {
        setTimer((prev) => prev + 1);
        if (isExamMode) {
          setQuestionTimer((prev) => prev - 1);
        }
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [mcqs.length, showResults, isExamMode, currentIdx]);

  const nextQuestion = useCallback(() => {
    if (currentIdx < mcqs.length - 1) {
      setCurrentIdx((prev) => prev + 1);
      setShowHint(false);
      setQuestionTimer(30);
    } else {
      setShowResults(true);
    }
  }, [currentIdx, mcqs.length]);

  const prevQuestion = useCallback(() => {
    if (currentIdx > 0 && !isExamMode) {
      setCurrentIdx((prev) => prev - 1);
      setShowHint(false);
    }
  }, [currentIdx, isExamMode]);

  useEffect(() => {
    if (isExamMode && questionTimer <= 0 && !showResults && mcqs.length > 0) {
      nextQuestion();
    }
  }, [questionTimer, isExamMode, showResults, mcqs.length, nextQuestion]);

  const handleSelect = useCallback(
    (oIdx: number) => {
      if (showResults) return;
      setUserAnswers((prev) => ({ ...prev, [currentIdx]: oIdx }));
    },
    [showResults, currentIdx]
  );

  // Keyboard shortcuts (1-4 to pick answer, Enter/ArrowRight for next, ArrowLeft for previous)
  useEffect(() => {
    if (mcqs.length === 0 || showResults) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        if (mcqs[currentIdx]?.options?.[idx] !== undefined) {
          handleSelect(idx);
        }
      } else if (e.key === 'ArrowRight' || (e.key === 'Enter' && userAnswers[currentIdx] !== undefined)) {
        if (userAnswers[currentIdx] !== undefined) {
          e.preventDefault();
          nextQuestion();
        }
      } else if (e.key === 'ArrowLeft') {
        prevQuestion();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mcqs, currentIdx, showResults, userAnswers, handleSelect, nextQuestion, prevQuestion]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const b64 = (reader.result as string).split(',')[1];
        setFileData({
          b64,
          mime: file.type,
          name: file.name,
        });
      };
      reader.readAsDataURL(file);
    }
  };

  const applyMcqCount = (nextVal: number) => {
    const clamped = Math.min(100, Math.max(1, Math.round(nextVal)));
    setMcqCount(clamped);
    setCustomCountInput(String(clamped));
    return clamped;
  };

  const generate = async () => {
    if (!inputText.trim() && !fileData) return;
    const parsedInput = Number(customCountInput);
    const targetCount =
      Number.isFinite(parsedInput) && parsedInput >= 1 ? applyMcqCount(parsedInput) : mcqCount;

    setLoading(true);
    setErrorMsg(null);

    try {
      const seen = new Set<string>();
      const collected: any[] = [];
      const excludeList: string[] = [];
      const maxPasses = Math.ceil(targetCount / 20) + 2;
      let pass = 0;

      while (collected.length < targetCount && pass < maxPasses) {
        const remaining = targetCount - collected.length;
        const batchSize = Math.min(25, remaining);
        setLoadingMessage(
          targetCount > 25
            ? `Generating ${targetCount} MCQs (${collected.length}/${targetCount} ready)...`
            : `Generating ${targetCount} MCQs...`
        );

        let batch: any[];
        if (fileData) {
          const prompt = inputText || `Generate ${batchSize} comprehensive MCQs based on the provided material.`;
          batch = await aiService.generateMcqsFromImage(
            prompt,
            fileData.b64,
            fileData.mime,
            batchSize,
            excludeList,
            language
          );
        } else {
          batch = await aiService.generateMcqs(inputText, batchSize, excludeList, language);
        }

        let addedInPass = 0;
        for (const item of batch || []) {
          const qText = String(item?.question ?? '').trim();
          const key = qText.toLowerCase();
          if (!qText || seen.has(key)) continue;
          seen.add(key);
          collected.push(item);
          excludeList.push(qText);
          addedInPass++;
          if (collected.length >= targetCount) break;
        }
        pass++;
        if (addedInPass === 0 && (!batch || batch.length === 0)) break;
      }

      const finalResult = collected.slice(0, targetCount);

      if (finalResult.length > 0) {
        setMcqs(finalResult);
        setUserAnswers({});
        setShowResults(false);
        setCurrentIdx(0);
        setTimer(0);
        setQuestionTimer(30);
        setQuizSavedId(null);
        setSaveFeedback(null);
        setSavedToVault(false);
        const suggestedTitle = fileData
          ? fileData.name.replace(/\.[^/.]+$/, '').slice(0, 80)
          : inputText.trim().split('\n')[0].slice(0, 60) || 'AI Practice Quiz';
        setQuizTitleInput(suggestedTitle);
        setQuizNotesInput('');
      } else {
        setErrorMsg('Could not extract enough distinct questions. Please paste clearer text or try another page.');
      }
    } catch (error: any) {
      console.error('MCQ Generation Error:', error);
      setErrorMsg(error?.message || 'Unable to generate MCQs right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const getScore = () => {
    return mcqs.reduce((acc, q, idx) => acc + (userAnswers[idx] === q.correctIndex ? 1 : 0), 0);
  };

  const handleSaveCurrentQuiz = async () => {
    if (!user?.uid || mcqs.length === 0 || savingQuiz) return;
    setSavingQuiz(true);
    setSaveFeedback(null);
    try {
      const created = await learningDataService.createSavedQuiz({
        title: quizTitleInput.trim() || 'MCQ Practice Session',
        subject: quizSubjectInput,
        questions: mcqs.map((q, idx) => ({
          question: q.question,
          options: q.options || [],
          correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
          selectedIndex: userAnswers[idx],
          explanation: q.explanation,
        })),
        score: getScore(),
        totalQuestions: mcqs.length,
        timeSpentSeconds: timer,
        isExamMode,
        notes: quizNotesInput.trim(),
      });
      setQuizSavedId(created.id);
      setSaveFeedback({ type: 'success', message: 'Quiz saved to your library.' });
      setSavedQuizzes((prev) => [created, ...prev]);
    } catch (err: any) {
      setSaveFeedback({
        type: 'error',
        message: err?.message || 'Could not save quiz. Ensure your account email is verified.',
      });
    } finally {
      setSavingQuiz(false);
    }
  };

  const handleUpdateSavedQuiz = async (quizId: string) => {
    setSaveFeedback(null);
    try {
      await learningDataService.updateSavedQuiz(quizId, {
        title: editTitle.trim() || 'Untitled Quiz',
        notes: editNotes.trim(),
      });
      setSavedQuizzes((prev) =>
        prev.map((q) =>
          q.id === quizId
            ? { ...q, title: editTitle.trim() || q.title, notes: editNotes.trim() }
            : q
        )
      );
      setEditingQuizId(null);
      setSaveFeedback({ type: 'success', message: 'Saved quiz updated.' });
    } catch (err: any) {
      setSaveFeedback({ type: 'error', message: err?.message || 'Failed to update saved quiz.' });
    }
  };

  const handleDeleteSavedQuiz = async (quizId: string) => {
    setSaveFeedback(null);
    try {
      await learningDataService.deleteSavedQuiz(quizId);
      setSavedQuizzes((prev) => prev.filter((q) => q.id !== quizId));
      setSaveFeedback({ type: 'success', message: 'Saved quiz deleted.' });
    } catch (err: any) {
      setSaveFeedback({ type: 'error', message: err?.message || 'Failed to delete saved quiz.' });
    }
  };

  const handleLoadSavedQuiz = (quiz: SavedQuiz) => {
    setMcqs(quiz.questions);
    setUserAnswers({});
    setShowResults(false);
    setCurrentIdx(0);
    setTimer(0);
    setQuestionTimer(30);
    setIsExamMode(quiz.isExamMode);
    setQuizTitleInput(quiz.title);
    setQuizSubjectInput(quiz.subject);
    setQuizNotesInput(quiz.notes || '');
    setQuizSavedId(null);
    setSaveFeedback(null);
  };

  // Setup View — fits inside viewport without full-page scrolling
  if (mcqs.length === 0) {
    return (
      <div className="max-w-6xl mx-auto h-full flex flex-col gap-4 min-h-0 overflow-hidden">
        {/* Compact Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <BrainCircuit size={22} />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground leading-tight">
                MCQ Practice Lab
              </h1>
              <p className="text-xs text-muted-foreground">
                Paste study notes or upload a page to practice without scrolling.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-muted/60 border border-border rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setFileData(null)}
              className={cn(
                'px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0',
                !fileData ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Paste Text
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                'px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0',
                fileData ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Upload size={13} />
              <span>{fileData ? (fileData.mime === 'application/pdf' ? 'PDF Ready' : 'Image Ready') : 'Upload Image/PDF'}</span>
            </button>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              hidden
              accept="image/*,application/pdf"
            />
          </div>
        </header>

        {/* Main Workspace Split */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch overflow-y-auto lg:overflow-hidden">
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className={cn(
              'bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-3.5 min-h-0',
              user ? 'lg:col-span-7' : 'lg:col-span-12 max-w-4xl mx-auto w-full'
            )}
          >
            {/* Input or File Preview */}
            <div className="flex-1 min-h-[140px] flex flex-col">
              {fileData ? (
                <div className="flex-1 min-h-[140px] p-4 bg-muted/30 border-2 border-dashed border-border rounded-xl flex flex-col items-center justify-center relative text-center">
                  {fileData.mime === 'application/pdf' ? (
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-12 h-12 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center">
                        <FileText size={26} />
                      </div>
                      <span className="font-semibold text-sm max-w-[260px] truncate">{fileData.name}</span>
                    </div>
                  ) : (
                    <img
                      src={`data:${fileData.mime};base64,${fileData.b64}`}
                      className="max-h-[210px] object-contain rounded-lg shadow-sm"
                      alt="Uploaded study material"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setFileData(null)}
                    aria-label="Remove uploaded file"
                    className="absolute top-3 right-3 p-1.5 bg-red-500/10 text-red-500 rounded-full hover:bg-red-500 hover:text-white transition-colors"
                  >
                    <X size={14} />
                  </button>
                  <p className="text-xs text-muted-foreground mt-2">
                    {fileData.mime === 'application/pdf' ? 'Document' : 'Image'} ready for question extraction
                  </p>
                </div>
              ) : (
                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Paste lecture notes, chapter excerpts, or study summaries here..."
                  className="w-full flex-1 min-h-[150px] resize-none bg-muted/30 border border-border rounded-xl p-4 text-sm focus:outline-none focus:border-primary/50 whitespace-pre-wrap placeholder:text-muted-foreground/60 transition-colors"
                />
              )}
            </div>

            {/* Question Count Selector */}
            <div className="p-3.5 rounded-xl border border-border bg-muted/20 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground whitespace-nowrap">Questions</span>
                <span className="text-xs text-muted-foreground tabular-nums">({mcqCount})</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[5, 10, 25, 50, 100].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyMcqCount(preset)}
                    className={cn(
                      'px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors border tabular-nums whitespace-nowrap shrink-0',
                      mcqCount === preset
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card text-foreground border-border hover:border-primary/50'
                    )}
                  >
                    {preset}
                  </button>
                ))}
                <div className="flex items-center gap-1.5 pl-1">
                  <label htmlFor="custom-mcq-limit" className="text-xs text-muted-foreground">
                    Custom:
                  </label>
                  <input
                    id="custom-mcq-limit"
                    type="number"
                    min={1}
                    max={100}
                    value={customCountInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCustomCountInput(raw);
                      const num = Number(raw);
                      if (Number.isFinite(num) && num >= 1 && num <= 100) {
                        setMcqCount(Math.round(num));
                      }
                    }}
                    onBlur={() => {
                      const num = Number(customCountInput);
                      applyMcqCount(Number.isFinite(num) && num >= 1 ? num : mcqCount);
                    }}
                    className="w-16 px-2 py-1 rounded-lg bg-background border border-border text-xs font-semibold text-center tabular-nums focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-medium shrink-0">
                {errorMsg}
              </div>
            )}

            {/* Mode + Generate Row */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsExamMode(!isExamMode)}
                className={cn(
                  'px-4 py-3 rounded-xl border text-xs font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0',
                  isExamMode
                    ? 'bg-red-500/10 border-red-500/40 text-red-600 dark:text-red-400'
                    : 'bg-muted/30 border-border text-muted-foreground hover:text-foreground'
                )}
              >
                <Clock size={15} />
                <span>Exam Mode {isExamMode ? 'On (30s/Q)' : 'Off'}</span>
              </button>

              <button
                type="button"
                onClick={generate}
                disabled={loading || (!inputText.trim() && !fileData)}
                className="flex-1 py-3 px-5 bg-primary text-primary-foreground rounded-xl font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 whitespace-nowrap"
              >
                {loading ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
                <span>{loading ? loadingMessage : `Generate ${mcqCount} MCQs`}</span>
              </button>
            </div>
          </motion.section>

          {/* Saved Quizzes Side Panel (Internal Scroll Only) */}
          {user && (
            <section className="lg:col-span-5 bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <BookOpen size={16} />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-foreground">Saved Quizzes</h2>
                    <p className="text-[11px] text-muted-foreground">Replay or manage saved sets</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={fetchSavedQuizzes}
                  disabled={loadingSaved}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <RefreshCcw size={13} className={loadingSaved ? 'animate-spin' : ''} />
                  <span>Refresh</span>
                </button>
              </div>

              {saveFeedback && (
                <div
                  className={cn(
                    'p-2.5 rounded-xl text-xs font-medium border shrink-0',
                    saveFeedback.type === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                      : 'bg-red-500/10 border-red-500/20 text-red-500'
                  )}
                >
                  {saveFeedback.message}
                </div>
              )}

              <div className="flex-1 min-h-[160px] overflow-y-auto pr-1 space-y-2.5">
                {loadingSaved ? (
                  <div className="h-full flex items-center justify-center gap-2 text-muted-foreground text-xs py-8">
                    <Loader2 size={15} className="animate-spin" />
                    <span>Loading saved quizzes...</span>
                  </div>
                ) : savedQuizzes.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center text-xs text-muted-foreground py-8 px-4">
                    No saved quizzes yet. Finish a practice quiz to save it here.
                  </div>
                ) : (
                  savedQuizzes.map((quiz) => {
                    const pct = Math.round((quiz.score / Math.max(1, quiz.totalQuestions)) * 100);
                    const isEditing = editingQuizId === quiz.id;
                    return (
                      <div
                        key={quiz.id}
                        className="p-3.5 rounded-xl border border-border bg-muted/20 flex flex-col gap-2"
                      >
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              maxLength={120}
                              placeholder="Quiz title"
                              className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-semibold"
                            />
                            <textarea
                              value={editNotes}
                              onChange={(e) => setEditNotes(e.target.value)}
                              maxLength={1000}
                              rows={2}
                              placeholder="Study notes..."
                              className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => handleUpdateSavedQuiz(quiz.id)}
                                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingQuizId(null)}
                                className="px-3 py-1.5 rounded-lg bg-muted text-xs font-semibold"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[11px] text-muted-foreground capitalize">
                                  {quiz.subject} {quiz.isExamMode ? '· Exam' : ''} · {quiz.totalQuestions} Qs ·{' '}
                                  {formatTime(quiz.timeSpentSeconds)}
                                </p>
                                <h3 className="font-semibold text-sm leading-snug truncate">{quiz.title}</h3>
                              </div>
                              <span className="text-xs font-bold text-primary tabular-nums shrink-0">
                                {quiz.score}/{quiz.totalQuestions} ({pct}%)
                              </span>
                            </div>
                            <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-border/50">
                              <button
                                type="button"
                                onClick={() => handleLoadSavedQuiz(quiz)}
                                className="px-2.5 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1"
                              >
                                <Play size={11} />
                                <span>Replay</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuizId(quiz.id);
                                  setEditTitle(quiz.title);
                                  setEditNotes(quiz.notes || '');
                                }}
                                aria-label="Edit saved quiz"
                                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSavedQuiz(quiz.id)}
                                aria-label="Delete saved quiz"
                                className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-500"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  }

  const currentQ = mcqs[currentIdx];
  const progress = ((currentIdx + 1) / mcqs.length) * 100;

  // Active Quiz View — h-full container with internal overflow-y-auto question area
  return (
    <div className="max-w-5xl mx-auto h-full flex flex-col min-h-0 overflow-hidden">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full h-full bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col"
      >
        {/* Compact Quiz Header */}
        <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 border-b border-border shrink-0">
          <button
            type="button"
            onClick={() => setMcqs([])}
            className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-muted rounded-lg text-muted-foreground hover:text-foreground transition-colors font-medium text-xs border border-border whitespace-nowrap shrink-0"
          >
            <X size={14} />
            <span>Exit</span>
          </button>

          <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-muted-foreground tabular-nums">
            <span className="font-semibold text-foreground">
              Question {currentIdx + 1} of {mcqs.length}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatTime(timer)}</span>
          </div>

          {isExamMode ? (
            <div
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold tabular-nums border whitespace-nowrap shrink-0',
                questionTimer <= 5
                  ? 'bg-red-500 text-white border-red-500'
                  : 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
              )}
            >
              <Clock size={13} />
              <span>{Math.max(0, questionTimer)}s</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowHint((prev) => !prev)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0',
                showHint
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300'
                  : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
              )}
            >
              <Lightbulb size={13} />
              <span>{showHint ? 'Hide Hint' : 'Hint'}</span>
            </button>
          )}
        </div>

        {/* Quiz Progress Bar */}
        <div className="h-1.5 w-full bg-muted shrink-0">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            className="h-full bg-primary transition-all duration-300"
          />
        </div>

        {/* Main Question + 2x2 Options Container (internal overflow-y-auto, zero full-page scroll) */}
        <div className="flex-1 min-h-0 h-full overflow-y-auto px-4 sm:px-8 py-5">
          <div className="min-h-full flex flex-col justify-center gap-4">
            {isExamMode && !showResults && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-red-500/5 border border-red-500/20 text-xs text-red-600 dark:text-red-400 shrink-0">
                <div className="flex items-center gap-2 font-medium">
                  <ShieldCheck size={14} />
                  <span>Exam Mode active · Hints disabled</span>
                </div>
                <div className="w-28 h-1.5 bg-muted rounded-full overflow-hidden">
                  <div
                    style={{ width: `${Math.max(0, (questionTimer / 30) * 100)}%` }}
                    className={cn('h-full transition-all duration-500', questionTimer <= 5 ? 'bg-red-500' : 'bg-red-400')}
                  />
                </div>
              </div>
            )}

            {showHint && !isExamMode && (
              <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-foreground/80 shrink-0">
                Focus on key definitions, units, and cause-and-effect relationships from your study material.
              </div>
            )}

            <h2 className="text-lg sm:text-xl md:text-2xl font-bold leading-snug tracking-tight text-foreground">
              {currentQ.question}
            </h2>

            {/* 2x2 Options Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(currentQ.options || []).map((opt: string, oIdx: number) => {
                const isSelected = userAnswers[currentIdx] === oIdx;
                return (
                  <button
                    key={oIdx}
                    type="button"
                    onClick={() => handleSelect(oIdx)}
                    className={cn(
                      'w-full px-4 py-3.5 rounded-xl border-2 flex items-center gap-3.5 transition-all text-left group',
                      isSelected
                        ? 'border-primary bg-primary/10 shadow-sm'
                        : 'border-border hover:border-primary/40 bg-muted/20 hover:bg-muted/40'
                    )}
                  >
                    <span
                      className={cn(
                        'w-7 h-7 rounded-lg border text-xs font-bold flex items-center justify-center shrink-0 tabular-nums transition-colors',
                        isSelected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border group-hover:border-primary/40'
                      )}
                    >
                      {oIdx + 1}
                    </span>
                    <span className="text-sm sm:text-[15px] font-medium text-foreground leading-snug">
                      {opt}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Compact Footer Controls */}
        <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 border-t border-border bg-muted/10 shrink-0">
          <div className="flex items-center gap-3">
            {!isExamMode && (
              <button
                type="button"
                onClick={prevQuestion}
                disabled={currentIdx === 0}
                className="px-3.5 py-2 rounded-xl border border-border text-xs font-semibold flex items-center gap-1 hover:bg-muted transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <ChevronLeft size={14} />
                <span>Previous</span>
              </button>
            )}
            <span className="hidden sm:inline text-xs text-muted-foreground">
              Press 1–4 to answer · Enter for next
            </span>
          </div>

          <button
            type="button"
            onClick={nextQuestion}
            disabled={userAnswers[currentIdx] === undefined}
            className="px-6 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold text-xs sm:text-sm flex items-center gap-1.5 hover:opacity-95 transition-opacity disabled:opacity-35 whitespace-nowrap shrink-0"
          >
            <span>{currentIdx === mcqs.length - 1 ? 'Complete Assessment' : 'Next Question'}</span>
            <ChevronRight size={15} />
          </button>
        </div>
      </motion.div>

      {/* Results Modal */}
      <AnimatePresence>
        {showResults && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-[100] bg-background/95 backdrop-blur-xl flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              className="max-w-2xl w-full max-h-[90vh] overflow-y-auto bg-card border border-border p-6 sm:p-8 rounded-2xl text-center shadow-2xl relative"
            >
              <div className="w-20 h-20 bg-primary text-primary-foreground rounded-2xl flex items-center justify-center text-3xl font-bold mx-auto mb-5 tabular-nums">
                {Math.round((getScore() / mcqs.length) * 100)}%
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold mb-2 tracking-tight">
                {isExamMode ? 'Exam Results' : 'Practice Complete'}
              </h2>
              <p className="text-muted-foreground mb-5 text-sm sm:text-base tabular-nums">
                {isExamMode
                  ? `Final Score: ${getScore()} / ${mcqs.length} · Total Time: ${formatTime(timer)}`
                  : `You answered ${getScore()} out of ${mcqs.length} questions correctly in ${formatTime(timer)}.`}
              </p>

              {user && (
                <div className="mb-5 p-4 rounded-xl bg-muted/30 border border-border text-left space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={quizTitleInput}
                      onChange={(e) => setQuizTitleInput(e.target.value)}
                      maxLength={120}
                      placeholder="Quiz title..."
                      className="sm:col-span-2 px-3 py-2 rounded-lg bg-background border border-border text-sm font-medium"
                    />
                    <select
                      value={quizSubjectInput}
                      onChange={(e) => setQuizSubjectInput(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-background border border-border text-sm font-medium"
                    >
                      <option value="general">General</option>
                      <option value="chemistry">Chemistry</option>
                      <option value="physics">Physics</option>
                      <option value="biology">Biology</option>
                      <option value="computer">Computer</option>
                      <option value="math">Mathematics</option>
                      <option value="electrical">Electrical Eng.</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={quizNotesInput}
                    onChange={(e) => setQuizNotesInput(e.target.value)}
                    maxLength={1000}
                    placeholder="Optional study notes..."
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs"
                  />
                  {saveFeedback && (
                    <p
                      className={cn(
                        'text-xs font-medium',
                        saveFeedback.type === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                      )}
                    >
                      {saveFeedback.message}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveCurrentQuiz}
                    disabled={savingQuiz || Boolean(quizSavedId)}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-xs flex items-center justify-center gap-2 hover:bg-emerald-500 transition-colors disabled:opacity-60"
                  >
                    {savingQuiz ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : quizSavedId ? (
                      <CheckCircle2 size={14} />
                    ) : (
                      <Save size={14} />
                    )}
                    <span>{quizSavedId ? 'Saved to Cloud' : 'Save Quiz Result'}</span>
                  </button>
                </div>
              )}

              {getScore() < mcqs.length && (
                <div className="mb-5 p-4 rounded-xl bg-rose-500/5 border border-rose-500/20 text-left space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-500">
                      <ShieldAlert size={14} />
                      <span>AI Misconception Detector ({mcqs.length - getScore()} missed)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={diagnosingMisc}
                        onClick={async () => {
                          setDiagnosingMisc(true);
                          const wrongList = mcqs
                            .map((q, idx) => ({ q, idx, chosen: userAnswers[idx] }))
                            .filter((item) => item.chosen !== item.q.correctIndex)
                            .slice(0, 5)
                            .map(
                              (item) =>
                                `Q: ${item.q.question}\nStudent chose: ${item.q.options[item.chosen ?? 0]}\nCorrect: ${item.q.options[item.q.correctIndex]}`
                            )
                            .join('\n---\n');
                          try {
                            const res = await aiService.labAssistant({
                              action: 'misconception-diagnose',
                              subject: quizSubjectInput,
                              topic: quizTitleInput || 'Quiz Mistakes',
                              context: wrongList,
                              language,
                            });
                            setMisconceptionReport(res);
                          } catch (err: unknown) {
                            setMisconceptionReport(
                              err instanceof Error ? err.message : 'Unable to diagnose mistakes right now.'
                            );
                          } finally {
                            setDiagnosingMisc(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 disabled:opacity-50"
                      >
                        {diagnosingMisc ? 'Analyzing...' : 'Explain Mistakes'}
                      </button>
                      <button
                        type="button"
                        disabled={savingVault || savedToVault || !user}
                        onClick={async () => {
                          if (!user) return;
                          setSavingVault(true);
                          try {
                            const missed = mcqs
                              .map((q, idx) => ({ q, chosen: userAnswers[idx] }))
                              .filter((item) => item.chosen !== item.q.correctIndex)
                              .map((item) => ({
                                subject: quizSubjectInput || 'general',
                                source: 'mcq' as const,
                                question: item.q.question,
                                studentAnswer:
                                  typeof item.chosen === 'number'
                                    ? item.q.options?.[item.chosen] || ''
                                    : 'No answer',
                                correctAnswer: item.q.options?.[item.q.correctIndex] || 'Correct option',
                                explanation: item.q.explanation || '',
                              }));
                            const saved = await learningDataService.batchSaveMistakesToVault(missed);
                            setSavedToVault(true);
                            showToast({
                              variant: 'success',
                              title: 'Saved to Mistake Vault',
                              message:
                                saved.length > 0
                                  ? `Added ${saved.length} missed question${saved.length > 1 ? 's' : ''} to spaced-repetition deck.`
                                  : 'These mistakes are already in your Mistake Vault.',
                            });
                          } catch (err: any) {
                            showToast({
                              variant: 'error',
                              title: 'Save Failed',
                              message: err?.message || 'Ensure your email is verified.',
                            });
                          } finally {
                            setSavingVault(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-60"
                      >
                        <BookmarkPlus size={12} />
                        <span>
                          {savingVault ? 'Saving...' : savedToVault ? 'In Mistake Vault' : 'Save to Mistake Vault'}
                        </span>
                      </button>
                      {['physics', 'chemistry', 'biology', 'computer', 'math', 'electrical'].includes(
                        quizSubjectInput
                      ) && (
                        <button
                          type="button"
                          onClick={() => navigate(`/subject/${quizSubjectInput}?tab=tool`)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold hover:border-primary"
                        >
                          <span>Open Lab</span>
                          <ArrowRight size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                  {misconceptionReport && (
                    <div className="p-3 rounded-lg bg-background/80 border border-border prose prose-xs dark:prose-invert max-w-none max-h-40 overflow-y-auto">
                      <Markdown>{misconceptionReport}</Markdown>
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMcqs([]);
                    setShowResults(false);
                    setInputText('');
                    setMisconceptionReport('');
                  }}
                  className="flex-1 py-3 bg-muted rounded-xl font-semibold border border-border hover:bg-muted/80 transition-colors text-xs sm:text-sm"
                >
                  Try New Topic
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowResults(false);
                    setCurrentIdx(0);
                    setUserAnswers({});
                    setTimer(0);
                    setQuizSavedId(null);
                    setSaveFeedback(null);
                    setMisconceptionReport('');
                  }}
                  className="flex-1 py-3 bg-primary text-primary-foreground rounded-xl font-semibold hover:opacity-95 transition-opacity text-xs sm:text-sm"
                >
                  Retry Quiz
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
