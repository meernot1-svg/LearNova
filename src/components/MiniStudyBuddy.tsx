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
import {
  LUMI_WELCOME_URDU_TEXT,
  fetchLumiAudioDataUrl,
  getCachedLumiAudio,
  pickLockedLumiBrowserVoice,
} from '../lib/lumiVoiceCache';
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
  { prefix: '/quiz-battle', title: 'Multi-Student Compete Arena' },
  { prefix: '/mock-exam', title: 'Board Exam Simulator' },
  { prefix: '/mind-map', title: 'Visual Mind-Map Studio' },
  { prefix: '/sindhi-voice-explainer', title: 'Sindhi Voice Explainer' },
  { prefix: '/subject/biology', title: 'Biolab Atlas & Wet Lab' },
  { prefix: '/subject/', title: 'Subject Interactive Lab & Formula Studio' },
];

const LANG_BUTTONS: Array<{ code: AppLanguage; shortLabel: string; speechLang: string }> = [
  { code: 'ur', shortLabel: 'اردو', speechLang: 'ur-PK' },
  { code: 'en', shortLabel: 'EN', speechLang: 'en-US' },
  { code: 'sd', shortLabel: 'سنڌي', speechLang: 'sd-PK' },
  { code: 'ur-latn', shortLabel: 'Roman', speechLang: 'ur-PK' },
];

const URDU_WELCOME_JOKES = [
  'السلام علیکم دوست! میں لومی ہوں، آپ کا اسمارٹ اسٹڈی دوست۔ یہاں ورچوئل سائنس لیبز، پیپر گریڈر، کوئز کرافٹ، وائس انٹرویو اور مقابلہ ارینا سب موجود ہیں! بتائیں آج کیا پڑھیں یا مزے دار لطیفہ سنیں؟',
  'خوش آمدید دوست! میں لومی ہوں۔ ایک لطیفہ سنیں: استاد نے پوچھا نیوٹن کے سر پر سیب گرا تو اس نے کشش ثقل دریافت کی، اگر تمہارے سر پر گرتا تو؟ شاگرد بولا سر ہم تو دھو کر کھا جاتے! چلیں ہنستے مسکراتے پڑھائی شروع کریں۔',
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

function sanitizeForSpeech(text: string, langCode: AppLanguage): string {
  if (langCode !== 'ur') return text;
  const replacements: Array<[RegExp, string]> = [
    [/\bLearNova\b/gi, 'لرن نووا'],
    [/\bLumi\b/gi, 'لومی'],
    [/\bQuizCraft\b/gi, 'کوئز کرافٹ'],
    [/\bDashboard\b/gi, 'ڈیش بورڈ'],
    [/\bFormula Studio\b/gi, 'فارمولا اسٹوڈیو'],
    [/\bPaper Grader\b/gi, 'پیپر گریڈر'],
    [/\bMock Exam\b/gi, 'بورڈ امتحان'],
    [/\bBoard Exam Simulator\b/gi, 'بورڈ امتحان سمیلیٹر'],
    [/\bViva\b/gi, 'زبانی امتحان'],
    [/\bCompete\b/gi, 'مقابلہ'],
    [/\bMCQs\b/gi, 'ایم سی کیوز'],
    [/\bPhysics\b/gi, 'فزکس'],
    [/\bChemistry\b/gi, 'کیمسٹری'],
    [/\bBiology\b/gi, 'بائیولوجی'],
    [/\bMathematics\b/gi, 'ریاضی'],
    [/\bMath\b/gi, 'ریاضی'],
    [/\bComputer Science\b/gi, 'کمپیوٹر سائنس'],
    [/\bStudy Planner\b/gi, 'اسٹڈی پلانر'],
    [/\bMind-Map\b/gi, 'مائنڈ میپ'],
    [/\bLearnLab\b/gi, 'لرن لیب'],
  ];
  let out = text;
  for (const [pattern, replacement] of replacements) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function buildLoginUrduGreeting(): string {
  return LUMI_WELCOME_URDU_TEXT;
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
    ? `Hey ${firstName}! I am Lumi, your friendly study robot. Tap the mic to talk, ask about LearNova tools, or tap me for a joke!`
    : 'Hey there! I am Lumi, your friendly study robot. Tap the mic to talk, ask about LearNova tools, or tap me for a joke!';
}

function buildRouteProactiveMessage(pathname: string, langCode: AppLanguage, name?: string): string | null {
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  const friendUr = firstName ? `${firstName} دوست` : 'دوست';
  const friendEn = firstName || 'friend';

  const routeMap: Array<{
    match: (p: string) => boolean;
    ur: string;
    en: string;
    sd: string;
    roman: string;
  }> = [
    {
      match: (p) => p.startsWith('/subject/biology'),
      ur: `${friendUr}، بائیولوجی لیب میں خوش آمدید! انسانی جسم اور خلیوں کا تھری ڈی ماڈل دیکھیں، کوئی بھی سوال ہو تو مجھ سے پوچھیں۔`,
      en: `Welcome to Biolab, ${friendEn}! Explore the interactive anatomy and cell models — ask me anytime if something seems tricky.`,
      sd: `بايولوجي ليبارٽري ۾ ڀليڪار! انساني جسم جا ماڊل ڏسو ۽ جيڪڏهن ڪو سوال هجي ته مون کان پڇو.`,
      roman: `${friendEn}, Biology Lab mein khush aamdeed! Human body models dekhein aur koi bhi sawal ho to mujhse poochein.`,
    },
    {
      match: (p) => p.startsWith('/subject/'),
      ur: `${friendUr}، زبردست! آپ ورچوئل لیب میں آ گئے ہیں۔ سلائیڈرز چلائیں اور تجربے کر کے دیکھیں، میں ساتھ ہی ہوں!`,
      en: `Awesome, ${friendEn}! Experiment freely with the live controls here — I am watching along ready to help.`,
      sd: `تمام سٺو! هاڻي توهان ورچوئل ليبارٽري ۾ آهيو، سلائيڊر هلائي تجربا ڪريو، مان گڏ آهيان!`,
      roman: `Zabardast ${friendEn}! Sliders chalayein aur live experiment try karein, main yahin hoon help ke liye.`,
    },
    {
      match: (p) => p.startsWith('/handwritten-grader'),
      ur: `${friendUr}، اپنے ہاتھ سے لکھے پیپر کی تصویر اپ لوڈ کریں، بورڈ کے مطابق نمبر اور اصلاح فوراً مل جائے گی!`,
      en: `Upload a photo of your handwritten work, ${friendEn}, and get instant board-style marks and step corrections!`,
      sd: `پنهنجي هٿ سان لکيل پيپر جو فوٽو اپلوڊ ڪريو، فوري طور مارڪون ۽ سڌارا ملي ويندا!`,
      roman: `${friendEn}, apne handwritten paper ki photo upload karein, foran board marks aur corrections mil jayenge!`,
    },
    {
      match: (p) => p.startsWith('/mcqs'),
      ur: `${friendUr}، کوئز کرافٹ اسٹوڈیو میں تیز پریکٹس شروع کریں! غلطی ہو تو گھبرانا نہیں، میں سمجھا دوں گا۔`,
      en: `Ready for QuizCraft Sprint, ${friendEn}? Pick your topic and let us test your speed cleanly.`,
      sd: `ڪوئز ڪرافٽ اسٽوڊيو ۾ تيز مشق لاءِ تيار؟ موضوع چونڊيو ۽ شروع ڪريو!`,
      roman: `QuizCraft Studio mein practice ke liye tayyar ${friendEn}? Ghabrana nahi, main sath hoon!`,
    },
    {
      match: (p) => p.startsWith('/mock-exam'),
      ur: `${friendUr}، بورڈ امتحان سمیلیٹر کے لیے نیک تمنائیں! پر سکون ہو کر حل کریں، آپ اچھا کریں گے۔`,
      en: `Best of luck in the Board Exam Simulator, ${friendEn}! Stay calm and pace yourself step by step.`,
      sd: `بورڊ امتحان سميليٽر لاءِ نيڪ تمنائون! آرام سان حل ڪريو، توهان سٺو ڪندؤ.`,
      roman: `Board Exam Simulator ke liye best of luck ${friendEn}! Relax ho kar solve karein.`,
    },
    {
      match: (p) => p.startsWith('/mind-map'),
      ur: `${friendUr}، کوئی بھی سوال پوچھیں جیسے ہوائی جہاز کیسے اڑتا ہے اور لائیو سمولیشن چلتے ہوئے دیکھیں!`,
      en: `Ask how anything works—like how an airplane flies—and watch it animate live with sliders!`,
      sd: `ڪو به سوال پڇو جهڙوڪ هوائي جهاز ڪيئن اڏامي ٿو ۽ لائيو سموليشن هلندي ڏسو!`,
      roman: `${friendEn}, kuch bhi poochein jaise airplane kaise urta hai aur live simulation dekhein!`,
    },
    {
      match: (p) => p.startsWith('/viva-examiner'),
      ur: `${friendUr}، زبانی وائس امتحان شروع کریں! بس اعتماد سے بولیں، پروفیسر روبوٹ سن کر نمبر دے گا۔`,
      en: `Step into the AI Viva Studio, ${friendEn}! Speak confidently and clearly for instant oral scoring.`,
      sd: `زباني وائس امتحان شروع ڪريو، بس اعتماد سان ڳالهايو ۽ فوري نمبر حاصل ڪريو!`,
      roman: `AI Viva Test shuru karein ${friendEn}, confidence se bolein aur score hasil karein!`,
    },
    {
      match: (p) => p.startsWith('/quiz-battle'),
      ur: `${friendUr}، مقابلہ ارینا میں دوستوں کو چیلنج کریں — ایم سی کیوز، امتحان یا انٹرویو موڈ میں!`,
      en: `Time to challenge friends in the Compete Arena — pick MCQs, Exam, or Interview mode!`,
      sd: `مقابلي ارينا ۾ دوستن کي چيلينج ڪريو — ايم سي ڪيوز، امتحان يا انٽرويو موڊ ۾!`,
      roman: `Compete Arena mein doston ko challenge karein — MCQs, Exam ya Interview mode mein!`,
    },
    {
      match: (p) => p.startsWith('/explainer'),
      ur: `${friendUr}، کسی بھی مشکل سوال کا عکس یا ٹیکسٹ دیں، میں قدم بہ قدم آسان حل نکال دوں گا۔`,
      en: `Drop any tough homework step or photo here, ${friendEn}, and get a clean visual breakdown.`,
      sd: `ڪنهن به ڏکئي سوال جو فوٽو يا لکت ڏيو، اسان سولو حل ڪڍنداسين.`,
      roman: `Koi bhi mushkil sawal yahan dein ${friendEn}, step-by-step aasan hal mil jayega.`,
    },
  ];

  const found = routeMap.find((entry) => entry.match(pathname));
  if (!found) return null;
  if (langCode === 'ur') return found.ur;
  if (langCode === 'sd') return found.sd;
  if (langCode === 'ur-latn') return found.roman;
  return found.en;
}

const PROACTIVE_IDLE_NOTES: Record<'ur' | 'sd' | 'en' | 'ur-latn', string[]> = {
  ur: [
    'کیسی چل رہی ہے پڑھائی؟ اگر تھکان ہو تو مجھ پر کلک کر کے ایک مزے دار لطیفہ سن لیں!',
    'شاباش! لگاتار محنت کامیابی کی کنجی ہے۔ کوئی سوال مشکل لگے تو بس مائیک دبا کر اردو میں پوچھ لیں۔',
    'تھوڑا مسکرائیں دوست! ایک لمحے کا گہرا سانس لیں اور اگلے ٹاپک پر پوری توجہ سے آگے بڑھیں۔',
  ],
  sd: [
    'پڙهائي ڪيئن پئي هلي دوست؟ جيڪڏهن ٿڪجي پيا آهيو ته هڪ مزيدار سنڌي لطيفو ٻڌو!',
    'شاباش! محنت جاري رکو، ڪو به ڏکيو سوال هجي ته مون کان پڇو.',
  ],
  en: [
    'How is your focus going? Tap me anytime for a quick science joke or ask a question with your voice!',
    'Great momentum! Take a slow breath—you are making real progress right now.',
  ],
  'ur-latn': [
    'Padhai kaisi chal rahi hai dost? Thakan lage to mujh par click kar ke ek joke sun lein!',
    'Shabash! Koi bhi mushkil concept ho to mic daba kar pooch lein, main madad ke liye hazir hoon.',
  ],
};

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

const LUMI_MODEL_IMAGE_SRC =
  '/assets/aistudio/pngtree-advanced-ai-alpha-mini-robot-cute-and-futuristic-interactive-design-png-image_15393490_2339b8f3.png';

function RobotAvatar({
  mood,
  expression,
  isSpeaking,
  isListening,
  isThinking,
  isBlinking,
  cameraActive,
  size = 104,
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
  const [imgFailed, setImgFailed] = useState(false);

  const ringAccent = isListening
    ? '#fb7185'
    : isSpeaking
      ? '#fbbf24'
      : cameraActive
        ? '#34d399'
        : expression === 'confused'
          ? '#fb923c'
          : mood === 'happy' || expression === 'happy'
            ? '#38bdf8'
            : '#22d3ee';

  return (
    <motion.div
      aria-hidden="true"
      className="relative flex items-center justify-center select-none"
      style={{ width: size, height: size }}
      animate={
        isSpeaking
          ? { y: [0, -4.5, 0], rotate: [0, -2.2, 2.2, 0], scale: [1, 1.03, 1] }
          : isListening
            ? { y: [0, -2.5, 0], scale: [1, 1.045, 1] }
            : isThinking
              ? { y: [0, -3, 0], rotate: [-3.5, 3.5, -3.5] }
              : expression === 'confused'
                ? { y: [0, -2, 0], rotate: [0, 5.5, 0] }
                : { y: [0, -5, 0], rotate: [-0.8, 0.8, -0.8] }
      }
      transition={{
        duration: isSpeaking ? 0.48 : isListening ? 0.85 : isThinking ? 1.2 : 2.8,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
    >
      {/* Active sonar / voice aura ring aligned behind chest & head */}
      {(isSpeaking || isListening) && (
        <motion.span
          className="pointer-events-none absolute inset-[6%] rounded-full border-2"
          style={{ borderColor: ringAccent }}
          animate={{ scale: [0.92, 1.14, 0.92], opacity: [0.65, 0.12, 0.65] }}
          transition={{ duration: isListening ? 0.9 : 0.65, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}

      {!imgFailed ? (
        <div className="relative w-full h-full flex items-center justify-center">
          <img
            src={LUMI_MODEL_IMAGE_SRC}
            alt="Lumi Alpha Mini Robot Companion"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain drop-shadow-[0_10px_20px_rgba(2,6,23,0.45)]"
          />

          {/* Natural Eyelid Blink Overlay calibrated to Alpha Mini eye centers */}
          {(isBlinking || expression === 'tired') && (
            <svg
              viewBox="0 0 100 100"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              <path
                d="M27 38 Q36.5 43.5 46 37.5"
                stroke="#f8fafc"
                strokeWidth="4.4"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M27 38 Q36.5 43.5 46 37.5"
                stroke="#0f172a"
                strokeWidth="1.4"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M55.5 36.5 Q65 42 74 35.5"
                stroke="#f8fafc"
                strokeWidth="4.4"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M55.5 36.5 Q65 42 74 35.5"
                stroke="#0f172a"
                strokeWidth="1.4"
                strokeLinecap="round"
                fill="none"
              />
            </svg>
          )}

          {/* Chest Arc-Reactor Radiant Pulse when speaking or listening */}
          {(isSpeaking || isListening || cameraActive) && (
            <motion.span
              className="pointer-events-none absolute rounded-full blur-[5px]"
              style={{
                width: '18%',
                height: '18%',
                left: '41%',
                top: '67%',
                backgroundColor: ringAccent,
              }}
              animate={{ opacity: [0.35, 0.92, 0.35], scale: [0.85, 1.35, 0.85] }}
              transition={{ duration: isSpeaking ? 0.45 : 1.1, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}

          {/* Subtle Animated Voice Bars beside Lumi while speaking */}
          {isSpeaking && (
            <div className="pointer-events-none absolute -bottom-0.5 left-1/2 -translate-x-1/2 flex items-end gap-[3px] px-2 py-0.5 rounded-full bg-slate-950/70 border border-sky-400/40 backdrop-blur-sm">
              {[0, 1, 2, 3, 4].map((bar) => (
                <motion.span
                  key={bar}
                  className="w-[2.5px] rounded-full bg-sky-300"
                  animate={{ height: ['4px', bar % 2 === 0 ? '11px' : '8px', '4px'] }}
                  transition={{
                    duration: 0.32 + bar * 0.05,
                    repeat: Infinity,
                    ease: 'easeInOut',
                  }}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Zero-Broken-Image SVG Fallback styled after the Alpha Mini face */
        <svg viewBox="0 0 100 100" width={size} height={size} fill="none">
          <defs>
            <linearGradient id={`${uid}-fb`} x1="20" y1="8" x2="82" y2="90" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="40" r="30" fill={`url(#${uid}-fb)`} stroke="#94a3b8" strokeWidth="1.8" />
          <path d="M31 15 Q50 28 69 15 Q50 6 31 15 Z" fill="#94a3b8" />
          <circle cx="38" cy="41" r="8.5" fill="#0f172a" stroke={ringAccent} strokeWidth="2.2" />
          <circle cx="40.5" cy="38" r="2.4" fill="#ffffff" />
          <circle cx="62" cy="41" r="8.5" fill="#0f172a" stroke={ringAccent} strokeWidth="2.2" />
          <circle cx="64.5" cy="38" r="2.4" fill="#ffffff" />
          <ellipse cx="28" cy="51" rx="4.5" ry="2.2" fill="#fda4af" opacity="0.7" />
          <ellipse cx="72" cy="51" rx="4.5" ry="2.2" fill="#fda4af" opacity="0.7" />
          <path d="M45 53 Q50 57 55 53" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" fill="none" />
          <path d="M34 71 C34 65 66 65 66 71 L64 92 C60 96 40 96 36 92 Z" fill={`url(#${uid}-fb)`} stroke="#94a3b8" strokeWidth="1.6" />
          <circle cx="50" cy="81" r="6" fill={ringAccent} stroke="#0f172a" strokeWidth="1.5" />
        </svg>
      )}
    </motion.div>
  );
}

export default function MiniStudyBuddy() {
  const { user, profile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const hiddenRoute =
    location.pathname === '/' ||
    location.pathname.startsWith('/login') ||
    location.pathname.startsWith('/registration') ||
    location.pathname.startsWith('/admin');

  const canRenderBuddy = Boolean(user?.uid && profile && !hiddenRoute);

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
  const [handsFreeVoice, setHandsFreeVoice] = useState(true);
  const [autoInteract, setAutoInteract] = useState(true);
  const [waitingAudioGesture, setWaitingAudioGesture] = useState(false);
  const [showCornerBubble, setShowCornerBubble] = useState(false);
  const [cornerBubbleText, setCornerBubbleText] = useState('');
  const welcomedUserIdRef = useRef<string | null>(null);
  const loginDoneAtRef = useRef(0);
  const visitedRoutesSpokenRef = useRef<Set<string>>(new Set());
  const lastInteractionAtRef = useRef(Date.now());
  const idleCheckCountRef = useRef(0);
  const jokeIndexRef = useRef(0);
  const hasToldInteractionJokeRef = useRef(false);
  const voiceSessionActiveRef = useRef(false);

  // Camera state
  const [cameraOn, setCameraOn] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [autoVision, setAutoVision] = useState(true);
  const captureVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Voice mic state (Reliable Studio WAV Recorder with VAD auto-stop)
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
  const ttsRequestSeqRef = useRef(0);
  const pendingAutoSpeakRef = useRef<{
    text: string;
    lang: AppLanguage;
    audioDataUrl?: string;
    onDone?: () => void;
  } | null>(null);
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
    ttsRequestSeqRef.current += 1;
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
    if (!canRenderBuddy) {
      stopCamera();
      stopMicCleanup();
      stopSpeaking();
      setIsOpen(false);
    }
  }, [canRenderBuddy, stopCamera, stopMicCleanup, stopSpeaking]);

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
    (text: string, langCode: AppLanguage, queueIfBlocked = false, onDone?: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsSpeaking(false);
        onDone?.();
        return;
      }
      const hasUserActivation =
        typeof navigator !== 'undefined' && 'userActivation' in navigator
          ? Boolean((navigator as any).userActivation?.hasBeenActive)
          : true;

      if (queueIfBlocked && !hasUserActivation) {
        pendingAutoSpeakRef.current = { text, lang: langCode, onDone };
        setWaitingAudioGesture(true);
        setIsSpeaking(false);
        return;
      }

      const startUtterance = () => {
        try {
          window.speechSynthesis.cancel();
          window.speechSynthesis.resume();

          const voices =
            cachedVoicesRef.current.length > 0
              ? cachedVoicesRef.current
              : window.speechSynthesis.getVoices?.() || [];
          if (voices.length > 0) cachedVoicesRef.current = voices;

          const voiceGroup: 'en' | 'ur' | 'sd' =
            langCode === 'en' ? 'en' : langCode === 'sd' ? 'sd' : 'ur';
          const chosenVoice = pickLockedLumiBrowserVoice(voices, voiceGroup);
          const utter = new SpeechSynthesisUtterance(sanitizeForSpeech(text, langCode));
          activeUtterRef.current = utter;
          if (chosenVoice) {
            utter.voice = chosenVoice;
            utter.lang = chosenVoice.lang;
          } else {
            utter.lang = langCode === 'en' ? 'en-US' : langCode === 'sd' ? 'sd-PK' : 'ur-PK';
          }
          utter.rate = 0.98;
          utter.pitch = 1.04;

          utter.onend = () => {
            activeUtterRef.current = null;
            setIsSpeaking(false);
            setWaitingAudioGesture(false);
            onDone?.();
          };
          utter.onerror = (ev: any) => {
            activeUtterRef.current = null;
            if (queueIfBlocked && (ev?.error === 'not-allowed' || ev?.error === 'interrupted')) {
              pendingAutoSpeakRef.current = { text, lang: langCode, onDone };
              setWaitingAudioGesture(true);
              setIsSpeaking(false);
              return;
            }
            setIsSpeaking(false);
            onDone?.();
          };

          setIsSpeaking(true);
          setWaitingAudioGesture(false);
          window.speechSynthesis.speak(utter);
        } catch {
          setIsSpeaking(false);
          onDone?.();
        }
      };

      const availableNow =
        cachedVoicesRef.current.length > 0
          ? cachedVoicesRef.current
          : window.speechSynthesis.getVoices?.() || [];
      if (availableNow.length === 0) {
        // Wait briefly once so first utterance uses the exact same voice as all later utterances
        let launched = false;
        const launchOnce = () => {
          if (launched) return;
          launched = true;
          startUtterance();
        };
        window.setTimeout(launchOnce, 140);
        return;
      }
      startUtterance();
    },
    []
  );

  const playCachedAudioUrl = useCallback(
    async (
      audioDataUrl: string,
      preparedText: string,
      langCode: AppLanguage,
      queueIfBlocked: boolean,
      requestSeq: number,
      onDone?: () => void
    ) => {
      if (requestSeq !== ttsRequestSeqRef.current) return;
      const audio = audioElRef.current || new Audio();
      audioElRef.current = audio;
      audio.src = audioDataUrl;
      audio.onended = () => {
        if (requestSeq !== ttsRequestSeqRef.current) return;
        setIsSpeaking(false);
        setWaitingAudioGesture(false);
        onDone?.();
      };
      audio.onerror = () => {
        if (requestSeq !== ttsRequestSeqRef.current) return;
        speakBrowserFallback(preparedText, langCode, queueIfBlocked, onDone);
      };
      try {
        setIsSpeaking(true);
        await audio.play();
        if (requestSeq !== ttsRequestSeqRef.current) {
          audio.pause();
          return;
        }
        pendingAutoSpeakRef.current = null;
        setWaitingAudioGesture(false);
      } catch {
        if (requestSeq !== ttsRequestSeqRef.current) return;
        if (queueIfBlocked) {
          setIsSpeaking(false);
          pendingAutoSpeakRef.current = {
            text: preparedText,
            lang: langCode,
            audioDataUrl,
            onDone,
          };
          setWaitingAudioGesture(true);
        } else {
          speakBrowserFallback(preparedText, langCode, false, onDone);
        }
      }
    },
    [speakBrowserFallback]
  );

  const speakText = useCallback(
    async (
      text: string,
      langCode: AppLanguage,
      queueIfBlocked = false,
      onDone?: () => void,
      preloadedAudioUrl?: string
    ) => {
      const prepared = sanitizeForSpeech(text.trim(), langCode);
      if (!prepared) {
        onDone?.();
        return;
      }
      stopSpeaking();
      const mySeq = ttsRequestSeqRef.current;
      const cacheKey = prepared.slice(0, 650);
      const cachedUrl = preloadedAudioUrl || getCachedLumiAudio(cacheKey);

      if (cachedUrl) {
        await playCachedAudioUrl(cachedUrl, prepared, langCode, queueIfBlocked, mySeq, onDone);
        return;
      }

      setIsSpeaking(true);

      try {
        const audioDataUrl = await fetchLumiAudioDataUrl(prepared.slice(0, 650));

        if (mySeq !== ttsRequestSeqRef.current) return;

        if (!audioDataUrl) {
          speakBrowserFallback(prepared, langCode, queueIfBlocked, onDone);
          return;
        }

        await playCachedAudioUrl(audioDataUrl, prepared, langCode, queueIfBlocked, mySeq, onDone);
      } catch {
        if (mySeq !== ttsRequestSeqRef.current) return;
        speakBrowserFallback(prepared, langCode, queueIfBlocked, onDone);
      }
    },
    [playCachedAudioUrl, speakBrowserFallback, stopSpeaking]
  );

  // Automatic warm Urdu welcome + LearNova features intro immediately after login/entering workspace
  useEffect(() => {
    if (!canRenderBuddy || !user?.uid) {
      if (!user?.uid) {
        welcomedUserIdRef.current = null;
        visitedRoutesSpokenRef.current.clear();
        voiceSessionActiveRef.current = false;
      }
      return;
    }

    if (welcomedUserIdRef.current === user.uid) return;

    const currentUid = user.uid;
    const loginTimer = window.setTimeout(() => {
      welcomedUserIdRef.current = currentUid;
      loginDoneAtRef.current = Date.now();
      lastInteractionAtRef.current = Date.now();
      visitedRoutesSpokenRef.current.add(location.pathname);
      hasToldInteractionJokeRef.current = false;
      const loginMsg = buildLoginUrduGreeting();
      initialGreetingRef.current = loginMsg;
      setMessages([{ id: `welcome_${currentUid}`, role: 'assistant', text: loginMsg }]);
      setCornerBubbleText(loginMsg);
      setShowCornerBubble(true);
      setRobotMood('happy');
      if (autoSpeak) {
        void speakText(loginMsg, 'ur', true);
      }
    }, 60);

    return () => window.clearTimeout(loginTimer);
  }, [autoSpeak, canRenderBuddy, displayName, location.pathname, speakText, user?.uid]);

  const tellInteractiveJoke = useCallback(
    (preferCornerBubble = false) => {
      unlockAudio();
      lastInteractionAtRef.current = Date.now();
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

  // Flush queued auto-greeting voice instantaneously on any page interaction (zero re-fetch!)
  useEffect(() => {
    const handleFirstInteraction = () => {
      const pending = pendingAutoSpeakRef.current;
      if (pending && autoSpeak) {
        pendingAutoSpeakRef.current = null;
        setWaitingAudioGesture(false);
        unlockAudio();
        void speakText(pending.text, pending.lang, false, pending.onDone, pending.audioDataUrl);
      }
    };
    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true });
    window.addEventListener('touchstart', handleFirstInteraction, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);
    };
  }, [autoSpeak, speakText, unlockAudio]);

  // Proactive automatic route check-in: when student enters a new tool or lab, Lumi greets & helps automatically
  useEffect(() => {
    if (!canRenderBuddy || !autoInteract || !welcomedUserIdRef.current) return;
    if (visitedRoutesSpokenRef.current.has(location.pathname)) return;

    const timer = window.setTimeout(() => {
      if (Date.now() - loginDoneAtRef.current < 8500) return;
      if (isBusyRef.current || isSpeaking || listening || isOpen) return;

      const proactiveText = buildRouteProactiveMessage(location.pathname, buddyLang, displayName);
      if (!proactiveText) return;

      visitedRoutesSpokenRef.current.add(location.pathname);
      lastInteractionAtRef.current = Date.now();
      setRobotMood('encouraging');
      setMessages((prev) => [
        ...prev.slice(-14),
        { id: `auto_route_${Date.now()}`, role: 'assistant', text: proactiveText },
      ]);
      setCornerBubbleText(proactiveText);
      setShowCornerBubble(true);
      if (autoSpeak) {
        void speakText(proactiveText, buddyLang, true);
      }
    }, 2400);

    return () => window.clearTimeout(timer);
  }, [
    autoInteract,
    autoSpeak,
    buddyLang,
    canRenderBuddy,
    displayName,
    isOpen,
    isSpeaking,
    listening,
    location.pathname,
    speakText,
  ]);

  // Proactive periodic companion check-in while studying quietly
  useEffect(() => {
    if (!canRenderBuddy || !autoInteract) return;
    const interval = window.setInterval(() => {
      if (isBusyRef.current || isSpeaking || listening || inputText.trim().length > 0) return;
      if (idleCheckCountRef.current >= 4) return;
      if (Date.now() - lastInteractionAtRef.current < 52000) return;

      const pool = PROACTIVE_IDLE_NOTES[buddyLang] || PROACTIVE_IDLE_NOTES.en;
      const line = pool[idleCheckCountRef.current % pool.length];
      idleCheckCountRef.current += 1;
      lastInteractionAtRef.current = Date.now();

      setRobotMood('happy');
      setMessages((prev) => [
        ...prev.slice(-14),
        { id: `auto_idle_${Date.now()}`, role: 'assistant', text: line },
      ]);
      if (!isOpen) {
        setCornerBubbleText(line);
        setShowCornerBubble(true);
      }
      if (autoSpeak) {
        void speakText(line, buddyLang, true);
      }
    }, 15000);

    return () => window.clearInterval(interval);
  }, [autoInteract, autoSpeak, buddyLang, canRenderBuddy, inputText, isOpen, isSpeaking, listening, speakText]);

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

        const afterReplyVoice = () => {
          if (
            voiceSessionActiveRef.current &&
            handsFreeVoice &&
            isOpen &&
            !isBusyRef.current &&
            startWavVoiceRef.current
          ) {
            window.setTimeout(() => {
              if (voiceSessionActiveRef.current && handsFreeVoice && isOpen && !isBusyRef.current) {
                void startWavVoiceRef.current?.();
              }
            }, 260);
          }
        };

        lastInteractionAtRef.current = Date.now();
        if (autoSpeak) {
          void speakText(res.reply, buddyLang, false, afterReplyVoice);
        } else {
          afterReplyVoice();
        }
      } catch (err: any) {
        voiceSessionActiveRef.current = false;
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
      handsFreeVoice,
      isOpen,
      location.pathname,
      speakText,
    ]
  );

  // Periodic camera expression check-in every 16s when Camera + Auto-Check are active
  useEffect(() => {
    if (!cameraOn || !autoVision || !canRenderBuddy) return;
    const timer = setInterval(() => {
      if (!isBusyRef.current && !isSpeaking && !listening) {
        void askLumi('', true);
      }
    }, 16000);
    return () => clearInterval(timer);
  }, [askLumi, autoVision, cameraOn, canRenderBuddy, isSpeaking, listening]);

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

  const startWavVoiceRef = useRef<(() => Promise<void>) | null>(null);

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

      // Voice Activity Detection: auto-stop & send after user speaks & pauses 1.8s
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
        if (rms > 0.022) {
          hasDetectedSpeech = true;
          silenceStartAt = null;
        } else if (hasDetectedSpeech) {
          if (!silenceStartAt) silenceStartAt = now;
          if (now - silenceStartAt > 1000 && now - startedAt > 850) {
            stopWavAndSend();
          }
        } else if (now - startedAt > 8000) {
          voiceSessionActiveRef.current = false;
          stopMicCleanup();
          setStatusError(
            buddyLang === 'ur'
              ? 'آواز سنائی نہیں دی — مائیک دبا کر صاف بولیں یا میسج لکھیں۔'
              : 'No voice detected — tap the mic and speak closer, or type below.'
          );
        }
      }, 120);
    } catch {
      voiceSessionActiveRef.current = false;
      stopMicCleanup();
      setStatusError('Microphone permission was denied. Enable mic access or type your message below.');
    }
  }, [buddyLang, stopMicCleanup, stopWavAndSend]);

  useEffect(() => {
    startWavVoiceRef.current = startWavVoiceRecorder;
  }, [startWavVoiceRecorder]);

  const toggleMic = () => {
    unlockAudio();
    lastInteractionAtRef.current = Date.now();
    setStatusError(null);

    if (listening) {
      voiceSessionActiveRef.current = false;
      stopWavAndSend();
      return;
    }

    stopSpeaking();
    voiceSessionActiveRef.current = true;
    void startWavVoiceRecorder();
  };

  const handleLanguageChange = (nextLang: AppLanguage) => {
    unlockAudio();
    lastInteractionAtRef.current = Date.now();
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
    lastInteractionAtRef.current = Date.now();
    voiceSessionActiveRef.current = false;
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

  if (!canRenderBuddy) return null;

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
              <span className="text-[11px] font-medium text-muted-foreground truncate">
                {isSpeaking
                  ? buddyLang === 'ur'
                    ? 'لومی خودکار بول رہا ہے...'
                    : 'Lumi is speaking...'
                  : waitingAudioGesture
                    ? buddyLang === 'ur'
                      ? 'آواز سننے کے لیے کہیں بھی کلک کریں'
                      : 'Tap anywhere to enable voice'
                    : buddyLang === 'ur'
                      ? 'خودکار گفتگو فعال'
                      : 'Auto voice active'}
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => tellInteractiveJoke(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap cursor-pointer"
                >
                  <Laugh size={12} />
                  <span>{buddyLang === 'ur' ? 'لطیفہ' : 'Joke'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockAudio();
                    setShowCornerBubble(false);
                    setIsOpen(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground hover:text-primary transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{buddyLang === 'ur' ? 'بات کریں' : 'Chat'}</span>
                  <ChevronRight size={12} />
                </button>
              </div>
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
            className="pointer-events-auto w-[392px] max-w-[calc(100vw-1.5rem)] bg-card border border-border rounded-3xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header (Boxless pulsing Alpha Mini Lumi) */}
            <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => tellInteractiveJoke(false)}
                  title={buddyLang === 'ur' ? 'نیا لطیفہ سننے کے لیے لومی پر کلک کریں' : 'Tap Lumi for a joke'}
                  aria-label="Tap Lumi for a joke"
                  className="relative w-[74px] h-[74px] bg-transparent border-0 p-0 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-full"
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
                  <span className="relative">
                    <RobotAvatar
                      mood={robotMood}
                      expression={expression}
                      isSpeaking={isSpeaking}
                      isListening={listening}
                      isThinking={isThinking}
                      isBlinking={isBlinking}
                      cameraActive={cameraOn}
                      size={72}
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
                          ? 'خودکار بول رہا ہے...'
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
                  onClick={() => setAutoInteract((v) => !v)}
                  title={autoInteract ? 'Pause automatic check-ins' : 'Enable automatic check-ins'}
                  className={cn(
                    'px-2 py-1.5 rounded-lg text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer',
                    autoInteract
                      ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                      : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  {autoInteract ? 'Auto On' : 'Auto Off'}
                </button>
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
                    'p-2 rounded-xl transition-colors cursor-pointer',
                    autoSpeak
                      ? 'text-primary bg-primary/10 hover:bg-primary/20'
                      : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  {autoSpeak ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    voiceSessionActiveRef.current = false;
                    setIsOpen(false);
                  }}
                  title="Minimize Lumi"
                  aria-label="Minimize Lumi"
                  className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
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
                      'flex-1 py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer',
                      buddyLang === opt.code
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setHandsFreeVoice((v) => !v)}
                title="When active, Lumi listens automatically after finishing a voice reply"
                className={cn(
                  'px-2.5 py-1.5 rounded-lg text-[10.5px] font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  handsFreeVoice
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-border text-muted-foreground hover:text-foreground'
                )}
              >
                {handsFreeVoice ? 'Live Loop' : 'Manual Mic'}
              </button>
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
                    {msg.role === 'assistant' && msg.suggestedRoute && (
                      <div className="mt-1.5 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => navigate(msg.suggestedRoute!)}
                          className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-primary hover:underline cursor-pointer"
                        >
                          <span>Open tool</span>
                          <ChevronRight size={12} />
                        </button>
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

      {/* Floating Eye-Catching Boxless Alpha Mini Lumi Robot */}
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
            lastInteractionAtRef.current = Date.now();
            setShowCornerBubble(false);
            const willOpen = !isOpen;
            if (!willOpen) {
              voiceSessionActiveRef.current = false;
            }
            setIsOpen(willOpen);
            if (willOpen && !hasToldInteractionJokeRef.current) {
              tellInteractiveJoke(false);
            }
          }}
          whileHover={{ scale: 1.07, y: -3 }}
          whileTap={{ scale: 0.94 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          aria-label={isOpen ? 'Close Lumi Study Buddy' : 'Open Lumi Study Buddy'}
          title="Lumi — Friendly Urdu / Sindhi / English AI Companion"
          className="relative w-[108px] h-[108px] sm:w-[116px] sm:h-[116px] bg-transparent border-0 p-0 rounded-full flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <RobotAvatar
            mood={robotMood}
            expression={expression}
            isSpeaking={isSpeaking}
            isListening={listening}
            isThinking={isThinking}
            isBlinking={isBlinking}
            cameraActive={cameraOn}
            size={106}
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
