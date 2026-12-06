import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  User,
  Loader2,
  PenLine,
  Globe,
  RotateCw,
  Send,
  Sparkles,
  AlertCircle,
  Volume2,
  Square,
  Atom,
  Calculator,
  Dna,
  BrainCircuit,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { aiService } from '../services/ai';
import { fetchLumiAudioDataUrl, pickLockedLumiBrowserVoice } from '../lib/lumiVoiceCache';
import { getGlobalTtsVolume, subscribeGlobalTtsVolume } from '../lib/ttsVolume';
import { useLanguage } from '../hooks/useLanguage';
import Markdown from 'react-markdown';

type Message = { role: 'user' | 'assistant'; content: string };

type TeachingModeId =
  | 'class9'
  | 'beginner'
  | 'detailed'
  | 'real-life'
  | 'diagram'
  | 'socratic'
  | 'guided';

const TEACHING_MODES: Array<{ id: TeachingModeId; label: string; badge: string; instruction: string }> = [
  {
    id: 'class9',
    label: 'Board Standard',
    badge: 'Class 9–12 definitions & key marks',
    instruction: 'Explain clearly at Class 9/10 curriculum level with key definitions and board-relevant points.',
  },
  {
    id: 'beginner',
    label: 'Beginner',
    badge: 'Simple words, zero jargon',
    instruction: 'Explain as if the student is a complete beginner using simple everyday words and zero jargon.',
  },
  {
    id: 'detailed',
    label: 'Deep Dive',
    badge: 'Formulas, derivations & SI units',
    instruction: 'Provide an in-depth explanation including formulas, step-by-step derivations, and units.',
  },
  {
    id: 'real-life',
    label: 'Real-Life Analogies',
    badge: 'Everyday examples you can picture',
    instruction: 'Teach the concept primarily through concrete everyday life examples and analogies.',
  },
  {
    id: 'diagram',
    label: 'Visual Layout',
    badge: 'Labeled step map & lab tip',
    instruction: 'Explain using a clear ASCII / labelled step diagram and recommend which interactive lab to try.',
  },
  {
    id: 'socratic',
    label: 'Coach Q&A',
    badge: 'Learn step-by-step via questions',
    instruction: 'Use the Socratic method: guide the student by asking one thoughtful question at a time.',
  },
  {
    id: 'guided',
    label: 'Hint First',
    badge: 'Guided clues without spoilers',
    instruction: 'Help the student solve the problem step-by-step without revealing the final answer immediately.',
  },
];

const STARTER_CARDS = [
  {
    subject: 'Chemistry',
    icon: <Sparkles size={16} />,
    title: 'Chemical Bonding',
    subtitle: 'Compare ionic vs covalent bonds with crisp examples',
    prompt: 'Explain ionic and covalent chemical bonding with simple examples',
  },
  {
    subject: 'Physics',
    icon: <Atom size={16} />,
    title: 'Newtonian Mechanics',
    subtitle: 'Solve 3 step-by-step F = ma & friction problems',
    prompt: 'Give me 3 practice problems on Newtonian mechanics with hints',
  },
  {
    subject: 'Biology',
    icon: <Dna size={16} />,
    title: 'Cell Organelles',
    subtitle: 'Mitochondria vs chloroplasts in board exam style',
    prompt: 'Compare mitochondria and chloroplasts clearly for board exams',
  },
  {
    subject: 'Math & Lab Report',
    icon: <Calculator size={16} />,
    title: 'Structured Study Help',
    subtitle: 'Draft a clean Physics or Chemistry practical report',
    prompt: 'Help me structure a clean physics practical lab report',
  },
];

const LUMI_MODEL_IMAGE_SRC =
  '/assets/aistudio/pngtree-advanced-ai-alpha-mini-robot-cute-and-futuristic-interactive-design-png-image_15393490_2339b8f3.png';

function LumiMiniEmblem({ size = 38 }: { size?: number }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        className="shrink-0"
        aria-hidden="true"
      >
        <circle cx="32" cy="32" r="29" fill="#f8fafc" stroke="#94a3b8" strokeWidth="2" />
        <path d="M18 11 Q32 22 46 11 Q32 4 18 11 Z" fill="#94a3b8" />
        <circle cx="22" cy="33" r="8" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
        <circle cx="24" cy="30.5" r="2.2" fill="#ffffff" />
        <circle cx="42" cy="33" r="8" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
        <circle cx="44" cy="30.5" r="2.2" fill="#ffffff" />
        <ellipse cx="16" cy="42" rx="4" ry="2" fill="#fda4af" opacity="0.7" />
        <ellipse cx="48" cy="42" rx="4" ry="2" fill="#fda4af" opacity="0.7" />
        <path d="M28 45 Q32 49 36 45" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" fill="none" />
      </svg>
    );
  }

  return (
    <img
      src={LUMI_MODEL_IMAGE_SRC}
      alt="Lumi AI robot"
      referrerPolicy="no-referrer"
      width={size}
      height={size}
      onError={() => setImgFailed(true)}
      className="object-contain shrink-0 drop-shadow-[0_4px_10px_rgba(56,189,248,0.28)] select-none"
      style={{ width: size, height: size }}
    />
  );
}

export default function AIChat() {
  const { language, languageMeta } = useLanguage();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [teachingMode, setTeachingMode] = useState<TeachingModeId>('class9');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const ttsSeqRef = useRef(0);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  const stopChatAudio = () => {
    ttsSeqRef.current += 1;
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {}
    }
    utterRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setSpeakingIdx(null);
  };

  useEffect(() => {
    const unsub = subscribeGlobalTtsVolume((vol) => {
      if (audioElRef.current) {
        audioElRef.current.volume = vol;
      }
    });
    return () => {
      unsub();
      stopChatAudio();
    };
  }, []);

  const speakBrowserConsistent = (cleaned: string, idx: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setSpeakingIdx(null);
      return;
    }
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
    const utter = new SpeechSynthesisUtterance(cleaned.slice(0, 1200));
    utterRef.current = utter;
    const isUrduOrSindhi = /[\u0600-\u06FF]/.test(cleaned);
    const voices = window.speechSynthesis.getVoices();
    const voice = pickLockedLumiBrowserVoice(voices, isUrduOrSindhi ? 'ur' : 'en');

    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = isUrduOrSindhi ? 'ur-PK' : 'en-US';
    }
    utter.rate = 1.02;
    utter.pitch = 1.05;
    utter.volume = getGlobalTtsVolume();

    const safetyTimeout = window.setTimeout(() => {
      if (utterRef.current === utter) {
        utterRef.current = null;
        setSpeakingIdx(null);
      }
    }, 35000);

    utter.onend = () => {
      window.clearTimeout(safetyTimeout);
      utterRef.current = null;
      setSpeakingIdx(null);
    };
    utter.onerror = () => {
      window.clearTimeout(safetyTimeout);
      utterRef.current = null;
      setSpeakingIdx(null);
    };
    window.speechSynthesis.speak(utter);
  };

  const handleToggleSpeak = async (idx: number, rawText: string) => {
    if (speakingIdx === idx) {
      stopChatAudio();
      return;
    }

    stopChatAudio();
    const mySeq = ttsSeqRef.current;
    const cleaned = rawText
      .replace(/[#*`>$_~|]+/g, ' ')
      .replace(/\s*[—–]+\s*/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return;

    const snippet = cleaned.slice(0, 650);
    setSpeakingIdx(idx);

    try {
      const hasArabic = /[\u0600-\u06FF]/.test(snippet);
      const inferredLang = hasArabic
        ? language === 'sd'
          ? 'sd'
          : 'ur'
        : language === 'ur-latn'
          ? 'ur-latn'
          : 'en';
      const dataUrl = await fetchLumiAudioDataUrl(snippet, inferredLang);
      if (mySeq !== ttsSeqRef.current) return;
      if (!dataUrl) {
        speakBrowserConsistent(cleaned, idx);
        return;
      }
      const audio = audioElRef.current || new Audio();
      audioElRef.current = audio;
      audio.src = dataUrl;
      audio.playbackRate = 1.0;
      audio.preservesPitch = true;
      audio.volume = getGlobalTtsVolume();
      audio.onended = () => {
        if (mySeq === ttsSeqRef.current) setSpeakingIdx(null);
      };
      audio.onerror = () => {
        if (mySeq === ttsSeqRef.current) speakBrowserConsistent(cleaned, idx);
      };
      try {
        await audio.play();
      } catch (err: any) {
        if (mySeq !== ttsSeqRef.current || String(err?.name || '') === 'AbortError') return;
        speakBrowserConsistent(cleaned, idx);
      }
    } catch {
      if (mySeq === ttsSeqRef.current) {
        speakBrowserConsistent(cleaned, idx);
      }
    }
  };

  const handleSend = async (forcedInput?: string) => {
    const textToSend = forcedInput || input;
    if (!textToSend.trim() || loading) return;

    const userMsg = textToSend.trim();
    setInput('');
    setError(null);
    const newMsgs: Message[] = [...messages, { role: 'user', content: userMsg }];
    setMessages(newMsgs);
    setLoading(true);

    const history = messages.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.content }],
    }));

    try {
      const modeObj = TEACHING_MODES.find((m) => m.id === teachingMode) || TEACHING_MODES[0];
      const guidedPrompt = `[Teaching Mode: ${modeObj.label} — ${modeObj.instruction} If uncertain about any fact, state the limitation clearly.]\n\n${userMsg}`;
      const response = await aiService.chat(guidedPrompt, history, language);
      setMessages([...newMsgs, { role: 'assistant', content: response }]);
    } catch (err: any) {
      setError(err?.message || 'Unable to reach Chatbot Lumi right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const activeModeObj = TEACHING_MODES.find((m) => m.id === teachingMode) || TEACHING_MODES[0];

  return (
    <div className="max-w-screen-xl mx-auto flex flex-col h-[calc(100vh-13rem)] lg:h-[80vh] bg-card border border-border rounded-3xl overflow-hidden shadow-xl">
      {/* Top Bar */}
      <header className="px-4 sm:px-6 py-4 border-b border-border bg-gradient-to-r from-primary/10 via-card to-sky-500/5 shrink-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <LumiMiniEmblem />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-lg sm:text-xl tracking-tight text-foreground truncate">
                  Chatbot Lumi
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-primary/15 text-primary text-[11px] font-bold">
                  {languageMeta.nativeLabel}
                </span>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                Mode: <strong className="text-foreground">{activeModeObj.label}</strong> — {activeModeObj.badge}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/learn-hub')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors cursor-pointer"
            >
              <BrainCircuit size={14} className="text-primary" />
              <span>LearnLab Hub</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopChatAudio();
                setMessages([]);
                setError(null);
              }}
              title="Reset conversation"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-muted hover:bg-border text-muted-foreground hover:text-foreground transition-colors text-xs font-semibold cursor-pointer"
            >
              <RotateCw size={14} />
              <span>New Chat</span>
            </button>
          </div>
        </div>

        {/* Teaching Mode Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-hide">
          {TEACHING_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setTeachingMode(m.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                teachingMode === m.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted/70 text-muted-foreground hover:text-foreground border border-transparent hover:border-border'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Chat Canvas */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 sm:p-6">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center max-w-3xl mx-auto py-6 space-y-8">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-center space-y-3"
            >
              <div className="w-20 h-20 rounded-full bg-sky-500/10 border border-sky-400/25 flex items-center justify-center mx-auto">
                <LumiMiniEmblem size={64} />
              </div>
              <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
                Ask Chatbot Lumi Anything
              </h2>
              <p className="text-sm text-muted-foreground max-w-xl mx-auto">
                Switch teaching depth anytime — ask STEM formulas, request Hindi/Urdu/Sindhi clarity, or rehearse board exam reasoning step by step.
              </p>
            </motion.div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
              {STARTER_CARDS.map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={() => void handleSend(card.prompt)}
                  className="text-left p-4 rounded-2xl border border-border bg-muted/30 hover:bg-muted/60 hover:border-primary/40 transition-all space-y-1.5 group cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary">
                      {card.icon}
                      <span>{card.subject}</span>
                    </span>
                    <PenLine size={13} className="text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                  <p className="text-sm font-bold text-foreground">{card.title}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">{card.subtitle}</p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((m, i) => {
              const isUser = m.role === 'user';
              const isRtlMsg = /[\u0600-\u06FF]/.test(m.content);
              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex gap-3 sm:gap-4 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  <div className="shrink-0 pt-1">
                    {isUser ? (
                      <div className="w-9 h-9 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm">
                        <User size={16} />
                      </div>
                    ) : (
                      <LumiMiniEmblem />
                    )}
                  </div>

                  <div
                    className={`flex-1 min-w-0 max-w-[88%] rounded-2xl p-4 sm:p-5 border ${
                      isUser
                        ? 'bg-primary text-primary-foreground border-primary/80 ml-auto'
                        : 'bg-muted/35 text-foreground border-border'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span
                        className={`text-[11px] font-bold tracking-wide ${
                          isUser ? 'text-primary-foreground/80' : 'text-primary'
                        }`}
                      >
                        {isUser ? 'You' : 'Chatbot Lumi'}
                      </span>
                      {!isUser && (
                        <button
                          type="button"
                          onClick={() => void handleToggleSpeak(i, m.content)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-card border border-border text-[11px] font-semibold text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                        >
                          {speakingIdx === i ? <Square size={11} fill="currentColor" /> : <Volume2 size={12} />}
                          <span>{speakingIdx === i ? 'Stop' : 'Listen'}</span>
                        </button>
                      )}
                    </div>

                    <div
                      dir={isRtlMsg ? 'rtl' : 'ltr'}
                      className={
                        isUser
                          ? 'text-sm sm:text-base leading-relaxed whitespace-pre-wrap'
                          : 'prose prose-sm dark:prose-invert max-w-none leading-relaxed'
                      }
                    >
                      {isUser ? m.content : <Markdown>{m.content}</Markdown>}
                    </div>
                  </div>
                </motion.div>
              );
            })}

            {loading && (
              <div className="flex gap-3 sm:gap-4 items-center">
                <LumiMiniEmblem />
                <div className="px-4 py-3 rounded-2xl bg-muted/40 border border-border flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <Loader2 size={14} className="animate-spin text-primary" />
                  <span>Chatbot Lumi is thinking...</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Composer */}
      <footer className="p-4 sm:p-5 border-t border-border bg-card/80 backdrop-blur-md shrink-0">
        <div className="max-w-3xl mx-auto space-y-3">
          {error && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-semibold">
              <AlertCircle size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-2 bg-background border border-border rounded-2xl p-1.5 pl-4 focus-within:border-primary/60 transition-colors shadow-sm">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleSend()}
              placeholder="Ask Chatbot Lumi about Physics, Chemistry, Biology, Math, or CS..."
              className="flex-1 bg-transparent py-2 text-sm sm:text-base text-foreground focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!input.trim() || loading}
              aria-label="Send message to Chatbot Lumi"
              className={`px-4 py-2.5 rounded-xl font-semibold text-xs sm:text-sm flex items-center gap-1.5 transition-all cursor-pointer ${
                input.trim() && !loading
                  ? 'bg-primary text-primary-foreground shadow-sm hover:opacity-95'
                  : 'bg-muted text-muted-foreground opacity-50'
              }`}
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Globe size={12} className="text-primary" />
              Responds in your active language ({languageMeta.nativeLabel})
            </span>
            <button
              type="button"
              onClick={() => navigate('/sindhi-voice-explainer')}
              className="font-semibold text-primary hover:underline cursor-pointer"
            >
              Need full Sindhi audio narration? Open Sindhi Voice →
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
