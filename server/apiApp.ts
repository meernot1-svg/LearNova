import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite';
const PAID_OPENROUTER_MODELS = [
  'google/gemini-2.5-flash-lite',
  'google/gemini-2.5-flash',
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

function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    throw new Error('AI API key is not configured. Add OPENROUTER_API_KEY or GEMINI_API_KEY in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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

  if (hasGemini) {
    try {
      return await runGemini();
    } catch (geminiErr) {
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

async function callOpenRouter(
  messages: OpenRouterMessage[],
  expectJson = false,
  preferFast = false,
  maxTokensOverride?: number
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
    ? ['google/gemini-2.5-flash-lite', 'google/gemini-2.5-flash', ...PAID_OPENROUTER_MODELS]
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
    'https://learnify-ten-olive.vercel.app';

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
        body.temperature = 0.3;
      }
      if (/gemini-(?:3\.8|4)|gemma-4|reasoning/i.test(model)) {
        body.reasoning = { effort: 'low' };
      }

      let response: Response;
      try {
        response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': appUrl,
            'X-Title': 'Learnify',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(hasMore ? 12000 : 20000),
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
      service: 'learnify-api',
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
        `You are EduAI, a friendly and helpful teaching assistant for the Learnify platform. You help students with subjects like Computer Science, Physics, Chemistry, Biology, Mathematics, and Electrical Engineering. Be concise, clear, and encouraging.${langInstruction ? ` ${langInstruction}` : ''}`;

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
          return await callOpenRouter(messages);
        },
        async () => {
          const ai = getGeminiClient();
          const chat = ai.chats.create({
            model: 'gemini-4-hydrogen',
            config: { systemInstruction: systemPrompt },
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
        'Generate comprehensive study notes based on the provided content. Use Markdown for formatting with clear headings, bullet points, and bold text for key terms.';

      const text = await executeWithAiFallback(
        async () =>
          await callOpenRouter([
            { role: 'system', content: systemInstruction },
            { role: 'user', content: `Content:\n${content}` },
          ]),
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Content:\n${content}`,
            config: { systemInstruction },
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
        'You are Learnify AI Homework Solver & Concept Tutor. Solve math equations, word problems, physics/chemistry numericals, homework questions (from text, photos, or PDFs), coding tasks, and science diagrams thoroughly. For math/numerical homework, present clear sections for Given Data, Formula/Method, Step-by-Step Solution, Final Answer (bolded), and Verification. For conceptual or diagram questions, explain each part clearly with real-world examples. Format equations cleanly using readable Unicode math symbols (×, ÷, √, ², ³, ±, π, (a / b)) instead of raw $...$ or \\frac LaTeX delimiters. Only when a visual diagram genuinely clarifies geometry, circuits, biology, or physics, include a clean valid SVG diagram (with explicit viewBox="0 0 560 320" and clear readable dark text labels) inside a ```svg code block. Do NOT output ```mermaid blocks.';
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
        'Format all mathematical expressions using clean readable symbols (×, ÷, √, ², ³, ±, π, (a / b)) without raw $...$ LaTeX dollar signs.';
      const finalInstruction = langInstruction
        ? `CRITICAL OUTPUT LANGUAGE RULE: ${langInstruction} Even if the user prompt, equations, or uploaded worksheet/diagram image are in English, write ALL section headings, explanations, and step commentary in that target language (translate headings naturally). ${mathCleanRule}\n\n${instruction}\n\nREMINDER: ${langInstruction}`
        : `${instruction}\n\n${mathCleanRule}`;

      const basePrompt =
        prompt ||
        'Carefully examine the uploaded image or document. If it contains math problems, equations, or homework questions, solve every problem completely step-by-step. If it shows a diagram or concept, explain every labeled part and underlying principle clearly.';
      const finalPrompt =
        detectedLanguage === 'sd'
          ? `[Output Language: Pure Standard Sindhi (سنڌي script) — translate all headings and explanations into Sindhi while keeping math equations/numbers exact]\n\n${basePrompt}`
          : detectedLanguage === 'ur'
          ? `[Output Language: Standard Urdu (اردو script) — translate all headings and explanations into Urdu while keeping math equations/numbers exact]\n\n${basePrompt}`
          : detectedLanguage === 'ur-latn'
          ? `[Output Language: Clear Roman Urdu — write explanations in Roman Urdu while keeping math equations exact]\n\n${basePrompt}`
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
          ]);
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

      const systemPrompt = `You are Ustad Learnify, an expert STEM teacher fluent in authentic standard Sindhi (سنڌي script). A ${grade} student asked a question in ${subject}.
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

      // 1. Try Gemini TTS configurations
      if (geminiKey) {
        const geminiAttempts: Array<() => Promise<{ audioBase64: string; mimeType: string } | null>> = [
          async () => {
            const aiAlpha = new GoogleGenAI({
              apiKey: geminiKey,
              apiVersion: 'v1alpha',
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            });
            const r = await aiAlpha.models.generateContent({
              model: 'gemini-3.8-flash-lite-tts',
              contents: [
                {
                  role: 'user',
                  parts: [{ text, speechMetadata: { style } } as any],
                },
              ],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
              },
            });
            const part = r.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
            return part?.inlineData?.data
              ? { audioBase64: part.inlineData.data, mimeType: part.inlineData.mimeType || 'audio/wav' }
              : null;
          },
          async () => {
            const aiBeta = getGeminiClient();
            const r = await aiBeta.models.generateContent({
              model: 'gemini-3.8-flash-lite-tts',
              contents: `Speak warmly as a Sindhi STEM teacher:\n\n${text}`,
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
              },
            });
            const part = r.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
            return part?.inlineData?.data
              ? { audioBase64: part.inlineData.data, mimeType: part.inlineData.mimeType || 'audio/wav' }
              : null;
          },
          async () => {
            const aiBeta = getGeminiClient();
            const r = await aiBeta.models.generateContent({
              model: 'gemini-2.5-flash-preview-tts',
              contents: `Speak clearly and warmly:\n\n${text}`,
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
              },
            });
            const part = r.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
            return part?.inlineData?.data
              ? { audioBase64: part.inlineData.data, mimeType: part.inlineData.mimeType || 'audio/wav' }
              : null;
          },
        ];

        for (const attempt of geminiAttempts) {
          try {
            const result = await attempt();
            if (result?.audioBase64) {
              return res.json({
                audioBase64: result.audioBase64,
                mimeType: result.mimeType,
                voiceName,
              });
            }
          } catch (e) {
            errors.push(e instanceof Error ? e.message : String(e));
          }
        }
      }

      // 2. Fallback to OpenRouter audio output model (openai/gpt-audio-mini)
      let needsBrowserTtsFallback = false;
      if (openRouterKey) {
        const openAiVoiceMap: Record<string, string> = {
          Kore: 'nova',
          Zephyr: 'shimmer',
          Puck: 'alloy',
          Charon: 'onyx',
          Fenrir: 'echo',
        };
        const appUrl =
          (process.env.APP_URL || '').trim() ||
          (process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
            : '') ||
          'https://learnify-ten-olive.vercel.app';

        for (const audioModel of ['openai/gpt-audio-mini', 'openai/gpt-audio']) {
          try {
            const orRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${openRouterKey}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': appUrl,
                'X-Title': 'Learnify',
              },
              body: JSON.stringify({
                model: audioModel,
                modalities: ['text', 'audio'],
                audio: {
                  voice: openAiVoiceMap[voiceName] || 'nova',
                  format: 'wav',
                },
                messages: [
                  {
                    role: 'system',
                    content:
                      'You are a warm Sindhi STEM teacher voice narrator. Read the user-provided Sindhi lesson word-for-word naturally and clearly in Sindhi pronunciation with zero extra commentary.',
                  },
                  {
                    role: 'user',
                    content: text,
                  },
                ],
              }),
              signal: AbortSignal.timeout(22000),
            });
            const rawAudioText = await orRes.text().catch(() => '');
            const payload = parseJsonSafe(rawAudioText);
            const audioData = payload?.choices?.[0]?.message?.audio?.data;
            if (orRes.ok && !payload?.error && typeof audioData === 'string' && audioData.trim()) {
              return res.json({
                audioBase64: audioData.trim(),
                mimeType: 'audio/wav',
                voiceName,
              });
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
              break;
            }
          } catch (e) {
            if (e instanceof OpenRouterProxyError && (e.status === 401 || e.status === 403)) throw e;
            needsBrowserTtsFallback = true;
            const netErr = classifyNetworkError(e, 'OpenRouter Audio');
            errors.push(netErr.message);
          }
        }
      }

      if (needsBrowserTtsFallback || !geminiKey) {
        return res.json({
          audioBase64: '',
          mimeType: '',
          voiceName,
          fallbackMode: 'browser-tts',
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

      const systemPrompt = `You are Learnify's AI Academic Study Planner. Create a realistic, high-impact daily study checklist totaling roughly ${dailyStudyMinutes} minutes based on the student's upcoming exam dates and weak subjects.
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
            'You are a Virtual Lab Designer. Produce safe, structured practical plans mapped to standard virtual equipment. Never output executable code. Include sections: Objectives, Validated Equipment, Step-by-Step Instructions, Observation Table Template, Key Calculations, Check Questions, and Conclusion.',
          user: `Subject: ${subject}\nTopic: ${topic || 'General Lab'}\nConstraints/Notes: ${context || 'Standard secondary/college science lab.'}`,
        },
        'what-if': {
          system:
            'You are an AI What-If Scientific Simulator Tutor. Analyze how changing experimental variables alters quantitative outcomes, graphs, and equilibrium behavior with clear physical laws.',
          user: `Subject: ${subject}\nVariable Scenario: ${topic}\nMeasurements / Parameters:\n${context}`,
        },
        'lab-rescue': {
          system:
            'You are AI Lab Rescue. Diagnose mistakes during virtual lab procedures using Socratic hints and conceptual guidance WITHOUT immediately revealing the final numeric answer.',
          user: `Subject: ${subject}\nCurrent Issue/Attempt: ${topic}\nStudent Steps & Observations:\n${context}`,
        },
        'practical-report': {
          system:
            'You are a Scientific Practical Report Assistant. Turn real recorded student measurements and steps into a clean, editable formal practical report (Aim, Apparatus, Theory/Formula, Observations, Result & Conclusion, Precautions). Do not invent fake measurements.',
          user: `Subject: ${subject}\nExperiment: ${topic}\nRecorded Observations & Steps:\n${context}`,
        },
        'viva-question': {
          system:
            'You are an AI Practical Viva Examiner. Ask ONE sharp conceptual oral/written viva follow-up question tailored to the experiment so the student must explain why, not just memorize.',
          user: `Subject: ${subject}\nExperiment/Topic: ${topic}\nStudent Progress Context: ${context}`,
        },
        'viva-evaluate': {
          system:
            'You are an AI Practical Viva Examiner. Evaluate the student answer fairly out of 10 with rubric criteria (Concept Accuracy, Scientific Terminology, Practical Reasoning), point out any gap, and ask one brief follow-up prompt.',
          user: `Subject: ${subject}\nViva Question & Experiment: ${topic}\nStudent Answer:\n${context}`,
        },
        'misconception-diagnose': {
          system:
            'You are an AI Science Misconception Detector. Identify the underlying wrong mental model, explain why the chosen answer is scientifically inaccurate, clarify the correct principle, and recommend a specific virtual lab experiment to test it.',
          user: `Subject: ${subject}\nQuestion / Concept: ${topic}\nStudent Mistake Details:\n${context}`,
        },
        'misconception-verify': {
          system:
            'You are an AI Science Misconception Verifier. Check whether the student explanation proves they overcame the misconception and give concise Mastery Verification feedback.',
          user: `Subject: ${subject}\nOriginal Misconception: ${topic}\nStudent New Explanation:\n${context}`,
        },
        'local-explorer': {
          system:
            'You are an AI Local Science Explorer. Connect textbook concepts to everyday household/local phenomena and outline safe, non-hazardous observational measurements students can record cleanly.',
          user: `Subject: ${subject}\nConcept: ${topic}\nContext: ${context}`,
        },
        'teacher-assistant': {
          system:
            'You are an AI STEM Teacher Assistant. Draft structured classroom-ready lesson plans, worksheets, balanced assignments, or formative rubrics cleanly in Markdown.',
          user: `Subject: ${subject}\nTask Type / Topic: ${topic}\nClass Level & Focus:\n${context}`,
        },
        'code-debug': {
          system:
            'You are a Socratic Programming Lab Mentor for Python, HTML, CSS, and JavaScript. Explain syntax or logic bugs concisely, highlight the exact faulty line/pattern, and provide a corrected minimal snippet.',
          user: `Language/Environment: ${subject}\nError/Goal: ${topic}\nStudent Code:\n${context}`,
        },
        'smart-exam': {
          system:
            'You are an AI Smart Exam Coach. Provide topic-wise past-paper trend summaries, syllabus coverage audits, revision priorities, or answer evaluation rubrics. Explicitly focus on academic mastery and NEVER claim to predict actual confidential exam papers.',
          user: `Exam Mode: ${subject}\nFocus: ${topic}\nMaterial / Student Response:\n${context}`,
        },
      };

      const template = actionPrompts[action];
      const sysPrompt = langInstruction ? `${template.system} ${langInstruction}` : template.system;

      const text = await executeWithAiFallback(
        async () =>
          await callOpenRouter([
            { role: 'system', content: sysPrompt },
            { role: 'user', content: template.user },
          ]),
        async () => {
          const ai = getGeminiClient();
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: template.user,
            config: { systemInstruction: sysPrompt },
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
      const maxMarks = Number.isFinite(rawMaxMarks) ? Math.min(100, Math.max(1, Math.round(rawMaxMarks))) : 10;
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
              false,
              1400
            );
            const parsed = parseObjectJson(text);
            if (!parsed?.firstQuestion) {
              throw new OpenRouterProxyError('Could not prepare the viva session. Please try again.', 502, 'AI_EMPTY_RESPONSE', true);
            }
            return {
              topicSummary: String(parsed.topicSummary || 'Study Notes Viva').trim().slice(0, 600),
              keyConcepts: Array.isArray(parsed.keyConcepts)
                ? parsed.keyConcepts.map((c: unknown) => String(c ?? '').trim()).filter(Boolean).slice(0, 6)
                : [],
              firstQuestion: String(parsed.firstQuestion).trim().slice(0, 500),
              spokenPrompt: String(parsed.spokenPrompt || parsed.firstQuestion).trim().slice(0, 600),
            };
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
            const parsed = parseObjectJson(response.text || '{}');
            if (!parsed?.firstQuestion) {
              throw new OpenRouterProxyError('Could not prepare the viva session. Please try again.', 502, 'AI_EMPTY_RESPONSE', true);
            }
            return {
              topicSummary: String(parsed.topicSummary || 'Study Notes Viva').trim().slice(0, 600),
              keyConcepts: Array.isArray(parsed.keyConcepts)
                ? parsed.keyConcepts.map((c: unknown) => String(c ?? '').trim()).filter(Boolean).slice(0, 6)
                : [],
              firstQuestion: String(parsed.firstQuestion).trim().slice(0, 500),
              spokenPrompt: String(parsed.spokenPrompt || parsed.firstQuestion).trim().slice(0, 600),
            };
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
            ? 'Transcribe the student spoken viva answer accurately into standard Sindhi script (سنڌي), preserving technical STEM terms cleanly. Return ONLY the transcript text.'
            : targetLang === 'ur'
            ? 'Transcribe the student spoken viva answer accurately into Urdu script (اردو), preserving technical STEM terms cleanly. Return ONLY the transcript text.'
            : 'Transcribe the student spoken viva answer accurately. Return ONLY the transcript text.';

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

Evaluate the student's spoken answer fairly out of 10 based on accuracy, conceptual reasoning, and key terminology:
- scoreOutOf10: integer 0..10
- verdict: one of "Excellent" | "Good" | "Partial" | "Needs Review"
- feedback: 1-2 crisp sentences praising what was right and pointing out missing/inaccurate concepts.
- modelAnswer: concise ideal 2-3 sentence viva answer for full marks.
${
  isFinalQuestion
    ? `- nextQuestion: "" (empty string since this is the final question)
- finalStrengths: 2-3 bullet strings summarizing the student's strongest demonstrated concepts
- weakGaps: 2-3 bullet strings listing concepts to revise
- overallFeedback: 2-sentence final examiner closing remarks`
    : `- nextQuestion: Question ${questionNumber + 1} of ${totalQuestions} — must explore a DIFFERENT key concept from the uploaded notes not yet tested above.
- finalStrengths: []
- weakGaps: []
- overallFeedback: ""`
}
- spokenResponse: Plain conversational TTS text combining short verbal feedback + ${
        isFinalQuestion
          ? 'brief closing encouragement'
          : `Question ${questionNumber + 1}`
      } (NO Markdown symbols, max 500 chars).

Return ONLY valid JSON.`;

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
        const rawScore = Number(parsed.scoreOutOf10);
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

        return {
          transcribedAnswer: studentAnswer,
          scoreOutOf10,
          verdict,
          feedback: String(parsed.feedback || 'Answer evaluated.').trim().slice(0, 600),
          modelAnswer: String(parsed.modelAnswer || '').trim().slice(0, 800),
          nextQuestion: isFinalQuestion ? '' : String(parsed.nextQuestion || '').trim().slice(0, 500),
          spokenResponse: String(parsed.spokenResponse || parsed.feedback || '').trim().slice(0, 700),
          finalStrengths: isFinalQuestion && Array.isArray(parsed.finalStrengths)
            ? parsed.finalStrengths.map((s: unknown) => String(s ?? '').trim()).filter(Boolean).slice(0, 5)
            : [],
          weakGaps: isFinalQuestion && Array.isArray(parsed.weakGaps)
            ? parsed.weakGaps.map((s: unknown) => String(s ?? '').trim()).filter(Boolean).slice(0, 5)
            : [],
          overallFeedback: isFinalQuestion ? String(parsed.overallFeedback || '').trim().slice(0, 600) : '',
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
