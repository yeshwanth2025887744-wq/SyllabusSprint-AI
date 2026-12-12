import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  DEMO_DAY_PRESET_TOPICS,
  DIFFICULTY_WEIGHT,
  OFFLINE_IDEA_STRESS_TEST,
  OFFLINE_PLAIN_ENGLISH,
  SAMPLE_DRAFT_TEXT,
  SAMPLE_JARGON_SLIDES,
  SAMPLE_MERGE_SOURCES,
  SAMPLE_RAW_IDEA,
  SAMPLE_RUBRIC_TEXT,
  auditRubricOffline,
  buildReverseTimeline,
  downloadTextFile,
  mergeNotesOffline,
  topicsFromSprint,
  type BackPlanTopicInput,
  type IdeaStressTestResult,
  type MergedNoteResult,
  type PlainEnglishResult,
  type RubricAuditResult,
} from '../../data/rapidToolsData';
import type { CourseSprint, Difficulty } from '../../types';
import { ApiClientError, runStudentToolWithGemini } from '../../utils/api';
import { formatShortDate } from '../../utils/scheduler';

function ScoreBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  return (
    <svg
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      className="h-1.5 w-full overflow-hidden rounded-full bg-[#EAECF0]"
      aria-hidden="true"
    >
      <rect x={0} y={0} width={pct} height={6} rx={3} fill={color} />
    </svg>
  );
}

/* ================================================================== */
/* 6. Syllabus-to-Timeline Back-Planner                               */
/* ================================================================== */

interface BackPlanCoaching {
  pacingHeadline: string;
  dailyTips: string[];
  riskWarning: string;
}

export function TimelineBackPlannerView({ sprint }: { sprint: CourseSprint }) {
  const [goalTitle, setGoalTitle] = useState(`${sprint.courseCode} — ${sprint.courseTitle}`);
  const [deadlineDate, setDeadlineDate] = useState(sprint.examDate);
  const [dailyHours, setDailyHours] = useState(sprint.dailyHours || 3);
  const [bufferDays, setBufferDays] = useState(2);
  const [topics, setTopics] = useState<BackPlanTopicInput[]>(() => topicsFromSprint(sprint));
  const [newTitle, setNewTitle] = useState('');
  const [newHours, setNewHours] = useState(2);
  const [newDiff, setNewDiff] = useState<Difficulty>('Medium');
  const [copied, setCopied] = useState(false);
  const [coaching, setCoaching] = useState<BackPlanCoaching | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const plan = useMemo(
    () =>
      buildReverseTimeline({
        deadlineDate,
        dailyHours,
        bufferDays,
        topics,
      }),
    [deadlineDate, dailyHours, bufferDays, topics],
  );

  const loadCoursePreset = () => {
    setGoalTitle(`${sprint.courseCode} — ${sprint.courseTitle}`);
    setDeadlineDate(sprint.examDate);
    setDailyHours(sprint.dailyHours || 3);
    setBufferDays(2);
    setTopics(topicsFromSprint(sprint));
    setCoaching(null);
    setErrorMsg(null);
  };

  const loadDemoDayPreset = () => {
    setGoalTitle('Hackathon Demo Day Submission');
    setDeadlineDate('2026-12-20');
    setDailyHours(2.5);
    setBufferDays(2);
    setTopics(DEMO_DAY_PRESET_TOPICS);
    setCoaching(null);
    setErrorMsg(null);
  };

  const handleAddTopic = () => {
    const clean = newTitle.trim();
    if (!clean) return;
    setTopics((prev) => [
      ...prev,
      { id: `bp-${Date.now()}`, title: clean, baseHours: Math.max(0.5, newHours), difficulty: newDiff },
    ]);
    setNewTitle('');
    setNewHours(2);
    setNewDiff('Medium');
  };

  const handleCopyTimeline = async () => {
    const lines = [
      `# Back-Plan: ${goalTitle} (Deadline: ${deadlineDate})`,
      `Daily limit: ${dailyHours}h · Protected buffer: ${plan.bufferDays}d · Difficulty-weighted workload: ${plan.totalWeightedHours}h`,
      '',
      ...plan.days.map((d) => {
        const tag = d.isBuffer ? 'Revision Buffer' : `${d.allocatedHours}h / ${d.capacityHours}h`;
        const items =
          d.blocks.length === 0
            ? '  - Open slack day'
            : d.blocks.map((b) => `  - ${b.title} (${b.hours}h)`).join('\n');
        return `- **D-${d.daysBeforeDeadline} (${formatShortDate(d.date)})** — ${tag}\n${items}`;
      }),
      `- **D-0 (${formatShortDate(deadlineDate)})** — Deadline / Exam Day`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleGetCoaching = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<BackPlanCoaching>('timeline-backplan', {
        goalTitle,
        deadlineDate,
        dailyHours,
        bufferDays: plan.bufferDays,
        overflowHours: plan.overflowHours,
        topicsSummary: topics.map((t) => `${t.title} (${t.baseHours}h, ${t.difficulty})`).join('; '),
      });
      setCoaching(res.data);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to fetch Gemini pacing tips right now—your reverse calendar below is already calculated live.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Syllabus-to-Timeline Back-Planner
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Works backward from your exact exam or submission deadline, weights hours by difficulty (Easy ×0.75, Medium ×1.0, Hard ×1.35), and protects final revision buffer days.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={loadCoursePreset}
              className="min-h-[34px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              Load {sprint.courseCode}
            </button>
            <button
              type="button"
              onClick={loadDemoDayPreset}
              className="min-h-[34px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              Demo Day (20 Dec)
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="bp-goal" className="mb-1 block text-xs font-medium text-[#344054]">
              Exam or milestone
            </label>
            <input
              id="bp-goal"
              type="text"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828]"
            />
          </div>
          <div>
            <label htmlFor="bp-date" className="mb-1 block text-xs font-medium text-[#344054]">
              Exact deadline
            </label>
            <input
              id="bp-date"
              type="date"
              value={deadlineDate}
              onChange={(e) => setDeadlineDate(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828] tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="bp-hours" className="mb-1 block text-xs font-medium text-[#344054] tabular-nums">
              Daily study cap: {dailyHours}h
            </label>
            <input
              id="bp-hours"
              type="range"
              min={1}
              max={10}
              step={0.5}
              value={dailyHours}
              onChange={(e) => setDailyHours(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#1D4ED8]"
            />
          </div>
          <div>
            <label htmlFor="bp-buffer" className="mb-1 block text-xs font-medium text-[#344054] tabular-nums">
              Revision buffer: {bufferDays} {bufferDays === 1 ? 'day' : 'days'}
            </label>
            <input
              id="bp-buffer"
              type="range"
              min={0}
              max={5}
              step={1}
              value={bufferDays}
              onChange={(e) => setBufferDays(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#1D4ED8]"
            />
          </div>
        </div>

        {/* Summary hairline strip */}
        <div className="grid grid-cols-2 divide-y divide-[#E4E7EC] rounded-lg border border-[#E4E7EC] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Latest start date</p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-[#1D4ED8] tabular-nums">
              {formatShortDate(plan.firstStartDate)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Weighted effort</p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-[#101828] tabular-nums">
              {plan.totalWeightedHours}h / {plan.totalStudyCapacity}h
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Protected buffer</p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-[#047857] tabular-nums">
              {plan.bufferDays}d locked
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Capacity status</p>
            <p
              className={`mt-0.5 font-mono text-lg font-semibold tabular-nums ${
                plan.overflowHours > 0 ? 'text-[#B91C1C]' : 'text-[#047857]'
              }`}
            >
              {plan.overflowHours > 0 ? `+${plan.overflowHours}h over` : 'Fits cleanly'}
            </p>
          </div>
        </div>

        {plan.overflowHours > 0 && (
          <p className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
            At {dailyHours}h/day with {plan.bufferDays} buffer day{plan.bufferDays === 1 ? '' : 's'},{' '}
            <strong className="font-semibold tabular-nums">{plan.overflowHours}h</strong> spills past today. Raise daily hours to{' '}
            <strong className="font-semibold tabular-nums">{plan.recommendedDailyHours}h/day</strong>, trim a topic, or shrink the buffer.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleGetCoaching}
            disabled={loading}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Get Gemini pacing note
          </button>
          <button
            type="button"
            onClick={handleCopyTimeline}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied Markdown' : 'Copy calendar'}
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {coaching && (
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-4 space-y-2 text-xs">
            <p className="font-semibold text-[#101828]">{coaching.pacingHeadline}</p>
            <ul className="space-y-1 text-[#344054]">
              {coaching.dailyTips.map((tip) => (
                <li key={tip}>• {tip}</li>
              ))}
            </ul>
            <p className="text-[#92400E]">Watch out: {coaching.riskWarning}</p>
          </div>
        )}
      </div>

      {/* Editable topics + reverse day list */}
      <div className="grid gap-5 lg:grid-cols-[1fr_1.35fr]">
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-[#101828]">Topics to fit ({topics.length})</h3>
            <span className="text-[11px] text-[#667085]">Weighted by difficulty</span>
          </div>

          <ul className="divide-y divide-[#E4E7EC] border-y border-[#E4E7EC]">
            {topics.map((t) => {
              const weighted = Math.max(0.5, Math.round(t.baseHours * DIFFICULTY_WEIGHT[t.difficulty] * 2) / 2);
              return (
                <li key={t.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#101828]">{t.title}</p>
                    <p className="text-[11px] text-[#667085] tabular-nums">
                      {t.difficulty} · {t.baseHours}h base → {weighted}h planned
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTopics((prev) => prev.filter((item) => item.id !== t.id))}
                    aria-label={`Remove ${t.title}`}
                    className="shrink-0 cursor-pointer rounded p-1 text-[#667085] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="space-y-2 pt-1">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Add topic or deliverable…"
              aria-label="New topic title"
              className="min-h-[38px] w-full rounded-lg border border-[#D0D5DD] px-3 text-xs text-[#101828]"
            />
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0.5}
                max={12}
                step={0.5}
                value={newHours}
                onChange={(e) => setNewHours(Number(e.target.value))}
                aria-label="Base hours"
                className="min-h-[36px] w-20 rounded-lg border border-[#D0D5DD] px-2.5 font-mono text-xs tabular-nums"
              />
              <select
                value={newDiff}
                onChange={(e) => setNewDiff(e.target.value as Difficulty)}
                aria-label="Difficulty"
                className="min-h-[36px] flex-1 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs"
              >
                <option value="Easy">Easy (×0.75)</option>
                <option value="Medium">Medium (×1.0)</option>
                <option value="Hard">Hard (×1.35)</option>
              </select>
              <button
                type="button"
                onClick={handleAddTopic}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828] hover:bg-[#F9FAFB]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
          <div className="flex items-baseline justify-between border-b border-[#E4E7EC] pb-3">
            <h3 className="text-sm font-semibold text-[#101828]">Reverse-engineered calendar</h3>
            <span className="font-mono text-xs text-[#667085] tabular-nums">
              {plan.days.length}d until {formatShortDate(deadlineDate)}
            </span>
          </div>

          <ol className="divide-y divide-[#E4E7EC]">
            {plan.days.map((day) => (
              <li
                key={day.date}
                className={`py-3 ${day.isBuffer ? 'bg-[#F0FDF4]/60 -mx-5 px-5' : ''}`}
              >
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#101828] tabular-nums">
                    <span className="mr-2 font-mono text-[#1D4ED8]">D−{day.daysBeforeDeadline}</span>
                    {formatShortDate(day.date)}
                  </span>
                  <span className="font-mono text-[11px] text-[#667085] tabular-nums">
                    {day.isBuffer
                      ? 'Protected buffer'
                      : `${day.allocatedHours}h / ${day.capacityHours}h`}
                  </span>
                </div>
                {day.blocks.length === 0 ? (
                  <p className="mt-1 text-xs text-[#98A2B3]">Open slack day — start early for breathing room.</p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {day.blocks.map((block, i) => (
                      <li
                        key={`${block.topicId}-${i}`}
                        className="flex items-baseline justify-between gap-3 text-xs text-[#344054]"
                      >
                        <span className={block.kind === 'buffer' ? 'font-medium text-[#065F46]' : ''}>
                          {block.title}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[#667085] tabular-nums">
                          {block.hours}h
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            <li className="pt-3 flex items-baseline justify-between text-xs">
              <span className="font-semibold text-[#101828]">
                <span className="mr-2 font-mono text-[#047857]">D−0</span>
                {formatShortDate(deadlineDate)} · {goalTitle}
              </span>
              <span className="font-mono text-[11px] font-semibold text-[#047857]">Deadline</span>
            </li>
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/* 7. Assignment Rubric & Checklist Auditor                           */
/* ================================================================== */

export function RubricAuditorView() {
  const [rubric, setRubric] = useState(SAMPLE_RUBRIC_TEXT);
  const [draft, setDraft] = useState(SAMPLE_DRAFT_TEXT);
  const [result, setResult] = useState<RubricAuditResult>(() =>
    auditRubricOffline(SAMPLE_RUBRIC_TEXT, SAMPLE_DRAFT_TEXT),
  );
  const [source, setSource] = useState<'offline' | 'gemini'>('offline');
  const [doneFixes, setDoneFixes] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAuditLive = async () => {
    if (!rubric.trim() || !draft.trim()) {
      setErrorMsg('Paste both the grading rubric and your draft notes before auditing.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<RubricAuditResult>('rubric-audit', {
        rubric: rubric.trim(),
        draft: draft.trim(),
      });
      setResult(res.data);
      setSource('gemini');
      setDoneFixes({});
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to run live Gemini audit right now. Use Audit offline instantly.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAuditOffline = () => {
    if (!rubric.trim() || !draft.trim()) {
      setErrorMsg('Paste both the grading rubric and your draft notes before auditing.');
      return;
    }
    setErrorMsg(null);
    setResult(auditRubricOffline(rubric, draft));
    setSource('offline');
    setDoneFixes({});
  };

  const covered = result.criteria.filter((c) => c.status === 'Covered').length;
  const partial = result.criteria.filter((c) => c.status === 'Partial').length;
  const missing = result.criteria.filter((c) => c.status === 'Missing').length;
  const scoreColor =
    result.completenessScore >= 80 ? '#059669' : result.completenessScore >= 50 ? '#D97706' : '#DC2626';

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
            Assignment Rubric &amp; Checklist Auditor
          </h2>
          <p className="mt-1 text-sm text-[#475467]">
            Compare your lab report, assignment prompt, or grading rubric directly against your draft to catch missing sections and forgotten constraints before uploading.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="ra-rubric" className="mb-1 block text-xs font-medium text-[#344054]">
              Prompt / grading rubric (one criterion per line)
            </label>
            <textarea
              id="ra-rubric"
              rows={7}
              value={rubric}
              onChange={(e) => setRubric(e.target.value)}
              className="w-full rounded-lg border border-[#D0D5DD] bg-white p-3 text-xs leading-relaxed text-[#101828]"
            />
          </div>
          <div>
            <label htmlFor="ra-draft" className="mb-1 block text-xs font-medium text-[#344054]">
              Your draft outline or notes
            </label>
            <textarea
              id="ra-draft"
              rows={7}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full rounded-lg border border-[#D0D5DD] bg-white p-3 text-xs leading-relaxed text-[#101828]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleAuditLive}
            disabled={loading}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Audit with Gemini
          </button>
          <button
            type="button"
            onClick={handleAuditOffline}
            className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 text-sm font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            Audit offline instantly
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-5">
        <div className="space-y-2 border-b border-[#E4E7EC] pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-base font-semibold text-[#101828]">
              Completeness:{' '}
              <span className="font-mono tabular-nums">{result.completenessScore}%</span>
            </p>
            <span className="font-mono text-xs text-[#475467] tabular-nums">
              {covered} covered · {partial} partial · {missing} missing ·{' '}
              {source === 'gemini' ? 'Live Gemini' : 'Instant offline'}
            </span>
          </div>
          <ScoreBar value={result.completenessScore} max={100} color={scoreColor} />
          <p className="text-sm text-[#475467]">{result.verdict}</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4E7EC] text-[#667085]">
              <tr>
                <th className="py-2 pr-3 font-semibold">Criterion</th>
                <th className="py-2 pr-3 font-semibold">Weight</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 font-semibold">Evidence &amp; next edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC]">
              {result.criteria.map((c) => {
                const statusColor =
                  c.status === 'Covered'
                    ? 'text-[#047857]'
                    : c.status === 'Partial'
                      ? 'text-[#B45309]'
                      : 'text-[#B91C1C]';
                return (
                  <tr key={c.criterion} className="align-top">
                    <td className="py-3 pr-3 font-medium text-[#101828]">{c.criterion}</td>
                    <td className="py-3 pr-3 whitespace-nowrap font-mono text-[#667085]">{c.weight}</td>
                    <td className={`py-3 pr-3 whitespace-nowrap font-semibold ${statusColor}`}>
                      {c.status}
                    </td>
                    <td className="py-3 text-[#475467] space-y-1">
                      <p>{c.evidence}</p>
                      {c.status !== 'Covered' && (
                        <p className="font-medium text-[#101828]">Fix: {c.fixAction}</p>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="grid gap-6 border-t border-[#E4E7EC] pt-4 md:grid-cols-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#B45309]">
              Overlooked constraints &amp; thin spots
            </h3>
            <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#344054]">
              {[...result.overlookedConstraints, ...result.weakExplanations].map((item) => (
                <li key={item}>• {item}</li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Pre-submission fix checklist
            </h3>
            <ul className="mt-2 space-y-2">
              {result.preSubmissionChecklist.map((item, i) => (
                <li key={item}>
                  <label className="flex cursor-pointer items-start gap-2 text-xs text-[#344054]">
                    <input
                      type="checkbox"
                      checked={!!doneFixes[i]}
                      onChange={() => setDoneFixes((prev) => ({ ...prev, [i]: !prev[i] }))}
                      className="mt-0.5 h-3.5 w-3.5 accent-[#1D4ED8]"
                    />
                    <span className={doneFixes[i] ? 'text-[#98A2B3] line-through' : ''}>{item}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/* 8. Multi-Source Note Merger                                        */
/* ================================================================== */

export function MultiSourceNoteMergerView() {
  const [topic, setTopic] = useState(SAMPLE_MERGE_SOURCES.topic);
  const [nameA, setNameA] = useState(SAMPLE_MERGE_SOURCES.sourceAName);
  const [textA, setTextA] = useState(SAMPLE_MERGE_SOURCES.sourceAText);
  const [nameB, setNameB] = useState(SAMPLE_MERGE_SOURCES.sourceBName);
  const [textB, setTextB] = useState(SAMPLE_MERGE_SOURCES.sourceBText);
  const [nameC, setNameC] = useState(SAMPLE_MERGE_SOURCES.sourceCName);
  const [textC, setTextC] = useState(SAMPLE_MERGE_SOURCES.sourceCText);

  const [merged, setMerged] = useState<MergedNoteResult>(() =>
    mergeNotesOffline(SAMPLE_MERGE_SOURCES.topic, [
      { name: SAMPLE_MERGE_SOURCES.sourceAName, text: SAMPLE_MERGE_SOURCES.sourceAText },
      { name: SAMPLE_MERGE_SOURCES.sourceBName, text: SAMPLE_MERGE_SOURCES.sourceBText },
      { name: SAMPLE_MERGE_SOURCES.sourceCName, text: SAMPLE_MERGE_SOURCES.sourceCText },
    ]),
  );
  const [source, setSource] = useState<'offline' | 'gemini'>('offline');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeSources = () =>
    [
      { name: nameA.trim() || 'Source 1', text: textA.trim() },
      { name: nameB.trim() || 'Source 2', text: textB.trim() },
      { name: nameC.trim() || 'Source 3', text: textC.trim() },
    ].filter((s) => s.text.length > 0);

  const handleMergeLive = async () => {
    const list = activeSources();
    if (list.length < 2) {
      setErrorMsg('Paste notes into at least two sources to merge and check contradictions.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<MergedNoteResult>('note-merger', {
        topic: topic.trim() || 'Unified Study Notes',
        sources: list,
      });
      setMerged(res.data);
      setSource('gemini');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to run live Gemini merge right now. Click Merge offline instantly.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleMergeOffline = () => {
    const list = activeSources();
    if (list.length < 2) {
      setErrorMsg('Paste notes into at least two sources to merge and check contradictions.');
      return;
    }
    setErrorMsg(null);
    setMerged(mergeNotesOffline(topic, list));
    setSource('offline');
  };

  const toMarkdown = () =>
    [
      `# ${merged.topic} — Unified Study Guide`,
      merged.cleanSummary,
      '',
      '## Deduplicated Points',
      ...merged.unifiedPoints.map((u) => `- ${u.point} _(${u.sources.join(', ')})_`),
      ...(merged.contradictions.length > 0
        ? [
            '',
            '## Contradictions to Verify',
            ...merged.contradictions.map(
              (c) => `- **${c.sourceA}:** ${c.claimA} vs. **${c.sourceB}:** ${c.claimB} — ${c.resolutionNote}`,
            ),
          ]
        : []),
    ].join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(toMarkdown());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
            Multi-Source Note Merger
          </h2>
          <p className="mt-1 text-sm text-[#475467]">
            Combine class notes, slide decks, and textbook summaries into one clean guide—eliminating duplicates, flagging contradictions, and crediting extra details by source.
          </p>
        </div>

        <div>
          <label htmlFor="nm-topic" className="mb-1 block text-xs font-medium text-[#344054]">
            Topic title
          </label>
          <input
            id="nm-topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 text-sm text-[#101828]"
          />
        </div>

        <div className="grid gap-3 lg:grid-cols-3">
          {[
            { id: 'a', name: nameA, setName: setNameA, text: textA, setText: setTextA },
            { id: 'b', name: nameB, setName: setNameB, text: textB, setText: setTextB },
            { id: 'c', name: nameC, setName: setNameC, text: textC, setText: setTextC },
          ].map((slot, idx) => (
            <div key={slot.id} className="space-y-1.5">
              <input
                type="text"
                value={slot.name}
                onChange={(e) => slot.setName(e.target.value)}
                aria-label={`Source ${idx + 1} label`}
                className="min-h-[34px] w-full rounded-md border border-[#D0D5DD] bg-[#F9FAFB] px-2.5 text-xs font-semibold text-[#344054]"
              />
              <textarea
                rows={6}
                value={slot.text}
                onChange={(e) => slot.setText(e.target.value)}
                placeholder={idx === 2 ? 'Optional third source…' : 'Paste notes from this source…'}
                aria-label={`${slot.name} notes`}
                className="w-full rounded-lg border border-[#D0D5DD] bg-white p-2.5 text-xs leading-relaxed text-[#101828]"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleMergeLive}
            disabled={loading}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Merge with Gemini
          </button>
          <button
            type="button"
            onClick={handleMergeOffline}
            className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 text-sm font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            Merge offline instantly
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E7EC] pb-4">
          <div>
            <h3 className="text-base font-semibold text-[#101828]">{merged.topic}</h3>
            <p className="mt-0.5 text-xs text-[#475467]">
              {merged.cleanSummary} · {source === 'gemini' ? 'Live Gemini' : 'Instant offline'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy guide'}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `${merged.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-merged.md`,
                  toMarkdown(),
                )
              }
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              <Download className="h-3.5 w-3.5" />
              .md
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-[#E4E7EC] rounded-lg border border-[#E4E7EC]">
          <div className="px-4 py-2.5">
            <p className="text-xs text-[#667085]">Unified points</p>
            <p className="font-mono text-lg font-semibold text-[#101828] tabular-nums">
              {merged.unifiedPoints.length}
            </p>
          </div>
          <div className="px-4 py-2.5">
            <p className="text-xs text-[#667085]">Duplicates cut</p>
            <p className="font-mono text-lg font-semibold text-[#047857] tabular-nums">
              {merged.duplicatesRemoved}
            </p>
          </div>
          <div className="px-4 py-2.5">
            <p className="text-xs text-[#667085]">Contradictions</p>
            <p
              className={`font-mono text-lg font-semibold tabular-nums ${
                merged.contradictions.length > 0 ? 'text-[#B91C1C]' : 'text-[#047857]'
              }`}
            >
              {merged.contradictions.length}
            </p>
          </div>
        </div>

        {merged.contradictions.length > 0 && (
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#B91C1C]">
              Contradictions flagged across sources
            </h4>
            {merged.contradictions.map((c, i) => (
              <div key={`${c.sourceA}-${i}`} className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/60 p-4 space-y-2 text-xs">
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <p className="font-semibold text-[#991B1B]">{c.sourceA}</p>
                    <p className="mt-0.5 text-[#344054]">{c.claimA}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#991B1B]">{c.sourceB}</p>
                    <p className="mt-0.5 text-[#344054]">{c.claimB}</p>
                  </div>
                </div>
                <p className="border-t border-[#FECACA] pt-2 text-[#7F1D1D]">
                  <strong className="font-semibold">Check: </strong>
                  {c.resolutionNote}
                </p>
              </div>
            ))}
          </div>
        )}

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
            Unified study guide
          </h4>
          <ul className="mt-2 divide-y divide-[#E4E7EC] border-t border-[#E4E7EC]">
            {merged.unifiedPoints.map((u, i) => (
              <li key={`${i}-${u.point.slice(0, 20)}`} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <span className="text-sm text-[#101828]">{u.point}</span>
                <span className="shrink-0 font-mono text-[11px] text-[#667085]">
                  {u.sources.join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/* 9. Plain-English Presentation Refiner                              */
/* ================================================================== */

export function PlainEnglishRefinerView() {
  const [audience, setAudience] = useState('Hackathon Judges');
  const [bullets, setBullets] = useState(SAMPLE_JARGON_SLIDES);
  const [result, setResult] = useState<PlainEnglishResult>(OFFLINE_PLAIN_ENGLISH);
  const [source, setSource] = useState<'sample' | 'gemini'>('sample');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRefine = async () => {
    if (!bullets.trim()) {
      setErrorMsg('Paste at least one jargon-heavy slide bullet first.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<PlainEnglishResult>('plain-english-slides', {
        audience,
        bullets: bullets.trim(),
      });
      setResult(res.data);
      setSource('gemini');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reach Gemini right now. Inspect the preloaded before-and-after example below.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyScript = async () => {
    const script = result.rewrites.map((r, i) => `${i + 1}. ${r.spokenLine}\n   [${r.pacingCue}]`).join('\n\n');
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Plain-English Presentation Refiner
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Translate buzzword-heavy slide bullets into clear, natural spoken lines with pacing cues and likely professor or judge follow-up questions.
            </p>
          </div>
          <select
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            aria-label="Target audience"
            className="min-h-[38px] rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828]"
          >
            <option value="Hackathon Judges">Audience: Hackathon Judges</option>
            <option value="Viva / Professor">Audience: Viva / Professor</option>
            <option value="Peer Seminar">Audience: Peer Seminar</option>
          </select>
        </div>

        <textarea
          rows={5}
          value={bullets}
          onChange={(e) => setBullets(e.target.value)}
          aria-label="Slide bullets"
          className="w-full rounded-lg border border-[#D0D5DD] bg-white p-3 text-xs leading-relaxed text-[#101828]"
        />

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRefine}
            disabled={loading}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Rewrite into plain English
          </button>
          <button
            type="button"
            onClick={() => {
              setBullets(SAMPLE_JARGON_SLIDES);
              setResult(OFFLINE_PLAIN_ENGLISH);
              setSource('sample');
              setErrorMsg(null);
            }}
            className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            Reset sample
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] pb-3.5">
          <p className="text-xs text-[#475467] tabular-nums">
            <strong className="font-semibold text-[#101828]">{result.audience}</strong> · Est. delivery{' '}
            <span className="font-mono font-semibold text-[#1D4ED8]">{result.estimatedSeconds}s</span> ·{' '}
            {source === 'gemini' ? 'Live Gemini' : 'Sample rewrite'}
          </p>
          <button
            type="button"
            onClick={handleCopyScript}
            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied script' : 'Copy speaker script'}
          </button>
        </div>

        <div className="divide-y divide-[#E4E7EC]">
          {result.rewrites.map((row, i) => (
            <div key={`${i}-${row.spokenLine.slice(0, 16)}`} className="grid gap-4 py-4 md:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                  Slide bullet {i + 1}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#667085]">{row.originalBullet}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8]">
                  Say this out loud
                </p>
                <p className="mt-1 text-sm font-medium leading-relaxed text-[#101828]">
                  “{row.spokenLine}”
                </p>
                <p className="mt-1.5 font-mono text-[11px] text-[#475467]">Cue: {row.pacingCue}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="grid gap-6 border-t border-[#E4E7EC] pt-5 md:grid-cols-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Jargon trimmed
            </h3>
            <ul className="mt-2.5 space-y-2 text-xs">
              {result.jargonSwaps.map((swap) => (
                <li key={swap.jargon} className="text-[#344054]">
                  <span className="text-[#98A2B3] line-through">{swap.jargon}</span>
                  <span className="mx-1.5 text-[#667085]">→</span>
                  <span className="font-medium text-[#101828]">{swap.plain}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Likely audience questions
            </h3>
            <dl className="mt-2.5 space-y-3 text-xs">
              {result.likelyQuestions.map((qa) => (
                <div key={qa.question}>
                  <dt className="font-semibold text-[#101828]">{qa.question}</dt>
                  <dd className="mt-0.5 leading-relaxed text-[#475467]">{qa.crispAnswer}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/* 10. Hackathon & Capstone Idea Stress-Tester                        */
/* ================================================================== */

export function IdeaStressTesterView() {
  const [timeframe, setTimeframe] = useState('48 hours');
  const [teamSize, setTeamSize] = useState('3 students');
  const [idea, setIdea] = useState(SAMPLE_RAW_IDEA);
  const [report, setReport] = useState<IdeaStressTestResult>(OFFLINE_IDEA_STRESS_TEST);
  const [source, setSource] = useState<'sample' | 'gemini'>('sample');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleStressTest = async () => {
    if (!idea.trim()) {
      setErrorMsg('Describe your project idea, target user, and planned features first.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<IdeaStressTestResult>('idea-stress-test', {
        timeframe,
        teamSize,
        idea: idea.trim(),
      });
      setReport(res.data);
      setSource('gemini');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to run live Gemini stress-test right now. Review the sample critique below.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Hackathon &amp; Capstone Idea Stress-Tester
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Pressure-test a raw project concept on problem strength, feasibility, time-box realism, and live demo clarity—cutting fluff into one shippable pitch.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              aria-label="Build timeframe"
              className="min-h-[36px] rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#101828]"
            >
              <option value="24 hours">24 hours</option>
              <option value="48 hours">48 hours</option>
              <option value="1 week">1 week</option>
              <option value="1 semester">1 semester</option>
            </select>
            <select
              value={teamSize}
              onChange={(e) => setTeamSize(e.target.value)}
              aria-label="Team size"
              className="min-h-[36px] rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#101828]"
            >
              <option value="Solo">Solo</option>
              <option value="2 students">2 students</option>
              <option value="3 students">3 students</option>
              <option value="4 students">4 students</option>
            </select>
          </div>
        </div>

        <textarea
          rows={5}
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          aria-label="Raw project idea"
          className="w-full rounded-lg border border-[#D0D5DD] bg-white p-3 text-sm leading-relaxed text-[#101828]"
        />

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleStressTest}
            disabled={loading}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Stress-test my idea
          </button>
          <button
            type="button"
            onClick={() => {
              setIdea(SAMPLE_RAW_IDEA);
              setReport(OFFLINE_IDEA_STRESS_TEST);
              setSource('sample');
              setErrorMsg(null);
            }}
            className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            Load sample critique
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#E4E7EC] pb-4">
          <div>
            <h3 className="text-lg font-bold tracking-tight text-[#101828]">{report.projectName}</h3>
            <p className="mt-1 text-sm text-[#475467]">{report.verdict}</p>
          </div>
          <div className="text-right">
            <p className="font-mono text-2xl font-bold text-[#101828] tabular-nums">
              {report.totalScore}
              <span className="text-sm font-normal text-[#667085]"> / 100</span>
            </p>
            <p className="font-mono text-[11px] text-[#667085]">
              {source === 'gemini' ? 'Live Gemini' : 'Sample critique'}
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {report.dimensions.map((d) => {
            const pct = d.maxScore > 0 ? d.score / d.maxScore : 0;
            const fill = pct >= 0.76 ? '#059669' : pct >= 0.56 ? '#D97706' : '#DC2626';
            return (
              <div key={d.name} className="space-y-1.5 rounded-lg border border-[#E4E7EC] p-3.5">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-semibold text-[#101828]">{d.name}</span>
                  <span className="font-mono font-semibold text-[#344054] tabular-nums">
                    {d.score} / {d.maxScore}
                  </span>
                </div>
                <ScoreBar value={d.score} max={d.maxScore} color={fill} />
                <p className="text-xs leading-relaxed text-[#475467]">{d.note}</p>
              </div>
            );
          })}
        </div>

        <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
            Sharpened judge pitch
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-[#101828]">{report.sharpenedPitch}</p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#047857]">
              Keep &amp; ship for Demo Day
            </h4>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#344054]">
              {report.keepList.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#B91C1C]">
              Cut ruthlessly for now
            </h4>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#344054]">
              {report.cutList.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-[#B91C1C]">−</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid gap-6 border-t border-[#E4E7EC] pt-5 md:grid-cols-2">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              90-second live demo path
            </h4>
            <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#344054]">
              {report.demoClickPath.map((step) => (
                <li key={step} className="font-mono text-[11px] text-[#344054]">
                  {step}
                </li>
              ))}
            </ol>
          </div>
          <div className="space-y-3">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[#B45309]">
                Biggest risk &amp; mitigation
              </h4>
              <p className="mt-1.5 text-xs text-[#101828]">{report.topRisk}</p>
              <p className="mt-1 text-xs text-[#475467]">Fix: {report.mitigation}</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                Tough judge questions
              </h4>
              <ul className="mt-1.5 space-y-1 text-xs text-[#344054]">
                {report.judgeQuestions.map((q) => (
                  <li key={q}>• {q}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
