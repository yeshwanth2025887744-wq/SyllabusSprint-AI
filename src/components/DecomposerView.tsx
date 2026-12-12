import { useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, Loader2, Upload } from 'lucide-react';
import {
  SYLLABUS_PRESETS,
  buildOfflineSprintFromSyllabus,
  instantiatePresetSprint,
} from '../data/presets';
import type { CourseSprint, FocusMode, PresetDefinition } from '../types';
import { ApiClientError, decomposeSyllabusWithGemini, extractSyllabusFromFile } from '../utils/api';
import { addDays, formatFullDate, formatHours, getDaysUntil, toLocalDateString } from '../utils/scheduler';

interface DecomposerViewProps {
  onSprintCreated: (sprint: CourseSprint) => void;
}

const FOCUS_OPTIONS: Array<{ id: FocusMode; label: string; hint: string }> = [
  { id: 'balanced', label: 'Balanced', hint: 'Blends prerequisite unit order with exam priority.' },
  { id: 'exam', label: 'End-sem prep', hint: 'Front-loads high-weightage proofs and numericals.' },
  { id: 'backlog', label: 'Rapid backlog', hint: 'Targets high-yield scoring chapters first.' },
];

export function DecomposerView({ onSprintCreated }: DecomposerViewProps) {
  const defaultPreset = SYLLABUS_PRESETS[2]; // Linear Algebra & Calculus ready to pick alongside others
  const today = toLocalDateString();

  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(defaultPreset.id);
  const [courseTitle, setCourseTitle] = useState(defaultPreset.courseTitle);
  const [courseCode, setCourseCode] = useState(defaultPreset.courseCode);
  const [examDate, setExamDate] = useState(addDays(today, defaultPreset.defaultDaysOut));
  const [dailyHours, setDailyHours] = useState(defaultPreset.defaultDailyHours);
  const [focusMode, setFocusMode] = useState<FocusMode>('exam');
  const [rawSyllabus, setRawSyllabus] = useState(defaultPreset.rawSyllabus);

  const [isLoading, setIsLoading] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractNotice, setExtractNotice] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<{ message: string; code: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const matchedPreset = useMemo<PresetDefinition | null>(() => {
    if (!selectedPresetId) return null;
    const found = SYLLABUS_PRESETS.find((p) => p.id === selectedPresetId);
    if (!found) return null;
    return found.rawSyllabus.trim() === rawSyllabus.trim() ? found : null;
  }, [selectedPresetId, rawSyllabus]);

  const capacity = useMemo(() => {
    const days = Math.max(1, getDaysUntil(examDate, today));
    const totalHours = Math.round(days * dailyHours * 10) / 10;
    const revisionDays = days >= 11 ? 2 : days >= 3 ? 1 : 0;
    const revisionHours = Math.round(revisionDays * dailyHours * 0.85 * 2) / 2;
    const netStudyHours = Math.max(dailyHours, Math.round((totalHours - revisionHours) * 10) / 10);
    const lineCount = rawSyllabus
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 3).length;

    let paceTone: 'good' | 'tight' | 'intense' = 'good';
    let paceLabel = 'Comfortable buffer';
    let paceNote = `Includes ${revisionDays} dedicated revision day${revisionDays === 1 ? '' : 's'} right before your exam.`;

    if (days <= 3 || netStudyHours < 8) {
      paceTone = 'intense';
      paceLabel = 'High-intensity sprint';
      paceNote = 'Focus on priority 85+ modules and 60-second cram sheets first.';
    } else if (days <= 7 || netStudyHours < 16) {
      paceTone = 'tight';
      paceLabel = 'Tight revision window';
      paceNote = 'Steady daily execution fits one full pass plus focused recall.';
    }

    return { days, totalHours, revisionDays, revisionHours, netStudyHours, lineCount, paceTone, paceLabel, paceNote };
  }, [examDate, dailyHours, rawSyllabus, today]);

  const applyPreset = (preset: PresetDefinition) => {
    setSelectedPresetId(preset.id);
    setCourseTitle(preset.courseTitle);
    setCourseCode(preset.courseCode);
    setExamDate(addDays(today, preset.defaultDaysOut));
    setDailyHours(preset.defaultDailyHours);
    setRawSyllabus(preset.rawSyllabus);
    setExtractNotice(null);
    setErrorInfo(null);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorInfo(null);
    setExtractNotice(null);

    if (file.size > 8 * 1024 * 1024) {
      setErrorInfo({
        code: 'VALIDATION_ERROR',
        message: 'That file is larger than 8 MB. Choose a smaller photo or compressed PDF.',
      });
      return;
    }

    setIsExtracting(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const raw = String(reader.result ?? '');
          const commaIdx = raw.indexOf(',');
          resolve(commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw);
        };
        reader.onerror = () => reject(new Error('Could not read the selected file.'));
        reader.readAsDataURL(file);
      });

      const extracted = await extractSyllabusFromFile({
        mimeType: file.type || 'image/jpeg',
        dataBase64,
        fileName: file.name,
      });

      setSelectedPresetId(null);
      if (extracted.courseTitle) setCourseTitle(extracted.courseTitle);
      if (extracted.courseCode) setCourseCode(extracted.courseCode);
      setRawSyllabus(extracted.extractedText);
      setExtractNotice(
        `Extracted ${extracted.itemCount} topic line${extracted.itemCount === 1 ? '' : 's'} from ${file.name}. Review or fix any text below before generating your plan.`,
      );
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not extract text from that file. Try a clearer photo or paste your syllabus directly.';
      setErrorInfo({ code: 'VALIDATION_ERROR', message });
    } finally {
      setIsExtracting(false);
    }
  };

  const handleDecomposeLive = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorInfo(null);

    const trimmed = rawSyllabus.trim();
    if (trimmed.length < 15) {
      setErrorInfo({
        code: 'VALIDATION_ERROR',
        message: 'Paste at least a short list of units or topics (15+ characters), or select a preset above.',
      });
      return;
    }

    setIsLoading(true);
    try {
      const result = await decomposeSyllabusWithGemini({
        courseTitle: courseTitle.trim(),
        courseCode: courseCode.trim(),
        rawSyllabus: trimmed,
        examDate,
        dailyHours,
        daysRemaining: capacity.days,
        focusMode,
      });

      const sprintId = `sprint-ai-${Date.now().toString(36)}`;
      const newSprint: CourseSprint = {
        id: sprintId,
        courseTitle: result.courseTitle,
        courseCode: result.courseCode,
        examDate,
        dailyHours,
        focusMode,
        source: 'gemini',
        model: result.model,
        rawSyllabus: trimmed,
        createdAt: new Date().toISOString(),
        modules: result.modules.map((m, idx) => ({
          id: `${sprintId}-m${idx + 1}`,
          title: m.title,
          unit: m.unit,
          summary: m.summary,
          estimatedHours: m.estimatedHours,
          difficulty: m.difficulty,
          priority: m.priority,
          sessionType: m.sessionType,
          keyTerms: m.keyTerms,
          completed: false,
          masteryScore: null,
          quizAttempts: 0,
          lastQuizScore: null,
          minutesSpent: 0,
        })),
      };

      onSprintCreated(newSprint);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorInfo({ code: err.code, message: err.message });
      } else {
        setErrorInfo({
          code: 'UNKNOWN',
          message: 'Something went wrong while building your plan. Please retry or use the offline parser.',
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleUseInstantPreset = () => {
    if (!matchedPreset) return;
    const sprint = instantiatePresetSprint(matchedPreset, {
      courseTitle,
      courseCode,
      examDate,
      dailyHours,
      focusMode,
      withSeededProgress: false,
    });
    onSprintCreated(sprint);
  };

  const handleUseOfflineFallback = () => {
    const trimmed = rawSyllabus.trim();
    if (trimmed.length < 10) return;
    const sprint = buildOfflineSprintFromSyllabus({
      courseTitle,
      courseCode,
      rawSyllabus: trimmed,
      examDate,
      dailyHours,
      focusMode,
    });
    onSprintCreated(sprint);
  };

  const activeFocusHint = FOCUS_OPTIONS.find((f) => f.id === focusMode)?.hint ?? '';

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-balance-safe text-2xl font-bold tracking-tight text-[#101828] sm:text-3xl">
          Syllabus &amp; topic decomposer
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[#475467]">
          Paste raw university syllabus units, lecture notes headings, or lab sheets. Set your exam deadline and daily study hours to generate prioritized, time-boxed micro-modules.
        </p>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[1.4fr_0.85fr]">
        {/* Left: Primary input panel */}
        <form
          onSubmit={handleDecomposeLive}
          className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8"
        >
          <div>
            <span className="block text-[13px] font-medium text-[#344054]">
              Quick engineering presets
            </span>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {SYLLABUS_PRESETS.map((preset) => {
                const selected = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`min-h-[44px] cursor-pointer rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                      selected
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/70 text-[#101828]'
                        : 'border-[#E4E7EC] bg-white text-[#344054] hover:border-[#98A2B3] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <p className="truncate text-sm font-medium">
                      {preset.courseCode} · {preset.courseTitle}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[#667085]">{preset.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-6 grid gap-4 border-t border-[#EAECF0] pt-6 sm:grid-cols-[1fr_140px]">
            <div>
              <label htmlFor="course-title-input" className="block text-[13px] font-medium text-[#344054]">
                Course or exam title
              </label>
              <input
                id="course-title-input"
                type="text"
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="e.g., Linear Algebra & Calculus"
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              />
            </div>
            <div>
              <label htmlFor="course-code-input" className="block text-[13px] font-medium text-[#344054]">
                Course code
              </label>
              <input
                id="course-code-input"
                type="text"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="e.g., MA201"
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2 font-mono text-sm uppercase text-[#101828] placeholder:normal-case placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="exam-date-input" className="block text-[13px] font-medium text-[#344054]">
                Exam or deadline date
              </label>
              <input
                id="exam-date-input"
                type="date"
                min={today}
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2 font-mono text-sm text-[#101828] tabular-nums focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between">
                <label htmlFor="daily-hours-slider" className="text-[13px] font-medium text-[#344054]">
                  Daily available time
                </label>
                <span className="font-mono text-sm font-medium text-[#1D4ED8] tabular-nums">
                  {formatHours(dailyHours)} hrs/day
                </span>
              </div>
              <div className="mt-3.5">
                <input
                  id="daily-hours-slider"
                  type="range"
                  min="1"
                  max="10"
                  step="0.5"
                  value={dailyHours}
                  onChange={(e) => setDailyHours(Number(e.target.value))}
                  className="sprint-slider w-full"
                />
                <div className="mt-1.5 flex justify-between font-mono text-[11px] text-[#667085] tabular-nums">
                  <span>1h</span>
                  <span>3h</span>
                  <span>5h</span>
                  <span>7h</span>
                  <span>10h</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5">
            <span className="block text-[13px] font-medium text-[#344054]">Prioritization strategy</span>
            <div className="mt-1.5 inline-flex w-full rounded-lg bg-[#F2F4F7] p-1 sm:w-auto" role="group" aria-label="Prioritization strategy">
              {FOCUS_OPTIONS.map((opt) => {
                const active = focusMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFocusMode(opt.id)}
                    className={`min-h-[36px] flex-1 cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex-none ${
                      active ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-[#667085]">{activeFocusHint}</p>
          </div>

          <div className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="raw-syllabus-textarea" className="text-[13px] font-medium text-[#344054]">
                Raw syllabus text or chapter list
              </label>
              <div className="flex items-center gap-3 text-xs text-[#667085] tabular-nums">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleFileSelected}
                  className="hidden"
                  aria-label="Upload syllabus photo or PDF"
                />
                <button
                  type="button"
                  disabled={isExtracting || isLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs font-medium text-[#344054] transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8] disabled:opacity-55 whitespace-nowrap"
                >
                  {isExtracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {isExtracting ? 'Reading file…' : 'Photo / PDF to text'}
                </button>
                <span>{capacity.lineCount} lines</span>
                {rawSyllabus.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setRawSyllabus('');
                      setCourseTitle('');
                      setCourseCode('');
                      setSelectedPresetId(null);
                      setExtractNotice(null);
                      setErrorInfo(null);
                    }}
                    className="cursor-pointer font-medium text-[#475467] hover:text-[#101828]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            {extractNotice && (
              <p aria-live="polite" className="mt-2 text-xs font-medium text-[#047857]">
                {extractNotice}
              </p>
            )}
            <textarea
              id="raw-syllabus-textarea"
              rows={9}
              value={rawSyllabus}
              onChange={(e) => {
                setRawSyllabus(e.target.value);
                setErrorInfo(null);
              }}
              placeholder="Paste units, chapter bullets, or exam syllabus PDF text here..."
              className="mt-1.5 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
            />
          </div>

          {errorInfo && (
            <div
              role="alert"
              className="mt-5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Live Gemini generation unavailable</p>
                  <p className="mt-1 text-[13px] text-[#7F1D1D]">{errorInfo.message}</p>
                  {errorInfo.code !== 'VALIDATION_ERROR' && (
                    <div className="mt-3 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleDecomposeLive()}
                        className="min-h-[36px] cursor-pointer rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-red-50 whitespace-nowrap"
                      >
                        Retry with Gemini
                      </button>
                      <button
                        type="button"
                        onClick={handleUseOfflineFallback}
                        className="min-h-[36px] cursor-pointer rounded-md bg-[#101828] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D2939] whitespace-nowrap"
                      >
                        {matchedPreset ? 'Load curated sample plan' : 'Build offline draft plan'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-65 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Decomposing syllabus…
                </>
              ) : (
                <>
                  Generate study plan
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            {matchedPreset && !isLoading && (
              <button
                type="button"
                onClick={handleUseInstantPreset}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2.5 text-sm font-medium text-[#344054] transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                Load sample instantly
              </button>
            )}
          </div>

          {isLoading && (
            <div className="mt-6 space-y-3 border-t border-[#EAECF0] pt-6" aria-live="polite">
              <p className="text-xs font-medium text-[#475467]">
                Extracting micro-modules, estimating realistic hours, and ranking exam priority…
              </p>
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="flex items-center justify-between gap-4 py-1.5">
                  <div className="flex-1 space-y-1.5">
                    <div className="h-4 w-2/3 animate-pulse rounded bg-[#EAECF0]" />
                    <div className="h-3 w-1/2 animate-pulse rounded bg-[#F2F4F7]" />
                  </div>
                  <div className="h-4 w-14 animate-pulse rounded bg-[#EAECF0]" />
                </div>
              ))}
            </div>
          )}
        </form>

        {/* Right: Capacity & output summary */}
        <aside className="rounded-xl border border-[#E4E7EC] bg-white p-6">
          <h2 className="text-base font-semibold text-[#101828]">Sprint capacity check</h2>
          <p className="mt-1 text-[13px] text-[#667085] tabular-nums">
            Target date: {formatFullDate(examDate)}
          </p>

          <dl className="mt-5 divide-y divide-[#EAECF0] text-sm">
            <div className="flex items-baseline justify-between py-3">
              <dt className="text-[#475467]">Days remaining</dt>
              <dd className="font-mono font-medium text-[#101828] tabular-nums">
                {capacity.days} {capacity.days === 1 ? 'day' : 'days'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between py-3">
              <dt className="text-[#475467]">Total available time</dt>
              <dd className="font-mono font-medium text-[#101828] tabular-nums">
                {formatHours(capacity.totalHours)} hrs
              </dd>
            </div>
            <div className="flex items-baseline justify-between py-3">
              <dt className="text-[#475467]">Revision buffer reserved</dt>
              <dd className="font-mono font-medium text-[#101828] tabular-nums">
                {formatHours(capacity.revisionHours)} hrs
              </dd>
            </div>
            <div className="flex items-baseline justify-between py-3">
              <dt className="font-medium text-[#101828]">Net learning budget</dt>
              <dd className="font-mono text-base font-medium text-[#1D4ED8] tabular-nums">
                {formatHours(capacity.netStudyHours)} hrs
              </dd>
            </div>
          </dl>

          <div
            className={`mt-4 flex items-start gap-2.5 rounded-lg p-3.5 text-[13px] ${
              capacity.paceTone === 'good'
                ? 'bg-[#ECFDF3] text-[#065F46]'
                : capacity.paceTone === 'tight'
                  ? 'bg-[#FFFAEB] text-[#92400E]'
                  : 'bg-[#FEF2F2] text-[#991B1B]'
            }`}
          >
            {capacity.paceTone === 'good' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div>
              <p className="font-medium">{capacity.paceLabel}</p>
              <p className="mt-0.5 text-xs opacity-90">{capacity.paceNote}</p>
            </div>
          </div>

          <div className="mt-6 border-t border-[#EAECF0] pt-5">
            <h3 className="text-sm font-semibold text-[#101828]">What each plan includes</h3>
            <ol className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-[#475467]">
              <li>
                <span className="font-mono text-xs font-medium text-[#101828]">01.</span>{' '}
                6 to 12 bite-sized micro-modules (0.5–4.0 hrs each) sized for single sitting focus.
              </li>
              <li>
                <span className="font-mono text-xs font-medium text-[#101828]">02.</span>{' '}
                Difficulty tag (Easy, Medium, Hard) and priority score (40–99) weighted for your goal.
              </li>
              <li>
                <span className="font-mono text-xs font-medium text-[#101828]">03.</span>{' '}
                Concept breakdowns, 60-second cram sheets, and 5-question recall quizzes on demand.
              </li>
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
