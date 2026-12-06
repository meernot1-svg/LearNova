import { aiService } from '../services/ai';

export const LUMI_WELCOME_URDU_TEXT =
  'ہائے! میں لومی ہوں، تمہارا پکا اسٹڈی دوست! سائنس لیبز، کوئز اور امتحان سب تیار ہیں — بس بولو، اب میں کونے میں جا رہا ہوں!';

export const LUMI_IDLE_NUDGE_URDU_TEXT = 'اوئے! وہ پڑھائی کرو جلدی!';

export interface LumiAudioEntry {
  dataUrl: string;
  provider?: string;
}

const audioCache = new Map<string, LumiAudioEntry>();
const inFlightRequests = new Map<string, Promise<LumiAudioEntry | null>>();
const lockedVoiceByGroup: Record<'en' | 'ur', string> = { en: '', ur: '' };
let cloudTtsCooldownUntil = 0;
const LUMI_CACHE_NAME = 'learnova-lumi-tts-v12';

if (typeof window !== 'undefined' && 'caches' in window) {
  void window.caches
    .keys()
    .then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('learnova-lumi-tts-') && k !== LUMI_CACHE_NAME)
          .map((k) => window.caches.delete(k))
      )
    )
    .catch(() => {});
}

function isHighQualityCloudProvider(provider?: string): boolean {
  if (!provider) return false;
  return provider.startsWith('gemini-');
}

function isSessionCacheableProvider(provider?: string): boolean {
  if (!provider) return false;
  return (
    provider.startsWith('gemini-') ||
    provider.startsWith('openrouter-') ||
    provider.startsWith('edge-tts-')
  );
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
  const cleaned = text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[*_`#>|~]+/g, ' ')
    .replace(/\s*[—–·•]+\s*/g, langCode === 'ur' || langCode === 'sd' ? '، ' : ', ')
    .replace(/\s+/g, ' ')
    .trim();

  if (langCode === 'sd') {
    const sdReplacements: Array<[RegExp, string]> = [
      [/\bLearNova\b/gi, 'لرن نووا'],
      [/\bLumi\b/gi, 'لومي'],
      [/\bQuizCraft\b/gi, 'ڪوئز ڪرافٽ'],
      [/\bDashboard\b/gi, 'ڊيش بورڊ'],
      [/\bFormula Studio\b/gi, 'فارمولا روم'],
      [/\bPaper Grader\b/gi, 'پيپر گريڊر'],
      [/\bMock Exam\b/gi, 'بورڊ امتحان'],
      [/\bViva\b/gi, 'زباني امتحان'],
      [/\bMCQs Generator\b/gi, 'ايم سي ڪيوز جنريٽر'],
      [/\bMCQs\b/gi, 'ايم سي ڪيوز'],
      [/\bMCQ\b/gi, 'ايم سي ڪيو'],
      [/\bPhysics\b/gi, 'فزڪس'],
      [/\bChemistry\b/gi, 'ڪيمسٽري'],
      [/\bBiology\b/gi, 'بائيو لاجي'],
      [/\bMath(?:ematics)?\b/gi, 'رياضي'],
      [/\bComputer Science\b/gi, 'ڪمپيوٽر سائنس'],
      [/\bNewton\b/gi, 'نيوٽن'],
      [/\bGravity\b/gi, 'گريوٽي'],
      [/\bOhm(?:'s)?\s*law\b/gi, 'اوهم جو قانون'],
      [/\bQuiz\b/gi, 'ڪوئز'],
      [/\bLab\b/gi, 'ليبارٽري'],
      [/\bH2O\b/g, 'پاڻي يعني ايڇ ٽو او'],
      [/\bCO2\b/g, 'ڪاربان ڊاءِ آڪسائيڊ'],
      [/\bO2\b/g, 'آڪسيجن'],
      [/\bNaCl\b/g, 'لوڻ'],
      [/\bPDF\b/gi, 'پي ڊي ايف'],
      [/\bXP\b/g, 'پوائنٽس'],
      [/\bpH\b/g, 'پي ايچ'],
      [/\b3D\b/gi, 'ٿري ڊي'],
      [/\bAI\b/g, 'اي آءِ'],
      [/\b1v1\b/gi, 'هڪ بمقابله هڪ'],
      [/هينڊ\s*رٽن/g, 'هٿ سان لکيل'],
      [/ايڪسپل[يِ]*نر/g, 'وائس استاد'],
      [/انٽرايڪٽو/g, 'لائيو'],
      [/مقابلو\s*ارينا/g, 'مقابلي وارو روم'],
      [/ارينا/g, 'روم'],
      [/سميليٽر/g, 'عملي ماڊل'],
      [/سموليشن/g, 'لائيو ماڊل'],
      [/ٽائٽريشن/g, 'ڪيميائي ٽيسٽ'],
      [/ايڪس\s*پي/g, 'پوائنٽس'],
      [/اسٽريڪس?/g, 'روزانو رڪارڊ'],
      [/پريڪٽس/g, 'مشق'],
      [/اسمارٽ/g, 'ذهين'],
      [/ورچوئل/g, 'اسڪرين'],
      [/سلائيڊر/g, 'بٽڻ'],
      [/\b60s\b/gi, 'سٺ سيڪنڊ'],
      [/\b60\b/g, 'سٺ'],
      [/هاهاها/g, 'ها ها ها!'],
    ];

    let out = cleaned;
    for (const [pattern, replacement] of sdReplacements) {
      out = out.replace(pattern, replacement);
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  if (langCode === 'en') {
    return cleaned
      .replace(/\b1v1\b/gi, 'one versus one')
      .replace(/\bMCQs\b/g, 'M C Qs')
      .replace(/\bMCQ\b/g, 'M C Q')
      .replace(/\bPDF\b/g, 'P D F')
      .replace(/\bpH\b/g, 'p H')
      .replace(/\bXP\b/g, 'X P')
      .replace(/\s+/g, ' ')
      .trim();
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
    [/\bElectrical Engineering\b/gi, 'الیکٹریکل انجینئرنگ'],
    [/\bNewton\b/gi, 'نیوٹن'],
    [/\bGravity\b/gi, 'گریوٹی'],
    [/\bOhm(?:'s)?\s*law\b/gi, 'اوہم کا قانون'],
    [/\bH2O\b/g, 'پانی یعنی ایچ ٹو او'],
    [/\bCO2\b/g, 'کاربن ڈائی آکسائیڈ'],
    [/\bO2\b/g, 'آکسیجن'],
    [/\bNaCl\b/g, 'نمک'],
    [/\bQuiz\b/gi, 'کوئز'],
    [/\bLab\b/gi, 'لیب'],
    [/\bMic\b/gi, 'مائیک'],
    [/\bOK\b/gi, 'ٹھیک ہے'],
    [/\b1v1\b/gi, 'ون آن ون'],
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
    [/ہاہاہا/g, 'ہا ہا ہا!'],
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

function encodeMonoWavDataUrl(samples: Float32Array, sampleRate: number): string {
  const dataLen = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buf);
  const writeStr = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(pos + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataLen, true);

  let idx = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    idx += 2;
  }

  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:audio/wav;base64,${window.btoa(binary)}`;
}

async function compressSpeechPausesToWavDataUrl(
  dataUrl: string,
  provider?: string
): Promise<string> {
  if (typeof window === 'undefined' || !dataUrl.startsWith('data:')) return dataUrl;
  if (provider?.startsWith('gemini-')) return dataUrl;

  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return dataUrl;
    const binary = window.atob(dataUrl.slice(commaIdx + 1));
    const arr = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);

    const OfflineCtx =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!OfflineCtx) return dataUrl;

    const decodeCtx = new OfflineCtx(1, 1, 24000);
    const decoded = await decodeCtx.decodeAudioData(arr.buffer.slice(0));
    const sr = decoded.sampleRate || 24000;
    const len = decoded.length;
    if (len < sr * 0.4) return dataUrl;

    let mono: Float32Array;
    if (decoded.numberOfChannels === 1) {
      mono = decoded.getChannelData(0);
    } else {
      mono = new Float32Array(len);
      const chCount = decoded.numberOfChannels;
      for (let c = 0; c < chCount; c++) {
        const ch = decoded.getChannelData(c);
        for (let i = 0; i < len; i++) mono[i] += ch[i] / chCount;
      }
    }

    const hop = Math.max(1, Math.round(sr * 0.01)); // 10ms frames
    const frameCount = Math.floor(len / hop);
    if (frameCount < 20) return dataUrl;

    const thresh = 0.0075;
    const isSilent = new Uint8Array(frameCount);
    let firstActive = -1;
    let lastActive = -1;
    for (let f = 0; f < frameCount; f++) {
      const start = f * hop;
      let sumSq = 0;
      for (let i = 0; i < hop; i++) {
        const v = mono[start + i];
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / hop);
      if (rms < thresh) {
        isSilent[f] = 1;
      } else {
        if (firstActive === -1) firstActive = f;
        lastActive = f;
      }
    }

    if (firstActive === -1 || lastActive <= firstActive) return dataUrl;

    const startFrame = Math.max(0, firstActive - 1); // 10ms lead-in
    const endFrame = Math.min(frameCount - 1, lastActive + 3); // 30ms release

    const segments: Array<{ startSample: number; endSample: number }> = [];
    let segStartSample = startFrame * hop;
    let f = startFrame;

    while (f <= endFrame) {
      if (isSilent[f] === 1) {
        let runEnd = f;
        while (runEnd + 1 <= endFrame && isSilent[runEnd + 1] === 1) {
          runEnd++;
        }
        const runFrames = runEnd - f + 1;
        // Compress any internal pause longer than 100ms down to ~55ms smooth micro-breath
        if (runFrames > 10 && f > startFrame && runEnd < endFrame) {
          const keepLeftEnd = Math.min(len, (f + 3) * hop);
          const keepRightStart = Math.max(keepLeftEnd, (runEnd - 2) * hop);
          if (keepLeftEnd > segStartSample) {
            segments.push({ startSample: segStartSample, endSample: keepLeftEnd });
          }
          segStartSample = keepRightStart;
        }
        f = runEnd + 1;
      } else {
        f++;
      }
    }

    const finalEndSample = Math.min(len, (endFrame + 1) * hop);
    if (finalEndSample > segStartSample) {
      segments.push({ startSample: segStartSample, endSample: finalEndSample });
    }

    if (segments.length <= 1 && startFrame === 0 && endFrame === frameCount - 1) {
      return dataUrl;
    }

    const fadeSamples = Math.min(Math.round(sr * 0.008), Math.floor(hop * 0.8));
    let totalSamples = 0;
    for (let s = 0; s < segments.length; s++) {
      totalSamples += segments[s].endSample - segments[s].startSample;
      if (s > 0) totalSamples -= fadeSamples;
    }
    if (totalSamples < sr * 0.2) return dataUrl;

    const out = new Float32Array(totalSamples);
    let cursor = 0;
    for (let s = 0; s < segments.length; s++) {
      const { startSample, endSample } = segments[s];
      const segLen = endSample - startSample;
      if (s === 0) {
        out.set(mono.subarray(startSample, endSample), cursor);
        cursor += segLen;
      } else {
        const overlap = Math.min(fadeSamples, cursor, segLen);
        for (let i = 0; i < overlap; i++) {
          const alpha = i / overlap;
          const prevIdx = cursor - overlap + i;
          out[prevIdx] = out[prevIdx] * (1 - alpha) + mono[startSample + i] * alpha;
        }
        if (segLen > overlap) {
          out.set(mono.subarray(startSample + overlap, endSample), cursor);
          cursor += segLen - overlap;
        }
      }
    }

    // Gentle 4ms fade-in and 10ms fade-out
    const inFade = Math.min(Math.round(sr * 0.004), out.length);
    for (let i = 0; i < inFade; i++) out[i] *= i / inFade;
    const outFade = Math.min(Math.round(sr * 0.01), out.length);
    for (let i = 0; i < outFade; i++) out[out.length - 1 - i] *= i / outFade;

    return encodeMonoWavDataUrl(out, sr);
  } catch {
    return dataUrl;
  }
}

export async function fetchLumiAudioEntry(
  text: string,
  langCode?: string
): Promise<LumiAudioEntry | null> {
  const normalizedLang = langCode === 'sd' ? 'sd' : langCode === 'en' ? 'en' : 'ur';
  const snippet = text.trim().slice(0, 650);
  if (!snippet) return null;

  const cacheKey = `${normalizedLang}::${snippet}`;
  const cached = audioCache.get(cacheKey) || audioCache.get(snippet);
  if (cached) return cached;

  const existing = inFlightRequests.get(cacheKey);
  if (existing) return existing;

  const pending = (async (): Promise<LumiAudioEntry | null> => {
    try {
      const diskHit =
        (await readPersistentAudioCache(cacheKey)) || (await readPersistentAudioCache(snippet));
      if (diskHit) {
        setCachedLumiAudio(cacheKey, diskHit.dataUrl, diskHit.provider);
        setCachedLumiAudio(snippet, diskHit.dataUrl, diskHit.provider);
        return diskHit;
      }

      if (Date.now() < cloudTtsCooldownUntil) {
        return null;
      }

      const styleHint =
        normalizedLang === 'sd'
          ? 'Super energetic, enthusiastic, joyful 14-year-old Pakistani Sindhi boy best friend speaking playful, child-friendly Sindhi dialogue with bright tone and lively pacing!'
          : normalizedLang === 'en'
            ? 'Warm, cheerful, fluent teenage study bestie speaking natural conversational English.'
            : 'Super energetic, enthusiastic, joyful 14-year-old Pakistani boy best friend speaking playful, child-friendly Pakistani Urdu dialogue with bright tone and lively pacing!';

      const requestVoice = async () =>
        aiService.synthesizeVoice({
          text: snippet,
          voiceName: 'Puck',
          style: styleHint,
          language: normalizedLang,
        });

      let res = await requestVoice();
      if (res.fallbackMode === 'browser-tts' || !res.audioBase64) {
        await new Promise((r) => setTimeout(r, 350));
        res = await requestVoice();
      }
      if (res.fallbackMode === 'browser-tts' || !res.audioBase64) {
        cloudTtsCooldownUntil = Date.now() + 2 * 1000;
        return null;
      }
      const rawDataUrl = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
      const dataUrl = await compressSpeechPausesToWavDataUrl(rawDataUrl, res.provider);
      const entry: LumiAudioEntry = { dataUrl, provider: res.provider };
      if (isSessionCacheableProvider(res.provider)) {
        setCachedLumiAudio(cacheKey, dataUrl, res.provider);
        setCachedLumiAudio(snippet, dataUrl, res.provider);
      }
      if (isHighQualityCloudProvider(res.provider)) {
        void writePersistentAudioCache(cacheKey, entry);
      }
      return entry;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, pending);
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
  return fetchLumiAudioDataUrl(sanitizeLumiSpeechText(LUMI_WELCOME_URDU_TEXT, 'ur'), 'ur');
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
