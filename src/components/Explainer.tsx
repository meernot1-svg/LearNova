import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Loader2,
  AlertCircle,
  Camera,
  FileText,
  X,
  Download,
  Volume2,
  Pause,
  Play,
  Square,
  Calculator,
  BookOpenCheck,
  Languages,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { aiService } from '../services/ai';
import { AppLanguage, LANGUAGE_OPTIONS, useLanguage } from '../hooks/useLanguage';
import { showToast } from '../lib/toastBus';
import { getGlobalTtsVolume, subscribeGlobalTtsVolume } from '../lib/ttsVolume';
import { cn } from '../lib/utils';
import Markdown from 'react-markdown';
import { toPng } from 'html-to-image';

type SpeechLang = 'en' | 'ur' | 'sd';
type SolverMode = 'all' | 'math' | 'homework' | 'diagram';

const SOLVER_MODES: Array<{
  id: SolverMode;
  label: string;
  shortDesc: string;
  instruction: string;
  defaultPrompt: string;
}> = [
  {
    id: 'all',
    label: 'All-in-One Solver',
    shortDesc: 'Math, homework, concepts & diagrams',
    instruction:
      'You are Learnova Homework & Step Solver. Solve math equations, algebra, calculus, physics/chemistry numericals, homework questions (from pasted text or uploaded photos/PDFs), and conceptual or diagram questions clearly. For math or numerical problems, structure the response clearly into Given Data, Formula/Method, Step-by-Step Solution, Final Answer (bolded), and Verification (translate these headings into the requested output language). For conceptual or diagram questions, explain each labeled part and mechanism clearly. Include a valid SVG diagram inside a ```svg block (with explicit viewBox="0 0 560 320" and clear dark text labels on a clean canvas) ONLY when a diagram genuinely helps explain the solution. Do NOT output ```mermaid blocks.',
    defaultPrompt:
      'Analyze the uploaded material carefully. If it contains math equations or homework questions, solve every question completely step-by-step. If it shows a diagram or scientific concept, explain every labeled part and principle clearly.',
  },
  {
    id: 'math',
    label: 'Math & Numericals',
    shortDesc: 'Step-by-step equations, proofs & checks',
    instruction:
      'You are an expert Mathematics & STEM Numerical Tutor. Solve the student’s math equation, word problem, geometry/trigonometry question, calculus problem, or physics/chemistry numerical completely. Always present clear sections for Given Data, Relevant Formula(s), Step-by-Step Working (showing every intermediate step clearly), Final Answer (bolded with correct units), and Quick Verification (translate headings into the requested output language). If helpful for geometry or vectors, include a clean valid ```svg diagram with viewBox="0 0 560 320". Do NOT output ```mermaid blocks.',
    defaultPrompt:
      'Read all mathematical equations, graphs, or numerical problems from the uploaded photo/PDF and solve every single problem completely step-by-step with the final bold answer.',
  },
  {
    id: 'homework',
    label: 'Homework Helper',
    shortDesc: 'Worksheet, short answers & study checks',
    instruction:
      'You are a patient Homework & Assignment Tutor. Read every question from the text, worksheet photo, or PDF and provide complete, accurate, well-structured answers numbered in order. Explain the reasoning behind each answer so the student learns the method, and highlight common mistakes to avoid. Do NOT output ```mermaid blocks.',
    defaultPrompt:
      'Extract every homework question from this uploaded photo or PDF and provide clear, numbered, step-by-step answers and explanations.',
  },
  {
    id: 'diagram',
    label: 'Diagram & Concept',
    shortDesc: 'Labeled breakdown & visual SVG schematic',
    instruction:
      'You are a Visual Science & Concept Tutor. Break down the uploaded diagram or asked topic with clear labeled parts, how the process works step-by-step, real-life examples, and key formulas. Whenever helpful, generate a crisp, labeled visual diagram inside a ```svg block (with explicit viewBox="0 0 560 320", clean white background, and dark legible labels). Do NOT output ```mermaid blocks.',
    defaultPrompt:
      'Identify and explain every labeled component, pathway, and scientific concept shown in this diagram.',
  },
];

const QUICK_STARTERS: Array<{ label: string; mode: SolverMode; lang?: AppLanguage; prompt: string }> = [
  {
    label: 'Quadratic Equation',
    mode: 'math',
    lang: 'en',
    prompt: 'Solve step-by-step: 2x² - 5x - 3 = 0, and verify both roots.',
  },
  {
    label: 'Physics Numerical',
    mode: 'math',
    lang: 'en',
    prompt: 'A 4 kg block accelerates from rest to 18 m/s in 6 s. Find acceleration, net force, and distance covered.',
  },
  {
    label: 'سنڌي حساب (Sindhi Math)',
    mode: 'math',
    lang: 'sd',
    prompt: 'سوال حل ڪريو: جيڪڏهن 3x + 7 = 22 هجي ته x جو قدر ڳوليو ۽ تصديق ڪريو.',
  },
  {
    label: 'سنڌي سائنس (Sindhi Concept)',
    mode: 'diagram',
    lang: 'sd',
    prompt: 'اوهم جو قانون (Ohm’s Law: V = IR) سنڌيءَ ۾ مثال ۽ ڊاياگرام سان سمجهايو.',
  },
];

const SPEECH_LANG_META: Record<SpeechLang, { label: string; bcp47: string; prefixes: string[] }> = {
  en: { label: 'English', bcp47: 'en-US', prefixes: ['en'] },
  ur: { label: 'اردو (Urdu)', bcp47: 'ur-PK', prefixes: ['ur'] },
  sd: { label: 'سنڌي (Sindhi)', bcp47: 'sd-PK', prefixes: ['sd', 'ur', 'ar'] },
};

function sanitizeSvgToDataUrl(rawSvg: string): string | null {
  try {
    const trimmed = rawSvg.trim();
    if (!trimmed.toLowerCase().includes('<svg')) return null;
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    const svgEl = doc.documentElement;
    if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return null;

    const blockedTags = svgEl.querySelectorAll('script, foreignObject, iframe, object, embed, link, meta');
    blockedTags.forEach((node) => node.remove());

    const allEls = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
    for (const el of allEls) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if ((name === 'href' || name === 'xlink:href') && (val.startsWith('javascript:') || val.startsWith('data:text/html'))) {
          el.removeAttribute(attr.name);
        }
      }
    }

    if (!svgEl.getAttribute('xmlns')) {
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!svgEl.getAttribute('viewBox')) {
      const w = svgEl.getAttribute('width') || '560';
      const h = svgEl.getAttribute('height') || '320';
      svgEl.setAttribute('viewBox', `0 0 ${parseInt(w, 10) || 560} ${parseInt(h, 10) || 320}`);
    }

    const serialized = new XMLSerializer().serializeToString(svgEl);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
  } catch {
    return null;
  }
}

function cleanTextForSpeech(markdown: string): string {
  return markdown
    .replace(/```(?:mermaid|svg|[\w-]*)[\s\S]*?```/gi, ' Diagram shown on screen. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechChunks(text: string, maxLen = 220): string[] {
  if (!text) return [];
  const sentences = text.split(/(?<=[.!?؟۔\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    if ((current + ' ' + trimmed).trim().length <= maxLen) {
      current = (current + ' ' + trimmed).trim();
    } else {
      if (current) chunks.push(current);
      if (trimmed.length <= maxLen) {
        current = trimmed;
      } else {
        const words = trimmed.split(/\s+/);
        let part = '';
        for (const w of words) {
          if ((part + ' ' + w).trim().length <= maxLen) {
            part = (part + ' ' + w).trim();
          } else {
            if (part) chunks.push(part);
            part = w;
          }
        }
        current = part;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function detectPromptLanguage(text: string): AppLanguage | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (
    /\b(in\s+sindhi|sindhi\s+m[ei]n?|sindhi\s+translation|translate\s+to\s+sindhi)\b/i.test(trimmed) ||
    /سنڌي[ءَ]?\s*(۾|تي)/.test(trimmed)
  ) {
    return 'sd';
  }
  if (/\b(in\s+urdu|urdu\s+m[ei]n?|translate\s+to\s+urdu)\b/i.test(trimmed) || /اردو\s*میں/.test(trimmed)) {
    return 'ur';
  }
  if (/[ڌڏڳڱڄڃڇڦڀٿٽٺڊڍڙڻڪ۽ھ]/.test(trimmed) || /(آهي|ٿو|ٿي|ڪريو|سمجهايو|ڳوليو|جيڪڏهن|هجي)/.test(trimmed)) {
    return 'sd';
  }
  if (/[ےںٹڈڑ]/.test(trimmed) || /(کیجئے|سمجھائیں|ہے|ہیں|میں|اور|کیا)/.test(trimmed)) {
    return 'ur';
  }
  return null;
}

function renderCanvasStudySheetFallback(params: {
  kicker: string;
  question: string;
  markdownText: string;
  isRtl: boolean;
}): string {
  const width = 1600;
  const paddingX = 88;
  const maxWidth = width - paddingX * 2;
  const cleanedBody = params.markdownText
    .replace(/```svg[\s\S]*?```/gi, '[Visual Diagram Rendered in App]')
    .replace(/```[\w-]*\n([\s\S]*?)```/g, '$1')
    .replace(/[*_`>#]/g, '')
    .replace(/\r/g, '');

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return '';

  const wrapParagraph = (line: string, font: string): string[] => {
    mCtx.font = font;
    if (!line.trim()) return [''];
    const words = line.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (mCtx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  const bodyFont = '400 28px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const titleFont = '800 34px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const kickerFont = '700 22px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';

  const qLines = wrapParagraph(params.question, titleFont);
  const bodyLines = cleanedBody.split('\n').flatMap((raw) => wrapParagraph(raw, bodyFont));

  const lineHeight = 44;
  const qLineHeight = 46;
  const headerH = 120 + qLines.length * qLineHeight + 36;
  const height = Math.min(12000, Math.max(760, headerH + bodyLines.length * lineHeight + 120));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, headerH);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(paddingX, headerH);
  ctx.lineTo(width - paddingX, headerH);
  ctx.stroke();

  ctx.direction = params.isRtl ? 'rtl' : 'ltr';
  ctx.textAlign = params.isRtl ? 'right' : 'left';
  const anchorX = params.isRtl ? width - paddingX : paddingX;

  ctx.fillStyle = '#475569';
  ctx.font = kickerFont;
  ctx.fillText(params.kicker, anchorX, 74);

  ctx.fillStyle = '#0f172a';
  ctx.font = titleFont;
  let y = 124;
  for (const ql of qLines) {
    ctx.fillText(ql, anchorX, y);
    y += qLineHeight;
  }

  ctx.font = bodyFont;
  ctx.fillStyle = '#0f172a';
  y = headerH + 64;
  for (const bl of bodyLines) {
    if (y > height - 60) break;
    if (bl) ctx.fillText(bl, anchorX, y);
    y += lineHeight;
  }

  return canvas.toDataURL('image/png');
}

export default function Explainer() {
  const { language } = useLanguage();
  const navigate = useNavigate();

  const [solverMode, setSolverMode] = useState<SolverMode>('all');
  const [explainLang, setExplainLang] = useState<AppLanguage>(language);
  const [autoDetectLang, setAutoDetectLang] = useState<boolean>(true);
  const [resolvedResultLang, setResolvedResultLang] = useState<AppLanguage>(language);
  const [prompt, setPrompt] = useState('');
  const [submittedPrompt, setSubmittedPrompt] = useState('');
  const [fileData, setFileData] = useState<{ b64: string; mime: string; name: string } | null>(null);
  const [explanation, setExplanation] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadingImg, setDownloadingImg] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const cloudAudioRef = useRef<HTMLAudioElement | null>(null);

  const [speechLang, setSpeechLang] = useState<SpeechLang>(() =>
    language === 'sd' ? 'sd' : language === 'ur' || language === 'ur-latn' ? 'ur' : 'en'
  );
  const [speechRate, setSpeechRate] = useState<number>(1);
  const [speechState, setSpeechState] = useState<'idle' | 'loading' | 'speaking' | 'paused'>('idle');
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const speechSessionRef = useRef<number>(0);

  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const activeOutputLang = explanation ? resolvedResultLang : explainLang;
  const isRtlOutput = activeOutputLang === 'sd' || activeOutputLang === 'ur';
  const promptDetectedLang = autoDetectLang ? detectPromptLanguage(prompt) : null;

  useEffect(() => {
    setExplainLang(language);
    if (!explanation) {
      setResolvedResultLang(language);
    }
  }, [language]);

  useEffect(() => {
    setSpeechLang(activeOutputLang === 'sd' ? 'sd' : activeOutputLang === 'ur' || activeOutputLang === 'ur-latn' ? 'ur' : 'en');
  }, [activeOutputLang]);

  useEffect(() => {
    if (speechSupported) {
      const loadVoices = () => setAvailableVoices(window.speechSynthesis.getVoices());
      loadVoices();
      window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
      return () => {
        window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
        speechSessionRef.current += 1;
        window.speechSynthesis.cancel();
        if (cloudAudioRef.current) {
          cloudAudioRef.current.pause();
          cloudAudioRef.current = null;
        }
      };
    }
    return () => {
      speechSessionRef.current += 1;
      if (cloudAudioRef.current) {
        cloudAudioRef.current.pause();
        cloudAudioRef.current = null;
      }
    };
  }, [speechSupported]);

  useEffect(() => {
    return subscribeGlobalTtsVolume((vol) => {
      if (cloudAudioRef.current) {
        cloudAudioRef.current.volume = vol;
      }
    });
  }, []);

  const stopSpeech = () => {
    speechSessionRef.current += 1;
    if (cloudAudioRef.current) {
      cloudAudioRef.current.pause();
      cloudAudioRef.current.currentTime = 0;
      cloudAudioRef.current = null;
    }
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
    setSpeechState('idle');
  };

  const pickVoiceForLang = (lang: SpeechLang): SpeechSynthesisVoice | null => {
    const meta = SPEECH_LANG_META[lang];
    for (const prefix of meta.prefixes) {
      const exact = availableVoices.find((v) => v.lang.toLowerCase() === meta.bcp47.toLowerCase());
      if (exact && prefix === meta.prefixes[0]) return exact;
      const partial = availableVoices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      if (partial) return partial;
    }
    return null;
  };

  const startBrowserSpeech = (cleanedText: string, sessionId: number) => {
    if (!speechSupported) {
      setSpeechState('idle');
      setSpeechNotice('Read Aloud is not supported in this browser.');
      return;
    }

    const chunks = splitSpeechChunks(cleanedText);
    if (chunks.length === 0) {
      setSpeechState('idle');
      setSpeechNotice('No readable text found in this explanation.');
      return;
    }

    window.speechSynthesis.cancel();
    const matchedVoice = pickVoiceForLang(speechLang);
    const meta = SPEECH_LANG_META[speechLang];
    if (speechLang === 'sd' && (!matchedVoice || !matchedVoice.lang.toLowerCase().startsWith('sd'))) {
      setSpeechNotice(
        matchedVoice
          ? `Reading with browser ${matchedVoice.lang} voice (no native Sindhi OS voice installed).`
          : 'No native Sindhi OS voice installed; using browser default speech engine.'
      );
    }

    const speakChunkAt = (index: number, useDefaultVoiceFallback = false) => {
      if (speechSessionRef.current !== sessionId) return;
      if (index >= chunks.length) {
        setSpeechState('idle');
        return;
      }

      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      if (!useDefaultVoiceFallback) {
        utterance.lang = matchedVoice?.lang || meta.bcp47;
        if (matchedVoice) utterance.voice = matchedVoice;
      }
      utterance.rate = speechRate;
      utterance.volume = getGlobalTtsVolume();

      utterance.onend = () => {
        if (speechSessionRef.current === sessionId) {
          speakChunkAt(index + 1, useDefaultVoiceFallback);
        }
      };
      utterance.onerror = () => {
        if (speechSessionRef.current !== sessionId) return;
        if (!useDefaultVoiceFallback) {
          setSpeechNotice('Switched to browser default voice engine.');
          speakChunkAt(index, true);
          return;
        }
        setSpeechState('idle');
        setSpeechNotice('Read Aloud is unavailable on this browser speech engine.');
      };

      window.speechSynthesis.speak(utterance);
    };

    setSpeechState('speaking');
    speakChunkAt(0);
  };

  const handleReadAloud = async () => {
    if (!explanation.trim() || speechState === 'loading') return;

    if (cloudAudioRef.current) {
      if (speechState === 'paused') {
        cloudAudioRef.current.playbackRate = speechRate;
        await cloudAudioRef.current.play().catch(() => {});
        setSpeechState('speaking');
        return;
      }
      if (speechState === 'speaking') {
        cloudAudioRef.current.pause();
        setSpeechState('paused');
        return;
      }
    }

    if (speechSupported) {
      if (speechState === 'paused') {
        window.speechSynthesis.resume();
        setSpeechState('speaking');
        return;
      }
      if (speechState === 'speaking') {
        window.speechSynthesis.pause();
        setSpeechState('paused');
        return;
      }
    }

    setSpeechNotice(null);
    const cleaned = cleanTextForSpeech(explanation);
    if (!cleaned) {
      setSpeechNotice('No readable text found in this explanation.');
      return;
    }

    const sessionId = speechSessionRef.current + 1;
    speechSessionRef.current = sessionId;

    // Prefer Cloud Neural Voice TTS for Sindhi & Urdu for natural pronunciation
    if (speechLang === 'sd' || speechLang === 'ur') {
      setSpeechState('loading');
      try {
        const ttsText = cleaned.slice(0, 2600);
        const res = await aiService.synthesizeVoice({
          text: ttsText,
          voiceName: 'Kore',
          style:
            speechLang === 'sd'
              ? 'Warm, clear Sindhi STEM teacher reading a math and science explanation naturally.'
              : 'Warm, clear Urdu STEM teacher reading an explanation naturally.',
        });
        if (speechSessionRef.current !== sessionId) return;
        if (res.audioBase64) {
          const audio = new Audio(`data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`);
          audio.playbackRate = speechRate;
          audio.volume = getGlobalTtsVolume();
          cloudAudioRef.current = audio;
          audio.onended = () => {
            if (speechSessionRef.current === sessionId) {
              cloudAudioRef.current = null;
              setSpeechState('idle');
            }
          };
          audio.onerror = () => {
            if (speechSessionRef.current === sessionId) {
              cloudAudioRef.current = null;
              startBrowserSpeech(cleaned, sessionId);
            }
          };
          await audio.play();
          setSpeechState('speaking');
          return;
        }
      } catch {
        // Fallback seamlessly to browser Read Aloud below
      }
      if (speechSessionRef.current !== sessionId) return;
    }

    startBrowserSpeech(cleaned, sessionId);
  };

  // High-resolution unclipped PNG export (in-flow host inside offscreen stage + canvas fallback)
  const handleDownload = async () => {
    if (!outputRef.current || !explanation.trim() || downloadingImg) return;
    setDownloadingImg(true);

    let exportStage: HTMLDivElement | null = null;
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      const exportLang = explanation ? resolvedResultLang : explainLang;
      const exportRtl = exportLang === 'sd' || exportLang === 'ur';
      const modeLabel = SOLVER_MODES.find((m) => m.id === solverMode)?.label || 'AI Solver';
      const langMeta = LANGUAGE_OPTIONS.find((l) => l.code === exportLang) || LANGUAGE_OPTIONS[0];
      const questionLine =
        submittedPrompt.trim() || (fileData ? `Uploaded material: ${fileData.name}` : 'Study Solution');
      const kickerText = `Learnova Study Sheet · ${modeLabel} · ${langMeta.nativeLabel}`;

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
        position: 'relative',
        left: '0',
        top: '0',
        width: '1200px',
        margin: '0',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        padding: '56px 64px',
        fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
        boxSizing: 'border-box',
      });

      const headerBar = document.createElement('div');
      Object.assign(headerBar.style, {
        borderBottom: '2px solid #e2e8f0',
        paddingBottom: '20px',
        marginBottom: '28px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '24px',
      });

      const titleCol = document.createElement('div');
      titleCol.style.width = '100%';
      const kicker = document.createElement('div');
      kicker.textContent = kickerText;
      Object.assign(kicker.style, {
        fontSize: '13px',
        fontWeight: '700',
        color: '#475569',
        marginBottom: '8px',
      });

      const qTitle = document.createElement('div');
      qTitle.textContent = questionLine.length > 180 ? `${questionLine.slice(0, 180)}...` : questionLine;
      qTitle.dir = exportRtl ? 'rtl' : 'ltr';
      Object.assign(qTitle.style, {
        fontSize: '22px',
        fontWeight: '800',
        lineHeight: '1.4',
        color: '#0f172a',
      });
      titleCol.appendChild(kicker);
      titleCol.appendChild(qTitle);
      headerBar.appendChild(titleCol);
      exportHost.appendChild(headerBar);

      const contentClone = outputRef.current.cloneNode(true) as HTMLElement;
      contentClone.dir = exportRtl ? 'rtl' : 'ltr';
      Object.assign(contentClone.style, {
        height: 'auto',
        maxHeight: 'none',
        minHeight: '0',
        overflow: 'visible',
        border: 'none',
        padding: '0',
        margin: '0',
        backgroundColor: '#ffffff',
        boxShadow: 'none',
        color: '#0f172a',
        fontSize: '18px',
        lineHeight: '1.8',
      });

      // Inline any data:image/svg+xml diagrams as real <svg> elements so foreignObject renders them crisply
      const svgImgs = Array.from(contentClone.querySelectorAll('img[src^="data:image/svg+xml,"]')) as HTMLImageElement[];
      for (const imgEl of svgImgs) {
        try {
          const encoded = imgEl.getAttribute('src')?.split(',')[1] || '';
          const decodedSvg = decodeURIComponent(encoded);
          const doc = new DOMParser().parseFromString(decodedSvg, 'image/svg+xml');
          const svgNode = doc.documentElement;
          if (svgNode && svgNode.tagName.toLowerCase() === 'svg') {
            if (!svgNode.getAttribute('width')) svgNode.setAttribute('width', '560');
            if (!svgNode.getAttribute('height')) svgNode.setAttribute('height', '320');
            svgNode.setAttribute('style', 'max-width:100%;height:auto;display:block;margin:0 auto;');
            imgEl.replaceWith(document.importNode(svgNode, true));
          }
        } catch {
          // Leave original <img> if SVG inline decode fails
        }
      }

      // Normalize typography and colors explicitly for reliable high-contrast print output
      const allNodes = [contentClone, ...Array.from(contentClone.querySelectorAll('*'))] as HTMLElement[];
      for (const node of allNodes) {
        const tag = node.tagName.toLowerCase();
        if (tag === 'pre') {
          Object.assign(node.style, {
            backgroundColor: '#0f172a',
            color: '#f8fafc',
            padding: '18px 20px',
            borderRadius: '12px',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            marginBottom: '16px',
          });
        } else if (tag === 'code' && node.parentElement?.tagName.toLowerCase() !== 'pre') {
          Object.assign(node.style, {
            backgroundColor: '#f1f5f9',
            color: '#0f172a',
            padding: '2px 6px',
            borderRadius: '6px',
            fontFamily: 'monospace',
          });
        } else if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
          Object.assign(node.style, {
            color: '#0f172a',
            fontWeight: '700',
            marginTop: '18px',
            marginBottom: '10px',
            fontSize: tag === 'h1' ? '24px' : tag === 'h2' ? '21px' : '19px',
          });
        } else if (tag === 'p') {
          Object.assign(node.style, {
            color: '#0f172a',
            marginBottom: '12px',
          });
        } else if (tag === 'ul' || tag === 'ol') {
          Object.assign(node.style, {
            color: '#0f172a',
            marginBottom: '14px',
            paddingInlineStart: '28px',
          });
        } else if (tag !== 'img' && tag !== 'svg' && !node.closest('svg') && !node.closest('pre')) {
          node.style.color = '#0f172a';
        }
      }

      exportHost.appendChild(contentClone);
      exportStage.appendChild(exportHost);
      document.body.appendChild(exportStage);

      // Ensure any regular images have decoded before rasterizing
      const remainingImgs = Array.from(exportHost.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(
        remainingImgs.map(async (img) => {
          if (typeof img.decode === 'function') {
            await img.decode().catch(() => {});
          }
        })
      );

      const fullHeight = Math.max(
        exportHost.scrollHeight,
        Math.ceil(exportHost.getBoundingClientRect().height),
        420
      );
      const safeRatio = fullHeight > 3600 ? 1.5 : fullHeight > 2000 ? 2 : 2.5;
      const commonCaptureOptions = {
        backgroundColor: '#ffffff',
        width: 1200,
        height: fullHeight,
        pixelRatio: safeRatio,
        cacheBust: true,
        style: {
          position: 'static',
          left: '0',
          top: '0',
          margin: '0',
          transform: 'none',
        },
      };

      let dataUrl = '';
      try {
        dataUrl = await toPng(exportHost, commonCaptureOptions);
      } catch {
        dataUrl = await toPng(exportHost, { ...commonCaptureOptions, skipFonts: true }).catch(() => '');
      }

      // Guard against browser font-CORS or foreignObject producing a tiny/empty PNG
      if (!dataUrl || dataUrl.length < 4500) {
        const retriedNoFonts = await toPng(exportHost, { ...commonCaptureOptions, skipFonts: true }).catch(() => '');
        if (retriedNoFonts && retriedNoFonts.length >= 4500) {
          dataUrl = retriedNoFonts;
        } else {
          dataUrl = renderCanvasStudySheetFallback({
            kicker: kickerText,
            question: questionLine,
            markdownText: explanation,
            isRtl: exportRtl,
          });
        }
      }

      if (!dataUrl) {
        throw new Error('Could not generate image data.');
      }

      const link = document.createElement('a');
      link.download = `learnova-solution-${exportLang}-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();

      showToast({
        variant: 'success',
        title: 'High-Res Image Saved',
        message: 'Downloaded crisp PNG study sheet.',
      });
    } catch (err) {
      console.error('Download failed', err);
      showToast({
        variant: 'error',
        title: 'Image Export Failed',
        message: 'Could not render the PNG image. Please try again.',
      });
    } finally {
      if (exportStage && exportStage.parentNode) {
        exportStage.parentNode.removeChild(exportStage);
      }
      setDownloadingImg(false);
    }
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

  const handleExplain = async (
    overridePrompt?: string,
    overrideMode?: SolverMode,
    overrideLang?: AppLanguage,
    options?: { forceLanguage?: boolean; translateToSindhi?: boolean }
  ) => {
    const activeMode = overrideMode || solverMode;
    const activeLang = overrideLang || explainLang;
    const activePrompt = (overridePrompt !== undefined ? overridePrompt : prompt).trim();

    if ((!activePrompt && !fileData) || loading) return;
    stopSpeech();
    setLoading(true);
    setErrorMsg(null);
    setSpeechNotice(null);

    const modeConfig = SOLVER_MODES.find((m) => m.id === activeMode) || SOLVER_MODES[0];
    const finalPrompt = activePrompt || modeConfig.defaultPrompt;
    setSubmittedPrompt(finalPrompt);

    try {
      const res = await aiService.explainWithLanguage({
        prompt: finalPrompt,
        base64Image: fileData?.b64,
        mimeType: fileData?.mime,
        instruction: modeConfig.instruction,
        language: activeLang,
        autoDetectLanguage: options?.forceLanguage ? false : autoDetectLang,
        translateToSindhi: options?.translateToSindhi === true,
      });
      setExplanation(res.text);
      const detected = res.detectedLanguage;
      if (detected === 'sd' || detected === 'ur' || detected === 'ur-latn' || detected === 'en') {
        setResolvedResultLang(detected);
        if (autoDetectLang && !options?.forceLanguage) {
          setExplainLang(detected);
        }
      } else {
        setResolvedResultLang(activeLang);
      }
    } catch (error: any) {
      console.error('Explainer Error:', error);
      setErrorMsg(error?.message || 'Unable to solve or explain this material right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card border border-border rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Calculator size={22} />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground">
              Homework &amp; Step Solver
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Solve math equations, physics numericals, worksheets, and diagrams step-by-step in English, سنڌي (Sindhi), or اردو.
            </p>
          </div>
        </div>

        {/* Integrated Explanation Language Selector + Auto-Detect Toggle */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoDetectLang((v) => !v)}
            title="Automatically detect Sindhi or Urdu from your question"
            className={cn(
              'px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0',
              autoDetectLang
                ? 'bg-primary/10 border-primary text-foreground'
                : 'bg-muted border-border text-muted-foreground hover:text-foreground'
            )}
          >
            <Languages size={13} />
            <span>Auto-Detect: {autoDetectLang ? 'ON' : 'OFF'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-muted rounded-xl border border-border">
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => {
                  stopSpeech();
                  setExplainLang(opt.code);
                  if (explanation.trim() && (submittedPrompt.trim() || prompt.trim() || fileData)) {
                    handleExplain(submittedPrompt || prompt, solverMode, opt.code, {
                      forceLanguage: true,
                      translateToSindhi: opt.code === 'sd',
                    });
                  }
                }}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                  explainLang === opt.code
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {opt.code === 'sd' ? 'سنڌي (Sindhi)' : opt.code === 'ur' ? 'اردو' : opt.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Upload + Mode + Question Input */}
        <div className="lg:col-span-5 space-y-4">
          {/* Upload Dropzone */}
          <div
            className="bg-muted/40 border-2 border-dashed border-border rounded-2xl flex flex-col items-center justify-center p-5 min-h-[210px] relative overflow-hidden group cursor-pointer hover:border-primary/50 transition-colors"
            onClick={() => document.getElementById('file-upload')?.click()}
          >
            {fileData ? (
              fileData.mime === 'application/pdf' ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-16 h-16 rounded-2xl bg-red-500/10 text-red-500 flex items-center justify-center">
                    <FileText size={32} />
                  </div>
                  <p className="font-semibold text-sm text-center max-w-[240px] truncate">{fileData.name}</p>
                </div>
              ) : (
                <img
                  src={`data:${fileData.mime};base64,${fileData.b64}`}
                  className="max-h-[200px] w-full object-contain rounded-xl"
                  alt="Uploaded homework or diagram"
                />
              )
            ) : (
              <>
                <div className="w-12 h-12 rounded-full bg-background flex items-center justify-center text-muted-foreground group-hover:scale-105 transition-transform mb-3 shadow-sm">
                  <Camera size={22} />
                </div>
                <p className="font-semibold text-sm mb-1 text-foreground">
                  Upload Math Photo, Worksheet, or Diagram
                </p>
                <p className="text-xs text-muted-foreground">Optional · PNG, JPG, or PDF supported</p>
              </>
            )}
            <input
              type="file"
              id="file-upload"
              hidden
              onChange={handleFileChange}
              accept="image/*,application/pdf"
            />
            {fileData && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFileData(null);
                }}
                aria-label="Remove uploaded file"
                className="absolute top-3 right-3 p-1.5 bg-red-500/10 text-red-500 rounded-full hover:bg-red-500 hover:text-white transition-colors z-20"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {/* Solver Card */}
          <div className="bg-card border border-border p-5 rounded-2xl shadow-sm space-y-4">
            {/* Solver Mode Tabs */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-muted-foreground block">Solver Mode</span>
              <div className="grid grid-cols-2 gap-1.5">
                {SOLVER_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSolverMode(m.id)}
                    className={cn(
                      'px-3 py-2 rounded-xl border text-left transition-colors',
                      solverMode === m.id
                        ? 'bg-primary/10 border-primary text-foreground'
                        : 'bg-muted/30 border-border text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <p className="text-xs font-semibold truncate">{m.label}</p>
                    <p className="text-[11px] opacity-75 truncate">{m.shortDesc}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Problem / Prompt Textarea */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="explainer-prompt" className="text-xs font-semibold text-muted-foreground">
                  {explainLang === 'sd'
                    ? 'سوال يا حساب لکو (سنڌي يا انگريزي ۾)'
                    : 'Math Problem, Homework Question, or Concept'}
                </label>
                <div className="flex items-center gap-2">
                  {promptDetectedLang && (
                    <span className="text-[11px] font-semibold text-primary">
                      Detected: {promptDetectedLang === 'sd' ? 'سنڌي (Sindhi)' : 'اردو (Urdu)'}
                    </span>
                  )}
                  {prompt && (
                    <button
                      type="button"
                      onClick={() => setPrompt('')}
                      className="text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <textarea
                id="explainer-prompt"
                rows={4}
                dir={isRtlOutput || promptDetectedLang === 'sd' || promptDetectedLang === 'ur' ? 'rtl' : 'ltr'}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleExplain();
                  }
                }}
                placeholder={
                  explainLang === 'sd'
                    ? 'مثال: 2x + 6 = 18 حل ڪريو، يا پنهنجو فزڪس/سائنس جو سوال لکو...'
                    : 'Type an equation (e.g., Integrate x^2 + 3x dx), paste homework questions, or describe a diagram...'
                }
                className="w-full bg-muted/40 border border-border rounded-xl p-3.5 text-sm focus:outline-none focus:border-primary/60 resize-y font-medium leading-relaxed"
              />
            </div>

            {/* Quick Starters */}
            <div className="flex flex-wrap gap-1.5">
              {QUICK_STARTERS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setSolverMode(item.mode);
                    if (item.lang) setExplainLang(item.lang);
                    setPrompt(item.prompt);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-muted/60 border border-border text-[11px] font-medium text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-medium flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => handleExplain()}
              disabled={(!prompt.trim() && !fileData) || loading}
              className="w-full py-3.5 px-5 bg-primary text-primary-foreground rounded-xl font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50 whitespace-nowrap"
            >
              {loading ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
              <span>
                {loading
                  ? explainLang === 'sd'
                    ? 'جواب تيار ٿي رهيو آهي...'
                    : 'Solving & Explaining...'
                  : explainLang === 'sd'
                  ? 'حل ڪريو ۽ سنڌيءَ ۾ سمجهايو'
                  : solverMode === 'math'
                  ? 'Solve Step-by-Step'
                  : solverMode === 'homework'
                  ? 'Solve Homework'
                  : 'Solve & Explain'}
              </span>
            </button>
          </div>
        </div>

        {/* Right Column: Solution, Diagrams, Audio & High-Res Download */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          {explanation && !loading && (
            <div className="bg-card border border-border rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleReadAloud}
                  disabled={speechState === 'loading'}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95 transition-opacity disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {speechState === 'loading' ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Preparing Voice...</span>
                    </>
                  ) : speechState === 'speaking' ? (
                    <>
                      <Pause size={13} />
                      <span>Pause</span>
                    </>
                  ) : speechState === 'paused' ? (
                    <>
                      <Play size={13} />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Volume2 size={13} />
                      <span>{speechLang === 'sd' ? 'ٻڌو (Sindhi Voice)' : 'Read Aloud'}</span>
                    </>
                  )}
                </button>

                {speechState !== 'idle' && speechState !== 'loading' && (
                  <button
                    type="button"
                    onClick={stopSpeech}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-muted hover:bg-border text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <Square size={11} fill="currentColor" />
                    <span>Stop</span>
                  </button>
                )}

                <select
                  value={speechLang}
                  onChange={(e) => {
                    stopSpeech();
                    setSpeechLang(e.target.value as SpeechLang);
                  }}
                  aria-label="Read aloud language"
                  className="bg-muted border border-border rounded-xl px-2.5 py-1.5 text-xs font-semibold focus:outline-none"
                >
                  <option value="en">English</option>
                  <option value="sd">سنڌي (Sindhi)</option>
                  <option value="ur">اردو (Urdu)</option>
                </select>

                <select
                  value={speechRate}
                  onChange={(e) => {
                    const rate = Number(e.target.value);
                    setSpeechRate(rate);
                    if (cloudAudioRef.current) {
                      cloudAudioRef.current.playbackRate = rate;
                    }
                  }}
                  aria-label="Read aloud speed"
                  className="bg-muted border border-border rounded-xl px-2 py-1.5 text-xs font-semibold focus:outline-none"
                >
                  <option value={0.85}>0.85x</option>
                  <option value={1}>1x</option>
                  <option value={1.25}>1.25x</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {resolvedResultLang !== 'sd' && (
                  <button
                    type="button"
                    onClick={() => {
                      stopSpeech();
                      setExplainLang('sd');
                      handleExplain(submittedPrompt || prompt, solverMode, 'sd', {
                        forceLanguage: true,
                        translateToSindhi: true,
                      });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/40 text-foreground hover:bg-primary/20 transition-colors flex items-center gap-1.5 font-semibold text-xs whitespace-nowrap shrink-0"
                  >
                    <Languages size={13} />
                    <span>سنڌيءَ ۾ سمجهايو (Sindhi)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={downloadingImg}
                  className="px-3.5 py-1.5 bg-muted hover:bg-border text-foreground rounded-xl transition-colors flex items-center gap-1.5 font-semibold text-xs whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {downloadingImg ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                  <span>{downloadingImg ? 'Rendering PNG...' : 'Save High-Res PNG'}</span>
                </button>
              </div>
            </div>
          )}

          {speechNotice && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-medium">
              {speechNotice}
            </div>
          )}

          <div
            ref={outputRef}
            className="bg-card border border-border rounded-2xl p-6 sm:p-8 shadow-sm overflow-y-auto min-h-[460px] max-h-[72vh]"
          >
            {loading ? (
              <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center gap-3 text-muted-foreground">
                <Loader2 size={32} className="animate-spin text-primary" />
                <p className="text-sm font-semibold text-foreground">
                  {explainLang === 'sd' ? 'سنڌيءَ ۾ حل ۽ سمجهاڻي تيار ٿي رهي آهي...' : 'Working through the solution step-by-step...'}
                </p>
              </div>
            ) : explanation ? (
              <div
                dir={isRtlOutput ? 'rtl' : 'ltr'}
                className={cn(
                  'markdown-body text-foreground',
                  isRtlOutput && 'leading-loose text-[15px]'
                )}
              >
                <Markdown
                  components={{
                    code({ className, children, ...props }) {
                      const langMatch = /language-(\w+)/.exec(className || '');
                      const codeText = String(children || '').trim();
                      if (langMatch?.[1] === 'svg') {
                        const svgUrl = sanitizeSvgToDataUrl(codeText);
                        if (svgUrl) {
                          return (
                            <div className="my-4 p-4 rounded-xl bg-white border border-slate-200 flex justify-center">
                              <img
                                src={svgUrl}
                                alt="Generated educational diagram"
                                className="max-w-full h-auto rounded-lg"
                              />
                            </div>
                          );
                        }
                      }
                      return (
                        <code className={className} {...props}>
                          {children}
                        </code>
                      );
                    },
                  }}
                >
                  {explanation}
                </Markdown>
              </div>
            ) : (
              <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center text-muted-foreground py-12 px-4">
                <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
                  <BookOpenCheck size={28} />
                </div>
                <p className="text-base font-bold text-foreground mb-1">Ready to Solve & Explain</p>
                <p className="text-xs sm:text-sm max-w-md">
                  Type a math equation, upload homework, or select سنڌي (Sindhi) above to get a clear step-by-step solution and exportable high-res study sheet.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Related Labs */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {[
          { label: 'Sindhi Voice Explainer', to: '/sindhi-voice-explainer' },
          { label: 'Physics Lab', to: '/subject/physics?tab=tool' },
          { label: 'Chemistry Lab', to: '/subject/chemistry?tab=tool' },
          { label: 'Math Lab', to: '/subject/math?tab=tool' },
          { label: 'Coding Lab', to: '/subject/computer?tab=tool' },
        ].map((link) => (
          <button
            key={link.to}
            type="button"
            onClick={() => navigate(link.to)}
            className="px-3.5 py-2 rounded-xl bg-card border border-border text-xs font-semibold hover:border-primary hover:text-primary transition-colors whitespace-nowrap"
          >
            {link.label}
          </button>
        ))}
      </div>
    </div>
  );
}
