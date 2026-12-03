import { aiService } from '../services/ai';

export const LUMI_WELCOME_URDU_TEXT =
  'السلام علیکم دوست! میں لومی ہوں۔ لرن نووا پر سائنس لیبز، کوئز کرافٹ، پیپر گریڈر، زبانی امتحان، مقابلہ ارینا اور اسٹڈی پلانر سب حاضر ہیں، آئیے شروع کریں!';

const audioCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string | null>>();
const lockedVoiceByGroup: Record<'en' | 'ur', string> = { en: '', ur: '' };
let cloudTtsCooldownUntil = 0;

export function getCachedLumiAudio(key: string): string | undefined {
  return audioCache.get(key);
}

export function setCachedLumiAudio(key: string, dataUrl: string): void {
  if (!key || !dataUrl) return;
  if (audioCache.size >= 30) {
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
        voiceName: 'Kore',
        style: 'Steady warm Lumi companion voice',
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
  void fetchLumiAudioDataUrl(LUMI_WELCOME_URDU_TEXT);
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

  const pickPreferred = (list: SpeechSynthesisVoice[]) =>
    list.find((v) => /natural|neural|aria|jenny|zira|samantha|uzma|asma|google/i.test(v.name)) ||
    list[0] ||
    null;

  let chosen: SpeechSynthesisVoice | null = null;
  if (langGroup === 'en') {
    const enList = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    chosen = pickPreferred(enList) || voices[0] || null;
  } else {
    const prefix = langGroup === 'sd' ? 'sd' : 'ur';
    const urList = voices.filter(
      (v) => v.lang.toLowerCase().startsWith(prefix) || /urdu|ur-pk|ur-in|uzma|asma/i.test(`${v.lang} ${v.name}`)
    );
    const hiList = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
    const arFaList = voices.filter(
      (v) => v.lang.toLowerCase().startsWith('ar') || v.lang.toLowerCase().startsWith('fa')
    );
    chosen = pickPreferred(urList) || pickPreferred(hiList) || pickPreferred(arFaList) || null;
  }

  if (chosen?.voiceURI) {
    lockedVoiceByGroup[bucket] = chosen.voiceURI;
  }
  return chosen;
}
