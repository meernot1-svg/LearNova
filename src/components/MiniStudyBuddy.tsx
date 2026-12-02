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
  { prefix: '/dashboard', title: 'Student Dashboard & Study Planner' },
  { prefix: '/learn-hub', title: 'LearnLab Intelligence Hub' },
  { prefix: '/ai-chat', title: 'Chatbot Lumi' },
  { prefix: '/mcqs', title: 'QuizCraft Studio' },
  { prefix: '/explainer', title: 'Homework & Step Solver' },
  { prefix: '/handwritten-grader', title: 'Handwritten Paper Grader' },
  { prefix: '/viva-examiner', title: 'AI Viva Voice Examiner' },
  { prefix: '/quiz-battle', title: '1v1 Quiz Battle Room' },
  { prefix: '/mock-exam', title: 'Board Exam Simulator' },
  { prefix: '/formula-studio', title: 'Interactive Formula Studio' },
  { prefix: '/mind-map', title: 'Visual Mind-Map Studio' },
  { prefix: '/audio-revision', title: 'Audio Revision Podcast' },
  { prefix: '/sindhi-voice-explainer', title: 'Sindhi Voice Explainer' },
  { prefix: '/subject/biology', title: 'Biolab Atlas & Wet Lab' },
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
  'خوش آمدید دوست! میں لومی ہوں۔ ایک لطیفہ سنیں: استاد نے پوچھا نیوٹن کے سر پر سیب گرا تو اس نے کشش ثقل دریافت کی، اگر تمہارے سر پر گرتا تو؟ شاگرد بولا سر ہم تو دھو کر کھا جاتے! بتائیں آج کس موضوع پر بات کریں؟',
  'السلام علیکم! میں لومی ہوں، آپ کا پیارا روبوٹ دوست۔ پڑھائی میں ٹینشن بالکل نہیں لینی، ورنہ دماغ بھی موبائل کی طرح لو بیٹری دکھانے لگتا ہے! چلیں ہنستے مسکراتے آگے بڑھتے ہیں۔',
];

const URDU_INTERACTIVE_JOKES = [
  'ایک طالب علم امتحان میں پیپر دیکھ کر مسکرایا اور بولا: سوال تو سارے آتے ہیں، بس جواب بھول گیا ہوں! ہاہاہا! کوئی بات نہیں، آئیں مل کر دہرائی کرتے ہیں۔',
  'سائنس کے استاد نے پوچھا: بتاؤ آکسیجن کی دریافت سے پہلے لوگ کیسے سانس لیتے تھے؟ شاگرد بولا: سر بس اللہ کے بھروسے، بغیر نام جانے! ہاہاہا!',
  'ریاضی کے سوال نے بچے سے کہا: مجھے حل کرو! بچہ بولا: بھائی پہلے اپنے مسائل خود حل کر لو، ہر وقت ایکس کو ڈھونڈتے رہتے ہو! ہاہاہا!',
  'استاد نے پوچھا: بتاؤ بجلی چمکنے کی آواز بعد میں کیوں آتی ہے؟ شاگرد بولا: سر شاید بادل کی فوٹو پہلے کھنچتی ہے اور تالی بعد میں بجتی ہے! ہاہاہا!',
  'امی بولیں: بیٹا موبائل چھوڑو اور کتاب کھولو! بیٹا بولا: امی میں ای بک پڑھ رہا ہوں، آنکھوں کو دھوکا ہو رہا ہے بس! چلیں اب اصلی پڑھائی کرتے ہیں۔',
];

const ENGLISH_INTERACTIVE_JOKES = [
  'Why did the student eat their homework? Because the teacher told them it was a piece of cake!',
  'Why do atoms never tell the truth? Because they make up everything!',
  'Why was the math book looking stressed? Because it had way too many problems!',
];

const SINDHI_INTERACTIVE_JOKES = [
  'استاد شاگرد کان پڇيو: ٻڌاءِ زمين گول آهي يا چوڪور؟ شاگرد چيو: سائين پيپر آسان هجي ته گول، ڏکيو هجي ته چوڪور! هاهاها!',
  'رياضيءَ جي استاد پڇيو: ٻه ۽ ٻه ڪيترا ٿيندا؟ شاگرد چيو: سائين موڊ سٺو هجي ته چار، ٽينشن هجي ته پنج! هاهاها!',
];

function buildLoginUrduGreeting(name?: string): string {
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  const salutation = firstName ? `السلام علیکم ${firstName}! ` : 'السلام علیکم دوست! ';
  return `${salutation}LearNova پر دل سے خوش آمدید! میں لومی ہوں، آپ کا پیارا روبوٹ دوست۔ پڑھائی میں ٹینشن نہیں لینی — مجھ پر کلک کریں تو مزے دار لطیفہ سناؤں یا مائیک آن کر کے مجھ سے اردو میں بات کریں!`;
}

function buildGreeting(langCode: AppLanguage, name?: string): string {
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  if (langCode === 'ur') {
    const base = URDU_WELCOME_JOKES[Math.floor(Math.random() * URDU_WELCOME_JOKES.length)];
    return firstName ? `${firstName} دوست، ${base}` : base;
  }
  if (langCode === 'sd') {
    return firstName
      ? `سلام ${firstName}! مان لومي آهيان، توهان جو کلندڙ پڙهائي دوست. اچو ته گڏجي ڳالهيون ڪيون، کلون ۽ سولائي سان سکون!`
      : 'سلام دوست! مان لومي آهيان، توهان جو کلندڙ پڙهائي دوست. اچو ته گڏجي ڳالهيون ڪيون، لطيفا ٻڌون ۽ سولائي سان سکون!';
  }
  if (langCode === 'ur-latn') {
    return firstName
      ? `Salam ${firstName}! Main Lumi hoon, aapka friendly dost. Tension bilkul nahi leni — mic dabayein aur baat karein ya joke sunein!`
      : 'Salam dost! Main Lumi hoon, aapka friendly robot buddy. Mic dabayein, gap-shap karein, ya maze daar joke sunein!';
  }
  return firstName
    ? `Hey ${firstName}! I am Lumi, your friendly corner buddy. Tap the mic to talk, ask me for a joke, or turn on camera mode!`
    : 'Hey there! I am Lumi, your cheerful corner buddy. Tap the mic to talk, ask me for a joke, or turn on camera mode!';
}

const EXPRESSION_LABELS: Record<DetectedExpression, string> = {
  focused: 'Focused',
  happy: 'Happy',
  confused: 'Confused',
  tired: 'Tired',
  stressed: 'Stressed',
  curious: 'Curious',
  neutral: 'Ready',
};

const EXPRESSION_URDU_LABELS: Record<DetectedExpression, string> = {
  focused: 'مگن اور پرعزم',
  happy: 'خوش اور پرجوش',
  confused: 'الجھن — مدد حاضر',
  tired: 'تھکاوٹ — بریک لیں',
  stressed: 'دباؤ — ہلکا موڈ',
  curious: 'متجسس',
  neutral: 'دوستانہ انداز',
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
  expression,
  isSpeaking,
  isListening,
  isThinking,
  isBlinking,
  cameraActive,
  size = 94,
}: {
  mood: RobotMood;
  expression: DetectedExpression;
  isSpeaking: boolean;
  isListening: boolean;
  isThinking: boolean;
  isBlinking: boolean;
  cameraActive: boolean;
  size?: number;
}) {
  const uid = useId().replace(/:/g, '');

  const irisColor =
    isListening
      ? '#f43f5e'
      : expression === 'happy' || mood === 'happy' || mood === 'encouraging'
        ? '#fbbf24'
        : expression === 'tired'
          ? '#a78bfa'
          : expression === 'stressed' || mood === 'caring'
            ? '#fb7185'
            : expression === 'confused'
              ? '#f97316'
              : expression === 'focused' || mood === 'focused'
                ? '#34d399'
                : '#38bdf8';

  const irisRim =
    isListening
      ? '#e11d48'
      : expression === 'happy' || mood === 'happy' || mood === 'encouraging'
        ? '#f59e0b'
        : expression === 'tired'
          ? '#7c3aed'
          : expression === 'stressed' || mood === 'caring'
            ? '#e11d48'
            : expression === 'confused'
              ? '#ea580c'
              : expression === 'focused' || mood === 'focused'
                ? '#059669'
                : '#0284c7';

  const cyanGlow = isListening ? '#fb7185' : cameraActive ? '#34d399' : '#38bdf8';
  const pupilOffsetX = isThinking ? 2.1 : expression === 'curious' ? 1.4 : 0;
  const pupilOffsetY = isThinking ? -1.4 : expression === 'tired' ? 1.2 : 0;

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 100 108"
      fill="none"
      aria-hidden="true"
      animate={
        isSpeaking
          ? { y: [0, -4, 0], rotate: [0, -2.5, 2.5, 0] }
          : isListening
            ? { y: [0, -2.5, 0], scale: [1, 1.03, 1] }
            : isThinking
              ? { y: [0, -2, 0], rotate: [-3.2, 3.2, -3.2] }
              : expression === 'confused'
                ? { y: [0, -2, 0], rotate: [0, 5, 0] }
                : { y: [0, -4.5, 0] }
      }
      transition={{
        duration: isSpeaking ? 0.48 : isListening ? 0.9 : isThinking ? 1.1 : 2.9,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
    >
      <defs>
        <linearGradient id={`${uid}-pearl`} x1="16" y1="8" x2="84" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="52%" stopColor="#f1f5f9" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
        <linearGradient id={`${uid}-belly`} x1="30" y1="54" x2="70" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="65%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id={`${uid}-wing`} x1="10" y1="48" x2="34" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="65%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id={`${uid}-dark`} x1="25" y1="20" x2="75" y2="85" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="50%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#090f1e" />
        </linearGradient>
        <linearGradient id={`${uid}-beak`} x1="45" y1="44" x2="55" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f8fafc" />
          <stop offset="55%" stopColor="#94a3b8" />
          <stop offset="100%" stopColor="#334155" />
        </linearGradient>
        <radialGradient id={`${uid}-iris`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="50%" stopColor={irisColor} />
          <stop offset="100%" stopColor={irisRim} />
        </radialGradient>
        <radialGradient id={`${uid}-aura`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={cyanGlow} stopOpacity="0.52" />
          <stop offset="100%" stopColor={cyanGlow} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Soft Shadow & Holographic Halo Ring */}
      <ellipse cx="50" cy="101" rx="25" ry="4" fill="#020617" opacity="0.45" />
      <motion.ellipse
        cx="50"
        cy="55"
        rx="43"
        ry="43"
        fill={`url(#${uid}-aura)`}
        animate={{ opacity: [0.35, 0.8, 0.35], scale: [0.94, 1.06, 0.94] }}
        style={{ transformOrigin: '50px 55px' }}
        transition={{ duration: 2.3, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* Thin Orbital Energy Arc */}
      <motion.circle
        cx="50"
        cy="54"
        r="45"
        stroke={cyanGlow}
        strokeWidth="0.9"
        strokeDasharray="14 18 6 22"
        opacity="0.55"
        animate={{ rotate: 360 }}
        style={{ transformOrigin: '50px 54px' }}
        transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
      />

      {/* Articulated Talons */}
      <g stroke="#475569" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M37 87 V94 M37 94 L31 97 M37 94 L37 98 M37 94 L42 97" />
        <path d="M63 87 V94 M63 94 L58 97 M63 94 L63 98 M63 94 L69 97" />
      </g>

      {/* Left & Right Sculpted Bionic Wings */}
      <motion.g
        animate={
          isSpeaking || mood === 'happy' || mood === 'encouraging'
            ? { rotate: [0, -12, 4, 0] }
            : isListening
              ? { rotate: [0, -6, 0] }
              : { rotate: [0, -3, 0] }
        }
        style={{ transformOrigin: '24px 56px' }}
        transition={{ duration: isSpeaking ? 0.55 : 2.8, repeat: Infinity, ease: 'easeInOut' }}
      >
        <path
          d="M25 53 C12 57 7 72 12 85 L18 78 L21 86 L26 76 C28 69 27 59 25 53 Z"
          fill={`url(#${uid}-wing)`}
          stroke="#64748b"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M15.5 64 C14 70 13.5 76 14.5 81" stroke={cyanGlow} strokeWidth="1.8" strokeLinecap="round" opacity="0.9" />
        <circle cx="22.5" cy="59" r="3.6" fill="#1e293b" stroke="#64748b" strokeWidth="1.2" />
        <circle cx="22.5" cy="59" r="1.6" fill={cyanGlow} />
      </motion.g>

      <motion.g
        animate={
          isSpeaking || mood === 'happy' || mood === 'encouraging'
            ? { rotate: [0, 12, -4, 0] }
            : isListening
              ? { rotate: [0, 6, 0] }
              : { rotate: [0, 3, 0] }
        }
        style={{ transformOrigin: '76px 56px' }}
        transition={{ duration: isSpeaking ? 0.55 : 2.8, repeat: Infinity, ease: 'easeInOut' }}
      >
        <path
          d="M75 53 C88 57 93 72 88 85 L82 78 L79 86 L74 76 C72 69 73 59 75 53 Z"
          fill={`url(#${uid}-wing)`}
          stroke="#64748b"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M84.5 64 C86 70 86.5 76 85.5 81" stroke={cyanGlow} strokeWidth="1.8" strokeLinecap="round" opacity="0.9" />
        <circle cx="77.5" cy="59" r="3.6" fill="#1e293b" stroke="#64748b" strokeWidth="1.2" />
        <circle cx="77.5" cy="59" r="1.6" fill={cyanGlow} />
      </motion.g>

      {/* Dark Titanium Inner Core Chassis */}
      <ellipse cx="50" cy="70" rx="25.5" ry="20" fill={`url(#${uid}-dark)`} />

      {/* Pearl-White Armored Belly Plate */}
      <path
        d="M26.5 64 C26.5 55.5 36 53 50 53 C64 53 73.5 55.5 73.5 64 C73.5 79.5 63 89.5 50 89.5 C37 89.5 26.5 79.5 26.5 64 Z"
        fill={`url(#${uid}-belly)`}
        stroke="#64748b"
        strokeWidth="1.5"
      />
      <path d="M35 80 Q50 85 65 80" stroke="#94a3b8" strokeWidth="1.1" strokeLinecap="round" opacity="0.7" fill="none" />

      {/* Pulsing Collar Arc & Nova Reactor Heart Core */}
      <path d="M32 58 Q50 66.5 68 58" stroke="#1e293b" strokeWidth="4.4" strokeLinecap="round" fill="none" />
      <motion.path
        d="M34 58 Q50 65.5 66 58"
        stroke={cyanGlow}
        strokeWidth="2.3"
        strokeLinecap="round"
        fill="none"
        animate={{ opacity: [0.55, 1, 0.55] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.circle
        cx="50"
        cy="72"
        r="5"
        fill="#0f172a"
        stroke={irisColor}
        strokeWidth="1.8"
        animate={{ scale: [0.95, 1.1, 0.95] }}
        style={{ transformOrigin: '50px 72px' }}
        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
      />
      <circle cx="50" cy="72" r="2.2" fill={cyanGlow} />

      {/* Glowing Sculpted Owl Ear-Tuft Brow Fins */}
      <motion.path
        d="M21 25 L9 13 Q20 13 30 20 Z"
        fill={`url(#${uid}-pearl)`}
        stroke="#64748b"
        strokeWidth="1.3"
        strokeLinejoin="round"
        animate={
          expression === 'confused'
            ? { rotate: -14 }
            : expression === 'curious' || isThinking
              ? { rotate: -9 }
              : mood === 'happy'
                ? { rotate: -4 }
                : { rotate: 0 }
        }
        style={{ transformOrigin: '26px 22px' }}
      />
      <path d="M13 15 L23 19" stroke={cyanGlow} strokeWidth="1.4" strokeLinecap="round" />

      <motion.path
        d="M79 25 L91 13 Q80 13 70 20 Z"
        fill={`url(#${uid}-pearl)`}
        stroke="#64748b"
        strokeWidth="1.3"
        strokeLinejoin="round"
        animate={
          expression === 'confused'
            ? { rotate: 3 }
            : expression === 'curious' || isThinking
              ? { rotate: 9 }
              : mood === 'happy'
                ? { rotate: 4 }
                : { rotate: 0 }
        }
        style={{ transformOrigin: '74px 22px' }}
      />
      <path d="M87 15 L77 19" stroke={cyanGlow} strokeWidth="1.4" strokeLinecap="round" />

      {/* Rounded Ceramic Owl Head Shell */}
      <path
        d="M16 36 C16 17 31.5 10 50 10 C68.5 10 84 17 84 36 C84 51.5 70 59.5 50 59.5 C30 59.5 16 51.5 16 36 Z"
        fill={`url(#${uid}-pearl)`}
        stroke="#64748b"
        strokeWidth="1.8"
      />
      {/* Forehead Crown Seam & Optical Vision Sensor */}
      <path d="M36 13.5 Q50 19 64 13.5" stroke="#cbd5e1" strokeWidth="1.2" fill="none" />
      <circle cx="50" cy="18" r="2.5" fill={cameraActive ? '#10b981' : isListening ? '#f43f5e' : '#334155'} stroke="#64748b" strokeWidth="0.9" />

      {/* Left & Right Titanium Eye Bezels */}
      <circle cx="33.5" cy="36" r="14" fill={`url(#${uid}-dark)`} stroke="#94a3b8" strokeWidth="1.8" />
      <circle cx="66.5" cy="36" r="14" fill={`url(#${uid}-dark)`} stroke="#94a3b8" strokeWidth="1.8" />

      {/* Expressive Glass Dome Eyes + Expression-Reactive Eyebrows/Eyelids */}
      {isBlinking ? (
        <>
          <path d="M23.5 36 Q33.5 41.5 43.5 36" stroke={irisColor} strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <path d="M56.5 36 Q66.5 41.5 76.5 36" stroke={irisColor} strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </>
      ) : (
        <>
          <circle cx="33.5" cy="36" r="10.6" fill={`url(#${uid}-iris)`} />
          <circle cx="66.5" cy="36" r="10.6" fill={`url(#${uid}-iris)`} />

          {/* Deep Glossy Pupils */}
          <circle cx={33.5 + pupilOffsetX} cy={36 + pupilOffsetY} r={expression === 'curious' ? 5.6 : 6.4} fill="#090d16" />
          <circle cx={66.5 + pupilOffsetX} cy={36 + pupilOffsetY} r={expression === 'curious' ? 5.6 : 6.4} fill="#090d16" />

          {/* Dual Specular Glass Catchlights */}
          <ellipse cx={30.3 + pupilOffsetX * 0.5} cy={31.8 + pupilOffsetY * 0.5} rx="3.2" ry="2.2" transform="rotate(-24 30 32)" fill="#ffffff" opacity="0.95" />
          <circle cx={36.6 + pupilOffsetX * 0.5} cy={38.8 + pupilOffsetY * 0.5} r="1.25" fill="#ffffff" opacity="0.85" />
          <ellipse cx={63.3 + pupilOffsetX * 0.5} cy={31.8 + pupilOffsetY * 0.5} rx="3.2" ry="2.2" transform="rotate(-24 63 32)" fill="#ffffff" opacity="0.95" />
          <circle cx={69.6 + pupilOffsetX * 0.5} cy={38.8 + pupilOffsetY * 0.5} r="1.25" fill="#ffffff" opacity="0.85" />

          {/* Expression-Specific Upper Eyelid / Brow Overlay */}
          {expression === 'tired' && (
            <>
              <path d="M21 31 Q33.5 35.5 46 31 L44 24 Q33.5 22 23 24 Z" fill="#1e293b" opacity="0.86" />
              <path d="M54 31 Q66.5 35.5 79 31 L77 24 Q66.5 22 56 24 Z" fill="#1e293b" opacity="0.86" />
              <path d="M22 31 Q33.5 35.5 45 31" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" fill="none" />
              <path d="M55 31 Q66.5 35.5 78 31" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" fill="none" />
            </>
          )}

          {(expression === 'stressed' || mood === 'caring') && (
            <>
              <path d="M22 25 Q30 22 39 27" stroke="#fb7185" strokeWidth="2.1" strokeLinecap="round" fill="none" />
              <path d="M78 25 Q70 22 61 27" stroke="#fb7185" strokeWidth="2.1" strokeLinecap="round" fill="none" />
            </>
          )}

          {expression === 'confused' && (
            <>
              <path d="M22 22.5 Q32 18 42 23" stroke="#f97316" strokeWidth="2.1" strokeLinecap="round" fill="none" />
              <path d="M57 26 Q66.5 25 76 23" stroke="#f97316" strokeWidth="2.1" strokeLinecap="round" fill="none" />
            </>
          )}

          {expression === 'focused' && (
            <>
              <path d="M22.5 24 L43 27.5" stroke="#10b981" strokeWidth="2.1" strokeLinecap="round" />
              <path d="M77.5 24 L57 27.5" stroke="#10b981" strokeWidth="2.1" strokeLinecap="round" />
            </>
          )}

          {(expression === 'happy' || mood === 'happy' || mood === 'encouraging') && expression !== 'tired' && expression !== 'confused' && expression !== 'stressed' && (
            <>
              <path d="M22.5 21.5 Q33.5 16.5 44 21.5" stroke="#f59e0b" strokeWidth="2.1" strokeLinecap="round" fill="none" />
              <path d="M56 21.5 Q66.5 16.5 77.5 21.5" stroke="#f59e0b" strokeWidth="2.1" strokeLinecap="round" fill="none" />
            </>
          )}
        </>
      )}

      {/* Rosy Cheek Glow */}
      {(expression === 'happy' || expression === 'stressed' || mood === 'happy' || mood === 'encouraging' || mood === 'caring') && (
        <>
          <ellipse cx="23.5" cy="49" rx="4.4" ry="2.2" fill="#fb7185" opacity="0.52" />
          <ellipse cx="76.5" cy="49" rx="4.4" ry="2.2" fill="#fb7185" opacity="0.52" />
        </>
      )}

      {/* Chrome Owl Beak */}
      <motion.g
        animate={isSpeaking ? { y: [0, 1.5, 0] } : { y: 0 }}
        transition={{ duration: 0.25, repeat: isSpeaking ? Infinity : 0 }}
      >
        <path
          d="M44.2 43.5 Q50 40.8 55.8 43.5 L50 52.5 Z"
          fill={`url(#${uid}-beak)`}
          stroke="#475569"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M48 44 L50 49.5" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.65" />
      </motion.g>

      {/* Holographic Voice Equalizer / Expression Mouth */}
      {isSpeaking ? (
        <g>
          <rect x="40" y="64" width="2.4" height="5" rx="1.2" fill={cyanGlow}>
            <animate attributeName="height" values="2.5;7.5;2.5" dur="0.34s" repeatCount="indefinite" />
            <animate attributeName="y" values="66.5;64;66.5" dur="0.34s" repeatCount="indefinite" />
          </rect>
          <rect x="44.4" y="62.5" width="2.4" height="8" rx="1.2" fill={irisColor}>
            <animate attributeName="height" values="8;3;8" dur="0.28s" repeatCount="indefinite" />
            <animate attributeName="y" values="62.5;65;62.5" dur="0.28s" repeatCount="indefinite" />
          </rect>
          <rect x="48.8" y="62" width="2.4" height="9" rx="1.2" fill={cyanGlow}>
            <animate attributeName="height" values="4;9;4" dur="0.31s" repeatCount="indefinite" />
            <animate attributeName="y" values="64.5;62;64.5" dur="0.31s" repeatCount="indefinite" />
          </rect>
          <rect x="53.2" y="62.5" width="2.4" height="8" rx="1.2" fill={irisColor}>
            <animate attributeName="height" values="7;2.8;7" dur="0.36s" repeatCount="indefinite" />
            <animate attributeName="y" values="63;65.2;63" dur="0.36s" repeatCount="indefinite" />
          </rect>
          <rect x="57.6" y="64" width="2.4" height="5" rx="1.2" fill={cyanGlow}>
            <animate attributeName="height" values="3;6.5;3" dur="0.39s" repeatCount="indefinite" />
            <animate attributeName="y" values="65.5;63.5;65.5" dur="0.39s" repeatCount="indefinite" />
          </rect>
        </g>
      ) : expression === 'confused' ? (
        <path d="M44 55.5 Q47 53.5 50 55.5 T56 55.5" stroke="#f97316" strokeWidth="1.9" strokeLinecap="round" fill="none" />
      ) : expression === 'tired' ? (
        <path d="M45 55.5 H55" stroke="#a78bfa" strokeWidth="1.9" strokeLinecap="round" />
      ) : (
        <path
          d="M43.5 54.3 Q50 58.5 56.5 54.3"
          stroke={cyanGlow}
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
          opacity="0.9"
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
  const welcomedUserIdRef = useRef<string | null>(null);
  const hasGuestWelcomedRef = useRef(false);
  const jokeIndexRef = useRef(0);
  const hasToldInteractionJokeRef = useRef(false);

  // Camera state
  const [cameraOn, setCameraOn] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [autoVision, setAutoVision] = useState(true);
  const captureVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Voice mic state (Reliable Studio WAV Recorder with VAD auto-stop + live Speech fallback)
  const [listening, setListening] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'none' | 'speech' | 'wav'>('none');
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const vadIntervalRef = useRef<number | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(44100);
  const recordTimerRef = useRef<number | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const activeUtterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const cachedVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const pendingAutoSpeakRef = useRef<{ text: string; lang: AppLanguage } | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const isBusyRef = useRef(false);

  const isRtl = buddyLang === 'ur' || buddyLang === 'sd';

  // Keep speechSynthesis voice list warmed
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      try {
        cachedVoicesRef.current = window.speechSynthesis.getVoices() || [];
      } catch {}
    };
    syncVoices();
    window.speechSynthesis.onvoiceschanged = syncVoices;
    return () => {
      if (window.speechSynthesis.onvoiceschanged === syncVoices) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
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

  // Natural blinking loop
  useEffect(() => {
    const interval = setInterval(() => {
      setIsBlinking(true);
      setTimeout(() => setIsBlinking(false), 150);
    }, 3100);
    return () => clearInterval(interval);
  }, []);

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
    if (captureVideoRef.current) captureVideoRef.current.srcObject = null;
    if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
    setCameraOn(false);
    setExpression('neutral');
  }, []);

  const stopMicCleanup = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (vadIntervalRef.current) {
      window.clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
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
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setListening(false);
    setRecordingMode('none');
    setRecordSeconds(0);
    setMicLevel(0);
  }, []);

  const stopSpeaking = useCallback(() => {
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
        window.speechSynthesis.resume();

        const voices =
          cachedVoicesRef.current.length > 0
            ? cachedVoicesRef.current
            : window.speechSynthesis.getVoices?.() || [];

        const findBestVoice = () => {
          if (langCode === 'en') {
            return (
              voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
              voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
              voices[0]
            );
          }
          const prefix = langCode === 'sd' ? 'sd' : 'ur';
          return (
            voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('ur')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('ar')) ||
            voices.find((v) => v.default) ||
            voices[0]
          );
        };

        const chosenVoice = findBestVoice();
        const utter = new SpeechSynthesisUtterance(text);
        activeUtterRef.current = utter;
        if (chosenVoice) {
          utter.voice = chosenVoice;
          utter.lang = chosenVoice.lang;
        } else {
          utter.lang = langCode === 'en' ? 'en-US' : 'ur-PK';
        }
        utter.rate = 0.98;
        utter.pitch = 1.06;

        utter.onend = () => {
          activeUtterRef.current = null;
          setIsSpeaking(false);
        };
        utter.onerror = (ev: any) => {
          activeUtterRef.current = null;
          if (queueIfBlocked && (ev?.error === 'not-allowed' || ev?.error === 'interrupted')) {
            pendingAutoSpeakRef.current = { text, lang: langCode };
            setIsSpeaking(false);
            return;
          }
          // Last-ditch retry using any default OS voice if preferred language voice pack failed
          if (chosenVoice && voices.length > 0 && voices[0] !== chosenVoice && ev?.error !== 'canceled') {
            try {
              const safeUtter = new SpeechSynthesisUtterance(text);
              safeUtter.voice = voices[0];
              safeUtter.lang = voices[0].lang;
              safeUtter.onend = () => {
                activeUtterRef.current = null;
                setIsSpeaking(false);
              };
              safeUtter.onerror = () => {
                activeUtterRef.current = null;
                setIsSpeaking(false);
              };
              activeUtterRef.current = safeUtter;
              window.speechSynthesis.speak(safeUtter);
              return;
            } catch {}
          }
          setIsSpeaking(false);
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
          if (queueIfBlocked) {
            setIsSpeaking(false);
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

  // Automatic warm Urdu welcome on app entry & login
  useEffect(() => {
    if (hiddenRoute) return;

    const currentUid = user?.uid || null;
    if (!currentUid) {
      welcomedUserIdRef.current = null;
      if (hasGuestWelcomedRef.current) return;

      const guestMsg = buildGreeting('ur', '');
      initialGreetingRef.current = guestMsg;
      const guestTimer = window.setTimeout(() => {
        hasGuestWelcomedRef.current = true;
        setMessages([{ id: 'welcome_guest', role: 'assistant', text: guestMsg }]);
        setCornerBubbleText(guestMsg);
        setShowCornerBubble(true);
        setRobotMood('happy');
        if (autoSpeak) {
          void speakText(guestMsg, 'ur', true);
        }
      }, 650);
      return () => window.clearTimeout(guestTimer);
    }

    if (welcomedUserIdRef.current === currentUid) return;

    const loginTimer = window.setTimeout(() => {
      welcomedUserIdRef.current = currentUid;
      hasToldInteractionJokeRef.current = false;
      const loginMsg = buildLoginUrduGreeting(displayName);
      initialGreetingRef.current = loginMsg;
      setMessages([{ id: `welcome_${currentUid}`, role: 'assistant', text: loginMsg }]);
      setCornerBubbleText(loginMsg);
      setShowCornerBubble(true);
      setRobotMood('happy');
      if (autoSpeak) {
        void speakText(loginMsg, 'ur', true);
      }
    }, 550);

    return () => window.clearTimeout(loginTimer);
  }, [autoSpeak, displayName, hiddenRoute, speakText, user?.uid]);

  const tellInteractiveJoke = useCallback(
    (preferCornerBubble = false) => {
      unlockAudio();
      hasToldInteractionJokeRef.current = true;
      const pool =
        buddyLang === 'sd'
          ? SINDHI_INTERACTIVE_JOKES
          : buddyLang === 'en'
            ? ENGLISH_INTERACTIVE_JOKES
            : URDU_INTERACTIVE_JOKES;

      const idx = jokeIndexRef.current % pool.length;
      jokeIndexRef.current += 1;
      const jokeText = pool[idx];

      setRobotMood('happy');
      setExpression('happy');
      setMessages((prev) => [
        ...prev.slice(-14),
        {
          id: `joke_${Date.now()}`,
          role: 'assistant',
          text: jokeText,
          quickTip:
            buddyLang === 'ur'
              ? 'مسکراتے رہیں — سیکھنے کا مزہ تبھی ہے!'
              : buddyLang === 'sd'
                ? 'کلندا رهو — سکڻ جو مزو تڏهن ئي آهي!'
                : 'Keep smiling — learning is always better with a laugh!',
        },
      ]);

      if (preferCornerBubble && !isOpen) {
        setCornerBubbleText(jokeText);
        setShowCornerBubble(true);
      }

      if (autoSpeak) {
        void speakText(jokeText, buddyLang === 'ur-latn' ? 'ur' : buddyLang);
      }
    },
    [autoSpeak, buddyLang, isOpen, speakText, unlockAudio]
  );

  // Flush queued auto-greeting voice on very first tap anywhere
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
    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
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
          setStatusError('کیمرہ ابھی آن ہو رہا ہے — ایک لمحے بعد دوبارہ چیک کریں۔');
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
          void speakText(res.reply, buddyLang, false);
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
        if (autoSpeak) {
          void speakText(fallbackErr, buddyLang, false);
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

  // Periodic camera expression check-in every 16s when Camera + Auto-Check are active
  useEffect(() => {
    if (!cameraOn || !autoVision || hiddenRoute) return;
    const timer = setInterval(() => {
      if (!isBusyRef.current && !isSpeaking && !listening) {
        void askLumi('', true);
      }
    }, 16000);
    return () => clearInterval(timer);
  }, [askLumi, autoVision, cameraOn, hiddenRoute, isSpeaking, listening]);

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
        if (attempts < 25 && streamRef.current) {
          setTimeout(waitForFrame, 160);
        }
      };
      setTimeout(waitForFrame, 280);
    } catch {
      setStatusError('Camera permission was blocked. Allow camera access so Lumi can see your expression.');
    }
  };

  const stopWavAndSend = useCallback(() => {
    const chunks = [...pcmChunksRef.current];
    const sr = sampleRateRef.current;
    stopMicCleanup();
    if (chunks.length > 0) {
      const base64 = encodeWavBase64(chunks, sr, 16000);
      void askLumi('', cameraOn, { base64, mimeType: 'audio/wav' });
    }
  }, [askLumi, cameraOn, stopMicCleanup]);

  const startWavVoiceRecorder = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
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

      setListening(true);
      setRecordingMode('wav');
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);

      // Voice Activity Detection: auto-stop & send after user speaks & pauses 2.0s
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const startedAt = Date.now();
      let hasDetectedSpeech = false;
      let silenceStartAt: number | null = null;

      vadIntervalRef.current = window.setInterval(() => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteTimeDomainData(dataArray);
        let sumSq = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const norm = (dataArray[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / dataArray.length);
        setMicLevel(Math.min(100, Math.round(rms * 420)));

        const now = Date.now();
        if (rms > 0.025) {
          hasDetectedSpeech = true;
          silenceStartAt = null;
        } else if (hasDetectedSpeech) {
          if (!silenceStartAt) silenceStartAt = now;
          if (now - silenceStartAt > 2000 && now - startedAt > 1200) {
            stopWavAndSend();
          }
        } else if (now - startedAt > 7500) {
          stopMicCleanup();
          setStatusError(
            buddyLang === 'ur'
              ? 'آواز سنائی نہیں دی — مائیک دبا کر صاف بولیں یا میسج لکھیں۔'
              : 'No voice detected — tap the mic and speak closer, or type below.'
          );
        }
      }, 120);
    } catch {
      stopMicCleanup();
      setStatusError('Microphone permission was denied. Enable mic access or type your message below.');
    }
  }, [buddyLang, stopMicCleanup, stopWavAndSend]);

  const toggleMic = () => {
    unlockAudio();
    setStatusError(null);

    if (listening) {
      stopWavAndSend();
      return;
    }

    stopSpeaking();
    void startWavVoiceRecorder();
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
      void speakText(nextGreeting, nextLang, false);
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
      {/* Offscreen active video frame decoder (full dimensions so Chromium decodes live camera frames cleanly) */}
      {cameraOn && (
        <video
          ref={captureVideoRef}
          autoPlay
          muted
          playsInline
          className="fixed -left-[9999px] top-0 w-32 h-24 opacity-0 pointer-events-none"
        />
      )}

      {/* Friendly Corner Speech Bubble */}
      <AnimatePresence>
        {!isOpen && showCornerBubble && cornerBubbleText && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto w-[300px] max-w-[calc(100vw-2rem)] bg-card/95 backdrop-blur-xl border border-border rounded-2xl p-3.5 shadow-2xl text-xs text-foreground relative"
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
                  void speakText(cornerBubbleText, buddyLang, false);
                }}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary hover:underline whitespace-nowrap"
              >
                <Volume2 size={12} />
                <span>{buddyLang === 'ur' ? 'آواز سنیں' : 'Listen'}</span>
              </button>
              <button
                type="button"
                onClick={() => tellInteractiveJoke(true)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
              >
                <Laugh size={12} />
                <span>{buddyLang === 'ur' ? 'لطیفہ سنیں' : 'Joke'}</span>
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
            className="pointer-events-auto w-[386px] max-w-[calc(100vw-1.5rem)] bg-card border border-border rounded-3xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header (Boxless pulsing Lumi owl) */}
            <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => tellInteractiveJoke(false)}
                  title={buddyLang === 'ur' ? 'نیا لطیفہ سننے کے لیے لومی پر کلک کریں' : 'Tap Lumi for a joke'}
                  aria-label="Tap Lumi for a joke"
                  className="relative w-[70px] h-[70px] bg-transparent border-0 p-0 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-full"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute inset-1 rounded-full blur-md',
                      isSpeaking
                        ? 'lumi-glow-pulse-fast bg-amber-400/55'
                        : listening
                          ? 'lumi-glow-pulse-fast bg-rose-500/50'
                          : 'lumi-glow-pulse bg-sky-400/45'
                    )}
                  />
                  <span className="relative drop-shadow-[0_6px_12px_rgba(2,6,23,0.38)]">
                    <RobotAvatar
                      mood={robotMood}
                      expression={expression}
                      isSpeaking={isSpeaking}
                      isListening={listening}
                      isThinking={isThinking}
                      isBlinking={isBlinking}
                      cameraActive={cameraOn}
                      size={66}
                    />
                  </span>
                </button>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground truncate">
                    Lumi · {buddyLang === 'ur' ? 'آپ کا دوست' : 'Friendly Buddy'}
                  </h3>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                    {listening
                      ? `Listening (${recordSeconds}s) — speak clearly...`
                      : isSpeaking
                        ? buddyLang === 'ur'
                          ? 'بول رہا ہے...'
                          : 'Speaking aloud...'
                        : isThinking
                          ? buddyLang === 'ur'
                            ? 'سوچ رہا ہے...'
                            : 'Thinking...'
                          : cameraOn
                            ? `${EXPRESSION_LABELS[expression]} · ${EXPRESSION_URDU_LABELS[expression]}`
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
                      title="Toggle automatic expression check-ins every 16s"
                      className={cn(
                        'px-2 py-1.5 rounded-xl text-[11px] font-medium border transition-colors whitespace-nowrap',
                        autoVision
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {autoVision ? 'Auto 16s' : 'Manual'}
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
                      {EXPRESSION_LABELS[expression]} · {EXPRESSION_URDU_LABELS[expression]}
                    </p>
                    <p className="leading-snug">
                      Live private check — frames are never stored.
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
                            void speakText(msg.text, buddyLang, false);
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

            {/* Live Mic Level Bar when Recording */}
            {listening && (
              <div className="px-3.5 py-2 border-t border-border bg-rose-500/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                  <Mic size={13} className="animate-pulse" />
                  <span>Recording ({recordSeconds}s)</span>
                </div>
                <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-all duration-100 rounded-full"
                    style={{ width: `${Math.max(8, micLevel)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={stopWavAndSend}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10.5px] font-bold"
                >
                  Send Voice
                </button>
              </div>
            )}

            {/* Quick Joke / Chat / Guide Prompts */}
            <div className="px-3.5 py-2 border-t border-border flex items-center gap-1.5 overflow-x-auto scrollbar-hide bg-muted/20">
              {quickPrompts.map((qp) => (
                <button
                  key={qp.id}
                  type="button"
                  disabled={isThinking}
                  onClick={() => {
                    unlockAudio();
                    if (qp.id === 'joke') {
                      tellInteractiveJoke(false);
                    } else {
                      void askLumi(qp.prompt, cameraOn, undefined, qp.label);
                    }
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
                aria-label={listening ? 'Send voice message' : 'Talk to Lumi'}
                title={
                  listening
                    ? 'Tap to finish speaking and send'
                    : 'Speak in Urdu, Sindhi, or English'
                }
                className={cn(
                  'p-2.5 rounded-xl transition-colors shrink-0 inline-flex items-center gap-1',
                  listening
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                )}
              >
                {listening ? <Square size={15} /> : <Mic size={16} />}
                {listening && (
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
                    ? 'Speak clearly — auto-sends when you pause...'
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

      {/* Floating Eye-Catching Boxless Pearl-Chrome Bionic Owl Robot */}
      <div className="pointer-events-auto relative flex items-center justify-center">
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -inset-1 rounded-full blur-xl',
            isSpeaking
              ? 'lumi-glow-pulse-fast bg-amber-400/60'
              : listening
                ? 'lumi-glow-pulse-fast bg-rose-500/55'
                : cameraOn
                  ? 'lumi-glow-pulse bg-emerald-400/55'
                  : 'lumi-glow-pulse bg-sky-400/55'
          )}
        />

        <motion.button
          type="button"
          onClick={() => {
            unlockAudio();
            setShowCornerBubble(false);
            const willOpen = !isOpen;
            setIsOpen(willOpen);
            if (willOpen && !hasToldInteractionJokeRef.current) {
              tellInteractiveJoke(false);
            }
          }}
          whileHover={{ scale: 1.07, y: -3 }}
          whileTap={{ scale: 0.94 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          aria-label={isOpen ? 'Close Lumi Study Buddy' : 'Open Lumi Study Buddy'}
          title="Lumi — Friendly Urdu / Sindhi / English Owl Companion"
          className="relative w-[100px] h-[100px] sm:w-[108px] sm:h-[108px] bg-transparent border-0 p-0 rounded-full flex items-center justify-center cursor-pointer drop-shadow-[0_16px_30px_rgba(2,6,23,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <RobotAvatar
            mood={robotMood}
            expression={expression}
            isSpeaking={isSpeaking}
            isListening={listening}
            isThinking={isThinking}
            isBlinking={isBlinking}
            cameraActive={cameraOn}
            size={96}
          />
          {cameraOn && (
            <span
              title={`Expression: ${EXPRESSION_LABELS[expression]}`}
              className="absolute -bottom-1 right-0 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shadow-md border border-background flex items-center gap-1"
            >
              <Camera size={10} />
              <span>{EXPRESSION_LABELS[expression]}</span>
            </span>
          )}
          {!cameraOn && listening && (
            <span
              title="Listening..."
              className="absolute -bottom-1 right-0 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold shadow-md border border-background flex items-center gap-1"
            >
              <MicOff size={10} />
              <span>{recordSeconds}s</span>
            </span>
          )}
        </motion.button>
      </div>
    </div>
  );
}
