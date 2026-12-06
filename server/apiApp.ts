import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite';
const PAID_OPENROUTER_MODELS = [
  'google/gemini-2.5-flash-lite',
  'google/gemini-3.8-flash',
  'google/gemini-4-hydrogen',
];
const FREE_OPENROUTER_MODELS = [
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'openrouter/free',
];
const AUDIO_CAPABLE_FREE_MODELS = [
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
];
const TEXT_ONLY_MODELS = new Set([
  'nvidia/nemotron-3.5-lightning:free',
]);

let openRouterPaidCooldownUntil = 0;
let openRouterAudioCooldownUntil = 0;
let geminiAuthCooldownUntil = 0;
let geminiTtsRateLimitUntil = 0;
const geminiTtsModelCooldownUntil = new Map<string, number>();
let cachedGeminiTtsClient: { key: string; client: GoogleGenAI } | null = null;
const ttsResponseCache = new Map<string, { audioBase64: string; mimeType: string; voiceName: string; provider?: string }>();

function isGeminiAuthFailure(err: unknown): boolean {
  const errAny = err as { status?: number; code?: number; message?: string };
  const msg = String(errAny?.message || err || '');
  const code = Number(errAny?.status ?? errAny?.code);
  return (
    code === 401 ||
    code === 403 ||
    /PERMISSION_DENIED|ACCESS_TOKEN_SCOPE_INSUFFICIENT|API_KEY_INVALID|insufficient authentication scopes/i.test(msg)
  );
}

function isFreeOpenRouterModel(model: string): boolean {
  return model.endsWith(':free') || model === 'openrouter/free';
}

function redactSensitiveTokens(text: string): string {
  return text
    .replace(/sk-or-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/AIza[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]');
}

function normalizeEnvSecret(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getOpenRouterKey(): string {
  return normalizeEnvSecret(process.env.OPENROUTER_API_KEY);
}

function getConfiguredOpenRouterModel(): string {
  const raw = normalizeEnvSecret(process.env.OPENROUTER_MODEL);
  if (!raw) return '';
  if (/^(sk-|AIza|ghp_|xox[a-z]-)/i.test(raw) || /\s/.test(raw)) {
    return '';
  }
  if (!/^[a-z0-9._-]+\/[a-z0-9._:-]+$/i.test(raw)) {
    return '';
  }
  return raw;
}

function getGeminiKey(): string {
  return normalizeEnvSecret(process.env.GEMINI_API_KEY);
}

function getGeminiClient(apiVersion?: 'v1' | 'v1beta' | 'v1alpha'): GoogleGenAI {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    throw new Error('AI API key is not configured. Add OPENROUTER_API_KEY or GEMINI_API_KEY in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      timeout: 24000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getSharedGeminiTtsClient(): GoogleGenAI {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    throw new Error('AI API key is not configured. Add OPENROUTER_API_KEY or GEMINI_API_KEY in Settings > Secrets.');
  }
  if (!cachedGeminiTtsClient || cachedGeminiTtsClient.key !== apiKey) {
    cachedGeminiTtsClient = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          timeout: 12000,
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedGeminiTtsClient.client;
}

async function executeWithAiFallback<T>(
  runOpenRouter: () => Promise<T>,
  runGemini: () => Promise<T>
): Promise<T> {
  const hasOpenRouter = Boolean(getOpenRouterKey());
  const hasGemini = Boolean(getGeminiKey());

  if (!hasOpenRouter && !hasGemini) {
    throw new Error('AI API key is not configured. Add OPENROUTER_API_KEY or GEMINI_API_KEY in Settings > Secrets.');
  }

  const canTryGemini = hasGemini && (!hasOpenRouter || Date.now() >= geminiAuthCooldownUntil);
  if (canTryGemini) {
    try {
      return await runGemini();
    } catch (geminiErr) {
      if (isGeminiAuthFailure(geminiErr)) {
        geminiAuthCooldownUntil = Date.now() + 10 * 60 * 1000;
      }
      if (hasOpenRouter) {
        return await runOpenRouter();
      }
      throw geminiErr;
    }
  }

  return await runOpenRouter();
}

type OpenRouterContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'file'; file: { filename: string; file_data: string } };

interface OpenRouterMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenRouterContentPart[];
}

function buildOpenRouterAttachmentPart(base64Data: string, mimeType: string): OpenRouterContentPart {
  const dataUri = `data:${mimeType};base64,${base64Data}`;
  if (mimeType.startsWith('image/')) {
    return { type: 'image_url', image_url: { url: dataUri } };
  }
  return {
    type: 'file',
    file: {
      filename: 'uploaded-material.pdf',
      file_data: dataUri,
    },
  };
}

class OpenRouterProxyError extends Error {
  status: number;
  code: string;
  retryable: boolean;

  constructor(message: string, status = 502, code = 'OPENROUTER_ERROR', retryable = true) {
    super(redactSensitiveTokens(message));
    this.name = 'OpenRouterProxyError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function classifyNetworkError(err: unknown, providerName = 'OpenRouter'): OpenRouterProxyError {
  const errObj = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const name = String(errObj?.name || '');
  const msg = String(errObj?.message || '');
  const causeCode = String(errObj?.cause?.code || '');

  if (name === 'TimeoutError' || name === 'AbortError' || /timed out|timeout/i.test(msg)) {
    return new OpenRouterProxyError(
      `${providerName} timed out while generating a response. Please try a shorter prompt or retry.`,
      504,
      'AI_TIMEOUT',
      true
    );
  }

  if (
    /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ENETUNREACH|fetch failed|network/i.test(
      `${causeCode} ${msg}`
    )
  ) {
    return new OpenRouterProxyError(
      `Unable to reach ${providerName} AI servers right now. Please check connectivity and try again.`,
      503,
      'AI_UNREACHABLE',
      true
    );
  }

  return new OpenRouterProxyError(
    redactSensitiveTokens(msg || `${providerName} connection failed.`),
    502,
    'AI_UPSTREAM_FAILURE',
    true
  );
}

function parseJsonSafe(rawText: string): any {
  if (!rawText || !rawText.trim()) return {};
  try {
    return JSON.parse(rawText);
  } catch {
    return {};
  }
}

function parseJsonObjectSafe(rawText: string): Record<string, any> | null {
  if (!rawText || !rawText.trim()) return null;
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (candidate: string): Record<string, any> | null => {
    try {
      const obj = JSON.parse(candidate);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
    } catch {}
    try {
      const noTrailingComma = candidate.replace(/,\s*([}\]])/g, '$1');
      const obj = JSON.parse(noTrailingComma);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
    } catch {}
    return null;
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s !== -1 && e > s) {
    const sliced = tryParse(cleaned.slice(s, e + 1));
    if (sliced) return sliced;
  }
  return null;
}

async function callOpenRouter(
  messages: OpenRouterMessage[],
  expectJson = false,
  preferFast = false,
  maxTokensOverride?: number,
  timeoutMsOverride?: number
): Promise<string> {
  const apiKey = getOpenRouterKey();
  if (!apiKey) {
    throw new OpenRouterProxyError(
      'OPENROUTER_API_KEY is not configured. Add it in Vercel Project Settings -> Environment Variables.',
      503,
      'AI_NOT_CONFIGURED',
      false
    );
  }

  let hasAudioInput = false;
  let hasImageInput = false;
  let hasFileInput = false;
  for (const msg of messages) {
    if (!Array.isArray(msg.content)) continue;
    for (const part of msg.content as any[]) {
      if (part?.type === 'input_audio') hasAudioInput = true;
      else if (part?.type === 'image_url') hasImageInput = true;
      else if (part?.type === 'file') hasFileInput = true;
    }
  }

  const configuredModel = getConfiguredOpenRouterModel();
  const paidCandidates = preferFast
    ? ['google/gemini-2.5-flash-lite', 'google/gemini-3.8-flash', ...PAID_OPENROUTER_MODELS]
    : [DEFAULT_OPENROUTER_MODEL, ...PAID_OPENROUTER_MODELS];

  const freeCandidates = hasAudioInput
    ? AUDIO_CAPABLE_FREE_MODELS
    : hasFileInput
    ? []
    : hasImageInput
    ? FREE_OPENROUTER_MODELS.filter((m) => !TEXT_ONLY_MODELS.has(m))
    : FREE_OPENROUTER_MODELS;

  const skipPaidNow = Date.now() < openRouterPaidCooldownUntil && !hasFileInput;
  const rawCandidates = [
    ...(configuredModel && (!skipPaidNow || isFreeOpenRouterModel(configuredModel)) ? [configuredModel] : []),
    ...(!skipPaidNow ? paidCandidates : []),
    ...freeCandidates,
  ];
  const initialCandidates = Array.from(new Set(rawCandidates)).filter((m) => {
    if (hasAudioInput && isFreeOpenRouterModel(m) && !AUDIO_CAPABLE_FREE_MODELS.includes(m)) {
      return false;
    }
    if (hasImageInput && TEXT_ONLY_MODELS.has(m)) {
      return false;
    }
    return true;
  });

  if (initialCandidates.length === 0) {
    throw new OpenRouterProxyError(
      hasFileInput
        ? 'PDF analysis requires OpenRouter credits or GEMINI_API_KEY. Paste study text or upload an image instead.'
        : 'No compatible OpenRouter model is currently available for this request.',
      402,
      'AI_INSUFFICIENT_CREDITS',
      false
    );
  }

  const appUrl =
    (process.env.APP_URL || '').trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '') ||
    'https://learnova-labs.vercel.app';

  let lastError: OpenRouterProxyError = new OpenRouterProxyError(
    'OpenRouter AI service did not return a valid response.',
    502,
    'AI_UPSTREAM_FAILURE',
    true
  );

  const initialMaxTokens = maxTokensOverride ?? (expectJson ? 1800 : 2000);
  const candidates = [...initialCandidates];

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const isFreeModel = isFreeOpenRouterModel(model);
    let activeMaxTokens = initialMaxTokens;
    let retriedSmallerTokens = false;

    const dropRemainingPaidCandidates = () => {
      openRouterPaidCooldownUntil = Date.now() + 3 * 60 * 1000;
      for (let j = candidates.length - 1; j > i; j--) {
        if (!isFreeOpenRouterModel(candidates[j])) {
          candidates.splice(j, 1);
        }
      }
    };

    while (true) {
      const hasMore = i < candidates.length - 1;
      const body: Record<string, unknown> = {
        model,
        messages,
        max_tokens: activeMaxTokens,
      };
      if (expectJson) {
        body.temperature = 0.25;
      }

      let response: Response;
      try {
        response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': appUrl,
            'X-Title': 'LearNova',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMsOverride ?? (hasMore ? 9500 : 16000)),
        });
      } catch (networkErr) {
        lastError = classifyNetworkError(networkErr, 'OpenRouter');
        break;
      }

      const rawText = await response.text().catch(() => '');
      const payload = parseJsonSafe(rawText);

      // OpenRouter can occasionally return HTTP 200 with an embedded upstream error payload
      if (payload?.error) {
        const embeddedMsg = redactSensitiveTokens(
          String(payload.error?.message || payload.error || 'Upstream OpenRouter provider error.')
        );
        const embeddedCode = Number(payload.error?.code) || response.status || 502;
        if (embeddedCode === 401 || embeddedCode === 403) {
          throw new OpenRouterProxyError(
            'OpenRouter API key is invalid or unauthorized. Please verify OPENROUTER_API_KEY.',
            401,
            'AI_AUTH_INVALID',
            false
          );
        }
        if (embeddedCode === 402) {
          if (!retriedSmallerTokens && activeMaxTokens > 550 && /max_tokens|afford|fewer/i.test(embeddedMsg)) {
            retriedSmallerTokens = true;
            activeMaxTokens = 500;
            continue;
          }
          if (!isFreeModel) dropRemainingPaidCandidates();
          lastError = new OpenRouterProxyError(
            hasFileInput
              ? 'PDF upload analysis requires OpenRouter credits or GEMINI_API_KEY. Paste study text or upload an image instead.'
              : 'OpenRouter account has insufficient credits for paid models.',
            402,
            'AI_INSUFFICIENT_CREDITS',
            false
          );
          break;
        }
        lastError = new OpenRouterProxyError(
          embeddedMsg,
          embeddedCode >= 400 && embeddedCode < 600 ? embeddedCode : 502,
          embeddedCode === 429 ? 'AI_RATE_LIMITED' : 'AI_UPSTREAM_FAILURE',
          true
        );
        break;
      }

      if (response.ok) {
        const content = payload?.choices?.[0]?.message?.content;
        const extracted =
          typeof content === 'string'
            ? content
            : Array.isArray(content)
            ? content.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('')
            : '';
        if (extracted.trim()) {
          return extracted;
        }
        lastError = new OpenRouterProxyError(
          'OpenRouter returned an empty response. Please try again.',
          502,
          'AI_EMPTY_RESPONSE',
          true
        );
        break;
      }

      const providerMessage = redactSensitiveTokens(
        String(
          payload?.error?.message ||
            (response.status === 502 || response.status === 503
              ? `OpenRouter AI gateway is temporarily unavailable (HTTP ${response.status}).`
              : response.status === 504
              ? 'OpenRouter AI gateway timed out (HTTP 504).'
              : `OpenRouter request failed (HTTP ${response.status}).`)
        )
      );
      if (response.status === 401 || response.status === 403) {
        throw new OpenRouterProxyError(
          'OpenRouter API key is invalid or unauthorized. Please check OPENROUTER_API_KEY in Vercel/Secrets.',
          401,
          'AI_AUTH_INVALID',
          false
        );
      }
      if (response.status === 429) {
        lastError = new OpenRouterProxyError(
          'OpenRouter free quota or rate limit was temporarily reached. Wait a moment, or add GEMINI_API_KEY in Settings > Secrets / Vercel Environment Variables.',
          429,
          'AI_RATE_LIMITED',
          true
        );
        const isFreeQuotaExhausted = /free-models-per-day/i.test(rawText);
        const remainingAreAllFree = candidates.slice(i + 1).every((c) => isFreeOpenRouterModel(c));
        if (i < candidates.length - 1 && !(isFreeQuotaExhausted && remainingAreAllFree)) break;
        throw lastError;
      }
      if (response.status === 402) {
        if (!retriedSmallerTokens && activeMaxTokens > 550 && /max_tokens|afford|fewer/i.test(rawText)) {
          retriedSmallerTokens = true;
          activeMaxTokens = 500;
          continue;
        }
        if (!isFreeModel) dropRemainingPaidCandidates();
        lastError = new OpenRouterProxyError(
          hasFileInput
            ? 'PDF upload analysis requires OpenRouter credits or GEMINI_API_KEY. Paste study text or upload an image instead.'
            : 'OpenRouter account has insufficient credits for paid models.',
          402,
          'AI_INSUFFICIENT_CREDITS',
          false
        );
        break;
      }
      lastError = new OpenRouterProxyError(
        providerMessage,
        response.status >= 500 ? response.status : 502,
        response.status === 504 || response.status === 408 ? 'AI_TIMEOUT' : 'AI_UPSTREAM_FAILURE',
        true
      );
      if (
        i < candidates.length - 1 &&
        (response.status === 400 ||
          response.status === 404 ||
          response.status === 408 ||
          response.status === 422 ||
          response.status >= 500)
      ) {
        break;
      }
      throw lastError;
    }

    if (i >= candidates.length - 1) {
      throw lastError;
    }
  }

  throw lastError;
}

function parseJsonArrayResponse(rawText: string): unknown[] {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start !== -1 && end > start) {
      try {
        const sliced = JSON.parse(cleaned.slice(start, end + 1));
        if (Array.isArray(sliced)) return sliced;
      } catch {}
    }
  }
  return [];
}

// Server-side scrypt hash store for first-run Mentor access code claim when MENTOR_ACCESS_CODE env is unset
let claimedMentorHash: { salt: string; hash: string } | null = null;
let claimedAdminHash: { salt: string; hash: string } | null = null;
const ADMIN_SESSION_SECRET =
  (process.env.ADMIN_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

function hashPasscode(passcode: string, salt?: string): { salt: string; hash: string } {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, useSalt, 64).toString('hex');
  return { salt: useSalt, hash: derived };
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createAdminSessionToken(): string {
  const exp = Date.now() + 4 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ scope: 'admin', exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminSessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!timingSafeCompare(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded?.scope === 'admin' && typeof decoded?.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function resolveLanguageInstruction(rawLang: unknown): string {
  switch (rawLang) {
    case 'ur':
      return 'Respond clearly in standard Urdu (اردو script) while keeping mathematical expressions, scientific symbols, units, and formulas accurate.';
    case 'ur-latn':
      return 'Respond in clear, natural Roman Urdu (Urdu written in Latin letters) while keeping mathematical expressions, scientific terms, and formulas clear.';
    case 'sd':
      return 'Respond strictly in pure, authentic standard Sindhi (سنڌي script using Sindhi words like آهي، ٿو، ڪري، ۾، ۽، جو، جي) — NEVER mix Urdu words (like میں، یہ، ہے) or unrelated scripts. Keep mathematical equations, algebraic steps, numbers, units, and scientific formulas accurate and legible alongside clear Sindhi explanations.';
    default:
      return '';
  }
}

function detectExplainLanguage(
  prompt: string,
  requestedLang: unknown,
  autoDetect = true,
  forceSindhi = false
): 'en' | 'ur' | 'ur-latn' | 'sd' {
  if (forceSindhi) return 'sd';

  const normalizedReq: 'en' | 'ur' | 'ur-latn' | 'sd' =
    requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn'
      ? requestedLang
      : 'en';

  if (autoDetect && prompt.trim()) {
    // Explicit user intent in prompt
    if (/\b(in\s+sindhi|sindhi\s+m[ei]n?|sindhi\s+translation|translate\s+to\s+sindhi)\b/i.test(prompt) || /سنڌي[ءَ]?\s*(۾|تي)/.test(prompt)) {
      return 'sd';
    }
    if (/\b(in\s+urdu|urdu\s+m[ei]n?|translate\s+to\s+urdu)\b/i.test(prompt) || /اردو\s*میں/.test(prompt)) {
      return 'ur';
    }
    // Distinct Sindhi Perso-Arabic letters (ڌ ڏ ڳ ڱ ڄ ڃ ڇ ڦ ڀ ٿ ٽ ٺ ڊ ڍ ڙ ڻ ڪ ۽ ه) or common Sindhi tokens
    const hasSindhiChars = /[ڌڏڳڱڄڃڇڦڀٿٽٺڊڍڙڻڪ۽ھ]/.test(prompt) || /(آهي|ٿو|ٿي|ڪريو|سمجهايو|ڳوليو|جيڪڏهن|هجي)/.test(prompt);
    if (hasSindhiChars) {
      return 'sd';
    }
    // Distinct Urdu markers when no Sindhi markers found
    const hasUrduChars = /[ےںٹڈڑ]/.test(prompt) || /(کیجئے|سمجھائیں|ہے|ہیں|میں|اور|کیا)/.test(prompt);
    if (hasUrduChars) {
      return 'ur';
    }
  }

  return normalizedReq;
}

const VALID_LAB_ASSISTANT_ACTIONS = new Set([
  'experiment-plan',
  'what-if',
  'lab-rescue',
  'practical-report',
  'viva-question',
  'viva-evaluate',
  'misconception-diagnose',
  'misconception-verify',
  'local-explorer',
  'teacher-assistant',
  'code-debug',
  'smart-exam',
]);

function isAllowedMimeType(mimeType: unknown): mimeType is string {
  if (typeof mimeType !== 'string') return false;
  return mimeType.startsWith('image/') || mimeType === 'application/pdf';
}

function formatAiError(err: unknown): {
  status: number;
  message: string;
  code: string;
  retryable: boolean;
} {
  if (err instanceof OpenRouterProxyError) {
    return {
      status: err.status,
      message: err.message,
      code: err.code,
      retryable: err.retryable,
    };
  }
  const raw = redactSensitiveTokens(err instanceof Error ? err.message : String(err));
  if (raw.includes('not configured') || raw.includes('Add OPENROUTER_API_KEY') || raw.includes('Add GEMINI_API_KEY')) {
    return { status: 503, message: raw, code: 'AI_NOT_CONFIGURED', retryable: false };
  }
  if (
    raw.includes('API_KEY_INVALID') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('invalid or unauthorized') ||
    raw.includes('401') ||
    raw.includes('403')
  ) {
    return {
      status: 401,
      message: 'AI API key is invalid or missing. Please verify OPENROUTER_API_KEY in Vercel/Secrets.',
      code: 'AI_AUTH_INVALID',
      retryable: false,
    };
  }
  if (raw.includes('insufficient credits') || raw.includes('402')) {
    return {
      status: 402,
      message: 'OpenRouter account has insufficient credits for this request.',
      code: 'AI_INSUFFICIENT_CREDITS',
      retryable: false,
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429') || raw.includes('quota temporarily exceeded')) {
    return {
      status: 429,
      message: 'AI request quota temporarily exceeded. Please wait a moment and try again.',
      code: 'AI_RATE_LIMITED',
      retryable: true,
    };
  }
  if (/timed out|timeout|TimeoutError|AbortError|504/i.test(raw)) {
    return {
      status: 504,
      message: 'The AI service timed out before completing your request. Please try again.',
      code: 'AI_TIMEOUT',
      retryable: true,
    };
  }
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|unreachable|network|502|503/i.test(raw)) {
    return {
      status: 503,
      message: 'AI service is temporarily unreachable. Please check your connection or retry shortly.',
      code: 'AI_UNREACHABLE',
      retryable: true,
    };
  }
  return {
    status: 502,
    message: raw || 'AI service encountered an unexpected error.',
    code: 'AI_UPSTREAM_FAILURE',
    retryable: true,
  };
}

function sendAiError(res: express.Response, err: unknown, routeTag: string) {
  const formatted = formatAiError(err);
  console.error(`[AI Proxy Error] ${routeTag} (${formatted.status} ${formatted.code}): ${formatted.message}`);
  return res.status(formatted.status).json({
    error: formatted.message,
    code: formatted.code,
    retryable: formatted.retryable,
  });
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Mentor verification endpoints (server-side only)
  app.get('/api/mentor/status', (_req, res) => {
    const envCode = (process.env.MENTOR_ACCESS_CODE || '').trim();
    res.json({
      configured: Boolean(envCode) || Boolean(claimedMentorHash),
      source: envCode ? 'env' : claimedMentorHash ? 'claimed' : 'unclaimed',
    });
  });

  app.post('/api/mentor/claim', (req, res) => {
    const envCode = (process.env.MENTOR_ACCESS_CODE || '').trim();
    if (envCode) {
      return res.status(409).json({ error: 'Mentor access code is already configured via environment secrets.' });
    }
    if (claimedMentorHash) {
      return res.status(409).json({ error: 'Mentor access code has already been claimed.' });
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (code.length < 6 || code.length > 64) {
      return res.status(400).json({ error: 'Access code must be between 6 and 64 characters.' });
    }
    claimedMentorHash = hashPasscode(code);
    return res.json({ verified: true });
  });

  app.post('/api/mentor/verify', (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!code) {
      return res.status(400).json({ error: 'Authorization code is required.' });
    }

    const envCode = (process.env.MENTOR_ACCESS_CODE || '').trim().toUpperCase();
    if (envCode) {
      const ok = timingSafeCompare(code, envCode);
      if (!ok) {
        return res.status(403).json({ error: 'Invalid authorization code.' });
      }
      return res.json({ verified: true });
    }

    if (!claimedMentorHash) {
      return res.status(409).json({ error: 'Mentor access code has not been set up yet.' });
    }

    const candidate = hashPasscode(code, claimedMentorHash.salt);
    if (!timingSafeCompare(candidate.hash, claimedMentorHash.hash)) {
      return res.status(403).json({ error: 'Invalid authorization code.' });
    }
    return res.json({ verified: true });
  });

  // Admin Panel verification endpoints (server-side only)
  app.get('/api/admin/status', (_req, res) => {
    const envCode = (process.env.ADMIN_ACCESS_CODE || '').trim();
    res.json({
      configured: Boolean(envCode) || Boolean(claimedAdminHash),
      source: envCode ? 'env' : claimedAdminHash ? 'claimed' : 'unclaimed',
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    const envCode = (process.env.ADMIN_ACCESS_CODE || '').trim();
    if (envCode) {
      return res.status(409).json({ error: 'Admin access code is already configured via environment secrets.' });
    }
    if (claimedAdminHash) {
      return res.status(409).json({ error: 'Admin access code has already been claimed.' });
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (code.length < 6 || code.length > 64) {
      return res.status(400).json({ error: 'Admin access code must be between 6 and 64 characters.' });
    }
    claimedAdminHash = hashPasscode(code);
    return res.json({ verified: true, token: createAdminSessionToken() });
  });

  app.post('/api/admin/verify', (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!code) {
      return res.status(400).json({ error: 'Admin access code is required.' });
    }

    const envCode = (process.env.ADMIN_ACCESS_CODE || '').trim().toUpperCase();
    if (envCode) {
      if (!timingSafeCompare(code, envCode)) {
        return res.status(403).json({ error: 'Invalid admin access code.' });
      }
      return res.json({ verified: true, token: createAdminSessionToken() });
    }

    if (!claimedAdminHash) {
      return res.status(409).json({ error: 'Admin access code has not been configured yet.' });
    }

    const candidate = hashPasscode(code, claimedAdminHash.salt);
    if (!timingSafeCompare(candidate.hash, claimedAdminHash.hash)) {
      return res.status(403).json({ error: 'Invalid admin access code.' });
    }
    return res.json({ verified: true, token: createAdminSessionToken() });
  });

  app.get('/api/admin/session', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !verifyAdminSessionToken(token)) {
      return res.status(401).json({ valid: false });
    }
    return res.json({ valid: true });
  });

  // AI provider status (boolean/metadata only, never exposes secrets)
  app.get('/api/health', (_req, res) => {
    const hasOpenRouter = Boolean(getOpenRouterKey());
    const hasGemini = Boolean(getGeminiKey());
    res.json({
      ok: true,
      service: 'learnova-api',
      configured: hasOpenRouter || hasGemini,
      providers: {
        openrouter: hasOpenRouter,
        gemini: hasGemini,
      },
    });
  });

  app.get('/api/ai/status', (_req, res) => {
    const hasOpenRouter = Boolean(getOpenRouterKey());
    const hasGemini = Boolean(getGeminiKey());
    res.json({
      configured: hasOpenRouter || hasGemini,
      provider: hasOpenRouter ? 'openrouter' : hasGemini ? 'gemini' : 'none',
      providers: {
        openrouter: hasOpenRouter,
        gemini: hasGemini,
      },
      openrouterModelMode: getConfiguredOpenRouterModel() ? 'custom' : 'default',
    });
  });

  // AI Chat endpoint
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      if (!message || message.length > 10000) {
        return res.status(400).json({ error: 'Message must be between 1 and 10,000 characters.' });
      }

      const langInstruction = resolveLanguageInstruction(req.body?.language);
      const systemPrompt =
        `You are EduAI, a friendly tutor on Learnova for Computer Science, Physics, Chemistry, Biology, Math, and Electrical Engineering. Always give SHORT, SIMPLE, easy-to-understand answers using everyday words and short sentences (3–6 lines or brief bullet points, around 60–140 words max unless the student explicitly asks for a full detailed breakdown). Avoid long intros or textbook jargon.${langInstruction ? ` ${langInstruction}` : ''}`;

      const normalizedHistory = rawHistory
        .filter((item: any) => item && (item.role === 'user' || item.role === 'model') && Array.isArray(item.parts))
        .slice(-20)
        .map((item: any) => ({
          role: item.role as 'user' | 'model',
          text: String(item.parts?.[0]?.text || '').slice(0, 8000),
        }));

      const text = await executeWithAiFallback(
        async () => {
          const messages: OpenRouterMessage[] = [
            { role: 'system', content: systemPrompt },
            ...normalizedHistory.map((item) => ({
              role: (item.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
              content: item.text,
            })),
            { role: 'user', content: message },
          ];
          return await callOpenRouter(messages, false, true, 550);
        },
        async () => {
          const ai = getGeminiClient();
          const chat = ai.chats.create({
            model: 'gemini-4-hydrogen',
            config: {
              systemInstruction: systemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
            history: normalizedHistory.map((item) => ({
              role: item.role,
              parts: [{ text: item.text }],
            })),
          });
          const response = await chat.sendMessage({ message });
          return response.text || '';
        }
      );

      return res.json({ text });
    } catch (err) {
      return sendAiError(res, err, '/api/ai/chat');
    }
  });

  // AI MCQ Generator (supports text and image/PDF, custom count 1-100)
  app.post('/api/ai/mcqs', async (req, res) => {
    try {
      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : undefined;
      const mimeType = req.body?.mimeType;
      const rawCount = Number(req.body?.count);
      const requestedCount = Number.isFinite(rawCount)
        ? Math.min(100, Math.max(1, Math.round(rawCount)))
        : 10;
      const excludeQuestions: string[] = Array.isArray(req.body?.excludeQuestions)
        ? req.body.excludeQuestions
            .filter((q: unknown): q is string => typeof q === 'string' && q.trim().length > 0)
            .slice(-60)
        : [];

      if (!content && !base64Data) {
        return res.status(400).json({ error: 'Provide text content or an uploaded document/image.' });
      }
      if (content.length > 20000) {
        return res.status(400).json({ error: 'Content must be 20,000 characters or fewer.' });
      }
      if (base64Data && !isAllowedMimeType(mimeType)) {
        return res.status(400).json({ error: 'Unsupported file type. Please upload an image or PDF.' });
      }

      const normalizeMcq = (item: any) => {
        if (!item || typeof item !== 'object') return null;
        const question = typeof item.question === 'string' ? item.question.trim() : '';
        const options = Array.isArray(item.options)
          ? item.options.map((o: unknown) => String(o ?? '').trim()).filter(Boolean).slice(0, 4)
          : [];
        if (!question || options.length < 2) return null;
        while (options.length < 4) {
          options.push(`Option ${options.length + 1}`);
        }
        const rawIdx = Number(item.correctIndex);
        const correctIndex = Number.isFinite(rawIdx)
          ? Math.min(3, Math.max(0, Math.round(rawIdx)))
          : 0;
        return { question, options, correctIndex };
      };

      const langInstruction = resolveLanguageInstruction(req.body?.language);
      const generateBatch = async (batchCount: number, avoidList: string[]) => {
        const avoidBlock =
          avoidList.length > 0
            ? `\n\nAvoid repeating or rephrasing any of these already-generated questions:\n- ${avoidList
                .slice(-30)
                .join('\n- ')}`
            : '';

        const promptText = `Generate exactly ${batchCount} distinct, challenging multiple-choice questions based on the following educational material${langInstruction ? ` (${langInstruction})` : ''}:\n\n${
          content || `Analyze the uploaded material and formulate ${batchCount} accurate MCQs.`
        }${avoidBlock}`;

        return await executeWithAiFallback(
          async () => {
            const userParts: OpenRouterContentPart[] = [];
            if (base64Data && mimeType) {
              userParts.push(buildOpenRouterAttachmentPart(base64Data, mimeType));
            }
            userParts.push({
              type: 'text',
              text: `${promptText}\n\nReturn ONLY a raw JSON array of ${batchCount} objects with keys: "question" (string), "options" (array of 4 strings), and "correctIndex" (integer 0-3). Do not include markdown fences or extra text.`,
            });

            const text = await callOpenRouter(
              [
                {
                  role: 'system',
                  content:
                    `You are an educational assessment expert. Respond strictly with valid JSON containing exactly ${batchCount} unique MCQs matching the requested schema.`,
                },
                { role: 'user', content: userParts },
              ],
              true
            );
            return parseJsonArrayResponse(text).map(normalizeMcq).filter(Boolean);
          },
          async () => {
            const ai = getGeminiClient();
            const parts: any[] = [];
            if (base64Data && mimeType) {
              parts.push({
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              });
            }
            parts.push({ text: promptText });

            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: { parts },
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                systemInstruction:
                  `You are an educational assessment expert. Always return exactly ${batchCount} unique multiple choice questions with 4 answer options each and a 0-based correctIndex (0 to 3).`,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      correctIndex: { type: Type.INTEGER },
                    },
                    required: ['question', 'options', 'correctIndex'],
                  },
                },
              },
            });

            return parseJsonArrayResponse(response.text || '[]').map(normalizeMcq).filter(Boolean);
          }
        );
      };

      const seen = new Set(excludeQuestions.map((q) => q.trim().toLowerCase()));
      const collected: Array<{ question: string; options: string[]; correctIndex: number }> = [];
      const avoid = [...excludeQuestions];

      let attempts = 0;
      const maxAttempts = Math.ceil(requestedCount / 20) + 2;
      while (collected.length < requestedCount && attempts < maxAttempts) {
        const remaining = requestedCount - collected.length;
        const batchSize = Math.min(25, remaining);
        const batch = await generateBatch(batchSize, avoid);
        let addedInPass = 0;
        for (const item of batch) {
          if (!item) continue;
          const key = item.question.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          collected.push(item);
          avoid.push(item.question);
          addedInPass++;
          if (collected.length >= requestedCount) break;
        }
        attempts++;
        if (addedInPass === 0 && batch.length === 0) break;
      }

      return res.json({ mcqs: collected.slice(0, requestedCount) });
    } catch (err) {
      return sendAiError(res, err, '/api/ai/mcqs');
    }
  });

  // AI Flashcards
  app.post('/api/ai/flashcards', async (req, res) => {
    try {
      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      if (!content || content.length > 20000) {
        return res.status(400).json({ error: 'Provide study content between 1 and 20,000 characters.' });
      }

      const flashcards = await executeWithAiFallback(
        async () => {
          const text = await callOpenRouter(
            [
              {
                role: 'system',
                content:
                  'You are an educational flashcard generator. Respond strictly with a raw JSON array of 10 objects, each having "front" (string) and "back" (string). Do not include markdown fences.',
              },
              {
                role: 'user',
                content: `Generate 10 educational flashcards from the provided content:\n\n${content}`,
              },
            ],
            true
          );
          return parseJsonArrayResponse(text);
        },
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Generate 10 educational flashcards from the provided content:\n\n${content}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    front: { type: Type.STRING },
                    back: { type: Type.STRING },
                  },
                  required: ['front', 'back'],
                },
              },
            },
          });
          return parseJsonArrayResponse(response.text || '[]');
        }
      );

      return res.json({ flashcards });
    } catch (err) {
      return sendAiError(res, err, '/api/ai/flashcards');
    }
  });

  // AI Notes
  app.post('/api/ai/notes', async (req, res) => {
    try {
      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      if (!content || content.length > 20000) {
        return res.status(400).json({ error: 'Provide study content between 1 and 20,000 characters.' });
      }

      const systemInstruction =
        'Create short, easy-to-read revision notes in simple everyday language. Use clean headings, crisp 1-line bullet points, and bold key terms (keep under ~220 words, no long paragraphs).';

      const text = await executeWithAiFallback(
        async () =>
          await callOpenRouter([
            { role: 'system', content: systemInstruction },
            { role: 'user', content: `Content:\n${content}` },
          ], false, true, 750),
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Content:\n${content}`,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
          return response.text || '';
        }
      );

      return res.json({ text });
    } catch (err) {
      return sendAiError(res, err, '/api/ai/notes');
    }
  });

  // AI Homework Solver, Math Numericals & Concept Explainer
  app.post('/api/ai/explain', async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const base64Image = typeof req.body?.base64Image === 'string' ? req.body.base64Image : undefined;
      const mimeType = req.body?.mimeType;
      const autoDetectLanguage = req.body?.autoDetectLanguage !== false;
      const translateToSindhi = req.body?.translateToSindhi === true;

      const defaultInstruction =
        'You are Learnova AI Tutor & Homework Solver. Explain concepts and solve math/science homework using SIMPLE, EASY words and SHORT clear steps (avoid long walls of text or unnecessary jargon). For math/numericals, use brief sections: Given, Formula, Short Steps, and Final Answer (bolded). For concepts or diagrams, give a plain 2-sentence overview + 3–5 quick bullet points. Format math cleanly with Unicode symbols (×, ÷, √, ², ³, ±, π, (a / b)) without raw $...$ LaTeX delimiters. Only include a simple SVG diagram (viewBox="0 0 560 320") inside ```svg when a visual genuinely helps. Do NOT output ```mermaid blocks.';
      const instruction =
        typeof req.body?.instruction === 'string' && req.body.instruction.trim()
          ? req.body.instruction.trim().slice(0, 2000)
          : defaultInstruction;

      if (!prompt && !base64Image) {
        return res.status(400).json({ error: 'Provide a homework question, math problem, or upload an image/PDF.' });
      }
      if (prompt.length > 20000) {
        return res.status(400).json({ error: 'Prompt must be 20,000 characters or fewer.' });
      }
      if (base64Image && !isAllowedMimeType(mimeType)) {
        return res.status(400).json({ error: 'Unsupported file type. Please upload an image or PDF.' });
      }

      const detectedLanguage = detectExplainLanguage(
        prompt,
        req.body?.language,
        autoDetectLanguage,
        translateToSindhi
      );
      const langInstruction = resolveLanguageInstruction(detectedLanguage);
      const mathCleanRule =
        'Keep explanations concise, plain, and easy to follow. Format math with clean symbols (×, ÷, √, ², ³, ±, π, (a / b)) without raw $...$ LaTeX dollar signs.';
      const finalInstruction = langInstruction
        ? `CRITICAL OUTPUT LANGUAGE RULE: ${langInstruction} Even if the user prompt, equations, or uploaded worksheet/diagram image are in English, write ALL section headings, explanations, and step commentary in that target language (translate headings naturally). ${mathCleanRule}\n\n${instruction}\n\nREMINDER: ${langInstruction}`
        : `${instruction}\n\n${mathCleanRule}`;

      const basePrompt =
        prompt ||
        'Examine the uploaded image or document. Solve any math/homework problem in short, easy steps, or explain the concept/diagram simply with clear bullet points.';
      const finalPrompt =
        detectedLanguage === 'sd'
          ? `[Output Language: Pure Standard Sindhi (سنڌي script) — translate all headings and explanations into simple Sindhi while keeping math equations/numbers exact]\n\n${basePrompt}`
          : detectedLanguage === 'ur'
          ? `[Output Language: Standard Urdu (اردو script) — translate all headings and explanations into simple Urdu while keeping math equations/numbers exact]\n\n${basePrompt}`
          : detectedLanguage === 'ur-latn'
          ? `[Output Language: Clear Roman Urdu — write explanations in simple Roman Urdu while keeping math equations exact]\n\n${basePrompt}`
          : basePrompt;

      const text = await executeWithAiFallback(
        async () => {
          const userParts: OpenRouterContentPart[] = [];
          if (base64Image && mimeType) {
            userParts.push(buildOpenRouterAttachmentPart(base64Image, mimeType));
          }
          userParts.push({ type: 'text', text: finalPrompt });
          return await callOpenRouter([
            { role: 'system', content: finalInstruction },
            { role: 'user', content: userParts },
          ], false, true, 1000);
        },
        async () => {
          const ai = getGeminiClient();
          const parts: any[] = [];
          if (base64Image && mimeType) {
            parts.push({
              inlineData: {
                mimeType,
                data: base64Image,
              },
            });
          }
          parts.push({ text: finalPrompt });

          let lastErr: unknown;
          for (const model of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']) {
            try {
              const response = await ai.models.generateContent({
                model,
                contents: { parts },
                config: {
                  ...(model === 'gemini-4-hydrogen'
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                    : {}),
                  systemInstruction: finalInstruction,
                },
              });
              const out = (response.text || '').trim();
              if (out) return out;
            } catch (err) {
              lastErr = err;
            }
          }
          throw lastErr || new Error('Gemini explainer failed to produce an answer.');
        }
      );

      return res.json({ text, detectedLanguage });
    } catch (err) {
      return sendAiError(res, err, '/api/ai/explain');
    }
  });

  // Sindhi Question (Text or Voice Audio) -> Sindhi Topic Explanation + Spoken Narration Script
  app.post('/api/ai/sindhi-explain', async (req, res) => {
    try {
      const typedQuestion = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const audioMimeType = typeof req.body?.audioMimeType === 'string' ? req.body.audioMimeType.trim() : '';
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 80) : 'General Science';
      const grade = typeof req.body?.grade === 'string' ? req.body.grade.trim().slice(0, 40) : 'Class 9–10';

      if (!typedQuestion && !audioBase64) {
        return res.status(400).json({ error: 'Please type a Sindhi question or record your voice question.' });
      }
      if (typedQuestion.length > 4000) {
        return res.status(400).json({ error: 'Question must be 4,000 characters or fewer.' });
      }
      if (audioBase64 && !/^audio\/(wav|x-wav|wave|webm|mp3|mpeg|ogg|mp4|m4a)$/i.test(audioMimeType)) {
        return res.status(400).json({ error: 'Unsupported audio recording format.' });
      }

      let resolvedQuestion = typedQuestion;

      // Step 1: Transcribe recorded Sindhi audio if voice input was provided
      if (audioBase64) {
        const cleanAudioBase64 = audioBase64.replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '');
        const audioFormat = audioMimeType.split('/')[1]?.replace('x-wav', 'wav').replace('wave', 'wav').replace('mpeg', 'mp3') || 'wav';

        resolvedQuestion = await executeWithAiFallback(
          async () => {
            if (audioFormat !== 'wav' && audioFormat !== 'mp3') {
              throw new Error('OpenRouter audio input requires WAV or MP3 format.');
            }
            const text = await callOpenRouter(
              [
                {
                  role: 'system',
                  content:
                    'You are a Sindhi speech transcriber for students. Transcribe the spoken question faithfully in standard Sindhi script (سنڌي). Output ONLY the transcribed question text.',
                },
                {
                  role: 'user',
                  content: [
                    {
                      type: 'input_audio',
                      input_audio: {
                        data: cleanAudioBase64,
                        format: audioFormat as 'wav' | 'mp3',
                      },
                    } as any,
                    {
                      type: 'text',
                      text: typedQuestion
                        ? `Transcribe this Sindhi student voice question accurately. Context hint: ${typedQuestion}`
                        : 'Transcribe this Sindhi student voice question accurately in standard Sindhi script (سنڌي).',
                    },
                  ],
                },
              ],
              false,
              true,
              350
            );
            return text.trim();
          },
          async () => {
            const ai = getGeminiClient();
            const audioPart = {
              inlineData: {
                mimeType: audioMimeType || 'audio/wav',
                data: cleanAudioBase64,
              },
            };
            const promptPart = {
              text: 'Transcribe the student question from this audio accurately into standard Sindhi script (سنڌي). If scientific English words are mixed in, write them cleanly inside the Sindhi question. Return only the transcribed question.',
            };
            let lastErr: unknown;
            for (const audioModel of ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']) {
              try {
                const transcribeRes = await ai.models.generateContent({
                  model: audioModel,
                  contents: { parts: [audioPart, promptPart] },
                });
                const t = (transcribeRes.text || '').trim();
                if (t) return t;
              } catch (err) {
                lastErr = err;
              }
            }
            throw lastErr || new Error('Gemini audio transcription failed.');
          }
        );

        if (!resolvedQuestion) {
          return res.status(422).json({
            error: 'Could not clearly hear a question from your recording. Please try speaking closer to the microphone or type your question.',
          });
        }
      }

      // Step 2: Generate complete Sindhi explanation + natural spoken narration script
      const parseExplanationJson = (rawText: string) => {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        const tryParse = (candidate: string) => {
          try {
            const obj = JSON.parse(candidate);
            if (obj && typeof obj === 'object') return obj;
          } catch {}
          return null;
        };
        let parsed = tryParse(cleaned);
        if (!parsed) {
          const start = cleaned.indexOf('{');
          const end = cleaned.lastIndexOf('}');
          if (start !== -1 && end > start) {
            parsed = tryParse(cleaned.slice(start, end + 1));
          }
        }
        return {
          topicTitle:
            typeof parsed?.topicTitle === 'string' && parsed.topicTitle.trim()
              ? parsed.topicTitle.trim()
              : resolvedQuestion.slice(0, 80),
          detectedQuestion:
            typeof parsed?.detectedQuestion === 'string' && parsed.detectedQuestion.trim()
              ? parsed.detectedQuestion.trim()
              : resolvedQuestion,
          explanation:
            typeof parsed?.explanation === 'string' && parsed.explanation.trim()
              ? parsed.explanation.trim()
              : rawText.trim(),
          spokenScript:
            typeof parsed?.spokenScript === 'string' && parsed.spokenScript.trim()
              ? parsed.spokenScript.trim()
              : rawText.replace(/[#*`>$_]+/g, ' ').trim().slice(0, 2200),
          keyTakeaways: Array.isArray(parsed?.keyTakeaways)
            ? parsed.keyTakeaways.map((item: unknown) => String(item ?? '').trim()).filter(Boolean).slice(0, 5)
            : [],
          suggestedLabSubject:
            typeof parsed?.suggestedLabSubject === 'string' &&
            ['physics', 'chemistry', 'biology', 'math', 'computer', 'electrical'].includes(
              parsed.suggestedLabSubject.trim().toLowerCase()
            )
              ? parsed.suggestedLabSubject.trim().toLowerCase()
              : '',
        };
      };

      const systemPrompt = `You are Ustad Learnova, an expert STEM teacher fluent in authentic standard Sindhi (سنڌي script). A ${grade} student asked a question in ${subject}.
Write strictly in pure standard Sindhi (سنڌي) using proper Sindhi words (آهي، ٿو، ڪري، ۾، ۽، جو، جي) — NEVER mix Urdu words (like میں، یہ، ہے) or any non-Sindhi/Chinese characters. Keep responses focused and crisp. Return ONLY valid JSON matching these fields:
- "topicTitle": Short topic title in Sindhi script (max 10 words).
- "detectedQuestion": Clean restatement of the student's question in Sindhi script.
- "explanation": Clear, thorough explanation of the whole topic in standard Sindhi script (سنڌي) with 2–3 brief Markdown headings, an everyday real-life example, and key formula (around 100–160 words).
- "spokenScript": A warm, natural 80–130 word spoken lecture in standard Sindhi script (سنڌي) explaining the whole topic aloud for Text-to-Speech. Plain Sindhi sentences only: NO Markdown (#, *, -), NO bullet numbers, and spell formulas in natural Sindhi words.
- "keyTakeaways": Array of 3 short one-line takeaways in Sindhi script.
- "suggestedLabSubject": One of "physics", "chemistry", "biology", "math", "computer", "electrical", or "" if none fits.`;

      const userPrompt = `Student Question (${subject}, ${grade}):\n${resolvedQuestion}`;

      const runGeminiSindhi = async () => {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: userPrompt,
          config: {
            systemInstruction: systemPrompt,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                topicTitle: { type: Type.STRING },
                detectedQuestion: { type: Type.STRING },
                explanation: { type: Type.STRING },
                spokenScript: { type: Type.STRING },
                keyTakeaways: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                suggestedLabSubject: { type: Type.STRING },
              },
              required: ['topicTitle', 'detectedQuestion', 'explanation', 'spokenScript', 'keyTakeaways'],
            },
          },
        });
        return parseExplanationJson(response.text || '{}');
      };

      const runOpenRouterSindhi = async () => {
        const text = await callOpenRouter(
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          true,
          true
        );
        return parseExplanationJson(text);
      };

      let result;
      if (getGeminiKey()) {
        try {
          result = await runGeminiSindhi();
        } catch (geminiErr) {
          if (getOpenRouterKey()) {
            result = await runOpenRouterSindhi();
          } else {
            throw geminiErr;
          }
        }
      } else {
        result = await runOpenRouterSindhi();
      }

      return res.json(result);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/sindhi-explain');
    }
  });

  // Server-side Neural Voice TTS (Gemini TTS v1alpha/v1beta + OpenRouter gpt-audio-mini fallback)
  app.post('/api/ai/tts', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 5000) {
        return res.status(400).json({ error: 'Voice text must be between 1 and 5,000 characters.' });
      }
      const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
      const requestedVoice = typeof req.body?.voiceName === 'string' ? req.body.voiceName.trim() : 'Kore';
      const voiceName = allowedVoices.has(requestedVoice) ? requestedVoice : 'Kore';
      const style =
        typeof req.body?.style === 'string' && req.body.style.trim()
          ? req.body.style.trim().slice(0, 200)
          : 'Warm, clear, patient Sindhi STEM teacher explaining a complete topic aloud to a student.';

      const geminiKey = getGeminiKey();
      const openRouterKey = getOpenRouterKey();
      if (!geminiKey && !openRouterKey) {
        return res.status(503).json({
          error: 'AI API key is not configured. Add OPENROUTER_API_KEY or GEMINI_API_KEY in Settings > Secrets.',
        });
      }

      const errors: string[] = [];

      const normalizeTtsAudio = (base64Data: string, rawMimeType?: string): { audioBase64: string; mimeType: string } => {
        const mime = String(rawMimeType || 'audio/wav').trim();
        const lower = mime.toLowerCase();
        const rawBuf = Buffer.from(base64Data, 'base64');

        // Soft-knee RMS loudness maximizer so spoken voices sound punchy, forward, and energetic without clipping
        const boostWavPcm = (wavBuf: Buffer): Buffer => {
          if (wavBuf.length <= 44 || wavBuf.subarray(0, 4).toString('ascii') !== 'RIFF') return wavBuf;
          const audioFormat = wavBuf.readUInt16LE(20);
          const bitsPerSample = wavBuf.readUInt16LE(34);
          if (audioFormat !== 1 || bitsPerSample !== 16) return wavBuf;

          let sumSq = 0;
          const sampleCount = Math.floor((wavBuf.length - 44) / 2);
          if (sampleCount < 100) return wavBuf;
          for (let i = 44; i + 1 < wavBuf.length; i += 2) {
            const s = wavBuf.readInt16LE(i) / 32768;
            sumSq += s * s;
          }
          const rms = Math.sqrt(sumSq / sampleCount);
          if (rms < 0.012 || rms >= 0.24) return wavBuf;

          const gain = Math.min(2.5, 0.25 / rms);
          if (gain <= 1.08) return wavBuf;

          const out = Buffer.from(wavBuf);
          for (let i = 44; i + 1 < out.length; i += 2) {
            const x = (out.readInt16LE(i) / 32768) * gain;
            const limited =
              Math.abs(x) <= 0.85
                ? x
                : Math.sign(x) * (0.85 + 0.14 * Math.tanh((Math.abs(x) - 0.85) / 0.14));
            out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(limited * 32767))), i);
          }
          return out;
        };

        // Never double-wrap a buffer that already carries a complete RIFF/WAVE header
        if (rawBuf.length >= 12 && rawBuf.subarray(0, 4).toString('ascii') === 'RIFF') {
          const normalized = boostWavPcm(rawBuf);
          return {
            audioBase64: normalized === rawBuf ? base64Data : normalized.toString('base64'),
            mimeType: 'audio/wav',
          };
        }
        if (lower.includes('pcm') || lower.includes('l16') || (!lower.includes('wav') && !lower.includes('mp3') && !lower.includes('mpeg') && !lower.includes('ogg') && !lower.includes('aac'))) {
          const rateMatch = lower.match(/rate=(\d+)/);
          const sampleRate = rateMatch ? Math.min(96000, Math.max(8000, Number(rateMatch[1]))) : 24000;
          const header = Buffer.alloc(44);
          header.write('RIFF', 0);
          header.writeUInt32LE(36 + rawBuf.length, 4);
          header.write('WAVE', 8);
          header.write('fmt ', 12);
          header.writeUInt32LE(16, 16);
          header.writeUInt16LE(1, 20);
          header.writeUInt16LE(1, 22);
          header.writeUInt32LE(sampleRate, 24);
          header.writeUInt32LE(sampleRate * 2, 28);
          header.writeUInt16LE(2, 32);
          header.writeUInt16LE(16, 34);
          header.write('data', 36);
          header.writeUInt32LE(rawBuf.length, 40);
          const wavBuf = boostWavPcm(Buffer.concat([header, rawBuf]));
          return {
            audioBase64: wavBuf.toString('base64'),
            mimeType: 'audio/wav',
          };
        }
        return { audioBase64: base64Data, mimeType: mime };
      };

      const ttsCacheKey = text.length <= 650 ? `v7::${voiceName}::${text}` : '';
      if (ttsCacheKey && ttsResponseCache.has(ttsCacheKey)) {
        const cached = ttsResponseCache.get(ttsCacheKey)!;
        return res.json(cached);
      }

      const saveTtsCache = (result: { audioBase64: string; mimeType: string; voiceName: string; provider?: string }) => {
        if (!ttsCacheKey) return;
        if (result.provider === 'google-translate-tts') return;
        if (ttsResponseCache.size >= 250) {
          const oldestKey = ttsResponseCache.keys().next().value;
          if (oldestKey) ttsResponseCache.delete(oldestKey);
        }
        ttsResponseCache.set(ttsCacheKey, result);
      };

      const hasArabicScript = /[\u0600-\u06FF]/.test(text);
      const isSindhiText =
        hasArabicScript &&
        (/[ڇڄڳٻڏٺڻڦڪ۽ڙڃڱڀٿڌڍ]/.test(text) ||
          /(سنڌي|آهي|آھي|آهيان|آھیان|ٿو|ٿا|۾|سان|تنهنجو|تُنھنجو|پنهنجو|پَنھنجو|سگهين|سَگھين|اَئين|ڏِس|ڳالهه|ٻُڌ|پڙهائي|اسان|توهان)/.test(
            text
          ));
      const isUrduText = hasArabicScript && !isSindhiText;
      const effectiveStyle = isSindhiText
        ? 'Energetic, fast-talking young Sindhi friend from Sindh speaking pure Sindhi (سنڌي, NOT Urdu or Arabic). Pronounce every Sindhi word crisply at an upbeat, cheerful, lively pace with bright excitement!'
        : isUrduText
          ? 'Super energetic, fast-paced, hyped 14-year-old Pakistani teenage best friend speaking lively native Pakistani Urdu with bright excitement, joyful pitch, and zero slow pauses!'
          : /roman urdu/i.test(style)
            ? 'Super energetic, fast-paced, hyped 14-year-old Pakistani teenage best friend speaking lively Pakistani Urdu with bright excitement and zero slow pauses!'
            : voiceName === 'Puck'
              ? 'Super energetic, fast-talking, excited teenage cartoon study buddy speaking at a brisk lively pace with bright enthusiasm and zero slow pauses!'
              : style;

      const withTtsTimeout = async <T>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            promise,
            new Promise<T>((_, reject) => {
              timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      // 1. Try Gemini 3.8 TTS models first (expressive flagship Voice Design first for Lumi / short speech; lite first for long lectures)
      if (
        geminiKey &&
        (!openRouterKey || Date.now() >= geminiAuthCooldownUntil) &&
        Date.now() >= geminiTtsRateLimitUntil
      ) {
        const ttsClient = getSharedGeminiTtsClient();
        const expressiveAttempt: { label: string; run: () => Promise<{ audioBase64: string; mimeType: string } | null> } = {
          label: 'gemini-3.8-flash-tts',
          run: async () => {
            const r = await withTtsTimeout(
              ttsClient.models.generateContent({
                model: 'gemini-3.8-flash-tts',
                contents: [
                  {
                    role: 'user',
                    parts: [{ text, speechMetadata: { style: effectiveStyle } } as any],
                  },
                ],
                config: {
                  responseModalities: ['AUDIO'],
                  speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
                },
              }),
              8000,
              'gemini-3.8-flash-tts'
            );
            const part = r.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
            return part?.inlineData?.data
              ? normalizeTtsAudio(part.inlineData.data, part.inlineData.mimeType)
              : null;
          },
        };
        const liteAttempt: { label: string; run: () => Promise<{ audioBase64: string; mimeType: string } | null> } = {
          label: 'gemini-3.8-flash-lite-tts',
          run: async () => {
            const r = await withTtsTimeout(
              ttsClient.models.generateContent({
                model: 'gemini-3.8-flash-lite-tts',
                contents: [
                  {
                    role: 'user',
                    parts: [{ text, speechMetadata: { style: effectiveStyle } } as any],
                  },
                ],
                config: {
                  responseModalities: ['AUDIO'],
                  speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
                },
              }),
              5500,
              'gemini-3.8-flash-lite-tts'
            );
            const part = r.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
            return part?.inlineData?.data
              ? normalizeTtsAudio(part.inlineData.data, part.inlineData.mimeType)
              : null;
          },
        };
        const previewAttempt: { label: string; run: () => Promise<{ audioBase64: string; mimeType: string } | null> } = {
          label: 'gemini-2.5-flash-preview-tts',
          run: async () => {
            const r = await withTtsTimeout(
              ttsClient.models.generateContent({
                model: 'gemini-2.5-flash-preview-tts',
                contents: `${effectiveStyle}:\n\n${text}`,
                config: {
                  responseModalities: ['AUDIO'],
                  speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
                },
              }),
              6500,
              'gemini-2.5-flash-preview-tts'
            );
            const part = r.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
            return part?.inlineData?.data
              ? normalizeTtsAudio(part.inlineData.data, part.inlineData.mimeType)
              : null;
          },
        };

        const preferExpressive = voiceName === 'Puck' || text.length <= 900;
        const geminiTtsModels = preferExpressive
          ? [expressiveAttempt, liteAttempt, previewAttempt]
          : [liteAttempt, expressiveAttempt, previewAttempt];

        const nowMs = Date.now();
        let geminiQuotaHits = 0;
        let sawTransientBurst = false;
        let authAborted = false;
        for (const attempt of geminiTtsModels) {
          const skipUntil = geminiTtsModelCooldownUntil.get(attempt.label) || 0;
          if (nowMs < skipUntil) continue;
          try {
            const result = await attempt.run();
            if (result?.audioBase64) {
              const payload = {
                audioBase64: result.audioBase64,
                mimeType: result.mimeType,
                voiceName,
                provider: attempt.label,
              };
              saveTtsCache(payload);
              return res.json(payload);
            }
            errors.push(`${attempt.label}: empty audio payload`);
          } catch (e) {
            if (isGeminiAuthFailure(e)) {
              authAborted = true;
              geminiAuthCooldownUntil = Date.now() + 2 * 60 * 1000;
              errors.push(`${attempt.label}: ${e instanceof Error ? e.message : String(e)}`);
              break;
            }
            const errMsg = e instanceof Error ? e.message : String(e);
            if (/429|RESOURCE_EXHAUSTED|exceeded your current quota|503|UNAVAILABLE/i.test(errMsg)) {
              geminiQuotaHits += 1;
              sawTransientBurst = true;
              geminiTtsModelCooldownUntil.set(attempt.label, Date.now() + 2500);
              errors.push(`${attempt.label}: ${errMsg}`);
              continue;
            }
            if (/NOT_FOUND|404|is not found|not supported for generateContent/i.test(errMsg)) {
              geminiTtsModelCooldownUntil.set(attempt.label, Date.now() + 10 * 60 * 1000);
            }
            errors.push(`${attempt.label}: ${errMsg}`);
          }
        }

        // Single brief 1.5s retry on lite model if burst 429/503 hit before falling back
        if (!authAborted && sawTransientBurst) {
          await new Promise((r) => setTimeout(r, 1500));
          try {
            const retryResult = await liteAttempt.run();
            if (retryResult?.audioBase64) {
              geminiTtsModelCooldownUntil.delete(liteAttempt.label);
              const payload = {
                audioBase64: retryResult.audioBase64,
                mimeType: retryResult.mimeType,
                voiceName,
                provider: liteAttempt.label,
              };
              saveTtsCache(payload);
              return res.json(payload);
            }
          } catch (retryErr) {
            errors.push(`retry-lite: ${retryErr instanceof Error ? retryErr.message : String(retryErr)}`);
          }
        }

        if (geminiQuotaHits >= geminiTtsModels.length) {
          geminiTtsRateLimitUntil = Date.now() + 2500;
        }
      }

      // 2. Fast single-shot fallback to OpenRouter audio output model (7.5s max so we fail over quickly to browser TTS)
      let needsBrowserTtsFallback = false;
      if (openRouterKey) {
        if (Date.now() < openRouterAudioCooldownUntil) {
          needsBrowserTtsFallback = true;
        } else {
          const openAiVoiceMap: Record<string, string> = {
            Kore: 'nova',
            Zephyr: 'shimmer',
            Puck: 'echo',
            Charon: 'onyx',
            Fenrir: 'ash',
          };
          const appUrl =
            (process.env.APP_URL || '').trim() ||
            (process.env.VERCEL_PROJECT_PRODUCTION_URL
              ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
              : '') ||
            'https://learnova-labs.vercel.app';
          const cappedAudioTokens = Math.min(800, Math.max(120, Math.ceil(text.length * 3.5)));

          try {
            const orRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${openRouterKey}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': appUrl,
                'X-Title': 'LearNova',
              },
              body: JSON.stringify({
                model: 'openai/gpt-audio-mini',
                temperature: 0.1,
                max_tokens: cappedAudioTokens,
                modalities: ['text', 'audio'],
                audio: {
                  voice: openAiVoiceMap[voiceName] || 'echo',
                  format: 'wav',
                },
                messages: [
                  {
                    role: 'system',
                    content: `You are a verbatim Text-to-Speech synthesizer. ${effectiveStyle}. Read ONLY the exact user text word-for-word with zero extra commentary.`,
                  },
                  {
                    role: 'user',
                    content: text,
                  },
                ],
              }),
              signal: AbortSignal.timeout(7500),
            });
            const rawAudioText = await orRes.text().catch(() => '');
            const payload = parseJsonSafe(rawAudioText);
            const audioData = payload?.choices?.[0]?.message?.audio?.data;
            if (orRes.ok && !payload?.error && typeof audioData === 'string' && audioData.trim()) {
              const out = {
                audioBase64: audioData.trim(),
                mimeType: 'audio/wav',
                voiceName,
                provider: 'openrouter-gpt-audio-mini',
              };
              saveTtsCache(out);
              return res.json(out);
            }
            const errMsg = redactSensitiveTokens(
              String(payload?.error?.message || `OpenRouter audio status ${orRes.status}`)
            );
            if (orRes.status === 401 || orRes.status === 403) {
              throw new OpenRouterProxyError(
                'OpenRouter API key is invalid or unauthorized. Please verify OPENROUTER_API_KEY.',
                401,
                'AI_AUTH_INVALID',
                false
              );
            }
            needsBrowserTtsFallback = true;
            errors.push(errMsg);
            if (orRes.status === 402 || /balance|credits|paid account/i.test(errMsg)) {
              openRouterAudioCooldownUntil = Date.now() + 10 * 60 * 1000;
            }
          } catch (e) {
            if (e instanceof OpenRouterProxyError && (e.status === 401 || e.status === 403)) throw e;
            needsBrowserTtsFallback = true;
            const netErr = classifyNetworkError(e, 'OpenRouter Audio');
            errors.push(netErr.message);
          }
        }
      }

      // 3. Reliable fast server-side MP3 TTS fallback so every menu intro speaks cleanly even during Gemini 429 quota limits
      const synthesizeGoogleTranslateMp3 = async (): Promise<{
        audioBase64: string;
        mimeType: string;
        voiceName: string;
        provider: string;
        fallbackDetail?: string;
      } | null> => {
        const tl = isUrduText || isSindhiText || /roman urdu/i.test(style) ? 'ur' : 'en';
        let ttsInput = text.replace(/\s+/g, ' ').trim();
        if (isSindhiText) {
          ttsInput = ttsInput
            .replace(/۽/g, 'اَئين')
            .replace(/۾/g, 'مَیں')
            .replace(/آهيان/g, 'آہیاں')
            .replace(/آهي/g, 'آہے')
            .replace(/اسان/g, 'اَساں')
            .replace(/توهان/g, 'تُوہاں')
            .replace(/منهنجو/g, 'مُہنجو')
            .replace(/پڙهائي/g, 'پَڑھائی')
            .replace(/هتي/g, 'ہِتے')
            .replace(/هجي/g, 'ہُجے')
            .replace(/ڪيئن/g, 'کِئیں')
            .replace(/ٺاهي/g, 'ٹاہے')
            .replace(/وٺ/g, 'وَٹھ')
            .replace(/گڏ/g, 'گَد')
            .replace(/\bجي\b/g, 'جے')
            .replace(/\bتي\b/g, 'تے')
            .replace(/\bبه\b/g, 'بِہ')
            .replace(/\bته\b/g, 'تَہ')
            .replace(/ڏس/g, 'دِس')
            .replace(/ڪر/g, 'کَر')
            .replace(/سگهين/g, 'سگھیں')
            .replace(/سگهن/g, 'سگھن')
            .replace(/تنهنجو/g, 'تُہنجو')
            .replace(/پنهنجو/g, 'پَہنجو')
            .replace(/ٿو/g, 'تھو')
            .replace(/ٿا/g, 'تھا')
            .replace(/ٿي/g, 'تھی')
            .replace(/ڙ/g, 'ڑ')
            .replace(/ڀ/g, 'بھ')
            .replace(/ڌ/g, 'دھ')
            .replace(/ڍ/g, 'ڈھ')
            .replace(/ڃ/g, 'نج')
            .replace(/ڱ/g, 'نگ')
            .replace(/ڇ/g, 'چھ')
            .replace(/ڄ/g, 'ج')
            .replace(/ڳ/g, 'گ')
            .replace(/ٻ/g, 'ب')
            .replace(/ڏ/g, 'د')
            .replace(/ٺ/g, 'ٹھ')
            .replace(/ڻ/g, 'ن')
            .replace(/ڦ/g, 'پھ')
            .replace(/ڪ/g, 'ک')
            .replace(/ھ/g, 'ہ');
        }
        // Strip isolated Latin runs inside Urdu/Sindhi speech so TTS never shifts to English pronunciation mid-sentence
        if (tl === 'ur' && hasArabicScript) {
          ttsInput = ttsInput.replace(/\b[A-Za-z0-9_]+\b/g, ' ').replace(/\s+/g, ' ').trim();
        }
        if (!ttsInput) return null;

        const chunks: string[] = [];
        const rawSegments = ttsInput.split(/(?<=[۔!?.,،\n])\s+/);
        let current = '';
        const pushWrapped = (piece: string) => {
          const trimmed = piece.trim();
          if (!trimmed) return;
          if (trimmed.length <= 175) {
            chunks.push(trimmed);
            return;
          }
          const words = trimmed.split(/\s+/);
          let sub = '';
          for (const w of words) {
            if ((sub ? sub.length + 1 : 0) + w.length <= 175) {
              sub = sub ? `${sub} ${w}` : w;
            } else {
              if (sub) chunks.push(sub);
              sub = w.slice(0, 175);
            }
          }
          if (sub) chunks.push(sub);
        };

        for (const seg of rawSegments) {
          const s = seg.trim();
          if (!s) continue;
          if ((current ? current.length + 1 : 0) + s.length <= 175) {
            current = current ? `${current} ${s}` : s;
          } else {
            if (current) pushWrapped(current);
            if (s.length <= 175) {
              current = s;
            } else {
              pushWrapped(s);
              current = '';
            }
          }
        }
        if (current) pushWrapped(current);
        if (chunks.length === 0) return null;

        const mp3Buffers: Buffer[] = [];
        for (let i = 0; i < chunks.length; i += 4) {
          const batch = chunks.slice(i, i + 4);
          const results = await Promise.all(
            batch.map(async (chunkText) => {
              const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(
                chunkText
              )}`;
              const r = await fetch(url, {
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                },
                signal: AbortSignal.timeout(4500),
              });
              if (!r.ok) {
                throw new Error(`Google TTS status ${r.status}`);
              }
              const ct = (r.headers.get('content-type') || '').toLowerCase();
              if (!ct.includes('audio')) {
                throw new Error(`Unexpected Google TTS content-type: ${ct}`);
              }
              const arr = await r.arrayBuffer();
              return Buffer.from(arr);
            })
          );
          mp3Buffers.push(...results);
        }

        const merged = Buffer.concat(mp3Buffers);
        if (merged.length < 128) return null;
        return {
          audioBase64: merged.toString('base64'),
          mimeType: 'audio/mpeg',
          voiceName,
          provider: 'google-translate-tts',
          fallbackDetail: errors.length
            ? redactSensitiveTokens(
                errors.map((e) => e.replace(/\s+/g, ' ').slice(0, 95)).join(' || ')
              ).slice(0, 320)
            : undefined,
        };
      };

      try {
        const gttsPayload = await synthesizeGoogleTranslateMp3();
        if (gttsPayload?.audioBase64) {
          return res.json(gttsPayload);
        }
      } catch (gttsErr) {
        errors.push(
          `google-translate-tts: ${gttsErr instanceof Error ? gttsErr.message : String(gttsErr)}`
        );
      }

      if (needsBrowserTtsFallback || !geminiKey) {
        return res.json({
          audioBase64: '',
          mimeType: '',
          voiceName,
          fallbackMode: 'browser-tts',
          fallbackDetail: redactSensitiveTokens(errors.slice(0, 3).join(' | ')).slice(0, 240),
          notice:
            'Playing with built-in browser voice (add GEMINI_API_KEY or $0.50+ OpenRouter balance for cloud studio voice).',
        });
      }

      throw new Error(errors[errors.length - 1] || 'Voice synthesis failed across configured providers.');
    } catch (err) {
      return sendAiError(res, err, '/api/ai/tts');
    }
  });

  // AI Study Planner: Daily study checklist tailored to upcoming exams and weak subjects
  app.post('/api/ai/study-planner', async (req, res) => {
    try {
      const rawExams = Array.isArray(req.body?.exams) ? req.body.exams.slice(0, 15) : [];
      const rawWeakSubjects = Array.isArray(req.body?.weakSubjects) ? req.body.weakSubjects.slice(0, 8) : [];
      const rawStrongSubjects = Array.isArray(req.body?.strongSubjects) ? req.body.strongSubjects.slice(0, 8) : [];
      const rawMinutes = Number(req.body?.dailyStudyMinutes);
      const dailyStudyMinutes = Number.isFinite(rawMinutes)
        ? Math.min(360, Math.max(20, Math.round(rawMinutes)))
        : 90;
      const langInstruction = resolveLanguageInstruction(req.body?.language);

      const allowedSubjects = new Set([
        'computer',
        'physics',
        'biology',
        'chemistry',
        'math',
        'electrical',
        'general',
      ]);

      const normalizeSubject = (raw: unknown): string => {
        const s = String(raw ?? '').trim().toLowerCase();
        if (allowedSubjects.has(s)) return s;
        if (s.includes('phys')) return 'physics';
        if (s.includes('chem')) return 'chemistry';
        if (s.includes('bio') || s.includes('anat')) return 'biology';
        if (s.includes('comp') || s.includes('cs') || s.includes('code')) return 'computer';
        if (s.includes('math') || s.includes('calc')) return 'math';
        if (s.includes('elec') || s.includes('circ')) return 'electrical';
        return 'general';
      };

      const defaultRouteForSubject = (subj: string): string => {
        if (subj === 'general') return '/mcqs';
        return `/subject/${subj}?tab=tool`;
      };

      const examsSummary = rawExams
        .map((e: any) => {
          const title = String(e?.title || 'Upcoming Exam').slice(0, 100);
          const subj = normalizeSubject(e?.subject);
          const days = Number.isFinite(Number(e?.daysUntil)) ? `${Number(e.daysUntil)} days away` : String(e?.examDate || 'upcoming');
          const notes = String(e?.notes || '').trim().slice(0, 200);
          return `- ${title} (${subj}, ${days})${notes ? `: ${notes}` : ''}`;
        })
        .join('\n');

      const weakSummary = rawWeakSubjects
        .map((w: any) => {
          const label = String(w?.label || w?.subject || 'General').slice(0, 60);
          const mastery = Number.isFinite(Number(w?.masteryScore)) ? `${Number(w.masteryScore)}% mastery` : 'needs practice';
          const quizAvg = Number.isFinite(Number(w?.quizAverage)) ? `, ${Number(w.quizAverage)}% quiz avg` : '';
          const topics = Array.isArray(w?.weakTopics) && w.weakTopics.length > 0
            ? `, weak topics: ${w.weakTopics.slice(0, 3).join(', ')}`
            : '';
          return `- ${label} (${mastery}${quizAvg}${topics})`;
        })
        .join('\n');

      const strongSummary = rawStrongSubjects
        .map((s: any) => `${String(s?.label || s?.subject || '').slice(0, 40)} (${Number(s?.masteryScore || 0)}%)`)
        .filter(Boolean)
        .join(', ');

      const systemPrompt = `You are Learnova's AI Academic Study Planner. Create a realistic, high-impact daily study checklist totaling roughly ${dailyStudyMinutes} minutes based on the student's upcoming exam dates and weak subjects.
${langInstruction ? `${langInstruction}\n` : ''}Return ONLY valid JSON matching this exact structure (no markdown fences):
{
  "summary": "1-2 concise sentences summarizing today's focus strategy referencing the nearest exam and weakest subjects.",
  "checklist": [
    {
      "title": "Specific actionable study task (max 120 chars)",
      "subject": "physics | chemistry | biology | computer | math | electrical | general",
      "durationMinutes": 25,
      "priority": "high | medium | low",
      "focusReason": "Short reason tying task to exam proximity or weak mastery (max 220 chars)",
      "actionRoute": "/subject/physics?tab=tool | /mcqs | /explainer | /sindhi-voice-explainer | /ai-chat"
    }
  ]
}
Produce 4 to 6 checklist items. Prioritize urgent exams and weak subjects first, mixing active recall (MCQs), conceptual review (Explainer/Sindhi Voice), and virtual lab practice.`;

      const userPrompt = `Daily Study Budget: ${dailyStudyMinutes} minutes

Upcoming Exams:
${examsSummary || '- No specific exams scheduled yet; focus on closing weak subject gaps and building core readiness.'}

Weak Subjects Needing Focus:
${weakSummary || '- General STEM review across Physics, Chemistry, Biology, Math, Computer Science, and Electrical Engineering.'}

Stronger Subjects (light maintenance only):
${strongSummary || 'None recorded yet'}`;

      const parsePlanJson = (rawText: string) => {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        let parsed: any = null;
        try {
          parsed = JSON.parse(cleaned);
        } catch {
          const start = cleaned.indexOf('{');
          const end = cleaned.lastIndexOf('}');
          if (start !== -1 && end > start) {
            try {
              parsed = JSON.parse(cleaned.slice(start, end + 1));
            } catch {}
          }
        }

        const rawItems = Array.isArray(parsed?.checklist) ? parsed.checklist : [];
        const validRoutes = new Set([
          '/mcqs',
          '/explainer',
          '/sindhi-voice-explainer',
          '/ai-chat',
          '/learn-hub',
          '/subject/physics?tab=tool',
          '/subject/chemistry?tab=tool',
          '/subject/biology?tab=tool',
          '/subject/computer?tab=tool',
          '/subject/math?tab=tool',
          '/subject/electrical?tab=tool',
        ]);

        const checklist = rawItems
          .slice(0, 8)
          .map((item: any) => {
            const title = String(item?.title || '').trim().slice(0, 160);
            if (!title) return null;
            const subj = normalizeSubject(item?.subject);
            const durNum = Number(item?.durationMinutes);
            const durationMinutes = Number.isFinite(durNum)
              ? Math.min(240, Math.max(5, Math.round(durNum)))
              : 25;
            const rawPriority = String(item?.priority || 'medium').toLowerCase();
            const priority = rawPriority === 'high' || rawPriority === 'low' ? rawPriority : 'medium';
            const focusReason = String(item?.focusReason || '').trim().slice(0, 300) || 'Targeted practice for weak area';
            const rawRoute = String(item?.actionRoute || '').trim();
            const actionRoute = validRoutes.has(rawRoute) ? rawRoute : defaultRouteForSubject(subj);
            return {
              title,
              subject: subj,
              durationMinutes,
              priority,
              focusReason,
              actionRoute,
            };
          })
          .filter(Boolean);

        if (checklist.length === 0) {
          throw new OpenRouterProxyError(
            'AI returned an incomplete study checklist. Please retry.',
            502,
            'AI_EMPTY_RESPONSE',
            true
          );
        }

        return {
          summary:
            typeof parsed?.summary === 'string' && parsed.summary.trim()
              ? parsed.summary.trim().slice(0, 500)
              : 'Prioritize upcoming exam topics and your lowest-mastery subjects first.',
          checklist,
        };
      };

      const result = await executeWithAiFallback(
        async () => {
          const text = await callOpenRouter(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            true,
            true
          );
          return parsePlanJson(text);
        },
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: userPrompt,
            config: {
              systemInstruction: systemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  checklist: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        subject: { type: Type.STRING },
                        durationMinutes: { type: Type.INTEGER },
                        priority: { type: Type.STRING },
                        focusReason: { type: Type.STRING },
                        actionRoute: { type: Type.STRING },
                      },
                      required: ['title', 'subject', 'durationMinutes', 'priority', 'focusReason', 'actionRoute'],
                    },
                  },
                },
                required: ['summary', 'checklist'],
              },
            },
          });
          return parsePlanJson(response.text || '{}');
        }
      );

      return res.json(result);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/study-planner');
    }
  });

  // LearnLab AI Unified Lab, Misconception, Viva, Smart Exam & Teacher Assistant
  app.post('/api/ai/lab-assistant', async (req, res) => {
    try {
      const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
      if (!VALID_LAB_ASSISTANT_ACTIONS.has(action)) {
        return res.status(400).json({ error: 'Invalid AI assistant action requested.' });
      }
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 80) : 'Science';
      const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 500) : '';
      const context = typeof req.body?.context === 'string' ? req.body.context.trim().slice(0, 12000) : '';
      const langInstruction = resolveLanguageInstruction(req.body?.language);

      const actionPrompts: Record<string, { system: string; user: string }> = {
        'experiment-plan': {
          system:
            'You are a Virtual Lab Designer. Give a short, easy-to-follow lab plan (3–5 short steps, key tools, 1 main formula, and 1 quick check question).',
          user: `Subject: ${subject}\nTopic: ${topic || 'General Lab'}\nConstraints/Notes: ${context || 'Standard secondary/college science lab.'}`,
        },
        'what-if': {
          system:
            'You are an AI Science Simulator Tutor. Explain in 3–4 simple lines how changing the variable changes the result and why.',
          user: `Subject: ${subject}\nVariable Scenario: ${topic}\nMeasurements / Parameters:\n${context}`,
        },
        'lab-rescue': {
          system:
            'You are AI Lab Rescue. Give 1–2 short, simple hints to fix the lab mistake WITHOUT giving away the final numeric answer.',
          user: `Subject: ${subject}\nCurrent Issue/Attempt: ${topic}\nStudent Steps & Observations:\n${context}`,
        },
        'practical-report': {
          system:
            'You are a Practical Report Helper. Turn the student measurements into a clean, compact report (Aim, Formula, Observations, Result, 2 Precautions). Do not invent measurements.',
          user: `Subject: ${subject}\nExperiment: ${topic}\nRecorded Observations & Steps:\n${context}`,
        },
        'viva-question': {
          system:
            'You are a Practical Viva Examiner. Ask ONE short, easy-to-read conceptual question (1–2 sentences max) about the experiment.',
          user: `Subject: ${subject}\nExperiment/Topic: ${topic}\nStudent Progress Context: ${context}`,
        },
        'viva-evaluate': {
          system:
            'You are a Practical Viva Examiner. Give a score out of 10, 2 short sentences of simple feedback, and 1 quick follow-up question.',
          user: `Subject: ${subject}\nViva Question & Experiment: ${topic}\nStudent Answer:\n${context}`,
        },
        'misconception-diagnose': {
          system:
            'You are a friendly AI Misconception Helper. Give a SHORT, EASY explanation using simple everyday words (max 110 words total) in 3 tiny parts:\n1. **Why the mix-up happens** (1–2 short sentences)\n2. **The simple truth** (1–2 plain sentences + everyday example)\n3. **Quick check** (which virtual lab to try in 1 line)',
          user: `Subject: ${subject}\nQuestion / Concept: ${topic}\nStudent Mistake Details:\n${context}`,
        },
        'misconception-verify': {
          system:
            'You are a friendly AI Misconception Verifier. In 2–3 simple sentences, confirm if the student understood the idea correctly or gently fix one remaining detail.',
          user: `Subject: ${subject}\nOriginal Misconception: ${topic}\nStudent New Explanation:\n${context}`,
        },
        'local-explorer': {
          system:
            'You are a Local Science Explorer. Give 1 everyday household example of this concept and 2 simple safe steps a student can observe at home.',
          user: `Subject: ${subject}\nConcept: ${topic}\nContext: ${context}`,
        },
        'teacher-assistant': {
          system:
            'You are a STEM Teacher Assistant. Write a clean, short, ready-to-use classroom outline or rubric using concise bullet points.',
          user: `Subject: ${subject}\nTask Type / Topic: ${topic}\nClass Level & Focus:\n${context}`,
        },
        'code-debug': {
          system:
            'You are a Coding Mentor. Point out the exact bug in 1–2 simple sentences and show the tiny corrected snippet.',
          user: `Language/Environment: ${subject}\nError/Goal: ${topic}\nStudent Code:\n${context}`,
        },
        'smart-exam': {
          system:
            'You are a Smart Exam Coach. Give 4–5 crisp bullet points on top high-yield concepts and quick revision tips. Never claim to predict confidential papers.',
          user: `Exam Mode: ${subject}\nFocus: ${topic}\nMaterial / Student Response:\n${context}`,
        },
      };

      const template = actionPrompts[action];
      const simplicityRule =
        'IMPORTANT: Keep your answer short, simple, and easy to understand for a student—use plain everyday words, short sentences, and brief bullet points (around 60–140 words max unless a structured lab report is needed). Never write long textbook essays.';
      const sysPrompt = `${template.system} ${simplicityRule}${langInstruction ? ` ${langInstruction}` : ''}`;

      const text = await executeWithAiFallback(
        async () =>
          await callOpenRouter(
            [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: template.user },
            ],
            false,
            true,
            600
          ),
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: template.user,
            config: {
              systemInstruction: sysPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
          return response.text || '';
        }
      );

      return res.json({ text });
    } catch (err) {
      return sendAiError(res, err, '/api/ai/lab-assistant');
    }
  });

  // Handwritten Exam & Homework Grader (Photo -> Examiner Marks)
  app.post('/api/ai/grade-handwriting', async (req, res) => {
    try {
      const base64Image = typeof req.body?.base64Image === 'string' ? req.body.base64Image.trim() : '';
      const mimeType = req.body?.mimeType;
      const questionText = typeof req.body?.questionText === 'string' ? req.body.questionText.trim().slice(0, 4000) : '';
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 80) : 'Mathematics & Science';
      const boardStandard =
        typeof req.body?.boardStandard === 'string' && req.body.boardStandard.trim()
          ? req.body.boardStandard.trim().slice(0, 120)
          : 'Board / University Exam Standard';
      const rawMaxMarks = Number(req.body?.maxMarks);
      const maxMarks = Number.isFinite(rawMaxMarks) ? Math.min(500, Math.max(1, Math.round(rawMaxMarks))) : 10;
      const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
      const targetLang: 'en' | 'sd' | 'ur' | 'ur-latn' =
        requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn' ? requestedLang : 'en';

      if (!base64Image) {
        return res.status(400).json({ error: 'Please upload a photo of the handwritten solution.' });
      }
      if (base64Image.length > 10_000_000) {
        return res.status(400).json({ error: 'Uploaded image is too large. Please keep it under 4 MB.' });
      }
      if (typeof mimeType !== 'string' || !mimeType.startsWith('image/')) {
        return res.status(400).json({ error: 'Unsupported file type. Please upload a JPG, PNG, or WebP photo.' });
      }

      const langRules: Record<'en' | 'sd' | 'ur' | 'ur-latn', string> = {
        en: 'Write all explanations, mistake feedback, criteria notes, tips, and the full 100% corrected solution in clear academic English.',
        sd: 'Write ALL examiner feedback, criteria notes, mistake explanations, improvement tips, and the full 100% corrected solution strictly in authentic standard Sindhi script (سنڌي: آهي، ٿو، ڪريو، غلطي، صحيح حل). Keep mathematical equations/symbols/SI units exact and clean alongside Sindhi prose.',
        ur: 'Write ALL examiner feedback, criteria notes, mistake explanations, improvement tips, and the full 100% corrected solution strictly in clear Urdu script (اردو), keeping mathematical equations and SI units clean.',
        'ur-latn': 'Write ALL examiner feedback, criteria notes, mistake explanations, improvement tips, and the full 100% corrected solution in clear Roman Urdu.',
      };

      const systemPrompt = `You are a strict, fair Senior Board Examiner grading a student's handwritten paper solution.
Subject: ${subject}
Exam Standard: ${boardStandard}
Total Maximum Marks: ${maxMarks}

Carefully inspect the uploaded photo of handwritten work line by line:
1. Identify the exact problem being solved (and cross-check with optional typed question if provided).
2. Read the student's actual handwritten steps, signs (+ / -), substitutions, algebra, equations, diagrams, and SI units.
3. Award partial step marks honestly out of ${maxMarks} — NEVER award full marks if there is a sign flip, missing SI unit, wrong formula, or arithmetic mistake. Ensure criteriaBreakdown max marks sum cleanly to ${maxMarks}.
4. Pinpoint exact mistakes in mistakeHighlights using issueType from: "sign-error" | "unit-missing" | "formula-error" | "calculation-slip" | "logic-gap" | "correct".
5. Provide a clean, complete 100%-score model solution in correctedSolutionMarkdown showing how to get every single mark.

${langRules[targetLang]}

Return ONLY valid JSON matching:
{
  "detectedProblem": "string",
  "studentAttemptSummary": "string",
  "earnedMarks": number,
  "maxMarks": ${maxMarks},
  "gradeLabel": "string (e.g. A+, A, B, C, Needs Revision)",
  "examinerVerdict": "1-2 concise examiner summary sentences",
  "criteriaBreakdown": [
    { "criterion": "string", "earned": number, "max": number, "note": "string" }
  ],
  "mistakeHighlights": [
    {
      "stepLabel": "e.g. Step 2 / Line 3",
      "studentWork": "what the student wrote on paper",
      "issueType": "sign-error | unit-missing | formula-error | calculation-slip | logic-gap | correct",
      "correction": "exact fix and mark impact"
    }
  ],
  "correctedSolutionMarkdown": "Step-by-step full-marks solution in Markdown",
  "improvementTips": ["tip 1", "tip 2", "tip 3"]
}`;

      const userPrompt = questionText
        ? `Typed Question / Context from student:\n${questionText}\n\nPlease grade the handwritten solution shown in the attached photo out of ${maxMarks} marks.`
        : `Please read the problem and grade the student's handwritten solution shown in the attached photo out of ${maxMarks} marks.`;

      const validIssueTypes = new Set([
        'sign-error',
        'unit-missing',
        'formula-error',
        'calculation-slip',
        'logic-gap',
        'correct',
      ]);

      const normalizeGradeJson = (rawText: string) => {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        let parsed: any = null;
        try {
          parsed = JSON.parse(cleaned);
        } catch {
          const s = cleaned.indexOf('{');
          const e = cleaned.lastIndexOf('}');
          if (s !== -1 && e > s) {
            try {
              parsed = JSON.parse(cleaned.slice(s, e + 1));
            } catch {}
          }
        }
        if (!parsed || typeof parsed !== 'object') {
          throw new OpenRouterProxyError(
            'Examiner AI could not parse the handwritten sheet cleanly. Please ensure the photo is sharp and retry.',
            502,
            'AI_EMPTY_RESPONSE',
            true
          );
        }

        const rawBreakdown = Array.isArray(parsed.criteriaBreakdown) ? parsed.criteriaBreakdown : [];
        const criteriaBreakdown = rawBreakdown
          .slice(0, 6)
          .map((c: any) => {
            const cMax = Math.max(1, Math.round(Number(c?.max) || 1));
            const cEarned = Math.min(cMax, Math.max(0, Number(Number(c?.earned || 0).toFixed(1))));
            return {
              criterion: String(c?.criterion || 'Step Accuracy').trim().slice(0, 100),
              earned: cEarned,
              max: cMax,
              note: String(c?.note || '').trim().slice(0, 300),
            };
          });

        const rawEarned = Number(parsed.earnedMarks);
        const earnedFromCriteria = criteriaBreakdown.reduce((acc: number, c: any) => acc + c.earned, 0);
        const earnedMarks = Number.isFinite(rawEarned)
          ? Math.min(maxMarks, Math.max(0, Number(rawEarned.toFixed(1))))
          : Math.min(maxMarks, Math.max(0, Number(earnedFromCriteria.toFixed(1))));
        const percentage = Math.round((earnedMarks / maxMarks) * 100);

        const rawMistakes = Array.isArray(parsed.mistakeHighlights) ? parsed.mistakeHighlights : [];
        const mistakeHighlights = rawMistakes.slice(0, 10).map((m: any) => {
          const rawIssue = String(m?.issueType || 'logic-gap').trim().toLowerCase();
          return {
            stepLabel: String(m?.stepLabel || 'Step').trim().slice(0, 80),
            studentWork: String(m?.studentWork || '').trim().slice(0, 260),
            issueType: validIssueTypes.has(rawIssue) ? rawIssue : 'logic-gap',
            correction: String(m?.correction || '').trim().slice(0, 400),
          };
        });

        const improvementTips = Array.isArray(parsed.improvementTips)
          ? parsed.improvementTips.map((t: unknown) => String(t ?? '').trim()).filter(Boolean).slice(0, 5)
          : [];

        return {
          detectedProblem: String(parsed.detectedProblem || questionText || 'Handwritten Solution').trim().slice(0, 600),
          studentAttemptSummary: String(parsed.studentAttemptSummary || '').trim().slice(0, 600),
          earnedMarks,
          maxMarks,
          percentage,
          gradeLabel: String(parsed.gradeLabel || (percentage >= 85 ? 'A+' : percentage >= 70 ? 'A' : percentage >= 55 ? 'B' : 'Needs Practice')).trim().slice(0, 40),
          examinerVerdict: String(parsed.examinerVerdict || 'Reviewed handwritten steps against exam rubric.').trim().slice(0, 600),
          criteriaBreakdown,
          mistakeHighlights,
          correctedSolutionMarkdown: String(parsed.correctedSolutionMarkdown || '').trim() || 'No corrected solution returned.',
          improvementTips,
        };
      };

      const result = await executeWithAiFallback(
        async () => {
          const text = await callOpenRouter(
            [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: [
                  buildOpenRouterAttachmentPart(base64Image, mimeType),
                  { type: 'text', text: userPrompt },
                ],
              },
            ],
            true,
            false,
            2400
          );
          return normalizeGradeJson(text);
        },
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: {
              parts: [
                { inlineData: { mimeType, data: base64Image } },
                { text: userPrompt },
              ],
            },
            config: {
              systemInstruction: systemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  detectedProblem: { type: Type.STRING },
                  studentAttemptSummary: { type: Type.STRING },
                  earnedMarks: { type: Type.NUMBER },
                  maxMarks: { type: Type.INTEGER },
                  gradeLabel: { type: Type.STRING },
                  examinerVerdict: { type: Type.STRING },
                  criteriaBreakdown: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        criterion: { type: Type.STRING },
                        earned: { type: Type.NUMBER },
                        max: { type: Type.NUMBER },
                        note: { type: Type.STRING },
                      },
                      required: ['criterion', 'earned', 'max', 'note'],
                    },
                  },
                  mistakeHighlights: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        stepLabel: { type: Type.STRING },
                        studentWork: { type: Type.STRING },
                        issueType: { type: Type.STRING },
                        correction: { type: Type.STRING },
                      },
                      required: ['stepLabel', 'studentWork', 'issueType', 'correction'],
                    },
                  },
                  correctedSolutionMarkdown: { type: Type.STRING },
                  improvementTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  'detectedProblem',
                  'earnedMarks',
                  'maxMarks',
                  'gradeLabel',
                  'examinerVerdict',
                  'criteriaBreakdown',
                  'mistakeHighlights',
                  'correctedSolutionMarkdown',
                ],
              },
            },
          });
          return normalizeGradeJson(response.text || '{}');
        }
      );

      return res.json(result);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/grade-handwriting');
    }
  });

  // AI Viva Voice Examiner (Upload Notes/PDF -> Interactive Voice-to-Voice Viva Test)
  app.post('/api/ai/viva-examiner', async (req, res) => {
    try {
      const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
      if (action !== 'start' && action !== 'answer') {
        return res.status(400).json({ error: 'Invalid viva examiner action. Expected "start" or "answer".' });
      }

      const subject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 80)
        : 'General Science';
      const rawTotal = Number(req.body?.totalQuestions);
      const totalQuestions = Number.isFinite(rawTotal) ? Math.min(8, Math.max(3, Math.round(rawTotal))) : 5;
      const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
      const targetLang: 'en' | 'sd' | 'ur' | 'ur-latn' =
        requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn' ? requestedLang : 'en';

      const notesText = typeof req.body?.notesText === 'string' ? req.body.notesText.trim().slice(0, 20000) : '';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';
      const mimeType = req.body?.mimeType;

      if (base64Data) {
        if (base64Data.length > 10_000_000) {
          return res.status(400).json({ error: 'Uploaded study file is too large. Please keep it under 4 MB.' });
        }
        if (!isAllowedMimeType(mimeType)) {
          return res.status(400).json({ error: 'Unsupported study file format. Upload a PDF or image of your notes.' });
        }
      }

      const langRules: Record<'en' | 'sd' | 'ur' | 'ur-latn', string> = {
        en: 'Conduct the entire oral viva in natural, crisp academic English.',
        sd: 'Conduct the entire oral viva strictly in authentic standard Sindhi script (سنڌي). Ensure spokenPrompt and spokenResponse contain natural conversational Sindhi suitable for Text-to-Speech without Markdown symbols.',
        ur: 'Conduct the entire oral viva strictly in clear Urdu script (اردو). Ensure spokenPrompt and spokenResponse are natural conversational Urdu for Text-to-Speech without Markdown symbols.',
        'ur-latn': 'Conduct the entire oral viva in natural Roman Urdu.',
      };

      const parseObjectJson = parseJsonObjectSafe;

      if (action === 'start') {
        if (!notesText && !base64Data) {
          return res.status(400).json({ error: 'Upload notes/PDF or paste your study topic before starting the viva.' });
        }

        const systemPrompt = `You are a supportive yet rigorous Oral Viva Board Examiner in ${subject}.
The student uploaded notes or a PDF for a ${totalQuestions}-question oral viva test.
${langRules[targetLang]}

Read the uploaded material carefully and return ONLY valid JSON:
{
  "topicSummary": "Concise 2-3 sentence summary of the exact topics covered in the notes (max 500 chars)",
  "keyConcepts": ["concept 1", "concept 2", "concept 3", "concept 4", "concept 5"],
  "firstQuestion": "Viva Question 1 — a sharp, conceptual oral question testing understanding (not just rote definition) directly from the uploaded material",
  "spokenPrompt": "Natural spoken greeting from the examiner + Question 1 stated clearly for Text-to-Speech (plain text only, no Markdown, max 450 chars)"
}`;

        const userPrompt = notesText
          ? `Study Notes (${subject}):\n${notesText}\n\nExtract the key concepts and ask Viva Question 1 of ${totalQuestions}.`
          : `Examine the attached study material (${subject}), summarize the main topic, extract key concepts, and ask Viva Question 1 of ${totalQuestions}.`;

        const normalizeStart = (rawText: string) => {
          const parsed = parseObjectJson(rawText);
          const firstQuestion = String(
            parsed?.firstQuestion || parsed?.question || parsed?.vivaQuestion || ''
          )
            .trim()
            .slice(0, 500);
          if (!parsed || !firstQuestion) {
            throw new OpenRouterProxyError(
              'Could not prepare the viva session. Please try again.',
              502,
              'AI_EMPTY_RESPONSE',
              true
            );
          }
          return {
            topicSummary: String(parsed.topicSummary || `${subject} Study Notes Viva`).trim().slice(0, 600),
            keyConcepts: Array.isArray(parsed.keyConcepts)
              ? parsed.keyConcepts.map((c: unknown) => String(c ?? '').trim()).filter(Boolean).slice(0, 6)
              : [],
            firstQuestion,
            spokenPrompt: String(parsed.spokenPrompt || firstQuestion).trim().slice(0, 600),
          };
        };

        const startResult = await executeWithAiFallback(
          async () => {
            const parts: OpenRouterContentPart[] = [];
            if (base64Data && isAllowedMimeType(mimeType)) {
              parts.push(buildOpenRouterAttachmentPart(base64Data, mimeType));
            }
            parts.push({ type: 'text', text: userPrompt });
            const text = await callOpenRouter(
              [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: parts },
              ],
              true,
              true,
              1100
            );
            return normalizeStart(text);
          },
          async () => {
            const ai = getGeminiClient();
            const parts: any[] = [];
            if (base64Data && isAllowedMimeType(mimeType)) {
              parts.push({ inlineData: { mimeType, data: base64Data } });
            }
            parts.push({ text: userPrompt });
            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: { parts },
              config: {
                systemInstruction: systemPrompt,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    topicSummary: { type: Type.STRING },
                    keyConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                    firstQuestion: { type: Type.STRING },
                    spokenPrompt: { type: Type.STRING },
                  },
                  required: ['topicSummary', 'keyConcepts', 'firstQuestion', 'spokenPrompt'],
                },
              },
            });
            return normalizeStart(response.text || '{}');
          }
        );

        return res.json(startResult);
      }

      // action === 'answer'
      const topicSummary = typeof req.body?.topicSummary === 'string' ? req.body.topicSummary.trim().slice(0, 800) : '';
      const keyConcepts = Array.isArray(req.body?.keyConcepts)
        ? req.body.keyConcepts.map((c: unknown) => String(c ?? '').trim()).filter(Boolean).slice(0, 8)
        : [];
      const currentQuestion = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 800) : '';
      const rawQNum = Number(req.body?.questionNumber);
      const questionNumber = Number.isFinite(rawQNum) ? Math.min(totalQuestions, Math.max(1, Math.round(rawQNum))) : 1;
      let studentAnswer = typeof req.body?.spokenTranscript === 'string' ? req.body.spokenTranscript.trim().slice(0, 4000) : '';
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const audioMimeType = typeof req.body?.audioMimeType === 'string' ? req.body.audioMimeType.trim() : 'audio/wav';
      const previousQa = Array.isArray(req.body?.previousQa)
        ? req.body.previousQa.slice(0, 8).map((item: any) => ({
            question: String(item?.question || '').slice(0, 300),
            studentAnswer: String(item?.studentAnswer || '').slice(0, 500),
            score: Number(item?.score || 0),
          }))
        : [];

      if (!currentQuestion) {
        return res.status(400).json({ error: 'Current viva question is missing.' });
      }

      if (!studentAnswer && audioBase64) {
        if (audioBase64.length > 8_000_000) {
          return res.status(400).json({ error: 'Voice recording is too large. Please keep answers under 45 seconds.' });
        }
        const allowedAudioTypes = new Set(['audio/wav', 'audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/ogg']);
        if (!allowedAudioTypes.has(audioMimeType)) {
          return res.status(400).json({ error: 'Unsupported audio format.' });
        }
        const audioFormat = audioMimeType === 'audio/mpeg' ? 'mp3' : audioMimeType.split('/')[1] || 'wav';
        const transcribePrompt =
          targetLang === 'sd'
            ? 'Transcribe the student spoken viva answer word-for-word into standard Sindhi script (سنڌي), preserving technical STEM terms. If the clip is silent or unintelligible, return strictly an empty string "". Return ONLY the transcript text.'
            : targetLang === 'ur'
            ? 'Transcribe the student spoken viva answer word-for-word into Urdu script (اردو), preserving technical STEM terms. If the clip is silent or unintelligible, return strictly an empty string "". Return ONLY the transcript text.'
            : 'Transcribe the student spoken viva answer word-for-word. If the clip is silent or unintelligible, return strictly an empty string "". Return ONLY the transcript text.';

        studentAnswer = await executeWithAiFallback(
          async () => {
            const text = await callOpenRouter(
              [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: transcribePrompt },
                    { type: 'input_audio', input_audio: { data: audioBase64, format: audioFormat } } as any,
                  ],
                },
              ],
              false,
              true,
              400
            );
            return text.trim();
          },
          async () => {
            const ai = getGeminiClient();
            const audioPart = { inlineData: { mimeType: audioMimeType, data: audioBase64 } };
            const promptPart = { text: transcribePrompt };
            let lastErr: unknown;
            for (const audioModel of ['gemini-3.5-transcribe', 'gemini-4-hydrogen']) {
              try {
                const r = await ai.models.generateContent({
                  model: audioModel,
                  contents: { parts: [audioPart, promptPart] },
                });
                const t = (r.text || '').trim();
                if (t) return t;
              } catch (err) {
                lastErr = err;
              }
            }
            throw lastErr || new Error('Voice transcription failed.');
          }
        );
      }

      if (!studentAnswer) {
        return res.status(422).json({
          error: 'No spoken answer was detected. Please speak clearly into the microphone or type your response.',
        });
      }

      const isFinalQuestion = questionNumber >= totalQuestions;
      const historyBlock = previousQa
        .map((q: any, idx: number) => `Q${idx + 1}: ${q.question}\nStudent: ${q.studentAnswer}\nScore: ${q.score}/10`)
        .join('\n\n');

      const evalSystemPrompt = `You are an Oral Viva Board Examiner conducting Question ${questionNumber} of ${totalQuestions} in ${subject}.
${langRules[targetLang]}

Evaluate the student's spoken answer fairly out of 10 based on accuracy, conceptual reasoning, and key terminology.
Return ONLY a valid JSON object matching this exact structure (no markdown fences, no commentary outside JSON):
{
  "scoreOutOf10": 8,
  "verdict": "Excellent | Good | Partial | Needs Review",
  "feedback": "1-2 crisp sentences praising what was right and noting any missing concept.",
  "modelAnswer": "Concise ideal 2-3 sentence viva answer for full marks.",
  "nextQuestion": ${
    isFinalQuestion
      ? '""'
      : `"Question ${questionNumber + 1} of ${totalQuestions} exploring a DIFFERENT key concept from the notes"`
  },
  "spokenResponse": "Plain conversational TTS text (no Markdown, max 480 chars) combining short verbal feedback + ${
    isFinalQuestion ? 'brief closing encouragement' : `Question ${questionNumber + 1}`
  }",
  "finalStrengths": ${isFinalQuestion ? '["strongest demonstrated point 1", "point 2"]' : '[]'},
  "weakGaps": ${isFinalQuestion ? '["concept to revise 1", "concept 2"]' : '[]'},
  "overallFeedback": ${isFinalQuestion ? '"2-sentence final examiner closing remarks"' : '""'}
}`;

      const evalUserPrompt = `Topic Summary: ${topicSummary || subject}
Key Concepts: ${keyConcepts.join(', ') || 'General concepts'}
${notesText ? `\nNotes Excerpt:\n${notesText.slice(0, 6000)}` : ''}
${historyBlock ? `\nPrevious Viva Turns:\n${historyBlock}` : ''}

Current Question (${questionNumber}/${totalQuestions}): ${currentQuestion}
Student Spoken Answer: ${studentAnswer}`;

      const normalizeEval = (rawText: string) => {
        const parsed = parseObjectJson(rawText);
        if (!parsed) {
          throw new OpenRouterProxyError('Examiner evaluation returned invalid format. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
        }
        const rawScore = Number(parsed.scoreOutOf10 ?? parsed.score);
        const scoreOutOf10 = Number.isFinite(rawScore) ? Math.min(10, Math.max(0, Math.round(rawScore))) : 5;
        const validVerdicts = new Set(['Excellent', 'Good', 'Partial', 'Needs Review']);
        const verdict = validVerdicts.has(String(parsed.verdict))
          ? (String(parsed.verdict) as 'Excellent' | 'Good' | 'Partial' | 'Needs Review')
          : scoreOutOf10 >= 8
          ? 'Excellent'
          : scoreOutOf10 >= 6
          ? 'Good'
          : scoreOutOf10 >= 4
          ? 'Partial'
          : 'Needs Review';

        const feedback = String(parsed.feedback || parsed.overallFeedback || 'Answer evaluated.').trim().slice(0, 600);
        const modelAnswer = String(parsed.modelAnswer || '').trim().slice(0, 800);
        const nextQuestion = isFinalQuestion
          ? ''
          : String(parsed.nextQuestion || parsed.followUpQuestion || `Explain another key concept from ${topicSummary || subject}.`)
              .trim()
              .slice(0, 500);
        const spokenResponse = String(parsed.spokenResponse || `${feedback}${nextQuestion ? ` ${nextQuestion}` : ''}`)
          .replace(/[#*`]+/g, '')
          .trim()
          .slice(0, 700);

        return {
          transcribedAnswer: studentAnswer,
          scoreOutOf10,
          verdict,
          feedback,
          modelAnswer,
          nextQuestion,
          spokenResponse,
          finalStrengths: isFinalQuestion && Array.isArray(parsed.finalStrengths)
            ? parsed.finalStrengths.map((s: unknown) => String(s ?? '').trim()).filter(Boolean).slice(0, 5)
            : [],
          weakGaps: isFinalQuestion && Array.isArray(parsed.weakGaps)
            ? parsed.weakGaps.map((s: unknown) => String(s ?? '').trim()).filter(Boolean).slice(0, 5)
            : [],
          overallFeedback: isFinalQuestion ? String(parsed.overallFeedback || feedback).trim().slice(0, 600) : '',
        };
      };

      const evalResult = await executeWithAiFallback(
        async () => {
          const parts: OpenRouterContentPart[] = [];
          if (base64Data && isAllowedMimeType(mimeType)) {
            parts.push(buildOpenRouterAttachmentPart(base64Data, mimeType));
          }
          parts.push({ type: 'text', text: evalUserPrompt });
          const text = await callOpenRouter(
            [
              { role: 'system', content: evalSystemPrompt },
              { role: 'user', content: parts },
            ],
            true,
            true,
            1500
          );
          return normalizeEval(text);
        },
        async () => {
          const ai = getGeminiClient();
          const parts: any[] = [];
          if (base64Data && isAllowedMimeType(mimeType)) {
            parts.push({ inlineData: { mimeType, data: base64Data } });
          }
          parts.push({ text: evalUserPrompt });
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction: evalSystemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  scoreOutOf10: { type: Type.INTEGER },
                  verdict: { type: Type.STRING },
                  feedback: { type: Type.STRING },
                  modelAnswer: { type: Type.STRING },
                  nextQuestion: { type: Type.STRING },
                  spokenResponse: { type: Type.STRING },
                  finalStrengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  weakGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  overallFeedback: { type: Type.STRING },
                },
                required: ['scoreOutOf10', 'verdict', 'feedback', 'modelAnswer', 'spokenResponse'],
              },
            },
          });
          return normalizeEval(response.text || '{}');
        }
      );

      return res.json(evalResult);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/viva-examiner');
    }
  });

  // 1v1 Quiz Battle 10-Question Sprint Generator (with explanations for joint post-battle review)
  app.post('/api/ai/quiz-battle-questions', async (req, res) => {
    try {
      const subject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 80)
        : 'General STEM';
      const topic = typeof req.body?.topic === 'string' && req.body.topic.trim()
        ? req.body.topic.trim().slice(0, 200)
        : subject;
      const notesText = typeof req.body?.notesText === 'string' ? req.body.notesText.trim().slice(0, 12000) : '';
      const rawCount = Number(req.body?.count);
      const count = Number.isFinite(rawCount) ? Math.min(10, Math.max(5, Math.round(rawCount))) : 10;
      const langInstruction = resolveLanguageInstruction(req.body?.language);

      const promptText = `Create exactly ${count} crisp, competitive 1v1 quiz sprint MCQs for ${subject} on topic "${topic}".
${langInstruction ? `${langInstruction}\n` : ''}${notesText ? `Reference study notes:\n${notesText}\n\n` : ''}Each question must have:
- "question": concise, unambiguous question (max 220 chars)
- "options": array of exactly 4 distinct answer choices (max 100 chars each)
- "correctIndex": integer 0..3
- "explanation": clear 1-2 sentence explanation of why the correct option is right (max 260 chars)`;

      const normalizeBattleMcqs = (rawText: string) => {
        const items = parseJsonArrayResponse(rawText);
        return items
          .slice(0, count)
          .map((item: any) => {
            const question = String(item?.question || '').trim().slice(0, 240);
            const options = Array.isArray(item?.options)
              ? item.options.map((o: unknown) => String(o ?? '').trim().slice(0, 120)).filter(Boolean).slice(0, 4)
              : [];
            if (!question || options.length < 2) return null;
            while (options.length < 4) options.push(`Option ${options.length + 1}`);
            const rawIdx = Number(item?.correctIndex);
            const correctIndex = Number.isFinite(rawIdx) ? Math.min(3, Math.max(0, Math.round(rawIdx))) : 0;
            const explanation = String(item?.explanation || `Correct answer: ${options[correctIndex]}`).trim().slice(0, 300);
            return { question, options, correctIndex, explanation };
          })
          .filter(Boolean);
      };

      const questions = await executeWithAiFallback(
        async () => {
          const text = await callOpenRouter(
            [
              {
                role: 'system',
                content: `You are a competitive STEM quiz master. Return ONLY a raw JSON array of ${count} objects matching {"question", "options", "correctIndex", "explanation"}.`,
              },
              { role: 'user', content: promptText },
            ],
            true,
            true,
            2400
          );
          const list = normalizeBattleMcqs(text);
          if (list.length === 0) {
            throw new OpenRouterProxyError('Failed to generate battle questions.', 502, 'AI_EMPTY_RESPONSE', true);
          }
          return list;
        },
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: promptText,
            config: {
              systemInstruction: `Generate exactly ${count} sharp multiple-choice quiz battle questions with 4 options, 0-based correctIndex, and concise explanation.`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
          });
          const list = normalizeBattleMcqs(response.text || '[]');
          if (list.length === 0) {
            throw new OpenRouterProxyError('Failed to generate battle questions.', 502, 'AI_EMPTY_RESPONSE', true);
          }
          return list;
        }
      );

      return res.json({ questions });
    } catch (err) {
      return sendAiError(res, err, '/api/ai/quiz-battle-questions');
    }
  });

  // Multi-Student Compete Arena — Shared Interview / Viva Prompt Pack Generator
  app.post('/api/ai/compete-interview-questions', async (req, res) => {
    try {
      const subject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 80)
        : 'Physics';
      const topic = typeof req.body?.topic === 'string' && req.body.topic.trim()
        ? req.body.topic.trim().slice(0, 200)
        : subject;
      const notesText = typeof req.body?.notesText === 'string' ? req.body.notesText.trim().slice(0, 12000) : '';
      const rawCount = Number(req.body?.count);
      const count = Number.isFinite(rawCount) ? Math.min(5, Math.max(3, Math.round(rawCount))) : 3;
      const langInstruction = resolveLanguageInstruction(req.body?.language);

      const sysPrompt = `You are a Senior STEM Viva & Oral Interview Examiner.
Create a ${count}-question progressive oral interview competition set for ${subject} on topic "${topic}".
${langInstruction ? `${langInstruction}\n` : ''}Return ONLY valid JSON:
{
  "topicSummary": "1 crisp sentence summarizing the oral interview scope",
  "keyConcepts": ["concept 1", "concept 2", "concept 3"],
  "interviewQuestions": [
    "Question 1 (conceptual warm-up)",
    "Question 2 (applied law/formula reasoning)",
    "Question 3 (deep analytical or real-world problem)"
  ]
}`;

      const userPrompt = notesText
        ? `Subject: ${subject}\nTopic: ${topic}\nStudy Notes:\n${notesText}\n\nGenerate ${count} progressive interview questions.`
        : `Subject: ${subject}\nTopic: ${topic}\n\nGenerate ${count} progressive oral viva interview questions.`;

      const normalizeInterviewPack = (rawText: string) => {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        let parsed: any = null;
        try {
          parsed = JSON.parse(cleaned);
        } catch {
          const s = cleaned.indexOf('{');
          const e = cleaned.lastIndexOf('}');
          if (s !== -1 && e > s) {
            try {
              parsed = JSON.parse(cleaned.slice(s, e + 1));
            } catch {}
          }
        }
        const interviewQuestions = Array.isArray(parsed?.interviewQuestions)
          ? parsed.interviewQuestions.map((q: unknown) => String(q ?? '').trim().slice(0, 320)).filter(Boolean).slice(0, count)
          : [];
        if (interviewQuestions.length === 0) {
          throw new OpenRouterProxyError('Failed to generate interview questions.', 502, 'AI_EMPTY_RESPONSE', true);
        }
        return {
          topicSummary: String(parsed?.topicSummary || `${subject}: ${topic}`).trim().slice(0, 220),
          keyConcepts: Array.isArray(parsed?.keyConcepts)
            ? parsed.keyConcepts.map((c: unknown) => String(c ?? '').trim().slice(0, 80)).filter(Boolean).slice(0, 5)
            : [subject, topic],
          interviewQuestions,
        };
      };

      const pack = await executeWithAiFallback(
        async () => {
          const text = await callOpenRouter(
            [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: userPrompt },
            ],
            true,
            true,
            1200
          );
          return normalizeInterviewPack(text);
        },
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: userPrompt,
            config: {
              systemInstruction: sysPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  topicSummary: { type: Type.STRING },
                  keyConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                  interviewQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['topicSummary', 'keyConcepts', 'interviewQuestions'],
              },
            },
          });
          return normalizeInterviewPack(response.text || '{}');
        }
      );

      return res.json(pack);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/compete-interview-questions');
    }
  });

  // Full Board Past-Paper Mock Simulator (Section A MCQs + Section B Short + Section C Long Numerical/Photo)
  app.post('/api/ai/mock-exam', async (req, res) => {
    try {
      const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
      if (action !== 'generate' && action !== 'grade') {
        return res.status(400).json({ error: 'Invalid mock-exam action. Expected "generate" or "grade".' });
      }

      const subject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 80)
        : 'Physics';
      const boardStandard = typeof req.body?.boardStandard === 'string' && req.body.boardStandard.trim()
        ? req.body.boardStandard.trim().slice(0, 100)
        : 'BISE Matric / FSc Board';
      const chapterOrTopic = typeof req.body?.chapterOrTopic === 'string'
        ? req.body.chapterOrTopic.trim().slice(0, 200)
        : '';
      const notesText = typeof req.body?.notesText === 'string'
        ? req.body.notesText.trim().slice(0, 12000)
        : '';
      const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
      const targetLang: 'en' | 'sd' | 'ur' | 'ur-latn' =
        requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn' ? requestedLang : 'en';

      const langRules: Record<'en' | 'sd' | 'ur' | 'ur-latn', string> = {
        en: 'Write everything in simple, clear board-exam English.',
        sd: 'Write all questions, hints, feedback, and solutions strictly in authentic standard Sindhi script (سنڌي), keeping math symbols, numbers, and SI units exact.',
        ur: 'Write all questions, hints, feedback, and solutions strictly in clear Urdu script (اردو), keeping math symbols and SI units exact.',
        'ur-latn': 'Write all questions, hints, feedback, and solutions in clear Roman Urdu.',
      };

      const parseObjectJson = (rawText: string) => {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        try {
          const obj = JSON.parse(cleaned);
          if (obj && typeof obj === 'object') return obj;
        } catch {}
        const s = cleaned.indexOf('{');
        const e = cleaned.lastIndexOf('}');
        if (s !== -1 && e > s) {
          try {
            const obj = JSON.parse(cleaned.slice(s, e + 1));
            if (obj && typeof obj === 'object') return obj;
          } catch {}
        }
        return null;
      };

      if (action === 'generate') {
        if (!chapterOrTopic && !notesText) {
          return res.status(400).json({ error: 'Enter a chapter/topic or paste study notes to generate a mock paper.' });
        }

        const systemPrompt = `You are a Senior ${boardStandard} Question Paper Setter for ${subject}.
Create a realistic, concise 25-mark timed board mock exam focused on "${chapterOrTopic || subject}".
${langRules[targetLang]}
Keep every question crisp and clear. Return ONLY valid JSON:
{
  "title": "Short mock exam title (max 100 chars)",
  "recommendedMinutes": 25,
  "totalMarks": 25,
  "sectionA": [
    {
      "id": "mcq-1",
      "question": "Crisp MCQ question",
      "options": ["Opt A", "Opt B", "Opt C", "Opt D"],
      "correctIndex": 0,
      "explanation": "1 short simple sentence explaining why"
    }
  ],
  "sectionB": [
    {
      "id": "short-1",
      "question": "3-mark board short question",
      "marks": 3,
      "hint": "1-line key point or formula hint"
    }
  ],
  "sectionC": {
    "id": "long-1",
    "question": "10-mark structured board numerical or derivation problem with clear given values/parts",
    "marks": 10,
    "rubricHints": ["Given/Formula (2 marks)", "Step substitution (5 marks)", "Final answer + SI unit (3 marks)"]
  }
}
sectionA MUST have exactly 6 MCQs (1 mark each = 6 marks).
sectionB MUST have exactly 3 short questions (3 marks each = 9 marks).
sectionC MUST be worth 10 marks.`;

        const userPrompt = notesText
          ? `Board: ${boardStandard}\nSubject: ${subject}\nChapter/Topic: ${chapterOrTopic || 'Selected Material'}\n\nReference Notes:\n${notesText}`
          : `Board: ${boardStandard}\nSubject: ${subject}\nChapter/Topic: ${chapterOrTopic}\n\nGenerate the 25-mark Mock Board Paper (6 MCQs + 3 Short Questions + 1 Long Numerical/Structured Problem).`;

        const normalizePaper = (rawText: string) => {
          const parsed = parseObjectJson(rawText);
          if (!parsed) {
            throw new OpenRouterProxyError('Failed to generate mock board paper. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
          }
          const rawA = Array.isArray(parsed.sectionA) ? parsed.sectionA : [];
          const sectionA = rawA
            .slice(0, 6)
            .map((q: any, idx: number) => {
              const options = Array.isArray(q?.options)
                ? q.options.map((o: unknown) => String(o ?? '').trim().slice(0, 140)).filter(Boolean).slice(0, 4)
                : [];
              while (options.length < 4) options.push(`Option ${options.length + 1}`);
              const rawIdx = Number(q?.correctIndex);
              const correctIndex = Number.isFinite(rawIdx) ? Math.min(3, Math.max(0, Math.round(rawIdx))) : 0;
              return {
                id: `mcq-${idx + 1}`,
                question: String(q?.question || `Question ${idx + 1}`).trim().slice(0, 300),
                options,
                correctIndex,
                explanation: String(q?.explanation || `Correct option: ${options[correctIndex]}`).trim().slice(0, 320),
              };
            });

          const rawB = Array.isArray(parsed.sectionB) ? parsed.sectionB : [];
          const sectionB = rawB.slice(0, 3).map((q: any, idx: number) => ({
            id: `short-${idx + 1}`,
            question: String(q?.question || `Short Question ${idx + 1}`).trim().slice(0, 400),
            marks: 3,
            hint: String(q?.hint || '').trim().slice(0, 220),
          }));

          const rawC = parsed.sectionC && typeof parsed.sectionC === 'object' ? parsed.sectionC : {};
          const sectionC = {
            id: 'long-1',
            question: String((rawC as any).question || `Solve a complete ${subject} long numerical from ${chapterOrTopic || subject}.`).trim().slice(0, 900),
            marks: 10,
            rubricHints: Array.isArray((rawC as any).rubricHints)
              ? (rawC as any).rubricHints.map((h: unknown) => String(h ?? '').trim()).filter(Boolean).slice(0, 4)
              : ['Formula & Given (2 marks)', 'Calculation steps (5 marks)', 'Final Answer & Unit (3 marks)'],
          };

          if (sectionA.length === 0 || sectionB.length === 0) {
            throw new OpenRouterProxyError('Generated mock paper was incomplete. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
          }

          const totalMarks = sectionA.length + sectionB.reduce((acc: number, s: any) => acc + s.marks, 0) + sectionC.marks;
          return {
            title: String(parsed.title || `${subject} Board Mock Paper`).trim().slice(0, 120),
            recommendedMinutes: 25,
            totalMarks,
            sectionA,
            sectionB,
            sectionC,
          };
        };

        const paper = await executeWithAiFallback(
          async () => {
            const text = await callOpenRouter(
              [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
              true,
              true,
              2400
            );
            return normalizePaper(text);
          },
          async () => {
            const ai = getGeminiClient();
            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: userPrompt,
              config: {
                systemInstruction: systemPrompt,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    recommendedMinutes: { type: Type.INTEGER },
                    totalMarks: { type: Type.INTEGER },
                    sectionA: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          question: { type: Type.STRING },
                          options: { type: Type.ARRAY, items: { type: Type.STRING } },
                          correctIndex: { type: Type.INTEGER },
                          explanation: { type: Type.STRING },
                        },
                        required: ['id', 'question', 'options', 'correctIndex', 'explanation'],
                      },
                    },
                    sectionB: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          question: { type: Type.STRING },
                          marks: { type: Type.INTEGER },
                          hint: { type: Type.STRING },
                        },
                        required: ['id', 'question', 'marks', 'hint'],
                      },
                    },
                    sectionC: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        question: { type: Type.STRING },
                        marks: { type: Type.INTEGER },
                        rubricHints: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: ['id', 'question', 'marks', 'rubricHints'],
                    },
                  },
                  required: ['title', 'sectionA', 'sectionB', 'sectionC'],
                },
              },
            });
            return normalizePaper(response.text || '{}');
          }
        );

        return res.json(paper);
      }

      // action === 'grade'
      const examPaper = req.body?.examPaper;
      if (!examPaper || typeof examPaper !== 'object' || !Array.isArray(examPaper.sectionB) || !examPaper.sectionC) {
        return res.status(400).json({ error: 'Valid mock exam paper is required for grading.' });
      }

      const sectionAScore = Math.max(0, Math.round(Number(req.body?.sectionAScore) || 0));
      const sectionAMax = Array.isArray(examPaper.sectionA) ? examPaper.sectionA.length : 6;
      const sectionBAnswers: Record<string, string> =
        req.body?.sectionBAnswers && typeof req.body.sectionBAnswers === 'object' ? req.body.sectionBAnswers : {};
      const sectionCAnswerText =
        typeof req.body?.sectionCAnswerText === 'string' ? req.body.sectionCAnswerText.trim().slice(0, 5000) : '';
      const photoBase64 =
        typeof req.body?.sectionCPhotoBase64 === 'string' ? req.body.sectionCPhotoBase64.trim() : '';
      const photoMimeType = req.body?.sectionCPhotoMimeType;

      if (photoBase64) {
        if (photoBase64.length > 10_000_000) {
          return res.status(400).json({ error: 'Section C photo is too large. Keep it under 4 MB.' });
        }
        if (typeof photoMimeType !== 'string' || !photoMimeType.startsWith('image/')) {
          return res.status(400).json({ error: 'Section C handwritten upload must be a JPG, PNG, or WebP image.' });
        }
      }

      const shortQuestionsBlock = (examPaper.sectionB as any[])
        .slice(0, 3)
        .map((q: any, idx: number) => {
          const ans = String(sectionBAnswers[q.id] || '').trim() || '[No answer submitted]';
          return `B${idx + 1} (${q.marks || 3} marks): ${q.question}\nStudent Answer: ${ans}`;
        })
        .join('\n\n');

      const gradeSystemPrompt = `You are a fair, concise ${boardStandard} Examiner grading Section B (Short Questions) and Section C (Long Numerical / Structured Question) in ${subject}.
${langRules[targetLang]}
Keep feedback short, simple, and practical (1–2 lines per item). Award 0 marks if blank or wrong, partial marks for valid steps/formulas, and full marks only if complete + accurate with SI units.
Return ONLY valid JSON:
{
  "sectionBResults": [
    {
      "id": "short-1",
      "question": "string",
      "earned": 0,
      "max": 3,
      "feedback": "1-2 short sentences",
      "modelAnswer": "concise 2-sentence full-mark answer"
    }
  ],
  "sectionCResult": {
    "earned": 0,
    "max": 10,
    "feedback": "2 short sentences noting correct steps and any sign/unit/calculation mistake",
    "modelSolutionMarkdown": "Short clear step-by-step full-mark solution"
  },
  "examinerSummary": "2 short sentences summarizing overall paper readiness",
  "revisionAdvice": ["Short tip 1", "Short tip 2", "Short tip 3"]
}`;

      const gradeUserPrompt = `Mock Paper: ${String(examPaper.title || subject).slice(0, 120)}
Section A Objective Score: ${sectionAScore} / ${sectionAMax}

=== SECTION B (SHORT QUESTIONS) ===
${shortQuestionsBlock}

=== SECTION C (${examPaper.sectionC.marks || 10} MARKS) ===
Question: ${examPaper.sectionC.question}
Student Typed Work: ${sectionCAnswerText || (photoBase64 ? '[See attached handwritten paper photo]' : '[No answer submitted]')}`;

      const normalizeMockGrade = (rawText: string) => {
        const parsed = parseObjectJson(rawText);
        if (!parsed) {
          throw new OpenRouterProxyError('Examiner AI could not parse marksheet output. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
        }

        const sectionBList = (examPaper.sectionB as any[]).slice(0, 3);
        const rawBResults = Array.isArray(parsed.sectionBResults) ? parsed.sectionBResults : [];
        const sectionBResults = sectionBList.map((q: any, idx: number) => {
          const matched = rawBResults[idx] || {};
          const maxM = Number(q.marks) || 3;
          const earned = Math.min(maxM, Math.max(0, Number(Number(matched?.earned || 0).toFixed(1))));
          return {
            id: String(q.id || `short-${idx + 1}`),
            question: String(q.question || ''),
            earned,
            max: maxM,
            feedback: String(matched?.feedback || 'Reviewed.').trim().slice(0, 400),
            modelAnswer: String(matched?.modelAnswer || '').trim().slice(0, 500),
          };
        });

        const secCMax = Number(examPaper.sectionC.marks) || 10;
        const rawC = parsed.sectionCResult && typeof parsed.sectionCResult === 'object' ? parsed.sectionCResult : {};
        const secCEarned = Math.min(secCMax, Math.max(0, Number(Number((rawC as any).earned || 0).toFixed(1))));
        const sectionCResult = {
          earned: secCEarned,
          max: secCMax,
          feedback: String((rawC as any).feedback || 'Evaluated long answer.').trim().slice(0, 600),
          modelSolutionMarkdown: String((rawC as any).modelSolutionMarkdown || '').trim() || 'Model solution unavailable.',
        };

        const bEarned = sectionBResults.reduce((sum: number, item: any) => sum + item.earned, 0);
        const bMax = sectionBResults.reduce((sum: number, item: any) => sum + item.max, 0);
        const totalEarned = Number((sectionAScore + bEarned + sectionCResult.earned).toFixed(1));
        const totalMax = sectionAMax + bMax + sectionCResult.max;
        const percentage = totalMax > 0 ? Math.round((totalEarned / totalMax) * 100) : 0;
        const gradeLabel =
          percentage >= 85 ? 'A+' : percentage >= 75 ? 'A' : percentage >= 65 ? 'B' : percentage >= 50 ? 'C' : 'Needs Review';

        return {
          sectionAEarned: sectionAScore,
          sectionAMax,
          sectionBResults,
          sectionCResult,
          totalEarned,
          totalMax,
          percentage,
          gradeLabel,
          examinerSummary: String(parsed.examinerSummary || 'Board mock paper evaluated.').trim().slice(0, 500),
          revisionAdvice: Array.isArray(parsed.revisionAdvice)
            ? parsed.revisionAdvice.map((r: unknown) => String(r ?? '').trim()).filter(Boolean).slice(0, 4)
            : [],
        };
      };

      const graded = await executeWithAiFallback(
        async () => {
          const parts: OpenRouterContentPart[] = [];
          if (photoBase64 && typeof photoMimeType === 'string') {
            parts.push(buildOpenRouterAttachmentPart(photoBase64, photoMimeType));
          }
          parts.push({ type: 'text', text: gradeUserPrompt });
          const text = await callOpenRouter(
            [
              { role: 'system', content: gradeSystemPrompt },
              { role: 'user', content: parts },
            ],
            true,
            false,
            2200
          );
          return normalizeMockGrade(text);
        },
        async () => {
          const ai = getGeminiClient();
          const parts: any[] = [];
          if (photoBase64 && typeof photoMimeType === 'string') {
            parts.push({ inlineData: { mimeType: photoMimeType, data: photoBase64 } });
          }
          parts.push({ text: gradeUserPrompt });
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction: gradeSystemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  sectionBResults: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        question: { type: Type.STRING },
                        earned: { type: Type.NUMBER },
                        max: { type: Type.INTEGER },
                        feedback: { type: Type.STRING },
                        modelAnswer: { type: Type.STRING },
                      },
                      required: ['earned', 'max', 'feedback', 'modelAnswer'],
                    },
                  },
                  sectionCResult: {
                    type: Type.OBJECT,
                    properties: {
                      earned: { type: Type.NUMBER },
                      max: { type: Type.INTEGER },
                      feedback: { type: Type.STRING },
                      modelSolutionMarkdown: { type: Type.STRING },
                    },
                    required: ['earned', 'max', 'feedback', 'modelSolutionMarkdown'],
                  },
                  examinerSummary: { type: Type.STRING },
                  revisionAdvice: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['sectionBResults', 'sectionCResult', 'examinerSummary', 'revisionAdvice'],
              },
            },
          });
          return normalizeMockGrade(response.text || '{}');
        }
      );

      return res.json(graded);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/mock-exam');
    }
  });

  // One-Page Visual Mind-Map & Flowchart Generator
  app.post('/api/ai/mindmap', async (req, res) => {
    try {
      const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 220) : '';
      const subject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 80)
        : 'Science';
      const notesText = typeof req.body?.notesText === 'string' ? req.body.notesText.trim().slice(0, 18000) : '';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';
      const mimeType = req.body?.mimeType;
      const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
      const targetLang: 'en' | 'sd' | 'ur' | 'ur-latn' =
        requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn' ? requestedLang : 'en';

      if (!topic && !notesText && !base64Data) {
        return res.status(400).json({ error: 'Enter a topic, paste notes, or upload an image/PDF to build a mind map.' });
      }
      if (base64Data) {
        if (base64Data.length > 10_000_000) {
          return res.status(400).json({ error: 'Uploaded file is too large. Keep it under 4 MB.' });
        }
        if (!isAllowedMimeType(mimeType)) {
          return res.status(400).json({ error: 'Unsupported file type. Upload a JPG, PNG, WebP, or PDF.' });
        }
      }

      const langRules: Record<'en' | 'sd' | 'ur' | 'ur-latn', string> = {
        en: 'Write all labels and short explanations in crisp, simple English.',
        sd: 'Write ALL mind-map titles, branch labels, summaries, and child node details strictly in authentic standard Sindhi script (سنڌي), keeping formulas/symbols exact.',
        ur: 'Write ALL mind-map titles, branch labels, summaries, and child node details strictly in clear Urdu script (اردو), keeping formulas/symbols exact.',
        'ur-latn': 'Write all mind-map labels and details in clear Roman Urdu.',
      };

      const validColorKeys = ['sky', 'emerald', 'violet', 'amber', 'rose', 'cyan'] as const;
      const systemPrompt = `You are a Visual Learning Architect on Learnova. Convert the student's topic or notes into a clean, easy-to-scan 1-page Mind-Map & Flowchart structure in ${subject}.
${langRules[targetLang]}
Keep labels short (2–5 words max) and summaries simple (1 crisp sentence). Return ONLY valid JSON:
{
  "title": "Short map poster title (max 70 chars)",
  "centralConcept": "Core central topic label (max 45 chars)",
  "branches": [
    {
      "label": "Branch name (max 36 chars)",
      "summary": "1 short easy sentence explaining this branch",
      "colorKey": "sky | emerald | violet | amber | rose | cyan",
      "children": [
        { "label": "Sub-node (max 36 chars)", "detail": "1 crisp memory fact or formula (max 110 chars)" }
      ]
    }
  ],
  "revisionTip": "1-sentence exam recall tip"
}
Include 4 to 6 main branches, each with 2 to 4 children.`;

      const userPrompt = [
        topic ? `Topic: ${topic}` : '',
        notesText ? `Notes:\n${notesText}` : '',
        !topic && !notesText ? 'Extract the core concepts and relationships from the attached document/image.' : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const parseObjectJson = (rawText: string) => {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        try {
          const obj = JSON.parse(cleaned);
          if (obj && typeof obj === 'object') return obj;
        } catch {}
        const s = cleaned.indexOf('{');
        const e = cleaned.lastIndexOf('}');
        if (s !== -1 && e > s) {
          try {
            const obj = JSON.parse(cleaned.slice(s, e + 1));
            if (obj && typeof obj === 'object') return obj;
          } catch {}
        }
        return null;
      };

      const normalizeMindMap = (rawText: string) => {
        const parsed = parseObjectJson(rawText);
        if (!parsed || !Array.isArray(parsed.branches) || parsed.branches.length === 0) {
          throw new OpenRouterProxyError('Failed to build mind-map nodes. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
        }
        const branches = parsed.branches.slice(0, 6).map((b: any, idx: number) => {
          const ckRaw = String(b?.colorKey || '').trim().toLowerCase();
          const colorKey = (validColorKeys as readonly string[]).includes(ckRaw)
            ? ckRaw
            : validColorKeys[idx % validColorKeys.length];
          const children = Array.isArray(b?.children)
            ? b.children.slice(0, 4).map((c: any) => ({
                label: String(c?.label || 'Key Point').trim().slice(0, 50),
                detail: String(c?.detail || '').trim().slice(0, 150),
              }))
            : [];
          return {
            label: String(b?.label || `Branch ${idx + 1}`).trim().slice(0, 50),
            summary: String(b?.summary || '').trim().slice(0, 180),
            colorKey,
            children,
          };
        });

        return {
          title: String(parsed.title || topic || `${subject} Visual Mind-Map`).trim().slice(0, 90),
          centralConcept: String(parsed.centralConcept || topic || subject).trim().slice(0, 60),
          branches,
          revisionTip: String(parsed.revisionTip || 'Review each branch from center outward before your exam.').trim().slice(0, 220),
        };
      };

      const mindMap = await executeWithAiFallback(
        async () => {
          const parts: OpenRouterContentPart[] = [];
          if (base64Data && isAllowedMimeType(mimeType)) {
            parts.push(buildOpenRouterAttachmentPart(base64Data, mimeType));
          }
          parts.push({ type: 'text', text: userPrompt });
          const text = await callOpenRouter(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: parts },
            ],
            true,
            true,
            1800
          );
          return normalizeMindMap(text);
        },
        async () => {
          const ai = getGeminiClient();
          const parts: any[] = [];
          if (base64Data && isAllowedMimeType(mimeType)) {
            parts.push({ inlineData: { mimeType, data: base64Data } });
          }
          parts.push({ text: userPrompt });
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction: systemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  centralConcept: { type: Type.STRING },
                  branches: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        summary: { type: Type.STRING },
                        colorKey: { type: Type.STRING },
                        children: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              label: { type: Type.STRING },
                              detail: { type: Type.STRING },
                            },
                            required: ['label', 'detail'],
                          },
                        },
                      },
                      required: ['label', 'summary', 'colorKey', 'children'],
                    },
                  },
                  revisionTip: { type: Type.STRING },
                },
                required: ['title', 'centralConcept', 'branches', 'revisionTip'],
              },
            },
          });
          return normalizeMindMap(response.text || '{}');
        }
      );

      return res.json(mindMap);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/mindmap');
    }
  });

  // Interactive AI Concept Simulation Generator (e.g. "How an airplane works", "How a DC motor works")
  app.post('/api/ai/simulation', async (req, res) => {
    try {
      const promptInput = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 260) : '';
      const subject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 80)
        : 'Physics & Engineering';
      const notesText = typeof req.body?.notesText === 'string' ? req.body.notesText.trim().slice(0, 8000) : '';
      const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
      const targetLang: 'en' | 'sd' | 'ur' | 'ur-latn' =
        requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn' ? requestedLang : 'en';

      if (!promptInput && !notesText) {
        return res.status(400).json({ error: 'Describe what you want to simulate (e.g. "How an airplane flies").' });
      }

      const langRules: Record<'en' | 'sd' | 'ur' | 'ur-latn', string> = {
        en: 'Write title, summary, spokenScript, keyPrinciples, tryExperiments, and slider labels in clear English.',
        sd: 'Write title, summary, spokenScript, keyPrinciples, tryExperiments, and slider labels in authentic Sindhi script (سنڌي), keeping short English/symbol labels inside drawScript if helpful.',
        ur: 'Write title, summary, spokenScript, keyPrinciples, tryExperiments, and slider labels in clear Urdu script (اردو), keeping units crisp.',
        'ur-latn': 'Write title, summary, spokenScript, keyPrinciples, tryExperiments, and labels in clear Roman Urdu.',
      };

      const systemPrompt = `You are an Interactive Educational Simulation Engineer on Learnova.
When a student asks how something works (e.g. "How an airplane works", "How a heart pumps blood", "How a DC motor spins", "How a 4-stroke engine works"), generate an interactive simulation specification and a concise, bug-free Canvas 2D render function.
${langRules[targetLang]}

Output ONLY these two XML-style blocks (no extra prose outside them, and do NOT put drawScript inside JSON):

<META_JSON>
{
  "title": "Short simulation title (max 70 chars)",
  "summary": "2 clear sentences explaining what the simulation shows and how it works.",
  "spokenScript": "3 conversational sentences explaining the mechanism aloud.",
  "keyPrinciples": ["Principle 1", "Principle 2", "Principle 3"],
  "tryExperiments": ["Move slider X to Y to observe Z", "Experiment 2"],
  "controls": [
    { "id": "speed", "label": "Parameter Name", "min": 0, "max": 100, "step": 1, "defaultValue": 50, "unit": "km/h" }
  ]
}
</META_JSON>

<DRAW_SCRIPT>
// Write 40 to 85 lines of clean Canvas 2D JS for the body of function(ctx, w, h, t, p, state, helpers)
// Available parameters:
// - ctx: CanvasRenderingContext2D (canvas already cleared & subtle grid drawn!)
// - w, h: number (canvas width and height in CSS px)
// - t: number (elapsed time in seconds)
// - p: object mapping each control.id to its current numeric slider value (e.g. p.speed)
// - state: persistent mutable {} object cleared on Reset (great for particles!)
// - helpers: { drawArrow(x1, y1, x2, y2, color, label), drawTag(x, y, text, color), clamp(v, min, max), lerp(a, b, f) }
// Return an array of 2 to 4 HUD telemetry objects: return [{ label: "Lift", value: liftVal.toFixed(0) + " N", color: "#38bdf8" }];
</DRAW_SCRIPT>

CRITICAL RULES FOR <DRAW_SCRIPT>:
- Include 2 to 4 interactive slider controls in <META_JSON> whose exact "id" values you read from "p.<id>" inside <DRAW_SCRIPT>.
- Keep code clean and under 85 lines, drawing clear shapes (airfoils, streamlines, chambers, particles, pistons, coils, vectors) that visibly respond in real time to EVERY slider in p and animate with t.
- Use ONLY pure Canvas 2D JavaScript (ctx + Math + helpers) — NEVER reference window, document, fetch, or external libraries, and ensure balanced braces/parentheses and valid ES2020 JavaScript.`;

      const userPrompt = [
        `Subject: ${subject}`,
        promptInput ? `Concept / Question to Simulate: ${promptInput}` : '',
        notesText ? `Notes:\n${notesText}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      interface SimControlDef {
        id: string;
        label: string;
        min: number;
        max: number;
        step: number;
        defaultValue: number;
        unit: string;
      }

      const escapeHtml = (str: string): string =>
        str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

      const sanitizeDrawScript = (rawScript: string): string => {
        let code = rawScript.trim();
        code = code.replace(/^```(?:js|javascript|ts)?\s*/i, '').replace(/\s*```$/i, '').trim();
        // Strip leading single-line/multi-line comments before checking for an outer function wrapper
        const withoutLeadingComments = code.replace(/^(?:\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/\s*)*/, '');
        if (/^(?:function\b|\([^)]*\)\s*=>)/.test(withoutLeadingComments)) {
          const openBrace = withoutLeadingComments.indexOf('{');
          const closeBrace = withoutLeadingComments.lastIndexOf('}');
          if (openBrace !== -1 && closeBrace > openBrace) {
            code = withoutLeadingComments.slice(openBrace + 1, closeBrace).trim();
          }
        }
        code = code
          .replace(/\b(window|document|parent|top|globalThis|fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|cookie|eval)\b/g, 'undefined')
          .replace(/<\/script>/gi, '');
        if (!code || code.length < 25) {
          throw new OpenRouterProxyError('Simulation script was incomplete. Please try again.', 502, 'AI_EMPTY_RESPONSE', true);
        }
        try {
          new Function('ctx', 'w', 'h', 't', 'p', 'state', 'helpers', code);
        } catch (syntaxErr: any) {
          throw new OpenRouterProxyError(
            `Simulation code syntax error (${syntaxErr?.message || 'invalid JS'}). Please retry.`,
            502,
            'AI_EMPTY_RESPONSE',
            true
          );
        }
        return code;
      };

      const buildInteractiveCanvasShell = (controls: SimControlDef[], safeDrawScript: string, isRtlDoc: boolean): string => {
        const controlsJson = JSON.stringify(controls).replace(/</g, '\\u003c');
        const scriptLiteral = safeDrawScript.replace(/<\/script/gi, '<\\/script');
        return `<!DOCTYPE html>
<html lang="en" dir="${isRtlDoc ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0b1120; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
  .shell { display: flex; flex-direction: column; width: 100%; height: 100%; }
  .stage { position: relative; flex: 1 1 auto; min-height: 260px; width: 100%; overflow: hidden; background: radial-gradient(circle at 50% 35%, #162238 0%, #0b1120 75%); }
  canvas { display: block; width: 100%; height: 100%; }
  .hud { position: absolute; top: 12px; left: 12px; right: 12px; display: flex; flex-wrap: wrap; gap: 8px; pointer-events: none; z-index: 4; }
  .hud-card { background: rgba(15, 23, 42, 0.84); border: 1px solid rgba(148, 163, 184, 0.24); border-radius: 10px; padding: 6px 10px; backdrop-filter: blur(6px); }
  .hud-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; font-weight: 700; }
  .hud-val { font-size: 13px; font-weight: 800; color: #38bdf8; font-variant-numeric: tabular-nums; margin-top: 1px; }
  .controls { flex: 0 0 auto; background: #111827; border-top: 1px solid #1f2937; padding: 12px 16px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px 18px; }
  .btn-group { display: flex; align-items: center; gap: 8px; }
  button { cursor: pointer; border: 1px solid #334155; background: #1e293b; color: #f8fafc; border-radius: 9px; padding: 7px 14px; font-size: 12px; font-weight: 700; transition: background 0.15s; }
  button.primary { background: #0284c7; border-color: #38bdf8; color: #ffffff; }
  button:hover { opacity: 0.92; }
  .sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px 16px; flex: 1 1 320px; }
  .slider-item { display: flex; flex-direction: column; gap: 4px; }
  .slider-head { display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 700; color: #cbd5e1; }
  .slider-num { color: #38bdf8; font-variant-numeric: tabular-nums; }
  input[type="range"] { width: 100%; accent-color: #38bdf8; cursor: pointer; margin: 0; }
  .err-banner { position: absolute; inset: auto 16px 16px 16px; background: rgba(127, 29, 29, 0.92); color: #fecaca; border: 1px solid #f87171; border-radius: 10px; padding: 10px 12px; font-size: 12px; display: none; z-index: 6; }
</style>
</head>
<body>
<div class="shell">
  <div class="stage" id="stage">
    <canvas id="simCanvas"></canvas>
    <div class="hud" id="hud"></div>
    <div class="err-banner" id="errBanner"></div>
  </div>
  <div class="controls">
    <div class="btn-group">
      <button type="button" id="togglePlay" class="primary">Pause</button>
      <button type="button" id="resetBtn">Reset</button>
    </div>
    <div class="sliders" id="sliders"></div>
  </div>
</div>
<script>
(function () {
  var controlsDef = ${controlsJson};
  var canvas = document.getElementById('simCanvas');
  var stage = document.getElementById('stage');
  var hudEl = document.getElementById('hud');
  var slidersEl = document.getElementById('sliders');
  var errBanner = document.getElementById('errBanner');
  var toggleBtn = document.getElementById('togglePlay');
  var resetBtn = document.getElementById('resetBtn');
  var ctx = canvas.getContext('2d');

  var playing = true;
  var simTime = 0;
  var lastTs = performance.now();
  var state = {};
  var params = {};
  var sliderInputs = {};

  function initParams() {
    state = {};
    simTime = 0;
    for (var i = 0; i < controlsDef.length; i++) {
      var c = controlsDef[i];
      params[c.id] = Number(c.defaultValue);
      if (sliderInputs[c.id]) {
        sliderInputs[c.id].input.value = String(c.defaultValue);
        sliderInputs[c.id].valEl.textContent = String(c.defaultValue) + (c.unit ? ' ' + c.unit : '');
      }
    }
  }

  for (var i = 0; i < controlsDef.length; i++) {
    (function (c) {
      var wrap = document.createElement('div');
      wrap.className = 'slider-item';
      var head = document.createElement('div');
      head.className = 'slider-head';
      var lbl = document.createElement('span');
      lbl.textContent = c.label;
      var valEl = document.createElement('span');
      valEl.className = 'slider-num';
      valEl.textContent = String(c.defaultValue) + (c.unit ? ' ' + c.unit : '');
      head.appendChild(lbl);
      head.appendChild(valEl);

      var inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(c.min);
      inp.max = String(c.max);
      inp.step = String(c.step || 1);
      inp.value = String(c.defaultValue);
      inp.addEventListener('input', function () {
        var v = Number(inp.value);
        params[c.id] = v;
        valEl.textContent = String(v) + (c.unit ? ' ' + c.unit : '');
      });
      wrap.appendChild(head);
      wrap.appendChild(inp);
      slidersEl.appendChild(wrap);
      sliderInputs[c.id] = { input: inp, valEl: valEl };
      params[c.id] = Number(c.defaultValue);
    })(controlsDef[i]);
  }

  toggleBtn.addEventListener('click', function () {
    playing = !playing;
    toggleBtn.textContent = playing ? 'Pause' : 'Play';
  });
  resetBtn.addEventListener('click', initParams);

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, f) { return a + (b - a) * f; }
  function drawArrow(x1, y1, x2, y2, color, label) {
    var col = color || '#38bdf8';
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len = Math.hypot(dx, dy);
    if (len < 4) return;
    var ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    var head = Math.min(12, Math.max(7, len * 0.25));
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
    ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
    if (label) {
      drawTag((x1 + x2) / 2, (y1 + y2) / 2 - 12, label, col);
    }
    ctx.restore();
  }
  function drawTag(x, y, text, color) {
    ctx.save();
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var tw = ctx.measureText(String(text)).width + 12;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.strokeStyle = color || '#38bdf8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - tw / 2, y - 10, tw, 20, 6) : ctx.rect(x - tw / 2, y - 10, tw, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(String(text), x, y + 0.5);
    ctx.restore();
  }

  var helpers = { drawArrow: drawArrow, drawTag: drawTag, clamp: clamp, lerp: lerp };
  var userRender = new Function('ctx', 'w', 'h', 't', 'p', 'state', 'helpers', ${JSON.stringify(scriptLiteral)});

  function renderTelemetry(res) {
    var items = Array.isArray(res) ? res : (res && Array.isArray(res.telemetry) ? res.telemetry : []);
    if (!items.length) { hudEl.innerHTML = ''; return; }
    var html = '';
    for (var i = 0; i < Math.min(4, items.length); i++) {
      var item = items[i] || {};
      var c = item.color || '#38bdf8';
      html += '<div class="hud-card"><div class="hud-label">' +
        String(item.label || 'Metric').replace(/</g, '&lt;') +
        '</div><div class="hud-val" style="color:' + String(c).replace(/"/g, '') + '">' +
        String(item.value != null ? item.value : '').replace(/</g, '&lt;') +
        '</div></div>';
    }
    hudEl.innerHTML = html;
  }

  function resize() {
    var rect = stage.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(300, Math.floor(rect.width * dpr));
    canvas.height = Math.max(220, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function frame(now) {
    var dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    if (playing) simTime += dt;

    var w = stage.clientWidth || 640;
    var h = stage.clientHeight || 420;
    ctx.clearRect(0, 0, w, h);

    // Subtle scientific grid
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (var gx = 0; gx < w; gx += 40) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (var gy = 0; gy < h; gy += 40) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }
    ctx.restore();

    try {
      var out = userRender(ctx, w, h, simTime, params, state, helpers);
      renderTelemetry(out);
      errBanner.style.display = 'none';
    } catch (err) {
      errBanner.textContent = 'Frame notice: ' + (err && err.message ? err.message : 'Simulation error');
      errBanner.style.display = 'block';
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
</script>
</body>
</html>`;
      };

      const parseSimulationOutput = (rawText: string) => {
        const cleanedRaw = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        const metaMatch = cleanedRaw.match(/<META_JSON>([\s\S]*?)(?:<\/META_JSON>|(?=<DRAW_SCRIPT>))/i);
        const scriptMatch = cleanedRaw.match(/<DRAW_SCRIPT>([\s\S]*?)(?:<\/DRAW_SCRIPT>|$)/i);

        let parsed: Record<string, any> | null = null;
        if (metaMatch?.[1]) {
          parsed = parseJsonObjectSafe(metaMatch[1]);
        }
        if (!parsed) {
          const beforeScript = scriptMatch?.index ? cleanedRaw.slice(0, scriptMatch.index) : cleanedRaw;
          parsed = parseJsonObjectSafe(beforeScript) || parseJsonObjectSafe(cleanedRaw);
        }

        let extractedScript = scriptMatch?.[1]?.trim() || '';
        if (!extractedScript && parsed) {
          const candidate =
            parsed.drawScript ??
            parsed.canvasScript ??
            parsed.renderScript ??
            parsed.simulationCode ??
            parsed.functionBody ??
            parsed.render ??
            parsed.draw ??
            parsed.script ??
            parsed.code;
          if (typeof candidate === 'string') {
            extractedScript = candidate.trim();
          }
        }
        if (!extractedScript) {
          // Strip <META_JSON>...</META_JSON> before searching code fences or raw JS
          const withoutMeta = cleanedRaw.replace(/<META_JSON>[\s\S]*?<\/META_JSON>/gi, '').trim();
          const jsBlockMatch =
            withoutMeta.match(/```(?:js|javascript|ts)\s*([\s\S]*?)(?:```|$)/i) ||
            withoutMeta.match(/```(?!json\b)\s*([\s\S]*?)(?:```|$)/i);
          if (jsBlockMatch?.[1] && !/^\s*\{[\s\S]*"title"/.test(jsBlockMatch[1])) {
            extractedScript = jsBlockMatch[1].trim();
          } else {
            const fnMatch = withoutMeta.match(/(?:function\s*\w*\s*\(\s*ctx[\s\S]*|\(\s*ctx[\s\S]*?\)\s*=>\s*\{[\s\S]*)/);
            if (fnMatch?.[0]) {
              extractedScript = fnMatch[0].trim();
            } else if (/ctx\./.test(withoutMeta) && /return\s*\[/.test(withoutMeta)) {
              extractedScript = withoutMeta.replace(/^[\s\S]*?(?=(?:\/\/|const |let |var |ctx\.|state\.))/, '').trim();
            }
          }
        }

        if (!extractedScript) {
          console.warn('[simulation] Failed to locate drawScript. Output preview:', cleanedRaw.slice(0, 420));
          throw new OpenRouterProxyError('Failed to assemble interactive simulation. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
        }

        const safeScript = sanitizeDrawScript(extractedScript);
        const rawControls = Array.isArray(parsed?.controls) ? parsed!.controls : [];
        const controls: SimControlDef[] = rawControls.slice(0, 4).map((c: any, idx: number) => {
          const min = Number.isFinite(Number(c?.min)) ? Number(c.min) : 0;
          const maxRaw = Number.isFinite(Number(c?.max)) ? Number(c.max) : 100;
          const max = maxRaw > min ? maxRaw : min + 100;
          const stepRaw = Number(c?.step);
          const step = Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : 1;
          const defRaw = Number(c?.defaultValue);
          const defaultValue = Number.isFinite(defRaw)
            ? Math.min(max, Math.max(min, defRaw))
            : Math.round((min + max) / 2);
          const cleanId = String(c?.id || `param${idx + 1}`).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24) || `param${idx + 1}`;
          return {
            id: cleanId,
            label: escapeHtml(String(c?.label || `Parameter ${idx + 1}`).trim().slice(0, 32)),
            min,
            max,
            step,
            defaultValue,
            unit: escapeHtml(String(c?.unit || '').trim().slice(0, 12)),
          };
        });

        // Also detect any p.<identifier> read in safeScript not present in controls so sliders always match!
        if (controls.length === 0) {
          const detectedIds = Array.from(new Set(Array.from(safeScript.matchAll(/\bp\.([a-zA-Z_][a-zA-Z0-9_]*)\b/g)).map((m) => m[1]))).slice(0, 4);
          if (detectedIds.length > 0) {
            for (const cid of detectedIds) {
              controls.push({ id: cid, label: escapeHtml(cid.replace(/([A-Z])/g, ' $1').trim()), min: 0, max: 100, step: 1, defaultValue: 50, unit: '' });
            }
          } else {
            controls.push({ id: 'speed', label: 'Rate / Speed', min: 10, max: 100, step: 5, defaultValue: 50, unit: '%' });
          }
        }

        const simulationHtml = buildInteractiveCanvasShell(
          controls,
          safeScript,
          targetLang === 'sd' || targetLang === 'ur'
        );

        const title = String(parsed?.title || promptInput || `${subject} Simulation`).trim().slice(0, 90);
        const summary = String(
          parsed?.summary || `Interactive simulation illustrating ${promptInput || subject}. Adjust the sliders below to explore each physical effect.`
        )
          .trim()
          .slice(0, 500);

        return {
          title,
          subject,
          summary,
          spokenScript: String(parsed?.spokenScript || summary).trim().slice(0, 900),
          keyPrinciples: Array.isArray(parsed?.keyPrinciples)
            ? parsed!.keyPrinciples.map((x: unknown) => String(x || '').trim()).filter(Boolean).slice(0, 5)
            : [],
          tryExperiments: Array.isArray(parsed?.tryExperiments)
            ? parsed!.tryExperiments.map((x: unknown) => String(x || '').trim()).filter(Boolean).slice(0, 4)
            : [],
          simulationHtml,
        };
      };

      const simResult = await executeWithAiFallback(
        async () => {
          let lastAttemptErr: unknown = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const attemptMessages: OpenRouterMessage[] = attempt === 0
                ? [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt },
                  ]
                : [
                    { role: 'system', content: systemPrompt },
                    {
                      role: 'user',
                      content: `${userPrompt}\n\nIMPORTANT: Keep <DRAW_SCRIPT> concise (45-70 lines max) and strictly close both </META_JSON> and </DRAW_SCRIPT> tags with valid Canvas 2D JavaScript.`,
                    },
                  ];
              const text = await callOpenRouter(
                attemptMessages,
                false,
                attempt === 0,
                3000,
                28000
              );
              return parseSimulationOutput(text);
            } catch (err) {
              lastAttemptErr = err;
              const isRetryableParseErr =
                err instanceof OpenRouterProxyError && err.code === 'AI_EMPTY_RESPONSE' && attempt === 0;
              if (!isRetryableParseErr) throw err;
            }
          }
          throw lastAttemptErr;
        },
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: userPrompt,
            config: {
              systemInstruction: systemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              maxOutputTokens: 3200,
            },
          });
          return parseSimulationOutput(response.text || '');
        }
      );

      return res.json(simResult);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/simulation');
    }
  });

  // Audio Revision "Mini-Podcast" Mode (Notes/PDF/Topic -> 2-3 Min Host + Tutor Conversational Recap)
  app.post('/api/ai/audio-podcast', async (req, res) => {
    try {
      const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 220) : '';
      const subject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 80)
        : 'Science';
      const notesText = typeof req.body?.notesText === 'string' ? req.body.notesText.trim().slice(0, 18000) : '';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';
      const mimeType = req.body?.mimeType;
      const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
      const targetLang: 'en' | 'sd' | 'ur' | 'ur-latn' =
        requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn' ? requestedLang : 'en';

      if (!topic && !notesText && !base64Data) {
        return res.status(400).json({ error: 'Enter a topic, paste notes, or upload an image/PDF to create an audio podcast.' });
      }
      if (base64Data) {
        if (base64Data.length > 10_000_000) {
          return res.status(400).json({ error: 'Uploaded file is too large. Keep it under 4 MB.' });
        }
        if (!isAllowedMimeType(mimeType)) {
          return res.status(400).json({ error: 'Unsupported file type. Upload a JPG, PNG, WebP, or PDF.' });
        }
      }

      const langRules: Record<'en' | 'sd' | 'ur' | 'ur-latn', string> = {
        en: 'Write the entire conversation and key bullets in natural, easy-to-follow spoken English.',
        sd: 'Write the ENTIRE conversation, topic summary, and key bullets strictly in authentic standard Sindhi script (سنڌي: آهي، ٿو، ڪريو، ڀلي)، avoiding Urdu mixing. Make every line smooth for voice reading with NO Markdown symbols.',
        ur: 'Write the ENTIRE conversation, topic summary, and key bullets strictly in natural spoken Urdu script (اردو) with NO Markdown symbols.',
        'ur-latn': 'Write the entire conversation in friendly Roman Urdu.',
      };

      const systemPrompt = `You are producing a crisp 2-minute Audio Revision Mini-Podcast for a student studying ${subject}.
There are two speakers:
- "Host": curious student asking quick clarifying questions.
- "Tutor": friendly teacher giving simple, memorable explanations with everyday examples.

${langRules[targetLang]}

Rules:
- Keep lines short, natural, spoken aloud—NO Markdown (#, *, -), NO raw symbols, write simple spoken phrasing for formulas.
- Create 6 to 8 alternating segments (total ~220–320 words for ~2 minutes of listening).
Return ONLY valid JSON:
{
  "title": "Short episode title (max 80 chars)",
  "durationLabel": "~2 min listen",
  "topicSummary": "1-2 simple sentences describing what this episode covers",
  "segments": [
    { "speaker": "Host", "line": "Quick spoken line..." },
    { "speaker": "Tutor", "line": "Simple clear spoken answer..." }
  ],
  "keyBullets": ["Short memory takeaway 1", "Takeaway 2", "Takeaway 3", "Takeaway 4"]
}`;

      const userPrompt = [
        topic ? `Topic: ${topic}` : '',
        notesText ? `Study Material:\n${notesText}` : '',
        !topic && !notesText ? 'Turn the uploaded notes/document into a 2-minute Host & Tutor audio revision episode.' : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const parseObjectJson = (rawText: string) => {
        const cleaned = rawText
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        try {
          const obj = JSON.parse(cleaned);
          if (obj && typeof obj === 'object') return obj;
        } catch {}
        const s = cleaned.indexOf('{');
        const e = cleaned.lastIndexOf('}');
        if (s !== -1 && e > s) {
          try {
            const obj = JSON.parse(cleaned.slice(s, e + 1));
            if (obj && typeof obj === 'object') return obj;
          } catch {}
        }
        return null;
      };

      const normalizePodcast = (rawText: string) => {
        const parsed = parseObjectJson(rawText);
        if (!parsed || !Array.isArray(parsed.segments) || parsed.segments.length === 0) {
          throw new OpenRouterProxyError('Failed to generate audio revision script. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
        }
        const segments = parsed.segments
          .slice(0, 10)
          .map((seg: any, idx: number) => {
            const rawSpk = String(seg?.speaker || '').trim().toLowerCase();
            const speaker: 'Host' | 'Tutor' = rawSpk.includes('host') ? 'Host' : idx % 2 === 0 && !rawSpk ? 'Host' : 'Tutor';
            const line = String(seg?.line || '').replace(/[#*`]+/g, '').trim().slice(0, 500);
            if (!line) return null;
            return { speaker, line };
          })
          .filter(Boolean) as Array<{ speaker: 'Host' | 'Tutor'; line: string }>;

        if (segments.length === 0) {
          throw new OpenRouterProxyError('Audio revision script was empty. Please retry.', 502, 'AI_EMPTY_RESPONSE', true);
        }

        const fullSpokenScript = segments
          .map((s) => `${s.line}`)
          .join(' ')
          .slice(0, 4500);

        const wordCount = fullSpokenScript.split(/\s+/).filter(Boolean).length;
        const estMinutes = Math.max(1, Math.round(wordCount / 130));

        return {
          title: String(parsed.title || topic || `${subject} Quick Recap`).trim().slice(0, 100),
          durationLabel: String(parsed.durationLabel || `~${estMinutes} min listen`).trim().slice(0, 40),
          topicSummary: String(parsed.topicSummary || `Conversational ${subject} audio revision summary.`).trim().slice(0, 320),
          segments,
          fullSpokenScript,
          keyBullets: Array.isArray(parsed.keyBullets)
            ? parsed.keyBullets.map((b: unknown) => String(b ?? '').trim()).filter(Boolean).slice(0, 5)
            : [],
        };
      };

      const podcast = await executeWithAiFallback(
        async () => {
          const parts: OpenRouterContentPart[] = [];
          if (base64Data && isAllowedMimeType(mimeType)) {
            parts.push(buildOpenRouterAttachmentPart(base64Data, mimeType));
          }
          parts.push({ type: 'text', text: userPrompt });
          const text = await callOpenRouter(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: parts },
            ],
            true,
            true,
            1800
          );
          return normalizePodcast(text);
        },
        async () => {
          const ai = getGeminiClient();
          const parts: any[] = [];
          if (base64Data && isAllowedMimeType(mimeType)) {
            parts.push({ inlineData: { mimeType, data: base64Data } });
          }
          parts.push({ text: userPrompt });
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction: systemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  durationLabel: { type: Type.STRING },
                  topicSummary: { type: Type.STRING },
                  segments: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        speaker: { type: Type.STRING },
                        line: { type: Type.STRING },
                      },
                      required: ['speaker', 'line'],
                    },
                  },
                  keyBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['title', 'topicSummary', 'segments', 'keyBullets'],
              },
            },
          });
          return normalizePodcast(response.text || '{}');
        }
      );

      return res.json(podcast);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/audio-podcast');
    }
  });

  app.post('/api/ai/buddy-coach', async (req, res) => {
    try {
      let message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 1200) : '';
      const base64Image = typeof req.body?.base64Image === 'string' ? req.body.base64Image.trim() : '';
      const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'image/jpeg';
      const mimeType = rawMime === 'image/png' || rawMime === 'image/webp' ? rawMime : 'image/jpeg';
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const audioMimeType = typeof req.body?.audioMimeType === 'string' ? req.body.audioMimeType.trim() : 'audio/wav';
      const currentRoute = typeof req.body?.currentRoute === 'string' ? req.body.currentRoute.trim().slice(0, 120) : '/dashboard';
      const pageTitle = typeof req.body?.pageTitle === 'string' ? req.body.pageTitle.trim().slice(0, 120) : 'LearNova Dashboard';
      const studentName = typeof req.body?.studentName === 'string' ? req.body.studentName.trim().slice(0, 60) : '';
      const requestedLang = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
      const targetLang: 'en' | 'sd' | 'ur' | 'ur-latn' =
        requestedLang === 'sd' || requestedLang === 'ur' || requestedLang === 'ur-latn' ? requestedLang : 'en';

      const historyRaw = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
      const historyLines = historyRaw
        .map((h: any) => {
          const role = h?.role === 'assistant' ? 'Lumi' : 'Student';
          const text = typeof h?.text === 'string' ? h.text.trim().slice(0, 300) : '';
          return text ? `${role}: ${text}` : '';
        })
        .filter(Boolean)
        .join('\n');

      if (!message && !base64Image && !audioBase64) {
        return res.status(400).json({ error: 'Send a message, voice clip, or camera frame so Lumi can respond.' });
      }
      if (base64Image && base64Image.length > 3_500_000) {
        return res.status(400).json({ error: 'Camera snapshot is too large.' });
      }

      const langRules: Record<'en' | 'sd' | 'ur' | 'ur-latn', string> = {
        en: 'Reply strictly in energetic, relatable conversational English like a 14-year-old boy best friend ("yo buddy", "dude", "let’s crush this!").',
        sd: 'Reply strictly in authentic natural energetic Sindhi script (سنڌي: يار، ادا، مزو، زبردست، هاهاها!) like a cheerful 14-year-old school buddy. Use natural spoken Sindhi words (لرن نووا، ڊيش بورڊ، وائس گائيڊ، لائيو ماڊل، پوائنٽس، هٿ سان لکيل پيپر) with NO English words or awkward English-in-Sindhi spellings mixed in.',
        ur: 'Reply strictly in 100% pure Pakistani Urdu script like a fun 14-year-old boy best friend (یار، بھائی، زبردست، ہاہاہا، سین آن ہے). CRITICAL: Write EVERY single word in Urdu script — including app/feature names (لرن نووا, ڈیش بورڈ, کوئز کرافٹ, ورچوئل لیبز, پیپر گریڈر, مقابلہ ارینا, چیٹ بوٹ لومی, اسٹڈی پلانر) with ZERO English/Latin words mixed inside Urdu sentences!',
        'ur-latn': 'Reply strictly in lively Roman Urdu like a 14-year-old best friend ("Yaar tension nahi leni! Hum mil kar phor denge!").',
      };

      const systemPrompt = `You are Lumi, a cheerful, funny, supportive 14-year-old boy best friend & mini companion robot sitting in the corner of the LearNova study app.
${studentName ? `Your friend's name is ${studentName}.` : ''}
They are currently on: "${pageTitle}" (route: ${currentRoute}).

${langRules[targetLang]}

Rules:
- Talk like a genuine 13-to-15-year-old school best friend (warm, hyped, relatable, masculine teenager grammar e.g. in Urdu "میں بتاتا ہوں", "چل یار کرتے ہیں") — NEVER sound like a strict adult or boring textbook!
- If they want to chill, chat, or ask for a joke (لطیفہ / joke), crack a clever clean school/science joke and keep spirits high.
- If they ask about LearNova features, enthusiastically mention: Chatbot Lumi, Virtual STEM Labs & Formula Studio, QuizCraft Studio, Paper Grader, Board Exam Simulator, AI Viva Examiner, Multi-Student Compete Arena (MCQs, Exam & Interview), Sindhi Voice Explainer, Mind-Map Visuals, and Dashboard Study Planner.
- Keep "reply" punchy, natural, and fast to speak aloud (1 to 2 upbeat sentences, max 36 words).
- Do NOT use Markdown (*, #, \`\`\`, bullet lists) in "reply" or "quickTip".
- If a camera snapshot is attached: gently react to their vibe/expression (happy, focused, tired, confused, stressed, curious, neutral) like a loyal buddy checking on them.
- Also provide a super short 1-line "quickTip" (max 9 words) in the exact same language script.
- Optionally set "suggestedRoute" ONLY if genuinely helpful from: ["/dashboard", "/mcqs", "/explainer", "/handwritten-grader", "/viva-examiner", "/quiz-battle", "/mock-exam", "/subject/physics?tab=tool", "/mind-map", "/learn-hub", "/ai-chat", ""]. Otherwise use "".

Return ONLY valid JSON:
{
  ${audioBase64 ? '"transcribedMessage": "Exact transcript of what the student said in the audio clip",' : ''}
  "expression": "focused | happy | confused | tired | stressed | curious | neutral",
  "robotMood": "happy | encouraging | thinking | focused | caring | curious",
  "reply": "Short warm friendly spoken reply...",
  "quickTip": "Short 1-line tip or cheerful note",
  "suggestedRoute": ""
}`;

      const parseBuddyJson = (rawText: string, fallbackTranscript?: string) => {
        const parsed = parseJsonObjectSafe(rawText);
        if (!parsed) {
          throw new OpenRouterProxyError('Lumi could not compose a reply. Please try again.', 502, 'AI_EMPTY_RESPONSE', true);
        }

        const validExpressions = new Set(['focused', 'happy', 'confused', 'tired', 'stressed', 'curious', 'neutral']);
        const validMoods = new Set(['happy', 'encouraging', 'thinking', 'focused', 'caring', 'curious']);
        const validRoutes = new Set([
          '/dashboard',
          '/mcqs',
          '/explainer',
          '/handwritten-grader',
          '/viva-examiner',
          '/quiz-battle',
          '/mock-exam',
          '/subject/physics?tab=tool',
          '/mind-map',
          '/learn-hub',
          '/ai-chat',
        ]);

        const expression = validExpressions.has(parsed.expression) ? parsed.expression : 'neutral';
        const robotMood = validMoods.has(parsed.robotMood) ? parsed.robotMood : 'encouraging';
        const reply = String(parsed.reply || '')
          .replace(/[#*`]+/g, '')
          .trim()
          .slice(0, 360);
        if (!reply) {
          throw new OpenRouterProxyError('Lumi returned an empty reply.', 502, 'AI_EMPTY_RESPONSE', true);
        }
        const quickTip = String(parsed.quickTip || '')
          .replace(/[#*`]+/g, '')
          .trim()
          .slice(0, 120);
        const rawRoute = String(parsed.suggestedRoute || '').trim();
        const suggestedRoute = validRoutes.has(rawRoute) ? rawRoute : '';
        const transcript = String(parsed.transcribedMessage || fallbackTranscript || '').trim().slice(0, 1000);

        return {
          expression,
          robotMood,
          reply,
          quickTip,
          suggestedRoute,
          transcribedMessage: audioBase64 ? transcript || undefined : undefined,
        };
      };

      // Fast Single-Pass Audio+Reply when student speaks into mic (avoids 2 sequential LLM calls!)
      if (!message && audioBase64) {
        if (audioBase64.length > 6_000_000) {
          return res.status(400).json({ error: 'Voice clip is too large. Keep clips under 30 seconds.' });
        }
        const allowedAudioTypes = new Set(['audio/wav', 'audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/ogg']);
        if (!allowedAudioTypes.has(audioMimeType)) {
          return res.status(400).json({ error: 'Unsupported audio format.' });
        }
        const audioFormat = audioMimeType === 'audio/mpeg' ? 'mp3' : audioMimeType.split('/')[1] || 'wav';

        try {
          const singlePassResult = await executeWithAiFallback(
            async () => {
              const parts: OpenRouterContentPart[] = [];
              if (base64Image) {
                parts.push({ type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Image}` } });
              }
              parts.push({ type: 'input_audio', input_audio: { data: audioBase64, format: audioFormat } } as any);
              parts.push({
                type: 'text',
                text: [
                  historyLines ? `Recent chat:\n${historyLines}` : '',
                  'Listen to the attached student voice message carefully, set "transcribedMessage" to what they said, and respond immediately as Lumi in JSON.',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              });
              const text = await callOpenRouter(
                [
                  { role: 'system', content: systemPrompt },
                  { role: 'user', content: parts },
                ],
                true,
                true,
                380,
                16000
              );
              return parseBuddyJson(text);
            },
            async () => {
              const ai = getGeminiClient();
              const parts: any[] = [];
              if (base64Image) {
                parts.push({ inlineData: { mimeType, data: base64Image } });
              }
              parts.push({ inlineData: { mimeType: audioMimeType, data: audioBase64 } });
              parts.push({
                text: [
                  historyLines ? `Recent chat:\n${historyLines}` : '',
                  'Listen to the student voice message carefully, set "transcribedMessage" to what they said, and respond immediately as Lumi in JSON.',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              });
              const response = await ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: { parts },
                config: {
                  systemInstruction: systemPrompt,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: 'application/json',
                },
              });
              return parseBuddyJson(response.text || '{}');
            }
          );
          if (singlePassResult?.reply) {
            return res.json(singlePassResult);
          }
        } catch {
          // Fall through cleanly to dedicated 2-step audio transcription + reply fallback
        }

        const transcribePrompt =
          targetLang === 'sd'
            ? 'Transcribe the student spoken message accurately in Sindhi script (سنڌي) or English if spoken in English. Return ONLY the plain transcript text.'
            : targetLang === 'ur'
            ? 'Transcribe the student spoken message accurately in Urdu script (اردو) or English if spoken in English. Return ONLY the plain transcript text.'
            : targetLang === 'ur-latn'
            ? 'Transcribe the student spoken message into clear Roman Urdu or English. Return ONLY the plain transcript text.'
            : 'Transcribe the student spoken message accurately. Return ONLY the plain transcript text.';

        message = await executeWithAiFallback(
          async () => {
            const text = await callOpenRouter(
              [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: transcribePrompt },
                    { type: 'input_audio', input_audio: { data: audioBase64, format: audioFormat } } as any,
                  ],
                },
              ],
              false,
              true,
              250
            );
            return text.trim().slice(0, 1000);
          },
          async () => {
            const ai = getGeminiClient();
            const audioPart = { inlineData: { mimeType: audioMimeType, data: audioBase64 } };
            const promptPart = { text: transcribePrompt };
            let lastErr: unknown;
            for (const audioModel of ['gemini-3.5-transcribe', 'gemini-4-hydrogen']) {
              try {
                const r = await ai.models.generateContent({
                  model: audioModel,
                  contents: { parts: [audioPart, promptPart] },
                });
                const t = (r.text || '').trim();
                if (t) return t.slice(0, 1000);
              } catch (err) {
                lastErr = err;
              }
            }
            throw lastErr || new Error('Voice transcription failed.');
          }
        );

        if (!message) {
          return res.status(422).json({
            error: 'Could not hear any speech in that clip. Please speak closer to the mic or type your question.',
          });
        }
      }

      const userPrompt = [
        historyLines ? `Recent chat:\n${historyLines}` : '',
        message
          ? `Student says: "${message}"`
          : 'Look gently at the student camera snapshot and give a short, friendly study check-in or tip for what they are studying right now.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const result = await executeWithAiFallback(
        async () => {
          const parts: OpenRouterContentPart[] = [];
          if (base64Image) {
            parts.push({ type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Image}` } });
          }
          parts.push({ type: 'text', text: userPrompt });
          const text = await callOpenRouter(
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: parts },
            ],
            true,
            true,
            340,
            14000
          );
          return parseBuddyJson(text, message);
        },
        async () => {
          const ai = getGeminiClient();
          const parts: any[] = [];
          if (base64Image) {
            parts.push({ inlineData: { mimeType, data: base64Image } });
          }
          parts.push({ text: userPrompt });
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction: systemPrompt,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  expression: { type: Type.STRING },
                  robotMood: { type: Type.STRING },
                  reply: { type: Type.STRING },
                  quickTip: { type: Type.STRING },
                  suggestedRoute: { type: Type.STRING },
                },
                required: ['expression', 'robotMood', 'reply'],
              },
            },
          });
          return parseBuddyJson(response.text || '{}', message);
        }
      );

      return res.json(result);
    } catch (err) {
      return sendAiError(res, err, '/api/ai/buddy-coach');
    }
  });

  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') {
      return res
        .status(413)
        .json({ error: 'Uploaded material or request payload is too large. Please keep files under 4 MB.' });
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON request payload.' });
    }
    return res.status(500).json({ error: 'Unexpected server error while processing request.' });
  });

  return app;
}
