import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import {
  buildOfflineProveFallback,
  CALIBRATION_STATUS_META,
  classifyCalibration,
  computeKeepRetestPlan,
  confidenceAnchorLabel,
  evaluateOfflineTeachSession,
  findFlagshipDemoModule,
  findSampleProveSet,
  formatIllusionScore,
  getOfflineTeachScript,
  type PriorityAdjustment,
} from '../../data/calibrationData';
import type {
  ContentSource,
  CourseSprint,
  ProveQuestion,
  QuizMissDetail,
  StudyModule,
  TeachHistoryEntry,
  TeachReport,
  TopicCalibration,
} from '../../types';
import {
  ApiClientError,
  generateProveQuestionsWithGemini,
  runTeachJuniorWithGemini,
} from '../../utils/api';
import { addDays, formatFullDate, getDaysUntil, toLocalDateString } from '../../utils/scheduler';
import { ProgressBar } from '../ReadinessRing';
import { TopicMap } from '../TopicMap';

interface IllusionCheckViewProps {
  sprint: CourseSprint;
  selectedModuleId: string | null;
  onSelectModule: (moduleId: string) => void;
  onCompleteCalibration: (
    moduleId: string,
    calibration: TopicCalibration,
    misses: QuizMissDetail[],
  ) => PriorityAdjustment | null;
  onSaveTeachReport: (moduleId: string, report: TeachReport) => void;
  onScheduleKeepRetest: (
    moduleId: string,
    retest: { nextRetestDate: string; retestReason: string; retestIntervalDays: number; sm2IntervalDays: number },
  ) => void;
  onOpenSchedule: () => void;
  onOpenStudyModule: (moduleId: string) => void;
  onTurnIntoProof?: (moduleId: string) => void;
}

type Stage = 'claim' | 'prove' | 'result' | 'teach' | 'keep';

interface RecordedAnswer {
  question: ProveQuestion;
  score: number;
  userAttempt: string;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const TOTAL_TEACH_TURNS = 3;

export function IllusionCheckView({
  sprint,
  selectedModuleId,
  onSelectModule,
  onCompleteCalibration,
  onSaveTeachReport,
  onScheduleKeepRetest,
  onOpenSchedule,
  onOpenStudyModule,
  onTurnIntoProof,
}: IllusionCheckViewProps) {
  const activeModule: StudyModule | null = useMemo(() => {
    if (sprint.modules.length === 0) return null;
    return (
      sprint.modules.find((m) => m.id === selectedModuleId) ??
      findFlagshipDemoModule(sprint.modules)
    );
  }, [sprint.modules, selectedModuleId]);

  const demoModule = useMemo(() => findFlagshipDemoModule(sprint.modules), [sprint.modules]);
  const sampleSet = useMemo(
    () => (activeModule ? findSampleProveSet(activeModule.title) : null),
    [activeModule],
  );

  const [stage, setStage] = useState<Stage>('claim');
  const [confidence, setConfidence] = useState<number>(
    activeModule?.calibration?.claimedConfidence ?? 70,
  );
  const [questions, setQuestions] = useState<ProveQuestion[]>([]);
  const [questionSource, setQuestionSource] = useState<ContentSource>('sample');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Stage 2: Prove
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [shortDraft, setShortDraft] = useState('');
  const [shortRevealed, setShortRevealed] = useState(false);
  const [shortScore, setShortScore] = useState<number | null>(null);
  const [answers, setAnswers] = useState<RecordedAnswer[]>([]);

  // Prove Result
  const [completedCalibration, setCompletedCalibration] = useState<TopicCalibration | null>(null);
  const [completedAdjustment, setCompletedAdjustment] = useState<PriorityAdjustment | null>(null);
  const [missedSavedCount, setMissedSavedCount] = useState(0);
  const [showReviewDetails, setShowReviewDetails] = useState(false);

  // Stage 3: Teach (confused junior with planted misconception)
  const [teachOffline, setTeachOffline] = useState(false);
  const [teachTurn, setTeachTurn] = useState(0);
  const [teachHistory, setTeachHistory] = useState<TeachHistoryEntry[]>([]);
  const [plantedMisconception, setPlantedMisconception] = useState('');
  const [teachInput, setTeachInput] = useState('');
  const [teachLoading, setTeachLoading] = useState(false);
  const [teachError, setTeachError] = useState<string | null>(null);
  const [teachReport, setTeachReport] = useState<TeachReport | null>(null);

  // Stage 4: Keep
  const [keepSaved, setKeepSaved] = useState(false);
  const [useSm2Option, setUseSm2Option] = useState(false);

  const pendingAutoDemoIdRef = useRef<string | null>(null);

  const resetSessionForModule = (mod: StudyModule | null, presetConfidence?: number) => {
    setStage('claim');
    setConfidence(presetConfidence ?? mod?.calibration?.claimedConfidence ?? 70);
    setQuestions([]);
    setLoading(false);
    setErrorMessage(null);
    setCurrentIdx(0);
    setSelectedOption(null);
    setShortDraft('');
    setShortRevealed(false);
    setShortScore(null);
    setAnswers([]);
    setCompletedCalibration(mod?.calibration ?? null);
    setCompletedAdjustment(null);
    setMissedSavedCount(0);
    setShowReviewDetails(false);
    setTeachOffline(false);
    setTeachTurn(0);
    setTeachHistory([]);
    setPlantedMisconception('');
    setTeachInput('');
    setTeachLoading(false);
    setTeachError(null);
    setTeachReport(mod?.calibration?.teachReport ?? null);
    setKeepSaved(Boolean(mod?.calibration?.nextRetestDate));
    setUseSm2Option(false);
  };

  useEffect(() => {
    if (activeModule && pendingAutoDemoIdRef.current === activeModule.id) {
      pendingAutoDemoIdRef.current = null;
      return;
    }
    resetSessionForModule(activeModule);
    // Reset cleanly when switching topics
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeModule?.id]);

  if (!activeModule) {
    return (
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-8 text-center text-sm text-[#475467]">
        Add at least one module to this course sprint to run the 4-stage mastery loop.
      </section>
    );
  }

  const anchor = confidenceAnchorLabel(confidence);
  const currentQuestion = questions[currentIdx];
  const offlineScript = getOfflineTeachScript(activeModule.title, activeModule.keyTerms);
  const effectiveCalibration = completedCalibration ?? activeModule.calibration ?? null;
  const effectiveTeachReport = teachReport ?? activeModule.calibration?.teachReport ?? null;

  const today = toLocalDateString();
  const daysUntilExam = getDaysUntil(sprint.examDate, today);
  const keepPlan = computeKeepRetestPlan({
    todayIso: today,
    examDateIso: sprint.examDate,
    daysUntilExam,
    demonstratedScore: effectiveCalibration?.demonstratedScore ?? activeModule.masteryScore ?? 55,
    difficulty: activeModule.difficulty,
    caughtMisconception: effectiveTeachReport?.caughtMisconception,
    addDaysFn: addDays,
  });

  const beginProve = (nextQuestions: ProveQuestion[], source: ContentSource) => {
    setQuestions(nextQuestions);
    setQuestionSource(source);
    setCurrentIdx(0);
    setSelectedOption(null);
    setShortDraft('');
    setShortRevealed(false);
    setShortScore(null);
    setAnswers([]);
    setErrorMessage(null);
    setStage('prove');
  };

  const handleStartWithGemini = async () => {
    setLoading(true);
    setErrorMessage(null);
    const existingPrompts = [
      ...(activeModule.studyGuide?.quiz.map((q) => q.prompt) ?? []),
      ...(activeModule.calibration?.cachedProveQuestions?.map((q) => q.prompt) ?? []),
    ].slice(0, 8);

    try {
      const response = await generateProveQuestionsWithGemini({
        courseTitle: sprint.courseTitle,
        moduleTitle: activeModule.title,
        unit: activeModule.unit,
        summary: activeModule.summary,
        difficulty: activeModule.difficulty,
        claimedConfidence: confidence,
        keyTerms: activeModule.keyTerms,
        existingPrompts,
      });
      beginProve(response.questions, 'gemini');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Could not generate unseen application questions right now. Retry or switch to offline sample questions.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStartOffline = (targetMod: StudyModule = activeModule) => {
    const matched = findSampleProveSet(targetMod.title);
    const offlineSet = matched ? matched.questions : buildOfflineProveFallback(targetMod);
    beginProve(offlineSet, matched ? 'sample' : 'offline');
  };

  const handleLaunchFlagshipDemo = () => {
    if (!demoModule) return;
    if (demoModule.id !== activeModule.id) {
      pendingAutoDemoIdRef.current = demoModule.id;
      onSelectModule(demoModule.id);
    }
    const matched = findSampleProveSet(demoModule.title);
    const set = matched ? matched.questions : buildOfflineProveFallback(demoModule);
    setConfidence(85);
    setCompletedAdjustment(null);
    setShowReviewDetails(false);
    beginProve(set, matched ? 'sample' : 'offline');
  };

  const handlePickMcq = (optionIdx: number) => {
    if (!currentQuestion || currentQuestion.type !== 'mcq' || selectedOption !== null) return;
    setSelectedOption(optionIdx);
  };

  const isCurrentAnswered = currentQuestion
    ? currentQuestion.type === 'mcq'
      ? selectedOption !== null
      : shortScore !== null
    : false;

  const matchedKeywords = (() => {
    if (!currentQuestion || currentQuestion.type !== 'short') return [];
    const lower = shortDraft.trim().toLowerCase();
    if (!lower) return [];
    return currentQuestion.expectedPoints.filter((kw) => lower.includes(kw.toLowerCase()));
  })();

  const handleAdvanceQuestion = () => {
    if (!currentQuestion || !isCurrentAnswered) return;

    const record: RecordedAnswer =
      currentQuestion.type === 'mcq'
        ? {
            question: currentQuestion,
            score: selectedOption === currentQuestion.correctIndex ? 1 : 0,
            userAttempt: currentQuestion.options[selectedOption ?? 0] ?? '',
          }
        : {
            question: currentQuestion,
            score: shortScore ?? 0,
            userAttempt: shortDraft.trim() || '(No typed response — self-graded)',
          };

    const nextAnswers = [...answers, record];
    setAnswers(nextAnswers);

    if (currentIdx < questions.length - 1) {
      setCurrentIdx((i) => i + 1);
      setSelectedOption(null);
      setShortDraft('');
      setShortRevealed(false);
      setShortScore(null);
      return;
    }

    const totalPoints = nextAnswers.reduce((sum, item) => sum + item.score, 0);
    const totalQuestions = nextAnswers.length || 3;
    const demonstratedScore = Math.round((totalPoints / totalQuestions) * 100);
    const classified = classifyCalibration(confidence, demonstratedScore);

    const calibration: TopicCalibration = {
      status: classified.status,
      claimedConfidence: confidence,
      demonstratedScore,
      illusionScore: classified.illusionScore,
      testedAt: new Date().toISOString(),
      source: questionSource,
      questionsCorrect: Math.round(totalPoints * 10) / 10,
      totalQuestions,
      summaryNote: classified.summary,
      cachedProveQuestions: questions,
      teachReport: activeModule.calibration?.teachReport,
      nextRetestDate: activeModule.calibration?.nextRetestDate,
      retestReason: activeModule.calibration?.retestReason,
      retestIntervalDays: activeModule.calibration?.retestIntervalDays,
    };

    const misses: QuizMissDetail[] = nextAnswers
      .filter((item) => item.score < 1)
      .map((item) => ({
        questionId: item.question.id,
        prompt: item.question.scenario
          ? `${item.question.scenario} ${item.question.prompt}`
          : item.question.prompt,
        correctSummary:
          item.question.type === 'mcq'
            ? item.question.options[item.question.correctIndex] ?? ''
            : item.question.modelAnswer,
        explanation: item.question.explanation,
        userAttempt: item.userAttempt,
      }));

    const adjustment = onCompleteCalibration(activeModule.id, calibration, misses);
    setCompletedCalibration(calibration);
    setCompletedAdjustment(adjustment);
    setMissedSavedCount(misses.length);
    setStage('result');
  };

  // Stage 3: Teach a confused junior
  const startTeachOffline = () => {
    setStage('teach');
    setTeachOffline(true);
    setTeachError(null);
    setTeachReport(null);
    setTeachInput('');
    setTeachTurn(1);
    setPlantedMisconception(offlineScript.misconceptionSummary);
    setTeachHistory([{ role: 'junior', text: offlineScript.openingQuestion }]);
  };

  const startTeachLive = async () => {
    setStage('teach');
    setTeachOffline(false);
    setTeachError(null);
    setTeachReport(null);
    setTeachInput('');
    setTeachHistory([]);
    setTeachTurn(1);
    setPlantedMisconception('');
    setTeachLoading(true);
    try {
      const res = await runTeachJuniorWithGemini({
        courseTitle: sprint.courseTitle,
        moduleTitle: activeModule.title,
        summary: activeModule.summary,
        turn: 1,
        history: [],
      });
      setTeachHistory([{ role: 'junior', text: res.juniorMessage ?? offlineScript.openingQuestion }]);
    } catch (err) {
      setTeachError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not start live junior chat. Retry or switch to the offline junior demo.',
      );
    } finally {
      setTeachLoading(false);
    }
  };

  const handleSendTeachReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = teachInput.trim();
    if (!trimmed || teachLoading) return;

    const updatedHistory: TeachHistoryEntry[] = [...teachHistory, { role: 'student', text: trimmed }];
    setTeachHistory(updatedHistory);
    setTeachInput('');
    setTeachError(null);

    if (teachOffline) {
      if (teachTurn === 1) {
        setTeachTurn(2);
        setTeachHistory([
          ...updatedHistory,
          { role: 'junior', text: offlineScript.misconceptionTurn, containsMisconception: true },
        ]);
      } else if (teachTurn === 2) {
        setTeachTurn(3);
        setTeachHistory([...updatedHistory, { role: 'junior', text: offlineScript.followUpTurn }]);
      } else {
        const studentReplies = updatedHistory.filter((h) => h.role === 'student').map((h) => h.text);
        const report = evaluateOfflineTeachSession(studentReplies, offlineScript);
        setTeachReport(report);
        onSaveTeachReport(activeModule.id, report);
      }
      return;
    }

    const nextTurn = teachTurn + 1;
    setTeachLoading(true);
    try {
      const res = await runTeachJuniorWithGemini({
        courseTitle: sprint.courseTitle,
        moduleTitle: activeModule.title,
        summary: activeModule.summary,
        turn: nextTurn,
        finish: nextTurn > TOTAL_TEACH_TURNS,
        plantedMisconception,
        history: updatedHistory,
      });
      if (res.done && res.report) {
        setTeachReport(res.report);
        onSaveTeachReport(activeModule.id, res.report);
      } else {
        setTeachTurn(nextTurn);
        if (res.plantedMisconception) setPlantedMisconception(res.plantedMisconception);
        setTeachHistory([
          ...updatedHistory,
          {
            role: 'junior',
            text: res.juniorMessage ?? 'Could you give one tiny edge case for that?',
            containsMisconception: res.containsMisconception,
          },
        ]);
      }
    } catch (err) {
      setTeachError(
        err instanceof ApiClientError
          ? err.message
          : 'Reply failed. Retry or grade this session with the offline evaluator.',
      );
      setTeachInput(trimmed);
    } finally {
      setTeachLoading(false);
    }
  };

  const handleConfirmKeep = () => {
    const chosenDate = useSm2Option ? keepPlan.sm2Date : keepPlan.retestDate;
    const chosenDays = useSm2Option ? keepPlan.sm2IntervalDays : keepPlan.intervalDays;
    const chosenReason = useSm2Option ? keepPlan.sm2Note : keepPlan.reason;
    onScheduleKeepRetest(activeModule.id, {
      nextRetestDate: chosenDate,
      retestReason: chosenReason,
      retestIntervalDays: chosenDays,
      sm2IntervalDays: keepPlan.sm2IntervalDays,
    });
    setKeepSaved(true);
  };

  const handleSelectTopicFromMapOrMenu = (moduleId: string) => {
    if (moduleId === activeModule.id) {
      resetSessionForModule(activeModule);
      return;
    }
    onSelectModule(moduleId);
  };

  const sourceLabel =
    questionSource === 'gemini'
      ? 'Live unseen set'
      : questionSource === 'sample'
        ? 'Offline curated demo set'
        : 'Offline self-audit prompts';

  const resultMeta = effectiveCalibration
    ? CALIBRATION_STATUS_META[effectiveCalibration.status]
    : null;

  const canJumpToTeach = Boolean(effectiveCalibration);
  const canJumpToKeep = Boolean(effectiveCalibration);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white">
        <div className="flex flex-col gap-4 border-b border-[#EAECF0] p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-[#101828]">
              Find what you only think you know
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Complete all 4 stages per topic: Claim confidence, Prove on unseen problems, Teach a confused junior, and Keep it via spaced retest.
            </p>
          </div>
          {demoModule && (
            <button
              type="button"
              onClick={handleLaunchFlagshipDemo}
              className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center gap-1.5 self-start rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-xs font-medium text-[#101828] transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8] lg:self-center whitespace-nowrap"
            >
              Offline demo ({demoModule.title.split(':')[0].split('&')[0].trim()})
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Interactive 4-stage stepper */}
        <ol
          aria-label="Four-stage mastery verification loop"
          className="grid grid-cols-2 border-b border-[#EAECF0] bg-[#F8FAFC] text-xs sm:grid-cols-4 sm:divide-x sm:divide-[#EAECF0]"
        >
          <li aria-current={stage === 'claim' ? 'step' : undefined}>
            <button
              type="button"
              onClick={() => setStage('claim')}
              className={`flex h-full w-full cursor-pointer flex-col px-4 py-3 text-left transition-colors sm:px-5 ${
                stage === 'claim' ? 'bg-white' : 'hover:bg-white/70'
              }`}
            >
              <span className={`font-mono text-[11px] font-medium ${stage === 'claim' ? 'text-[#1D4ED8]' : 'text-[#047857]'}`}>
                {effectiveCalibration ? '01 · Done' : stage === 'claim' ? '01 · Active' : '01 · Start'}
              </span>
              <span className="mt-0.5 text-[13px] font-semibold text-[#101828]">Claim</span>
              <span className="text-[11.5px] text-[#667085]">Confidence 0–100</span>
            </button>
          </li>

          <li aria-current={stage === 'prove' || stage === 'result' ? 'step' : undefined}>
            <button
              type="button"
              onClick={() => {
                if (questions.length > 0 && answers.length < questions.length) setStage('prove');
                else if (effectiveCalibration) setStage('result');
                else setStage('claim');
              }}
              className={`flex h-full w-full cursor-pointer flex-col px-4 py-3 text-left transition-colors sm:px-5 ${
                stage === 'prove' || stage === 'result' ? 'bg-white' : 'hover:bg-white/70'
              }`}
            >
              <span
                className={`font-mono text-[11px] font-medium tabular-nums ${
                  effectiveCalibration && stage !== 'prove'
                    ? 'text-[#047857]'
                    : stage === 'prove'
                      ? 'text-[#1D4ED8]'
                      : 'text-[#667085]'
                }`}
              >
                {stage === 'prove'
                  ? `02 · Q${currentIdx + 1}/${questions.length}`
                  : effectiveCalibration
                    ? `02 · ${effectiveCalibration.demonstratedScore}%`
                    : '02 · Prove'}
              </span>
              <span className="mt-0.5 text-[13px] font-semibold text-[#101828]">Prove</span>
              <span className="text-[11.5px] text-[#667085]">3 unseen questions</span>
            </button>
          </li>

          <li
            aria-current={stage === 'teach' ? 'step' : undefined}
            className="border-t border-[#EAECF0] sm:border-t-0"
          >
            <button
              type="button"
              onClick={() => {
                setStage('teach');
                if (teachHistory.length === 0 && !effectiveTeachReport) {
                  setTeachTurn(0);
                }
              }}
              className={`flex h-full w-full cursor-pointer flex-col px-4 py-3 text-left transition-colors sm:px-5 ${
                stage === 'teach' ? 'bg-white' : 'hover:bg-white/70'
              }`}
            >
              <span
                className={`font-mono text-[11px] font-medium ${
                  effectiveTeachReport
                    ? 'text-[#047857]'
                    : stage === 'teach'
                      ? 'text-[#1D4ED8]'
                      : canJumpToTeach
                        ? 'text-[#344054]'
                        : 'text-[#667085]'
                }`}
              >
                {effectiveTeachReport ? `03 · ${effectiveTeachReport.clarityScore}%` : stage === 'teach' ? '03 · Live' : '03 · Ready'}
              </span>
              <span className="mt-0.5 text-[13px] font-semibold text-[#101828]">Teach</span>
              <span className="text-[11.5px] text-[#667085]">Confused junior</span>
            </button>
          </li>

          <li
            aria-current={stage === 'keep' ? 'step' : undefined}
            className="border-t border-[#EAECF0] sm:border-t-0"
          >
            <button
              type="button"
              onClick={() => setStage('keep')}
              className={`flex h-full w-full cursor-pointer flex-col px-4 py-3 text-left transition-colors sm:px-5 ${
                stage === 'keep' ? 'bg-white' : 'hover:bg-white/70'
              }`}
            >
              <span
                className={`font-mono text-[11px] font-medium ${
                  activeModule.calibration?.nextRetestDate
                    ? 'text-[#047857]'
                    : stage === 'keep'
                      ? 'text-[#1D4ED8]'
                      : canJumpToKeep
                        ? 'text-[#344054]'
                        : 'text-[#667085]'
                }`}
              >
                {activeModule.calibration?.nextRetestDate ? '04 · Scheduled' : stage === 'keep' ? '04 · Active' : '04 · Ready'}
              </span>
              <span className="mt-0.5 text-[13px] font-semibold text-[#101828]">Keep</span>
              <span className="text-[11.5px] text-[#667085]">2-day retest / SM-2</span>
            </button>
          </li>
        </ol>

        <div className="p-5 sm:p-7">
          {/* STAGE 1: CLAIM */}
          {stage === 'claim' && (
            <div className="mx-auto max-w-2xl space-y-6">
              <div>
                <label htmlFor="calibration-topic-select" className="block text-xs font-medium text-[#475467]">
                  Topic to test
                </label>
                <select
                  id="calibration-topic-select"
                  value={activeModule.id}
                  onChange={(e) => handleSelectTopicFromMapOrMenu(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2.5 text-[15px] font-medium text-[#101828]"
                >
                  {sprint.modules.map((m) => {
                    const statusText = m.calibration
                      ? CALIBRATION_STATUS_META[m.calibration.status].label
                      : 'Untested';
                    return (
                      <option key={m.id} value={m.id}>
                        {m.unit}: {m.title} — {statusText}
                      </option>
                    );
                  })}
                </select>
                <p className="mt-2 text-[13px] text-[#667085]">{activeModule.summary}</p>
                {activeModule.calibration && (
                  <p className="mt-2 text-xs text-[#475467] tabular-nums">
                    Last check:{' '}
                    <span className={`font-semibold ${CALIBRATION_STATUS_META[activeModule.calibration.status].textClass}`}>
                      {CALIBRATION_STATUS_META[activeModule.calibration.status].label}
                    </span>{' '}
                    · claimed {activeModule.calibration.claimedConfidence}% · proved{' '}
                    {activeModule.calibration.demonstratedScore}% · illusion{' '}
                    {formatIllusionScore(activeModule.calibration.illusionScore)}
                    {activeModule.calibration.nextRetestDate && ` · retest ${formatFullDate(activeModule.calibration.nextRetestDate)}`}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[#EAECF0] bg-[#F8FAFC] p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label htmlFor="confidence-claim-slider" className="text-sm font-semibold text-[#101828]">
                    How confident are you on unseen exam questions?
                  </label>
                  <span className="font-mono text-3xl font-semibold tracking-tight text-[#1D4ED8] tabular-nums">
                    {confidence}%
                  </span>
                </div>

                <div className="mt-5">
                  <input
                    id="confidence-claim-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={confidence}
                    onChange={(e) => setConfidence(Number(e.target.value))}
                    aria-valuetext={`${confidence} percent — ${anchor.title}`}
                    className="sprint-slider w-full"
                  />
                  <div className="mt-2 flex justify-between font-mono text-[11px] text-[#667085] tabular-nums">
                    <span>0</span>
                    <span>25</span>
                    <span>50</span>
                    <span>75</span>
                    <span>100</span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] pt-3.5">
                  <div>
                    <p className="text-sm font-medium text-[#101828]">{anchor.title}</p>
                    <p className="text-xs text-[#475467]">{anchor.hint}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[25, 50, 75, 90].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setConfidence(val)}
                        className={`min-h-[32px] cursor-pointer rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums ${
                          confidence === val
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] font-semibold text-[#1D4ED8]'
                            : 'border-[#D0D5DD] bg-white text-[#475467] hover:text-[#101828]'
                        }`}
                      >
                        {val}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {errorMessage && (
                <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="flex-1">
                      <p className="font-medium">Could not generate live unseen questions</p>
                      <p className="mt-1 text-[13px] text-[#7F1D1D]">{errorMessage}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleStartWithGemini}
                          className="min-h-[36px] cursor-pointer rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B]"
                        >
                          Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartOffline(activeModule)}
                          className="min-h-[36px] cursor-pointer rounded-md bg-[#101828] px-3 py-1.5 text-xs font-medium text-white"
                        >
                          {sampleSet ? 'Use offline curated set' : 'Use offline self-audit'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {loading ? (
                <div className="space-y-4 rounded-xl border border-[#EAECF0] p-5" aria-live="polite">
                  <p className="flex items-center gap-2 text-sm font-medium text-[#344054]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" />
                    Locking {confidence}% confidence and drafting 3 unseen application scenarios…
                  </p>
                  <div className="h-16 w-full animate-pulse rounded-lg bg-[#F2F4F7]" />
                  <div className="h-10 w-full animate-pulse rounded-lg bg-[#F8FAFC]" />
                </div>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={handleStartWithGemini}
                    className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF]"
                  >
                    <span>Lock {confidence}% claim &amp; start Prove</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartOffline(activeModule)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2.5 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
                  >
                    {sampleSet ? 'Run offline sample set' : 'Run offline audit'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STAGE 2: PROVE */}
          {stage === 'prove' && currentQuestion && (
            <div className="mx-auto max-w-2xl space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#667085] tabular-nums">
                <p>
                  <span className="font-semibold text-[#101828]">{activeModule.title}</span>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span>
                    Claimed <strong className="font-mono text-[#1D4ED8]">{confidence}%</strong>
                  </span>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span>{sourceLabel}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setStage('claim')}
                  className="cursor-pointer font-medium text-[#475467] hover:text-[#101828]"
                >
                  Change claim
                </button>
              </div>

              <ProgressBar
                percent={((currentIdx + (isCurrentAnswered ? 1 : 0)) / questions.length) * 100}
                label={`Question ${currentIdx + 1} of ${questions.length}`}
                height={6}
              />

              <div>
                <p className="font-mono text-xs font-medium text-[#1D4ED8] tabular-nums">
                  Question {currentIdx + 1} of {questions.length} · {currentQuestion.skillTested} ·{' '}
                  {currentQuestion.type === 'mcq' ? 'Multiple choice' : 'Short explanation'}
                </p>

                {currentQuestion.scenario && (
                  <div className="mt-3 rounded-lg bg-[#F8FAFC] p-4 text-[14.5px] leading-relaxed text-[#344054]">
                    {currentQuestion.scenario}
                  </div>
                )}

                <h3 className="mt-4 text-[17px] font-semibold leading-snug text-[#101828]">
                  {currentQuestion.prompt}
                </h3>
              </div>

              {currentQuestion.type === 'mcq' ? (
                <div className="space-y-2.5" role="radiogroup" aria-label="Answer choices">
                  {currentQuestion.options.map((opt, idx) => {
                    const revealed = selectedOption !== null;
                    const isPicked = selectedOption === idx;
                    const isCorrect = idx === currentQuestion.correctIndex;
                    let cardTone =
                      'border-[#D0D5DD] bg-white text-[#101828] hover:border-[#1D4ED8] hover:bg-[#F8FAFF]';
                    if (revealed) {
                      if (isCorrect) cardTone = 'border-[#047857] bg-[#ECFDF3] text-[#065F46]';
                      else if (isPicked) cardTone = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
                      else cardTone = 'border-[#EAECF0] bg-white text-[#667085]';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={revealed}
                        onClick={() => handlePickMcq(idx)}
                        className={`flex w-full cursor-pointer items-start gap-3 rounded-lg border p-4 text-left text-[14.5px] leading-snug transition-colors disabled:cursor-default ${cardTone}`}
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-current/25 font-mono text-xs font-semibold">
                          {revealed && isCorrect ? (
                            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                          ) : revealed && isPicked ? (
                            <X className="h-3.5 w-3.5 stroke-[2.5]" />
                          ) : (
                            OPTION_LETTERS[idx]
                          )}
                        </span>
                        <span className="flex-1">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-4">
                  <textarea
                    rows={4}
                    value={shortDraft}
                    onChange={(e) => setShortDraft(e.target.value)}
                    disabled={shortScore !== null}
                    placeholder="Write 2–3 crisp sentences before checking the model answer…"
                    className="w-full rounded-lg border border-[#D0D5DD] bg-white p-3.5 text-[14.5px] leading-relaxed text-[#101828] placeholder:text-[#667085] disabled:bg-[#F9FAFB]"
                  />

                  {!shortRevealed ? (
                    <button
                      type="button"
                      onClick={() => setShortRevealed(true)}
                      className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#101828] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D2939]"
                    >
                      Reveal model answer &amp; grade strictly
                    </button>
                  ) : (
                    <div className="space-y-4 rounded-xl border border-[#EAECF0] bg-[#F8FAFC] p-5">
                      <div>
                        <p className="text-xs font-semibold text-[#101828]">Model answer</p>
                        <p className="mt-1.5 text-[14.5px] leading-relaxed text-[#344054]">
                          {currentQuestion.modelAnswer}
                        </p>
                      </div>
                      {currentQuestion.expectedPoints.length > 0 && (
                        <p className="text-xs text-[#475467] tabular-nums">
                          Key points ({matchedKeywords.length}/{currentQuestion.expectedPoints.length} spotted):{' '}
                          <span className="font-mono text-[#101828]">
                            {currentQuestion.expectedPoints.join(' · ')}
                          </span>
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 border-t border-[#E4E7EC] pt-3.5">
                        {[
                          { value: 1, label: 'Got it (1 pt)', tone: 'border-[#047857] bg-[#ECFDF3] text-[#065F46]' },
                          { value: 0.5, label: 'Partial (0.5 pt)', tone: 'border-[#B45309] bg-[#FFFAEB] text-[#92400E]' },
                          { value: 0, label: 'Missed (0 pt)', tone: 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]' },
                        ].map((choice) => (
                          <button
                            key={choice.value}
                            type="button"
                            onClick={() => setShortScore(choice.value)}
                            className={`min-h-[38px] cursor-pointer rounded-lg border px-3.5 py-1.5 text-xs font-semibold ${
                              shortScore === choice.value
                                ? choice.tone
                                : 'border-[#D0D5DD] bg-white text-[#344054]'
                            }`}
                          >
                            {choice.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isCurrentAnswered && (
                <div className="rounded-lg bg-[#F8FAFC] p-4 text-[13.5px] leading-relaxed text-[#344054]">
                  <p className="font-semibold text-[#101828]">
                    {currentQuestion.type === 'mcq'
                      ? selectedOption === currentQuestion.correctIndex
                        ? 'Correct — why this holds'
                        : 'Caught a gap — why the trap fails'
                      : 'Common misconception checked'}
                  </p>
                  <p className="mt-1">{currentQuestion.explanation}</p>
                </div>
              )}

              <div className="flex items-center justify-end border-t border-[#EAECF0] pt-4">
                <button
                  type="button"
                  disabled={!isCurrentAnswered}
                  onClick={handleAdvanceQuestion}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>
                    {currentIdx < questions.length - 1 ? 'Next unseen question' : 'Calculate illusion score'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* PROVE SUMMARY */}
          {stage === 'result' && effectiveCalibration && resultMeta && (
            <div className="mx-auto max-w-2xl space-y-6">
              <div className={`rounded-xl border p-5 sm:p-6 ${resultMeta.cardClass}`}>
                <p className={`text-xs font-semibold ${resultMeta.textClass}`}>
                  Stage 02 verdict · {activeModule.unit}
                </p>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-2xl font-bold tracking-tight text-[#101828]">
                    {resultMeta.label}: {activeModule.title}
                  </h3>
                  <span className={`font-mono text-sm font-semibold tabular-nums ${resultMeta.textClass}`}>
                    {effectiveCalibration.questionsCorrect} / {effectiveCalibration.totalQuestions} proved
                  </span>
                </div>
                <p className="mt-2 text-[14.5px] leading-relaxed text-[#344054]">
                  {effectiveCalibration.summaryNote}
                </p>
              </div>

              <dl className="grid grid-cols-3 gap-4 border-y border-[#EAECF0] py-5">
                <div>
                  <dt className="text-xs text-[#667085]">Claimed</dt>
                  <dd className="mt-1 font-mono text-2xl font-semibold text-[#101828] tabular-nums sm:text-3xl">
                    {effectiveCalibration.claimedConfidence}%
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#667085]">Demonstrated</dt>
                  <dd className="mt-1 font-mono text-2xl font-semibold text-[#101828] tabular-nums sm:text-3xl">
                    {effectiveCalibration.demonstratedScore}%
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#667085]">Illusion score</dt>
                  <dd className={`mt-1 font-mono text-2xl font-semibold tabular-nums sm:text-3xl ${resultMeta.textClass}`}>
                    {formatIllusionScore(effectiveCalibration.illusionScore)}
                  </dd>
                  <dd className="mt-0.5 text-[11px] text-[#667085]">Claimed − Proved</dd>
                </div>
              </dl>

              <div className="space-y-3.5">
                <div>
                  <div className="mb-1.5 flex justify-between text-xs">
                    <span className="font-medium text-[#344054]">Claimed confidence</span>
                    <span className="font-mono text-[#101828] tabular-nums">{effectiveCalibration.claimedConfidence}%</span>
                  </div>
                  <ProgressBar percent={effectiveCalibration.claimedConfidence} label="Claimed confidence" tone="primary" height={10} />
                </div>
                <div>
                  <div className="mb-1.5 flex justify-between text-xs">
                    <span className="font-medium text-[#344054]">Demonstrated on unseen problems</span>
                    <span className="font-mono text-[#101828] tabular-nums">{effectiveCalibration.demonstratedScore}%</span>
                  </div>
                  <ProgressBar
                    percent={effectiveCalibration.demonstratedScore}
                    label="Demonstrated score"
                    tone={
                      effectiveCalibration.status === 'overconfident'
                        ? 'danger'
                        : effectiveCalibration.status === 'shaky'
                          ? 'warning'
                          : 'success'
                    }
                    height={10}
                  />
                </div>
              </div>

              {(completedAdjustment || activeModule.priorityReason) && (
                <div className="rounded-lg bg-[#F8FAFC] p-4 text-[13.5px] leading-relaxed text-[#344054]">
                  <p className="font-semibold text-[#101828]">Study plan update</p>
                  <p className="mt-1 tabular-nums">{completedAdjustment?.reason ?? activeModule.priorityReason}</p>
                  {missedSavedCount > 0 && (
                    <p className="mt-1.5 text-xs text-[#667085]">
                      {missedSavedCount} missed/partial question{missedSavedCount === 1 ? '' : 's'} added to your Mistake Notebook.
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void startTeachLive()}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
                >
                  <MessageSquare className="h-4 w-4" />
                  Continue to Stage 03: Teach junior
                </button>
                <button
                  type="button"
                  onClick={startTeachOffline}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50"
                >
                  Teach (offline demo)
                </button>
                <button
                  type="button"
                  onClick={() => setStage('keep')}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50"
                >
                  <CalendarCheck2 className="h-4 w-4" />
                  Skip to Keep
                </button>
                <button
                  type="button"
                  onClick={() => setStage('claim')}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475467] hover:text-[#101828]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retest
                </button>
              </div>

              {answers.length > 0 && (
                <div className="border-t border-[#EAECF0] pt-4">
                  <button
                    type="button"
                    onClick={() => setShowReviewDetails((prev) => !prev)}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 text-xs font-medium text-[#475467] hover:text-[#101828]"
                  >
                    {showReviewDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    {showReviewDetails ? 'Hide question breakdown' : 'Review all 3 questions & explanations'}
                  </button>

                  {showReviewDetails && (
                    <ol className="mt-3 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
                      {answers.map((entry, idx) => (
                        <li key={entry.question.id} className="space-y-1.5 p-4 text-[13.5px]">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-medium text-[#667085]">
                              Q{idx + 1} · {entry.question.skillTested}
                            </span>
                            <span
                              className={`font-semibold tabular-nums ${
                                entry.score === 1 ? 'text-[#065F46]' : entry.score === 0.5 ? 'text-[#92400E]' : 'text-[#991B1B]'
                              }`}
                            >
                              {entry.score === 1 ? 'Proved (1/1)' : entry.score === 0.5 ? 'Partial (0.5/1)' : 'Missed (0/1)'}
                            </span>
                          </div>
                          <p className="font-medium text-[#101828]">{entry.question.prompt}</p>
                          <p className="text-xs text-[#475467]">
                            <strong className="text-[#344054]">Your answer:</strong> {entry.userAttempt}
                          </p>
                          <p className="text-xs leading-relaxed text-[#475467]">{entry.question.explanation}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STAGE 3: TEACH A CONFUSED JUNIOR (WITH PLANTED MISCONCEPTION) */}
          {stage === 'teach' && (
            <div className="mx-auto max-w-2xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-medium text-[#1D4ED8]">
                    Stage 03 · Teach-back · {activeModule.title}
                  </p>
                  <p className="mt-0.5 text-sm text-[#475467]">
                    Explain in simple words to a confused junior. Watch closely — they will slip in <strong>one subtle misconception</strong> for you to spot and correct.
                  </p>
                </div>
                {teachHistory.length > 0 && !teachReport && (
                  <span className="font-mono text-xs text-[#667085] tabular-nums">
                    Turn {Math.min(teachTurn, TOTAL_TEACH_TURNS)} of {TOTAL_TEACH_TURNS}
                    {teachOffline ? ' · Offline' : ''}
                  </span>
                )}
              </div>

              {teachHistory.length === 0 && !teachLoading && !effectiveTeachReport && (
                <div className="rounded-xl border border-[#EAECF0] bg-[#F8FAFC] p-6">
                  <h3 className="text-base font-semibold text-[#101828]">Ready to teach {activeModule.title}?</h3>
                  <p className="mt-1.5 text-sm text-[#475467]">
                    Three short back-and-forth exchanges: core intuition, catching the planted shortcut myth, and answering one edge-case doubt.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => void startTeachLive()}
                      className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
                    >
                      Start live junior chat
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={startTeachOffline}
                      className="inline-flex min-h-[42px] cursor-pointer items-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50"
                    >
                      Run offline junior demo
                    </button>
                  </div>
                </div>
              )}

              {teachError && (
                <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
                  <p className="font-medium">Connection hiccup</p>
                  <p className="mt-1 text-xs text-[#7F1D1D]">{teachError}</p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={startTeachOffline}
                      className="min-h-[34px] cursor-pointer rounded-md bg-[#101828] px-3 py-1 text-xs font-medium text-white"
                    >
                      Switch to offline junior demo
                    </button>
                  </div>
                </div>
              )}

              {teachHistory.length > 0 && (
                <div className="space-y-3 rounded-xl border border-[#EAECF0] bg-[#F8FAFC] p-4 sm:p-5">
                  {teachHistory.map((msg, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg p-3.5 text-[14.5px] leading-relaxed ${
                        msg.role === 'junior'
                          ? 'mr-6 border border-[#E4E7EC] bg-white text-[#101828]'
                          : 'ml-6 bg-[#1D4ED8] text-white'
                      }`}
                    >
                      <p
                        className={`text-[11px] font-semibold ${
                          msg.role === 'junior' ? 'text-[#667085]' : 'text-blue-100'
                        }`}
                      >
                        {msg.role === 'junior' ? 'Confused junior' : 'You (senior)'}
                        {teachReport && msg.containsMisconception ? ' · Contained planted misconception' : ''}
                      </p>
                      <p className="mt-1">{msg.text}</p>
                    </div>
                  ))}
                  {teachLoading && (
                    <p className="flex items-center gap-2 px-1 text-xs text-[#667085]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" />
                      Junior is thinking…
                    </p>
                  )}
                </div>
              )}

              {teachHistory.length > 0 && !teachReport && (
                <form onSubmit={handleSendTeachReply} className="space-y-3">
                  <textarea
                    rows={3}
                    value={teachInput}
                    onChange={(e) => setTeachInput(e.target.value)}
                    disabled={teachLoading}
                    placeholder="Reply simply like you’re helping a friend before lab — push back if they say something wrong…"
                    className="w-full rounded-lg border border-[#D0D5DD] bg-white p-3.5 text-sm text-[#101828] placeholder:text-[#667085]"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[#667085]">
                      Tip: address wrong shortcuts directly and state why.
                    </span>
                    <button
                      type="submit"
                      disabled={!teachInput.trim() || teachLoading}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-45"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {teachTurn >= TOTAL_TEACH_TURNS ? 'Finish & grade' : 'Reply'}
                    </button>
                  </div>
                </form>
              )}

              {effectiveTeachReport && (teachReport || teachHistory.length === 0) && (
                <div className="space-y-4 rounded-xl border border-[#E4E7EC] bg-white p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#EAECF0] pb-3.5">
                    <div>
                      <p className="text-xs font-medium text-[#667085]">Teach-back evaluation</p>
                      <h3 className="mt-0.5 text-lg font-bold text-[#101828]">
                        {effectiveTeachReport.caughtMisconception
                          ? 'Misconception caught & corrected'
                          : 'Planted misconception slipped past'}
                      </h3>
                    </div>
                    <span className="font-mono text-2xl font-semibold text-[#1D4ED8] tabular-nums">
                      {effectiveTeachReport.clarityScore}/100
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed text-[#344054]">{effectiveTeachReport.feedback}</p>

                  <div className="rounded-lg bg-[#F8FAFC] p-3.5 text-[13px] text-[#344054]">
                    <p className="font-semibold text-[#101828]">The planted misconception</p>
                    <p className="mt-1">{effectiveTeachReport.misconceptionSummary}</p>
                  </div>

                  <p className="text-xs text-[#475467]">
                    <strong className="text-[#101828]">Next lock-in tip:</strong> {effectiveTeachReport.nextTip}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setStage('keep')}
                      className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
                    >
                      Continue to Stage 04: Keep retest
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void startTeachLive()}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-xs font-medium text-[#344054] hover:bg-slate-50"
                    >
                      Practice live again
                    </button>
                    <button
                      type="button"
                      onClick={startTeachOffline}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475467] hover:text-[#101828]"
                    >
                      Retry offline script
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STAGE 4: KEEP (2-DAY OR PRE-EXAM RETEST + SM-2 OPTION) */}
          {stage === 'keep' && (
            <div className="mx-auto max-w-2xl space-y-6">
              <div>
                <p className="font-mono text-xs font-medium text-[#1D4ED8]">
                  Stage 04 · Keep · {activeModule.title}
                </p>
                <h3 className="mt-1 text-xl font-bold tracking-tight text-[#101828]">
                  Lock in your retest before it fades
                </h3>
                <p className="mt-1 text-sm text-[#475467] tabular-nums">
                  Exam date: {formatFullDate(sprint.examDate)} ({daysUntilExam <= 0 ? 'today' : `${daysUntilExam} days left`}). Default rule schedules a retest in <strong>2 days</strong>—or sooner if the exam is closer or a misconception slipped past.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setUseSm2Option(false);
                    setKeepSaved(false);
                  }}
                  className={`cursor-pointer rounded-xl border p-4 text-left transition-colors ${
                    !useSm2Option
                      ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                      : 'border-[#E4E7EC] bg-white hover:border-[#98A2B3]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#1D4ED8]">Recommended · 2-day rule</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-[#101828] tabular-nums">
                    {keepPlan.intervalDays === 0 ? 'Today' : formatFullDate(keepPlan.retestDate)}
                  </p>
                  <p className="mt-1 text-xs text-[#475467]">{keepPlan.reason}</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setUseSm2Option(true);
                    setKeepSaved(false);
                  }}
                  className={`cursor-pointer rounded-xl border p-4 text-left transition-colors ${
                    useSm2Option
                      ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                      : 'border-[#E4E7EC] bg-white hover:border-[#98A2B3]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#475467]">Optional · SM-2 interval</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-[#101828] tabular-nums">
                    {keepPlan.sm2IntervalDays === 0 ? 'Today' : formatFullDate(keepPlan.sm2Date)}
                  </p>
                  <p className="mt-1 text-xs text-[#475467]">{keepPlan.sm2Note}</p>
                </button>
              </div>

              {keepSaved && activeModule.calibration?.nextRetestDate && (
                <div className="flex items-start gap-2.5 rounded-lg border border-[#A6F4C5] bg-[#ECFDF3] p-4 text-sm text-[#065F46]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="tabular-nums">
                    Retest locked for <strong>{formatFullDate(activeModule.calibration.nextRetestDate)}</strong>. It will surface on your Overview retention strip and Topic Map when due.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleConfirmKeep}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
                >
                  <CalendarCheck2 className="h-4 w-4" />
                  {keepSaved ? 'Update scheduled retest' : 'Schedule retest'}
                </button>
                <button
                  type="button"
                  onClick={onOpenSchedule}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50"
                >
                  <Calendar className="h-4 w-4" />
                  View schedule
                </button>
                <button
                  type="button"
                  onClick={() => onOpenStudyModule(activeModule.id)}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50"
                >
                  <BookOpen className="h-4 w-4" />
                  Study topic
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <TopicMap
        modules={sprint.modules}
        selectedModuleId={activeModule.id}
        onSelectModule={handleSelectTopicFromMapOrMenu}
        onTurnIntoProof={onTurnIntoProof}
      />
    </div>
  );
}
