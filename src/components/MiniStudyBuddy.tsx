import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Camera,
  CameraOff,
  ChevronRight,
  Eye,
  Mic,
  MicOff,
  Minimize2,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useLanguage, type AppLanguage } from '../hooks/useLanguage';
import { aiService, type BuddyCoachResult } from '../services/ai';
import { cn } from '../lib/utils';

type RobotMood = BuddyCoachResult['robotMood'];
type DetectedExpression = BuddyCoachResult['expression'];

interface BuddyMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  quickTip?: string;
  suggestedRoute?: string;
  expression?: DetectedExpression;
}

const ROUTE_TITLES: Array<{ prefix: string; title: string }> = [
  { prefix: '/dashboard', title: 'Student Dashboard' },
  { prefix: '/study-planner', title: 'AI Study Planner' },
  { prefix: '/learn-hub', title: 'LearnLab Interactive Hub' },
  { prefix: '/ai-chat', title: 'AI Tutor Chat' },
  { prefix: '/mcqs', title: 'MCQs Practice' },
  { prefix: '/explainer', title: 'Concept & Misconception Explainer' },
  { prefix: '/handwritten-grader', title: 'Handwritten Exam Grader' },
  { prefix: '/viva-examiner', title: 'AI Viva Voice Examiner' },
  { prefix: '/quiz-battle', title: '1v1 Quiz Battle Room' },
  { prefix: '/mistake-vault', title: 'Mistake Vault' },
  { prefix: '/mock-exam', title: 'Board Past-Paper Mock Exam' },
  { prefix: '/formula-studio', title: 'Interactive Formula Studio' },
  { prefix: '/mind-map', title: 'Visual Mind-Map Generator' },
  { prefix: '/audio-revision', title: 'Audio Revision Podcast' },
  { prefix: '/sindhi-voice-explainer', title: 'Sindhi Voice Explainer' },
  { prefix: '/subject/', title: 'Subject Interactive Lab' },
];

const LANG_BUTTONS: Array<{ code: AppLanguage; shortLabel: string; speechLang: string }> = [
  { code: 'en', shortLabel: 'EN', speechLang: 'en-US' },
  { code: 'ur', shortLabel: 'اردو', speechLang: 'ur-PK' },
  { code: 'sd', shortLabel: 'سنڌي', speechLang: 'sd-PK' },
  { code: 'ur-latn', shortLabel: 'Roman', speechLang: 'ur-PK' },
];

const GREETINGS: Record<AppLanguage, string> = {
  en: 'Hi! I am Lumi, your study buddy. Turn on my camera or mic anytime and let us solve things together.',
  ur: 'سلام! میں لومی ہوں، آپ کا اسٹڈی دوست۔ کیمرہ یا مائیک آن کریں، ہم مل کر آسانی سے پڑھیں گے۔',
  sd: 'سلام! مان لومي آهيان، توهان جو پڙهائي وارو دوست. ڪئميرا يا مائيڪ آن ڪريو، اچو ته گڏجي سکون.',
  'ur-latn': 'Salam! Main Lumi hoon, aapka study buddy. Camera ya mic on karein, hum mil kar aasani se solve karenge!',
};

const EXPRESSION_LABELS: Record<DetectedExpression, string> = {
  focused: 'Focused',
  happy: 'Happy',
  confused: 'Needs a hand',
  tired: 'Tired',
  stressed: 'Stressed',
  curious: 'Curious',
  neutral: 'Ready',
};

function getPageTitle(pathname: string): string {
  const match = ROUTE_TITLES.find((r) => pathname.startsWith(r.prefix));
  return match ? match.title : 'LearNova Study Workspace';
}

function downsampleAudio(buffer: Float32Array, sampleRate: number, targetRate: number): Float32Array {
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
  const samples = downsampleAudio(merged, inputSampleRate, targetSampleRate);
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

function RobotAvatar({
  mood,
  isSpeaking,
  isThinking,
  isBlinking,
  cameraActive,
  size = 46,
}: {
  mood: RobotMood;
  isSpeaking: boolean;
  isThinking: boolean;
  isBlinking: boolean;
  cameraActive: boolean;
  size?: number;
}) {
  const accentColor =
    mood === 'happy' || mood === 'encouraging'
      ? '#facc15'
      : mood === 'caring'
        ? '#fb7185'
        : mood === 'focused'
          ? '#34d399'
          : '#38bdf8';

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      animate={
        isSpeaking
          ? { y: [0, -3, 0], rotate: [0, -2, 2, 0] }
          : isThinking
            ? { y: [0, -2, 0], rotate: [-3, 3, -3] }
            : { y: [0, -3, 0] }
      }
      transition={{
        duration: isSpeaking ? 0.55 : isThinking ? 1.2 : 2.8,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
    >
      {/* Antenna */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="#64748b" strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="32" cy="5.5" r="3.5" fill={cameraActive ? '#10b981' : accentColor} />

      {/* Ears */}
      <rect x="6" y="27" width="6" height="14" rx="3" fill="#334155" />
      <rect x="52" y="27" width="6" height="14" rx="3" fill="#334155" />

      {/* Head Shell */}
      <rect x="11" y="14" width="42" height="38" rx="14" fill="#1e293b" stroke="#475569" strokeWidth="2" />

      {/* Visor Screen */}
      <rect x="16" y="21" width="32" height="22" rx="9" fill="#0f172a" />

      {/* Eyes */}
      {isBlinking ? (
        <>
          <line x1="21" y1="30" x2="27" y2="30" stroke={accentColor} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="37" y1="30" x2="43" y2="30" stroke={accentColor} strokeWidth="2.4" strokeLinecap="round" />
        </>
      ) : mood === 'happy' || mood === 'encouraging' ? (
        <>
          <path d="M21 31 Q24 27 27 31" stroke={accentColor} strokeWidth="2.6" strokeLinecap="round" fill="none" />
          <path d="M37 31 Q40 27 43 31" stroke={accentColor} strokeWidth="2.6" strokeLinecap="round" fill="none" />
        </>
      ) : mood === 'caring' ? (
        <>
          <circle cx="24" cy="30" r="3.1" fill={accentColor} />
          <circle cx="40" cy="30" r="3.1" fill={accentColor} />
          <line x1="20" y1="25.5" x2="27" y2="27" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="44" y1="25.5" x2="37" y2="27" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="24" cy="30" r="3.3" fill={accentColor} />
          <circle cx="40" cy="30" r="3.3" fill={accentColor} />
          <circle cx="25" cy="29" r="1.1" fill="#ffffff" />
          <circle cx="41" cy="29" r="1.1" fill="#ffffff" />
        </>
      )}

      {/* Blush cheeks when happy/caring */}
      {(mood === 'happy' || mood === 'encouraging' || mood === 'caring') && (
        <>
          <ellipse cx="20.5" cy="34.5" rx="2.3" ry="1.3" fill="#fb7185" opacity="0.55" />
          <ellipse cx="43.5" cy="34.5" rx="2.3" ry="1.3" fill="#fb7185" opacity="0.55" />
        </>
      )}

      {/* Animated Mouth / Voice Bars */}
      {isSpeaking ? (
        <g>
          <rect x="25" y="36" width="2.4" height="4.5" rx="1.2" fill={accentColor}>
            <animate attributeName="height" values="2;6;2" dur="0.35s" repeatCount="indefinite" />
            <animate attributeName="y" values="38;35;38" dur="0.35s" repeatCount="indefinite" />
          </rect>
          <rect x="29.3" y="35" width="2.4" height="6" rx="1.2" fill={accentColor}>
            <animate attributeName="height" values="6;2.5;6" dur="0.28s" repeatCount="indefinite" />
            <animate attributeName="y" values="35;37.5;35" dur="0.28s" repeatCount="indefinite" />
          </rect>
          <rect x="33.6" y="35.5" width="2.4" height="5" rx="1.2" fill={accentColor}>
            <animate attributeName="height" values="3;6.5;3" dur="0.32s" repeatCount="indefinite" />
            <animate attributeName="y" values="37;34.8;37" dur="0.32s" repeatCount="indefinite" />
          </rect>
          <rect x="37.8" y="36.5" width="2.4" height="3.5" rx="1.2" fill={accentColor}>
            <animate attributeName="height" values="5;2;5" dur="0.38s" repeatCount="indefinite" />
            <animate attributeName="y" values="35.5;38;35.5" dur="0.38s" repeatCount="indefinite" />
          </rect>
        </g>
      ) : isThinking ? (
        <circle cx="32" cy="38" r="2.2" fill={accentColor} />
      ) : (
        <path
          d="M27 37 Q32 41 37 37"
          stroke={accentColor}
          strokeWidth="2.2"
          strokeLinecap="round"
          fill="none"
        />
      )}

      {/* Little Collar / Neck */}
      <rect x="24" y="53" width="16" height="5" rx="2.5" fill="#475569" />
    </motion.svg>
  );
}

export default function MiniStudyBuddy() {
  const { user, profile } = useAuth();
  const { language, setLanguage } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();

  const hiddenRoute =
    location.pathname.startsWith('/login') ||
    location.pathname.startsWith('/registration') ||
    location.pathname.startsWith('/admin');

  const [isOpen, setIsOpen] = useState(false);
  const [robotMood, setRobotMood] = useState<RobotMood>('happy');
  const [expression, setExpression] = useState<DetectedExpression>('neutral');
  const [isBlinking, setIsBlinking] = useState(false);

  const [messages, setMessages] = useState<BuddyMessage[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text: GREETINGS[language] || GREETINGS.en,
    },
  ]);
  const messagesRef = useRef<BuddyMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const [inputText, setInputText] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [showCornerBubble, setShowCornerBubble] = useState(false);
  const [cornerBubbleText, setCornerBubbleText] = useState('');

  // Camera state (captureVideoRef stays permanently mounted while cameraOn is true)
  const [cameraOn, setCameraOn] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [autoVision, setAutoVision] = useState(true);
  const captureVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Voice mic state (SpeechRecognition OR Audio Clip WAV recorder)
  const [listening, setListening] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'none' | 'speech' | 'wav'>('none');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recognitionRef = useRef<any>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(44100);
  const recordTimerRef = useRef<number | null>(null);

  // Shared audio element to preserve gesture unlock across async calls
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const isBusyRef = useRef(false);

  const isRtl = language === 'ur' || language === 'sd';

  const unlockAudio = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
    }
    try {
      // Touch audio element synchronously inside gesture
      audioElRef.current.muted = false;
    } catch {}
  }, []);

  // Natural blinking loop
  useEffect(() => {
    const interval = setInterval(() => {
      setIsBlinking(true);
      setTimeout(() => setIsBlinking(false), 150);
    }, 3400);
    return () => clearInterval(interval);
  }, []);

  // Scroll chat smoothly
  useEffect(() => {
    if (isOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (captureVideoRef.current) {
      captureVideoRef.current.srcObject = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setCameraOn(false);
  }, []);

  const stopMicCleanup = useCallback(() => {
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
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setListening(false);
    setRecordingMode('none');
    setRecordSeconds(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setIsSpeaking(false);
  }, []);

  useEffect(() => {
    if (hiddenRoute) {
      stopCamera();
      stopMicCleanup();
      stopSpeaking();
      setIsOpen(false);
    }
  }, [hiddenRoute, stopCamera, stopMicCleanup, stopSpeaking]);

  useEffect(() => {
    return () => {
      stopCamera();
      stopMicCleanup();
      stopSpeaking();
    };
  }, [stopCamera, stopMicCleanup, stopSpeaking]);

  // Attach active MediaStream to both persistent capture <video> and visible preview <video>
  useEffect(() => {
    if (cameraOn && streamRef.current) {
      if (captureVideoRef.current && captureVideoRef.current.srcObject !== streamRef.current) {
        captureVideoRef.current.srcObject = streamRef.current;
        captureVideoRef.current.play().catch(() => {});
      }
      if (isOpen && previewVideoRef.current && previewVideoRef.current.srcObject !== streamRef.current) {
        previewVideoRef.current.srcObject = streamRef.current;
        previewVideoRef.current.play().catch(() => {});
      }
    }
  }, [cameraOn, isOpen]);

  const speakBrowserFallback = useCallback((text: string, langCode: AppLanguage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setIsSpeaking(false);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices?.() || [];
      const desiredPrefix = langCode === 'en' ? 'en' : langCode === 'ur' || langCode === 'ur-latn' ? 'ur' : 'sd';
      const matchingVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith(desiredPrefix)) ||
        (langCode === 'sd' ? voices.find((v) => v.lang.toLowerCase().startsWith('ur')) : undefined);
      if (matchingVoice) {
        utter.voice = matchingVoice;
        utter.lang = matchingVoice.lang;
      } else {
        utter.lang = langCode === 'en' ? 'en-US' : 'ur-PK';
      }
      utter.rate = 0.98;
      utter.pitch = 1.06;
      utter.onend = () => setIsSpeaking(false);
      utter.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utter);
    } catch {
      setIsSpeaking(false);
    }
  }, []);

  const speakText = useCallback(
    async (text: string, langCode: AppLanguage) => {
      const clean = text.trim();
      if (!clean) return;
      stopSpeaking();
      setIsSpeaking(true);

      const stylePrompt =
        langCode === 'sd'
          ? 'Warm, cheerful, friendly Sindhi study buddy speaking kindly to a student.'
          : langCode === 'ur' || langCode === 'ur-latn'
            ? 'Warm, cheerful, friendly Pakistani Urdu study buddy speaking kindly to a student.'
            : 'Warm, cheerful, friendly young study companion robot speaking briefly and encouragingly.';

      try {
        const res = await aiService.synthesizeVoice({
          text: clean.slice(0, 800),
          voiceName: 'Kore',
          style: stylePrompt,
        });

        if (res.fallbackMode === 'browser-tts' || !res.audioBase64) {
          speakBrowserFallback(clean, langCode);
          return;
        }

        const audio = audioElRef.current || new Audio();
        audioElRef.current = audio;
        audio.src = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
        audio.onended = () => setIsSpeaking(false);
        audio.onerror = () => speakBrowserFallback(clean, langCode);
        await audio.play();
      } catch {
        speakBrowserFallback(clean, langCode);
      }
    },
    [speakBrowserFallback, stopSpeaking]
  );

  const captureCameraFrame = useCallback((): string | null => {
    const video = captureVideoRef.current || previewVideoRef.current;
    if (!cameraOn || !video || video.readyState < 2 || video.videoWidth === 0) {
      return null;
    }
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const canvas = canvasRef.current;
    const width = 320;
    const height = Math.max(180, Math.round((video.videoHeight / video.videoWidth) * width));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    const idx = dataUrl.indexOf(',');
    return idx !== -1 ? dataUrl.slice(idx + 1) : null;
  }, [cameraOn]);

  const askLumi = useCallback(
    async (
      userMessage?: string,
      includeCamera = true,
      audioPayload?: { base64: string; mimeType: string }
    ) => {
      if (isBusyRef.current) return;
      const trimmed = (userMessage || '').trim();
      const snapshot = includeCamera ? captureCameraFrame() : null;
      if (!trimmed && !snapshot && !audioPayload) {
        if (includeCamera && cameraOn) {
          setStatusError('Camera is still warming up—tap Check Mood again in a second.');
        }
        return;
      }

      setStatusError(null);
      isBusyRef.current = true;
      setIsThinking(true);
      setRobotMood('thinking');

      const optimisticUserId = `u_${Date.now()}`;
      if (trimmed) {
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: optimisticUserId, role: 'user', text: trimmed },
        ]);
      } else if (audioPayload) {
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: optimisticUserId, role: 'user', text: 'Voice message sent...' },
        ]);
      }

      try {
        const recentHistory = messagesRef.current.slice(-6).map((m) => ({
          role: m.role,
          text: m.text,
        }));

        const res = await aiService.buddyCoach({
          message: trimmed || undefined,
          base64Image: snapshot || undefined,
          mimeType: snapshot ? 'image/jpeg' : undefined,
          audioBase64: audioPayload?.base64,
          audioMimeType: audioPayload?.mimeType,
          currentRoute: location.pathname,
          pageTitle: getPageTitle(location.pathname),
          studentName: profile?.displayName || user?.displayName || undefined,
          language,
          history: recentHistory,
        });

        setExpression(res.expression);
        setRobotMood(res.robotMood);
        setMessages((prev) => {
          const updated = res.transcribedMessage
            ? prev.map((m) => (m.id === optimisticUserId ? { ...m, text: res.transcribedMessage! } : m))
            : prev;
          return [
            ...updated.slice(-14),
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              text: res.reply,
              quickTip: res.quickTip,
              suggestedRoute: res.suggestedRoute,
              expression: res.expression,
            },
          ];
        });

        if (!isOpen) {
          setCornerBubbleText(res.reply);
          setShowCornerBubble(true);
        }

        if (autoSpeak) {
          void speakText(res.reply, language);
        }
      } catch (err: any) {
        setRobotMood('caring');
        const fallbackErr =
          err?.message || 'I hit a tiny bump connecting right now. Try asking again in a second!';
        setStatusError(fallbackErr);
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: `err_${Date.now()}`, role: 'assistant', text: fallbackErr },
        ]);
        if (!isOpen) {
          setCornerBubbleText(fallbackErr);
          setShowCornerBubble(true);
        }
      } finally {
        setIsThinking(false);
        isBusyRef.current = false;
      }
    },
    [
      autoSpeak,
      cameraOn,
      captureCameraFrame,
      isOpen,
      language,
      location.pathname,
      profile?.displayName,
      speakText,
      user?.displayName,
    ]
  );

  // Periodic camera expression check-in every 25s when Camera + Auto-Check are active
  useEffect(() => {
    if (!cameraOn || !autoVision || hiddenRoute) return;
    const timer = setInterval(() => {
      if (!isBusyRef.current && !isSpeaking) {
        void askLumi('', true);
      }
    }, 25000);
    return () => clearInterval(timer);
  }, [askLumi, autoVision, cameraOn, hiddenRoute, isSpeaking]);

  const toggleCamera = async () => {
    unlockAudio();
    setStatusError(null);
    if (cameraOn) {
      stopCamera();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusError('Camera access is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);

      // Poll cleanly for first ready video frame (up to 3.5s) then run initial expression check
      let attempts = 0;
      const waitForFrame = () => {
        attempts++;
        const v = captureVideoRef.current || previewVideoRef.current;
        if (v && v.readyState >= 2 && v.videoWidth > 0) {
          if (!isBusyRef.current) {
            void askLumi('', true);
          }
          return;
        }
        if (attempts < 22 && streamRef.current) {
          setTimeout(waitForFrame, 160);
        }
      };
      setTimeout(waitForFrame, 250);
    } catch {
      setStatusError('Camera permission was blocked. Allow camera access so Lumi can see your expression.');
    }
  };

  const startWavVoiceRecorder = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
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

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (evt) => {
        const input = evt.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(ctx.destination);

      setListening(true);
      setRecordingMode('wav');
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      stopMicCleanup();
      setStatusError('Microphone permission was denied. Enable mic access or type your message below.');
    }
  }, [stopMicCleanup]);

  const stopWavAndSend = useCallback(() => {
    const chunks = [...pcmChunksRef.current];
    const sr = sampleRateRef.current;
    stopMicCleanup();
    if (chunks.length > 0) {
      const base64 = encodeWavBase64(chunks, sr, 16000);
      void askLumi('', cameraOn, { base64, mimeType: 'audio/wav' });
    }
  }, [askLumi, cameraOn, stopMicCleanup]);

  const toggleMic = () => {
    unlockAudio();
    setStatusError(null);

    if (listening) {
      if (recordingMode === 'wav') {
        stopWavAndSend();
      } else {
        stopMicCleanup();
      }
      return;
    }

    stopSpeaking();

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    // Chrome/WebSpeech typically lacks sd-PK; use real WAV audio clip transcription for Sindhi or when WebSpeech is unavailable
    if (!SpeechRecognitionCtor || language === 'sd') {
      void startWavVoiceRecorder();
      return;
    }

    const recognition = new SpeechRecognitionCtor();
    const langMeta = LANG_BUTTONS.find((l) => l.code === language);
    recognition.lang = langMeta?.speechLang || 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setListening(true);
      setRecordingMode('speech');
    };
    recognition.onerror = (evt: any) => {
      const errCode = String(evt?.error || '');
      stopMicCleanup();
      if (errCode === 'language-not-supported' || errCode === 'service-not-allowed' || errCode === 'network') {
        void startWavVoiceRecorder();
        return;
      }
      if (errCode === 'not-allowed') {
        setStatusError('Microphone permission blocked. Enable mic access or type your message below.');
      } else if (errCode && errCode !== 'aborted' && errCode !== 'no-speech') {
        setStatusError(`Mic error (${errCode}). Tap mic again or type your message.`);
      }
    };
    recognition.onend = () => {
      setListening(false);
      setRecordingMode('none');
    };
    recognition.onresult = (event: any) => {
      const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        void askLumi(transcript, cameraOn);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      stopMicCleanup();
      void startWavVoiceRecorder();
    }
  };

  const handleLanguageChange = (nextLang: AppLanguage) => {
    unlockAudio();
    setLanguage(nextLang);
    setStatusError(null);
    setMessages((prev) => [
      ...prev.slice(-12),
      {
        id: `lang_${Date.now()}`,
        role: 'assistant',
        text: GREETINGS[nextLang] || GREETINGS.en,
      },
    ]);
    if (autoSpeak) {
      void speakText(GREETINGS[nextLang] || GREETINGS.en, nextLang);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    const val = inputText.trim();
    if (!val || isThinking) return;
    setInputText('');
    void askLumi(val, cameraOn);
  };

  const quickPrompts = useMemo(
    () => [
      { label: 'Guide me here', prompt: `Guide me simply on how to use ${getPageTitle(location.pathname)}.` },
      { label: 'I feel stuck', prompt: 'I feel stuck right now. Give me one simple encouraging tip to restart.' },
      { label: 'Motivate me', prompt: 'Give me quick friendly study motivation!' },
    ],
    [location.pathname]
  );

  if (hiddenRoute) return null;

  return (
    <div className="fixed bottom-24 right-4 lg:bottom-5 lg:right-5 z-[120] flex flex-col items-end gap-2.5 pointer-events-none">
      {/* Persistent hidden video feed when camera is active so snapshots never fail on toggle */}
      {cameraOn && (
        <video
          ref={captureVideoRef}
          autoPlay
          muted
          playsInline
          className="sr-only pointer-events-none"
        />
      )}

      {/* Corner speech bubble when minimized */}
      <AnimatePresence>
        {!isOpen && showCornerBubble && cornerBubbleText && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.94 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto max-w-[260px] bg-card border border-border rounded-2xl p-3 shadow-xl text-xs text-foreground relative"
          >
            <button
              type="button"
              onClick={() => setShowCornerBubble(false)}
              aria-label="Dismiss Lumi message"
              className="absolute top-2 right-2 p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <X size={12} />
            </button>
            <p
              dir={isRtl ? 'rtl' : 'ltr'}
              className="pr-5 leading-relaxed cursor-pointer"
              onClick={() => {
                setShowCornerBubble(false);
                setIsOpen(true);
              }}
            >
              {cornerBubbleText}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expanded Mini Robot Companion Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.section
            initial={{ opacity: 0, y: 16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Lumi Study Companion"
            className="pointer-events-auto w-[345px] max-w-[calc(100vw-2rem)] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-slate-900/95 border border-border flex items-center justify-center shrink-0">
                  <RobotAvatar
                    mood={robotMood}
                    isSpeaking={isSpeaking}
                    isThinking={isThinking}
                    isBlinking={isBlinking}
                    cameraActive={cameraOn}
                    size={40}
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground truncate">Lumi · Study Buddy</h3>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {isSpeaking
                      ? 'Speaking...'
                      : isThinking
                        ? 'Thinking...'
                        : listening
                          ? recordingMode === 'wav'
                            ? `Recording voice (${recordSeconds}s)...`
                            : 'Listening...'
                          : cameraOn
                            ? `Mood: ${EXPRESSION_LABELS[expression]}`
                            : getPageTitle(location.pathname)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    unlockAudio();
                    if (isSpeaking) stopSpeaking();
                    setAutoSpeak((v) => !v);
                  }}
                  title={autoSpeak ? 'Mute voice replies' : 'Enable voice replies'}
                  aria-label={autoSpeak ? 'Mute voice replies' : 'Enable voice replies'}
                  className={cn(
                    'p-2 rounded-lg transition-colors',
                    autoSpeak
                      ? 'text-primary bg-primary/10 hover:bg-primary/20'
                      : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  {autoSpeak ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Minimize Lumi"
                  aria-label="Minimize Lumi"
                  className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <Minimize2 size={15} />
                </button>
              </div>
            </div>

            {/* Language Selector Row */}
            <div className="px-3.5 py-2 border-b border-border flex items-center justify-between gap-2 bg-background">
              <div className="flex items-center gap-1 p-0.5 bg-muted rounded-lg flex-1">
                {LANG_BUTTONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleLanguageChange(opt.code)}
                    className={cn(
                      'flex-1 py-1 px-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap',
                      language === opt.code
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            {/* Camera Expression Strip */}
            <div className="px-3.5 py-2.5 border-b border-border bg-muted/20 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={toggleCamera}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap',
                    cameraOn
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-card border border-border text-foreground hover:bg-muted'
                  )}
                >
                  {cameraOn ? <Camera size={14} /> : <CameraOff size={14} />}
                  <span>{cameraOn ? 'Camera On' : 'See My Expression'}</span>
                </button>

                {cameraOn && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isThinking}
                      onClick={() => {
                        unlockAudio();
                        void askLumi('', true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-[11px] font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Eye size={13} />
                      <span>Check Mood</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoVision((v) => !v)}
                      title="Toggle automatic expression check-ins every 25s"
                      className={cn(
                        'px-2 py-1.5 rounded-xl text-[11px] font-medium border transition-colors whitespace-nowrap',
                        autoVision
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {autoVision ? 'Auto 25s' : 'Manual'}
                    </button>
                  </div>
                )}
              </div>

              {cameraOn && (
                <div className="flex items-center gap-3 pt-1">
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-20 h-14 rounded-xl object-cover bg-slate-950 border border-border -scale-x-100 shrink-0"
                  />
                  <div className="min-w-0 text-[11px] text-muted-foreground space-y-0.5">
                    <p className="font-semibold text-foreground">
                      Detected: {EXPRESSION_LABELS[expression]}
                    </p>
                    <p className="leading-snug">
                      Snapshots stay private and are never saved.
                    </p>
                  </div>
                </div>
              )}

              {statusError && (
                <p className="text-[11px] text-red-600 dark:text-red-400 leading-snug">
                  {statusError}
                </p>
              )}
            </div>

            {/* Conversation Feed */}
            <div className="px-3.5 py-3 space-y-2.5 max-h-56 overflow-y-auto custom-scrollbar bg-background">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    'flex flex-col gap-1',
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  )}
                >
                  <div
                    dir={isRtl ? 'rtl' : 'ltr'}
                    className={cn(
                      'max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed',
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground font-medium'
                        : 'bg-muted text-foreground'
                    )}
                  >
                    <p>{msg.text}</p>
                    {msg.quickTip && (
                      <p className="mt-1.5 pt-1.5 border-t border-border/60 text-[11px] text-muted-foreground">
                        {msg.quickTip}
                      </p>
                    )}
                    {msg.role === 'assistant' && (
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            unlockAudio();
                            void speakText(msg.text, language);
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <Volume2 size={11} />
                          <span>Listen</span>
                        </button>
                        {msg.suggestedRoute && (
                          <button
                            type="button"
                            onClick={() => navigate(msg.suggestedRoute!)}
                            className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-primary hover:underline"
                          >
                            <span>Open tool</span>
                            <ChevronRight size={11} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isThinking && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
                  <Sparkles size={13} className="text-primary animate-spin" />
                  <span>Lumi is thinking...</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Prompts */}
            <div className="px-3.5 py-2 border-t border-border flex items-center gap-1.5 overflow-x-auto scrollbar-hide bg-muted/20">
              {quickPrompts.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={isThinking}
                  onClick={() => {
                    unlockAudio();
                    void askLumi(qp.prompt, cameraOn);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-medium text-foreground whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                >
                  {qp.label}
                </button>
              ))}
            </div>

            {/* Voice & Text Input */}
            <form
              onSubmit={handleSubmit}
              className="p-2.5 border-t border-border bg-card flex items-center gap-2"
            >
              <button
                type="button"
                onClick={toggleMic}
                aria-label={listening ? 'Stop voice input' : 'Talk to Lumi'}
                title={
                  listening
                    ? recordingMode === 'wav'
                      ? 'Tap to stop and send voice message'
                      : 'Stop listening'
                    : 'Speak in English, Urdu, or Sindhi'
                }
                className={cn(
                  'p-2.5 rounded-xl transition-colors shrink-0 inline-flex items-center gap-1',
                  listening
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                )}
              >
                {listening ? (
                  recordingMode === 'wav' ? <Square size={15} /> : <MicOff size={16} />
                ) : (
                  <Mic size={16} />
                )}
                {listening && recordingMode === 'wav' && (
                  <span className="text-[10px] font-bold tabular-nums">{recordSeconds}s</span>
                )}
              </button>

              <input
                type="text"
                dir={isRtl ? 'rtl' : 'ltr'}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  listening
                    ? recordingMode === 'wav'
                      ? 'Recording... tap red button to send'
                      : 'Listening...'
                    : language === 'ur'
                      ? 'لومی سے پوچھیں...'
                      : language === 'sd'
                        ? 'لومي کان پڇو...'
                        : 'Ask Lumi anything...'
                }
                className="flex-1 min-w-0 px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground outline-none focus:ring-2 focus:ring-primary/30"
              />

              <button
                type="submit"
                disabled={!inputText.trim() || isThinking}
                aria-label="Send message to Lumi"
                className="p-2.5 rounded-xl bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
              >
                <Send size={15} />
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Minimized Corner Robot Dock Button */}
      <motion.button
        type="button"
        onClick={() => {
          unlockAudio();
          setShowCornerBubble(false);
          setIsOpen((prev) => !prev);
        }}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        aria-label={isOpen ? 'Close Lumi Study Buddy' : 'Open Lumi Study Buddy'}
        title="Lumi — Camera & Voice Study Buddy (English / اردو / سنڌي)"
        className="pointer-events-auto relative w-14 h-14 rounded-2xl bg-slate-900 border-2 border-primary/70 shadow-xl hover:shadow-2xl flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <RobotAvatar
          mood={robotMood}
          isSpeaking={isSpeaking}
          isThinking={isThinking}
          isBlinking={isBlinking}
          cameraActive={cameraOn}
          size={44}
        />
        {cameraOn && (
          <span
            title="Camera active"
            className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow"
          >
            <Camera size={9} />
          </span>
        )}
      </motion.button>
    </div>
  );
}
