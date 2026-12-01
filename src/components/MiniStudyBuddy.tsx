import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Camera,
  CameraOff,
  ChevronRight,
  Eye,
  Laugh,
  MessageCircleHeart,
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
import { type AppLanguage } from '../hooks/useLanguage';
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

const BUDDY_LANG_STORAGE_KEY = 'learnova_buddy_lang';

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
  { code: 'ur', shortLabel: 'اردو', speechLang: 'ur-PK' },
  { code: 'en', shortLabel: 'EN', speechLang: 'en-US' },
  { code: 'sd', shortLabel: 'سنڌي', speechLang: 'sd-PK' },
  { code: 'ur-latn', shortLabel: 'Roman', speechLang: 'ur-PK' },
];

const URDU_WELCOME_JOKES = [
  'السلام علیکم دوست! میں لومی ہوں، آپ کا خوش مزاج ساتھی۔ کتاب سے ڈرنا نہیں، کیونکہ استاد کہتے ہیں جو سوتا ہے وہ کھوتا ہے... پر امتحان سے ایک رات پہلے جاگنے والا سب یاد کر لیتا ہے! آئیں گپ شپ کریں یا پڑھائی شروع کریں۔',
  'خوش آمدید دوست! میں لومی ہوں۔ ایک لطیفہ سنیں: استاد نے پوچھا نیوٹن کے سر پر سیب گرا تو اس نے کشش ثقل دریافت کی، اگر تمہارے سر پر گرتا تو؟ شاگرد بولا سر ہم تو دھو کر کھا جاتے! بتائیں آج کس موضوع پر گپ شپ کریں؟',
  'السلام علیکم! میں لومی ہوں، آپ کا پیارا روبوٹ دوست۔ پڑھائی میں ٹینشن بالکل نہیں لینی، ورنہ دماغ بھی موبائل کی طرح "لو بیٹری" دکھانے لگتا ہے! چلیں ہنستے مسکراتے آگے بڑھتے ہیں۔',
];

function buildGreeting(langCode: AppLanguage, name?: string): string {
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  if (langCode === 'ur') {
    const base = URDU_WELCOME_JOKES[Math.floor(Math.random() * URDU_WELCOME_JOKES.length)];
    return firstName ? `${firstName} بھائی، ${base}` : base;
  }
  if (langCode === 'sd') {
    return firstName
      ? `سلام ${firstName}! مان لومي آهيان، توهان جو کلندڙ پڙهائي دوست. اچو ته گڏجي ڳالهيون ڪيون، کلون ۽ سولائي سان سکون!`
      : 'سلام دوست! مان لومي آهيان، توهان جو کلندڙ پڙهائي دوست. اچو ته گڏجي ڳالهيون ڪيون، لطيفا ٻڌون ۽ سولائي سان سکون!';
  }
  if (langCode === 'ur-latn') {
    return firstName
      ? `Salam ${firstName}! Main Lumi hoon, aapka friendly dost. Tension bilkul nahi leni — aayein gap-shap karein, joke sunein aur aasani se padhein!`
      : 'Salam dost! Main Lumi hoon, aapka friendly robot buddy. Aayein gap-shap karein, halka sa joke sunein aur mil kar padhein!';
  }
  return firstName
    ? `Hey ${firstName}! I am Lumi, your friendly corner buddy. Ask me for a joke, chat anytime, or turn on my camera so we can study together!`
    : 'Hey there! I am Lumi, your cheerful corner buddy. Ask me for a joke, chat anytime, or turn on my camera so we can study together!';
}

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
  size = 66,
}: {
  mood: RobotMood;
  isSpeaking: boolean;
  isThinking: boolean;
  isBlinking: boolean;
  cameraActive: boolean;
  size?: number;
}) {
  const uid = useId().replace(/:/g, '');
  const accentColor =
    mood === 'happy' || mood === 'encouraging'
      ? '#fbbf24'
      : mood === 'caring'
        ? '#fb7185'
        : mood === 'focused'
          ? '#34d399'
          : '#38bdf8';

  const secondaryGlow =
    mood === 'happy' || mood === 'encouraging'
      ? '#fde68a'
      : mood === 'caring'
        ? '#fda4af'
        : mood === 'focused'
          ? '#6ee7b7'
          : '#7dd3fc';

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 88 94"
      fill="none"
      aria-hidden="true"
      animate={
        isSpeaking
          ? { y: [0, -3.5, 0], rotate: [0, -2.5, 2.5, 0] }
          : isThinking
            ? { y: [0, -2, 0], rotate: [-3, 3, -3] }
            : { y: [0, -4, 0] }
      }
      transition={{
        duration: isSpeaking ? 0.52 : isThinking ? 1.15 : 2.9,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
    >
      <defs>
        <linearGradient id={`${uid}-shell`} x1="18" y1="18" x2="70" y2="78" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="52%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="16" y1="16" x2="72" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.65" />
          <stop offset="50%" stopColor={accentColor} stopOpacity="0.45" />
          <stop offset="100%" stopColor="#475569" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id={`${uid}-visor`} x1="20" y1="24" x2="68" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#090f1e" />
          <stop offset="100%" stopColor="#111c33" />
        </linearGradient>
        <linearGradient id={`${uid}-sheen`} x1="20" y1="24" x2="48" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${uid}-orb`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor={secondaryGlow} />
          <stop offset="100%" stopColor={accentColor} />
        </radialGradient>
      </defs>

      {/* Soft Hover Shadow */}
      <ellipse cx="44" cy="89" rx="20" ry="3.6" fill="#020617" opacity="0.38" />

      {/* Left & Right Waving Mini Hands */}
      <motion.g
        animate={
          isSpeaking || mood === 'happy' || mood === 'encouraging'
            ? { rotate: [0, -14, 8, 0] }
            : { rotate: [0, -4, 0] }
        }
        style={{ transformOrigin: '24px 70px' }}
        transition={{ duration: isSpeaking ? 0.65 : 2.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <rect x="13" y="65" width="9" height="14" rx="4.5" fill={`url(#${uid}-shell)`} stroke="#475569" strokeWidth="1.5" />
        <circle cx="17.5" cy="75" r="2.2" fill={accentColor} opacity="0.85" />
      </motion.g>

      <motion.g
        animate={
          isSpeaking || mood === 'happy' || mood === 'encouraging'
            ? { rotate: [0, 16, -8, 0] }
            : { rotate: [0, 4, 0] }
        }
        style={{ transformOrigin: '64px 70px' }}
        transition={{ duration: isSpeaking ? 0.65 : 2.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <rect x="66" y="65" width="9" height="14" rx="4.5" fill={`url(#${uid}-shell)`} stroke="#475569" strokeWidth="1.5" />
        <circle cx="70.5" cy="75" r="2.2" fill={accentColor} opacity="0.85" />
      </motion.g>

      {/* Compact Rounded Torso with Glowing Nova Core */}
      <rect x="25" y="61" width="38" height="22" rx="11" fill={`url(#${uid}-shell)`} stroke={`url(#${uid}-rim)`} strokeWidth="1.8" />
      <rect x="36" y="66.5" width="16" height="10" rx="5" fill="#090f1e" stroke="#334155" strokeWidth="1" />
      <path d="M44 68.4 L46.2 71.5 L44 74.6 L41.8 71.5 Z" fill={`url(#${uid}-orb)`} />

      {/* Top Antenna + Glowing Beacon */}
      <line x1="44" y1="8.5" x2="44" y2="18" stroke="#64748b" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="44" cy="7.5" r="6.8" fill={cameraActive ? '#10b981' : accentColor} opacity="0.24" />
      <circle cx="44" cy="7.5" r="4.3" fill={cameraActive ? '#10b981' : `url(#${uid}-orb)`} />

      {/* Contoured Side Audio Ear Pods */}
      <rect x="7" y="31" width="8" height="20" rx="4" fill="#1e293b" stroke="#475569" strokeWidth="1.5" />
      <rect x="9.5" y="36" width="2.8" height="10" rx="1.4" fill={accentColor} opacity="0.85" />
      <rect x="73" y="31" width="8" height="20" rx="4" fill="#1e293b" stroke="#475569" strokeWidth="1.5" />
      <rect x="75.7" y="36" width="2.8" height="10" rx="1.4" fill={accentColor} opacity="0.85" />

      {/* Sculpted Head Shell */}
      <rect x="13" y="17" width="62" height="47" rx="20" fill={`url(#${uid}-shell)`} stroke={`url(#${uid}-rim)`} strokeWidth="2.2" />

      {/* Subtle Forehead Camera Sensor Ring */}
      <circle cx="44" cy="21.5" r="2.1" fill={cameraActive ? '#10b981' : '#334155'} stroke="#64748b" strokeWidth="0.9" />

      {/* Curved OLED Visor Screen */}
      <rect x="19" y="25" width="50" height="32" rx="13" fill={`url(#${uid}-visor)`} stroke="#334155" strokeWidth="1.2" />

      {/* Diagonal Glass Sheen */}
      <path d="M22 33 C22 27.5 26.5 25.5 32 25.5 L50 25.5 L26 49 C23 47 22 44 22 40 Z" fill={`url(#${uid}-sheen)`} />

      {/* Expressive Eyes */}
      {isBlinking ? (
        <>
          <path d="M27 38 Q32 41 37 38" stroke={accentColor} strokeWidth="2.8" strokeLinecap="round" fill="none" />
          <path d="M51 38 Q56 41 61 38" stroke={accentColor} strokeWidth="2.8" strokeLinecap="round" fill="none" />
        </>
      ) : mood === 'happy' || mood === 'encouraging' ? (
        <>
          <path d="M27 39 Q32 32.5 37 39" stroke={accentColor} strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <path d="M51 39 Q56 32.5 61 39" stroke={accentColor} strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </>
      ) : mood === 'caring' ? (
        <>
          <circle cx="32" cy="38" r="4.3" fill={accentColor} />
          <circle cx="56" cy="38" r="4.3" fill={accentColor} />
          <circle cx="33.4" cy="36.5" r="1.5" fill="#ffffff" />
          <circle cx="57.4" cy="36.5" r="1.5" fill="#ffffff" />
          <line x1="27" y1="31.5" x2="36" y2="33.5" stroke="#94a3b8" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="61" y1="31.5" x2="52" y2="33.5" stroke="#94a3b8" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="32" cy="38" r="4.6" fill={accentColor} />
          <circle cx="56" cy="38" r="4.6" fill={accentColor} />
          <circle cx={isThinking ? 34 : 33.4} cy={isThinking ? 36.4 : 36.4} r="1.7" fill="#ffffff" />
          <circle cx={isThinking ? 58 : 57.4} cy={isThinking ? 36.4 : 36.4} r="1.7" fill="#ffffff" />
        </>
      )}

      {/* Warm Rosy Cheeks */}
      {(mood === 'happy' || mood === 'encouraging' || mood === 'caring') && (
        <>
          <ellipse cx="26.5" cy="44.2" rx="3.4" ry="1.8" fill="#fb7185" opacity="0.52" />
          <ellipse cx="61.5" cy="44.2" rx="3.4" ry="1.8" fill="#fb7185" opacity="0.52" />
        </>
      )}

      {/* Animated Equalizer Voice Mouth or Smile */}
      {isSpeaking ? (
        <g>
          <rect x="33.5" y="47" width="2.8" height="5" rx="1.4" fill={accentColor}>
            <animate attributeName="height" values="2.5;7.5;2.5" dur="0.36s" repeatCount="indefinite" />
            <animate attributeName="y" values="49;46;49" dur="0.36s" repeatCount="indefinite" />
          </rect>
          <rect x="38.2" y="45.5" width="2.8" height="8" rx="1.4" fill={accentColor}>
            <animate attributeName="height" values="8;3;8" dur="0.28s" repeatCount="indefinite" />
            <animate attributeName="y" values="45.5;48.5;45.5" dur="0.28s" repeatCount="indefinite" />
          </rect>
          <rect x="42.9" y="45" width="2.8" height="9" rx="1.4" fill={accentColor}>
            <animate attributeName="height" values="4;9;4" dur="0.31s" repeatCount="indefinite" />
            <animate attributeName="y" values="48;45;48" dur="0.31s" repeatCount="indefinite" />
          </rect>
          <rect x="47.6" y="46" width="2.8" height="7" rx="1.4" fill={accentColor}>
            <animate attributeName="height" values="7;2.8;7" dur="0.34s" repeatCount="indefinite" />
            <animate attributeName="y" values="46;48.6;46" dur="0.34s" repeatCount="indefinite" />
          </rect>
          <rect x="52.3" y="47" width="2.8" height="5" rx="1.4" fill={accentColor}>
            <animate attributeName="height" values="3;6.5;3" dur="0.39s" repeatCount="indefinite" />
            <animate attributeName="y" values="48.5;46.5;48.5" dur="0.39s" repeatCount="indefinite" />
          </rect>
        </g>
      ) : isThinking ? (
        <circle cx="44" cy="49.5" r="2.7" fill={accentColor} />
      ) : mood === 'happy' || mood === 'encouraging' ? (
        <path
          d="M36 47.5 Q44 54.5 52 47.5 Z"
          fill={accentColor}
          opacity="0.92"
        />
      ) : (
        <path
          d="M37.5 48.2 Q44 52.8 50.5 48.2"
          stroke={accentColor}
          strokeWidth="2.6"
          strokeLinecap="round"
          fill="none"
        />
      )}
    </motion.svg>
  );
}

export default function MiniStudyBuddy() {
  const { user, profile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const hiddenRoute =
    location.pathname.startsWith('/login') ||
    location.pathname.startsWith('/registration') ||
    location.pathname.startsWith('/admin');

  // Lumi defaults to Urdu so it automatically welcomes and jokes warmly in Urdu on screen
  const [buddyLang, setBuddyLang] = useState<AppLanguage>(() => {
    try {
      const saved = localStorage.getItem(BUDDY_LANG_STORAGE_KEY) as AppLanguage | null;
      if (saved && LANG_BUTTONS.some((o) => o.code === saved)) return saved;
    } catch {}
    return 'ur';
  });

  const displayName = profile?.displayName || user?.displayName || '';
  const initialGreetingRef = useRef<string>(buildGreeting(buddyLang, displayName));

  const [isOpen, setIsOpen] = useState(false);
  const [robotMood, setRobotMood] = useState<RobotMood>('happy');
  const [expression, setExpression] = useState<DetectedExpression>('neutral');
  const [isBlinking, setIsBlinking] = useState(false);

  const [messages, setMessages] = useState<BuddyMessage[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text: initialGreetingRef.current,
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
  const [hasWelcomed, setHasWelcomed] = useState(false);

  // Camera state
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

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const pendingAutoSpeakRef = useRef<{ text: string; lang: AppLanguage } | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const isBusyRef = useRef(false);

  const isRtl = buddyLang === 'ur' || buddyLang === 'sd';

  const unlockAudio = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
    }
    try {
      audioElRef.current.muted = false;
    } catch {}
  }, []);

  // Natural blinking loop
  useEffect(() => {
    const interval = setInterval(() => {
      setIsBlinking(true);
      setTimeout(() => setIsBlinking(false), 150);
    }, 3200);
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

  const speakBrowserFallback = useCallback(
    (text: string, langCode: AppLanguage, queueIfBlocked = false) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsSpeaking(false);
        return;
      }
      const hasUserActivation =
        typeof navigator !== 'undefined' && 'userActivation' in navigator
          ? Boolean((navigator as any).userActivation?.hasBeenActive)
          : true;
      if (queueIfBlocked && !hasUserActivation) {
        pendingAutoSpeakRef.current = { text, lang: langCode };
        setIsSpeaking(false);
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices?.() || [];
        const desiredPrefix =
          langCode === 'en' ? 'en' : langCode === 'ur' || langCode === 'ur-latn' ? 'ur' : 'sd';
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
        utter.pitch = 1.08;
        utter.onend = () => setIsSpeaking(false);
        utter.onerror = (ev: any) => {
          setIsSpeaking(false);
          if (queueIfBlocked && (ev?.error === 'not-allowed' || ev?.error === 'interrupted')) {
            pendingAutoSpeakRef.current = { text, lang: langCode };
          }
        };
        setIsSpeaking(true);
        window.speechSynthesis.speak(utter);
      } catch {
        setIsSpeaking(false);
      }
    },
    []
  );

  const speakText = useCallback(
    async (text: string, langCode: AppLanguage, queueIfBlocked = false) => {
      const clean = text.trim();
      if (!clean) return;
      stopSpeaking();
      setIsSpeaking(true);

      const stylePrompt =
        langCode === 'sd'
          ? 'Warm, cheerful, playful Sindhi study buddy speaking kindly and smiling.'
          : langCode === 'ur' || langCode === 'ur-latn'
            ? 'Warm, cheerful, witty Pakistani Urdu companion robot speaking happily and smiling.'
            : 'Warm, cheerful, witty study companion robot speaking briefly and smiling.';

      try {
        const res = await aiService.synthesizeVoice({
          text: clean.slice(0, 800),
          voiceName: 'Kore',
          style: stylePrompt,
        });

        if (res.fallbackMode === 'browser-tts' || !res.audioBase64) {
          speakBrowserFallback(clean, langCode, queueIfBlocked);
          return;
        }

        const audio = audioElRef.current || new Audio();
        audioElRef.current = audio;
        audio.src = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
        audio.onended = () => setIsSpeaking(false);
        audio.onerror = () => speakBrowserFallback(clean, langCode, queueIfBlocked);
        try {
          await audio.play();
          pendingAutoSpeakRef.current = null;
        } catch {
          setIsSpeaking(false);
          if (queueIfBlocked) {
            pendingAutoSpeakRef.current = { text: clean, lang: langCode };
          } else {
            speakBrowserFallback(clean, langCode, false);
          }
        }
      } catch {
        speakBrowserFallback(clean, langCode, queueIfBlocked);
      }
    },
    [speakBrowserFallback, stopSpeaking]
  );

  // Automatic warm Urdu welcome & corner bubble when entering the app (StrictMode-safe)
  useEffect(() => {
    if (hiddenRoute || hasWelcomed) return;

    const welcomeMsg = buildGreeting('ur', displayName);
    initialGreetingRef.current = welcomeMsg;

    const timer = window.setTimeout(() => {
      setHasWelcomed(true);
      setMessages([
        {
          id: 'welcome',
          role: 'assistant',
          text: welcomeMsg,
        },
      ]);
      setCornerBubbleText(welcomeMsg);
      setShowCornerBubble(true);
      setRobotMood('happy');
      if (autoSpeak) {
        void speakText(welcomeMsg, 'ur', true);
      }
    }, 650);

    return () => window.clearTimeout(timer);
  }, [autoSpeak, displayName, hasWelcomed, hiddenRoute, speakText]);

  // If browser blocked initial autoplay before first interaction, play automatically on first pointer tap
  useEffect(() => {
    const handleFirstInteraction = () => {
      const pending = pendingAutoSpeakRef.current;
      if (pending && autoSpeak) {
        pendingAutoSpeakRef.current = null;
        unlockAudio();
        void speakText(pending.text, pending.lang, false);
      }
    };
    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
    return () => window.removeEventListener('pointerdown', handleFirstInteraction);
  }, [autoSpeak, speakText, unlockAudio]);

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
      audioPayload?: { base64: string; mimeType: string },
      displayOverride?: string
    ) => {
      if (isBusyRef.current) return;
      const trimmed = (userMessage || '').trim();
      const snapshot = includeCamera ? captureCameraFrame() : null;
      if (!trimmed && !snapshot && !audioPayload) {
        if (includeCamera && cameraOn) {
          setStatusError('کیمرہ ابھی آن ہو رہا ہے — ایک سیکنڈ بعد دوبارہ چیک کریں۔');
        }
        return;
      }

      setStatusError(null);
      isBusyRef.current = true;
      setIsThinking(true);
      setRobotMood('thinking');

      const optimisticUserId = `u_${Date.now()}`;
      const visibleUserText = displayOverride || trimmed;
      if (visibleUserText) {
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: optimisticUserId, role: 'user', text: visibleUserText },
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
          studentName: displayName || undefined,
          language: buddyLang,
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
          void speakText(res.reply, buddyLang);
        }
      } catch (err: any) {
        setRobotMood('caring');
        const fallbackErr =
          err?.message || 'ابھی رابطے میں تھوڑا سا مسئلہ آیا ہے، ایک لمحے بعد دوبارہ کوشش کریں!';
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
      buddyLang,
      cameraOn,
      captureCameraFrame,
      displayName,
      isOpen,
      location.pathname,
      speakText,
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

    if (!SpeechRecognitionCtor || buddyLang === 'sd') {
      void startWavVoiceRecorder();
      return;
    }

    const recognition = new SpeechRecognitionCtor();
    const langMeta = LANG_BUTTONS.find((l) => l.code === buddyLang);
    recognition.lang = langMeta?.speechLang || 'ur-PK';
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
    setBuddyLang(nextLang);
    try {
      localStorage.setItem(BUDDY_LANG_STORAGE_KEY, nextLang);
    } catch {}
    setStatusError(null);
    const nextGreeting = buildGreeting(nextLang, displayName);
    setMessages((prev) => [
      ...prev.slice(-12),
      {
        id: `lang_${Date.now()}`,
        role: 'assistant',
        text: nextGreeting,
      },
    ]);
    setRobotMood('happy');
    if (autoSpeak) {
      void speakText(nextGreeting, nextLang);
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

  const quickPrompts = useMemo(() => {
    const pageTitle = getPageTitle(location.pathname);
    if (buddyLang === 'ur') {
      return [
        {
          id: 'joke',
          label: 'لطیفہ سناؤ',
          icon: Laugh,
          prompt: 'مجھے ایک مزے دار، صاف ستھرا اور ہنسانے والا اردو لطیفہ سنائیں!',
        },
        {
          id: 'chat',
          label: 'گپ شپ کریں',
          icon: MessageCircleHeart,
          prompt: 'سلام لومی! آج میرا موڈ اچھا کرنے کے لیے دوستانہ گپ شپ کریں۔',
        },
        {
          id: 'guide',
          label: 'پڑھائی میں مدد',
          icon: Sparkles,
          prompt: `مجھے آسان اردو میں بتائیں کہ ${pageTitle} پر کیسے پڑھیں؟`,
        },
      ];
    }
    if (buddyLang === 'sd') {
      return [
        {
          id: 'joke',
          label: 'لطيفو ٻڌاءِ',
          icon: Laugh,
          prompt: 'مونکي هڪ مزيدار ۽ صاف سٿرو سنڌي لطيفو ٻڌاءِ!',
        },
        {
          id: 'chat',
          label: 'حال احوال',
          icon: MessageCircleHeart,
          prompt: 'سلام لومي! اچو ته دوستانه ڳالهه ٻولهه ڪيون.',
        },
        {
          id: 'guide',
          label: 'پڙهائي ۾ مدد',
          icon: Sparkles,
          prompt: `سولي سنڌي ۾ ٻڌاءِ ته ${pageTitle} ڪيئن استعمال ڪجي؟`,
        },
      ];
    }
    return [
      {
        id: 'joke',
        label: 'Tell a joke',
        icon: Laugh,
        prompt: 'Tell me a funny, clean student or science joke to make me smile!',
      },
      {
        id: 'chat',
        label: 'Chat with me',
        icon: MessageCircleHeart,
        prompt: 'Hey Lumi! Let us have a quick friendly chat and boost my energy.',
      },
      {
        id: 'guide',
        label: 'Guide me here',
        icon: Sparkles,
        prompt: `Guide me simply on how to use ${pageTitle}.`,
      },
    ];
  }, [buddyLang, location.pathname]);

  if (hiddenRoute) return null;

  return (
    <div className="fixed bottom-24 right-4 lg:bottom-6 lg:right-6 z-[120] flex flex-col items-end gap-3 pointer-events-none">
      {/* Persistent hidden video feed when camera is active */}
      {cameraOn && (
        <video
          ref={captureVideoRef}
          autoPlay
          muted
          playsInline
          className="sr-only pointer-events-none"
        />
      )}

      {/* Friendly Corner Speech Bubble when minimized */}
      <AnimatePresence>
        {!isOpen && showCornerBubble && cornerBubbleText && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto w-[290px] max-w-[calc(100vw-2rem)] bg-card/95 backdrop-blur-xl border border-border rounded-2xl p-3.5 shadow-2xl text-xs text-foreground relative"
          >
            <button
              type="button"
              onClick={() => setShowCornerBubble(false)}
              aria-label="Dismiss Lumi message"
              className="absolute top-2 right-2 p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <X size={13} />
            </button>
            <p
              dir={isRtl ? 'rtl' : 'ltr'}
              className="pr-5 leading-relaxed cursor-pointer text-[12.5px]"
              onClick={() => {
                unlockAudio();
                setShowCornerBubble(false);
                setIsOpen(true);
              }}
            >
              {cornerBubbleText}
            </p>
            <div className="mt-2.5 pt-2 border-t border-border/70 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  void speakText(cornerBubbleText, buddyLang);
                }}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary hover:underline whitespace-nowrap"
              >
                <Volume2 size={12} />
                <span>{buddyLang === 'ur' ? 'آواز سنیں' : 'Listen'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  setShowCornerBubble(false);
                  setIsOpen(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground hover:text-primary transition-colors whitespace-nowrap"
              >
                <span>{buddyLang === 'ur' ? 'بات کریں' : 'Chat'}</span>
                <ChevronRight size={12} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expanded Lumi Companion Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.section
            initial={{ opacity: 0, y: 16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Lumi Study Companion"
            className="pointer-events-auto w-[380px] max-w-[calc(100vw-1.5rem)] bg-card border border-border rounded-3xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-border bg-muted/30 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 border border-primary/30 shadow-inner flex items-center justify-center shrink-0">
                  <RobotAvatar
                    mood={robotMood}
                    isSpeaking={isSpeaking}
                    isThinking={isThinking}
                    isBlinking={isBlinking}
                    cameraActive={cameraOn}
                    size={50}
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground truncate">
                    Lumi · {buddyLang === 'ur' ? 'آپ کا دوست' : 'Friendly Buddy'}
                  </h3>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {isSpeaking
                      ? buddyLang === 'ur'
                        ? 'بول رہا ہے...'
                        : 'Speaking...'
                      : isThinking
                        ? buddyLang === 'ur'
                          ? 'سوچ رہا ہے...'
                          : 'Thinking...'
                        : listening
                          ? recordingMode === 'wav'
                            ? `Recording (${recordSeconds}s)...`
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
                    'p-2 rounded-xl transition-colors',
                    autoSpeak
                      ? 'text-primary bg-primary/10 hover:bg-primary/20'
                      : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  {autoSpeak ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Minimize Lumi"
                  aria-label="Minimize Lumi"
                  className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <Minimize2 size={16} />
                </button>
              </div>
            </div>

            {/* Language Selector Row */}
            <div className="px-3.5 py-2 border-b border-border flex items-center justify-between gap-2 bg-background">
              <div className="flex items-center gap-1 p-0.5 bg-muted rounded-xl flex-1">
                {LANG_BUTTONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleLanguageChange(opt.code)}
                    className={cn(
                      'flex-1 py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap',
                      buddyLang === opt.code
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
                  <span>
                    {cameraOn
                      ? buddyLang === 'ur'
                        ? 'کیمرہ آن ہے'
                        : 'Camera On'
                      : buddyLang === 'ur'
                        ? 'چہرہ دیکھیں'
                        : 'See My Expression'}
                  </span>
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
                <p dir={isRtl ? 'rtl' : 'ltr'} className="text-[11px] text-red-600 dark:text-red-400 leading-snug">
                  {statusError}
                </p>
              )}
            </div>

            {/* Conversation Feed */}
            <div className="px-3.5 py-3 space-y-2.5 max-h-60 overflow-y-auto custom-scrollbar bg-background">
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
                      'max-w-[90%] rounded-2xl px-3.5 py-2.5 text-[12.5px] leading-relaxed',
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
                            void speakText(msg.text, buddyLang);
                          }}
                          className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <Volume2 size={12} />
                          <span>{buddyLang === 'ur' ? 'سنیں' : 'Listen'}</span>
                        </button>
                        {msg.suggestedRoute && (
                          <button
                            type="button"
                            onClick={() => navigate(msg.suggestedRoute!)}
                            className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-primary hover:underline"
                          >
                            <span>Open tool</span>
                            <ChevronRight size={12} />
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
                  <span>{buddyLang === 'ur' ? 'لومی سوچ رہا ہے...' : 'Lumi is thinking...'}</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Joke / Chat / Guide Prompts */}
            <div className="px-3.5 py-2 border-t border-border flex items-center gap-1.5 overflow-x-auto scrollbar-hide bg-muted/20">
              {quickPrompts.map((qp) => (
                <button
                  key={qp.id}
                  type="button"
                  disabled={isThinking}
                  onClick={() => {
                    unlockAudio();
                    void askLumi(qp.prompt, cameraOn, undefined, qp.label);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-[11px] font-semibold text-foreground whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                >
                  <qp.icon size={12} className="text-primary shrink-0" />
                  <span>{qp.label}</span>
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
                    : 'Speak in Urdu, Sindhi, or English'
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
                    : buddyLang === 'ur'
                      ? 'لومی سے بات کریں یا لطیفہ مانگیں...'
                      : buddyLang === 'sd'
                        ? 'لومي سان ڳالهايو يا لطيفو پڇو...'
                        : 'Talk to Lumi or ask for a joke...'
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

      {/* Enlarged Well-Designed Corner Robot Dock */}
      <motion.button
        type="button"
        onClick={() => {
          unlockAudio();
          setShowCornerBubble(false);
          setIsOpen((prev) => !prev);
        }}
        whileHover={{ scale: 1.07, y: -2 }}
        whileTap={{ scale: 0.94 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        aria-label={isOpen ? 'Close Lumi Study Buddy' : 'Open Lumi Study Buddy'}
        title="Lumi — Friendly Urdu / Sindhi / English Robot Companion"
        className="pointer-events-auto relative w-[74px] h-[74px] sm:w-20 sm:h-20 rounded-[1.35rem] bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 border-2 border-primary/75 shadow-[0_14px_34px_rgba(0,0,0,0.38)] hover:shadow-[0_18px_40px_rgba(245,158,11,0.28)] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <RobotAvatar
          mood={robotMood}
          isSpeaking={isSpeaking}
          isThinking={isThinking}
          isBlinking={isBlinking}
          cameraActive={cameraOn}
          size={68}
        />
        {cameraOn && (
          <span
            title="Camera active"
            className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md border border-slate-950"
          >
            <Camera size={10} />
          </span>
        )}
      </motion.button>
    </div>
  );
}
