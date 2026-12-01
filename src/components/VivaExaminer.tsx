import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Send,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import { aiService, type VivaAnswerResult } from '../services/ai';
import { LANGUAGE_OPTIONS, type AppLanguage, useLanguage } from '../hooks/useLanguage';
import { showToast } from '../lib/toastBus';

type VoiceChoice = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
type VoiceInputMode = 'web-speech' | 'audio-clip';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}
interface SpeechRecognitionResultEventLike extends Event {
  results: SpeechRecognitionResultListLike;
}
interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}
interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function downsampleBuffer(buffer: Float32Array, sampleRate: number, targetRate: number): Float32Array {
  if (targetRate >= sampleRate) return buffer;
  const ratio = sampleRate / targetRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeWavBase64(chunks: Float32Array[], inputSampleRate: number, targetSampleRate = 16000): string {
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  const samples = downsampleBuffer(merged, inputSampleRate, targetSampleRate);
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataLength, true);

  let idx = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    idx += 2;
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

interface VivaTurnRecord {
  questionNumber: number;
  question: string;
  studentAnswer: string;
  score: number;
  verdict: VivaAnswerResult['verdict'];
  feedback: string;
  modelAnswer: string;
}

const SUBJECT_OPTIONS = [
  'Physics',
  'Chemistry',
  'Biology',
  'Mathematics',
  'Computer Science',
  'Electrical Engineering',
  'General Science',
];

const VOICE_CHOICES: Array<{ id: VoiceChoice; label: string }> = [
  { id: 'Kore', label: 'Kore (Warm)' },
  { id: 'Zephyr', label: 'Zephyr (Gentle)' },
  { id: 'Puck', label: 'Puck (Lively)' },
  { id: 'Charon', label: 'Charon (Deep)' },
  { id: 'Fenrir', label: 'Fenrir (Crisp)' },
];

const SAMPLE_TOPICS = [
  {
    label: 'Ohm’s Law & Circuits',
    subject: 'Physics',
    notes:
      'Ohm’s Law states V = I * R at constant temperature. Series circuits share equal current while voltage divides; parallel circuits share equal voltage while total current splits and equivalent resistance drops below the smallest resistor.',
  },
  {
    label: 'Cellular Respiration (ATP)',
    subject: 'Biology',
    notes:
      'Cellular respiration converts glucose and oxygen into CO2, H2O, and ATP across Glycolysis (cytoplasm, net 2 ATP), Krebs Cycle (mitochondrial matrix, NADH & FADH2), and Electron Transport Chain (inner membrane, ~32-34 ATP with O2 as final electron acceptor).',
  },
  {
    label: 'اوهم جو قانون (Sindhi)',
    subject: 'Physics',
    notes:
      'اوهم جو قانون ٻڌائي ٿو ته مستقل گرمي پد تي ڪنهن موصل مان وهندڙ ڪرنٽ (I) ان جي ٻنهي ڇيڙن تي لاڳو وولٽيج (V) جي سڌي تناسب ۾ هوندو آهي: V = I R. سيريز سرڪٽ ۾ ڪرنٽ هڪجهڙو رهندو آهي ۽ متوازي سرڪٽ ۾ وولٽيج برابر رهندو آهي.',
  },
];

export default function VivaExaminer() {
  const { language } = useLanguage();
  const hasWebSpeech = Boolean(getSpeechRecognitionConstructor());

  const [vivaLang, setVivaLang] = useState<AppLanguage>(language);
  const [subject, setSubject] = useState('Physics');
  const [totalQuestions, setTotalQuestions] = useState(5);
  const [voiceName, setVoiceName] = useState<VoiceChoice>('Kore');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voiceMode, setVoiceMode] = useState<VoiceInputMode>(hasWebSpeech ? 'web-speech' : 'audio-clip');

  const [notesText, setNotesText] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{ base64: string; mimeType: string; name: string } | null>(null);

  const [stage, setStage] = useState<'setup' | 'exam' | 'summary'>('setup');
  const [loading, setLoading] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [topicSummary, setTopicSummary] = useState('');
  const [keyConcepts, setKeyConcepts] = useState<string[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState('');
  const [questionNumber, setQuestionNumber] = useState(1);
  const [turns, setTurns] = useState<VivaTurnRecord[]>([]);
  const [latestEvaluation, setLatestEvaluation] = useState<VivaAnswerResult | null>(null);

  const [answerText, setAnswerText] = useState('');
  const [interimSpeech, setInterimSpeech] = useState('');
  const [recordedAudio, setRecordedAudio] = useState<{ base64: string; mimeType: string; durationSec: number } | null>(
    null
  );
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingLoading, setSpeakingLoading] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(44100);
  const recordTimerRef = useRef<number | null>(null);
  const scorecardRef = useRef<HTMLDivElement | null>(null);

  const isRtl = vivaLang === 'sd' || vivaLang === 'ur';

  const unlockAudio = () => {
    if (typeof window === 'undefined') return;
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
    }
    try {
      audioElRef.current.muted = false;
    } catch {}
  };

  useEffect(() => {
    if (vivaLang === 'sd' || !hasWebSpeech) {
      setVoiceMode('audio-clip');
    }
  }, [vivaLang, hasWebSpeech]);

  const stopVoiceOutput = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const stopRecordingCleanup = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {}
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
    setInterimSpeech('');
  };

  useEffect(() => {
    return () => {
      stopVoiceOutput();
      stopRecordingCleanup();
    };
  }, []);

  const speakText = async (textToSpeak: string) => {
    const clean = textToSpeak.replace(/[#*`$]+/g, ' ').trim();
    if (!clean) return;
    stopVoiceOutput();
    setSpeakingLoading(true);
    try {
      const res = await aiService.synthesizeVoice({
        text: clean.slice(0, 2000),
        voiceName,
        style:
          vivaLang === 'sd'
            ? 'Warm, crisp Sindhi academic oral viva examiner asking a question.'
            : vivaLang === 'ur'
            ? 'Clear, respectful Urdu oral viva examiner.'
            : 'Clear, attentive university oral viva examiner.',
      });
      if (res.audioBase64) {
        const audio = audioElRef.current || new Audio();
        audioElRef.current = audio;
        audio.src = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
        audio.onended = () => setIsSpeaking(false);
        audio.onerror = () => setIsSpeaking(false);
        setIsSpeaking(true);
        await audio.play();
        return;
      }
      throw new Error('Fallback to browser TTS');
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = vivaLang === 'sd' ? 'sd-PK' : vivaLang === 'ur' ? 'ur-PK' : 'en-US';
        utter.onend = () => setIsSpeaking(false);
        utter.onerror = () => setIsSpeaking(false);
        setIsSpeaking(true);
        window.speechSynthesis.speak(utter);
      } else {
        setIsSpeaking(false);
      }
    } finally {
      setSpeakingLoading(false);
    }
  };

  const handleNotesUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPdf = file.type === 'application/pdf';
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setError('Upload a PDF or an image (JPG, PNG, WebP) of your study notes.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Study file size must be under 4 MB.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      if (!base64) {
        setError('Could not read the uploaded file.');
        return;
      }
      setUploadedFile({ base64, mimeType: file.type, name: file.name });
    };
    reader.readAsDataURL(file);
  };

  const handleStartViva = async () => {
    if (!notesText.trim() && !uploadedFile) {
      setError('Upload a PDF/image of your notes or paste a study topic to begin.');
      return;
    }
    unlockAudio();
    stopVoiceOutput();
    setLoading(true);
    setError(null);
    try {
      const res = await aiService.startVivaSession({
        subject,
        totalQuestions,
        language: vivaLang,
        notesText: notesText.trim() || undefined,
        base64Data: uploadedFile?.base64,
        mimeType: uploadedFile?.mimeType,
      });
      setTopicSummary(res.topicSummary);
      setKeyConcepts(res.keyConcepts);
      setCurrentQuestion(res.firstQuestion);
      setQuestionNumber(1);
      setTurns([]);
      setLatestEvaluation(null);
      setAnswerText('');
      setRecordedAudio(null);
      setStage('exam');
      if (autoSpeak) {
        void speakText(res.spokenPrompt || res.firstQuestion);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to start viva session.');
    } finally {
      setLoading(false);
    }
  };

  const startVoiceReply = async () => {
    stopVoiceOutput();
    setError(null);

    if (voiceMode === 'web-speech') {
      const RecognitionCtor = getSpeechRecognitionConstructor();
      if (!RecognitionCtor) {
        setVoiceMode('audio-clip');
        setError('Live speech recognition is unavailable in this browser. Switched to Voice Clip Recorder.');
        return;
      }
      const recognition = new RecognitionCtor();
      recognition.lang = vivaLang === 'sd' ? 'sd-PK' : vivaLang === 'ur' ? 'ur-PK' : 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalChunk += `${piece} `;
          } else {
            interimChunk += piece;
          }
        }
        if (finalChunk.trim()) {
          setAnswerText((prev) => `${prev ? `${prev.trim()} ` : ''}${finalChunk.trim()}`);
        }
        setInterimSpeech(interimChunk);
      };

      recognition.onerror = (evt) => {
        if (evt.error === 'language-not-supported' || evt.error === 'service-not-allowed') {
          setVoiceMode('audio-clip');
          setError('Live dictation is unavailable for this language/browser — switched to Record Voice Clip. Tap Speak Your Answer again.');
          stopRecordingCleanup();
          return;
        }
        if (evt.error !== 'aborted' && evt.error !== 'no-speech') {
          setError(`Microphone dictation error (${evt.error}). Try Record Voice Clip mode instead.`);
        }
        setIsRecording(false);
      };

      recognition.onend = () => {
        setIsRecording(false);
        setInterimSpeech('');
      };

      recognitionRef.current = recognition;
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
      try {
        recognition.start();
      } catch {
        setIsRecording(false);
        setVoiceMode('audio-clip');
        setError('Live dictation failed to start. Switched to Record Voice Clip mode.');
      }
      return;
    }

    // WAV 16kHz Audio Clip Recorder
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      audioCtxRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate;
      pcmChunksRef.current = [];
      setRecordedAudio(null);

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (evt) => {
        const input = evt.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(ctx.destination);

      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      setError('Microphone permission denied. Enable microphone access or type your answer.');
      stopRecordingCleanup();
    }
  };

  const stopVoiceReply = (): { base64: string; mimeType: string; durationSec: number } | null => {
    if (voiceMode === 'audio-clip' && isRecording) {
      const capturedChunks = [...pcmChunksRef.current];
      const sr = sampleRateRef.current;
      const dur = recordSeconds;
      stopRecordingCleanup();
      if (capturedChunks.length > 0) {
        const base64 = encodeWavBase64(capturedChunks, sr, 16000);
        const clip = { base64, mimeType: 'audio/wav', durationSec: Math.max(1, dur) };
        setRecordedAudio(clip);
        return clip;
      }
      return null;
    }
    stopRecordingCleanup();
    return null;
  };

  const handleSubmitVivaAnswer = async () => {
    unlockAudio();
    const freshClip = isRecording ? stopVoiceReply() : null;
    const activeAudio = freshClip || recordedAudio;
    const typed = answerText.trim();
    if (!typed && !activeAudio) {
      setError('Record your spoken viva answer or type your response before submitting.');
      return;
    }
    stopVoiceOutput();
    setSubmittingAnswer(true);
    setError(null);

    try {
      const res = await aiService.submitVivaAnswer({
        subject,
        totalQuestions,
        language: vivaLang,
        topicSummary,
        keyConcepts,
        notesText: notesText.trim() || undefined,
        base64Data: uploadedFile?.base64,
        mimeType: uploadedFile?.mimeType,
        question: currentQuestion,
        questionNumber,
        spokenTranscript: typed || undefined,
        audioBase64: !typed && activeAudio ? activeAudio.base64 : undefined,
        audioMimeType: !typed && activeAudio ? activeAudio.mimeType : undefined,
        previousQa: turns.map((t) => ({
          question: t.question,
          studentAnswer: t.studentAnswer,
          score: t.score,
        })),
      });

      const record: VivaTurnRecord = {
        questionNumber,
        question: currentQuestion,
        studentAnswer: res.transcribedAnswer || typed,
        score: res.scoreOutOf10,
        verdict: res.verdict,
        feedback: res.feedback,
        modelAnswer: res.modelAnswer,
      };
      setTurns((prev) => [...prev, record]);
      setLatestEvaluation(res);
      setAnswerText('');
      setRecordedAudio(null);

      if (autoSpeak && res.spokenResponse) {
        void speakText(res.spokenResponse);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to evaluate your viva response. Please try again.');
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleAdvanceQuestion = () => {
    if (!latestEvaluation) return;
    stopVoiceOutput();
    if (questionNumber >= totalQuestions || !latestEvaluation.nextQuestion) {
      setStage('summary');
      return;
    }
    const nextQ = latestEvaluation.nextQuestion;
    setQuestionNumber((q) => q + 1);
    setCurrentQuestion(nextQ);
    setLatestEvaluation(null);
    setAnswerText('');
    setRecordedAudio(null);
    if (autoSpeak) {
      void speakText(nextQ);
    }
  };

  const totalScoreEarned = turns.reduce((acc, t) => acc + t.score, 0);
  const totalScorePossible = Math.max(10, turns.length * 10);
  const overallPercent = Math.round((totalScoreEarned / totalScorePossible) * 100);

  const handleDownloadVivaReport = async () => {
    if (!scorecardRef.current || downloadingPng) return;
    setDownloadingPng(true);
    let stageEl: HTMLDivElement | null = null;
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      stageEl = document.createElement('div');
      stageEl.setAttribute('aria-hidden', 'true');
      Object.assign(stageEl.style, {
        position: 'fixed',
        left: '-99999px',
        top: '0',
        width: '1200px',
        pointerEvents: 'none',
        zIndex: '-1',
      });

      const host = document.createElement('div');
      Object.assign(host.style, {
        width: '1200px',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        padding: '48px 56px',
        fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
      });

      const clone = scorecardRef.current.cloneNode(true) as HTMLElement;
      clone.dir = isRtl ? 'rtl' : 'ltr';
      const nodes = [clone, ...Array.from(clone.querySelectorAll('*'))] as HTMLElement[];
      for (const n of nodes) {
        if (n.tagName.toLowerCase() === 'button') {
          n.style.display = 'none';
          continue;
        }
        n.style.color = '#0f172a';
      }
      host.appendChild(clone);
      stageEl.appendChild(host);
      document.body.appendChild(stageEl);

      const h = Math.max(host.scrollHeight, 540);
      const dataUrl = await toPng(host, {
        backgroundColor: '#ffffff',
        width: 1200,
        height: h,
        pixelRatio: 2,
        skipFonts: true,
      });
      const link = document.createElement('a');
      link.download = `learnova-viva-scorecard-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      showToast({ variant: 'success', title: 'Viva Report Saved', message: 'Downloaded oral viva scorecard PNG.' });
    } catch {
      showToast({ variant: 'error', title: 'Export Failed', message: 'Could not download Viva PNG report.' });
    } finally {
      if (stageEl?.parentNode) stageEl.parentNode.removeChild(stageEl);
      setDownloadingPng(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>Upload Notes or PDF</span>
            <span aria-hidden="true">·</span>
            <span>Voice-to-Voice Oral Viva</span>
            <span aria-hidden="true">·</span>
            <span>Instant Examiner Grading</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            AI Viva Voice Examiner
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Upload your lecture notes, textbook pages, or PDF, and practice a realistic oral viva test. The examiner asks questions aloud, listens to your spoken reply, grades each response, and drills weak concepts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-muted rounded-xl border border-border self-start">
          {LANGUAGE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              disabled={stage === 'exam'}
              onClick={() => setVivaLang(opt.code)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                vivaLang === opt.code
                  ? 'bg-card text-foreground shadow-sm border border-border/60'
                  : 'text-muted-foreground hover:text-foreground disabled:opacity-50'
              }`}
            >
              {opt.nativeLabel}
            </button>
          ))}
        </div>
      </header>

      {stage === 'setup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <section className="lg:col-span-7 bg-card border border-border rounded-2xl p-6 space-y-6">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground block">
                1. Upload Study Notes / PDF (Optional if pasting text below)
              </label>
              <label className="flex items-center justify-between gap-4 border-2 border-dashed border-border hover:border-primary/60 rounded-xl p-5 cursor-pointer bg-muted/20 hover:bg-muted/40 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Upload size={20} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {uploadedFile ? uploadedFile.name : 'Choose PDF or Photo of Notes'}
                    </p>
                    <p className="text-xs text-muted-foreground">PDF, JPG, PNG, WebP · Max 4 MB</p>
                  </div>
                </div>
                {uploadedFile ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setUploadedFile(null);
                    }}
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 px-2.5 py-1 rounded-lg hover:bg-rose-500/10"
                  >
                    Remove
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-primary shrink-0">Browse</span>
                )}
                <input type="file" accept="application/pdf,image/*" onChange={handleNotesUpload} className="hidden" />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="viva-notes" className="text-sm font-semibold text-foreground">
                  2. Or Paste Study Notes / Syllabus Topic
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">{notesText.length} / 20000</span>
              </div>
              <textarea
                id="viva-notes"
                rows={7}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                dir={isRtl ? 'rtl' : 'ltr'}
                placeholder="Paste definitions, derivations, key laws, or lecture points for the viva examiner to test you on..."
                className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/60 resize-y"
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">Quick Sample Notes</p>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_TOPICS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setSubject(sample.subject);
                      setNotesText(sample.notes);
                      if (sample.label.includes('Sindhi')) setVivaLang('sd');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-border bg-muted/40 hover:bg-muted text-xs font-medium text-foreground transition-colors"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 bg-card border border-border rounded-2xl p-6 space-y-5">
            <h2 className="text-base font-bold text-foreground">Viva Session Configuration</h2>

            <div className="space-y-1.5">
              <label htmlFor="viva-subject" className="text-xs font-semibold text-muted-foreground">
                Subject
              </label>
              <select
                id="viva-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground"
              >
                {SUBJECT_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="viva-qcount" className="text-xs font-semibold text-muted-foreground">
                  Questions
                </label>
                <select
                  id="viva-qcount"
                  value={totalQuestions}
                  onChange={(e) => setTotalQuestions(Number(e.target.value))}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground tabular-nums"
                >
                  {[3, 5, 7].map((n) => (
                    <option key={n} value={n}>
                      {n} Questions
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="viva-voice" className="text-xs font-semibold text-muted-foreground">
                  Examiner Voice
                </label>
                <select
                  id="viva-voice"
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value as VoiceChoice)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground"
                >
                  {VOICE_CHOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-muted/40 border border-border cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-foreground">Auto-Speak Examiner Questions</p>
                <p className="text-xs text-muted-foreground">Read every viva question &amp; feedback aloud</p>
              </div>
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
            </label>

            {error && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleStartViva}
              disabled={loading}
              className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Preparing Viva Examiner...</span>
                </>
              ) : (
                <>
                  <AudioLines size={18} />
                  <span>Start Voice Viva Test</span>
                </>
              )}
            </button>
          </section>
        </div>
      )}

      {stage === 'exam' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Examiner Question + Student Voice Console */}
          <section className="lg:col-span-7 bg-card border border-border rounded-2xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div className="text-xs font-semibold text-muted-foreground tabular-nums">
                {subject} · Question {questionNumber} of {totalQuestions}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => (isSpeaking ? stopVoiceOutput() : speakText(currentQuestion))}
                  disabled={speakingLoading}
                  className="px-3 py-1.5 rounded-lg border border-border bg-muted/50 hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5"
                >
                  {speakingLoading ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : isSpeaking ? (
                    <VolumeX size={14} />
                  ) : (
                    <Volume2 size={14} />
                  )}
                  <span>{isSpeaking ? 'Stop Voice' : 'Replay Question'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopVoiceOutput();
                    stopRecordingCleanup();
                    setStage('setup');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  End Session
                </button>
              </div>
            </div>

            {/* Question Card */}
            <div dir={isRtl ? 'rtl' : 'ltr'} className="p-5 rounded-xl bg-muted/40 border border-border space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-primary">Examiner Question</p>
              <h2 className="text-lg md:text-xl font-bold text-foreground leading-relaxed">{currentQuestion}</h2>
            </div>

            {!latestEvaluation ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 bg-muted rounded-lg border border-border">
                    <button
                      type="button"
                      onClick={() => setVoiceMode('web-speech')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        voiceMode === 'web-speech' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      Live Voice Dictation
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceMode('audio-clip')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        voiceMode === 'audio-clip' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      Record Voice Clip
                    </button>
                  </div>

                  {isRecording && (
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                      <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                      Listening {recordSeconds}s
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={startVoiceReply}
                      className="px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm flex items-center gap-2 transition-colors"
                    >
                      <Mic size={18} />
                      <span>Speak Your Answer</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopVoiceReply}
                      className="px-5 py-3 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-sm flex items-center gap-2 transition-colors"
                    >
                      <Square size={16} />
                      <span>Stop Recording</span>
                    </button>
                  )}

                  {recordedAudio && !isRecording && (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 size={15} />
                      Voice clip ready ({recordedAudio.durationSec}s)
                    </span>
                  )}
                </div>

                {interimSpeech && (
                  <p dir={isRtl ? 'rtl' : 'ltr'} className="text-xs italic text-muted-foreground px-1">
                    Hearing: {interimSpeech}
                  </p>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="viva-answer" className="text-xs font-semibold text-muted-foreground">
                    Spoken Transcript / Editable Answer
                  </label>
                  <textarea
                    id="viva-answer"
                    rows={4}
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    dir={isRtl ? 'rtl' : 'ltr'}
                    placeholder={
                      voiceMode === 'audio-clip'
                        ? 'Your voice clip will be transcribed & graded automatically on submit — or type notes here.'
                        : 'Speak into your microphone above, or type/edit your answer here...'
                    }
                    className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground resize-none"
                  />
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSubmitVivaAnswer}
                  disabled={submittingAnswer}
                  className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  {submittingAnswer ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      <span>Evaluating Spoken Answer...</span>
                    </>
                  ) : (
                    <>
                      <Send size={17} />
                      <span>Submit Answer to Examiner</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-4">
                <div className="p-5 rounded-xl border border-border bg-background space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-foreground">
                      Evaluation · {latestEvaluation.verdict}
                    </span>
                    <span className="text-xl font-extrabold text-primary tabular-nums">
                      {latestEvaluation.scoreOutOf10} / 10
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <strong>Your Answer:</strong> {latestEvaluation.transcribedAnswer}
                  </div>
                  <p className="text-sm text-foreground leading-relaxed">{latestEvaluation.feedback}</p>
                  <div className="p-3.5 rounded-lg bg-muted/40 border border-border text-xs text-foreground space-y-1">
                    <p className="font-bold text-primary">Model Viva Answer</p>
                    <p>{latestEvaluation.modelAnswer}</p>
                  </div>
                </div>

                <button
                  type="button"
                  dir="ltr"
                  onClick={handleAdvanceQuestion}
                  className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors"
                >
                  <Play size={16} />
                  <span>
                    {questionNumber >= totalQuestions
                      ? 'View Final Viva Scorecard'
                      : `Proceed to Question ${questionNumber + 1}`}
                  </span>
                </button>
              </div>
            )}
          </section>

          {/* Right Panel: Notes Briefing & Live Turn Tally */}
          <aside className="lg:col-span-5 space-y-6">
            <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-foreground">
                <FileText size={18} className="text-primary" />
                <h3 className="text-base font-bold">Loaded Study Context</h3>
              </div>
              <p dir={isRtl ? 'rtl' : 'ltr'} className="text-sm text-muted-foreground leading-relaxed">
                {topicSummary}
              </p>
              {keyConcepts.length > 0 && (
                <div className="pt-2 border-t border-border space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground">Core Examiner Checkpoints</p>
                  <ul dir={isRtl ? 'rtl' : 'ltr'} className="text-xs text-foreground space-y-1 list-disc list-inside">
                    {keyConcepts.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {turns.length > 0 && (
              <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-foreground">Viva Progress</h3>
                  <span className="text-sm font-bold text-primary tabular-nums">
                    {totalScoreEarned} / {totalScorePossible} ({overallPercent}%)
                  </span>
                </div>
                <div className="divide-y divide-border">
                  {turns.map((t) => (
                    <div key={t.questionNumber} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground truncate">
                          Q{t.questionNumber}: {t.question}
                        </p>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{t.verdict}</p>
                      </div>
                      <span className="text-xs font-bold text-primary tabular-nums shrink-0">{t.score}/10</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {stage === 'summary' && (
        <div ref={scorecardRef} dir={isRtl ? 'rtl' : 'ltr'} className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-muted-foreground">
                Oral Viva Final Report · {subject}
              </p>
              <h2 className="text-2xl font-bold text-foreground">Viva Examination Scorecard</h2>
            </div>

            <div className="text-right">
              <div className="text-3xl font-extrabold text-primary tabular-nums">
                {totalScoreEarned} / {totalScorePossible}
              </div>
              <div className="text-xs font-semibold text-muted-foreground tabular-nums">
                {overallPercent}% Overall Mastery
              </div>
            </div>
          </div>

          {latestEvaluation?.overallFeedback && (
            <p className="text-sm text-foreground leading-relaxed">{latestEvaluation.overallFeedback}</p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {latestEvaluation?.finalStrengths && latestEvaluation.finalStrengths.length > 0 && (
              <div className="p-5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-2">
                <h3 className="text-sm font-bold text-emerald-700 dark:text-emerald-300">Demonstrated Strengths</h3>
                <ul className="space-y-1.5 text-sm text-foreground list-disc list-inside">
                  {latestEvaluation.finalStrengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            {latestEvaluation?.weakGaps && latestEvaluation.weakGaps.length > 0 && (
              <div className="p-5 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-2">
                <h3 className="text-sm font-bold text-amber-700 dark:text-amber-300">Concepts to Revise</h3>
                <ul className="space-y-1.5 text-sm text-foreground list-disc list-inside">
                  {latestEvaluation.weakGaps.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <BookOpen size={18} className="text-primary" />
              <span>Question-by-Question Viva Review</span>
            </h3>
            <div className="divide-y divide-border">
              {turns.map((turn) => (
                <div key={turn.questionNumber} className="py-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-foreground">
                      Q{turn.questionNumber}. {turn.question}
                    </span>
                    <span className="text-sm font-bold text-primary tabular-nums shrink-0">{turn.score}/10</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <strong>Your Spoken Reply:</strong> {turn.studentAnswer}
                  </p>
                  <p className="text-xs text-foreground">
                    <strong>Examiner Feedback:</strong> {turn.feedback}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <strong>Model Answer:</strong> {turn.modelAnswer}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-border" dir="ltr">
            <button
              type="button"
              onClick={handleDownloadVivaReport}
              disabled={downloadingPng}
              className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold flex items-center gap-2"
            >
              {downloadingPng ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              <span>Download Viva Scorecard PNG</span>
            </button>

            <button
              type="button"
              onClick={() => {
                stopVoiceOutput();
                setStage('setup');
                setTurns([]);
                setLatestEvaluation(null);
              }}
              className="px-4 py-2.5 rounded-xl border border-border hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-2"
            >
              <RotateCcw size={15} />
              <span>Start New Viva Test</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
