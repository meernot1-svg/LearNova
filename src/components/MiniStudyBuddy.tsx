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
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { type AppLanguage, useLanguage } from '../hooks/useLanguage';
import { aiService, type BuddyCoachResult } from '../services/ai';
import {
  LUMI_IDLE_NUDGE_URDU_TEXT,
  LUMI_WELCOME_URDU_TEXT,
  fetchLumiAudioEntry,
  getCachedLumiAudio,
  getCachedLumiAudioEntry,
  pickLockedLumiBrowserVoice,
  preloadLumiWelcomeVoice,
  prewarmLumiPhraseQueue,
  sanitizeLumiSpeechText,
  type LumiAudioEntry,
} from '../lib/lumiVoiceCache';
import { useGlobalTtsVolume } from '../lib/ttsVolume';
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
  'السلام علیکم یار! میں لومی ہوں، تمہارا پکا اسٹڈی دوست۔ جس فیچر میں جاؤ گے میں فوراً اس کا پورا تعارف کراؤں گا — بتاؤ آج کس ٹاپک سے شروع کریں یا پہلے ایک مزے کا لطیفہ سنیں؟',
  'خوش آمدید یار! میں لومی ہوں۔ ایک مست لطیفہ سنو: سر نے پوچھا نیوٹن کے سر پر سیب گرا تو اس نے کشش ثقل نکالی، تمہارے سر پر گرتا تو؟ میں بولا سر ہم تو دھو کر کھا جاتے! چلو اب ہنستے مسکراتے پڑھائی شروع کرتے ہیں۔',
];

const URDU_INTERACTIVE_JOKES = [
  'یار ایک لڑکا امتحان میں پیپر دیکھ کر ہنسنے لگا اور بولا: سر سوال تو سارے آتے ہیں، بس ان کے جواب یاد نہیں آ رہے! ہاہاہا! کوئی بات نہیں یار، ہم مل کر ریوائز کر لیتے ہیں۔',
  'سائنس والے سر نے پوچھا: بتاؤ آکسیجن کی دریافت سے پہلے لوگ سانس کیسے لیتے تھے؟ لڑکا بولا: سر بس اپنے حساب سے، بغیر نام جانے! ہاہاہا!',
  'ریاضی کے سوال نے کہا: مجھے حل کر! میں بولا: بھائی پہلے اپنے مسئلے خود سیٹ کر لو، ہر سوال میں ایکس کو ڈھونڈتے رہتے ہو! ہاہاہا!',
  'سر بولے: بجلی چمکنے کی آواز بعد میں کیوں آتی ہے؟ دوست بولا: سر پہلے فلیش چلتا ہے اور بادل کی تصویر کھنچتی ہے، تالی بعد میں بجتی ہے! ہاہاہا!',
  'امی بولیں: بیٹا موبائل رکھو اور کتاب کھولو! میں بولا: امی لرن نووا پر سائنس لیب چلا رہا ہوں، یہ اصلی سمارٹ پڑھائی ہے! چلو یار ٹاپ کرتے ہیں۔',
];

const ENGLISH_INTERACTIVE_JOKES = [
  'Yo buddy! Why did the student eat his homework? Because the teacher told him it was a piece of cake!',
  'Hey bro, why do atoms never tell the truth? Because they literally make up everything!',
  'Dude, why was the math book looking so stressed out? Because it had way too many problems!',
];

const SINDHI_INTERACTIVE_JOKES = [
  'يار، هڪ شاگرد کان استاد پڇيو: ٻڌاءِ زمين گول آهي يا چوڪور؟ شاگرد چيو: سائين پيپر سولو هجي ته گول، ڏکيو هجي ته چوڪور! هاهاها!',
  'حساب جي استاد پڇيو: ٻه ۽ ٻه ڪيترا ٿيندا؟ شاگرد وراڻيو: سائين، موڊ سٺو هجي ته چار، پريشاني هجي ته پنج! هاهاها!',
];

function sanitizeForSpeech(text: string, langCode: AppLanguage): string {
  return sanitizeLumiSpeechText(text, langCode);
}

function createPlayableAudioSrc(audioDataUrl: string): { src: string; isBlob: boolean } {
  if (typeof window === 'undefined' || !audioDataUrl.startsWith('data:')) {
    return { src: audioDataUrl, isBlob: false };
  }
  try {
    const commaIdx = audioDataUrl.indexOf(',');
    if (commaIdx === -1) return { src: audioDataUrl, isBlob: false };
    const header = audioDataUrl.slice(5, commaIdx);
    const base64Body = audioDataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/^([^;]+)/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'audio/wav';
    const binary = window.atob(base64Body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType });
    return { src: URL.createObjectURL(blob), isBlob: true };
  } catch {
    return { src: audioDataUrl, isBlob: false };
  }
}

function buildLoginUrduGreeting(): string {
  return LUMI_WELCOME_URDU_TEXT;
}

function buildGreeting(langCode: AppLanguage, name?: string): string {
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  if (langCode === 'ur') {
    const base = URDU_WELCOME_JOKES[Math.floor(Math.random() * URDU_WELCOME_JOKES.length)];
    return firstName ? `${firstName} یار، ${base}` : base;
  }
  if (langCode === 'sd') {
    return firstName
      ? `سلام ${firstName} يار! مان لومي آهيان، تنهنجو پڪو اسٽڊي دوست. جنهن به فيچر ۾ ويندين، مان توکي ان جو تعارف ڪرائيندس — اچ ته شروعات ڪريون!`
      : 'سلام يار! مان لومي آهيان، تنهنجو پڪو اسٽڊي دوست. هر فيچر ۾ توسان گڏ هلندس ۽ رهنمائي ڪندس!';
  }
  if (langCode === 'ur-latn') {
    return firstName
      ? `Salam ${firstName} yaar! Main Lumi hoon, tera bestie. Jis bhi feature mein jaoge main turant uska intro dunga — mic daba ya chat kar!`
      : 'Salam yaar! Main Lumi hoon, tera study buddy. Har feature ka intro sath dunga — mic daba ya mast joke sun!';
  }
  return firstName
    ? `Hey ${firstName}! I am Lumi, your study bestie. Wherever you go in LearNova, I will introduce that tool and guide you step by step!`
    : 'Hey buddy! I am Lumi, your study bestie. Explore any tool and I will introduce how it works right away!';
}

function buildRouteProactiveMessage(pathname: string, langCode: AppLanguage, name?: string): string | null {
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  const friendUr = firstName ? `${firstName} یار` : 'یار';
  const friendSd = firstName ? `${firstName} يار` : 'يار';
  const friendEn = firstName || 'buddy';

  const routeMap: Array<{
    match: (p: string) => boolean;
    ur: string;
    en: string;
    sd: string;
    roman: string;
  }> = [
    {
      match: (p) => p.startsWith('/mcqs'),
      ur: `${friendUr}، یہ ہمارا ایم سی کیوز جنریٹر ہے! یہاں اپنے نوٹس پیسٹ کرو یا پی ڈی ایف اور تصویر اپلوڈ کرو، یہ فوراً پریکٹس کوئز یا ٹائمر والا امتحان بنا دے گا اور غلطیوں کی وجہ بھی بتائے گا!`,
      en: `Welcome to the MCQs Generator Studio, ${friendEn}! Paste notes or upload a PDF or image to auto-generate practice quizzes or timed exams, use smart hints, and diagnose mistakes.`,
      sd: `${friendSd}، هي اسان جو سوالن ۽ ٽيسٽن وارو اسٽوڊيو آهي! هتي پنهنجا نوٽس يا ڪتاب جو فوٽو وجهي فوري مشق ۽ امتحان تيار ڪري سگهين ٿو!`,
      roman: `${friendEn}, yeh hamara MCQs Generator Studio hai! Yahan notes paste karke ya PDF/image upload karke turant practice quiz ya timed exam bana sakte ho, hints le sakte ho aur galtiyon ka reason dekh sakte ho!`,
    },
    {
      match: (p) => p.startsWith('/learn-hub'),
      ur: `${friendUr}، یہ لرن لیب ہب ہے، یعنی تمہارا اسمارٹ اسٹڈی سینٹر! یہاں تم اپنی تیاری کا لیول دیکھ سکتے ہو، غلط فہمیاں دور کر سکتے ہو، دیسی سائنس کے تجربے اور آف لائن اسٹڈی پیک استعمال کر سکتے ہو!`,
      en: `Welcome to LearnLab Intelligence Hub, ${friendEn}! Track your AI Learning Twin mastery, catch hidden misconceptions, try local everyday science, and save offline study packs.`,
      sd: `${friendSd}، هي تنهنجو ذهين پڙهائي سينٽر آهي! هتي پنهنجي تياري جو ليول چڪاسي، غلط فهميون دور ڪري، ۽ گهر جا سائنسي تجربا سکي سگهين ٿو!`,
      roman: `${friendEn}, yeh LearnLab Intelligence Hub hai! Yahan AI Learning Twin mastery, Misconception Detector, Local Science Explorer aur Offline Study Packs sab milte hain!`,
    },
    {
      match: (p) => p.startsWith('/ai-chat'),
      ur: `${friendUr}، یہ چیٹ بوٹ لومی کی پوری کلاس ہے! یہاں کسی بھی کتاب کا مشکل سوال، فارمولا یا کانسیپٹ لکھ کر یا بول کر پوچھو اور اردو، سندھی یا انگریزی میں آسان جواب پاؤ!`,
      en: `You are inside Chatbot Lumi Tutor, ${friendEn}! Ask any tricky concept, formula, or syllabus question in Urdu, Sindhi, or English for instant guided explanations.`,
      sd: `${friendSd}، هي لومي جو پورو ڪلاس روم آهي! هتي ڪنهن به مضمون جو ڏکيو سوال يا فارمولو پڇ، مان سولي سنڌي ۾ سمجهائيندس!`,
      roman: `${friendEn}, yeh Chatbot Lumi full-screen tutor hai! Kisi bhi subject ka mushkil sawal ya formula pooch aur aasan step-by-step jawab pao!`,
    },
    {
      match: (p) => p.startsWith('/explainer'),
      ur: `${friendUr}، یہ ہوم ورک اور اسٹیپ سالور ہے! یہاں کوئی بھی مشکل سوال لکھو یا کتاب کی تصویر ڈالو، یہ تمہیں بالکل آسان قدم بہ قدم طریقہ سمجھائے گا!`,
      en: `This is the Homework & Step Solver, ${friendEn}! Type any problem or drop a question photo to get a clean step-by-step solution you can actually understand.`,
      sd: `${friendSd}، هي هوم ورڪ مددگار آهي! ڪو به ڏکيو سوال لک يا فوٽو موڪل، هي توکي قدم به قدم سولو حل سمجهائيندو!`,
      roman: `${friendEn}, yeh Homework & Step Solver hai! Koi bhi mushkil sawal type karo ya photo upload karo, bilkul aasan step-by-step hal mil jayega!`,
    },
    {
      match: (p) => p.startsWith('/handwritten-grader'),
      ur: `${friendUr}، یہ ہینڈ رٹن پیپر گریڈر ہے! اپنے ہاتھ سے لکھے جواب کی تصویر اپلوڈ کرو، یہ فوراً بورڈ امتحان کے حساب سے نمبر دے گا اور بتائے گا کہ کہاں بہتری کرنی ہے!`,
      en: `Welcome to the Handwritten Paper Grader, ${friendEn}! Upload a photo of your handwritten answer sheet for instant board-style rubric marks and line-by-line fixes.`,
      sd: `${friendSd}، هتي پنهنجي هٿ سان لکيل جواب جو فوٽو موڪل! هي فوري بورڊ امتحان وانگر نمبر ۽ غلطين جي اصلاح ٻڌائيندو!`,
      roman: `${friendEn}, yeh Handwritten Paper Grader hai! Apne haath se likhe paper ki photo daalo aur turant board-style marks aur line-by-line fixes pao!`,
    },
    {
      match: (p) => p.startsWith('/viva-examiner'),
      ur: `${friendUr}، یہ اے آئی زبانی وائیوا امتحان ہے! یہاں مائیک آن کر کے اصل زبانی امتحان دو — پروفیسر تمہاری آواز سن کر اگلا سوال پوچھے گا اور اعتماد کے ساتھ نمبر بھی دے گا!`,
      en: `Welcome to the AI Viva Voice Examiner, ${friendEn}! Practice real spoken oral exams where the examiner listens to your voice, asks follow-ups, and scores your confidence.`,
      sd: `${friendSd}، هي زباني امتحان وارو روم آهي! مائيڪ آن ڪري زباني امتحان ڏي، هي تنهنجو آواز ٻڌي فوري نمبر ۽ رهنمائي ڏيندو!`,
      roman: `${friendEn}, yeh AI Viva Voice Examiner hai! Mic on karke real oral viva do — AI tumhari awaaz sun kar follow-up sawal aur marks dega!`,
    },
    {
      match: (p) => p.startsWith('/quiz-battle'),
      ur: `${friendUr}، یہ لائیو مقابلہ ارینا ہے! یہاں تم اپنے دوستوں کے ساتھ روم بنا کر ایم سی کیوز، امتحان یا انٹرویو موڈ میں مقابلہ کر کے جیت سکتے ہو!`,
      en: `This is the Multi-Student Compete Arena, ${friendEn}! Create or join a live room and challenge friends in MCQ Sprint, Exam, or Interview showdown modes.`,
      sd: `${friendSd}، هي دوستن سان لائيو مقابلي وارو روم آهي! هتي گڏجي سوالن ۽ امتحان جو مزيدار مقابلو ڪري سگهين ٿو!`,
      roman: `${friendEn}, yeh Multi-Student Compete Arena hai! Doston ke saath live room bana kar MCQs, Exam ya Interview mode mein challenge karo!`,
    },
    {
      match: (p) => p.startsWith('/mock-exam'),
      ur: `${friendUr}، یہ بورڈ امتحان سمیلیٹر ہے! یہاں اصل بورڈ پیپر کی طرح ٹائمر کے ساتھ ایم سی کیوز، مختصر اور تفصیلی سوالات حل کرو اور فوراً پورا رزلٹ دیکھو!`,
      en: `Welcome to the Board Exam Simulator, ${friendEn}! Attempt full timed board-style papers with Objective, Short, and Long sections plus instant detailed grading.`,
      sd: `${friendSd}، هي اصل بورڊ امتحان وارو روم آهي! هتي وقت مقرر ڪري سڄو پيپر حل ڪر ۽ فوري نتيجو ڏس!`,
      roman: `${friendEn}, yeh Board Exam Simulator hai! Real board paper ki tarah timed Objective, Short aur Long sections solve karke turant result dekho!`,
    },
    {
      match: (p) => p.startsWith('/mind-map'),
      ur: `${friendUr}، یہ مائنڈ میپ اور لائیو ماڈل اسٹوڈیو ہے! یہاں کوئی بھی چیز لکھو جیسے ہوائی جہاز کیسے اڑتا ہے یا دل کیسے کام کرتا ہے، اور سامنے چلتا ہوا ماڈل دیکھو!`,
      en: `Welcome to Visual Mind-Map Studio, ${friendEn}! Type any concept—like how an airplane flies or how the heart pumps—and explore an interactive diagram and live simulation.`,
      sd: `${friendSd}، هي تصويري نقشا ۽ هلندڙ سائنسي ماڊل ٺاهڻ جو اسٽوڊيو آهي! ڪو به موضوع لک، جهڙوڪ هوائي جهاز ڪيئن اڏامي ٿو، ۽ سامهون لائيو ماڊل ڏس!`,
      roman: `${friendEn}, yeh Visual Mind-Map Studio hai! Kuch bhi likho jaise airplane kaise urta hai aur saamne interactive mind map aur live simulation dekho!`,
    },
    {
      match: (p) => p.startsWith('/sindhi-voice-explainer'),
      ur: `${friendUr}، یہ سندھی وائس ایکسپلینر ہے! یہاں کوئی بھی ٹاپک لکھو اور میٹھی قدرتی سندھی آواز میں آسان مثالوں کے ساتھ پورا سبق سنو!`,
      en: `Welcome to the Sindhi Voice Explainer, ${friendEn}! Enter any topic to hear clear, natural Sindhi audio explanations with relatable everyday examples.`,
      sd: `${friendSd}، هي تنهنجو خاص سنڌي آواز استاد آهي! ڪو به موضوع لک ۽ مٺي قدرتي سنڌي آواز ۾ سولين مثالن سان پورو سبق ٻڌ!`,
      roman: `${friendEn}, yeh Sindhi Voice Explainer hai! Koi bhi topic daalo aur pyari natural Sindhi awaaz mein examples ke saath samjho!`,
    },
    {
      match: (p) => p.startsWith('/subject/biology'),
      ur: `${friendUr}، یہ بائیولوجی تھری ڈی لیب ہے! یہاں انسانی اعضاء اور خلیے تھری ڈی میں گھما کر دیکھو، تجربے کرو اور فارمولا اسٹوڈیو استعمال کرو!`,
      en: `Welcome to Biolab Atlas & Wet Lab, ${friendEn}! Spin 3D cells and human organs, dissect interactive layers, and run virtual biology experiments.`,
      sd: `${friendSd}، هي بائيو لاجي جي ليبارٽري آهي! هتي انساني عضوا ۽ سيل گھمائي ڏس ۽ سائنسي تجربا ڪر!`,
      roman: `${friendEn}, yeh Biology 3D Atlas & Wet Lab hai! 3D human organs aur cells ghooma kar dekho aur live biology experiments chalao!`,
    },
    {
      match: (p) => p.startsWith('/subject/physics'),
      ur: `${friendUr}، یہ فزکس ورچوئل لیب اور فارمولا اسٹوڈیو ہے! یہاں پینڈولم، روشنی اور قوت کے سلائیڈرز چلا کر لائیو تجربے دیکھو اور فارمولے حل کرو!`,
      en: `Welcome to Physics Virtual Lab & Formula Studio, ${friendEn}! Adjust sliders for motion, optics, pendulum, and waves to see live physics simulations and derivations.`,
      sd: `${friendSd}، هي فزڪس جي ليبارٽري آهي! هتي بٽڻ هلائي پينڊولم، روشني ۽ طاقت جا لائيو تجربا ڪري ڏس!`,
      roman: `${friendEn}, yeh Physics Virtual Lab & Formula Studio hai! Sliders chala kar pendulum, optics aur forces ke live simulations dekho aur formulas solve karo!`,
    },
    {
      match: (p) => p.startsWith('/subject/chemistry'),
      ur: `${friendUr}، یہ کیمسٹری ورچوئل لیب ہے! یہاں بیکر، ٹائٹریشن، پی ایچ ٹیسٹ اور کیمیائی تجربے بالکل محفوظ طریقے سے اسکرین پر کر کے دیکھو!`,
      en: `Welcome to Chemistry Virtual Lab & Formula Studio, ${friendEn}! Mix reagents, run safe titrations and pH tests, and explore reactions interactively.`,
      sd: `${friendSd}، هي ڪيمسٽري جي ليبارٽري آهي! هتي محلول ملائي، رنگن جي تبديلي ۽ ڪيميائي تجربا محفوظ طريقي سان اسڪرين تي ڪري ڏس!`,
      roman: `${friendEn}, yeh Chemistry Virtual Lab hai! Yahan safe virtual titrations, pH tests aur chemical reactions screen par karke dekho!`,
    },
    {
      match: (p) => p.startsWith('/subject/math'),
      ur: `${friendUr}، یہ ریاضی اور گراف لیب ہے! یہاں مساواتوں کے لائیو گراف بناؤ، جیومیٹری اینگلز چیک کرو اور فارمولا اسٹوڈیو میں سوال حل کرو!`,
      en: `Welcome to the Math Studio & Formula Lab, ${friendEn}! Plot live graphs, test geometry angles, and step through equations visually.`,
      sd: `${friendSd}، هي رياضي جو اسٽوڊيو آهي! هتي لائيو گراف ٺاهي، جاميٽري ۽ حساب جا سوال سولائي سان حل ڪر!`,
      roman: `${friendEn}, yeh Math Studio & Formula Lab hai! Yahan live graphs plot karo, geometry dekho aur formulas aasani se solve karo!`,
    },
    {
      match: (p) => p.startsWith('/subject/computer'),
      ur: `${friendUr}، یہ کمپیوٹر سائنس لیب ہے! یہاں تم لاجک گیٹس جوڑ کر، بائنری سگنلز ٹیسٹ کر کے اور کوڈ اسٹیپ بائی اسٹیپ چلا کر سیکھ سکتے ہو!`,
      en: `Welcome to the Computer Science Lab, ${friendEn}! Wire up interactive logic gates, flip binary inputs, and trace algorithms live.`,
      sd: `${friendSd}، هي ڪمپيوٽر سائنس جي ليبارٽري آهي! هتي لاجڪ گيٽس جوڙي پروگرامنگ ۽ سرڪٽ عملي طور سکي سگهين ٿو!`,
      roman: `${friendEn}, yeh Computer Science Lab hai! Yahan logic gates jor kar binary signals test karo aur algorithms live samjho!`,
    },
    {
      match: (p) => p.startsWith('/subject/electrical'),
      ur: `${friendUr}، یہ الیکٹریکل انجینئرنگ لیب ہے! یہاں وولٹیج اور کرنٹ بدل کر لائیو سرکٹ میٹر اور اوہم کا قانون تجربے سے دیکھو!`,
      en: `Welcome to the Electrical Engineering Lab, ${friendEn}! Tune voltage, resistance, and circuit components to watch live meter readings and Ohm's law in action.`,
      sd: `${friendSd}، هي بجلي ۽ سرڪٽ جي ليبارٽري آهي! هتي وولٽيج ۽ مزاحمت بدلائي لائيو ميٽر جي ريڊنگ ڏس!`,
      roman: `${friendEn}, yeh Electrical Engineering Lab hai! Voltage aur resistance badal kar live circuit meters aur Ohm's law check karo!`,
    },
    {
      match: (p) => p.startsWith('/subject/'),
      ur: `${friendUr}، یہ انٹرایکٹو سبجیکٹ لیب اور فارمولا اسٹوڈیو ہے! یہاں سلائیڈرز چلا کر لائیو تجربے کرو اور نیچے فارمولا اسٹوڈیو سے کانسیپٹس پکے کرو!`,
      en: `Welcome to the Interactive Subject Lab & Formula Studio, ${friendEn}! Run live experiments with the sliders and master key formulas.`,
      sd: `${friendSd}، هي مضمون جي لائيو ليبارٽري آهي! هتي بٽڻ هلائي تجربا ڪر ۽ پنهنجو سبق پڪو ڪر!`,
      roman: `${friendEn}, yeh Interactive Subject Lab & Formula Studio hai! Sliders chala kar live experiments try karo aur formulas pukka karo!`,
    },
    {
      match: (p) => p.startsWith('/dashboard'),
      ur: `${friendUr}، یہ تمہارا اسٹوڈنٽ ڈیش بورڈ اور اسٹڈی پلانر ہے! یہاں تم اپنے پوائنٹس، روزانہ اسٹریکس، اسٹڈی ٹائم ٹیبل، غلطیوں کا ریکارڈ اور ٹیچر کے نوٹس دیکھ سکتے ہو!`,
      en: `Welcome back to your Student Dashboard, ${friendEn}! Check your XP, study streak, Study Planner schedule, Mistake Vault, and mentor-shared materials here.`,
      sd: `${friendSd}، هي تنهنجو پنهنجو ڊيش بورڊ آهي! هتي پنهنجا پوائنٽس، روزانو پڙهائي رڪارڊ، ٽائيم ٽيبل ۽ استادن جا نوٽس ڏسي سگهين ٿو!`,
      roman: `${friendEn}, yeh tumhara Student Dashboard hai! Yahan XP, daily streak, Study Planner, Mistake Vault aur mentor ke shared notes sab milte hain!`,
    },
  ];

  const found = routeMap.find((entry) => entry.match(pathname));
  if (!found) return null;
  if (langCode === 'ur') return found.ur;
  if (langCode === 'sd') return found.sd;
  if (langCode === 'ur-latn') return found.roman;
  return found.en;
}

const INACTIVITY_TIMEOUT_MS = 35_000;
const PROACTIVE_CHECKIN_INTERVAL_MS = 40_000;
const ROUTE_INTRO_COOLDOWN_MS = 45_000;

const IDLE_STUDY_NUDGE_DISPLAY: Record<'ur' | 'sd' | 'en' | 'ur-latn', string[]> = {
  ur: [
    'اوئے! وہ پڑھائی کرو جلدی! سکرین چھوڑ کر کہاں چلے گئے یار؟',
    'ارے دوست! کافی دیر سے کلک نہیں ہوا — وہ پڑھائی کرو جلدی!',
    'ہیلو یار! کتاب اور لیب انتظار کر رہے ہیں، وہ پڑھائی کرو جلدی!',
  ],
  sd: [
    'اڙي يار! جلدي پڙهائي ڪر! اسڪرين ڇڏي ڪيڏانهن هليو وئين؟',
    'او يار! ڪافي دير ٿي وئي — جلدي پڙهائي تي ڌيان ڏي!',
  ],
  en: [
    'Oye! Wo padhai karu jaldi! You have been quiet for a bit — let us get back to studying!',
    'Hey buddy! No activity for a while — wo padhai karu jaldi, let us crush the next topic!',
  ],
  'ur-latn': [
    'Oye yaar! Wo padhai karu jaldi! Screen par kaafi der se koi click nahi hua!',
    'Arre dost! Kahan ghaib ho? Wo padhai karu jaldi — chalo agla topic dekhein!',
  ],
};

const IDLE_STUDY_NUDGE_SPEECH: Record<'ur' | 'sd' | 'en' | 'ur-latn', string[]> = {
  ur: [
    LUMI_IDLE_NUDGE_URDU_TEXT,
    'ارے دوست! وہ پڑھائی کرو جلدی!',
    'اوئے یار! کہاں غائب ہو؟ وہ پڑھائی کرو جلدی!',
  ],
  sd: [
    'اڙي يار! جلدي پڙهائي ڪر!',
    'او يار! جلدي پڙهائي شروع ڪر!',
  ],
  en: [
    'اوئے! وہ پڑھائی کرو جلدی!',
    'Oye buddy! Wo padhai karu jaldi!',
  ],
  'ur-latn': [
    LUMI_IDLE_NUDGE_URDU_TEXT,
    'اوئے یار! وہ پڑھائی کرو جلدی!',
  ],
};

const ACTIVE_STUDY_CHECKINS: Record<'ur' | 'sd' | 'en' | 'ur-latn', string[]> = {
  ur: [
    'شاباش یار! بہت زبردست پڑھائی چل رہی ہے — کوئی بھی چیز مشکل لگے تو فوراً مجھ سے پوچھ لو!',
    'ارے دوست! جو ابھی پڑھا ہے اس کا ایک فوری کوئز یا وائیوا ٹرائی کریں؟ پکا یاد ہو جائے گا!',
    'کمال جا رہے ہو یار! بس تھوڑا سا فوکس اور پھر پورا چیپٹر تمہارے ہاتھ میں!',
    'یار بتاؤ، کیا اس ٹاپک کی کوئی مزے دار دیسی مثال سناؤں یا اگلے سوال پر چلیں؟',
  ],
  sd: [
    'شاباش يار! زبردست پڙهائي پئي هلي — ڪٿي به مونجهارو ٿئي ته فوري مون کان پڇ!',
    'اڙي دوست! جيڪو پڙهيو اٿئي ان جو هڪ ننڍو ٽيسٽ ڪري ڏسون؟ پڪو ياد ٿي ويندو!',
    'تمام سٺو يار! بس ٿورو وڌيڪ ڌيان ۽ پورو سبق تنهنجي مٺيءَ ۾ هوندو!',
  ],
  en: [
    'Awesome pace buddy! Want me to quiz you on what you just studied so it locks into memory?',
    'You are doing great! Tap my mic anytime if a formula or concept feels tricky!',
    'Quick reminder bestie: five focused minutes beat an hour of distracted reading — keep rolling!',
  ],
  'ur-latn': [
    'Shabash yaar! Zabardast parhai chal rahi hai — kuch bhi mushkil lage to turant mic daba kar pooch!',
    'Arre dost! Jo abhi parha hai uska ek quick quiz try karein? Bilkul pakka yaad ho jayega!',
    'Kamaal ja rahe ho yaar! Bas thoda focus aur, poora chapter tumhara!',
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
  const { language: appLanguage } = useLanguage();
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

  // Sync Lumi's language whenever the user actively changes the global Header/Settings language
  const prevAppLangRef = useRef<AppLanguage>(appLanguage);
  useEffect(() => {
    if (prevAppLangRef.current !== appLanguage) {
      prevAppLangRef.current = appLanguage;
      setBuddyLang(appLanguage);
      routeLastSpokenAtRef.current.clear();
      try {
        localStorage.setItem(BUDDY_LANG_STORAGE_KEY, appLanguage);
      } catch {}
    }
  }, [appLanguage]);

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
  const [ttsVolume, setTtsVolume] = useGlobalTtsVolume();
  const [showBuddySettings, setShowBuddySettings] = useState(false);
  const [handsFreeVoice, setHandsFreeVoice] = useState(true);
  const [autoInteract, setAutoInteract] = useState(true);
  const [waitingAudioGesture, setWaitingAudioGesture] = useState(false);
  const [showCornerBubble, setShowCornerBubble] = useState(false);
  const [cornerBubbleText, setCornerBubbleText] = useState('');
  const [introPhase, setIntroPhase] = useState<'hidden' | 'center' | 'flying' | 'corner'>('hidden');
  const [flyTarget, setFlyTarget] = useState<{ x: number; y: number }>({ x: 420, y: 280 });
  const [isIdleNudging, setIsIdleNudging] = useState(false);
  const welcomedUserIdRef = useRef<string | null>(null);
  const introSafetyTimerRef = useRef<number | null>(null);
  const welcomeSpeechDoneTimerRef = useRef<number | null>(null);
  const flyFinishTimerRef = useRef<number | null>(null);
  const cornerBubbleTimerRef = useRef<number | null>(null);
  const inactivityTimerRef = useRef<number | null>(null);
  const proactiveCheckInTimerRef = useRef<number | null>(null);
  const idleWiggleTimerRef = useRef<number | null>(null);
  const cornerArrivedAtRef = useRef(0);
  const lastLumiSpokeAtRef = useRef(0);
  const routeLastSpokenAtRef = useRef<Map<string, number>>(new Map());
  const lastInteractionAtRef = useRef(Date.now());
  const idleCheckCountRef = useRef(0);
  const proactiveCheckInIndexRef = useRef(0);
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
  const playbackAudioCtxRef = useRef<AudioContext | null>(null);
  const playbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackGainRef = useRef<GainNode | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const activeUtterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const cachedVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const ttsRequestSeqRef = useRef(0);
  const pendingAutoSpeakRef = useRef<{
    text: string;
    lang: AppLanguage;
    audioDataUrl?: string;
    provider?: string;
    onDone?: () => void;
  } | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const isBusyRef = useRef(false);

  // Live state mirrors so timers never reset or tear down on unrelated UI renders
  const canRenderBuddyRef = useRef(canRenderBuddy);
  const introPhaseRef = useRef(introPhase);
  const isOpenRef = useRef(isOpen);
  const isSpeakingRef = useRef(isSpeaking);
  const listeningRef = useRef(listening);
  const inputTextRef = useRef(inputText);
  const buddyLangRef = useRef(buddyLang);
  const autoSpeakRef = useRef(autoSpeak);
  const ttsVolumeRef = useRef(ttsVolume);
  const autoInteractRef = useRef(autoInteract);
  const displayNameRef = useRef(displayName);
  const pathnameRef = useRef(location.pathname);

  canRenderBuddyRef.current = canRenderBuddy;
  introPhaseRef.current = introPhase;
  isOpenRef.current = isOpen;
  isSpeakingRef.current = isSpeaking;
  listeningRef.current = listening;
  inputTextRef.current = inputText;
  buddyLangRef.current = buddyLang;
  autoSpeakRef.current = autoSpeak;
  ttsVolumeRef.current = ttsVolume;
  autoInteractRef.current = autoInteract;
  displayNameRef.current = displayName;
  pathnameRef.current = location.pathname;

  // Live-update active audio playback volume when user drags the global TTS volume slider
  useEffect(() => {
    const effectiveVol = autoSpeak ? ttsVolume : 0;
    if (audioElRef.current) {
      try {
        audioElRef.current.volume = effectiveVol;
      } catch {}
    }
    if (playbackGainRef.current && playbackAudioCtxRef.current) {
      try {
        playbackGainRef.current.gain.setTargetAtTime(
          effectiveVol,
          playbackAudioCtxRef.current.currentTime,
          0.02
        );
      } catch {}
    }
  }, [autoSpeak, ttsVolume]);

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
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!playbackAudioCtxRef.current) {
          playbackAudioCtxRef.current = new AudioCtx();
        }
        if (playbackAudioCtxRef.current.state === 'suspended') {
          void playbackAudioCtxRef.current.resume().catch(() => {});
        }
      }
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
    pendingAutoSpeakRef.current = null;
    setWaitingAudioGesture(false);
    if (playbackSourceRef.current) {
      const prevSrc = playbackSourceRef.current;
      playbackSourceRef.current = null;
      try {
        prevSrc.onended = null;
        prevSrc.stop();
        prevSrc.disconnect();
      } catch {}
    }
    if (audioElRef.current) {
      const prev = audioElRef.current;
      audioElRef.current = null;
      try {
        prev.onended = null;
        prev.onerror = null;
        prev.pause();
        prev.currentTime = 0;
      } catch {}
    }
    if (activeAudioUrlRef.current) {
      const prevUrl = activeAudioUrlRef.current;
      activeAudioUrlRef.current = null;
      if (prevUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {}
      }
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
    (
      text: string,
      langCode: AppLanguage,
      queueIfBlocked = false,
      onDone?: () => void,
      onAudioStart?: () => void
    ) => {
      let startNotified = false;
      const notifyAudioStart = () => {
        if (startNotified) return;
        startNotified = true;
        onAudioStart?.();
      };

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        notifyAudioStart();
        setIsSpeaking(false);
        onDone?.();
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
          utter.rate = langCode === 'sd' ? 1.14 : 1.16;
          utter.pitch = 1.22;
          utter.volume = autoSpeakRef.current ? ttsVolumeRef.current : 0;

          const startFallbackTimer = window.setTimeout(() => {
            notifyAudioStart();
          }, 220);

          utter.onstart = () => {
            window.clearTimeout(startFallbackTimer);
            setIsSpeaking(true);
            setWaitingAudioGesture(false);
            notifyAudioStart();
          };
          utter.onend = () => {
            window.clearTimeout(startFallbackTimer);
            notifyAudioStart();
            activeUtterRef.current = null;
            setIsSpeaking(false);
            setWaitingAudioGesture(false);
            onDone?.();
          };
          utter.onerror = (ev: any) => {
            window.clearTimeout(startFallbackTimer);
            activeUtterRef.current = null;
            if (queueIfBlocked && (ev?.error === 'not-allowed' || ev?.error === 'interrupted')) {
              pendingAutoSpeakRef.current = { text, lang: langCode, onDone };
              setWaitingAudioGesture(true);
              setIsSpeaking(false);
              notifyAudioStart();
              return;
            }
            notifyAudioStart();
            setIsSpeaking(false);
            onDone?.();
          };

          window.speechSynthesis.speak(utter);
        } catch {
          notifyAudioStart();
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
      onDone?: () => void,
      onAudioStart?: () => void,
      provider?: string
    ) => {
      if (requestSeq !== ttsRequestSeqRef.current) return;

      if (playbackSourceRef.current) {
        const prevSrc = playbackSourceRef.current;
        playbackSourceRef.current = null;
        try {
          prevSrc.onended = null;
          prevSrc.stop();
          prevSrc.disconnect();
        } catch {}
      }
      if (audioElRef.current) {
        const old = audioElRef.current;
        audioElRef.current = null;
        try {
          old.onended = null;
          old.onerror = null;
          old.pause();
        } catch {}
      }
      if (activeAudioUrlRef.current) {
        const oldUrl = activeAudioUrlRef.current;
        activeAudioUrlRef.current = null;
        if (oldUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(oldUrl);
          } catch {}
        }
      }

      const isEdge = typeof provider === 'string' && provider.startsWith('edge-tts-');
      const playbackRate = isEdge
        ? 1.04
        : provider === 'google-translate-tts'
          ? 1.24
          : langCode === 'sd'
            ? 1.18
            : 1.22;
      const effectiveVol = autoSpeakRef.current ? ttsVolumeRef.current : 0;

      // Primary path: play via unlocked Web AudioContext (immune to async fetch gesture-expiry NotAllowedError)
      try {
        const ctx = playbackAudioCtxRef.current;
        if (ctx && ctx.state === 'suspended') {
          await Promise.race([
            ctx.resume().catch(() => {}),
            new Promise<void>((resolve) => window.setTimeout(resolve, 80)),
          ]);
        }
        if (requestSeq !== ttsRequestSeqRef.current) return;
        if (ctx && ctx.state === 'running' && audioDataUrl.startsWith('data:')) {
          const commaIdx = audioDataUrl.indexOf(',');
          if (commaIdx !== -1) {
            const binary = window.atob(audioDataUrl.slice(commaIdx + 1));
            const buf = new ArrayBuffer(binary.length);
            const view = new Uint8Array(buf);
            for (let i = 0; i < binary.length; i++) {
              view[i] = binary.charCodeAt(i);
            }
            const decoded = await ctx.decodeAudioData(buf);
            if (requestSeq !== ttsRequestSeqRef.current) return;

            const gainNode = playbackGainRef.current || ctx.createGain();
            if (!playbackGainRef.current) {
              gainNode.connect(ctx.destination);
              playbackGainRef.current = gainNode;
            }
            gainNode.gain.setValueAtTime(effectiveVol, ctx.currentTime);

            const source = ctx.createBufferSource();
            source.buffer = decoded;
            source.playbackRate.value = playbackRate;
            source.connect(gainNode);
            playbackSourceRef.current = source;

            source.onended = () => {
              if (playbackSourceRef.current === source) {
                playbackSourceRef.current = null;
              }
              try {
                source.disconnect();
              } catch {}
              lastLumiSpokeAtRef.current = Date.now();
              if (requestSeq !== ttsRequestSeqRef.current) return;
              setIsSpeaking(false);
              setWaitingAudioGesture(false);
              onDone?.();
            };

            source.start(0);
            lastLumiSpokeAtRef.current = Date.now();
            setIsSpeaking(true);
            pendingAutoSpeakRef.current = null;
            setWaitingAudioGesture(false);
            onAudioStart?.();
            return;
          }
        }
      } catch {
        // Fall through to HTMLAudioElement if WebAudio decode/start unavailable
      }

      if (requestSeq !== ttsRequestSeqRef.current) return;

      const { src: playableUrl, isBlob } = createPlayableAudioSrc(audioDataUrl);
      const audio = new Audio(playableUrl);
      audio.preload = 'auto';
      audio.playbackRate = playbackRate;
      audio.volume = effectiveVol;
      audioElRef.current = audio;
      if (isBlob) {
        activeAudioUrlRef.current = playableUrl;
      }

      const cleanupCurrentAudio = () => {
        if (audioElRef.current === audio) {
          audioElRef.current = null;
        }
        try {
          audio.onended = null;
          audio.onerror = null;
        } catch {}
        if (isBlob) {
          if (activeAudioUrlRef.current === playableUrl) {
            activeAudioUrlRef.current = null;
          }
          try {
            URL.revokeObjectURL(playableUrl);
          } catch {}
        }
      };

      audio.onended = () => {
        cleanupCurrentAudio();
        lastLumiSpokeAtRef.current = Date.now();
        if (requestSeq !== ttsRequestSeqRef.current) return;
        setIsSpeaking(false);
        setWaitingAudioGesture(false);
        onDone?.();
      };
      audio.onerror = () => {
        cleanupCurrentAudio();
        if (requestSeq !== ttsRequestSeqRef.current) return;
        speakBrowserFallback(preparedText, langCode, queueIfBlocked, onDone, onAudioStart);
      };

      try {
        await audio.play();
        if (requestSeq !== ttsRequestSeqRef.current) {
          cleanupCurrentAudio();
          audio.pause();
          return;
        }
        lastLumiSpokeAtRef.current = Date.now();
        setIsSpeaking(true);
        pendingAutoSpeakRef.current = null;
        setWaitingAudioGesture(false);
        onAudioStart?.();
      } catch (err: any) {
        cleanupCurrentAudio();
        try {
          audio.pause();
        } catch {}
        if (requestSeq !== ttsRequestSeqRef.current) return;
        const isNotAllowed = String(err?.name || '') === 'NotAllowedError';
        if (queueIfBlocked && isNotAllowed) {
          setIsSpeaking(false);
          pendingAutoSpeakRef.current = {
            text: preparedText,
            lang: langCode,
            audioDataUrl,
            provider,
            onDone,
          };
          setWaitingAudioGesture(true);
          onAudioStart?.();
        } else {
          speakBrowserFallback(preparedText, langCode, queueIfBlocked, onDone, onAudioStart);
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
      preloadedAudio?: string | LumiAudioEntry,
      onAudioStart?: () => void
    ) => {
      const prepared = sanitizeForSpeech(text.trim(), langCode);
      if (!prepared) {
        onAudioStart?.();
        onDone?.();
        return;
      }
      stopSpeaking();
      const mySeq = ttsRequestSeqRef.current;
      const cacheKey = prepared.slice(0, 650);
      const preloadedEntry: LumiAudioEntry | undefined =
        typeof preloadedAudio === 'string'
          ? { dataUrl: preloadedAudio, provider: getCachedLumiAudioEntry(cacheKey)?.provider }
          : preloadedAudio;
      const cachedEntry = preloadedEntry || getCachedLumiAudioEntry(cacheKey);

      if (cachedEntry?.dataUrl) {
        await playCachedAudioUrl(
          cachedEntry.dataUrl,
          prepared,
          langCode,
          queueIfBlocked,
          mySeq,
          onDone,
          onAudioStart,
          cachedEntry.provider
        );
        return;
      }

      try {
        const audioEntry = await fetchLumiAudioEntry(prepared.slice(0, 650), langCode);

        if (mySeq !== ttsRequestSeqRef.current) return;

        if (!audioEntry?.dataUrl) {
          speakBrowserFallback(prepared, langCode, queueIfBlocked, onDone, onAudioStart);
          return;
        }

        await playCachedAudioUrl(
          audioEntry.dataUrl,
          prepared,
          langCode,
          queueIfBlocked,
          mySeq,
          onDone,
          onAudioStart,
          audioEntry.provider
        );
      } catch {
        if (mySeq !== ttsRequestSeqRef.current) return;
        speakBrowserFallback(prepared, langCode, queueIfBlocked, onDone, onAudioStart);
      }
    },
    [playCachedAudioUrl, speakBrowserFallback, stopSpeaking]
  );

  const speakTextRef = useRef(speakText);
  speakTextRef.current = speakText;

  const hideCornerBubble = useCallback(() => {
    if (cornerBubbleTimerRef.current) {
      window.clearTimeout(cornerBubbleTimerRef.current);
      cornerBubbleTimerRef.current = null;
    }
    setShowCornerBubble(false);
  }, []);

  const showTimedCornerBubble = useCallback((text: string, autoHideMs = 11500) => {
    if (cornerBubbleTimerRef.current) {
      window.clearTimeout(cornerBubbleTimerRef.current);
      cornerBubbleTimerRef.current = null;
    }
    setCornerBubbleText(text);
    setShowCornerBubble(true);

    const armHide = (ms: number) => {
      cornerBubbleTimerRef.current = window.setTimeout(() => {
        if (isSpeakingRef.current) {
          armHide(1600);
          return;
        }
        cornerBubbleTimerRef.current = null;
        setShowCornerBubble(false);
      }, ms);
    };
    armHide(autoHideMs);
  }, []);

  const scheduleProactiveCheckIn = useCallback(() => {
    if (proactiveCheckInTimerRef.current) {
      window.clearTimeout(proactiveCheckInTimerRef.current);
      proactiveCheckInTimerRef.current = null;
    }
    if (
      !canRenderBuddyRef.current ||
      !autoInteractRef.current ||
      introPhaseRef.current !== 'corner' ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    ) {
      return;
    }

    const sinceSpoke = lastLumiSpokeAtRef.current > 0 ? Date.now() - lastLumiSpokeAtRef.current : 0;
    const delayMs = Math.max(4000, PROACTIVE_CHECKIN_INTERVAL_MS - sinceSpoke);

    proactiveCheckInTimerRef.current = window.setTimeout(() => {
      proactiveCheckInTimerRef.current = null;
      if (
        !canRenderBuddyRef.current ||
        !autoInteractRef.current ||
        introPhaseRef.current !== 'corner' ||
        (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      ) {
        return;
      }

      if (
        isBusyRef.current ||
        isSpeakingRef.current ||
        listeningRef.current ||
        isOpenRef.current ||
        inputTextRef.current.trim().length > 0 ||
        Date.now() - lastLumiSpokeAtRef.current < PROACTIVE_CHECKIN_INTERVAL_MS - 300
      ) {
        proactiveCheckInTimerRef.current = window.setTimeout(() => {
          scheduleProactiveCheckIn();
        }, 4500);
        return;
      }

      const langNow = buddyLangRef.current;
      const checkInPool = ACTIVE_STUDY_CHECKINS[langNow] || ACTIVE_STUDY_CHECKINS.en;
      const jokePool =
        langNow === 'sd'
          ? SINDHI_INTERACTIVE_JOKES
          : langNow === 'en'
            ? ENGLISH_INTERACTIVE_JOKES
            : URDU_INTERACTIVE_JOKES;

      const idx = proactiveCheckInIndexRef.current;
      proactiveCheckInIndexRef.current += 1;
      const useJoke = idx % 3 === 2;
      const displayLine = useJoke
        ? jokePool[Math.floor(idx / 3) % jokePool.length]
        : checkInPool[idx % checkInPool.length];
      const speechLang: AppLanguage = langNow === 'ur-latn' ? 'ur' : langNow;
      const speechLine =
        langNow === 'ur-latn' && useJoke
          ? URDU_INTERACTIVE_JOKES[Math.floor(idx / 3) % URDU_INTERACTIVE_JOKES.length]
          : langNow === 'ur-latn'
            ? ACTIVE_STUDY_CHECKINS.ur[idx % ACTIVE_STUDY_CHECKINS.ur.length]
            : displayLine;

      lastLumiSpokeAtRef.current = Date.now();

      const revealCheckIn = () => {
        if (!canRenderBuddyRef.current || introPhaseRef.current !== 'corner') return;
        setRobotMood('encouraging');
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: `auto_checkin_${Date.now()}`, role: 'assistant', text: displayLine },
        ]);
        showTimedCornerBubble(displayLine, 10500);
      };

      if (autoSpeakRef.current) {
        void speakTextRef.current(
          speechLine,
          speechLang,
          true,
          () => {
            scheduleProactiveCheckIn();
          },
          undefined,
          revealCheckIn
        );
      } else {
        revealCheckIn();
        scheduleProactiveCheckIn();
      }
    }, delayMs);
  }, [showTimedCornerBubble]);

  const scheduleInactivityCheck = useCallback(() => {
    if (inactivityTimerRef.current) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    if (
      !canRenderBuddyRef.current ||
      !autoInteractRef.current ||
      introPhaseRef.current !== 'corner' ||
      idleCheckCountRef.current >= 5 ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    ) {
      return;
    }

    const elapsed = Date.now() - lastInteractionAtRef.current;
    const delayMs = Math.max(250, INACTIVITY_TIMEOUT_MS - elapsed);

    inactivityTimerRef.current = window.setTimeout(() => {
      inactivityTimerRef.current = null;
      if (
        !canRenderBuddyRef.current ||
        !autoInteractRef.current ||
        introPhaseRef.current !== 'corner' ||
        idleCheckCountRef.current >= 5 ||
        (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      ) {
        return;
      }

      if (
        isBusyRef.current ||
        isSpeakingRef.current ||
        listeningRef.current ||
        inputTextRef.current.trim().length > 0
      ) {
        inactivityTimerRef.current = window.setTimeout(() => {
          scheduleInactivityCheck();
        }, 1500);
        return;
      }

      const actualElapsed = Date.now() - lastInteractionAtRef.current;
      if (actualElapsed < INACTIVITY_TIMEOUT_MS - 150) {
        scheduleInactivityCheck();
        return;
      }

      const langNow = buddyLangRef.current;
      const displayPool = IDLE_STUDY_NUDGE_DISPLAY[langNow] || IDLE_STUDY_NUDGE_DISPLAY.en;
      const speechPool = IDLE_STUDY_NUDGE_SPEECH[langNow] || IDLE_STUDY_NUDGE_SPEECH.ur;
      const idx = idleCheckCountRef.current;
      const displayLine = displayPool[idx % displayPool.length];
      const speechLine = speechPool[idx % speechPool.length];

      idleCheckCountRef.current += 1;
      lastInteractionAtRef.current = Date.now();
      lastLumiSpokeAtRef.current = Date.now();

      const revealIdleNudge = () => {
        if (!canRenderBuddyRef.current || introPhaseRef.current !== 'corner') return;
        setRobotMood('encouraging');
        setIsIdleNudging(true);
        if (idleWiggleTimerRef.current) {
          window.clearTimeout(idleWiggleTimerRef.current);
        }
        idleWiggleTimerRef.current = window.setTimeout(() => {
          idleWiggleTimerRef.current = null;
          setIsIdleNudging(false);
        }, 3200);

        setMessages((prev) => [
          ...prev.slice(-14),
          { id: `auto_idle_${Date.now()}`, role: 'assistant', text: displayLine },
        ]);
        showTimedCornerBubble(displayLine, 9500);
      };

      if (autoSpeakRef.current) {
        const speechLang: AppLanguage = langNow === 'sd' ? 'sd' : 'ur';
        void speakTextRef.current(
          speechLine,
          speechLang,
          true,
          () => {
            scheduleInactivityCheck();
            scheduleProactiveCheckIn();
          },
          undefined,
          revealIdleNudge
        );
      } else {
        revealIdleNudge();
        scheduleInactivityCheck();
        scheduleProactiveCheckIn();
      }
    }, delayMs);
  }, [scheduleProactiveCheckIn, showTimedCornerBubble]);

  const triggerFlyToCorner = useCallback(() => {
    if (introSafetyTimerRef.current) {
      window.clearTimeout(introSafetyTimerRef.current);
      introSafetyTimerRef.current = null;
    }
    if (welcomeSpeechDoneTimerRef.current) {
      window.clearTimeout(welcomeSpeechDoneTimerRef.current);
      welcomeSpeechDoneTimerRef.current = null;
    }
    const sanitizedWelcome = sanitizeLumiSpeechText(LUMI_WELCOME_URDU_TEXT, 'ur');
    if (
      pendingAutoSpeakRef.current &&
      (pendingAutoSpeakRef.current.text === LUMI_WELCOME_URDU_TEXT ||
        pendingAutoSpeakRef.current.text === sanitizedWelcome)
    ) {
      pendingAutoSpeakRef.current = null;
      setWaitingAudioGesture(false);
    }

    setIntroPhase((prev) => {
      if (prev !== 'center') return prev;
      if (typeof window !== 'undefined') {
        const isLarge = window.innerWidth >= 1024;
        const rightOffset = isLarge ? 24 : 16;
        const bottomOffset = isLarge ? 24 : 96;
        const halfBtn = isLarge ? 58 : 54;
        const targetX = Math.max(110, window.innerWidth / 2 - rightOffset - halfBtn);
        const targetY = Math.max(90, window.innerHeight / 2 - bottomOffset - halfBtn);
        setFlyTarget({ x: targetX, y: targetY });
      }
      if (flyFinishTimerRef.current) {
        window.clearTimeout(flyFinishTimerRef.current);
      }
      flyFinishTimerRef.current = window.setTimeout(() => {
        flyFinishTimerRef.current = null;
        setIntroPhase('corner');
        const now = Date.now();
        cornerArrivedAtRef.current = now;
        lastInteractionAtRef.current = now;
        lastLumiSpokeAtRef.current = now;
        idleCheckCountRef.current = 0;
        showTimedCornerBubble(
          'لو یار، میں نیچے کونے میں آ گیا ہوں! جس فیچر میں جاؤ گے میں فوراً اس کا تعارف کراؤں گا!',
          7500
        );
        scheduleInactivityCheck();
        scheduleProactiveCheckIn();
      }, 810);
      return 'flying';
    });
  }, [scheduleInactivityCheck, scheduleProactiveCheckIn, showTimedCornerBubble]);

  const waitingAudioGestureRef = useRef(waitingAudioGesture);
  waitingAudioGestureRef.current = waitingAudioGesture;

  const armIntroSafetyCheck = useCallback(
    (startedAt: number, initialDelayMs: number) => {
      if (introSafetyTimerRef.current) {
        window.clearTimeout(introSafetyTimerRef.current);
        introSafetyTimerRef.current = null;
      }
      introSafetyTimerRef.current = window.setTimeout(() => {
        introSafetyTimerRef.current = null;
        if (introPhaseRef.current !== 'center') return;

        const totalElapsed = Date.now() - startedAt;
        // Keep Lumi centered as long as he is still speaking ("...اب میں کونے میں جا رہا ہوں!")
        if ((isSpeakingRef.current || waitingAudioGestureRef.current) && totalElapsed < 28000) {
          armIntroSafetyCheck(startedAt, 1200);
          return;
        }
        triggerFlyToCorner();
      }, initialDelayMs);
    },
    [triggerFlyToCorner]
  );

  useEffect(() => {
    return () => {
      if (introSafetyTimerRef.current) window.clearTimeout(introSafetyTimerRef.current);
      if (welcomeSpeechDoneTimerRef.current) window.clearTimeout(welcomeSpeechDoneTimerRef.current);
      if (flyFinishTimerRef.current) window.clearTimeout(flyFinishTimerRef.current);
      if (cornerBubbleTimerRef.current) window.clearTimeout(cornerBubbleTimerRef.current);
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      if (proactiveCheckInTimerRef.current) window.clearTimeout(proactiveCheckInTimerRef.current);
      if (idleWiggleTimerRef.current) window.clearTimeout(idleWiggleTimerRef.current);
    };
  }, []);

  // Pre-warm welcome + nudges when Lumi mounts
  useEffect(() => {
    void preloadLumiWelcomeVoice();
  }, []);

  // Pre-warm common route intro audio clips once Lumi is docked so route navigation speaks with zero delay
  useEffect(() => {
    if (!canRenderBuddy || introPhase !== 'corner' || !autoSpeak) return;
    const speechLang: AppLanguage = buddyLang === 'ur-latn' ? 'ur' : buddyLang;
    const speechStudentName =
      (speechLang === 'ur' || speechLang === 'sd') && /[A-Za-z]/.test(displayName)
        ? ''
        : displayName;
    const routesToWarm = [
      '/mcqs',
      '/explainer',
      '/learn-hub',
      '/sindhi-voice-explainer',
      '/subject/physics',
      '/subject/chemistry',
      '/subject/biology',
      '/mock-exam',
      '/mind-map',
      '/dashboard',
    ];
    const items: Array<{ text: string; lang: string }> = [];
    for (const r of routesToWarm) {
      const msg = buildRouteProactiveMessage(r, speechLang, speechStudentName);
      if (msg) {
        items.push({ text: sanitizeForSpeech(msg, speechLang), lang: speechLang });
      }
    }
    const timer = window.setTimeout(() => {
      void prewarmLumiPhraseQueue(items, 1);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [autoSpeak, buddyLang, canRenderBuddy, displayName, introPhase]);

  // Center-stage Urdu intro ("...اب میں کونے میں جا رہا ہوں!") synced directly with voice playback
  useEffect(() => {
    if (!canRenderBuddy || !user?.uid) {
      if (!user?.uid) {
        welcomedUserIdRef.current = null;
        cornerArrivedAtRef.current = 0;
        routeLastSpokenAtRef.current.clear();
        voiceSessionActiveRef.current = false;
        setIntroPhase('hidden');
        hideCornerBubble();
      }
      return;
    }

    if (welcomedUserIdRef.current === user.uid) return;

    const currentUid = user.uid;
    let cancelled = false;

    const launchWelcome = async () => {
      const loginMsg = buildLoginUrduGreeting();
      const speakWelcome = autoSpeakRef.current;

      let preloadedWelcomeUrl: string | undefined;
      if (speakWelcome) {
        const sanitizedWelcome = sanitizeLumiSpeechText(loginMsg, 'ur');
        const cached = getCachedLumiAudio(sanitizedWelcome);
        if (cached) {
          preloadedWelcomeUrl = cached;
        } else {
          const warmed = await Promise.race<string | null>([
            preloadLumiWelcomeVoice(),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1800)),
          ]);
          if (warmed) preloadedWelcomeUrl = warmed;
        }
      }

      if (cancelled) return;

      welcomedUserIdRef.current = currentUid;
      lastInteractionAtRef.current = Date.now();
      lastLumiSpokeAtRef.current = Date.now();
      idleCheckCountRef.current = 0;
      routeLastSpokenAtRef.current.set(
        pathnameRef.current,
        Date.now() - (ROUTE_INTRO_COOLDOWN_MS - 20000)
      );
      hasToldInteractionJokeRef.current = false;

      initialGreetingRef.current = loginMsg;
      setMessages([{ id: `welcome_${currentUid}`, role: 'assistant', text: loginMsg }]);
      hideCornerBubble();
      setRobotMood('happy');

      const revealCenterAndFly = () => {
        if (cancelled) return;
        setIntroPhase('center');
        const introStartedAt = Date.now();
        armIntroSafetyCheck(introStartedAt, speakWelcome ? 15000 : 5000);
      };

      if (speakWelcome) {
        if (preloadedWelcomeUrl) {
          revealCenterAndFly();
        }
        void speakTextRef.current(
          loginMsg,
          'ur',
          true,
          () => {
            if (welcomeSpeechDoneTimerRef.current) {
              window.clearTimeout(welcomeSpeechDoneTimerRef.current);
            }
            // Fly right after Lumi finishes saying "اب میں کونے میں جا رہا ہوں!"
            welcomeSpeechDoneTimerRef.current = window.setTimeout(() => {
              welcomeSpeechDoneTimerRef.current = null;
              triggerFlyToCorner();
            }, 160);
          },
          preloadedWelcomeUrl,
          preloadedWelcomeUrl ? undefined : revealCenterAndFly
        );
      } else {
        revealCenterAndFly();
      }
    };

    const loginTimer = window.setTimeout(() => {
      void launchWelcome();
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(loginTimer);
    };
  }, [armIntroSafetyCheck, canRenderBuddy, hideCornerBubble, triggerFlyToCorner, user?.uid]);

  // If browser autoplay blocks intro voice, wait patiently for tap (8.5s) and cancel auto-skip immediately if user clicks to play
  useEffect(() => {
    if (introPhase !== 'center' || !waitingAudioGesture) return;
    if (introSafetyTimerRef.current) {
      window.clearTimeout(introSafetyTimerRef.current);
    }
    introSafetyTimerRef.current = window.setTimeout(() => {
      introSafetyTimerRef.current = null;
      if (introPhaseRef.current === 'center' && waitingAudioGestureRef.current) {
        triggerFlyToCorner();
      }
    }, 8500);

    return () => {
      if (introSafetyTimerRef.current) {
        window.clearTimeout(introSafetyTimerRef.current);
        introSafetyTimerRef.current = null;
      }
    };
  }, [introPhase, triggerFlyToCorner, waitingAudioGesture]);

  const tellInteractiveJoke = useCallback(
    (preferCornerBubble = false) => {
      unlockAudio();
      lastInteractionAtRef.current = Date.now();
      idleCheckCountRef.current = 0;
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

      const revealJoke = () => {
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
          showTimedCornerBubble(jokeText, 9000);
        }
      };

      if (autoSpeak) {
        void speakText(
          jokeText,
          buddyLang === 'ur-latn' ? 'ur' : buddyLang,
          false,
          () => scheduleInactivityCheck(),
          undefined,
          revealJoke
        );
      } else {
        revealJoke();
        scheduleInactivityCheck();
      }
    },
    [autoSpeak, buddyLang, isOpen, scheduleInactivityCheck, showTimedCornerBubble, speakText, unlockAudio]
  );

  // Track real screen interaction (clicks, keys, scrolls) without letting tiny cursor hovers cancel idle check-ins
  useEffect(() => {
    if (!canRenderBuddy) return;

    const markUserActive = () => {
      lastInteractionAtRef.current = Date.now();
      idleCheckCountRef.current = 0;
      scheduleInactivityCheck();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        lastInteractionAtRef.current = Date.now();
        lastLumiSpokeAtRef.current = Math.max(lastLumiSpokeAtRef.current, Date.now() - 25000);
        idleCheckCountRef.current = 0;
        scheduleInactivityCheck();
        scheduleProactiveCheckIn();
      } else {
        if (inactivityTimerRef.current) {
          window.clearTimeout(inactivityTimerRef.current);
          inactivityTimerRef.current = null;
        }
        if (proactiveCheckInTimerRef.current) {
          window.clearTimeout(proactiveCheckInTimerRef.current);
          proactiveCheckInTimerRef.current = null;
        }
      }
    };

    const handleFirstInteraction = (e: Event) => {
      markUserActive();
      unlockAudio();
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest('[data-lumi-skip-intro]')) {
        return;
      }
      const pending = pendingAutoSpeakRef.current;
      if (pending && autoSpeakRef.current) {
        const sanitizedWelcome = sanitizeLumiSpeechText(LUMI_WELCOME_URDU_TEXT, 'ur');
        const isWelcomeAudio =
          pending.text === LUMI_WELCOME_URDU_TEXT || pending.text === sanitizedWelcome;
        if (isWelcomeAudio && introPhaseRef.current !== 'center') {
          pendingAutoSpeakRef.current = null;
          setWaitingAudioGesture(false);
          return;
        }
        pendingAutoSpeakRef.current = null;
        setWaitingAudioGesture(false);
        if (isWelcomeAudio && introPhaseRef.current === 'center') {
          armIntroSafetyCheck(Date.now(), 16000);
        }
        void speakTextRef.current(
          pending.text,
          pending.lang,
          false,
          pending.onDone,
          pending.audioDataUrl ? { dataUrl: pending.audioDataUrl, provider: pending.provider } : undefined
        );
      }
    };

    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true, capture: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true, capture: true });
    window.addEventListener('touchstart', handleFirstInteraction, { passive: true, capture: true });
    window.addEventListener('wheel', markUserActive, { passive: true, capture: true });
    window.addEventListener('scroll', markUserActive, { passive: true, capture: true });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction, { capture: true });
      window.removeEventListener('keydown', handleFirstInteraction, { capture: true });
      window.removeEventListener('touchstart', handleFirstInteraction, { capture: true });
      window.removeEventListener('wheel', markUserActive, { capture: true });
      window.removeEventListener('scroll', markUserActive, { capture: true });
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [armIntroSafetyCheck, canRenderBuddy, scheduleInactivityCheck, scheduleProactiveCheckIn, unlockAudio]);

  // Proactive feature-by-feature intro: whenever student opens any feature/tool, Lumi's bubble & voice arrive together
  useEffect(() => {
    if (!canRenderBuddy || introPhase !== 'corner' || !welcomedUserIdRef.current) return;
    const currentPath = location.pathname;
    const lastSpokenAt = routeLastSpokenAtRef.current.get(currentPath) || 0;
    if (Date.now() - lastSpokenAt < ROUTE_INTRO_COOLDOWN_MS) return;

    let retryTimer: number | null = null;
    let cancelled = false;
    const sinceDocked = cornerArrivedAtRef.current > 0 ? Date.now() - cornerArrivedAtRef.current : 2000;
    const initialWaitMs = sinceDocked < 900 ? 900 - sinceDocked + 100 : 120;

    const triggerRouteFeatureIntro = () => {
      if (cancelled || pathnameRef.current !== currentPath || introPhaseRef.current !== 'corner') return;
      if (!autoInteractRef.current) return;
      const now = Date.now();
      if (now - (routeLastSpokenAtRef.current.get(currentPath) || 0) < ROUTE_INTRO_COOLDOWN_MS) return;

      if (isBusyRef.current || listeningRef.current || isOpenRef.current) {
        retryTimer = window.setTimeout(triggerRouteFeatureIntro, 900);
        return;
      }

      const displayLang = buddyLangRef.current;
      const speechLang: AppLanguage = displayLang === 'ur-latn' ? 'ur' : displayLang;
      const proactiveText = buildRouteProactiveMessage(
        currentPath,
        displayLang,
        displayNameRef.current
      );
      if (!proactiveText) return;

      const speechStudentName =
        (speechLang === 'ur' || speechLang === 'sd') && /[A-Za-z]/.test(displayNameRef.current)
          ? ''
          : displayNameRef.current;
      const spokenText =
        displayLang === 'ur-latn'
          ? buildRouteProactiveMessage(currentPath, 'ur', speechStudentName) || proactiveText
          : speechStudentName === displayNameRef.current
            ? proactiveText
            : buildRouteProactiveMessage(currentPath, speechLang, speechStudentName) || proactiveText;

      const revealRouteIntro = () => {
        if (cancelled || pathnameRef.current !== currentPath || introPhaseRef.current !== 'corner') return;
        const ts = Date.now();
        routeLastSpokenAtRef.current.set(currentPath, ts);
        lastInteractionAtRef.current = ts;
        lastLumiSpokeAtRef.current = ts;
        idleCheckCountRef.current = 0;
        setRobotMood('encouraging');
        setMessages((prev) => [
          ...prev.slice(-14),
          { id: `auto_route_${ts}`, role: 'assistant', text: proactiveText },
        ]);
        showTimedCornerBubble(proactiveText, 12500);
      };

      if (autoSpeakRef.current) {
        void speakTextRef.current(
          spokenText,
          speechLang,
          true,
          () => {
            scheduleInactivityCheck();
            scheduleProactiveCheckIn();
          },
          undefined,
          revealRouteIntro
        );
      } else {
        revealRouteIntro();
        scheduleInactivityCheck();
        scheduleProactiveCheckIn();
      }
    };

    const timer = window.setTimeout(triggerRouteFeatureIntro, initialWaitMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [
    buddyLang,
    canRenderBuddy,
    introPhase,
    location.pathname,
    scheduleInactivityCheck,
    scheduleProactiveCheckIn,
    showTimedCornerBubble,
  ]);

  // Keep inactivity & active study check-in timers armed whenever Lumi is docked & idle in corner
  useEffect(() => {
    scheduleInactivityCheck();
    scheduleProactiveCheckIn();
  }, [autoInteract, canRenderBuddy, introPhase, isSpeaking, listening, scheduleInactivityCheck, scheduleProactiveCheckIn]);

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

        const commitAssistantReply = () => {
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

          if (!isOpenRef.current) {
            showTimedCornerBubble(res.reply, 12500);
          }
          setIsThinking(false);
          isBusyRef.current = false;
        };

        lastInteractionAtRef.current = Date.now();
        if (autoSpeak) {
          await speakText(res.reply, buddyLang, false, afterReplyVoice, undefined, commitAssistantReply);
        } else {
          commitAssistantReply();
          afterReplyVoice();
        }
      } catch (err: any) {
        voiceSessionActiveRef.current = false;
        const fallbackErr =
          err?.message || 'ابھی رابطے میں تھوڑا سا مسئلہ آیا ہے، ایک لمحے بعد دوبارہ کوشش کریں!';
        setStatusError(fallbackErr);

        const revealErrReply = () => {
          setRobotMood('caring');
          setMessages((prev) => [
            ...prev.slice(-14),
            { id: `err_${Date.now()}`, role: 'assistant', text: fallbackErr },
          ]);
          if (!isOpenRef.current) {
            showTimedCornerBubble(fallbackErr, 10000);
          }
          setIsThinking(false);
          isBusyRef.current = false;
        };

        if (autoSpeak) {
          await speakText(fallbackErr, buddyLang, false, undefined, undefined, revealErrReply);
        } else {
          revealErrReply();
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
    routeLastSpokenAtRef.current.clear();
    setBuddyLang(nextLang);
    try {
      localStorage.setItem(BUDDY_LANG_STORAGE_KEY, nextLang);
    } catch {}
    setStatusError(null);
    const nextGreeting = buildGreeting(nextLang, displayName);
    const speechLang: AppLanguage = nextLang === 'ur-latn' ? 'ur' : nextLang;
    const speechStudentName =
      (speechLang === 'ur' || speechLang === 'sd') && /[A-Za-z]/.test(displayName)
        ? ''
        : displayName;
    const spokenGreeting =
      nextLang === 'ur-latn'
        ? buildGreeting('ur', speechStudentName)
        : speechStudentName === displayName
          ? nextGreeting
          : buildGreeting(speechLang, speechStudentName);
    const revealLangGreeting = () => {
      setMessages((prev) => [
        ...prev.slice(-12),
        {
          id: `lang_${Date.now()}`,
          role: 'assistant',
          text: nextGreeting,
        },
      ]);
      setRobotMood('happy');
    };
    if (autoSpeak) {
      void speakText(spokenGreeting, speechLang, false, undefined, undefined, revealLangGreeting);
    } else {
      revealLangGreeting();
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

      {/* Redesigned Sleek Corner Speech Bubble */}
      <AnimatePresence>
        {!isOpen && showCornerBubble && cornerBubbleText && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.92 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto relative w-[320px] max-w-[calc(100vw-2rem)] rounded-[24px] bg-gradient-to-br from-slate-900/95 via-slate-950/95 to-sky-950/90 text-slate-50 backdrop-blur-xl border border-sky-400/35 p-4 shadow-[0_22px_55px_-12px_rgba(14,165,233,0.4)]"
          >
            {/* Subtle glowing top rim */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 top-0 h-[2px] rounded-full bg-gradient-to-r from-transparent via-sky-400/80 to-transparent"
            />

            {/* Header strip */}
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/25">
                <span
                  className={cn(
                    'w-2 h-2 rounded-full',
                    isSpeaking
                      ? 'bg-amber-400 animate-ping'
                      : 'bg-sky-400 animate-pulse'
                  )}
                />
                <span className="text-[10.5px] font-bold tracking-wide text-sky-200">
                  {buddyLang === 'ur' ? 'لومی · تمہارا بیسٹ فرینڈ' : 'Lumi · Teen Study Buddy'}
                </span>
              </div>
              <button
                type="button"
                onClick={hideCornerBubble}
                aria-label="Dismiss Lumi message"
                className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>

            <p
              dir={isRtl ? 'rtl' : 'ltr'}
              className="leading-relaxed cursor-pointer text-[13px] text-slate-100 font-medium"
              onClick={() => {
                unlockAudio();
                hideCornerBubble();
                setIsOpen(true);
              }}
            >
              {cornerBubbleText}
            </p>

            <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium text-sky-200/80 truncate">
                {isSpeaking
                  ? buddyLang === 'ur'
                    ? 'لومی بول رہا ہے...'
                    : 'Speaking...'
                  : waitingAudioGesture
                    ? buddyLang === 'ur'
                      ? 'آواز کے لیے کلک کریں'
                      : 'Tap anywhere for voice'
                    : buddyLang === 'ur'
                      ? 'لائیو دوستی موڈ آن'
                      : 'Buddy voice ready'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => tellInteractiveJoke(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/18 border border-amber-400/35 text-[11px] font-bold text-amber-300 hover:bg-amber-500/28 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Laugh size={11.5} />
                  <span>{buddyLang === 'ur' ? 'لطیفہ' : 'Joke'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockAudio();
                    hideCornerBubble();
                    setIsOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer shadow-sm"
                >
                  <span>{buddyLang === 'ur' ? 'بات کریں' : 'Chat'}</span>
                  <ChevronRight size={12} />
                </button>
              </div>
            </div>

            {/* Speech pointer notch toward Alpha Mini robot */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-2 right-11 w-4 h-4 rotate-45 bg-slate-950 border-r border-b border-sky-400/35"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Redesigned Futuristic Companion HUD Dialog */}
      <AnimatePresence>
        {isOpen && (
          <motion.section
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Lumi Study Companion"
            className="pointer-events-auto w-[406px] max-w-[calc(100vw-1.25rem)] bg-card/98 backdrop-blur-2xl border border-sky-500/30 rounded-[28px] shadow-[0_28px_75px_-16px_rgba(14,165,233,0.4)] overflow-hidden flex flex-col"
          >
            {/* Hero Gradient Buddy Header */}
            <div className="relative px-4 py-3.5 bg-gradient-to-r from-slate-900 via-slate-900 to-sky-950/90 text-slate-50 border-b border-sky-400/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => tellInteractiveJoke(false)}
                  title={buddyLang === 'ur' ? 'نیا لطیفہ سننے کے لیے لومی پر کلک کریں' : 'Tap Lumi for a joke'}
                  aria-label="Tap Lumi for a joke"
                  className="relative w-[72px] h-[72px] bg-transparent border-0 p-0 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-full"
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
                      size={70}
                    />
                  </span>
                </button>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[14.5px] font-extrabold tracking-tight text-white truncate">
                      Lumi · {buddyLang === 'ur' ? 'آپ کا یار' : 'Study Buddy'}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full bg-sky-400/18 border border-sky-400/30 text-[10px] font-bold text-sky-300 shrink-0">
                      14y
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-sky-200/80 truncate">
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full shrink-0',
                        listening
                          ? 'bg-rose-400 animate-ping'
                          : isSpeaking
                            ? 'bg-amber-400 animate-pulse'
                            : isThinking
                              ? 'bg-sky-400 animate-bounce'
                              : 'bg-emerald-400'
                      )}
                    />
                    <span className="truncate">
                      {listening
                        ? `Listening (${recordSeconds}s)...`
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
                    </span>
                  </div>
                </div>
              </div>

              {/* Clean Compact Control Pill Strip */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={toggleCamera}
                  title={cameraOn ? 'Turn off expression camera' : 'Check my expression via camera'}
                  aria-label="Toggle expression camera"
                  className={cn(
                    'p-2 rounded-xl transition-colors cursor-pointer',
                    cameraOn
                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                  )}
                >
                  {cameraOn ? <Camera size={15} /> : <CameraOff size={15} />}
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
                      ? 'text-sky-300 bg-sky-500/20 hover:bg-sky-500/30'
                      : 'text-slate-400 hover:text-white hover:bg-white/10'
                  )}
                >
                  {autoSpeak ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBuddySettings((v) => !v)}
                  title="Lumi Voice Volume & Settings"
                  aria-label="Lumi Voice Volume & Settings"
                  aria-expanded={showBuddySettings}
                  className={cn(
                    'p-2 rounded-xl transition-colors cursor-pointer',
                    showBuddySettings
                      ? 'text-sky-300 bg-sky-500/20'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                  )}
                >
                  <SlidersHorizontal size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    voiceSessionActiveRef.current = false;
                    setIsOpen(false);
                  }}
                  title="Minimize Lumi"
                  aria-label="Minimize Lumi"
                  className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Minimize2 size={15} />
                </button>
              </div>
            </div>

            {/* Unified Language + Auto/Loop Toolbar */}
            <div className="px-3.5 py-2 border-b border-border/70 flex items-center justify-between gap-2 bg-muted/25">
              <div className="flex items-center gap-0.5 p-0.5 bg-background/80 border border-border/70 rounded-xl flex-1">
                {LANG_BUTTONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleLanguageChange(opt.code)}
                    className={cn(
                      'flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer',
                      buddyLang === opt.code
                        ? 'bg-sky-500 text-slate-950 shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setAutoInteract((v) => !v)}
                title={autoInteract ? 'Pause automatic buddy check-ins' : 'Enable automatic buddy check-ins'}
                className={cn(
                  'px-2.5 py-1.5 rounded-xl text-[10.5px] font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  autoInteract
                    ? 'border-sky-500/35 bg-sky-500/12 text-sky-600 dark:text-sky-300'
                    : 'border-border text-muted-foreground hover:text-foreground'
                )}
              >
                {autoInteract ? 'Auto On' : 'Auto Off'}
              </button>
              <button
                type="button"
                onClick={() => setHandsFreeVoice((v) => !v)}
                title="When active, Lumi listens automatically after finishing a voice reply"
                className={cn(
                  'px-2.5 py-1.5 rounded-xl text-[10.5px] font-bold border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  handsFreeVoice
                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                    : 'border-border text-muted-foreground hover:text-foreground'
                )}
              >
                {handsFreeVoice ? 'Live Loop' : 'Manual'}
              </button>
            </div>

            {/* Inline Lumi Voice Volume & Settings Drawer */}
            {showBuddySettings && (
              <div className="px-3.5 py-2.5 border-b border-border/70 bg-sky-500/5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="lumi-tts-volume-slider" className="text-[11px] font-bold text-foreground">
                    Lumi Voice Volume
                  </label>
                  <span className="text-[11px] font-black tabular-nums text-sky-600 dark:text-sky-400">
                    {Math.round(ttsVolume * 100)}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTtsVolume(ttsVolume > 0 ? 0 : 0.85)}
                    aria-label={ttsVolume > 0 ? 'Mute Lumi volume' : 'Restore Lumi volume'}
                    className="p-1.5 rounded-lg bg-background border border-border text-foreground hover:border-sky-400 cursor-pointer shrink-0"
                  >
                    {ttsVolume === 0 ? <VolumeX size={13} className="text-rose-500" /> : <Volume2 size={13} className="text-sky-500" />}
                  </button>
                  <input
                    id="lumi-tts-volume-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(ttsVolume * 100)}
                    onChange={(e) => {
                      const next = Number(e.target.value) / 100;
                      setTtsVolume(next);
                      if (next > 0 && !autoSpeak) setAutoSpeak(true);
                    }}
                    aria-label="Lumi TTS Volume"
                    className="w-full h-1.5 accent-sky-500 cursor-pointer"
                  />
                </div>
              </div>
            )}

            {/* Collapsible Camera Expression Drawer (only expands when camera is active or error exists) */}
            {(cameraOn || statusError) && (
              <div className="px-3.5 py-2.5 border-b border-border/70 bg-emerald-500/5 space-y-2">
                {cameraOn && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <video
                        ref={previewVideoRef}
                        autoPlay
                        muted
                        playsInline
                        className="w-16 h-12 rounded-xl object-cover bg-slate-950 border border-emerald-500/40 -scale-x-100 shrink-0"
                      />
                      <div className="min-w-0 text-[11px] space-y-0.5">
                        <p className="font-bold text-foreground truncate">
                          {EXPRESSION_LABELS[expression]} · {EXPRESSION_URDU_LABELS[expression]}
                        </p>
                        <p className="text-muted-foreground truncate">
                          Private live mood check
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isThinking}
                        onClick={() => {
                          unlockAudio();
                          void askLumi('', true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[10.5px] font-bold hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Eye size={12} />
                        <span>Check</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAutoVision((v) => !v)}
                        title="Toggle automatic expression check-ins every 16s"
                        className={cn(
                          'px-2 py-1.5 rounded-xl text-[10.5px] font-semibold border transition-colors whitespace-nowrap cursor-pointer',
                          autoVision
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : 'border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {autoVision ? '16s' : 'Off'}
                      </button>
                    </div>
                  </div>
                )}

                {statusError && (
                  <p dir={isRtl ? 'rtl' : 'ltr'} className="text-[11px] text-rose-500 dark:text-rose-400 leading-snug font-medium">
                    {statusError}
                  </p>
                )}
              </div>
            )}

            {/* Redesigned Conversation Dialog Bubbles */}
            <div className="px-3.5 py-3.5 space-y-3 h-[265px] overflow-y-auto custom-scrollbar bg-background/60">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16 }}
                    className={cn('flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}
                  >
                    <div className={cn('flex items-center gap-1.5 px-1', isUser ? 'flex-row-reverse' : 'flex-row')}>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {isUser ? (buddyLang === 'ur' ? 'آپ' : 'You') : buddyLang === 'ur' ? 'لومی' : 'Lumi'}
                      </span>
                      {!isUser && (
                        <button
                          type="button"
                          onClick={() => {
                            unlockAudio();
                            void speakText(msg.text, buddyLang, false);
                          }}
                          title="Replay Lumi voice"
                          aria-label="Replay Lumi voice"
                          className="p-0.5 rounded-md text-muted-foreground hover:text-sky-500 transition-colors cursor-pointer"
                        >
                          <Volume2 size={11} />
                        </button>
                      )}
                    </div>

                    <div
                      dir={isRtl ? 'rtl' : 'ltr'}
                      className={cn(
                        'max-w-[88%] px-3.5 py-2.5 text-[12.8px] leading-relaxed shadow-xs',
                        isUser
                          ? 'bg-gradient-to-br from-sky-500 to-blue-600 text-white font-medium rounded-2xl rounded-tr-sm'
                          : 'bg-sky-500/8 dark:bg-slate-800/85 border border-sky-500/20 text-foreground rounded-2xl rounded-tl-sm'
                      )}
                    >
                      <p>{msg.text}</p>
                      {msg.quickTip && (
                        <div className="mt-2 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          {msg.quickTip}
                        </div>
                      )}
                      {!isUser && msg.suggestedRoute && (
                        <div className="mt-2 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => navigate(msg.suggestedRoute!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 hover:bg-sky-500/25 text-[10.5px] font-bold text-sky-600 dark:text-sky-300 transition-colors cursor-pointer"
                          >
                            <span>{buddyLang === 'ur' ? 'ٹول کھولیں' : 'Open Tool'}</span>
                            <ChevronRight size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              })}

              {isThinking && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-sky-500/8 border border-sky-500/20 w-fit text-xs font-medium text-sky-600 dark:text-sky-300">
                  <Sparkles size={13} className="animate-spin" />
                  <span>{buddyLang === 'ur' ? 'لومی سوچ رہا ہے...' : 'Lumi is thinking...'}</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Live Mic Level Bar when Recording */}
            {listening && (
              <div className="px-3.5 py-2 border-t border-rose-500/25 bg-rose-500/12 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[11px] font-bold text-rose-600 dark:text-rose-300">
                  <Mic size={13} className="animate-pulse" />
                  <span>Recording ({recordSeconds}s)</span>
                </div>
                <div className="flex-1 h-2 bg-background/80 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-100 rounded-full"
                    style={{ width: `${Math.max(10, micLevel)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={stopWavAndSend}
                  className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[10.5px] font-bold cursor-pointer"
                >
                  Send
                </button>
              </div>
            )}

            {/* Sleek Quick Friend Chips */}
            <div className="px-3.5 py-2 border-t border-border/60 flex items-center gap-1.5 overflow-x-auto scrollbar-hide bg-muted/20">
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
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-border bg-card hover:border-sky-500/40 hover:bg-sky-500/10 text-[11px] font-semibold text-foreground whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <qp.icon size={12} className="text-sky-500 shrink-0" />
                  <span>{qp.label}</span>
                </button>
              ))}
            </div>

            {/* Modern Rounded Composer */}
            <form
              onSubmit={handleSubmit}
              className="p-2.5 border-t border-border/70 bg-card flex items-center gap-2"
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
                  'p-2.5 rounded-full transition-all shrink-0 inline-flex items-center gap-1 cursor-pointer',
                  listening
                    ? 'bg-rose-600 text-white shadow-md shadow-rose-500/30 animate-pulse'
                    : 'bg-sky-500/15 text-sky-600 dark:text-sky-300 hover:bg-sky-500/25'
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
                      ? 'لومی یار سے بات کریں یا لطیفہ سنیں...'
                      : buddyLang === 'sd'
                        ? 'لومي يار سان ڳالهاءِ يا لطيفو ٻڌ...'
                        : 'Talk to Lumi or ask for a joke...'
                }
                className="flex-1 min-w-0 px-3.5 py-2 bg-muted/50 border border-border rounded-full text-xs text-foreground outline-none focus:ring-2 focus:ring-sky-500/40"
              />

              <button
                type="submit"
                disabled={!inputText.trim() || isThinking}
                aria-label="Send message to Lumi"
                className="p-2.5 rounded-full bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
              >
                <Send size={15} />
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Floating Eye-Catching Boxless Alpha Mini Lumi Robot (Bottom-Right Corner Dock) */}
      {introPhase === 'corner' && (
        <motion.div
          initial={false}
          animate={
            isIdleNudging
              ? { scale: [1, 1.09, 0.98, 1.05, 1], y: [0, -8, 0, -5, 0], opacity: 1 }
              : { scale: 1, y: 0, opacity: 1 }
          }
          transition={
            isIdleNudging
              ? { duration: 0.75, repeat: 2, ease: 'easeInOut' }
              : { duration: 0.25, ease: [0.16, 1, 0.3, 1] }
          }
          className="pointer-events-auto relative flex items-center justify-center"
        >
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
              idleCheckCountRef.current = 0;
              hideCornerBubble();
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
        </motion.div>
      )}

      {/* Center-Stage Hero Intro & Curved Flight Animation to Bottom-Right Corner */}
      {(introPhase === 'center' || introPhase === 'flying') && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.22 }}
          onClick={() => {
            unlockAudio();
            if (pendingAutoSpeakRef.current && autoSpeak) {
              const pending = pendingAutoSpeakRef.current;
              pendingAutoSpeakRef.current = null;
              setWaitingAudioGesture(false);
              void speakText(pending.text, pending.lang, false, pending.onDone, pending.audioDataUrl);
            }
          }}
          className={cn(
            'fixed inset-0 z-[130] flex flex-col items-center justify-center p-4 transition-colors duration-300',
            introPhase === 'center'
              ? 'pointer-events-auto bg-slate-950/65 backdrop-blur-md'
              : 'pointer-events-none bg-transparent'
          )}
        >
            {introPhase === 'center' && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.92 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col items-center text-center max-w-md w-full gap-4"
              >
                {/* Attention Banner */}
                <motion.div
                  initial={{ y: -10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.1 }}
                  className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-sky-500/20 border border-sky-400/45 text-sky-200 text-xs font-bold shadow-lg"
                >
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                  <span dir="rtl">ہائے! میں لومی ہوں — ارے ادھر یہاں دیکھو!</span>
                </motion.div>

                {/* Center Robot Showcase */}
                <div className="relative flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute -inset-4 rounded-full blur-2xl',
                      isSpeaking ? 'lumi-glow-pulse-fast bg-amber-400/55' : 'lumi-glow-pulse bg-sky-400/55'
                    )}
                  />
                  <RobotAvatar
                    mood="happy"
                    expression={expression}
                    isSpeaking={isSpeaking}
                    isListening={false}
                    isThinking={false}
                    isBlinking={isBlinking}
                    cameraActive={cameraOn}
                    size={168}
                  />
                </div>

                {/* Sleek Center Intro Dialog Card */}
                <div className="relative w-full rounded-[28px] bg-gradient-to-br from-slate-900/95 via-slate-950/95 to-sky-950/90 border border-sky-400/40 p-5 shadow-[0_24px_70px_-14px_rgba(14,165,233,0.5)] text-slate-50 space-y-3">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-8 top-0 h-[2px] rounded-full bg-gradient-to-r from-transparent via-sky-400 to-transparent"
                  />
                  <h3 dir="rtl" className="text-lg sm:text-xl font-extrabold text-amber-300 leading-snug">
                    ہائے! میں لومی ہوں — ارے ادھر یہاں!
                  </h3>
                  <p dir="rtl" className="text-sm text-slate-100 leading-relaxed font-medium">
                    {LUMI_WELCOME_URDU_TEXT}
                  </p>
                  <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        unlockAudio();
                        setWaitingAudioGesture(false);
                        pendingAutoSpeakRef.current = null;
                        armIntroSafetyCheck(Date.now(), 16000);
                        void speakText(LUMI_WELCOME_URDU_TEXT, 'ur', false, () => {
                          if (welcomeSpeechDoneTimerRef.current) {
                            window.clearTimeout(welcomeSpeechDoneTimerRef.current);
                          }
                          welcomeSpeechDoneTimerRef.current = window.setTimeout(() => {
                            welcomeSpeechDoneTimerRef.current = null;
                            triggerFlyToCorner();
                          }, 160);
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/18 text-xs font-semibold text-sky-200 transition-colors cursor-pointer"
                    >
                      <Volume2 size={14} />
                      <span>{waitingAudioGesture ? 'آواز سننے کے لیے کلک کریں' : 'دوبارہ سنیں'}</span>
                    </button>
                    <button
                      type="button"
                      data-lumi-skip-intro="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        unlockAudio();
                        triggerFlyToCorner();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold transition-colors cursor-pointer shadow-md"
                    >
                      <span>کونے میں جائیں</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {introPhase === 'flying' && (
              <motion.div
                initial={{ x: 0, y: -40, scale: 1.45, rotate: 0, opacity: 1 }}
                animate={{
                  x: [0, flyTarget.x * 0.45, flyTarget.x],
                  y: [-40, flyTarget.y * 0.25 - 85, flyTarget.y],
                  scale: [1.45, 1.22, 1],
                  rotate: [0, -18, 8, 0],
                  opacity: [1, 1, 1],
                }}
                transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                className="relative flex items-center justify-center"
              >
                {/* Glowing cyan flight thruster aura behind Lumi */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-4 rounded-full bg-sky-400/55 blur-xl"
                />
                <RobotAvatar
                  mood="happy"
                  expression="happy"
                  isSpeaking={isSpeaking}
                  isListening={false}
                  isThinking={false}
                  isBlinking={isBlinking}
                  cameraActive={cameraOn}
                  size={112}
                />
              </motion.div>
            )}
        </motion.div>
      )}
    </div>
  );
}
