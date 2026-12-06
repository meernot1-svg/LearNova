import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  FileCheck2,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
  AlertTriangle,
  XCircle,
  BookOpen,
} from 'lucide-react';
import Markdown from 'react-markdown';
import { toPng } from 'html-to-image';
import { aiService, type HandwrittenGradeResult } from '../services/ai';
import { LANGUAGE_OPTIONS, type AppLanguage, useLanguage } from '../hooks/useLanguage';
import { showToast } from '../lib/toastBus';
import { getGlobalTtsVolume, subscribeGlobalTtsVolume } from '../lib/ttsVolume';

const SUBJECT_CHOICES = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Electrical Engineering',
  'Computer Science',
];

const BOARD_STANDARDS = [
  'Sindh Board (BISE / Matric / Inter)',
  'Federal / Punjab / Aga Khan Board',
  'Cambridge O-Level / A-Level',
  'University / Engineering Exam',
];

const MARK_TOTALS = [5, 10, 15, 20, 25, 50, 100];

const ISSUE_META: Record<
  HandwrittenGradeResult['mistakeHighlights'][number]['issueType'],
  { label: string; badgeClass: string; Icon: React.ComponentType<{ size?: number; className?: string }> }
> = {
  'sign-error': {
    label: 'Sign Error (+/-)',
    badgeClass: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30',
    Icon: XCircle,
  },
  'unit-missing': {
    label: 'Missing / Wrong Unit',
    badgeClass: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30',
    Icon: AlertTriangle,
  },
  'formula-error': {
    label: 'Formula Error',
    badgeClass: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30',
    Icon: XCircle,
  },
  'calculation-slip': {
    label: 'Calculation Slip',
    badgeClass: 'text-orange-700 dark:text-orange-300 bg-orange-500/10 border-orange-500/30',
    Icon: AlertTriangle,
  },
  'logic-gap': {
    label: 'Missing Step / Logic',
    badgeClass: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30',
    Icon: AlertTriangle,
  },
  correct: {
    label: 'Step Verified',
    badgeClass: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
    Icon: CheckCircle2,
  },
};

function renderCanvasReportFallback(result: HandwrittenGradeResult, subject: string, isRtl: boolean): string {
  const width = 1200;
  const lineHeight = 32;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const lines: string[] = [
    `Problem: ${result.detectedProblem}`,
    `Marks Earned: ${result.earnedMarks} / ${result.maxMarks} (${result.percentage}% · ${result.gradeLabel})`,
    `Verdict: ${result.examinerVerdict}`,
    '',
    'Criteria Breakdown:',
    ...result.criteriaBreakdown.map((c) => `- ${c.criterion}: ${c.earned}/${c.max} — ${c.note}`),
    '',
    'Step Review:',
    ...result.mistakeHighlights.map((m) => `[${m.stepLabel}] ${m.studentWork} -> ${m.correction}`),
    '',
    '100% Corrected Solution:',
    ...result.correctedSolutionMarkdown.replace(/[#*`]/g, '').split('\n').filter(Boolean),
  ];

  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
  const wrapped: string[] = [];
  for (const rawLine of lines) {
    const words = rawLine.split(/\s+/);
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > width - 128) {
        if (cur) wrapped.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) wrapped.push(cur);
  }

  const height = Math.max(640, 220 + wrapped.length * lineHeight);
  canvas.width = width;
  canvas.height = height;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Learnova Handwritten Examiner · ${subject}`, 64, 72);

  ctx.fillStyle = '#0369a1';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Score: ${result.earnedMarks} / ${result.maxMarks} (${result.percentage}%)`, 64, 114);

  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(64, 140);
  ctx.lineTo(width - 64, 140);
  ctx.stroke();

  ctx.fillStyle = '#1e293b';
  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.textAlign = isRtl ? 'right' : 'left';
  const anchorX = isRtl ? width - 64 : 64;
  let y = 185;
  for (const line of wrapped) {
    ctx.fillText(line, anchorX, y);
    y += lineHeight;
  }
  return canvas.toDataURL('image/png');
}

export default function HandwrittenGrader() {
  const { language } = useLanguage();
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(language);
  const [subject, setSubject] = useState('Mathematics');
  const [boardStandard, setBoardStandard] = useState(BOARD_STANDARDS[0]);
  const [customBoardMode, setCustomBoardMode] = useState(false);
  const [customBoardName, setCustomBoardName] = useState('');
  const [maxMarks, setMaxMarks] = useState(10);
  const [customMarksMode, setCustomMarksMode] = useState(false);
  const [customMarksInput, setCustomMarksInput] = useState('30');
  const [questionText, setQuestionText] = useState('');
  const [photo, setPhoto] = useState<{ base64: string; mimeType: string; name: string; previewUrl: string } | null>(null);

  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HandwrittenGradeResult | null>(null);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const reportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isRtl = selectedLang === 'sd' || selectedLang === 'ur';

  useEffect(() => {
    return subscribeGlobalTtsVolume((vol) => {
      if (audioRef.current) {
        audioRef.current.volume = vol;
      }
    });
  }, []);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please upload a JPG, PNG, or WebP photo of your handwritten work.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Photo size must be under 4 MB for fast grading.');
      return;
    }

    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      if (!base64) {
        setError('Could not read the uploaded image. Please choose another photo.');
        return;
      }
      setPhoto({
        base64,
        mimeType: file.type,
        name: file.name,
        previewUrl: dataUrl,
      });
      setResult(null);
    };
    reader.readAsDataURL(file);
  };

  const stopSpeech = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const handleGrade = async () => {
    if (!photo) {
      setError('Upload or snap a clear photo of your handwritten solution first.');
      return;
    }
    stopSpeech();
    setGrading(true);
    setError(null);
    try {
      const effectiveBoard = customBoardMode
        ? customBoardName.trim() || 'Custom Board / University Exam'
        : boardStandard;
      const parsedCustomMarks = Math.round(Number(customMarksInput));
      const effectiveMarks = customMarksMode
        ? Math.min(500, Math.max(1, Number.isFinite(parsedCustomMarks) ? parsedCustomMarks : 10))
        : maxMarks;

      const graded = await aiService.gradeHandwriting({
        base64Image: photo.base64,
        mimeType: photo.mimeType,
        questionText: questionText.trim() || undefined,
        subject,
        maxMarks: effectiveMarks,
        boardStandard: effectiveBoard,
        language: selectedLang,
      });
      setResult(graded);
    } catch (err: any) {
      setError(err?.message || 'Unable to grade the handwritten solution. Please retry.');
    } finally {
      setGrading(false);
    }
  };

  const handleReadAloud = async () => {
    if (!result) return;
    if (isSpeaking) {
      stopSpeech();
      return;
    }

    const spokenText = `${result.examinerVerdict}. ${result.mistakeHighlights
      .map((m) => `${m.stepLabel}: ${m.correction}`)
      .join('. ')}. ${result.improvementTips.join('. ')}`
      .replace(/[#*`$]+/g, ' ')
      .trim()
      .slice(0, 2600);

    setLoadingAudio(true);
    try {
      const tts = await aiService.synthesizeVoice({
        text: spokenText,
        voiceName: 'Kore',
        style:
          selectedLang === 'sd'
            ? 'Warm, encouraging Sindhi STEM board examiner explaining mistakes clearly.'
            : 'Clear, encouraging STEM examiner reviewing a graded paper.',
      });
      if (tts.audioBase64) {
        const audio = new Audio(`data:${tts.mimeType || 'audio/wav'};base64,${tts.audioBase64}`);
        audio.volume = getGlobalTtsVolume();
        audioRef.current = audio;
        audio.onended = () => setIsSpeaking(false);
        audio.onerror = () => setIsSpeaking(false);
        setIsSpeaking(true);
        await audio.play();
        return;
      }
      throw new Error('No neural audio stream');
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(spokenText);
        utter.lang = selectedLang === 'sd' ? 'sd-PK' : selectedLang === 'ur' ? 'ur-PK' : 'en-US';
        utter.volume = getGlobalTtsVolume();
        utter.onend = () => setIsSpeaking(false);
        utter.onerror = () => setIsSpeaking(false);
        setIsSpeaking(true);
        window.speechSynthesis.speak(utter);
      }
    } finally {
      setLoadingAudio(false);
    }
  };

  const handleDownloadScorecard = async () => {
    if (!result || !reportRef.current || downloadingPng) return;
    setDownloadingPng(true);
    let exportStage: HTMLDivElement | null = null;
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      exportStage = document.createElement('div');
      exportStage.setAttribute('aria-hidden', 'true');
      Object.assign(exportStage.style, {
        position: 'fixed',
        left: '-99999px',
        top: '0',
        width: '1200px',
        pointerEvents: 'none',
        zIndex: '-1',
      });

      const exportHost = document.createElement('div');
      Object.assign(exportHost.style, {
        width: '1200px',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        padding: '48px 56px',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
        boxSizing: 'border-box',
      });

      const clone = reportRef.current.cloneNode(true) as HTMLElement;
      clone.dir = isRtl ? 'rtl' : 'ltr';
      Object.assign(clone.style, {
        backgroundColor: '#ffffff',
        color: '#0f172a',
        boxShadow: 'none',
        border: 'none',
        padding: '0',
        height: 'auto',
        overflow: 'visible',
      });
      const textNodes = [clone, ...Array.from(clone.querySelectorAll('*'))] as HTMLElement[];
      for (const el of textNodes) {
        if (el.tagName.toLowerCase() === 'button') {
          el.style.display = 'none';
          continue;
        }
        el.style.color = '#0f172a';
      }

      exportHost.appendChild(clone);
      exportStage.appendChild(exportHost);
      document.body.appendChild(exportStage);

      const fullHeight = Math.max(exportHost.scrollHeight, 540);
      const commonOpts = {
        backgroundColor: '#ffffff',
        width: 1200,
        height: fullHeight,
        pixelRatio: fullHeight > 2800 ? 1.5 : 2,
        cacheBust: true,
      };

      let dataUrl = '';
      try {
        dataUrl = await toPng(exportHost, commonOpts);
      } catch {
        dataUrl = await toPng(exportHost, { ...commonOpts, skipFonts: true }).catch(() => '');
      }

      if (!dataUrl || dataUrl.length < 4500) {
        dataUrl = renderCanvasReportFallback(result, subject, isRtl);
      }

      const link = document.createElement('a');
      link.download = `learnova-graded-paper-${subject.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();

      showToast({
        variant: 'success',
        title: 'Scorecard Saved',
        message: 'Downloaded high-resolution examiner scorecard PNG.',
      });
    } catch {
      showToast({
        variant: 'error',
        title: 'Download Failed',
        message: 'Could not generate scorecard PNG. Please try again.',
      });
    } finally {
      if (exportStage?.parentNode) exportStage.parentNode.removeChild(exportStage);
      setDownloadingPng(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>Photo to Examiner Marks</span>
            <span aria-hidden="true">·</span>
            <span>Step-by-Step Mistake Audit</span>
            <span aria-hidden="true">·</span>
            <span>English &amp; سنڌي</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            Handwritten Exam &amp; Homework Grader
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Upload a photo of your own handwritten math or science solution on paper. Learnova marks every step like a board examiner, flags exact sign or unit errors, and writes the 100% solution.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-muted rounded-xl border border-border self-start">
          {LANGUAGE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => setSelectedLang(opt.code)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Zone: Paper Upload & Exam Controls */}
        <section className="lg:col-span-5 bg-card border border-border rounded-2xl p-6 space-y-6">
          <div className="space-y-2">
            <label className="text-sm font-semibold text-foreground block">
              1. Upload Handwritten Paper Photo
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleImageUpload}
              className="hidden"
            />

            {!photo ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full border-2 border-dashed border-border hover:border-primary/60 rounded-2xl p-8 flex flex-col items-center justify-center gap-3 bg-muted/20 hover:bg-muted/40 transition-colors text-center"
              >
                <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Camera size={24} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">Click to snap or upload paper photo</p>
                  <p className="text-xs text-muted-foreground mt-1">JPG, PNG, or WebP · Max 4 MB</p>
                </div>
              </button>
            ) : (
              <div className="space-y-3">
                <div className="relative rounded-xl overflow-hidden border border-border bg-muted/30">
                  <img
                    src={photo.previewUrl}
                    alt="Uploaded handwritten student solution"
                    className="w-full max-h-72 object-contain"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate flex items-center gap-1.5">
                    <ImageIcon size={14} />
                    {photo.name}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-medium"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoto(null);
                        setResult(null);
                      }}
                      className="px-2.5 py-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 font-medium"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="grader-subject" className="text-xs font-semibold text-muted-foreground">
                Subject
              </label>
              <select
                id="grader-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground"
              >
                {SUBJECT_CHOICES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="grader-marks" className="text-xs font-semibold text-muted-foreground">
                Maximum Marks
              </label>
              <select
                id="grader-marks"
                value={customMarksMode ? '__custom__' : String(maxMarks)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setCustomMarksMode(true);
                    const n = Math.min(500, Math.max(1, Math.round(Number(customMarksInput) || maxMarks)));
                    setMaxMarks(n);
                  } else {
                    setCustomMarksMode(false);
                    setMaxMarks(Number(val));
                  }
                }}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground tabular-nums"
              >
                {MARK_TOTALS.map((m) => (
                  <option key={m} value={String(m)}>
                    Out of {m} Marks
                  </option>
                ))}
                <option value="__custom__">Custom Marks...</option>
              </select>
              {customMarksMode && (
                <div className="pt-1.5 flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={customMarksInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCustomMarksInput(raw);
                      const num = Math.round(Number(raw));
                      if (Number.isFinite(num) && num >= 1 && num <= 500) {
                        setMaxMarks(num);
                      }
                    }}
                    placeholder="Enter total marks (1 - 500)"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground tabular-nums"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="grader-board" className="text-xs font-semibold text-muted-foreground">
              Marking Standard / Board
            </label>
            <select
              id="grader-board"
              value={customBoardMode ? '__other__' : boardStandard}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__other__') {
                  setCustomBoardMode(true);
                } else {
                  setCustomBoardMode(false);
                  setBoardStandard(val);
                }
              }}
              className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground"
            >
              {BOARD_STANDARDS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
              <option value="__other__">Other Board / Custom Institution...</option>
            </select>
            {customBoardMode && (
              <input
                type="text"
                value={customBoardName}
                onChange={(e) => setCustomBoardName(e.target.value)}
                placeholder="Type your board or university name (e.g. KPK BISE, Balochistan Board, IB, GCSE)..."
                className="mt-1.5 w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground placeholder:text-muted-foreground/60"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="grader-question" className="text-xs font-semibold text-muted-foreground">
              Optional Question Text (helps if paper only shows steps)
            </label>
            <textarea
              id="grader-question"
              rows={3}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="e.g. Find the acceleration of a 4 kg block pulled by 20 N with 4 N friction..."
              className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 resize-none"
            />
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleGrade}
            disabled={grading || !photo}
            className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {grading ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                <span>Inspecting Handwriting &amp; Grading...</span>
              </>
            ) : (
              <>
                <FileCheck2 size={18} />
                <span>Grade Handwritten Work</span>
              </>
            )}
          </button>
        </section>

        {/* Right Zone: Examiner Report & 100% Solution */}
        <section className="lg:col-span-7 space-y-6">
          {!result && !grading && (
            <div className="bg-card border border-border rounded-2xl p-10 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <Upload size={26} />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h2 className="text-lg font-bold text-foreground">Ready for Board-Style Marking</h2>
                <p className="text-sm text-muted-foreground">
                  Upload a clear photo of your handwritten equations, physics numericals, chemical reactions, or homework sheet to receive exact marks breakdown and step-by-step corrections.
                </p>
              </div>
            </div>
          )}

          {grading && (
            <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-4">
              <Loader2 size={34} className="animate-spin text-primary mx-auto" />
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-foreground">Examiner Reviewing Your Steps</h2>
                <p className="text-sm text-muted-foreground">
                  Checking formulas, signs, substitutions, arithmetic, and SI units...
                </p>
              </div>
            </div>
          )}

          {result && !grading && (
            <div ref={reportRef} dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
              {/* Top Scoreboard Card */}
              <div className="bg-card border border-border rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
                  <div className="space-y-1 min-w-0 flex-1">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {subject} · {boardStandard}
                    </p>
                    <h2 className="text-xl font-bold text-foreground leading-snug">
                      {result.detectedProblem}
                    </h2>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <div className="text-3xl font-extrabold text-primary tabular-nums">
                        {result.earnedMarks} / {result.maxMarks}
                      </div>
                      <div className="text-xs font-semibold text-muted-foreground tabular-nums">
                        {result.percentage}% · Grade {result.gradeLabel}
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-sm text-foreground leading-relaxed">{result.examinerVerdict}</p>

                <div className="flex flex-wrap items-center gap-2 pt-1" dir="ltr">
                  <button
                    type="button"
                    onClick={handleReadAloud}
                    disabled={loadingAudio}
                    className="px-3.5 py-2 rounded-xl border border-border bg-muted/50 hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors"
                  >
                    {loadingAudio ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : isSpeaking ? (
                      <VolumeX size={14} />
                    ) : (
                      <Volume2 size={14} />
                    )}
                    <span>{isSpeaking ? 'Stop Audio' : 'Listen to Feedback'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadScorecard}
                    disabled={downloadingPng}
                    className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    {downloadingPng ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                    <span>Save Scorecard PNG</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      stopSpeech();
                      setResult(null);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors ml-auto"
                  >
                    <RotateCcw size={14} />
                    <span>Clear Result</span>
                  </button>
                </div>
              </div>

              {/* Rubric Criteria Breakdown */}
              {result.criteriaBreakdown.length > 0 && (
                <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
                  <h3 className="text-base font-bold text-foreground">Marks Breakdown by Criterion</h3>
                  <div className="space-y-4">
                    {result.criteriaBreakdown.map((item, idx) => {
                      const pct = Math.min(100, Math.round((item.earned / Math.max(1, item.max)) * 100));
                      return (
                        <div key={idx} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="font-semibold text-foreground">{item.criterion}</span>
                            <span className="font-bold text-primary tabular-nums">
                              {item.earned} / {item.max}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-muted overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          {item.note && <p className="text-xs text-muted-foreground">{item.note}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Exact Mistake Highlights */}
              {result.mistakeHighlights.length > 0 && (
                <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
                  <h3 className="text-base font-bold text-foreground">Step-by-Step Mistake Audit</h3>
                  <div className="divide-y divide-border">
                    {result.mistakeHighlights.map((m, idx) => {
                      const meta = ISSUE_META[m.issueType] || ISSUE_META['logic-gap'];
                      const Icon = meta.Icon;
                      return (
                        <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-foreground">{m.stepLabel}</span>
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-xs font-semibold ${meta.badgeClass}`}
                            >
                              <Icon size={13} />
                              <span>{meta.label}</span>
                            </span>
                          </div>
                          {m.studentWork && (
                            <p className="text-xs text-muted-foreground bg-muted/50 rounded-lg px-3 py-2 font-mono">
                              {m.studentWork}
                            </p>
                          )}
                          <p className="text-sm text-foreground leading-relaxed">{m.correction}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 100% Corrected Solution */}
              <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2 text-foreground">
                  <BookOpen size={18} className="text-primary" />
                  <h3 className="text-base font-bold">How to Score 100% (Model Solution)</h3>
                </div>
                <div className="prose prose-sm dark:prose-invert max-w-none text-foreground leading-relaxed">
                  <Markdown>{result.correctedSolutionMarkdown}</Markdown>
                </div>

                {result.improvementTips.length > 0 && (
                  <div className="pt-4 border-t border-border space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Examiner Tips for Next Exam
                    </h4>
                    <ul className="space-y-1.5 text-sm text-foreground list-disc list-inside">
                      {result.improvementTips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
