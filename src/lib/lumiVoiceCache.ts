import { aiService } from '../services/ai';

export const LUMI_WELCOME_URDU_TEXT =
  'ہائے! میں لومی ہوں، ارے ادھر یہاں! میں تمہارا پکا اسٹڈی دوست ہوں۔ یہاں سائنس لیبز، ایم سی کیوز جنریٹر، پیپر گریڈر، زبانی امتحان اور اسٹڈی پلانر سب تیار ہیں — جب بھی مدد چاہیے ہو بس آواز دے دینا، اب میں کونے میں جا رہا ہوں!';

export const LUMI_IDLE_NUDGE_URDU_TEXT = 'اوئے! وہ پڑھائی کرو جلدی!';

export interface LumiAudioEntry {
  dataUrl: string;
  provider?: string;
}

const audioCache = new Map<string, LumiAudioEntry>();
const inFlightRequests = new Map<string, Promise<LumiAudioEntry | null>>();
const lockedVoiceByGroup: Record<'en' | 'ur', string> = { en: '', ur: '' };
let cloudTtsCooldownUntil = 0;
const LUMI_CACHE_NAME = 'learnova-lumi-tts-v4';

function isHighQualityCloudProvider(provider?: string): boolean {
  if (!provider) return false;
  return provider.startsWith('gemini-') || provider.startsWith('openrouter-');
}

function makeAudioStorageUrl(snippet: string): string {
  // Deterministic synthetic cache key URL for browser CacheStorage
  let hash = 2166136261;
  for (let i = 0; i < snippet.length; i++) {
    hash ^= snippet.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `https://lumi-cache.local/${hex}-${snippet.length}`;
}

async function readPersistentAudioCache(snippet: string): Promise<LumiAudioEntry | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(LUMI_CACHE_NAME);
    const hit = await cache.match(makeAudioStorageUrl(snippet));
    if (!hit) return null;
    const raw = await hit.text();
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as Partial<LumiAudioEntry>;
      if (typeof parsed.dataUrl === 'string' && parsed.dataUrl.startsWith('data:audio/')) {
        return { dataUrl: parsed.dataUrl, provider: parsed.provider };
      }
      return null;
    }
    return raw.startsWith('data:audio/') ? { dataUrl: raw, provider: 'gemini-cached' } : null;
  } catch {
    return null;
  }
}

async function writePersistentAudioCache(snippet: string, entry: LumiAudioEntry): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  if (!isHighQualityCloudProvider(entry.provider)) return;
  try {
    const cache = await window.caches.open(LUMI_CACHE_NAME);
    await cache.put(
      makeAudioStorageUrl(snippet),
      new Response(JSON.stringify(entry), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    );
  } catch {
    // Ignore quota or private mode CacheStorage restrictions
  }
}

export function sanitizeLumiSpeechText(text: string, langCode: string): string {
  const cleaned = text.replace(/[*_`#]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (langCode === 'sd') {
    const sdReplacements: Array<[RegExp, string]> = [
      [/\bLearNova\b/gi, 'لرن نووا'],
      [/\bLumi\b/gi, 'لُومي'],
      [/\bQuizCraft\b/gi, 'کوئز کرافٽ'],
      [/\bDashboard\b/gi, 'ڊيش بورڊ'],
      [/\bFormula Studio\b/gi, 'فارمولا روم'],
      [/\bPaper Grader\b/gi, 'پيپر گريڊر'],
      [/\bMock Exam\b/gi, 'بورڊ امتحان'],
      [/\bViva\b/gi, 'زباني وائي وا'],
      [/\bMCQs Generator\b/gi, 'ايم سي کِیوز جَنريٽر'],
      [/\bMCQs\b/gi, 'ايم سي کِیوز'],
      [/\bMCQ\b/gi, 'ايم سي کِیو'],
      [/\bPDF\b/gi, 'پی ڈی ایف'],
      [/\bXP\b/g, 'پوائنٽس'],
      [/\bpH\b/g, 'پی ایچ'],
      [/\b3D\b/gi, 'تھری ڈی'],
      [/\bAI\b/g, 'اے آئی'],
      [/هينڊ\s*رٽن/g, 'هٿ سان لکيل'],
      [/ايڪسپل[يِ]*نر/g, 'وائس گائيڊ'],
      [/انٽرايڪٽو/g, 'لائیو'],
      [/مقابلو\s*ارينا/g, 'مقابلي وارو روم'],
      [/ارينا/g, 'روم'],
      [/سميليٽر/g, 'سِمیو لیٽر'],
      [/سموليشن/g, 'لائیو ماڊل'],
      [/ٽائٽريشن/g, 'کیمیكل ٽيسٽ'],
      [/ايڪس\s*پي/g, 'پوائنٽس'],
      [/اي\s*آءِ/g, 'اے آئی'],
      [/پي\s*ڊي\s*ايف/g, 'پی ڈی ایف'],
      [/ٿري\s*ڊي/g, 'تھری ڈی'],
      [/پي\s*ايچ/g, 'پی ایچ'],
      [/ايم\s*سي\s*ڪيوز/g, 'ايم سي کِیوز'],
      [/ايم\s*سي\s*ڪيو/g, 'ايم سي کِیو'],
      [/بايولوجي/g, 'بائیولوجی'],
      [/فزڪس/g, 'فِزِکس'],
      [/ڪيمسٽري/g, 'کیمِسٽری'],
      [/مئٿس/g, 'مَیٿس'],
      [/جاميٽري/g, 'جیومیٽري'],
      [/اسٽوڊيو/g, 'اسٽُوڊیو'],
      [/اسٽريڪس?/g, 'ڊيلي رِيڪارڊ'],
      [/\b60s\b/gi, 'سَٺ سيکنڊ'],
      [/\b60\b/g, 'سَٺ'],
      // Preserve Sindhi aspirated kh (ک) before normalizing Swash Kaf (ڪ -> ک)
      [/لکيل/g, 'لکھیل'],
      [/\bلک\b/g, 'لکھ'],
      [/ڏکيو/g, 'ڏکھیو'],
      [/سکيا/g, 'سکھیا'],
      [/سکي/g, 'سکھی'],
      [/سکن/g, 'سکھن'],
      [/اوکو/g, 'اوکھو'],
      [/کير/g, 'کھیر'],
      [/۽/g, 'اَئين'],
      [/ڪ/g, 'ک'],
      // Natural vowel & aspiration cues for crisp high-energy Sindhi delivery
      [/\bڏس\b/g, 'ڏِس'],
      [/\bهتي\b/g, 'هِتي'],
      [/\bهي\b/g, 'هِي'],
      [/\bاچ\b/g, 'اَچ'],
      [/\bاڄ\b/g, 'اَڄ'],
      [/\bگڏجي\b/g, 'گَڏجی'],
      [/\bتنهنجو\b/g, 'تُنھنجو'],
      [/\bپنهنجو\b/g, 'پَنھنجو'],
      [/\bپنهنجي\b/g, 'پَنھنجي'],
      [/\bپنهنجا\b/g, 'پَنھنجا'],
      [/\bپنهنجن\b/g, 'پَنھنجن'],
      [/\bکهڙو\b/g, 'کَھڙو'],
      [/\bسگهين\b/g, 'سَگھين'],
      [/\bسگهن\b/g, 'سَگھن'],
      [/\bآهيان\b/g, 'آھیان'],
      [/\bآهي\b/g, 'آھي'],
      [/\bپڙهائي\b/g, 'پَڙھائي'],
      [/\bگھمائي\b/g, 'گُھمائي'],
      [/\bٺاهي\b/g, 'ٺاھي'],
      [/\bمٺي\b/g, 'مِٺي'],
      [/\bٻڌاءِ\b/g, 'ٻُڌاءِ'],
      [/\bٻڌ\b/g, 'ٻُڌ'],
      [/هاهاها/g, 'ھا ھا ھا!'],
    ];

    let out = cleaned;
    for (const [pattern, replacement] of sdReplacements) {
      out = out.replace(pattern, replacement);
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  if (langCode !== 'ur' && langCode !== 'ur-latn') return cleaned;

  const replacements: Array<[RegExp, string]> = [
    [/\bLearNova\b/gi, 'لرن نووا'],
    [/\bLumi\b/gi, 'لومی'],
    [/\bQuizCraft\b/gi, 'کوئز کرافٹ'],
    [/\bDashboard\b/gi, 'ڈیش بورڈ'],
    [/\bFormula Studio\b/gi, 'فارمولا اسٹوڈیو'],
    [/\bPaper Grader\b/gi, 'پیپر گریڈر'],
    [/\bMock Exam\b/gi, 'بورڈ امتحان'],
    [/\bBoard Exam Simulator\b/gi, 'بورڈ امتحان سِمیو لیٹر'],
    [/\bViva\b/gi, 'وائی وا امتحان'],
    [/\bCompete\b/gi, 'مقابلہ'],
    [/\bMCQs Generator\b/gi, 'ایم سی کیوز جنریٹر'],
    [/\bMCQs\b/gi, 'ایم سی کیوز'],
    [/\bMCQ\b/gi, 'ایم سی کیو'],
    [/\bPDF\b/gi, 'پی ڈی ایف'],
    [/\bXP\b/g, 'پوائنٹس'],
    [/\bpH\b/g, 'پی ایچ'],
    [/\b3D\b/gi, 'تھری ڈی'],
    [/\bAC\/DC\b/gi, 'اے سی اور ڈی سی'],
    [/\bAI Learning Twin\b/gi, 'اسمارٹ لرننگ ٹوئن'],
    [/\bAI\b/g, 'اے آئی'],
    [/\bPhysics\b/gi, 'فزکس'],
    [/\bChemistry\b/gi, 'کیمسٹری'],
    [/\bBiology\b/gi, 'بایولوجی'],
    [/\bMathematics\b/gi, 'ریاضی'],
    [/\bMath\b/gi, 'ریاضی'],
    [/\bComputer Science\b/gi, 'کمپیوٹر سائنس'],
    [/\bStudy Planner\b/gi, 'اسٹڈی پلانر'],
    [/\bMind-Map\b/gi, 'مائنڈ میپ'],
    [/\bLearnLab\b/gi, 'لرن لیب'],
    [/\bStudio\b/gi, 'اسٹوڈیو'],
    [/\bHub\b/gi, 'ہب'],
    [/\bTutor\b/gi, 'ٹیوٹر'],
    [/\bRoom\b/gi, 'روم'],
    [/\bAtlas\b/gi, 'ایٹلس'],
    [/\bScience\b/gi, 'سائنس'],
    [/\bMistake Vault\b/gi, 'غلطیوں کا ریکارڈ'],
    [/\b60s\b/gi, 'ساٹھ سیکنڈ'],
    [/\b60\b/g, 'ساٹھ'],
    // Replace tricky Urdu/English loanwords & choppy letter commas so TTS pronounces crisply with fast flow
    [/ایم،\s*سی،\s*کیوز/g, 'ایم سی کیوز'],
    [/ایم،\s*سی،\s*کیو/g, 'ایم سی کیو'],
    [/پی،\s*ڈی،\s*ایف/g, 'پی ڈی ایف'],
    [/تھری،\s*ڈی/g, 'تھری ڈی'],
    [/اے،\s*آئی/g, 'اے آئی'],
    [/پی،\s*ایچ/g, 'پی ایچ'],
    [/ایکس،\s*پی|ایکس\s+پی/g, 'پوائنٹس'],
    [/ہینڈ\s*رٹن/g, 'ہاتھ سے لکھے'],
    [/وائیوا/g, 'وائی وا'],
    [/سمیلیٹر/g, 'سِمیو لیٹر'],
    [/بائیولوجی/g, 'بایولوجی'],
    [/انٹرایکٹو/g, 'لائیو'],
    [/مقابلہ\s+ارینا/g, 'مقابلہ روم'],
    [/ارینا/g, 'روم'],
    [/ٹائٹریشن/g, 'کیمیائی ٹیسٹ'],
    [/ایکسپلینر/g, 'وائس گائیڈ'],
    [/اسٹریکس/g, 'ڈیلی ریکارڈ'],
    [/اینگلز/g, 'زاویے'],
    [/اسٹیپ بائی اسٹیپ/g, 'قدم بہ قدم'],
    [/اسٹڈی بیسٹ فرینڈ/g, 'پکا اسٹڈی دوست'],
  ];

  let out = cleaned;
  for (const [pattern, replacement] of replacements) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function getCachedLumiAudioEntry(key: string): LumiAudioEntry | undefined {
  return audioCache.get(key);
}

export function getCachedLumiAudio(key: string): string | undefined {
  return audioCache.get(key)?.dataUrl;
}

export function setCachedLumiAudio(key: string, dataUrl: string, provider?: string): void {
  if (!key || !dataUrl) return;
  if (audioCache.size >= 96) {
    const oldest = audioCache.keys().next().value;
    if (oldest) audioCache.delete(oldest);
  }
  audioCache.set(key, { dataUrl, provider });
}

export async function fetchLumiAudioEntry(
  text: string,
  langCode?: string
): Promise<LumiAudioEntry | null> {
  const snippet = text.trim().slice(0, 650);
  if (!snippet) return null;

  const cached = audioCache.get(snippet);
  if (cached) return cached;

  const existing = inFlightRequests.get(snippet);
  if (existing) return existing;

  const pending = (async (): Promise<LumiAudioEntry | null> => {
    try {
      const diskHit = await readPersistentAudioCache(snippet);
      if (diskHit) {
        setCachedLumiAudio(snippet, diskHit.dataUrl, diskHit.provider);
        return diskHit;
      }

      if (Date.now() < cloudTtsCooldownUntil) {
        return null;
      }

      const styleHint =
        langCode === 'sd'
          ? 'Voice persona: super energetic, excited, fast-talking 14-year-old Pakistani Sindhi best friend. Speak briskly and cheerfully with bright upbeat inflection, authentic Sindhi rhythm, and zero slow or robotic pauses.'
          : langCode === 'ur-latn'
            ? 'High-energy, enthusiastic, fast-talking, cheerful 14-year-old Pakistani best friend speaking crisp Roman Urdu with bright upbeat tone and zero slow pauses.'
            : 'High-energy, enthusiastic, fast-talking, cheerful 14-year-old Pakistani best friend speaking crisp native pronunciation with bright upbeat tone and zero slow pauses.';

      const res = await aiService.synthesizeVoice({
        text: snippet,
        voiceName: 'Puck',
        style: styleHint,
      });
      if (res.fallbackMode === 'browser-tts' || !res.audioBase64) {
        cloudTtsCooldownUntil = Date.now() + 15 * 1000;
        return null;
      }
      const dataUrl = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
      const entry: LumiAudioEntry = { dataUrl, provider: res.provider };
      setCachedLumiAudio(snippet, dataUrl, res.provider);
      void writePersistentAudioCache(snippet, entry);
      return entry;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(snippet);
    }
  })();

  inFlightRequests.set(snippet, pending);
  return pending;
}

export async function fetchLumiAudioDataUrl(
  text: string,
  langCode?: string
): Promise<string | null> {
  const entry = await fetchLumiAudioEntry(text, langCode);
  return entry?.dataUrl ?? null;
}

export function preloadLumiWelcomeVoice(): Promise<string | null> {
  const welcomePromise = fetchLumiAudioDataUrl(sanitizeLumiSpeechText(LUMI_WELCOME_URDU_TEXT, 'ur'), 'ur');
  // Pre-warm the 60s inactivity nudge only after the welcome voice finishes loading to avoid burst 429 limits
  void welcomePromise.then(() => {
    window.setTimeout(() => {
      void fetchLumiAudioDataUrl(sanitizeLumiSpeechText(LUMI_IDLE_NUDGE_URDU_TEXT, 'ur'), 'ur');
    }, 1500);
  });
  return welcomePromise;
}

let activeQueueToken = 0;
export async function prewarmLumiPhraseQueue(
  phrases: Array<{ text: string; lang?: string }>,
  concurrency = 2
): Promise<void> {
  const myToken = ++activeQueueToken;
  const unique: Array<{ text: string; lang?: string }> = [];
  const seen = new Set<string>();
  for (const item of phrases) {
    const key = item.text.trim().slice(0, 650);
    if (!key || seen.has(key) || audioCache.has(key)) continue;
    seen.add(key);
    unique.push({ text: key, lang: item.lang });
  }
  if (unique.length === 0) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length && myToken === activeQueueToken) {
      if (Date.now() < cloudTtsCooldownUntil) return;
      const next = unique[cursor++];
      if (!next) return;
      await fetchLumiAudioEntry(next.text, next.lang);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, () => worker()));
}

export function pickLockedLumiBrowserVoice(
  voices: SpeechSynthesisVoice[],
  langGroup: 'en' | 'ur' | 'sd'
): SpeechSynthesisVoice | null {
  const bucket: 'en' | 'ur' = langGroup === 'en' ? 'en' : 'ur';
  const pinnedUri = lockedVoiceByGroup[bucket];
  if (pinnedUri) {
    const exactPinned = voices.find((v) => v.voiceURI === pinnedUri);
    if (exactPinned) return exactPinned;
  }

  const isKnownFemale = (name: string) =>
    /uzma|asma|aria|jenny|zira|samantha|victoria|karen|susan|kalpana|heera|swara|lekha|veena|hazel|libby|sonia|female/i.test(
      name
    );

  const pickYouthfulMaleVoice = (list: SpeechSynthesisVoice[]) => {
    const nonFemale = list.filter((v) => !isKnownFemale(v.name));
    const pool = nonFemale.length > 0 ? nonFemale : list;
    return (
      pool.find((v) =>
        /asad|salman|bilal|umar|ali|ryan|liam|guy|andrew|christopher|eric|tony|davis|daniel|connor|steffan|male/i.test(
          v.name
        )
      ) ||
      pool.find((v) => /natural|neural|google/i.test(v.name)) ||
      pool[0] ||
      null
    );
  };

  let chosen: SpeechSynthesisVoice | null = null;
  if (langGroup === 'en') {
    const enList = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    chosen = pickYouthfulMaleVoice(enList) || pickYouthfulMaleVoice(voices) || voices[0] || null;
  } else {
    const prefix = langGroup === 'sd' ? 'sd' : 'ur';
    const urList = voices.filter(
      (v) => v.lang.toLowerCase().startsWith(prefix) || /urdu|ur-pk|ur-in|asad|salman/i.test(`${v.lang} ${v.name}`)
    );
    const hiList = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
    const arFaList = voices.filter(
      (v) => v.lang.toLowerCase().startsWith('ar') || v.lang.toLowerCase().startsWith('fa')
    );
    chosen =
      pickYouthfulMaleVoice(urList) ||
      pickYouthfulMaleVoice(hiList) ||
      pickYouthfulMaleVoice(arFaList) ||
      null;
  }

  if (chosen?.voiceURI) {
    lockedVoiceByGroup[bucket] = chosen.voiceURI;
  }
  return chosen;
}
