import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Download,
  FileCode2,
  FileText,
  GitBranch,
  Loader2,
  Maximize2,
  Minimize2,
  Network,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLanguage, LANGUAGE_OPTIONS, type AppLanguage } from '../hooks/useLanguage';
import { aiService, type MindMapResult, type SimulationResult } from '../services/ai';
import { showToast } from '../lib/toastBus';
import { getGlobalTtsVolume, subscribeGlobalTtsVolume } from '../lib/ttsVolume';

const SUBJECTS = [
  'Physics',
  'Biology',
  'Chemistry',
  'Mathematics',
  'Computer Science',
  'Electrical Engineering',
];

const QUICK_SIMULATION_PROMPTS: Array<{ label: string; subject: string; prompt: string }> = [
  {
    label: 'How an Airplane Works',
    subject: 'Physics',
    prompt: 'How an airplane flies: airfoil airflow, Bernoulli lift, thrust, weight, drag, and stall angle of attack',
  },
  {
    label: 'How a Human Heart Pumps',
    subject: 'Biology',
    prompt: 'How the 4-chamber human heart pumps oxygenated and deoxygenated blood with valve opening and heart rate',
  },
  {
    label: 'How a DC Motor Spins',
    subject: 'Electrical Engineering',
    prompt: 'How a DC electric motor rotates using magnetic field, Lorentz force, commutator, and armature current',
  },
  {
    label: 'How Photosynthesis Works',
    subject: 'Biology',
    prompt: 'How sunlight, CO2, and water inside a chloroplast drive electron transport and produce glucose & O2',
  },
  {
    label: 'How a 4-Stroke Engine Works',
    subject: 'Physics',
    prompt: 'How a 4-stroke internal combustion engine cycles through Intake, Compression, Power, and Exhaust strokes',
  },
  {
    label: 'Acid-Base Neutralization',
    subject: 'Chemistry',
    prompt: 'How H+ and OH- ions collide in solution to form water and shift pH across an indicator curve',
  },
];

const COLOR_STYLES: Record<
  'sky' | 'emerald' | 'violet' | 'amber' | 'rose' | 'cyan',
  { stroke: string; border: string; bg: string; text: string }
> = {
  sky: { stroke: '#0284c7', border: 'border-sky-500/40', bg: 'bg-sky-500/10', text: 'text-sky-700 dark:text-sky-300' },
  emerald: { stroke: '#059669', border: 'border-emerald-500/40', bg: 'bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-300' },
  violet: { stroke: '#7c3aed', border: 'border-violet-500/40', bg: 'bg-violet-500/10', text: 'text-violet-700 dark:text-violet-300' },
  amber: { stroke: '#d97706', border: 'border-amber-500/40', bg: 'bg-amber-500/10', text: 'text-amber-700 dark:text-amber-300' },
  rose: { stroke: '#e11d48', border: 'border-rose-500/40', bg: 'bg-rose-500/10', text: 'text-rose-700 dark:text-rose-300' },
  cyan: { stroke: '#0891b2', border: 'border-cyan-500/40', bg: 'bg-cyan-500/10', text: 'text-cyan-700 dark:text-cyan-300' },
};

function renderCanvasPosterFallback(map: MindMapResult): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 980;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(map.title, 56, 72);

  ctx.fillStyle = '#0284c7';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(`Center: ${map.centralConcept}`, 56, 114);

  let y = 175;
  const branches = Array.isArray(map?.branches) ? map.branches : [];
  for (const branch of branches) {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(`• ${branch?.label || 'Concept'}: ${(branch?.summary || '').slice(0, 88)}`, 56, y);
    y += 30;
    ctx.fillStyle = '#475569';
    ctx.font = '17px system-ui, sans-serif';
    const children = Array.isArray(branch?.children) ? branch.children : [];
    for (const child of children) {
      ctx.fillText(`   - ${child?.label || 'Detail'}: ${(child?.detail || '').slice(0, 85)}`, 68, y);
      y += 24;
    }
    y += 14;
  }

  return canvas.toDataURL('image/png');
}

export default function MindMapStudio({ embedded = false }: { embedded?: boolean }) {
  const { language } = useLanguage();
  const [studioMode, setStudioMode] = useState<'mindmap' | 'simulation'>('simulation');
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(language);
  const [subject, setSubject] = useState('Physics');
  const [topic, setTopic] = useState('How an airplane flies (lift, thrust, drag & wing airflow)');
  const [notesText, setNotesText] = useState('');
  const [fileData, setFileData] = useState<{ base64: string; mimeType: string; name: string } | null>(null);

  const [generatingMap, setGeneratingMap] = useState(false);
  const [mindMap, setMindMap] = useState<MindMapResult | null>(null);
  const [viewMode, setViewMode] = useState<'radial' | 'flowchart'>('radial');
  const [selectedBranchIdx, setSelectedBranchIdx] = useState<number>(0);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const [generatingSim, setGeneratingSim] = useState(false);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [simFullscreen, setSimFullscreen] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const posterRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isRtl = selectedLang === 'sd' || selectedLang === 'ur';

  useEffect(() => {
    return subscribeGlobalTtsVolume((vol) => {
      if (audioRef.current) {
        audioRef.current.volume = vol;
      }
    });
  }, []);

  const stopSpeech = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      showToast({ variant: 'error', title: 'Unsupported File', message: 'Upload a JPG, PNG, WebP, or PDF.' });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showToast({ variant: 'error', title: 'File Too Large', message: 'Keep uploaded notes under 4 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      const b64 = url.includes(',') ? url.split(',')[1] : url;
      setFileData({ base64: b64, mimeType: file.type, name: file.name });
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateMindMap = async () => {
    if (!topic.trim() && !notesText.trim() && !fileData) {
      showToast({ variant: 'error', title: 'Input Needed', message: 'Enter a topic, paste notes, or upload a PDF/image.' });
      return;
    }
    setErrorMessage(null);
    setGeneratingMap(true);
    try {
      const result = await aiService.generateMindMap({
        topic: topic.trim() || undefined,
        subject,
        notesText: notesText.trim() || undefined,
        base64Data: fileData?.base64,
        mimeType: fileData?.mimeType,
        language: selectedLang,
      });
      setMindMap(result);
      setSelectedBranchIdx(0);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not generate mind-map right now. Please try again.');
    } finally {
      setGeneratingMap(false);
    }
  };

  const handleGenerateSimulation = async (overrideTopic?: string, overrideSubject?: string) => {
    const targetTopic = (overrideTopic ?? topic).trim();
    const targetSubject = (overrideSubject ?? subject).trim() || 'Physics';
    if (!targetTopic && !notesText.trim()) {
      showToast({
        variant: 'error',
        title: 'Question Needed',
        message: 'Ask how something works (e.g. "How an airplane works") to build a simulation.',
      });
      return;
    }
    stopSpeech();
    setStudioMode('simulation');
    setErrorMessage(null);
    setGeneratingSim(true);
    try {
      const sim = await aiService.generateSimulation({
        topic: targetTopic || undefined,
        subject: targetSubject,
        notesText: notesText.trim() || undefined,
        language: selectedLang,
      });
      setSimulation(sim);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not generate interactive simulation right now. Please try again.');
    } finally {
      setGeneratingSim(false);
    }
  };

  const handleListenExplanation = async () => {
    if (!simulation) return;
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    const text = (simulation.spokenScript || simulation.summary).trim();
    if (!text) return;
    setLoadingAudio(true);
    try {
      const tts = await aiService.synthesizeVoice({
        text: text.slice(0, 1200),
        voiceName: 'Charon',
        style:
          selectedLang === 'sd'
            ? 'Clear, friendly Sindhi science teacher.'
            : selectedLang === 'ur'
              ? 'Clear, friendly Urdu science teacher.'
              : 'Clear, enthusiastic STEM science demonstrator.',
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
      throw new Error('Fallback to browser speech');
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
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

  const handleDownloadSimulationHtml = () => {
    if (!simulation?.simulationHtml) return;
    const blob = new Blob([simulation.simulationHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `learnova-sim-${subject.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}.html`;
    link.click();
    URL.revokeObjectURL(url);
    showToast({ variant: 'success', title: 'Simulation Saved', message: 'Downloaded standalone offline HTML simulation.' });
  };

  const handleDownloadPoster = async () => {
    if (!mindMap || !posterRef.current || downloadingPng) return;
    setDownloadingPng(true);
    let stage: HTMLDivElement | null = null;
    try {
      stage = document.createElement('div');
      Object.assign(stage.style, { position: 'fixed', left: '-99999px', top: '0', width: '1280px' });
      const host = document.createElement('div');
      Object.assign(host.style, {
        width: '1280px',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        padding: '44px',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
      });
      const clone = posterRef.current.cloneNode(true) as HTMLElement;
      clone.dir = isRtl ? 'rtl' : 'ltr';
      clone.querySelectorAll('button').forEach((b) => {
        b.style.display = 'none';
      });
      host.appendChild(clone);
      stage.appendChild(host);
      document.body.appendChild(stage);

      let dataUrl = '';
      try {
        dataUrl = await toPng(host, {
          backgroundColor: '#ffffff',
          width: 1280,
          height: Math.max(host.scrollHeight, 640),
          pixelRatio: 2,
          cacheBust: true,
        });
      } catch {
        dataUrl = '';
      }
      if (!dataUrl || dataUrl.length < 4000) {
        dataUrl = renderCanvasPosterFallback(mindMap);
      }
      const link = document.createElement('a');
      link.download = `learnova-mindmap-${subject.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      showToast({ variant: 'success', title: 'Poster Saved', message: 'Downloaded high-resolution mind-map PNG.' });
    } finally {
      if (stage?.parentNode) stage.parentNode.removeChild(stage);
      setDownloadingPng(false);
    }
  };

  const mindMapBranches = Array.isArray(mindMap?.branches) ? mindMap.branches : [];
  const activeBranch = mindMapBranches[selectedBranchIdx] || mindMapBranches[0] || null;
  const activeBranchChildren = Array.isArray(activeBranch?.children) ? activeBranch.children : [];
  const simKeyPrinciples = Array.isArray(simulation?.keyPrinciples) ? simulation.keyPrinciples : [];
  const simTryExperiments = Array.isArray(simulation?.tryExperiments) ? simulation.tryExperiments : [];
  const isBusy = generatingMap || generatingSim;

  return (
    <div className={embedded ? 'space-y-6' : 'max-w-7xl mx-auto space-y-8'}>
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>Interactive Concept Simulation</span>
            <span aria-hidden="true">·</span>
            <span>Radial Mind-Map &amp; Flowchart</span>
            <span aria-hidden="true">·</span>
            <span>English, سنڌي &amp; اردو</span>
          </div>
          {embedded ? (
            <h2 className="text-2xl font-bold tracking-tight text-foreground text-balance">
              Visual Mind-Map &amp; Concept Simulation Studio
            </h2>
          ) : (
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground text-balance">
              Visual Mind-Map &amp; Concept Simulation Studio
            </h1>
          )}
          <p className="text-sm text-muted-foreground max-w-2xl">
            Ask how anything works—like how an airplane flies or how the heart pumps—to generate a live interactive simulation with sliders, or build a 1-page visual mind-map.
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Controls */}
        <section className="lg:col-span-4 bg-card border border-border rounded-2xl p-6 space-y-5">
          {/* Output Format Switcher */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-muted-foreground block">Output Mode</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-muted rounded-xl border border-border">
              <button
                type="button"
                onClick={() => setStudioMode('simulation')}
                className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  studioMode === 'simulation'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Play size={13} />
                <span>Simulation</span>
              </button>
              <button
                type="button"
                onClick={() => setStudioMode('mindmap')}
                className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  studioMode === 'mindmap'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Network size={13} />
                <span>Mind-Map</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mm-subject" className="text-xs font-semibold text-muted-foreground">
              Subject
            </label>
            <select
              id="mm-subject"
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

          <div className="space-y-1.5">
            <label htmlFor="mm-topic" className="text-xs font-semibold text-muted-foreground">
              {studioMode === 'simulation'
                ? 'Ask How Something Works or Describe Concept'
                : 'Chapter / Topic'}
            </label>
            <input
              id="mm-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={
                studioMode === 'simulation'
                  ? 'e.g. How an airplane works, How a DC motor rotates'
                  : 'e.g. Electromagnetic Induction, Mitosis vs Meiosis'
              }
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
            />
          </div>

          {studioMode === 'simulation' && (
            <div className="space-y-2">
              <span className="text-xs font-semibold text-muted-foreground block">Quick Ideas</span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_SIMULATION_PROMPTS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setSubject(q.subject);
                      setTopic(q.prompt);
                      void handleGenerateSimulation(q.prompt, q.subject);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-[11px] font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="mm-notes" className="text-xs font-semibold text-muted-foreground">
              Optional Notes Excerpt
            </label>
            <textarea
              id="mm-notes"
              rows={3}
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              placeholder="Paste formulas, notes, or key behavior..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm resize-none"
            />
          </div>

          {studioMode === 'mindmap' && (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full px-4 py-2.5 rounded-xl border border-dashed border-border hover:border-primary/50 bg-muted/20 text-xs font-semibold text-foreground flex items-center justify-center gap-2 cursor-pointer"
              >
                <Upload size={15} />
                <span>{fileData ? fileData.name : 'Attach Notes Image or PDF (Optional)'}</span>
              </button>
              {fileData && (
                <button
                  type="button"
                  onClick={() => setFileData(null)}
                  className="text-xs text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <FileText size={13} />
                  <span>Clear attached file</span>
                </button>
              )}
            </div>
          )}

          <div className="space-y-2">
            <button
              type="button"
              onClick={() =>
                studioMode === 'simulation' ? void handleGenerateSimulation() : void handleGenerateMindMap()
              }
              disabled={isBusy}
              className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {isBusy ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>
                    {generatingSim ? 'Building Interactive Simulation...' : 'Mapping Concepts...'}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  <span>
                    {studioMode === 'simulation'
                      ? 'Generate Interactive Simulation'
                      : 'Generate Visual Mind-Map'}
                  </span>
                </>
              )}
            </button>

            {studioMode === 'mindmap' && topic.trim() && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleGenerateSimulation()}
                className="w-full py-2.5 px-4 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Sliders size={14} />
                <span>Simulate This Concept Instead</span>
              </button>
            )}
          </div>
        </section>

        {/* Right Visual Stage */}
        <section className="lg:col-span-8 space-y-5">
          {errorMessage && !isBusy && (
            <div
              role="alert"
              className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <AlertCircle size={18} className="text-rose-500 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-foreground">Generation Failed</p>
                  <p className="text-xs text-muted-foreground">{errorMessage}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  studioMode === 'simulation' ? void handleGenerateSimulation() : void handleGenerateMindMap()
                }
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Try Again</span>
              </button>
            </div>
          )}
          {studioMode === 'simulation' ? (
            <>
              {!simulation && !generatingSim && (
                <div className="bg-card border border-border rounded-2xl p-10 sm:p-12 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                    <Compass size={26} />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h2 className="text-lg font-bold text-foreground">
                      Interactive Concept Simulation Lab
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Ask how any machine, physical law, or biological process works—or click a Quick Idea like{' '}
                      <strong className="text-foreground">How an Airplane Works</strong>—to launch a live controllable canvas.
                    </p>
                  </div>
                </div>
              )}

              {generatingSim && (
                <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-3">
                  <Loader2 size={34} className="animate-spin text-primary mx-auto" />
                  <p className="text-sm font-semibold text-foreground">
                    Engineering physics loop, force vectors &amp; interactive sliders...
                  </p>
                </div>
              )}

              {simulation && !generatingSim && (
                <div className="space-y-5">
                  {/* Simulation Header Toolbar */}
                  <div className="bg-card border border-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5" dir={isRtl ? 'rtl' : 'ltr'}>
                      <p className="text-xs font-semibold text-muted-foreground">
                        {simulation.subject} · Interactive Simulation
                      </p>
                      <h2 className="text-xl font-bold text-foreground truncate">
                        {simulation.title}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleListenExplanation}
                        disabled={loadingAudio}
                        className="px-3.5 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {loadingAudio ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : isSpeaking ? (
                          <VolumeX size={14} />
                        ) : (
                          <Volume2 size={14} />
                        )}
                        <span>{isSpeaking ? 'Stop Voice' : 'Narrate'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadSimulationHtml}
                        className="px-3.5 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileCode2 size={14} />
                        <span>Save HTML</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSimFullscreen((v) => !v)}
                        className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary/90 cursor-pointer"
                      >
                        {simFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                        <span>{simFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Interactive Sandboxed Canvas Frame */}
                  <div
                    className={
                      simFullscreen
                        ? 'fixed inset-0 z-50 bg-slate-950 p-3 sm:p-5 flex flex-col gap-3'
                        : 'bg-card border border-border rounded-2xl overflow-hidden'
                    }
                  >
                    {simFullscreen && (
                      <div className="flex items-center justify-between text-slate-100 px-1">
                        <span className="text-sm font-bold truncate">{simulation.title}</span>
                        <button
                          type="button"
                          onClick={() => setSimFullscreen(false)}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Minimize2 size={13} />
                          <span>Exit Fullscreen</span>
                        </button>
                      </div>
                    )}
                    <iframe
                      title={simulation.title}
                      srcDoc={simulation.simulationHtml}
                      sandbox="allow-scripts"
                      className={
                        simFullscreen
                          ? 'w-full flex-1 rounded-xl border border-slate-800 bg-slate-950'
                          : 'w-full h-[540px] sm:h-[600px] bg-slate-950 block'
                      }
                    />
                  </div>

                  {/* Summary + Principles + Experiments Guide */}
                  <div dir={isRtl ? 'rtl' : 'ltr'} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
                      <h3 className="text-sm font-bold text-foreground">How It Works &amp; Key Principles</h3>
                      <p className="text-xs text-muted-foreground leading-relaxed">{simulation.summary}</p>
                      {simKeyPrinciples.length > 0 && (
                        <ul className="space-y-2 pt-1">
                          {simKeyPrinciples.map((item, idx) => (
                            <li key={idx} className="text-xs text-foreground flex items-start gap-2">
                              <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
                      <h3 className="text-sm font-bold text-foreground">Try These Slider Experiments</h3>
                      {simTryExperiments.length > 0 ? (
                        <ul className="space-y-2">
                          {simTryExperiments.map((tip, idx) => (
                            <li key={idx} className="p-2.5 rounded-xl bg-muted/35 border border-border text-xs text-foreground">
                              {tip}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Move each parameter slider above and observe how velocity, forces, and output motion respond in real time.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {!mindMap && !generatingMap && (
                <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-3">
                  <Network size={36} className="text-primary mx-auto" />
                  <h2 className="text-lg font-bold text-foreground">1-Page Study Map Preview</h2>
                  <p className="text-sm text-muted-foreground max-w-md mx-auto">
                    Click Generate Visual Mind-Map to see your topic structured as an interactive radial diagram or top-down flowchart.
                  </p>
                </div>
              )}

              {generatingMap && (
                <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-3">
                  <Loader2 size={32} className="animate-spin text-primary mx-auto" />
                  <p className="text-sm font-semibold text-foreground">Organizing key branches &amp; formulas...</p>
                </div>
              )}

              {mindMap && !generatingMap && (
                <div ref={posterRef} dir={isRtl ? 'rtl' : 'ltr'} className="space-y-5">
                  {/* Top Controls Bar */}
                  <div className="bg-card border border-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">{subject} · 1-Page Study Map</p>
                      <h2 className="text-xl font-bold text-foreground">{mindMap.title}</h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2" dir="ltr">
                      <div className="flex items-center gap-1 p-1 bg-muted rounded-xl border border-border">
                        <button
                          type="button"
                          onClick={() => setViewMode('radial')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                            viewMode === 'radial' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                          }`}
                        >
                          <Network size={13} />
                          <span>Radial Map</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewMode('flowchart')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                            viewMode === 'flowchart' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                          }`}
                        >
                          <GitBranch size={13} />
                          <span>Flowchart</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleGenerateSimulation(mindMap.centralConcept, subject)}
                        className="px-3.5 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play size={13} />
                        <span>Simulate Topic</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadPoster}
                        disabled={downloadingPng}
                        className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90 cursor-pointer"
                      >
                        {downloadingPng ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                        <span>Save Poster PNG</span>
                      </button>
                    </div>
                  </div>

                  {/* Radial Interactive SVG Mode */}
                  {viewMode === 'radial' ? (
                    <div className="bg-card border border-border rounded-2xl p-4 sm:p-6 space-y-5">
                      <div className="w-full overflow-x-auto" dir="ltr">
                        <svg
                          viewBox="0 0 920 520"
                          className="w-full min-w-[660px] h-auto select-none"
                          role="img"
                          aria-label={mindMap.title}
                        >
                          {mindMapBranches.map((branch, idx) => {
                            const total = Math.max(mindMapBranches.length, 1);
                            const angle = (idx / total) * Math.PI * 2 - Math.PI / 2;
                            const cx = 460;
                            const cy = 260;
                            const bx = cx + Math.cos(angle) * 240;
                            const by = cy + Math.sin(angle) * 165;
                            const style = COLOR_STYLES[branch.colorKey] || COLOR_STYLES.sky;
                            const isSelected = idx === selectedBranchIdx;

                            return (
                              <g key={idx}>
                                <path
                                  d={`M ${cx} ${cy} Q ${(cx + bx) / 2} ${cy}, ${bx} ${by}`}
                                  fill="none"
                                  stroke={style.stroke}
                                  strokeWidth={isSelected ? 3.5 : 2}
                                  strokeOpacity={isSelected ? 1 : 0.55}
                                />
                                <g onClick={() => setSelectedBranchIdx(idx)} style={{ cursor: 'pointer' }}>
                                  <rect
                                    x={bx - 110}
                                    y={by - 32}
                                    width={220}
                                    height={64}
                                    rx={14}
                                    fill={isSelected ? style.stroke : '#ffffff'}
                                    stroke={style.stroke}
                                    strokeWidth={2.5}
                                  />
                                  <foreignObject x={bx - 102} y={by - 26} width={204} height={52}>
                                    <div
                                      style={{
                                        width: '100%',
                                        height: '100%',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        textAlign: 'center',
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        lineHeight: 1.2,
                                        color: isSelected ? '#ffffff' : '#0f172a',
                                        fontFamily: 'system-ui, sans-serif',
                                        overflow: 'hidden',
                                      }}
                                    >
                                      {branch.label}
                                    </div>
                                  </foreignObject>
                                </g>
                              </g>
                            );
                          })}

                          {/* Central Topic Node */}
                          <rect
                            x={345}
                            y={215}
                            width={230}
                            height={90}
                            rx={20}
                            fill="#0f172a"
                            stroke="#38bdf8"
                            strokeWidth={3}
                          />
                          <foreignObject x={355} y={223} width={210} height={74}>
                            <div
                              style={{
                                width: '100%',
                                height: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                textAlign: 'center',
                                fontSize: '14px',
                                fontWeight: 800,
                                lineHeight: 1.25,
                                color: '#ffffff',
                                fontFamily: 'system-ui, sans-serif',
                              }}
                            >
                              {mindMap.centralConcept}
                            </div>
                          </foreignObject>
                        </svg>
                      </div>

                      {activeBranch && (
                        <div
                          className={`p-5 rounded-2xl border ${
                            (COLOR_STYLES[activeBranch.colorKey] || COLOR_STYLES.sky).border
                          } ${(COLOR_STYLES[activeBranch.colorKey] || COLOR_STYLES.sky).bg} space-y-3`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-base font-bold text-foreground">{activeBranch.label}</h3>
                            <span className="text-xs text-muted-foreground">Click any node above to inspect</span>
                          </div>
                          <p className="text-sm text-foreground">{activeBranch.summary}</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            {activeBranchChildren.map((child, cIdx) => (
                              <div key={cIdx} className="p-3.5 rounded-xl bg-card border border-border space-y-1">
                                <p className="text-xs font-bold text-foreground">{child.label}</p>
                                <p className="text-xs text-muted-foreground leading-relaxed">{child.detail}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Top-Down Flowchart Mode */
                    <div className="bg-card border border-border rounded-2xl p-6 space-y-6">
                      <div className="mx-auto max-w-md text-center p-4 rounded-2xl bg-primary text-primary-foreground font-extrabold text-base shadow-sm">
                        {mindMap.centralConcept}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {mindMapBranches.map((branch, bIdx) => {
                          const st = COLOR_STYLES[branch.colorKey] || COLOR_STYLES.sky;
                          const children = Array.isArray(branch?.children) ? branch.children : [];
                          return (
                            <div key={bIdx} className={`p-4 rounded-2xl border ${st.border} ${st.bg} space-y-3`}>
                              <div>
                                <h3 className={`text-sm font-bold ${st.text}`}>{branch.label}</h3>
                                <p className="text-xs text-foreground mt-0.5">{branch.summary}</p>
                              </div>
                              <div className="space-y-2">
                                {children.map((child, cIdx) => (
                                  <div key={cIdx} className="p-2.5 rounded-xl bg-card border border-border text-xs">
                                    <span className="font-bold text-foreground">{child.label}: </span>
                                    <span className="text-muted-foreground">{child.detail}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Quick Recall Tip */}
                  <div className="bg-card border border-border rounded-2xl p-4 text-xs sm:text-sm text-foreground">
                    <strong>Exam Memory Tip:</strong> {mindMap.revisionTip}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
