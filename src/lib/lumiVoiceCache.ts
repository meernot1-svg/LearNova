import { aiService } from '../services/ai';

export const LUMI_WELCOME_URDU_TEXT =
  'ہائے! میں لومی ہوں، ارے ادھر یہاں! میں تمہارا پکا اسٹڈی دوست ہوں۔ یہاں سائنس لیبز، ایم سی کیوز جنریٹر، پیپر گریڈر، زبانی امتحان اور اسٹڈی پلانر سب تیار ہیں — جب بھی مدد چاہیے ہو بس آواز دے دینا، اب میں کونے میں جا رہا ہوں!';

export const LUMI_IDLE_NUDGE_URDU_TEXT = 'اوئے! وہ پڑھائی کرو جلدی!';

const audioCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string | null>>();
const lockedVoiceByGroup: Record<'en' | 'ur', string> = { en: '', ur: '' };
let cloudTtsCooldownUntil = 0;

export function sanitizeLumiSpeechText(text: string, langCode: string): string {
  const cleaned = text.replace(/[*_`#]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (langCode !== 'ur' && langCode !== 'ur-latn') return cleaned;

  const replacements: Array<[RegExp, string]> = [
    [/\bLearNova\b/gi, 'لرن نووا'],
    [/\bLumi\b/gi, 'لومی'],
    [/\bQuizCraft\b/gi, 'کوئز کرافٹ'],
    [/\bDashboard\b/gi, 'ڈیش بورڈ'],
    [/\bFormula Studio\b/gi, 'فارمولا اسٹوڈیو'],
    [/\bPaper Grader\b/gi, 'پیپر گریڈر'],
    [/\bMock Exam\b/gi, 'بورڈ امتحان'],
    [/\bBoard Exam Simulator\b/gi, 'بورڈ امتحان سمیلیٹر'],
    [/\bViva\b/gi, 'وائیوا امتحان'],
    [/\bCompete\b/gi, 'مقابلہ'],
    [/\bMCQs Generator\b/gi, 'ایم، سی، کیوز جنریٹر'],
    [/\bMCQs\b/gi, 'ایم، سی، کیوز'],
    [/\bMCQ\b/gi, 'ایم، سی، کیو'],
    [/\bPDF\b/gi, 'پی، ڈی، ایف'],
    [/\bXP\b/g, 'ایکس، پی'],
    [/\bpH\b/g, 'پی، ایچ'],
    [/\b3D\b/gi, 'تھری، ڈی'],
    [/\bAC\/DC\b/gi, 'اے، سی اور ڈی، سی'],
    [/\bAI Learning Twin\b/gi, 'اسمارٹ لرننگ ٹوئن'],
    [/\bAI\b/g, 'اے، آئی'],
    [/\bPhysics\b/gi, 'فزکس'],
    [/\bChemistry\b/gi, 'کیمسٹری'],
    [/\bBiology\b/gi, 'بائیولوجی'],
    [/\bMathematics\b/gi, 'ریاضی'],
    [/\bMath\b/gi, 'ریاضی'],
    [/\bComputer Science\b/gi, 'کمپیوٹر سائنس'],
    [/\bStudy Planner\b/gi, 'اسٹڈی پلانر'],
    [/\bMind-Map\b/gi, 'مائنڈ میپ'],
    [/\bLearnLab\b/gi, 'لرن لیب'],
    // Replace tricky Urdu/English script spellings so TTS pronounces them cleanly
    [/ایم سی کیوز/g, 'ایم، سی، کیوز'],
    [/پی ڈی ایف/g, 'پی، ڈی، ایف'],
    [/تھری ڈی/g, 'تھری، ڈی'],
    [/اے آئی/g, 'اے، آئی'],
    [/پی ایچ/g, 'پی، ایچ'],
    [/ایکس پی/g, 'ایکس، پی'],
    [/اسٹڈی بیسٹ فرینڈ/g, 'پکا اسٹڈی دوست'],
  ];

  let out = cleaned;
  for (const [pattern, replacement] of replacements) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function getCachedLumiAudio(key: string): string | undefined {
  return audioCache.get(key);
}

export function setCachedLumiAudio(key: string, dataUrl: string): void {
  if (!key || !dataUrl) return;
  if (audioCache.size >= 48) {
    const oldest = audioCache.keys().next().value;
    if (oldest) audioCache.delete(oldest);
  }
  audioCache.set(key, dataUrl);
}

export async function fetchLumiAudioDataUrl(text: string): Promise<string | null> {
  const snippet = text.trim().slice(0, 650);
  if (!snippet) return null;

  const cached = audioCache.get(snippet);
  if (cached) return cached;

  if (Date.now() < cloudTtsCooldownUntil) {
    return null;
  }

  const existing = inFlightRequests.get(snippet);
  if (existing) return existing;

  const pending = (async () => {
    try {
      const res = await aiService.synthesizeVoice({
        text: snippet,
        voiceName: 'Puck',
        style:
          'Cheerful, upbeat 14-year-old Pakistani friend—clear natural pronunciation, warm, energetic, and zero robotic pauses.',
      });
      if (res.fallbackMode === 'browser-tts' || !res.audioBase64) {
        cloudTtsCooldownUntil = Date.now() + 5 * 60 * 1000;
        return null;
      }
      const dataUrl = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
      setCachedLumiAudio(snippet, dataUrl);
      return dataUrl;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(snippet);
    }
  })();

  inFlightRequests.set(snippet, pending);
  return pending;
}

export function preloadLumiWelcomeVoice(): void {
  void fetchLumiAudioDataUrl(sanitizeLumiSpeechText(LUMI_WELCOME_URDU_TEXT, 'ur'));
  void fetchLumiAudioDataUrl(sanitizeLumiSpeechText(LUMI_IDLE_NUDGE_URDU_TEXT, 'ur'));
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
