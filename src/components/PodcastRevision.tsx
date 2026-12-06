import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileText,
  Headphones,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { useLanguage, LANGUAGE_OPTIONS, type AppLanguage } from '../hooks/useLanguage';
import { aiService, type AudioPodcastResult } from '../services/ai';
import { showToast } from '../lib/toastBus';
import { getGlobalTtsVolume, subscribeGlobalTtsVolume } from '../lib/ttsVolume';

const SUBJECTS = [
  'Biology',
  'Physics',
  'Chemistry',
  'Mathematics',
  'Computer Science',
  'Electrical Engineering',
];

export default function PodcastRevision({ embedded = false }: { embedded?: boolean }) {
  const { language } = useLanguage();
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(language);
  const [subject, setSubject] = useState('Physics');
  const [topic, setTopic] = useState('Newton Laws & Everyday Motion');
  const [notesText, setNotesText] = useState('');
  const [fileData, setFileData] = useState<{ base64: string; mimeType: string; name: string } | null>(null);

  const [generating, setGenerating] = useState(false);
  const [episode, setEpisode] = useState<AudioPodcastResult | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [activeSegIdx, setActiveSegIdx] = useState<number>(-1);
  const [playbackRate, setPlaybackRate] = useState<0.9 | 1 | 1.25>(1);
  const [downloadingWav, setDownloadingWav] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stopFlagRef = useRef(false);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const isRtl = selectedLang === 'sd' || selectedLang === 'ur';

  useEffect(() => {
    return subscribeGlobalTtsVolume((vol) => {
      if (currentAudioRef.current) {
        currentAudioRef.current.volume = vol;
      }
    });
  }, []);

  const stopPlayback = () => {
    stopFlagRef.current = true;
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setActiveSegIdx(-1);
  };

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      showToast({ variant: 'error', title: 'Unsupported File', message: 'Upload a JPG, PNG, WebP, or PDF.' });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showToast({ variant: 'error', title: 'File Too Large', message: 'Please keep the file under 4 MB.' });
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
      showToast({ variant: 'error', title: 'Input Needed', message: 'Enter a topic, paste notes, or attach a PDF/image.' });
      return;
    }
    stopPlayback();
    setGenerating(true);
    try {
      const res = await aiService.generateAudioPodcast({
        topic: topic.trim() || undefined,
        subject,
        notesText: notesText.trim() || undefined,
        base64Data: fileData?.base64,
        mimeType: fileData?.mimeType,
        language: selectedLang,
      });
      setEpisode(res);
    } catch {
      // Handled via aiService toast
    } finally {
      setGenerating(false);
    }
  };

  const speakSingleSegment = async (line: string, speaker: 'Host' | 'Tutor', rate: number): Promise<void> => {
    try {
      const tts = await aiService.synthesizeVoice({
        text: line,
        voiceName: speaker === 'Host' ? 'Puck' : 'Kore',
        style:
          speaker === 'Host'
            ? 'Curious, clear student host asking a quick study question.'
            : 'Warm, patient teacher giving a simple explanation.',
      });
      if (stopFlagRef.current) return;
      if (tts.audioBase64) {
        await new Promise<void>((resolve) => {
          const audio = new Audio(`data:${tts.mimeType || 'audio/wav'};base64,${tts.audioBase64}`);
          audio.playbackRate = rate;
          audio.volume = getGlobalTtsVolume();
          currentAudioRef.current = audio;
          audio.onended = () => resolve();
          audio.onerror = () => resolve();
          void audio.play().catch(() => resolve());
        });
        return;
      }
    } catch {
      // Fall back to Web Speech API
    }

    if (stopFlagRef.current) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      await new Promise<void>((resolve) => {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(line);
        utter.lang = selectedLang === 'sd' ? 'sd-PK' : selectedLang === 'ur' ? 'ur-PK' : 'en-US';
        utter.rate = rate;
        utter.pitch = speaker === 'Host' ? 1.05 : 0.96;
        utter.volume = getGlobalTtsVolume();
        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        window.speechSynthesis.speak(utter);
      });
    }
  };

  const playFromIndex = async (startIdx: number) => {
    if (!episode || episode.segments.length === 0) return;
    stopPlayback();
    stopFlagRef.current = false;
    setIsPlaying(true);

    for (let i = startIdx; i < episode.segments.length; i++) {
      if (stopFlagRef.current) break;
      setActiveSegIdx(i);
      const seg = episode.segments[i];
      await speakSingleSegment(seg.line, seg.speaker, playbackRate);
    }

    if (!stopFlagRef.current) {
      setIsPlaying(false);
      setActiveSegIdx(-1);
    }
  };

  const handleDownloadNotes = () => {
    if (!episode) return;
    const md = [
      `# ${episode.title}`,
      `**${subject} · ${episode.durationLabel}**`,
      '',
      episode.topicSummary,
      '',
      '## Key Takeaways',
      ...episode.keyBullets.map((b) => `- ${b}`),
      '',
      '## Podcast Script',
      ...episode.segments.map((s) => `**${s.speaker}:** ${s.line}`),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `learnova-audio-notes-${Date.now()}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadWav = async () => {
    if (!episode || downloadingWav) return;
    setDownloadingWav(true);
    try {
      const tts = await aiService.synthesizeVoice({
        text: episode.fullSpokenScript,
        voiceName: 'Kore',
        style: 'Warm, clear study revision podcast host summarizing the topic smoothly.',
      });
      if (!tts.audioBase64) {
        showToast({
          variant: 'info',
          title: 'Browser Voice Active',
          message: 'Direct WAV download requires cloud neural voice; downloaded Markdown study script instead.',
        });
        handleDownloadNotes();
        return;
      }
      const link = document.createElement('a');
      link.href = `data:${tts.mimeType || 'audio/wav'};base64,${tts.audioBase64}`;
      link.download = `learnova-podcast-${Date.now()}.wav`;
      link.click();
      showToast({ variant: 'success', title: 'Audio Saved', message: 'Downloaded podcast revision audio.' });
    } catch {
      handleDownloadNotes();
    } finally {
      setDownloadingWav(false);
    }
  };

  return (
    <div className={embedded ? 'space-y-6' : 'max-w-7xl mx-auto space-y-8'}>
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>Host + Tutor 2-Min Dialogue</span>
            <span aria-hidden="true">·</span>
            <span>English, سنڌي &amp; اردو</span>
            <span aria-hidden="true">·</span>
            <span>Speed Control</span>
          </div>
          {embedded ? (
            <h2 className="text-2xl font-bold tracking-tight text-foreground">
              Audio Revision Mini-Podcast
            </h2>
          ) : (
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
              Audio Revision Mini-Podcast
            </h1>
          )}
          <p className="text-sm text-muted-foreground max-w-2xl">
            Convert notes, textbook photos, or PDFs into a brisk 2–3 minute Host &amp; Tutor audio recap you can listen to while commuting or doing quick last-hour revision.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-muted rounded-xl border border-border self-start">
          {LANGUAGE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => {
                stopPlayback();
                setSelectedLang(opt.code);
              }}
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
        {/* Left Setup */}
        <section className="lg:col-span-4 bg-card border border-border rounded-2xl p-6 space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="pod-subject" className="text-xs font-semibold text-muted-foreground">
              Subject
            </label>
            <select
              id="pod-subject"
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
            <label htmlFor="pod-topic" className="text-xs font-semibold text-muted-foreground">
              Topic / Episode Focus
            </label>
            <input
              id="pod-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Organic Functional Groups, Faraday Law"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pod-notes" className="text-xs font-semibold text-muted-foreground">
              Optional Notes Excerpt
            </label>
            <textarea
              id="pod-notes"
              rows={4}
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              placeholder="Paste your study notes..."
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
              <span>{fileData ? fileData.name : 'Upload Notes Image or PDF (Optional)'}</span>
            </button>
            {fileData && (
              <button
                type="button"
                onClick={() => setFileData(null)}
                className="text-xs text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1"
              >
                <FileText size={13} />
                <span>Clear uploaded file</span>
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
                <span>Recording Episode Script...</span>
              </>
            ) : (
              <>
                <Sparkles size={18} />
                <span>Generate Mini-Podcast</span>
              </>
            )}
          </button>
        </section>

        {/* Right Episode Player & Script */}
        <section className="lg:col-span-8 space-y-5">
          {!episode && !generating && (
            <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-3">
              <Headphones size={36} className="text-primary mx-auto" />
              <h2 className="text-lg font-bold text-foreground">Listen &amp; Revise Anywhere</h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Generate a short Host &amp; Tutor episode from your notes, adjust speed from 0.9x to 1.25x, or download the audio and study bullets.
              </p>
            </div>
          )}

          {generating && (
            <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-3">
              <Loader2 size={32} className="animate-spin text-primary mx-auto" />
              <p className="text-sm font-semibold text-foreground">Writing Host &amp; Tutor study dialogue...</p>
            </div>
          )}

          {episode && !generating && (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-5">
              {/* Episode Header & Audio Player Bar */}
              <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {subject} · {episode.durationLabel}
                    </p>
                    <h2 className="text-xl font-bold text-foreground">{episode.title}</h2>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">{episode.topicSummary}</p>

                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border" dir="ltr">
                  {isPlaying ? (
                    <button
                      type="button"
                      onClick={stopPlayback}
                      className="px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-rose-500"
                    >
                      <Square size={14} />
                      <span>Stop Episode</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void playFromIndex(0)}
                      className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90"
                    >
                      <Play size={14} />
                      <span>Play Full Podcast</span>
                    </button>
                  )}

                  <div className="flex items-center gap-1 p-1 bg-muted rounded-xl border border-border">
                    {([0.9, 1, 1.25] as const).map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setPlaybackRate(rate)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${
                          playbackRate === rate ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadNotes}
                    className="px-3.5 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5 ml-auto"
                  >
                    <FileText size={14} />
                    <span>Save Script (.md)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadWav}
                    disabled={downloadingWav}
                    className="px-3.5 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5"
                  >
                    {downloadingWav ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                    <span>Save Audio</span>
                  </button>
                </div>
              </div>

              {/* Conversational Transcript with Active Segment Highlight */}
              <div className="bg-card border border-border rounded-2xl p-6 space-y-3">
                <h3 className="text-sm font-bold text-foreground">Dialogue Transcript (Click any turn to listen)</h3>
                <div className="space-y-2.5">
                  {episode.segments.map((seg, idx) => {
                    const active = idx === activeSegIdx;
                    const isHost = seg.speaker === 'Host';
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => void playFromIndex(idx)}
                        className={`w-full text-left p-4 rounded-xl border transition-all flex items-start gap-3 ${
                          active
                            ? 'border-primary bg-primary/10 shadow-sm'
                            : 'border-border bg-muted/20 hover:bg-muted/40'
                        }`}
                      >
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                            isHost
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {seg.speaker}
                        </span>
                        <span className="text-sm text-foreground leading-relaxed flex-1">{seg.line}</span>
                        <span className="text-muted-foreground shrink-0 mt-1">
                          {active ? <Volume2 size={15} className="text-primary animate-pulse" /> : <Pause size={13} className="opacity-40" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Key Bullets */}
              {episode.keyBullets.length > 0 && (
                <div className="bg-card border border-border rounded-2xl p-6 space-y-2.5">
                  <h3 className="text-sm font-bold text-foreground">Key Exam Takeaways</h3>
                  <ul className="list-disc list-inside text-sm text-muted-foreground space-y-1">
                    {episode.keyBullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
