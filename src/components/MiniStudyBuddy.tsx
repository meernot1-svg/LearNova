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
  return match ? match.title : 'Learnova Study Workspace';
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
  const [inputText, setInputText] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [showCornerBubble, setShowCornerBubble] = useState(false);
  const [cornerBubbleText, setCornerBubbleText] = useState('');

  // Camera state
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [autoVision, setAutoVision] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Voice mic state
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  // Audio playback refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const isBusyRef = useRef(false);

  const isRtl = language === 'ur' || language === 'sd';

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

  // Stop audio & camera on unmount or hidden route
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // Ignore audio stop errors
      }
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech synthesis cancel errors
      }
    }
    setIsSpeaking(false);
  }, []);

  useEffect(() => {
    if (hiddenRoute) {
      stopCamera();
      stopSpeaking();
      setIsOpen(false);
    }
  }, [hiddenRoute, stopCamera, stopSpeaking]);

  useEffect(() => {
    return () => {
      stopCamera();
      stopSpeaking();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, [stopCamera, stopSpeaking]);

  // Attach active MediaStream to <video> whenever opened/toggled
  useEffect(() => {
    if (cameraOn && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraOn, isOpen]);

  const speakBrowserFallback = useCallback(
    (text: string, langCode: AppLanguage) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsSpeaking(false);
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = langCode === 'en' ? 'en-US' : 'ur-PK';
        utter.rate = 0.98;
        utter.pitch = 1.08;
        utter.onend = () => setIsSpeaking(false);
        utter.onerror = () => setIsSpeaking(false);
        setIsSpeaking(true);
        window.speechSynthesis.speak(utter);
      } catch {
        setIsSpeaking(false);
      }
    },
    []
  );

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

        const audio = new Audio(`data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`);
        audioRef.current = audio;
        audio.onended = () => {
          audioRef.current = null;
          setIsSpeaking(false);
        };
        audio.onerror = () => {
          audioRef.current = null;
          speakBrowserFallback(clean, langCode);
        };
        await audio.play();
      } catch {
        speakBrowserFallback(clean, langCode);
      }
    },
    [speakBrowserFallback, stopSpeaking]
  );

  const captureCameraFrame = useCallback((): string | null => {
    const video = videoRef.current;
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
    async (userMessage?: string, includeCamera = true) => {
      if (isBusyRef.current) return;
      const trimmed = (userMessage || '').trim();
      const snapshot = includeCamera ? captureCameraFrame() : null;
      if (!trimmed && !snapshot) return;

      isBusyRef.current = true;
      setIsThinking(true);
      setRobotMood('thinking');

      if (trimmed) {
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: `u_${Date.now()}`, role: 'user', text: trimmed },
        ]);
      }

      try {
        const recentHistory = messages.slice(-6).map((m) => ({
          role: m.role,
          text: m.text,
        }));

        const res = await aiService.buddyCoach({
          message: trimmed || undefined,
          base64Image: snapshot || undefined,
          mimeType: snapshot ? 'image/jpeg' : undefined,
          currentRoute: location.pathname,
          pageTitle: getPageTitle(location.pathname),
          studentName: profile?.displayName || user?.displayName || undefined,
          language,
          history: recentHistory,
        });

        setExpression(res.expression);
        setRobotMood(res.robotMood);
        setMessages((prev) => [
          ...prev.slice(-14),
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            quickTip: res.quickTip,
            suggestedRoute: res.suggestedRoute,
            expression: res.expression,
          },
        ]);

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
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: `err_${Date.now()}`, role: 'assistant', text: fallbackErr },
        ]);
      } finally {
        setIsThinking(false);
        isBusyRef.current = false;
      }
    },
    [
      autoSpeak,
      captureCameraFrame,
      isOpen,
      language,
      location.pathname,
      messages,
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
    setCameraError(null);
    if (cameraOn) {
      stopCamera();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      // Do an initial warm camera check-in once video frame is ready
      setTimeout(() => {
        if (!isBusyRef.current) {
          void askLumi('', true);
        }
      }, 950);
    } catch {
      setCameraError('Camera permission was blocked. Enable camera access to let Lumi see your expression.');
    }
  };

  const toggleMic = () => {
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      setListening(false);
      return;
    }

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setCameraError('Voice mic is unavailable in this browser. Type your message below.');
      return;
    }

    stopSpeaking();
    const recognition = new SpeechRecognitionCtor();
    const langMeta = LANG_BUTTONS.find((l) => l.code === language);
    recognition.lang = langMeta?.speechLang || 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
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
      setListening(false);
    }
  };

  const handleLanguageChange = (nextLang: AppLanguage) => {
    setLanguage(nextLang);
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
      {/* Keep a hidden live video element mounted even when collapsed if camera is active so periodic auto-checks work seamlessly */}
      {cameraOn && !isOpen && (
        <video
          ref={videoRef}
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
                      onClick={() => void askLumi('', true)}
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
                    ref={videoRef}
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

              {cameraError && (
                <p className="text-[11px] text-red-600 dark:text-red-400 leading-snug">
                  {cameraError}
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
                          onClick={() => void speakText(msg.text, language)}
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
                  onClick={() => void askLumi(qp.prompt, cameraOn)}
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
                title={listening ? 'Stop listening' : 'Speak in English, Urdu, or Sindhi'}
                className={cn(
                  'p-2.5 rounded-xl transition-colors shrink-0',
                  listening
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                )}
              >
                {listening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>

              <input
                type="text"
                dir={isRtl ? 'rtl' : 'ltr'}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  language === 'ur'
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
