import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { CALIBRATION_STATUS_META, formatIllusionScore } from '../data/calibrationData';
import { buildOfflineStudyGuide } from '../data/sampleGuides';
import { getCuratedResourcesForModule } from '../data/suiteDemoData';
import type {
  CourseSprint,
  Difficulty,
  QuizMissDetail,
  StudyGuide,
  StudyLanguage,
  StudyModule,
  StudyResource,
} from '../types';
import { ApiClientError, generateStudyGuideWithGemini, runStudentToolWithGemini } from '../utils/api';
import { formatDurationCompact, formatHours } from '../utils/scheduler';
import { RecallQuiz } from './RecallQuiz';

interface StudyStudioViewProps {
  sprint: CourseSprint | null;
  activeModuleId: string | null;
  cramSignal: { nonce: number; enabled: boolean } | null;
  onSelectModule: (moduleId: string) => void;
  onSaveGuide: (moduleId: string, guide: StudyGuide, language: StudyLanguage) => void;
  onSaveResources: (moduleId: string, resources: StudyResource[]) => void;
  onToggleComplete: (moduleId: string) => void;
  onRecordQuizScore: (moduleId: string, scorePercent: number, misses: QuizMissDetail[]) => void;
  onLogMinutes: (moduleId: string, minutes: number) => void;
  onOpenRealityCheck: (moduleId: string) => void;
  onGoToDecomposer: () => void;
}

type StudioTab = 'concept' | 'quiz';

const TIMER_PRESETS = [
  { label: '10m', seconds: 10 * 60 },
  { label: '25m', seconds: 25 * 60 },
  { label: '45m', seconds: 45 * 60 },
];

const LANGUAGES: Array<{ id: StudyLanguage; label: string }> = [
  { id: 'english', label: 'English' },
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'kannada', label: 'Kannada' },
];

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function difficultyTextClass(d: Difficulty): string {
  if (d === 'Hard') return 'text-[#B91C1C] font-medium';
  if (d === 'Medium') return 'text-[#B45309] font-medium';
  return 'text-[#047857] font-medium';
}

function getGuideForLanguage(mod: StudyModule | null, lang: StudyLanguage): StudyGuide | undefined {
  if (!mod) return undefined;
  const cached = mod.localizedGuides?.[lang];
  if (cached) return cached;
  if (lang === 'english') return mod.studyGuide;
  return undefined;
}

export function StudyStudioView({
  sprint,
  activeModuleId,
  cramSignal,
  onSelectModule,
  onSaveGuide,
  onSaveResources,
  onToggleComplete,
  onRecordQuizScore,
  onLogMinutes,
  onOpenRealityCheck,
  onGoToDecomposer,
}: StudyStudioViewProps) {
  const [tab, setTab] = useState<StudioTab>('concept');
  const [cramMode, setCramMode] = useState(false);
  const [language, setLanguage] = useState<StudyLanguage>('english');
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<{ key: string; message: string } | null>(null);
  const [resourcesLoading, setResourcesLoading] = useState(false);
  const [resourcesError, setResourcesError] = useState<string | null>(null);
  const [quizKey, setQuizKey] = useState(0);

  // Study session focus timer state
  const [presetSeconds, setPresetSeconds] = useState(25 * 60);
  const [remainingSeconds, setRemainingSeconds] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [logNotice, setLogNotice] = useState<string | null>(null);
  const autoRequestedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!cramSignal) return;
    setTab('concept');
    setCramMode(cramSignal.enabled);
  }, [cramSignal]);

  const activeModule: StudyModule | null = useMemo(() => {
    if (!sprint || sprint.modules.length === 0) return null;
    return sprint.modules.find((m) => m.id === activeModuleId) ?? sprint.modules[0];
  }, [sprint, activeModuleId]);

  const currentIndex = useMemo(() => {
    if (!sprint || !activeModule) return -1;
    return sprint.modules.findIndex((m) => m.id === activeModule.id);
  }, [sprint, activeModule]);

  const nextPriorityModule = useMemo(() => {
    if (!sprint || !activeModule) return null;
    const candidates = sprint.modules
      .filter((m) => m.id !== activeModule.id && !m.completed)
      .sort((a, b) => b.priority - a.priority);
    return candidates[0] ?? null;
  }, [sprint, activeModule]);

  const fetchGuide = useCallback(
    async (mod: StudyModule, targetLang: StudyLanguage, regenerate = false) => {
      if (!sprint) return;
      const reqKey = `${mod.id}:${targetLang}`;
      setLoadingKey(reqKey);
      setErrorInfo(null);
      try {
        const guide = await generateStudyGuideWithGemini({
          courseTitle: sprint.courseTitle,
          moduleTitle: mod.title,
          unit: mod.unit,
          summary: mod.summary,
          difficulty: mod.difficulty,
          keyTerms: mod.keyTerms,
          language: targetLang,
          regenerate,
        });
        onSaveGuide(mod.id, { ...guide, language: targetLang }, targetLang);
        if (regenerate) {
          setQuizKey((k) => k + 1);
        }
      } catch (err) {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to fetch a live study guide right now. Retry or load the offline template.';
        setErrorInfo({ key: reqKey, message });
      } finally {
        setLoadingKey((curr) => (curr === reqKey ? null : curr));
      }
    },
    [sprint, onSaveGuide],
  );

  // Auto-request guide once when opening an uncached module (in selected language)
  useEffect(() => {
    if (!activeModule) return;
    const existing = getGuideForLanguage(activeModule, language);
    if (existing) return;
    const reqKey = `${activeModule.id}:${language}`;
    if (autoRequestedRef.current.has(reqKey)) return;
    autoRequestedRef.current.add(reqKey);
    void fetchGuide(activeModule, language, false);
  }, [activeModule, language, fetchGuide]);

  // Countdown tick
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (activeModule) {
            const mins = Math.max(1, Math.round(presetSeconds / 60));
            onLogMinutes(activeModule.id, mins);
            setLogNotice(`Logged ${mins} min session`);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, activeModule, presetSeconds, onLogMinutes]);

  useEffect(() => {
    if (!logNotice) return;
    const t = window.setTimeout(() => setLogNotice(null), 2600);
    return () => window.clearTimeout(t);
  }, [logNotice]);

  if (!sprint || !activeModule) {
    return (
      <section className="mx-auto max-w-2xl rounded-xl border border-[#E4E7EC] bg-white px-8 py-14 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-[#101828]">
          Pick or create a sprint to start studying
        </h1>
        <p className="mx-auto mt-2.5 max-w-md text-[15px] text-[#475467]">
          Your concept breakdowns, 60-second cram sheets, and 5-question recall quizzes appear here for every decomposed micro-module.
        </p>
        <button
          type="button"
          onClick={onGoToDecomposer}
          className="mt-6 inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF]"
        >
          Go to Decomposer
        </button>
      </section>
    );
  }

  const currentReqKey = `${activeModule.id}:${language}`;
  const localizedGuide = getGuideForLanguage(activeModule, language);
  const englishFallback = activeModule.localizedGuides?.english ?? activeModule.studyGuide;
  const guide = localizedGuide;
  const isLoading = loadingKey === currentReqKey;
  const moduleError = errorInfo?.key === currentReqKey ? errorInfo.message : null;
  const elapsedMinutes = Math.floor((presetSeconds - remainingSeconds) / 60);
  const completedCount = sprint.modules.filter((m) => m.completed).length;

  const handleSelectLanguage = (nextLang: StudyLanguage) => {
    setLanguage(nextLang);
    setErrorInfo(null);
  };

  const handleSelectPresetTimer = (seconds: number) => {
    setRunning(false);
    setPresetSeconds(seconds);
    setRemainingSeconds(seconds);
  };

  const handleLogElapsed = () => {
    if (elapsedMinutes < 1) return;
    onLogMinutes(activeModule.id, elapsedMinutes);
    setRunning(false);
    setRemainingSeconds(presetSeconds);
    setLogNotice(`Logged +${elapsedMinutes} min`);
  };

  const handleQuickLog15 = () => {
    onLogMinutes(activeModule.id, 15);
    setLogNotice('Logged +15 min');
  };

  const handleLoadOfflineTemplate = () => {
    const offline = buildOfflineStudyGuide(sprint.courseTitle, activeModule);
    onSaveGuide(activeModule.id, { ...offline, language: 'english' }, 'english');
    setLanguage('english');
    setErrorInfo(null);
    setQuizKey((k) => k + 1);
  };

  const handleSwitchModule = (moduleId: string) => {
    onSelectModule(moduleId);
    setQuizKey((k) => k + 1);
    setResourcesError(null);
  };

  const curatedResources = getCuratedResourcesForModule(activeModule, sprint.courseTitle);

  const handleRefreshResources = async () => {
    setResourcesLoading(true);
    setResourcesError(null);
    try {
      const res = await runStudentToolWithGemini<{ resources: StudyResource[] }>('study-resources', {
        courseTitle: sprint.courseTitle,
        moduleTitle: activeModule.title,
        keyTerms: activeModule.keyTerms,
      });
      if (Array.isArray(res.data.resources) && res.data.resources.length > 0) {
        onSaveResources(activeModule.id, res.data.resources);
      }
    } catch (err) {
      setResourcesError(
        err instanceof ApiClientError ? err.message : 'Could not fetch fresh resource pointers right now.',
      );
    } finally {
      setResourcesLoading(false);
    }
  };

  const prevModule = currentIndex > 0 ? sprint.modules[currentIndex - 1] : null;
  const nextModule =
    currentIndex >= 0 && currentIndex < sprint.modules.length - 1 ? sprint.modules[currentIndex + 1] : null;
  const currentLangLabel = LANGUAGES.find((l) => l.id === language)?.label ?? 'English';

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[296px_1fr]">
      {/* Left sidebar: Module navigator & focus timer */}
      <aside className="rounded-xl border border-[#E4E7EC] bg-white lg:sticky lg:top-24">
        <div className="border-b border-[#EAECF0] px-5 py-4">
          <p className="text-xs font-medium text-[#667085] tabular-nums">
            {sprint.courseCode} · {completedCount}/{sprint.modules.length} done
          </p>
          <h2 className="mt-0.5 truncate text-sm font-semibold text-[#101828]" title={sprint.courseTitle}>
            {sprint.courseTitle}
          </h2>
        </div>

        {/* Mobile compact switcher */}
        <div className="border-b border-[#EAECF0] p-4 lg:hidden">
          <label htmlFor="mobile-topic-select" className="mb-1.5 block text-xs font-medium text-[#475467]">
            Current topic
          </label>
          <select
            id="mobile-topic-select"
            value={activeModule.id}
            onChange={(e) => handleSwitchModule(e.target.value)}
            className="min-h-[42px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828]"
          >
            {sprint.modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.completed ? '✓ ' : ''}{m.unit}: {m.title}
              </option>
            ))}
          </select>
        </div>

        {/* Desktop topic list */}
        <nav aria-label="Course topics" className="hidden max-h-[380px] overflow-y-auto divide-y divide-[#F2F4F7] lg:block">
          {sprint.modules.map((mod) => {
            const active = mod.id === activeModule.id;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => handleSwitchModule(mod.id)}
                aria-current={active ? 'true' : undefined}
                className={`flex w-full cursor-pointer items-start gap-2.5 px-5 py-3 text-left transition-colors ${
                  active ? 'bg-[#EFF6FF] text-[#1E3A8A]' : 'bg-white text-[#344054] hover:bg-[#F9FAFB]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${
                    mod.completed
                      ? 'border-[#047857] bg-[#047857] text-white'
                      : active
                        ? 'border-[#1D4ED8] bg-white'
                        : 'border-[#CBD5E1] bg-white'
                  }`}
                >
                  {mod.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`line-clamp-2 text-[13.5px] leading-snug ${active ? 'font-semibold text-[#101828]' : 'font-medium'}`}>
                    {mod.title}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#667085] tabular-nums">
                    {mod.unit} · {formatHours(mod.estimatedHours)}h
                    {mod.masteryScore !== null && ` · ${mod.masteryScore}%`}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Session focus timer */}
        <div className="border-t border-[#EAECF0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#344054]">Focus timer</span>
            <div className="inline-flex rounded-md bg-[#F2F4F7] p-0.5">
              {TIMER_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => handleSelectPresetTimer(p.seconds)}
                  className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                    presetSeconds === p.seconds ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#667085] hover:text-[#101828]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-3 text-center font-mono text-3xl font-medium tracking-tight text-[#101828] tabular-nums">
            {formatClock(remainingSeconds)}
          </p>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (remainingSeconds === 0) setRemainingSeconds(presetSeconds);
                setRunning((prev) => !prev);
              }}
              className="inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#101828] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D2939] whitespace-nowrap"
            >
              {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {running ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setRemainingSeconds(presetSeconds);
              }}
              aria-label="Reset timer"
              className="inline-flex h-[38px] w-[38px] cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] text-[#475467] hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
            {elapsedMinutes >= 1 ? (
              <button
                type="button"
                onClick={handleLogElapsed}
                className="cursor-pointer font-medium text-[#1D4ED8] hover:underline tabular-nums"
              >
                Save {elapsedMinutes} min
              </button>
            ) : (
              <span className="text-[#667085] tabular-nums">
                Logged: {formatDurationCompact(activeModule.minutesSpent)}
              </span>
            )}
            <button
              type="button"
              onClick={handleQuickLog15}
              className="inline-flex cursor-pointer items-center gap-0.5 font-medium text-[#344054] hover:text-[#1D4ED8] whitespace-nowrap"
            >
              <Plus className="h-3 w-3" />
              15 min
            </button>
          </div>
          {logNotice && (
            <p aria-live="polite" className="mt-2 text-xs font-medium text-[#047857]">
              {logNotice}
            </p>
          )}
        </div>
      </aside>

      {/* Right main stage: Concept guide & Active Recall Quiz */}
      <article className="min-w-0 rounded-xl border border-[#E4E7EC] bg-white">
        {/* Topic header */}
        <header className="border-b border-[#EAECF0] p-6 sm:p-8">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-[#667085] tabular-nums">
            <span>{activeModule.unit}</span>
            <span aria-hidden="true">·</span>
            <span>{activeModule.sessionType}</span>
            <span aria-hidden="true">·</span>
            <span className={difficultyTextClass(activeModule.difficulty)}>{activeModule.difficulty}</span>
            <span aria-hidden="true">·</span>
            <span>Priority {activeModule.priority}/100</span>
            <span aria-hidden="true">·</span>
            <span>Est. {formatHours(activeModule.estimatedHours)} hrs</span>
            {activeModule.masteryScore !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className={activeModule.masteryScore >= 80 ? 'font-medium text-[#047857]' : 'font-medium text-[#344054]'}>
                  Mastery {activeModule.masteryScore}%
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onOpenRealityCheck(activeModule.id)}
              className={`cursor-pointer font-medium hover:underline ${
                activeModule.calibration
                  ? CALIBRATION_STATUS_META[activeModule.calibration.status].textClass
                  : 'text-[#1D4ED8]'
              }`}
            >
              {activeModule.calibration
                ? `${CALIBRATION_STATUS_META[activeModule.calibration.status].label} (${formatIllusionScore(activeModule.calibration.illusionScore)})`
                : 'Claim & prove'}
            </button>
          </p>
          <h1 className="text-balance-safe mt-2 text-2xl font-bold tracking-tight text-[#101828] sm:text-[28px]">
            {activeModule.title}
          </h1>
          <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-[#475467]">
            {activeModule.summary}
          </p>

          {/* Studio controls toolbar */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg bg-[#F2F4F7] p-1" role="tablist" aria-label="Study mode">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'concept'}
                onClick={() => setTab('concept')}
                className={`min-h-[38px] cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  tab === 'concept' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                Concept guide
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'quiz'}
                onClick={() => setTab('quiz')}
                className={`min-h-[38px] cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap tabular-nums ${
                  tab === 'quiz' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                Active recall quiz ({guide?.quiz.length ?? 5})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="guide-language-select" className="sr-only">
                Explanation language
              </label>
              <select
                id="guide-language-select"
                value={language}
                onChange={(e) => handleSelectLanguage(e.target.value as StudyLanguage)}
                aria-label="Explanation language (technical terms stay in English)"
                className="min-h-[40px] rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-xs font-medium text-[#344054] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => fetchGuide(activeModule, language, true)}
                disabled={isLoading}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-xs font-medium text-[#344054] transition-colors hover:bg-slate-50 disabled:opacity-55 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                {guide ? 'Regenerate' : 'Generate guide'}
              </button>
              <button
                type="button"
                onClick={() => onToggleComplete(activeModule.id)}
                aria-pressed={activeModule.completed}
                className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeModule.completed
                    ? 'bg-[#ECFDF3] text-[#065F46] hover:bg-[#D1FAE5]'
                    : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                }`}
              >
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                {activeModule.completed ? 'Completed' : 'Mark complete'}
              </button>
            </div>
          </div>
          {language !== 'english' && (
            <p className="mt-2.5 text-xs text-[#667085]">
              Showing {currentLangLabel} explanations — technical terms, code identifiers, and formulas remain in English.
            </p>
          )}
        </header>

        {/* Body */}
        <div className="p-6 sm:p-8">
          {moduleError && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="flex-1">
                  <p className="font-medium">
                    Could not generate {currentLangLabel} guide with Gemini
                  </p>
                  <p className="mt-1 text-[13px] text-[#7F1D1D]">{moduleError}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => fetchGuide(activeModule, language, Boolean(guide))}
                      className="min-h-[36px] cursor-pointer rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-red-50 whitespace-nowrap"
                    >
                      Retry
                    </button>
                    {language !== 'english' && englishFallback ? (
                      <button
                        type="button"
                        onClick={() => setLanguage('english')}
                        className="min-h-[36px] cursor-pointer rounded-md bg-[#101828] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D2939] whitespace-nowrap"
                      >
                        Switch back to English
                      </button>
                    ) : !guide ? (
                      <button
                        type="button"
                        onClick={handleLoadOfflineTemplate}
                        className="min-h-[36px] cursor-pointer rounded-md bg-[#101828] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D2939] whitespace-nowrap"
                      >
                        Load offline study template
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          )}

          {isLoading && !guide ? (
            <div className="space-y-6" aria-live="polite">
              <p className="flex items-center gap-2 text-sm font-medium text-[#475467]">
                <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" />
                {language === 'english'
                  ? 'Preparing concept breakdown, real-world analogy, key formulas, cram sheet, and 5 recall questions…'
                  : `Preparing ${currentLangLabel} explanation (keeping technical terms and formulas in English)…`}
              </p>
              <div className="space-y-2.5">
                <div className="h-4 w-40 animate-pulse rounded bg-[#EAECF0]" />
                <div className="h-4 w-full animate-pulse rounded bg-[#F2F4F7]" />
                <div className="h-4 w-11/12 animate-pulse rounded bg-[#F2F4F7]" />
                <div className="h-4 w-3/4 animate-pulse rounded bg-[#F2F4F7]" />
              </div>
              <div className="h-28 w-full animate-pulse rounded-lg bg-[#F8FAFC]" />
              <div className="space-y-3">
                <div className="h-10 w-full animate-pulse rounded bg-[#F2F4F7]" />
                <div className="h-10 w-full animate-pulse rounded bg-[#F2F4F7]" />
              </div>
            </div>
          ) : !guide ? (
            <div className="py-10 text-center">
              <p className="text-[15px] text-[#475467]">
                No {currentLangLabel} study guide cached for this topic yet.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => fetchGuide(activeModule, language, false)}
                  className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
                >
                  Generate in {currentLangLabel}
                </button>
                <button
                  type="button"
                  onClick={handleLoadOfflineTemplate}
                  className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50"
                >
                  Load offline template
                </button>
              </div>
            </div>
          ) : tab === 'concept' ? (
            <div className="space-y-8">
              {/* Explain Like I'm Cramming toggle */}
              <div className="flex flex-col gap-3 rounded-lg bg-[#F8FAFC] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#101828]">Explain Like I’m Cramming</p>
                  <p className="text-xs text-[#667085]">
                    Switch to a 60-second high-yield summary formatted for final pre-exam recall.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cramMode}
                  onClick={() => setCramMode((prev) => !prev)}
                  className={`inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-2.5 self-start rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors sm:self-center whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                    cramMode
                      ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                      : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-slate-50'
                  }`}
                >
                  <span>{cramMode ? '60s cram: On' : '60s cram: Off'}</span>
                </button>
              </div>

              {cramMode ? (
                <div className="space-y-7">
                  <div className="rounded-lg bg-[#EFF6FF] p-5">
                    <p className="text-xs font-medium text-[#1E40AF]">
                      One-sentence thesis · ~60 sec read
                    </p>
                    <p className="mt-1.5 text-[16px] font-medium leading-relaxed text-[#101828]">
                      {guide.cramSheet.oneLiner}
                    </p>
                  </div>

                  <section>
                    <h2 className="text-base font-semibold text-[#101828]">Five rapid-fire facts</h2>
                    <ol className="mt-3 divide-y divide-[#EAECF0]">
                      {guide.cramSheet.rapidBullets.map((line, i) => (
                        <li key={i} className="flex items-baseline gap-3 py-3 text-[15px] leading-relaxed text-[#344054]">
                          <span className="font-mono text-xs font-medium text-[#1D4ED8] tabular-nums">
                            0{i + 1}.
                          </span>
                          <span>{line}</span>
                        </li>
                      ))}
                    </ol>
                  </section>

                  <section>
                    <h2 className="text-base font-semibold text-[#101828]">Must-memorize lines</h2>
                    <div className="mt-3 divide-y divide-[#EAECF0] rounded-lg bg-[#F8FAFC] px-5 py-1 font-mono text-[13.5px] text-[#101828]">
                      {guide.cramSheet.cheatsheetLines.map((line, i) => (
                        <p key={i} className="overflow-x-auto py-3 whitespace-pre-wrap">
                          {line}
                        </p>
                      ))}
                    </div>
                  </section>

                  <section>
                    <h2 className="text-base font-semibold text-[#101828]">Full-marks answer skeleton</h2>
                    <ol className="mt-3 grid gap-3 sm:grid-cols-2">
                      {guide.cramSheet.examSkeleton.map((step, i) => (
                        <li key={i} className="rounded-lg bg-[#F8FAFC] p-4 text-[13.5px] leading-relaxed text-[#344054]">
                          <span className="block font-mono text-xs font-medium text-[#667085]">
                            Step {i + 1}
                          </span>
                          <span className="mt-1 block text-[#101828]">{step}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                </div>
              ) : (
                <div className="space-y-8">
                  <section>
                    <h2 className="text-base font-semibold text-[#101828]">Core intuition</h2>
                    <p className="mt-2.5 max-w-[70ch] text-[15.5px] leading-[1.7] text-[#344054]">
                      {guide.intuition}
                    </p>
                    <ul className="mt-4 list-disc space-y-2.5 pl-5 marker:text-[#1D4ED8]">
                      {guide.keyTakeaways.map((item, i) => (
                        <li key={i} className="text-[14.5px] leading-relaxed text-[#344054]">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section className="rounded-lg bg-[#F8FAFC] p-5 sm:p-6">
                    <p className="text-xs font-medium text-[#667085]">Real-world analogy</p>
                    <h2 className="mt-1 text-base font-semibold text-[#101828]">{guide.analogy.title}</h2>
                    <p className="mt-2 max-w-[68ch] text-[15px] leading-relaxed text-[#344054]">
                      {guide.analogy.body}
                    </p>
                  </section>

                  <section>
                    <h2 className="text-base font-semibold text-[#101828]">Key formulas &amp; rules</h2>
                    <dl className="mt-3 divide-y divide-[#EAECF0] border-y border-[#EAECF0]">
                      {guide.formulas.map((f, i) => (
                        <div key={i} className="py-4">
                          <dt className="text-xs font-medium text-[#667085]">{f.label}</dt>
                          <dd className="mt-1.5 overflow-x-auto font-mono text-[14px] font-medium text-[#101828]">
                            {f.expression}
                          </dd>
                          {f.note && (
                            <dd className="mt-1.5 text-[13.5px] leading-relaxed text-[#475467]">{f.note}</dd>
                          )}
                        </div>
                      ))}
                    </dl>
                  </section>

                  <section>
                    <h2 className="text-base font-semibold text-[#101828]">Common exam traps</h2>
                    <ul className="mt-3 divide-y divide-[#EAECF0]">
                      {guide.examTraps.map((trap, i) => (
                        <li key={i} className="flex items-start gap-3 py-3 text-[14.5px] leading-relaxed text-[#344054]">
                          <AlertTriangle className="mt-1 h-4 w-4 shrink-0 text-[#B45309]" />
                          <span>{trap}</span>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section className="border-t border-[#EAECF0] pt-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-semibold text-[#101828]">Free study resources</h2>
                        <p className="text-xs text-[#667085]">
                          Curated Indian academic &amp; textbook lookup queries (opens in search—no broken deep links).
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={resourcesLoading}
                        onClick={handleRefreshResources}
                        className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1 text-xs font-medium text-[#344054] hover:border-[#1D4ED8] hover:text-[#1D4ED8] disabled:opacity-60 whitespace-nowrap"
                      >
                        <RefreshCw className={`h-3 w-3 ${resourcesLoading ? 'animate-spin' : ''}`} />
                        Refresh suggestions
                      </button>
                    </div>
                    {resourcesError && (
                      <p role="alert" className="mt-2 text-xs text-[#B91C1C]">
                        {resourcesError}
                      </p>
                    )}
                    <ul className="mt-3 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
                      {curatedResources.map((r, i) => (
                        <li key={i} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#667085]">
                              {r.kind} · {r.provider}
                            </p>
                            <p className="text-sm font-medium text-[#101828]">{r.title}</p>
                            <p className="mt-0.5 text-xs text-[#475467]">{r.focusHint}</p>
                          </div>
                          <a
                            href={`https://www.google.com/search?q=${encodeURIComponent(r.searchQuery)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 self-start rounded-lg border border-[#D0D5DD] bg-white px-3 py-1 text-xs font-medium text-[#1D4ED8] hover:border-[#1D4ED8] sm:self-center whitespace-nowrap"
                          >
                            Look up
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              )}

              <div className="flex flex-col gap-3 border-t border-[#EAECF0] pt-6 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-[#475467]">
                  Ready to lock this in? Missed answers automatically save to your Mistake Notebook.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('quiz')}
                  className="inline-flex min-h-[42px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap"
                >
                  Start recall quiz
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <RecallQuiz
              key={`${activeModule.id}-${language}-${quizKey}`}
              questions={guide.quiz}
              previousBest={activeModule.masteryScore}
              isRegenerating={isLoading}
              onComplete={(score, misses) => onRecordQuizScore(activeModule.id, score, misses)}
              onRegenerateQuiz={() => fetchGuide(activeModule, language, true)}
              onNextModule={
                nextPriorityModule
                  ? () => {
                      handleSwitchModule(nextPriorityModule.id);
                      setTab('concept');
                    }
                  : undefined
              }
            />
          )}
        </div>

        {/* Clean footer with transparent source note and prev/next navigation */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAECF0] px-6 py-4 text-xs text-[#667085] sm:px-8">
          <span>
            {guide
              ? `${
                  guide.source === 'gemini'
                    ? 'Generated with Gemini'
                    : guide.source === 'offline'
                      ? 'Offline study template'
                      : 'Curated sample study guide'
                } · ${currentLangLabel}`
              : 'Not generated yet'}
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              disabled={!prevModule}
              onClick={() => prevModule && handleSwitchModule(prevModule.id)}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 font-medium text-[#344054] hover:text-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={!nextModule}
              onClick={() => nextModule && handleSwitchModule(nextModule.id)}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 font-medium text-[#344054] hover:text-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
            >
              Next
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </footer>
      </article>
    </div>
  );
}
