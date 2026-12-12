import type {
  AuthChannel,
  AuthDeliveryMode,
  AuthSessionProfile,
  Difficulty,
  FocusMode,
  Mock48HourPlan,
  MockExamQuestion,
  OverlapResolverResult,
  OverlapSolverConfig,
  ProveQuestion,
  PyqAnalysisResult,
  RephrasedQuestion,
  SessionType,
  SkipImpactResult,
  StudyGuide,
  StudyLanguage,
  TeachHistoryEntry,
  TeachReport,
  VivaFinalReport,
  VivaHistoryEntry,
  VivaPersona,
} from '../types';

export class ApiClientError extends Error {
  code: string;
  status: number;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;

  constructor(
    message: string,
    code = 'UNKNOWN',
    status = 500,
    extra?: { retryAfterSeconds?: number; attemptsRemaining?: number },
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
    this.attemptsRemaining = extra?.attemptsRemaining;
  }
}

export interface DecomposePayload {
  courseTitle: string;
  courseCode: string;
  rawSyllabus: string;
  examDate: string;
  dailyHours: number;
  daysRemaining: number;
  focusMode: FocusMode;
}

export interface DecomposeResponse {
  courseTitle: string;
  courseCode: string;
  model: string;
  modules: Array<{
    title: string;
    unit: string;
    summary: string;
    estimatedHours: number;
    difficulty: Difficulty;
    priority: number;
    sessionType: SessionType;
    keyTerms: string[];
  }>;
}

export interface StudyGuidePayload {
  courseTitle: string;
  moduleTitle: string;
  unit: string;
  summary: string;
  difficulty: Difficulty;
  keyTerms: string[];
  language?: StudyLanguage;
  regenerate?: boolean;
}

export interface ExtractSyllabusResponse {
  courseTitle: string;
  courseCode: string;
  extractedText: string;
  itemCount: number;
}

export interface AnalyzePyqPayload {
  courseTitle: string;
  rawPapers: string;
  modules: Array<{
    id: string;
    title: string;
    unit: string;
    priority: number;
    keyTerms: string[];
  }>;
}

export interface RephraseMistakePayload {
  courseTitle: string;
  moduleTitle: string;
  originalPrompt: string;
  correctSummary: string;
  explanation: string;
  userAttempt: string;
  intervalDays: number;
}

export interface VivaTurnPayload {
  courseTitle: string;
  topicTitle: string;
  codeOrContext: string;
  persona: VivaPersona;
  questionNumber: number;
  maxQuestions: number;
  history: Array<{ role: 'examiner' | 'student'; text: string }>;
  finish?: boolean;
}

export interface VivaTurnResponse {
  done: boolean;
  previousFeedback?: {
    verdict: 'Strong' | 'Partial' | 'Weak';
    briefNote: string;
    whatToMention: string;
  };
  nextQuestion?: string;
  nextAngle?: string;
  report?: VivaFinalReport;
}

export interface ProveQuestionsPayload {
  courseTitle: string;
  moduleTitle: string;
  unit: string;
  summary: string;
  difficulty: Difficulty;
  claimedConfidence: number;
  keyTerms: string[];
  existingPrompts?: string[];
}

export interface ProveQuestionsResponse {
  source: 'gemini';
  questions: ProveQuestion[];
}

async function postJson<T>(
  url: string,
  payload: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(headers ?? {}),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ApiClientError(
      'Unable to reach the server right now. Check your connection or try Guest Demo.',
      'NETWORK_ERROR',
      0,
    );
  }

  if (!res.ok) {
    let message = `Request failed with status ${res.status}.`;
    let code = 'HTTP_ERROR';
    let retryAfterSeconds: number | undefined;
    let attemptsRemaining: number | undefined;
    try {
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        retryAfterSeconds?: unknown;
        attemptsRemaining?: unknown;
      };
      if (data.error) message = data.error;
      if (data.code) code = data.code;
      if (typeof data.retryAfterSeconds === 'number' && Number.isFinite(data.retryAfterSeconds)) {
        retryAfterSeconds = data.retryAfterSeconds;
      }
      if (typeof data.attemptsRemaining === 'number' && Number.isFinite(data.attemptsRemaining)) {
        attemptsRemaining = data.attemptsRemaining;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiClientError(message, code, res.status, { retryAfterSeconds, attemptsRemaining });
  }

  return (await res.json()) as T;
}

export function decomposeSyllabusWithGemini(payload: DecomposePayload): Promise<DecomposeResponse> {
  return postJson<DecomposeResponse>('/api/decompose', payload);
}

export function generateStudyGuideWithGemini(payload: StudyGuidePayload): Promise<StudyGuide> {
  return postJson<StudyGuide>('/api/study-guide', payload);
}

export function extractSyllabusFromFile(payload: {
  mimeType: string;
  dataBase64: string;
  fileName: string;
}): Promise<ExtractSyllabusResponse> {
  return postJson<ExtractSyllabusResponse>('/api/extract-syllabus', payload);
}

export function analyzePastPapersWithGemini(payload: AnalyzePyqPayload): Promise<PyqAnalysisResult> {
  return postJson<PyqAnalysisResult>('/api/analyze-pyq', payload);
}

export function rephraseMistakeWithGemini(payload: RephraseMistakePayload): Promise<RephrasedQuestion> {
  return postJson<RephrasedQuestion>('/api/rephrase-mistake', payload);
}

export function runVivaTurnWithGemini(payload: VivaTurnPayload): Promise<VivaTurnResponse> {
  return postJson<VivaTurnResponse>('/api/viva-turn', {
    ...payload,
    history: payload.history.map((h: Pick<VivaHistoryEntry, 'role' | 'text'>) => ({
      role: h.role,
      text: h.text,
    })),
  });
}

export function generateProveQuestionsWithGemini(
  payload: ProveQuestionsPayload,
): Promise<ProveQuestionsResponse> {
  return postJson<ProveQuestionsResponse>('/api/prove-questions', payload);
}

export interface TeachJuniorResponse {
  done: boolean;
  juniorMessage?: string;
  containsMisconception?: boolean;
  plantedMisconception?: string;
  report?: TeachReport;
}

export function runTeachJuniorWithGemini(payload: {
  courseTitle: string;
  moduleTitle: string;
  summary: string;
  turn: number;
  finish?: boolean;
  plantedMisconception?: string;
  history: Array<Pick<TeachHistoryEntry, 'role' | 'text'>>;
}): Promise<TeachJuniorResponse> {
  return postJson<TeachJuniorResponse>('/api/teach-junior', {
    ...payload,
    history: payload.history.map((h) => ({ role: h.role, text: h.text })),
  });
}

export function generateMockExamWithGemini(payload: {
  courseTitle: string;
  modules: Array<{
    id: string;
    title: string;
    priority: number;
    masteryScore: number | null;
    difficulty: Difficulty;
  }>;
}): Promise<{ source: 'gemini'; questions: MockExamQuestion[] }> {
  return postJson('/api/mock-exam', { mode: 'generate', ...payload });
}

export function generateMockPlanWithGemini(payload: {
  courseTitle: string;
  hoursBudget: number;
  results: Array<{ moduleTitle: string; correct: number; total: number; accuracy: number }>;
}): Promise<Mock48HourPlan> {
  return postJson('/api/mock-exam', { mode: 'plan', ...payload });
}

export function analyzeSkipImpactWithGemini(payload: {
  deadline: string;
  currentReadiness: number;
  remainingHours: number;
  selectedModules: Array<{ title: string; estimatedHours: number; priority: number; difficulty: Difficulty; masteryScore: number | null }>;
  allRemainingModules: Array<{ title: string; estimatedHours: number; priority: number; difficulty: Difficulty; masteryScore: number | null }>;
}): Promise<SkipImpactResult> {
  return postJson('/api/skip-impact', payload);
}

export function resolveOverlapsWithGemini(payload: {
  config?: Partial<OverlapSolverConfig>;
  subjects: Array<{
    subject: string;
    courseCode?: string;
    examDate?: string;
    modules: Array<{
      id: string;
      title: string;
      unit?: string;
      summary?: string;
      keyTerms?: string[];
      estimatedHours: number;
      priority: number;
      difficulty: Difficulty;
      completed?: boolean;
    }>;
  }>;
}): Promise<OverlapResolverResult> {
  return postJson('/api/resolve-overlaps', payload);
}

export function runStudentToolWithGemini<T>(
  tool: string,
  input: Record<string, unknown>,
): Promise<{ source: 'gemini'; data: T }> {
  return postJson(`/api/student-tool`, { tool, input });
}

export interface HandwrittenGradePayload {
  mimeType: string;
  dataBase64: string;
  courseTitle: string;
  questionPrompt: string;
  maxMarks: number;
  rubricNotes?: string;
}

export function gradeHandwritingWithGemini<T>(
  payload: HandwrittenGradePayload,
): Promise<{ source: 'gemini'; data: T }> {
  return postJson('/api/grade-handwriting', payload);
}

export interface RequestOtpPayload {
  channel: AuthChannel;
  countryCode?: string;
  phone?: string;
  email?: string;
}

export interface RequestOtpResponse {
  challengeId: string;
  channel: AuthChannel;
  maskedIdentifier: string;
  mode: Exclude<AuthDeliveryMode, 'guest'>;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  sandboxOtp?: string;
  notice?: string;
}

export interface AuthSuccessResponse {
  token: string;
  profile: AuthSessionProfile;
}

export function requestOtpCode(payload: RequestOtpPayload): Promise<RequestOtpResponse> {
  return postJson<RequestOtpResponse>('/api/auth/request-otp', payload);
}

export function verifyOtpCode(payload: {
  challengeId: string;
  otp: string;
}): Promise<AuthSuccessResponse> {
  return postJson<AuthSuccessResponse>('/api/auth/verify-otp', payload);
}

export function startGuestSession(): Promise<AuthSuccessResponse> {
  return postJson<AuthSuccessResponse>('/api/auth/guest', {});
}

export async function fetchActiveSession(
  token: string,
): Promise<{ authenticated: true; profile: AuthSessionProfile } | null> {
  try {
    const res = await fetch('/api/auth/session', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return (await res.json()) as { authenticated: true; profile: AuthSessionProfile };
  } catch {
    return null;
  }
}

export async function logoutSession(token: string | null): Promise<void> {
  try {
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    await postJson<{ ok: true }>('/api/auth/logout', {}, headers);
  } catch {
    // Clearing local in-memory and display state still proceeds safely
  }
}

