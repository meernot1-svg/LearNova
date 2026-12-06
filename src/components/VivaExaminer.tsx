import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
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
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import { aiService, type VivaAnswerResult } from '../services/ai';
import { LANGUAGE_OPTIONS, type AppLanguage, useLanguage } from '../hooks/useLanguage';
import { showToast } from '../lib/toastBus';
import { getGlobalTtsVolume, subscribeGlobalTtsVolume } from '../lib/ttsVolume';
import { cn } from '../lib/utils';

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

function encodeWavBase64(
  chunks: Float32Array[],
  inputSampleRate: number,
  targetSampleRate = 16000
): { base64: string; rmsPeak: number } {
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  let maxPeak = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
    for (let i = 0; i < c.length; i += 8) {
      const v = Math.abs(c[i]);
      if (v > maxPeak) maxPeak = v;
    }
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
  return { base64: btoa(binary), rmsPeak: maxPeak };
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

function TalkingExaminerRobot({
  isSpeaking,
  isListening,
  isEvaluating,
  micLevel,
  voiceLabel,
}: {
  isSpeaking: boolean;
  isListening: boolean;
  isEvaluating: boolean;
  micLevel: number;
  voiceLabel: string;
}) {
  const uid = useId().replace(/:/g, '');
  const [blinking, setBlinking] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setBlinking(true);
      window.setTimeout(() => setBlinking(false), 140);
    }, 3300);
    return () => window.clearInterval(id);
  }, []);

  const eyeGlow = isListening ? '#fb7185' : isEvaluating ? '#fbbf24' : '#38bdf8';
  const statusText = isSpeaking
    ? `${voiceLabel.split(' ')[0]} · Speaking Question Aloud`
    : isListening
      ? 'Listening to Your Answer...'
      : isEvaluating
        ? 'Evaluating Response...'
        : 'Ready for Your Spoken Answer';

  return (
    <div className="relative overflow-hidden rounded-3xl border border-slate-700/60 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-5 sm:p-6 text-white shadow-xl">
      {/* Studio Backdrop Radial Glow */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -top-12 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full blur-3xl transition-colors duration-500',
          isSpeaking ? 'bg-sky-500/25' : isListening ? 'bg-rose-500/25' : isEvaluating ? 'bg-amber-500/20' : 'bg-indigo-500/15'
        )}
      />

      <div className="relative z-10 flex flex-col sm:flex-row items-center gap-6">
        {/* Realistic Animated Humanoid Professor Robot */}
        <div className="relative shrink-0 flex items-center justify-center">
          <motion.div
            aria-hidden="true"
            animate={{
              scale: isSpeaking ? [1, 1.09, 1] : isListening ? [1, 1.12, 1] : [1, 1.03, 1],
              opacity: isSpeaking || isListening ? [0.45, 0.85, 0.45] : [0.2, 0.4, 0.2],
            }}
            transition={{ duration: isSpeaking ? 0.9 : 1.8, repeat: Infinity, ease: 'easeInOut' }}
            className={cn(
              'absolute inset-1 rounded-full blur-lg',
              isListening ? 'bg-rose-500/40' : isSpeaking ? 'bg-sky-400/45' : 'bg-indigo-500/25'
            )}
          />

          <motion.svg
            width="168"
            height="168"
            viewBox="0 0 180 180"
            fill="none"
            animate={
              isSpeaking
                ? { y: [0, -3, 0], rotate: [0, -1.2, 1.2, 0] }
                : isEvaluating
                  ? { y: [0, -2, 0], rotate: [-1.8, 1.8, -1.8] }
                  : { y: [0, -2.5, 0] }
            }
            transition={{ duration: isSpeaking ? 0.7 : 2.8, repeat: Infinity, ease: 'easeInOut' }}
          >
            <defs>
              <linearGradient id={`${uid}-armor`} x1="35" y1="20" x2="145" y2="165" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#f8fafc" />
                <stop offset="55%" stopColor="#cbd5e1" />
                <stop offset="100%" stopColor="#64748b" />
              </linearGradient>
              <linearGradient id={`${uid}-visor`} x1="44" y1="48" x2="136" y2="96" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#0f172a" />
                <stop offset="50%" stopColor="#1e293b" />
                <stop offset="100%" stopColor="#020617" />
              </linearGradient>
              <linearGradient id={`${uid}-suit`} x1="40" y1="125" x2="140" y2="178" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#334155" />
                <stop offset="100%" stopColor="#0f172a" />
              </linearGradient>
              <radialGradient id={`${uid}-eye`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="45%" stopColor={eyeGlow} />
                <stop offset="100%" stopColor="#0284c7" />
              </radialGradient>
            </defs>

            {/* Shoulders & Examiner Jacket Chassis */}
            <path
              d="M32 172 C34 140 54 128 90 128 C126 128 146 140 148 172 Z"
              fill={`url(#${uid}-suit)`}
              stroke="#64748b"
              strokeWidth="2"
            />
            <path d="M70 130 L90 156 L110 130" stroke="#94a3b8" strokeWidth="2.5" fill="none" />
            {/* Chest Reactor & Acoustic Telemetry Bar */}
            <circle cx="90" cy="158" r="7" fill="#020617" stroke={eyeGlow} strokeWidth="2" />
            <motion.circle
              cx="90"
              cy="158"
              r="3.2"
              fill={eyeGlow}
              animate={{ opacity: [0.5, 1, 0.5] }}
              transition={{ duration: 1.4, repeat: Infinity }}
            />

            {/* Articulated Titanium Neck Piston */}
            <rect x="76" y="114" width="28" height="18" rx="6" fill="#1e293b" stroke="#64748b" strokeWidth="1.6" />
            <line x1="82" y1="118" x2="82" y2="128" stroke={eyeGlow} strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
            <line x1="90" y1="118" x2="90" y2="128" stroke={eyeGlow} strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
            <line x1="98" y1="118" x2="98" y2="128" stroke={eyeGlow} strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />

            {/* Acoustic Headset / Ear Transducers */}
            <rect x="31" y="60" width="12" height="34" rx="6" fill="#1e293b" stroke={isListening ? '#fb7185' : '#64748b'} strokeWidth="2" />
            <rect x="137" y="60" width="12" height="34" rx="6" fill="#1e293b" stroke={isListening ? '#fb7185' : '#64748b'} strokeWidth="2" />
            <circle cx="37" cy="77" r="3" fill={isListening ? '#fb7185' : eyeGlow} />
            <circle cx="143" cy="77" r="3" fill={isListening ? '#fb7185' : eyeGlow} />

            {/* Sculpted Head Armor Helmet */}
            <rect x="42" y="24" width="96" height="94" rx="34" fill={`url(#${uid}-armor)`} stroke="#475569" strokeWidth="2.2" />
            {/* Crown Sensor Seam */}
            <path d="M68 29 Q90 36 112 29" stroke="#64748b" strokeWidth="1.4" fill="none" />
            <circle cx="90" cy="34" r="2.6" fill={eyeGlow} />

            {/* Dark Glass Optical Visor */}
            <rect x="51" y="45" width="78" height="40" rx="16" fill={`url(#${uid}-visor)`} stroke="#94a3b8" strokeWidth="1.6" />

            {/* Expressive Optical Eyes */}
            {blinking ? (
              <>
                <path d="M62 65 Q70 69 78 65" stroke={eyeGlow} strokeWidth="3" strokeLinecap="round" fill="none" />
                <path d="M102 65 Q110 69 118 65" stroke={eyeGlow} strokeWidth="3" strokeLinecap="round" fill="none" />
              </>
            ) : (
              <>
                <circle cx="70" cy="65" r="9.5" fill={`url(#${uid}-eye)`} />
                <circle cx="110" cy="65" r="9.5" fill={`url(#${uid}-eye)`} />
                <circle cx={isEvaluating ? 72 : 70} cy={isEvaluating ? 63 : 65} r="4.2" fill="#020617" />
                <circle cx={isEvaluating ? 112 : 110} cy={isEvaluating ? 63 : 65} r="4.2" fill="#020617" />
                <circle cx="67.5" cy="62" r="2.2" fill="#ffffff" opacity="0.95" />
                <circle cx="107.5" cy="62" r="2.2" fill="#ffffff" opacity="0.95" />
              </>
            )}

            {/* Dynamic Articulated Jaw & Talking Equalizer Mouth */}
            <motion.rect
              x="64"
              y="91"
              width="52"
              height="18"
              rx="8"
              fill="#090f1e"
              stroke="#64748b"
              strokeWidth="1.4"
              animate={isSpeaking ? { y: [91, 93, 91] } : { y: 91 }}
              transition={{ duration: 0.24, repeat: isSpeaking ? Infinity : 0 }}
            />
            {isSpeaking ? (
              <g>
                {[0, 1, 2, 3, 4, 5].map((bar) => (
                  <rect
                    key={bar}
                    x={71 + bar * 6.8}
                    y="95"
                    width="3.6"
                    height="10"
                    rx="1.8"
                    fill={bar % 2 === 0 ? '#38bdf8' : '#a5f3fc'}
                  >
                    <animate
                      attributeName="height"
                      values="3;12;4;10;3"
                      dur={`${0.28 + bar * 0.05}s`}
                      repeatCount="indefinite"
                    />
                    <animate
                      attributeName="y"
                      values="99;94;98;95;99"
                      dur={`${0.28 + bar * 0.05}s`}
                      repeatCount="indefinite"
                    />
                  </rect>
                ))}
              </g>
            ) : isListening ? (
              <path
                d="M72 100 Q81 96 90 100 T108 100"
                stroke="#fb7185"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
            ) : (
              <path
                d="M74 99 Q90 104 106 99"
                stroke="#38bdf8"
                strokeWidth="2.2"
                strokeLinecap="round"
                fill="none"
                opacity="0.85"
              />
            )}
          </motion.svg>
        </div>

        {/* Live Examiner Status & Acoustic Visualizer */}
        <div className="flex-1 min-w-0 space-y-3 text-center sm:text-left">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs font-semibold text-slate-200">
            <Sparkles size={13} className="text-sky-400" />
            <span>{statusText}</span>
          </div>

          <div className="space-y-1">
            <h3 className="text-lg font-bold tracking-tight text-white">
              Prof. Nova · AI Oral Board Examiner
            </h3>
            <p className="text-xs leading-relaxed text-slate-300">
              {isSpeaking
                ? 'Speaking live — listen carefully to the question and respond in your own words.'
                : isListening
                  ? 'Microphone active — speak naturally now. Tap Stop Recording when finished.'
                  : 'Click Speak Your Answer to answer aloud, or type your explanation below.'}
            </p>
          </div>

          {/* Real-time Audio Waveform Strip (active during speech or mic recording) */}
          <div className="flex items-center justify-center sm:justify-start gap-1 h-6">
            {Array.from({ length: 16 }).map((_, idx) => {
              const active = isSpeaking || isListening;
              const basePct = isListening
                ? Math.max(18, Math.min(100, micLevel * (0.6 + ((idx % 4) * 0.25))))
                : isSpeaking
                  ? 35 + ((idx * 19) % 60)
                  : 18;
              return (
                <motion.span
                  key={idx}
                  animate={
                    active
                      ? { scaleY: [0.4, 1.15, 0.5] }
                      : { scaleY: 0.3 }
                  }
                  transition={{
                    duration: isSpeaking ? 0.35 + (idx % 4) * 0.08 : 0.6,
                    repeat: active ? Infinity : 0,
                    ease: 'easeInOut',
                  }}
                  style={{ height: `${basePct}%`, transformOrigin: 'center' }}
                  className={cn(
                    'w-1.5 rounded-full transition-colors',
                    isListening ? 'bg-rose-400' : isSpeaking ? 'bg-sky-400' : 'bg-slate-700'
                  )}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function VivaExaminer() {
  const { language } = useLanguage();
  const hasWebSpeech = Boolean(getSpeechRecognitionConstructor());

  const [vivaLang, setVivaLang] = useState<AppLanguage>(language);
  const [subject, setSubject] = useState('Physics');
  const [totalQuestions, setTotalQuestions] = useState(5);
  const [voiceName, setVoiceName] = useState<VoiceChoice>('Kore');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voiceMode, setVoiceMode] = useState<VoiceInputMode>('audio-clip');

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
  const [micLevel, setMicLevel] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingLoading, setSpeakingLoading] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const activeUtterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const cachedVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const levelIntervalRef = useRef<number | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(44100);
  const recordTimerRef = useRef<number | null>(null);
  const scorecardRef = useRef<HTMLDivElement | null>(null);

  const isRtl = vivaLang === 'sd' || vivaLang === 'ur';

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const sync = () => {
      try {
        cachedVoicesRef.current = window.speechSynthesis.getVoices() || [];
      } catch {}
    };
    sync();
    window.speechSynthesis.onvoiceschanged = sync;
    return () => {
      if (window.speechSynthesis.onvoiceschanged === sync) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  useEffect(() => {
    return subscribeGlobalTtsVolume((vol) => {
      if (audioElRef.current) {
        audioElRef.current.volume = vol;
      }
    });
  }, []);

  const unlockAudio = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
    }
    try {
      audioElRef.current.muted = false;
    } catch {}
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.resume();
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (vivaLang === 'sd' || !hasWebSpeech) {
      setVoiceMode('audio-clip');
    }
  }, [vivaLang, hasWebSpeech]);

  const stopVoiceOutput = useCallback(() => {
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {}
    }
    activeUtterRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setIsSpeaking(false);
  }, []);

  const stopRecordingCleanup = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (levelIntervalRef.current) {
      window.clearInterval(levelIntervalRef.current);
      levelIntervalRef.current = null;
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
    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch {}
      analyserRef.current = null;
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
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopVoiceOutput();
      stopRecordingCleanup();
    };
  }, [stopRecordingCleanup, stopVoiceOutput]);

  const speakBrowserFallback = useCallback(
    (clean: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsSpeaking(false);
        return;
      }
      try {
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
        const voices =
          cachedVoicesRef.current.length > 0
            ? cachedVoicesRef.current
            : window.speechSynthesis.getVoices?.() || [];

        const desiredPrefix = vivaLang === 'sd' ? 'sd' : vivaLang === 'ur' || vivaLang === 'ur-latn' ? 'ur' : 'en';
        const matchVoice =
          voices.find((v) => v.lang.toLowerCase().startsWith(desiredPrefix)) ||
          (desiredPrefix !== 'en'
            ? voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
              voices.find((v) => v.lang.toLowerCase().startsWith('ur'))
            : undefined) ||
          voices.find((v) => v.default) ||
          voices[0];

        const utter = new SpeechSynthesisUtterance(clean);
        activeUtterRef.current = utter;
        if (matchVoice) {
          utter.voice = matchVoice;
          utter.lang = matchVoice.lang;
        } else {
          utter.lang = vivaLang === 'en' ? 'en-US' : 'ur-PK';
        }
        utter.rate = 0.98;
        utter.volume = getGlobalTtsVolume();
        utter.onend = () => {
          activeUtterRef.current = null;
          setIsSpeaking(false);
        };
        utter.onerror = () => {
          activeUtterRef.current = null;
          setIsSpeaking(false);
        };
        setIsSpeaking(true);
        window.speechSynthesis.speak(utter);
      } catch {
        setIsSpeaking(false);
      }
    },
    [vivaLang]
  );

  const speakText = useCallback(
    async (textToSpeak: string) => {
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
              : vivaLang === 'ur' || vivaLang === 'ur-latn'
                ? 'Clear, respectful Urdu oral viva examiner.'
                : 'Clear, attentive university oral viva examiner.',
        });
        if (res.audioBase64 && res.fallbackMode !== 'browser-tts') {
          const audio = audioElRef.current || new Audio();
          audioElRef.current = audio;
          audio.src = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
          audio.volume = getGlobalTtsVolume();
          audio.onended = () => setIsSpeaking(false);
          audio.onerror = () => speakBrowserFallback(clean);
          setIsSpeaking(true);
          try {
            await audio.play();
            return;
          } catch {
            speakBrowserFallback(clean);
            return;
          }
        }
        speakBrowserFallback(clean);
      } catch {
        speakBrowserFallback(clean);
      } finally {
        setSpeakingLoading(false);
      }
    },
    [speakBrowserFallback, stopVoiceOutput, vivaLang, voiceName]
  );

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
      setError('Upload a PDF/image of your notes or pick/paste a study topic to begin.');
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

  const startWavRecorder = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      audioCtxRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate;
      pcmChunksRef.current = [];
      setRecordedAudio(null);

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyserRef.current = analyser;

      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (evt) => {
        const input = evt.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      };
      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(ctx.destination);

      const dataArr = new Uint8Array(analyser.frequencyBinCount);
      levelIntervalRef.current = window.setInterval(() => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteTimeDomainData(dataArr);
        let sum = 0;
        for (let i = 0; i < dataArr.length; i++) {
          const n = (dataArr[i] - 128) / 128;
          sum += n * n;
        }
        const rms = Math.sqrt(sum / dataArr.length);
        setMicLevel(Math.min(100, Math.round(rms * 420)));
      }, 100);

      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      setError('Microphone permission denied. Enable microphone access or type your answer.');
      stopRecordingCleanup();
    }
  };

  const startVoiceReply = async () => {
    unlockAudio();
    stopVoiceOutput();
    setError(null);

    if (voiceMode === 'web-speech') {
      const RecognitionCtor = getSpeechRecognitionConstructor();
      if (!RecognitionCtor) {
        setVoiceMode('audio-clip');
        void startWavRecorder();
        return;
      }
      const baseText = answerText.trim();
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
        const combined = [baseText, finalChunk.trim()].filter(Boolean).join(' ');
        setAnswerText(combined);
        setInterimSpeech(interimChunk);
      };

      recognition.onerror = (evt) => {
        if (
          evt.error === 'language-not-supported' ||
          evt.error === 'service-not-allowed' ||
          evt.error === 'network' ||
          evt.error === 'no-speech'
        ) {
          stopRecordingCleanup();
          setVoiceMode('audio-clip');
          void startWavRecorder();
          return;
        }
        if (evt.error !== 'aborted') {
          setError(`Microphone dictation error (${evt.error}). Try Record Voice Clip mode instead.`);
        }
        stopRecordingCleanup();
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
        stopRecordingCleanup();
        setVoiceMode('audio-clip');
        void startWavRecorder();
      }
      return;
    }

    await startWavRecorder();
  };

  const stopVoiceReply = (): { base64: string; mimeType: string; durationSec: number } | null => {
    if (voiceMode === 'audio-clip' && isRecording) {
      const capturedChunks = [...pcmChunksRef.current];
      const sr = sampleRateRef.current;
      const dur = recordSeconds;
      stopRecordingCleanup();
      if (capturedChunks.length > 0) {
        const { base64, rmsPeak } = encodeWavBase64(capturedChunks, sr, 16000);
        if (rmsPeak < 0.012) {
          setError('Microphone heard silence — please speak closer to the mic or type your answer.');
          return null;
        }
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
      setError('Speak your viva answer into the microphone or type your response before submitting.');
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
    unlockAudio();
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

  const activeVoiceLabel = VOICE_CHOICES.find((v) => v.id === voiceName)?.label || voiceName;

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>Upload Notes or PDF</span>
            <span aria-hidden="true">·</span>
            <span>Animated Talking Robot Examiner</span>
            <span aria-hidden="true">·</span>
            <span>Instant Oral Grading</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            AI Viva Voice Examiner
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Upload lecture notes or pick a topic to enter a live oral viva studio with Prof. Nova—an animated talking examiner that asks questions aloud, listens to your spoken reply, and scores every answer.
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
                <p className="text-xs text-muted-foreground">Prof. Nova reads every viva question &amp; feedback aloud</p>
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
                  <span>Connecting to Prof. Nova...</span>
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
        <div className="space-y-6">
          {/* Realistic Animated Talking Robot Examiner Interface */}
          <TalkingExaminerRobot
            isSpeaking={isSpeaking}
            isListening={isRecording}
            isEvaluating={submittingAnswer}
            micLevel={micLevel}
            voiceLabel={activeVoiceLabel}
          />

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
                    onClick={() => {
                      unlockAudio();
                      if (isSpeaking) stopVoiceOutput();
                      else void speakText(latestEvaluation?.spokenResponse || currentQuestion);
                    }}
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
                    <span>{isSpeaking ? 'Stop Voice' : 'Replay Voice'}</span>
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
                <p className="text-xs font-bold uppercase tracking-wider text-primary">
                  Examiner Question {questionNumber}
                </p>
                <h2 className="text-lg md:text-xl font-bold text-foreground leading-relaxed">{currentQuestion}</h2>
              </div>

              {!latestEvaluation ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1 p-1 bg-muted rounded-lg border border-border">
                      <button
                        type="button"
                        onClick={() => setVoiceMode('audio-clip')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          voiceMode === 'audio-clip' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                        }`}
                      >
                        Studio Voice Recorder
                      </button>
                      {hasWebSpeech && vivaLang !== 'sd' && (
                        <button
                          type="button"
                          onClick={() => setVoiceMode('web-speech')}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                            voiceMode === 'web-speech' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                          }`}
                        >
                          Live Dictation
                        </button>
                      )}
                    </div>

                    {isRecording && (
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                        Recording {recordSeconds}s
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
                        onClick={() => stopVoiceReply()}
                        className="px-5 py-3 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-sm flex items-center gap-2 transition-colors"
                      >
                        <Square size={16} />
                        <span>Stop Recording ({recordSeconds}s)</span>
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
                          ? 'Speak using "Speak Your Answer" above (transcribed & graded automatically), or type/edit your reply here...'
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
                        <span>Submit Answer to Prof. Nova</span>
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
