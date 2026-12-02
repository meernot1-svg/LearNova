import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { toPng } from 'html-to-image';
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Loader2,
  Play,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import { useLanguage, LANGUAGE_OPTIONS, type AppLanguage } from '../hooks/useLanguage';
import { aiService, type MockExamGradeResult, type MockExamPaper } from '../services/ai';
import { showToast } from '../lib/toastBus';

const BOARD_STANDARDS = [
  'BISE Sindh / Matric & FSc Board',
  'Punjab / Federal Board (FBISE)',
  'Aga Khan University Board (AKU-EB)',
  'Cambridge O-Level / IGCSE',
];

const SUBJECTS = [
  'Physics',
  'Chemistry',
  'Mathematics',
  'Biology',
  'Computer Science',
  'Electrical Engineering',
];

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderCanvasMarksheetFallback(grade: MockExamGradeResult, title: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 960;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText('Learnova Board Mock Marksheet', 60, 78);

  ctx.fillStyle = '#475569';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(title, 60, 114);

  ctx.fillStyle = '#0284c7';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText(`${grade.totalEarned} / ${grade.totalMax} (${grade.percentage}% · ${grade.gradeLabel})`, 60, 190);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText(`Section A (MCQs): ${grade.sectionAEarned}/${grade.sectionAMax}`, 60, 260);
  const secBEarned = grade.sectionBResults.reduce((a, b) => a + b.earned, 0);
  const secBMax = grade.sectionBResults.reduce((a, b) => a + b.max, 0);
  ctx.fillText(`Section B (Short): ${secBEarned}/${secBMax}`, 60, 300);
  ctx.fillText(`Section C (Long): ${grade.sectionCResult.earned}/${grade.sectionCResult.max}`, 60, 340);

  ctx.fillStyle = '#334155';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText(grade.examinerSummary.slice(0, 110), 60, 405);

  return canvas.toDataURL('image/png');
}

export default function BoardMockExam() {
  const { language } = useLanguage();
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(language);
  const [boardStandard, setBoardStandard] = useState(BOARD_STANDARDS[0]);
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [chapterOrTopic, setChapterOrTopic] = useState('Newton Laws & Friction');
  const [notesText, setNotesText] = useState('');

  const [generating, setGenerating] = useState(false);
  const [paper, setPaper] = useState<MockExamPaper | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);

  // Student answers
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [longText, setLongText] = useState('');
  const [longPhoto, setLongPhoto] = useState<{ base64: string; mimeType: string; previewUrl: string; name: string } | null>(null);

  const [grading, setGrading] = useState(false);
  const [gradeResult, setGradeResult] = useState<MockExamGradeResult | null>(null);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const marksheetRef = useRef<HTMLDivElement | null>(null);
  const isRtl = selectedLang === 'sd' || selectedLang === 'ur';

  useEffect(() => {
    if (!paper || gradeResult) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [paper, gradeResult]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast({ variant: 'error', title: 'Invalid File', message: 'Upload a JPG, PNG, or WebP photo of Section C work.' });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showToast({ variant: 'error', title: 'Image Too Large', message: 'Please keep the photo under 4 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setLongPhoto({ base64: b64, mimeType: file.type, previewUrl: dataUrl, name: file.name });
    };
    reader.readAsDataURL(file);
  };

  const handleGeneratePaper = async () => {
    if (!chapterOrTopic.trim() && !notesText.trim()) {
      showToast({ variant: 'error', title: 'Topic Needed', message: 'Enter a chapter/topic or paste syllabus notes.' });
      return;
    }
    setGenerating(true);
    setGradeResult(null);
    try {
      const generated = await aiService.generateMockExam({
        subject,
        boardStandard,
        chapterOrTopic: chapterOrTopic.trim(),
        notesText: notesText.trim() || undefined,
        language: selectedLang,
      });
      setPaper(generated);
      setSecondsLeft((generated.recommendedMinutes || 25) * 60);
      setMcqAnswers({});
      setShortAnswers({});
      setLongText('');
      setLongPhoto(null);
    } catch {
      // Handled via toast in aiService
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitExam = async () => {
    if (!paper || grading) return;
    setGrading(true);
    const secAScore = paper.sectionA.reduce(
      (sum, q) => sum + (mcqAnswers[q.id] === q.correctIndex ? 1 : 0),
      0
    );
    try {
      const result = await aiService.gradeMockExam({
        subject,
        boardStandard,
        language: selectedLang,
        examPaper: paper,
        sectionAScore: secAScore,
        sectionBAnswers: shortAnswers,
        sectionCAnswerText: longText.trim(),
        sectionCPhotoBase64: longPhoto?.base64,
        sectionCPhotoMimeType: longPhoto?.mimeType,
      });
      setGradeResult(result);
    } catch {
      // Handled by aiService toast
    } finally {
      setGrading(false);
    }
  };

  const handleDownloadMarksheet = async () => {
    if (!gradeResult || !paper || !marksheetRef.current || downloadingPng) return;
    setDownloadingPng(true);
    let stage: HTMLDivElement | null = null;
    try {
      stage = document.createElement('div');
      Object.assign(stage.style, {
        position: 'fixed',
        left: '-99999px',
        top: '0',
        width: '1200px',
        pointerEvents: 'none',
      });
      const host = document.createElement('div');
      Object.assign(host.style, {
        width: '1200px',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        padding: '48px',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
      });
      const clone = marksheetRef.current.cloneNode(true) as HTMLElement;
      clone.dir = isRtl ? 'rtl' : 'ltr';
      clone.querySelectorAll('button').forEach((b) => {
        b.style.display = 'none';
      });
      clone.querySelectorAll('*').forEach((el) => {
        (el as HTMLElement).style.color = '#0f172a';
      });
      host.appendChild(clone);
      stage.appendChild(host);
      document.body.appendChild(stage);

      let dataUrl = '';
      try {
        dataUrl = await toPng(host, {
          backgroundColor: '#ffffff',
          width: 1200,
          height: Math.max(host.scrollHeight, 600),
          pixelRatio: 2,
          cacheBust: true,
        });
      } catch {
        dataUrl = '';
      }
      if (!dataUrl || dataUrl.length < 4000) {
        dataUrl = renderCanvasMarksheetFallback(gradeResult, paper.title);
      }

      const link = document.createElement('a');
      link.download = `learnova-mock-marksheet-${subject.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      showToast({ variant: 'success', title: 'Marksheet Saved', message: 'Downloaded board mock marksheet PNG.' });
    } finally {
      if (stage?.parentNode) stage.parentNode.removeChild(stage);
      setDownloadingPng(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 bg-card border border-border rounded-3xl p-6 sm:p-7 shadow-sm">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-bold">
            <FileSpreadsheet size={14} />
            <span>Timed 25-Mark Board Pattern Simulation</span>
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            Board Exam Simulator
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Experience a real timed board paper combining Objective MCQs (Section A), Short Reasoning (Section B), and Long Numerical / Photo Upload (Section C) with instant examiner marksheet grading.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-muted rounded-xl border border-border self-start shrink-0">
          {LANGUAGE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => setSelectedLang(opt.code)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedLang === opt.code
                  ? 'bg-card text-foreground shadow-sm border border-border/60'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {opt.nativeLabel}
            </button>
          ))}
        </div>
      </header>

      {/* Setup Card */}
      {!paper && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-8 bg-card border border-border rounded-3xl p-6 md:p-8 space-y-6 shadow-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="mock-board" className="text-xs font-semibold text-muted-foreground">
                  Board Standard
                </label>
                <select
                  id="mock-board"
                  value={boardStandard}
                  onChange={(e) => setBoardStandard(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium"
                >
                  {BOARD_STANDARDS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mock-subject" className="text-xs font-semibold text-muted-foreground">
                  Subject
                </label>
                <select
                  id="mock-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mock-topic" className="text-xs font-semibold text-muted-foreground">
                Chapter / Exam Topic
              </label>
              <input
                id="mock-topic"
                type="text"
                value={chapterOrTopic}
                onChange={(e) => setChapterOrTopic(e.target.value)}
                placeholder="e.g. Electrostatics, Chemical Equilibrium, Quadratic Equations"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mock-notes" className="text-xs font-semibold text-muted-foreground">
                Optional Syllabus Excerpt / Notes
              </label>
              <textarea
                id="mock-notes"
                rows={3}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                placeholder="Paste specific textbook definitions or formulas if you want questions tailored to them..."
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm resize-none"
              />
            </div>

            <button
              type="button"
              onClick={handleGeneratePaper}
              disabled={generating}
              className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Preparing 25-Mark Exam Paper...</span>
                </>
              ) : (
                <>
                  <Play size={18} />
                  <span>Launch Board Exam Simulator (25 Marks)</span>
                </>
              )}
            </button>
          </section>

          <aside className="lg:col-span-4 bg-card border border-border rounded-3xl p-6 space-y-4 shadow-sm">
            <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
              Paper Blueprint
            </h2>
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                  <span>Section A · Objective MCQs</span>
                  <span className="text-primary tabular-nums">5 Marks</span>
                </div>
                <p className="text-[11px] text-muted-foreground">Instant board-style conceptual &amp; numerical MCQs.</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                  <span>Section B · Short Reasoning</span>
                  <span className="text-primary tabular-nums">12 Marks</span>
                </div>
                <p className="text-[11px] text-muted-foreground">Focused 2–4 line scientific definitions &amp; laws.</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                  <span>Section C · Long Numerical</span>
                  <span className="text-primary tabular-nums">8 Marks</span>
                </div>
                <p className="text-[11px] text-muted-foreground">Type your derivation or upload your handwritten paper photo.</p>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Active Timed Exam Paper */}
      {paper && !gradeResult && (
        <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
          <div
            dir="ltr"
            className="bg-card border border-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 sticky top-2 z-10 shadow-sm"
          >
            <div>
              <p className="text-xs font-semibold text-muted-foreground">
                {boardStandard} · {subject}
              </p>
              <h2 className="text-lg font-bold text-foreground">{paper.title}</h2>
            </div>

            <div className="flex items-center gap-3">
              <div
                className={`px-3.5 py-2 rounded-xl border text-sm font-bold tabular-nums flex items-center gap-2 ${
                  secondsLeft <= 120
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                    : 'bg-muted border-border text-foreground'
                }`}
              >
                <Clock size={15} />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
              <button
                type="button"
                onClick={() => setPaper(null)}
                className="px-3 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          </div>

          {/* Section A: MCQs */}
          <section className="bg-card border border-border rounded-2xl p-6 space-y-5">
            <div className="border-b border-border pb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">
                Section A: Multiple Choice Questions ({paper.sectionA.length} Marks)
              </h3>
            </div>
            <div className="space-y-5">
              {paper.sectionA.map((q, idx) => (
                <div key={q.id} className="space-y-2.5">
                  <p className="text-sm font-bold text-foreground">
                    A{idx + 1}. {q.question}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt, oIdx) => {
                      const picked = mcqAnswers[q.id] === oIdx;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() => setMcqAnswers((prev) => ({ ...prev, [q.id]: oIdx }))}
                          className={`text-left px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm transition-colors flex items-center gap-2.5 ${
                            picked
                              ? 'border-primary bg-primary/10 font-semibold text-foreground'
                              : 'border-border bg-background hover:bg-muted/50 text-foreground'
                          }`}
                        >
                          <span className="w-6 h-6 rounded-md bg-muted flex items-center justify-center text-xs font-bold shrink-0">
                            {String.fromCharCode(65 + oIdx)}
                          </span>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Section B: Short Questions */}
          <section className="bg-card border border-border rounded-2xl p-6 space-y-5">
            <div className="border-b border-border pb-3">
              <h3 className="text-base font-bold text-foreground">
                Section B: Short Answer Questions (3 Marks Each)
              </h3>
            </div>
            <div className="space-y-5">
              {paper.sectionB.map((q, idx) => (
                <div key={q.id} className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold text-foreground">
                      B{idx + 1}. {q.question}
                    </p>
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums shrink-0">
                      [{q.marks} Marks]
                    </span>
                  </div>
                  {q.hint && <p className="text-xs text-muted-foreground">Hint: {q.hint}</p>}
                  <textarea
                    rows={3}
                    value={shortAnswers[q.id] || ''}
                    onChange={(e) => setShortAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Write a clear 2–4 line board answer..."
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm resize-y"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Section C: Long Numerical (Typed or Handwritten Photo) */}
          <section className="bg-card border border-border rounded-2xl p-6 space-y-4">
            <div className="border-b border-border pb-3 flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-foreground">
                Section C: Long Numerical / Structured Question ({paper.sectionC.marks} Marks)
              </h3>
            </div>

            <p className="text-sm font-bold text-foreground leading-relaxed">{paper.sectionC.question}</p>

            {paper.sectionC.rubricHints.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Marking Key: {paper.sectionC.rubricHints.join(' · ')}
              </p>
            )}

            <textarea
              rows={5}
              value={longText}
              onChange={(e) => setLongText(e.target.value)}
              placeholder="Type your step-by-step Given, Formula, Calculation, and SI Unit here — OR upload a photo of your handwritten paper below..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm resize-y"
            />

            <div className="flex flex-wrap items-center gap-3" dir="ltr">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-2"
              >
                <Camera size={15} />
                <span>{longPhoto ? 'Replace Handwritten Paper Photo' : 'Upload Handwritten Solution Photo'}</span>
              </button>
              {longPhoto && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="truncate max-w-[200px]">{longPhoto.name}</span>
                  <button
                    type="button"
                    onClick={() => setLongPhoto(null)}
                    className="text-rose-600 dark:text-rose-400 font-semibold"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>

            {longPhoto && (
              <img
                src={longPhoto.previewUrl}
                alt="Handwritten Section C answer"
                className="max-h-60 rounded-xl border border-border object-contain"
              />
            )}

            <div className="pt-2 flex justify-end" dir="ltr">
              <button
                type="button"
                onClick={handleSubmitExam}
                disabled={grading}
                className="px-6 py-3.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center gap-2 hover:bg-primary/90 disabled:opacity-50"
              >
                {grading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>Examiner Grading Complete Paper...</span>
                  </>
                ) : (
                  <>
                    <Send size={17} />
                    <span>Submit Mock Exam for Grading</span>
                  </>
                )}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Final Board Marksheet */}
      {paper && gradeResult && (
        <div ref={marksheetRef} dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
          <div className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-muted-foreground">
                  {boardStandard} · {subject}
                </p>
                <h2 className="text-2xl font-bold text-foreground">{paper.title}</h2>
              </div>

              <div className="text-right tabular-nums">
                <div className="text-3xl font-extrabold text-primary">
                  {gradeResult.totalEarned} / {gradeResult.totalMax}
                </div>
                <div className="text-xs font-semibold text-muted-foreground">
                  {gradeResult.percentage}% · Grade {gradeResult.gradeLabel}
                </div>
              </div>
            </div>

            <p className="text-sm text-foreground leading-relaxed">{gradeResult.examinerSummary}</p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-muted/40 border border-border flex items-center justify-between">
                <span className="font-semibold text-muted-foreground">Section A (MCQs)</span>
                <span className="font-bold text-foreground tabular-nums">
                  {gradeResult.sectionAEarned} / {gradeResult.sectionAMax}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-muted/40 border border-border flex items-center justify-between">
                <span className="font-semibold text-muted-foreground">Section B (Short)</span>
                <span className="font-bold text-foreground tabular-nums">
                  {gradeResult.sectionBResults.reduce((a, b) => a + b.earned, 0)} /{' '}
                  {gradeResult.sectionBResults.reduce((a, b) => a + b.max, 0)}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-muted/40 border border-border flex items-center justify-between">
                <span className="font-semibold text-muted-foreground">Section C (Long)</span>
                <span className="font-bold text-foreground tabular-nums">
                  {gradeResult.sectionCResult.earned} / {gradeResult.sectionCResult.max}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5" dir="ltr">
              <button
                type="button"
                onClick={handleDownloadMarksheet}
                disabled={downloadingPng}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90"
              >
                {downloadingPng ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                <span>Save Marksheet PNG</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaper(null);
                  setGradeResult(null);
                }}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted flex items-center gap-1.5"
              >
                <RotateCcw size={14} />
                <span>New Mock Exam</span>
              </button>
            </div>
          </div>

          {/* Section A Review */}
          <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-foreground">Section A Review</h3>
            <div className="divide-y divide-border">
              {paper.sectionA.map((q, idx) => {
                const chosen = mcqAnswers[q.id];
                const isRight = chosen === q.correctIndex;
                return (
                  <div key={q.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs">
                    <div className="flex items-start gap-2 font-bold text-foreground">
                      {isRight ? (
                        <CheckCircle2 size={15} className="text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle size={15} className="text-rose-500 shrink-0 mt-0.5" />
                      )}
                      <span>
                        A{idx + 1}. {q.question}
                      </span>
                    </div>
                    <p className="text-muted-foreground pl-5">
                      Correct: <strong>{q.options[q.correctIndex]}</strong> — {q.explanation}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section B Breakdown */}
          <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-foreground">Section B Examiner Marking</h3>
            <div className="divide-y divide-border">
              {gradeResult.sectionBResults.map((item, idx) => (
                <div key={item.id || idx} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold text-foreground">
                      B{idx + 1}. {item.question}
                    </p>
                    <span className="text-xs font-bold text-primary tabular-nums shrink-0">
                      {item.earned} / {item.max}
                    </span>
                  </div>
                  <p className="text-xs text-foreground">{item.feedback}</p>
                  {item.modelAnswer && (
                    <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg px-3 py-2">
                      <strong>Model Answer:</strong> {item.modelAnswer}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Section C Long Answer Breakdown */}
          <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet size={18} className="text-primary" />
                <h3 className="text-base font-bold text-foreground">Section C Long Numerical Evaluation</h3>
              </div>
              <span className="text-sm font-extrabold text-primary tabular-nums">
                {gradeResult.sectionCResult.earned} / {gradeResult.sectionCResult.max}
              </span>
            </div>
            <p className="text-sm text-foreground">{gradeResult.sectionCResult.feedback}</p>
            <div className="prose prose-sm dark:prose-invert max-w-none bg-muted/30 rounded-xl p-4 border border-border">
              <Markdown>{gradeResult.sectionCResult.modelSolutionMarkdown}</Markdown>
            </div>

            {gradeResult.revisionAdvice.length > 0 && (
              <div className="pt-2 space-y-1.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Quick Revision Priorities
                </h4>
                <ul className="list-disc list-inside text-xs text-foreground space-y-1">
                  {gradeResult.revisionAdvice.map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
