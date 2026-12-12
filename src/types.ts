export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type SessionType = 'Concept' | 'Problem Solving' | 'Lab & Proof';
export type FocusMode = 'balanced' | 'exam' | 'backlog';
export type ActiveView = 'overview' | 'decomposer' | 'studio' | 'schedule' | 'prep';
export type PrepTab =
  | 'check'
  | 'disguised'
  | 'nojargon'
  | 'whatif'
  | 'evolution'
  | 'classmap'
  | 'forecast'
  | 'mock'
  | 'pyq'
  | 'mistakes'
  | 'forensics'
  | 'viva'
  | 'panic'
  | 'skip'
  | 'overlap'
  | 'labs'
  | 'stress'
  | 'commute'
  | 'practice'
  | 'graph'
  | 'diagram'
  | 'labreport'
  | 'pockets'
  | 'groups'
  | 'bridge'
  | 'hack'
  | 'pitch'
  | 'testcases'
  | 'trace'
  | 'cheatsheet'
  | 'notemerger'
  | 'microlesson'
  | 'plainenglish'
  | 'rubric'
  | 'backplan'
  | 'spacedqueue'
  | 'stresstest'
  | 'handwriting'
  | 'marks'
  | 'resumeproof';
export type ContentSource = 'gemini' | 'sample' | 'offline';
export type StudyLanguage = 'english' | 'hinglish' | 'hindi' | 'kannada';
export type VivaPersona = 'standard' | 'friendly' | 'strict' | 'interview';
export type CalibrationStatus = 'untested' | 'proven' | 'shaky' | 'overconfident';
export type AuthChannel = 'phone' | 'email';
export type AuthMethod =
  | 'phone_otp'
  | 'email_otp'
  | 'firebase_phone'
  | 'firebase_email_link'
  | 'firebase_email_password'
  | 'firebase_google'
  | 'guest';
export type AuthDeliveryMode = 'live' | 'sandbox' | 'firebase' | 'guest';

export interface AuthSessionProfile {
  method: AuthMethod;
  mode: AuthDeliveryMode;
  maskedIdentifier: string;
  loggedInAt: string;
  countryCode?: string;
  uid?: string;
  linkedPhone?: boolean;
  linkedEmail?: boolean;
  emailVerified?: boolean;
}

export interface TeachHistoryEntry {
  role: 'junior' | 'student';
  text: string;
  containsMisconception?: boolean;
  note?: string;
}

export interface TeachReport {
  clarityScore: number; // 0-100
  caughtMisconception: boolean;
  misconceptionSummary: string;
  feedback: string;
  nextTip: string;
  completedAt: string;
  source: ContentSource;
}

export interface StudyResource {
  title: string;
  provider: string;
  kind: 'Lecture' | 'Article' | 'Textbook' | 'Practice';
  focusHint: string;
  searchQuery: string;
}

export interface ProveQuestion {
  id: string;
  type: 'mcq' | 'short';
  skillTested: string;
  scenario: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  modelAnswer: string;
  expectedPoints: string[];
  explanation: string;
}

export interface TopicCalibration {
  status: Exclude<CalibrationStatus, 'untested'>;
  claimedConfidence: number;
  demonstratedScore: number;
  illusionScore: number;
  testedAt: string;
  source: ContentSource;
  questionsCorrect: number;
  totalQuestions: number;
  summaryNote: string;
  reopenedFromCompleted?: boolean;
  cachedProveQuestions?: ProveQuestion[];
  teachReport?: TeachReport;
  nextRetestDate?: string; // YYYY-MM-DD local date
  retestReason?: string;
  retestIntervalDays?: number;
  sm2IntervalDays?: number;
}

export interface QuizQuestion {
  id: string;
  type: 'mcq' | 'short';
  prompt: string;
  options: string[];
  correctIndex: number;
  modelAnswer: string;
  expectedPoints: string[];
  explanation: string;
}

export interface QuizMissDetail {
  questionId: string;
  prompt: string;
  correctSummary: string;
  explanation: string;
  userAttempt: string;
}

export interface FormulaItem {
  expression: string;
  label: string;
  note: string;
}

export interface CramSheet {
  oneLiner: string;
  rapidBullets: string[];
  cheatsheetLines: string[];
  examSkeleton: string[];
}

export interface StudyGuide {
  source: ContentSource;
  model?: string;
  language?: StudyLanguage;
  generatedAt: string;
  intuition: string;
  keyTakeaways: string[];
  analogy: {
    title: string;
    body: string;
  };
  formulas: FormulaItem[];
  examTraps: string[];
  cramSheet: CramSheet;
  quiz: QuizQuestion[];
}

export interface StudyModule {
  id: string;
  title: string;
  unit: string;
  summary: string;
  estimatedHours: number;
  difficulty: Difficulty;
  priority: number;
  basePriority?: number;
  priorityReason?: string;
  pyqFrequency?: number;
  pyqMarks?: number;
  sessionType: SessionType;
  keyTerms: string[];
  completed: boolean;
  masteryScore: number | null;
  quizAttempts: number;
  lastQuizScore: number | null;
  minutesSpent: number;
  studyGuide?: StudyGuide;
  localizedGuides?: Partial<Record<StudyLanguage, StudyGuide>>;
  calibration?: TopicCalibration;
  resources?: StudyResource[];
}

export interface CourseSprint {
  id: string;
  courseTitle: string;
  courseCode: string;
  examDate: string; // YYYY-MM-DD local date
  dailyHours: number;
  focusMode: FocusMode;
  source: ContentSource;
  model?: string;
  rawSyllabus: string;
  lastPyqSummary?: string;
  afterCollegeStartHour?: number; // e.g., 17 for 5:00 PM
  holidays?: string[]; // YYYY-MM-DD dates marked off
  createdAt: string;
  modules: StudyModule[];
}

export interface RephrasedQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  conceptTag: string;
  source: 'gemini' | 'offline';
}

export interface MistakeItem {
  id: string;
  sprintId: string;
  courseCode: string;
  moduleId: string;
  moduleTitle: string;
  originalPrompt: string;
  correctSummary: string;
  explanation: string;
  userAttempt: string;
  stageIndex: 0 | 1 | 2; // intervals: 1, 3, 7 days
  consecutiveCorrect: number; // removed after 2 in a row
  nextReviewDate: string; // YYYY-MM-DD
  createdAt: string;
  lastReviewedAt?: string;
  cachedFreshQuestion?: RephrasedQuestion;
}

export interface PyqMatch {
  questionSnippet: string;
  paperLabel: string;
  marks: number;
  moduleId: string | null;
  moduleTitle: string;
}

export interface PyqRecommendation {
  moduleId: string;
  moduleTitle: string;
  unit: string;
  previousPriority: number;
  suggestedPriority: number;
  frequency: number;
  totalMarks: number;
  reason: string;
}

export interface PyqAnalysisResult {
  source: 'gemini' | 'offline';
  paperSummary: string;
  totalQuestionsMatched: number;
  totalMarksAnalyzed: number;
  matches: PyqMatch[];
  recommendations: PyqRecommendation[];
}

export interface VivaHistoryEntry {
  role: 'examiner' | 'student';
  text: string;
  angle?: string;
  feedback?: {
    verdict: 'Strong' | 'Partial' | 'Weak';
    briefNote: string;
    whatToMention: string;
  };
}

export interface VivaFinalReport {
  overallScore: number;
  maxScore: number;
  summary: string;
  rubric: Array<{
    criterion: string;
    score: number;
    maxScore: number;
    note: string;
  }>;
  improvements: string[];
  idealTakeaway: string;
}

export interface ExplanationSnapshot {
  id: string;
  courseCode: string;
  topicTitle: string;
  text: string;
  savedAt: string;
  source: 'evolution' | 'nojargon';
  note?: string;
}

export interface ExamForecastEntry {
  id: string;
  courseCode: string;
  label: string;
  predictedPercent: number;
  actualPercent: number;
  errorDelta: number; // predicted - actual
  luckyGuesses?: number;
  date: string;
  source: 'mock' | 'manual' | 'sample';
}

export interface AnonymousClassSubmission {
  id: string;
  courseCode: string;
  submittedAt: string;
  isSample?: boolean;
  entries: Array<{
    topic: string;
    claimed: number;
    proved: number;
  }>;
}

export interface WorkspaceState {
  version: 1;
  sprints: CourseSprint[];
  activeSprintId: string;
  activeModuleId: string | null;
  mistakes: MistakeItem[];
  resolvedMistakesCount: number;
  streakDays?: number;
  lastActiveDate?: string;
  dailyCommitment?: {
    date: string;
    text: string;
  };
  commuteMinutesSaved?: number;
  explanationHistory?: ExplanationSnapshot[];
  examForecasts?: ExamForecastEntry[];
  classSubmissions?: AnonymousClassSubmission[];
}

export interface MockExamQuestion {
  id: string;
  moduleId: string;
  moduleTitle: string;
  difficulty: Difficulty;
  type: 'mcq' | 'short';
  prompt: string;
  options: string[];
  correctIndex: number;
  modelAnswer: string;
  expectedPoints: string[];
  explanation: string;
}

export interface Mock48HourPlan {
  summary: string;
  slots: Array<{
    window: string;
    moduleTitle: string;
    hours: number;
    focus: string;
    priority: 'High' | 'Medium' | 'Quick check';
  }>;
  examDayTip: string;
}

export interface SkipImpactResult {
  source: 'gemini' | 'offline';
  newReadiness: number;
  readinessDrop: number;
  hoursFreed: number;
  riskLevel: 'Low' | 'Medium' | 'High' | 'Critical';
  riskExplanation: string;
  affectedHighPriorityTopics: string[];
  recommendation: string;
  smarterAlternative: {
    action: string;
    modulesToKeepLight: string[];
    suggestedTimeAllocation: string;
  };
  motivationalNote: string;
}

export type ConflictRelation = 'Foundation' | 'Application' | 'Shared Technique' | 'Prerequisite';
export type ConflictAction = 'Deep Study' | 'Light Revision' | 'Application Only' | 'Skip if short on time';

export interface OverlapSolverConfig {
  similarityThreshold: number;
  overlapPenaltyWeight: number;
  difficultyMultiplier: 'balanced' | 'hard-first' | 'quick-wins';
  useEdfDeadlineBoost: boolean;
  hoursBudget: number | null;
  includeSampleCycle?: boolean;
}

export interface ConflictEdge {
  id: string;
  fromId: string;
  toId: string;
  concept: string;
  relationship: ConflictRelation;
  similarity: number;
  source: 'embedding' | 'gemini' | 'lexical';
  rationale: string;
  brokenForCycle?: boolean;
}

export interface ConflictCluster {
  id: string;
  label: string;
  conceptTags: string[];
  ownerModuleId: string;
  ownerTitle: string;
  ownerSubject: string;
  memberIds: string[];
  avgSimilarity: number;
  hoursSaved: number;
}

export interface ConflictNodeMetrics {
  moduleId: string;
  title: string;
  subject: string;
  courseCode: string;
  examDate: string;
  difficulty: Difficulty;
  priority: number;
  baseHours: number;
  adjustedHours: number;
  action: ConflictAction;
  topoOrder: number;
  topoLevel: number;
  dependencyCount: number;
  inDegree: number;
  outDegree: number;
  difficultyWeight: number;
  deadlineBoost: number;
  overlapPenalty: number;
  compositeScore: number;
  pageRank: number;
  clusterId: string | null;
  isSetCoverOwner: boolean;
  isHub: boolean;
  earliestStart: number;
  earliestFinish: number;
  slack: number;
  isCritical: boolean;
  coveredConcepts: string[];
  reason: string;
}

export interface OverlapAlgorithmAnalysis {
  similarityMethod: 'gemini-embedding' | 'tfidf-hybrid';
  thresholdUsed: number;
  rawHours: number;
  optimizedHours: number;
  budgetHours: number | null;
  clusterCount: number;
  sccCycles: string[][];
  brokenFeedbackArcs: Array<{
    fromTitle: string;
    toTitle: string;
    concept: string;
    similarity: number;
  }>;
  criticalPathIds: string[];
  criticalPathHours: number;
  hubModuleIds: string[];
  setCoverOwnerIds: string[];
  setCoverTotalConcepts: number;
  setCoverCoveredConcepts: number;
  nodes: ConflictNodeMetrics[];
  edges: ConflictEdge[];
  clusters: ConflictCluster[];
}

export interface AiProposedConflictEdge {
  fromId: string;
  toId: string;
  concept: string;
  relationship: ConflictRelation;
  confidence: number;
  rationale: string;
}

export interface OverlapResolverResult {
  source: 'gemini' | 'offline';
  overlaps: Array<{
    concept: string;
    subjectsInvolved: string[];
    modules: string[];
    relationship: ConflictRelation;
    recommendation: string;
    similarity?: number;
    detectionSource?: 'embedding' | 'gemini' | 'lexical';
  }>;
  unifiedPriorityQueue: Array<{
    order: number;
    moduleId: string;
    title: string;
    subject: string;
    action: ConflictAction;
    adjustedHours: number;
    reason: string;
  }>;
  timeSavedEstimate: number;
  studyStrategySummary: string;
  warnings: string[];
  analysis?: OverlapAlgorithmAnalysis;
  solverCache?: {
    embeddings: Record<string, number[]> | null;
    aiEdges: AiProposedConflictEdge[];
    moduleConcepts: Record<string, string[]>;
    aiSummary: string;
    aiWarnings: string[];
  };
}

export interface SprintStats {
  totalModules: number;
  completedModules: number;
  totalHours: number;
  remainingHours: number;
  loggedHours: number;
  readinessPercent: number;
  avgQuizScore: number | null;
  quizzedCount: number;
  daysRemaining: number;
  nextPriorityModule: StudyModule | null;
}

export interface ScheduleBlock {
  id: string;
  moduleId: string;
  moduleTitle: string;
  unit: string;
  difficulty: Difficulty;
  priority: number;
  hours: number;
  kind: 'study' | 'revision' | 'completed';
  sessionType: SessionType | 'Revision';
  partLabel?: string;
  completed: boolean;
  masteryScore: number | null;
}

export interface ScheduleDay {
  date: string;
  dayNumber: number;
  isToday: boolean;
  isRevisionDay: boolean;
  isHoliday?: boolean;
  totalHours: number;
  capacityHours: number;
  blocks: ScheduleBlock[];
}

export interface SchedulePlan {
  days: ScheduleDay[];
  daysRemaining: number;
  totalCapacityHours: number;
  totalRemainingHours: number;
  unscheduledHours: number;
  isOverloaded: boolean;
  recommendedDailyHours: number;
  revisionDaysCount: number;
}

export interface PresetDefinition {
  id: string;
  courseCode: string;
  courseTitle: string;
  subtitle: string;
  defaultDaysOut: number;
  defaultDailyHours: number;
  rawSyllabus: string;
  modules: Array<
    Omit<
      StudyModule,
      'id' | 'completed' | 'masteryScore' | 'quizAttempts' | 'lastQuizScore' | 'minutesSpent' | 'studyGuide' | 'localizedGuides' | 'calibration'
    > & { guideKey: string }
  >;
}
