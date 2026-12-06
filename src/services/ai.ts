import { showToast } from '../lib/toastBus';

export type LabAssistantAction =
  | 'experiment-plan'
  | 'what-if'
  | 'lab-rescue'
  | 'practical-report'
  | 'viva-question'
  | 'viva-evaluate'
  | 'misconception-diagnose'
  | 'misconception-verify'
  | 'local-explorer'
  | 'teacher-assistant'
  | 'code-debug'
  | 'smart-exam';

export class AiServiceError extends Error {
  status: number;
  code: string;
  retryable: boolean;

  constructor(message: string, status = 502, code = 'AI_SERVICE_ERROR', retryable = true) {
    super(message);
    this.name = 'AiServiceError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function getToastTitleForStatus(status: number, code?: string): string {
  if (code === 'AI_NOT_CONFIGURED') return 'AI Key Not Configured';
  if (code === 'AI_AUTH_INVALID' || status === 401 || status === 403) return 'AI Authentication Failed';
  if (code === 'AI_INSUFFICIENT_CREDITS' || status === 402) return 'OpenRouter Credits Required';
  if (code === 'AI_RATE_LIMITED' || status === 429) return 'AI Rate Limit Reached';
  if (code === 'AI_TIMEOUT' || status === 408 || status === 504) return 'AI Request Timed Out';
  if (code === 'AI_UNREACHABLE' || status === 502 || status === 503 || status === 0) {
    return 'AI Service Unreachable';
  }
  return 'AI Service Error';
}

function notifyAiFailure(title: string, message: string, dedupeKey: string): void {
  showToast({
    variant: 'error',
    title,
    message,
    durationMs: 6500,
    dedupeKey,
  });
}

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineMsg = 'You appear to be offline. Connect to the internet to reach Learnova AI.';
    notifyAiFailure('AI Service Unreachable', offlineMsg, 'ai-offline');
    throw new AiServiceError(offlineMsg, 0, 'AI_OFFLINE', true);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(60000) : undefined,
    });
  } catch (err: any) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      const msg = 'The AI request timed out while waiting for a response. Please try a shorter prompt.';
      notifyAiFailure('AI Request Timed Out', msg, `ai-timeout:${url}`);
      throw new AiServiceError(msg, 504, 'AI_TIMEOUT', true);
    }
    const unreachableMsg = 'Unable to reach the AI service right now. Please check your connection and try again.';
    notifyAiFailure('AI Service Unreachable', unreachableMsg, 'ai-unreachable');
    throw new AiServiceError(unreachableMsg, 503, 'AI_UNREACHABLE', true);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text().catch(() => '');
  let data: any = {};
  let parsedOk = false;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
      parsedOk = true;
    } catch {
      data = {};
    }
  }

  if (!response.ok) {
    const serverCode = typeof data?.code === 'string' ? data.code : undefined;
    const retryable = typeof data?.retryable === 'boolean' ? data.retryable : response.status >= 500 || response.status === 429;
    let message =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error.trim()
        : '';

    if (!message) {
      if (response.status === 404) {
        message = `AI endpoint (${url}) was not found on this deployment. Please redeploy the latest build.`;
      } else if (response.status === 413) {
        message = 'The uploaded file is too large for the server. Please use a file under 4 MB.';
      } else if (response.status === 429) {
        message = 'AI request quota temporarily exceeded. Please wait a moment and try again.';
      } else if (response.status === 502 || response.status === 503) {
        message = 'AI service is temporarily unreachable. Verify OPENROUTER_API_KEY in Vercel and try again.';
      } else if (response.status === 504) {
        message = 'The AI request timed out on the server. Please try a shorter prompt or fewer questions.';
      } else {
        message = `AI request failed with status ${response.status}. Please try again.`;
      }
    }

    const title = getToastTitleForStatus(response.status, serverCode);
    notifyAiFailure(title, message, `ai-http:${response.status}:${serverCode || message}`);
    throw new AiServiceError(message, response.status, serverCode || `HTTP_${response.status}`, retryable);
  }

  if (!parsedOk) {
    const looksLikeHtml = contentType.includes('text/html') || rawText.trim().startsWith('<');
    const badMsg = looksLikeHtml
      ? `API endpoint (${url}) returned an HTML page instead of JSON. Please refresh or ensure the backend server is up.`
      : 'AI server returned an empty or malformed JSON response. Please try again.';
    notifyAiFailure('AI Service Error', badMsg, `ai-bad-json:${url}`);
    throw new AiServiceError(badMsg, 502, 'AI_INVALID_JSON', true);
  }

  return data as T;
}

export const aiService = {
  async getStatus(options?: { silent?: boolean }): Promise<{
    configured: boolean;
    provider: 'openrouter' | 'gemini' | 'none';
    providers?: { openrouter: boolean; gemini: boolean };
  }> {
    let response: Response;
    try {
      response = await fetch('/api/ai/status', {
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
      });
    } catch {
      const msg = 'Unable to reach the AI status service. Please check your connection.';
      if (!options?.silent) {
        notifyAiFailure('AI Service Unreachable', msg, 'ai-status-unreachable');
      }
      throw new AiServiceError(msg, 503, 'AI_UNREACHABLE', true);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = data?.error || 'Failed to inspect AI service status.';
      if (!options?.silent) {
        notifyAiFailure(getToastTitleForStatus(response.status, data?.code), msg, 'ai-status-error');
      }
      throw new AiServiceError(msg, response.status, data?.code || 'AI_STATUS_ERROR', true);
    }
    return data;
  },

  async chat(
    message: string,
    history: { role: string; parts: { text: string }[] }[] = [],
    language?: string
  ): Promise<string> {
    const data = await postJson<{ text: string }>('/api/ai/chat', { message, history, language });
    return data.text || '';
  },

  async generateMcqs(content: string, count = 10, excludeQuestions: string[] = [], language?: string) {
    const data = await postJson<{ mcqs: any[] }>('/api/ai/mcqs', { content, count, excludeQuestions, language });
    return data.mcqs || [];
  },

  async generateFlashcards(content: string, language?: string) {
    const data = await postJson<{ flashcards: any[] }>('/api/ai/flashcards', { content, language });
    return data.flashcards || [];
  },

  async generateNotes(content: string, language?: string): Promise<string> {
    const data = await postJson<{ text: string }>('/api/ai/notes', { content, language });
    return data.text || '';
  },

  async generateMcqsFromImage(
    prompt: string,
    base64Data: string,
    mimeType: string,
    count = 10,
    excludeQuestions: string[] = [],
    language?: string
  ) {
    const data = await postJson<{ mcqs: any[] }>('/api/ai/mcqs', {
      content: prompt,
      base64Data,
      mimeType,
      count,
      excludeQuestions,
      language,
    });
    return data.mcqs || [];
  },

  async explainWithLanguage(params: {
    prompt: string;
    base64Image?: string;
    mimeType?: string;
    instruction?: string;
    language?: string;
    autoDetectLanguage?: boolean;
    translateToSindhi?: boolean;
  }): Promise<{ text: string; detectedLanguage?: string }> {
    const data = await postJson<{ text: string; detectedLanguage?: string }>('/api/ai/explain', params);
    return {
      text: data.text || '',
      detectedLanguage: data.detectedLanguage,
    };
  },

  async explainConcept(
    prompt: string,
    base64Image?: string,
    mimeType?: string,
    instruction?: string,
    language?: string
  ): Promise<string> {
    const data = await this.explainWithLanguage({
      prompt,
      base64Image,
      mimeType,
      instruction,
      language,
      autoDetectLanguage: true,
    });
    return data.text;
  },

  async explainImage(
    prompt: string,
    base64Image: string,
    mimeType: string,
    instruction?: string,
    language?: string
  ): Promise<string> {
    return this.explainConcept(prompt, base64Image, mimeType, instruction, language);
  },

  async explainInSindhi(params: {
    question?: string;
    audioBase64?: string;
    audioMimeType?: string;
    subject?: string;
    grade?: string;
  }): Promise<{
    topicTitle: string;
    detectedQuestion: string;
    explanation: string;
    spokenScript: string;
    keyTakeaways: string[];
    suggestedLabSubject?: string;
  }> {
    return await postJson('/api/ai/sindhi-explain', params);
  },

  async synthesizeVoice(params: {
    text: string;
    voiceName?: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
    style?: string;
    language?: string;
  }): Promise<{
    audioBase64: string;
    mimeType: string;
    voiceName: string;
    provider?: string;
    fallbackMode?: 'browser-tts';
    notice?: string;
  }> {
    return await postJson('/api/ai/tts', params);
  },

  async labAssistant(params: {
    action: LabAssistantAction;
    subject?: string;
    topic?: string;
    context?: string;
    language?: string;
  }): Promise<string> {
    const data = await postJson<{ text: string }>('/api/ai/lab-assistant', params);
    return data.text || '';
  },

  async generateStudyPlan(params: {
    exams: Array<{
      subject: string;
      title: string;
      examDate: string;
      daysUntil: number;
      notes?: string;
    }>;
    weakSubjects: Array<{
      subject: string;
      label: string;
      masteryScore: number;
      quizAverage: number;
      labsCompleted: number;
      weakTopics: string[];
    }>;
    strongSubjects: Array<{
      subject: string;
      label: string;
      masteryScore: number;
    }>;
    dailyStudyMinutes: number;
    language?: string;
  }): Promise<{
    summary: string;
    checklist: Array<{
      title: string;
      subject: string;
      durationMinutes: number;
      priority: 'high' | 'medium' | 'low';
      focusReason: string;
      actionRoute: string;
    }>;
  }> {
    return await postJson('/api/ai/study-planner', params);
  },

  async gradeHandwriting(params: {
    base64Image: string;
    mimeType: string;
    questionText?: string;
    subject?: string;
    maxMarks?: number;
    boardStandard?: string;
    language?: string;
  }): Promise<HandwrittenGradeResult> {
    return await postJson('/api/ai/grade-handwriting', params);
  },

  async startVivaSession(params: {
    subject: string;
    totalQuestions: number;
    language?: string;
    notesText?: string;
    base64Data?: string;
    mimeType?: string;
  }): Promise<VivaStartResult> {
    return await postJson('/api/ai/viva-examiner', {
      action: 'start',
      ...params,
    });
  },

  async submitVivaAnswer(params: {
    subject: string;
    totalQuestions: number;
    language?: string;
    topicSummary: string;
    keyConcepts: string[];
    notesText?: string;
    base64Data?: string;
    mimeType?: string;
    question: string;
    questionNumber: number;
    spokenTranscript?: string;
    audioBase64?: string;
    audioMimeType?: string;
    previousQa?: Array<{ question: string; studentAnswer: string; score: number }>;
  }): Promise<VivaAnswerResult> {
    return await postJson('/api/ai/viva-examiner', {
      action: 'answer',
      ...params,
    });
  },

  async generateQuizBattleQuestions(params: {
    subject: string;
    topic: string;
    notesText?: string;
    count?: number;
    language?: string;
  }): Promise<QuizBattleQuestion[]> {
    const data = await postJson<{ questions: QuizBattleQuestion[] }>('/api/ai/quiz-battle-questions', params);
    return data.questions || [];
  },

  async generateCompeteInterviewQuestions(params: {
    subject: string;
    topic: string;
    notesText?: string;
    count?: number;
    language?: string;
  }): Promise<{
    topicSummary: string;
    keyConcepts: string[];
    interviewQuestions: string[];
  }> {
    return await postJson('/api/ai/compete-interview-questions', params);
  },

  async generateMockExam(params: {
    subject: string;
    boardStandard: string;
    chapterOrTopic: string;
    notesText?: string;
    language?: string;
  }): Promise<MockExamPaper> {
    return await postJson('/api/ai/mock-exam', {
      action: 'generate',
      ...params,
    });
  },

  async gradeMockExam(params: {
    subject: string;
    boardStandard: string;
    language?: string;
    examPaper: MockExamPaper;
    sectionAScore: number;
    sectionBAnswers: Record<string, string>;
    sectionCAnswerText?: string;
    sectionCPhotoBase64?: string;
    sectionCPhotoMimeType?: string;
  }): Promise<MockExamGradeResult> {
    return await postJson('/api/ai/mock-exam', {
      action: 'grade',
      ...params,
    });
  },

  async generateMindMap(params: {
    topic?: string;
    subject: string;
    notesText?: string;
    base64Data?: string;
    mimeType?: string;
    language?: string;
  }): Promise<MindMapResult> {
    const raw = await postJson<Partial<MindMapResult>>('/api/ai/mindmap', params);
    const allowedColors = new Set(['sky', 'emerald', 'violet', 'amber', 'rose', 'cyan']);
    const branches = Array.isArray(raw?.branches)
      ? raw.branches
          .filter((b): b is NonNullable<typeof b> => Boolean(b && typeof b === 'object'))
          .map((b) => ({
            label: typeof b.label === 'string' && b.label.trim() ? b.label.trim() : 'Key Concept',
            summary: typeof b.summary === 'string' ? b.summary : '',
            colorKey: (allowedColors.has(String(b.colorKey))
              ? b.colorKey
              : 'sky') as MindMapResult['branches'][number]['colorKey'],
            children: Array.isArray(b.children)
              ? b.children
                  .filter((c): c is NonNullable<typeof c> => Boolean(c && typeof c === 'object'))
                  .map((c) => ({
                    label: typeof c.label === 'string' && c.label.trim() ? c.label.trim() : 'Detail',
                    detail: typeof c.detail === 'string' ? c.detail : '',
                  }))
              : [],
          }))
      : [];

    if (!branches.length && !raw?.title && !raw?.centralConcept) {
      const msg = 'Mind-map engine returned an incomplete response. Please try again.';
      notifyAiFailure('AI Service Error', msg, 'ai-mindmap-invalid');
      throw new AiServiceError(msg, 502, 'AI_INVALID_PAYLOAD', true);
    }

    return {
      title:
        typeof raw?.title === 'string' && raw.title.trim()
          ? raw.title.trim()
          : params.topic || params.subject || 'Visual Mind-Map',
      centralConcept:
        typeof raw?.centralConcept === 'string' && raw.centralConcept.trim()
          ? raw.centralConcept.trim()
          : params.topic || params.subject || 'Core Concept',
      branches,
      revisionTip: typeof raw?.revisionTip === 'string' ? raw.revisionTip : '',
    };
  },

  async generateSimulation(params: {
    topic?: string;
    subject: string;
    notesText?: string;
    language?: string;
  }): Promise<SimulationResult> {
    const raw = await postJson<Partial<SimulationResult> & { html?: string; simHtml?: string }>(
      '/api/ai/simulation',
      params
    );
    const simulationHtml =
      (typeof raw?.simulationHtml === 'string' && raw.simulationHtml.trim()) ||
      (typeof raw?.html === 'string' && raw.html.trim()) ||
      (typeof raw?.simHtml === 'string' && raw.simHtml.trim()) ||
      '';
    if (!simulationHtml) {
      const msg = 'Simulation engine returned an empty canvas payload. Please try again.';
      notifyAiFailure('AI Service Error', msg, 'ai-sim-empty-html');
      throw new AiServiceError(msg, 502, 'AI_EMPTY_RESPONSE', true);
    }
    return {
      title:
        typeof raw?.title === 'string' && raw.title.trim()
          ? raw.title.trim()
          : params.topic || 'Interactive Simulation',
      subject:
        typeof raw?.subject === 'string' && raw.subject.trim()
          ? raw.subject.trim()
          : params.subject,
      summary: typeof raw?.summary === 'string' ? raw.summary : '',
      spokenScript: typeof raw?.spokenScript === 'string' ? raw.spokenScript : '',
      keyPrinciples: Array.isArray(raw?.keyPrinciples)
        ? raw.keyPrinciples.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : [],
      tryExperiments: Array.isArray(raw?.tryExperiments)
        ? raw.tryExperiments.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : [],
      simulationHtml,
    };
  },

  async generateAudioPodcast(params: {
    topic?: string;
    subject: string;
    notesText?: string;
    base64Data?: string;
    mimeType?: string;
    language?: string;
  }): Promise<AudioPodcastResult> {
    return await postJson('/api/ai/audio-podcast', params);
  },

  async buddyCoach(params: {
    message?: string;
    base64Image?: string;
    mimeType?: string;
    audioBase64?: string;
    audioMimeType?: string;
    currentRoute?: string;
    pageTitle?: string;
    studentName?: string;
    language?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }): Promise<BuddyCoachResult> {
    return await postJson('/api/ai/buddy-coach', params);
  },
};

export interface HandwrittenGradeResult {
  detectedProblem: string;
  studentAttemptSummary: string;
  earnedMarks: number;
  maxMarks: number;
  percentage: number;
  gradeLabel: string;
  examinerVerdict: string;
  criteriaBreakdown: Array<{
    criterion: string;
    earned: number;
    max: number;
    note: string;
  }>;
  mistakeHighlights: Array<{
    stepLabel: string;
    studentWork: string;
    issueType: 'sign-error' | 'unit-missing' | 'formula-error' | 'calculation-slip' | 'logic-gap' | 'correct';
    correction: string;
  }>;
  correctedSolutionMarkdown: string;
  improvementTips: string[];
}

export interface VivaStartResult {
  topicSummary: string;
  keyConcepts: string[];
  firstQuestion: string;
  spokenPrompt: string;
}

export interface VivaAnswerResult {
  transcribedAnswer: string;
  scoreOutOf10: number;
  verdict: 'Excellent' | 'Good' | 'Partial' | 'Needs Review';
  feedback: string;
  modelAnswer: string;
  nextQuestion: string;
  spokenResponse: string;
  finalStrengths: string[];
  weakGaps: string[];
  overallFeedback: string;
}

export interface QuizBattleQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface MockExamPaper {
  title: string;
  recommendedMinutes: number;
  totalMarks: number;
  sectionA: Array<{
    id: string;
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
  sectionB: Array<{
    id: string;
    question: string;
    marks: number;
    hint: string;
  }>;
  sectionC: {
    id: string;
    question: string;
    marks: number;
    rubricHints: string[];
  };
}

export interface MockExamGradeResult {
  sectionAEarned: number;
  sectionAMax: number;
  sectionBResults: Array<{
    id: string;
    question: string;
    earned: number;
    max: number;
    feedback: string;
    modelAnswer: string;
  }>;
  sectionCResult: {
    earned: number;
    max: number;
    feedback: string;
    modelSolutionMarkdown: string;
  };
  totalEarned: number;
  totalMax: number;
  percentage: number;
  gradeLabel: string;
  examinerSummary: string;
  revisionAdvice: string[];
}

export interface MindMapResult {
  title: string;
  centralConcept: string;
  branches: Array<{
    label: string;
    summary: string;
    colorKey: 'sky' | 'emerald' | 'violet' | 'amber' | 'rose' | 'cyan';
    children: Array<{
      label: string;
      detail: string;
    }>;
  }>;
  revisionTip: string;
}

export interface SimulationResult {
  title: string;
  subject: string;
  summary: string;
  spokenScript: string;
  keyPrinciples: string[];
  tryExperiments: string[];
  simulationHtml: string;
}

export interface AudioPodcastResult {
  title: string;
  durationLabel: string;
  topicSummary: string;
  segments: Array<{
    speaker: 'Host' | 'Tutor';
    line: string;
  }>;
  fullSpokenScript: string;
  keyBullets: string[];
}

export interface BuddyCoachResult {
  expression: 'focused' | 'happy' | 'confused' | 'tired' | 'stressed' | 'curious' | 'neutral';
  robotMood: 'happy' | 'encouraging' | 'thinking' | 'focused' | 'caring' | 'curious';
  reply: string;
  quickTip: string;
  suggestedRoute: string;
  transcribedMessage?: string;
}

