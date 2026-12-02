import React, { useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import {
  Download,
  FileText,
  GitBranch,
  Loader2,
  Network,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useLanguage, LANGUAGE_OPTIONS, type AppLanguage } from '../hooks/useLanguage';
import { aiService, type MindMapResult } from '../services/ai';
import { showToast } from '../lib/toastBus';

const SUBJECTS = [
  'Physics',
  'Chemistry',
  'Biology',
  'Mathematics',
  'Computer Science',
  'Electrical Engineering',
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
  for (const branch of map.branches) {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(`• ${branch.label}: ${branch.summary.slice(0, 88)}`, 56, y);
    y += 30;
    ctx.fillStyle = '#475569';
    ctx.font = '17px system-ui, sans-serif';
    for (const child of branch.children) {
      ctx.fillText(`   - ${child.label}: ${child.detail.slice(0, 85)}`, 68, y);
      y += 24;
    }
    y += 14;
  }

  return canvas.toDataURL('image/png');
}

export default function MindMapStudio({ embedded = false }: { embedded?: boolean }) {
  const { language } = useLanguage();
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(language);
  const [subject, setSubject] = useState('Biology');
  const [topic, setTopic] = useState('Photosynthesis Light & Dark Reactions');
  const [notesText, setNotesText] = useState('');
  const [fileData, setFileData] = useState<{ base64: string; mimeType: string; name: string } | null>(null);

  const [generating, setGenerating] = useState(false);
  const [mindMap, setMindMap] = useState<MindMapResult | null>(null);
  const [viewMode, setViewMode] = useState<'radial' | 'flowchart'>('radial');
  const [selectedBranchIdx, setSelectedBranchIdx] = useState<number>(0);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const posterRef = useRef<HTMLDivElement | null>(null);
  const isRtl = selectedLang === 'sd' || selectedLang === 'ur';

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

  const handleGenerate = async () => {
    if (!topic.trim() && !notesText.trim() && !fileData) {
      showToast({ variant: 'error', title: 'Input Needed', message: 'Enter a topic, paste notes, or upload a PDF/image.' });
      return;
    }
    setGenerating(true);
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
    } catch {
      // Toast handled in aiService
    } finally {
      setGenerating(false);
    }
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

  const activeBranch = mindMap?.branches[selectedBranchIdx] || mindMap?.branches[0] || null;

  return (
    <div className={embedded ? 'space-y-6' : 'max-w-7xl mx-auto space-y-8'}>
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>Radial Mind-Map + Flowchart</span>
            <span aria-hidden="true">·</span>
            <span>English, سنڌي &amp; اردو</span>
            <span aria-hidden="true">·</span>
            <span>Poster PNG Export</span>
          </div>
          {embedded ? (
            <h2 className="text-2xl font-bold tracking-tight text-foreground">
              Visual Mind-Map &amp; Flowchart Studio
            </h2>
          ) : (
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
              Visual Mind-Map &amp; Flowchart Generator
            </h1>
          )}
          <p className="text-sm text-muted-foreground max-w-2xl">
            Turn any chapter, pasted lecture notes, or uploaded PDF/photo into a clean 1-page visual diagram for fast last-minute exam recall.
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
        {/* Left Controls */}
        <section className="lg:col-span-4 bg-card border border-border rounded-2xl p-6 space-y-5">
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
              Chapter / Topic
            </label>
            <input
              id="mm-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Electromagnetic Induction, Mitosis vs Meiosis"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mm-notes" className="text-xs font-semibold text-muted-foreground">
              Optional Notes Excerpt
            </label>
            <textarea
              id="mm-notes"
              rows={4}
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              placeholder="Paste notes or summary lines..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm resize-none"
            />
          </div>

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
              className="w-full px-4 py-2.5 rounded-xl border border-dashed border-border hover:border-primary/50 bg-muted/20 text-xs font-semibold text-foreground flex items-center justify-center gap-2"
            >
              <Upload size={15} />
              <span>{fileData ? fileData.name : 'Attach Notes Image or PDF (Optional)'}</span>
            </button>
            {fileData && (
              <button
                type="button"
                onClick={() => setFileData(null)}
                className="text-xs text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1"
              >
                <FileText size={13} />
                <span>Clear attached file</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50"
          >
            {generating ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                <span>Mapping Concepts...</span>
              </>
            ) : (
              <>
                <Sparkles size={18} />
                <span>Generate Visual Mind-Map</span>
              </>
            )}
          </button>
        </section>

        {/* Right Visual Canvas */}
        <section className="lg:col-span-8 space-y-5">
          {!mindMap && !generating && (
            <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-3">
              <Network size={36} className="text-primary mx-auto" />
              <h2 className="text-lg font-bold text-foreground">1-Page Study Map Preview</h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Click Generate Visual Mind-Map to see your topic structured as an interactive radial diagram or top-down flowchart.
              </p>
            </div>
          )}

          {generating && (
            <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-3">
              <Loader2 size={32} className="animate-spin text-primary mx-auto" />
              <p className="text-sm font-semibold text-foreground">Organizing key branches &amp; formulas...</p>
            </div>
          )}

          {mindMap && !generating && (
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
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                        viewMode === 'radial' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      <Network size={13} />
                      <span>Radial Map</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('flowchart')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                        viewMode === 'flowchart' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      <GitBranch size={13} />
                      <span>Flowchart</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadPoster}
                    disabled={downloadingPng}
                    className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90"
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
                      {/* Center Hub */}
                      {mindMap.branches.map((branch, idx) => {
                        const total = mindMap.branches.length;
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
                            <g
                              onClick={() => setSelectedBranchIdx(idx)}
                              style={{ cursor: 'pointer' }}
                            >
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

                      {/* Central Topic Pill */}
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

                  {/* Selected Branch Breakdown */}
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
                        {activeBranch.children.map((child, cIdx) => (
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
                    {mindMap.branches.map((branch, bIdx) => {
                      const st = COLOR_STYLES[branch.colorKey] || COLOR_STYLES.sky;
                      return (
                        <div key={bIdx} className={`p-4 rounded-2xl border ${st.border} ${st.bg} space-y-3`}>
                          <div>
                            <h3 className={`text-sm font-bold ${st.text}`}>{branch.label}</h3>
                            <p className="text-xs text-foreground mt-0.5">{branch.summary}</p>
                          </div>
                          <div className="space-y-2">
                            {branch.children.map((child, cIdx) => (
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
        </section>
      </div>
    </div>
  );
}
