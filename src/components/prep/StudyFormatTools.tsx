import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Check,
  CheckCircle2,
  Copy,
  Headphones,
  Loader2,
  LockOpen,
  Pause,
  Play,
  Square,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  OFFLINE_COMMUTE_BRIEF,
  OFFLINE_CONCEPT_GRAPH,
  OFFLINE_FORENSICS_RESULT,
  OFFLINE_PAPER_PRACTICE,
  OFFLINE_SLIDE_DIAGRAM,
  SAMPLE_FORENSICS_INPUT,
  SAMPLE_HANDOUT_TEXT,
  SAMPLE_SLIDE_NOTES,
  type CommuteBriefResult,
  type ConceptGraphResult,
  type ForensicsResult,
  type PaperPracticeResult,
  type SlideDiagramResult,
} from '../../data/suiteDemoData';
import type { CourseSprint, MistakeItem } from '../../types';
import { ApiClientError, runStudentToolWithGemini } from '../../utils/api';

/* ------------------------------------------------------------------ */
/* 1. MistakeForensics                                                */
/* ------------------------------------------------------------------ */

interface MistakeForensicsViewProps {
  sprint: CourseSprint;
  mistakes: MistakeItem[];
}

export function MistakeForensicsView({ sprint, mistakes }: MistakeForensicsViewProps) {
  const [text, setText] = useState(SAMPLE_FORENSICS_INPUT);
  const [result, setResult] = useState<ForensicsResult | null>(null);
  const [source, setSource] = useState<'gemini' | 'offline' | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [drillPicks, setDrillPicks] = useState<Record<number, number>>({});

  const pullFromNotebook = () => {
    if (mistakes.length === 0) return;
    const formatted = mistakes
      .slice(0, 6)
      .map(
        (m, i) =>
          `${i + 1}. [${m.moduleTitle}] Question: ${m.originalPrompt} | My answer: ${m.userAttempt} | Correct: ${m.correctSummary}`,
      )
      .join('\n');
    setText(formatted);
    setResult(null);
  };

  const handleLive = async () => {
    if (!text.trim()) {
      setErrorMsg('Paste at least one wrong quiz answer, derivation slip, or code bug first.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setDrillPicks({});
    try {
      const res = await runStudentToolWithGemini<ForensicsResult>('mistake-forensics', {
        courseTitle: sprint.courseTitle,
        topic: sprint.courseCode,
        text: text.trim(),
      });
      setResult(res.data);
      setSource('gemini');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to run live forensics right now. Try the offline demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOffline = () => {
    setErrorMsg(null);
    setDrillPicks({});
    setResult(OFFLINE_FORENSICS_RESULT);
    setSource('offline');
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              MistakeForensics — error-pattern debugger
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Paste wrong exam steps, quiz misses, or code bugs. Instead of re-reading whole chapters, uncover the repeating failure pattern and solve targeted fix-it drills.
            </p>
          </div>
          {mistakes.length > 0 && (
            <button
              type="button"
              onClick={pullFromNotebook}
              className="min-h-[38px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap"
            >
              Pull from Mistake Notebook ({mistakes.length})
            </button>
          )}
        </div>

        <label htmlFor="forensics-log" className="mt-5 block text-xs font-medium text-[#475467]">
          Wrong answers, calculation slips, or bug fixes
        </label>
        <textarea
          id="forensics-log"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
        />

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={handleLive}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Diagnose with Gemini
          </button>
          <button
            type="button"
            onClick={handleOffline}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2.5 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Load offline demo
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {result && (
        <div className="space-y-6">
          <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-5">
            <div>
              <p className="text-xs font-medium text-[#667085]">
                Root-cause diagnosis · {source === 'gemini' ? 'Gemini' : 'Sample report'}
              </p>
              <h3 className="mt-1 text-base font-semibold text-[#101828]">{result.headline}</h3>
            </div>

            <div className="divide-y divide-[#EAECF0] border-y border-[#EAECF0]">
              {result.patterns.map((p, i) => (
                <div key={i} className="py-4">
                  <p className="text-xs font-medium text-[#667085]">
                    <span className={/high/i.test(p.severity) ? 'font-semibold text-[#B91C1C]' : 'font-semibold text-[#B45309]'}>
                      {p.severity} impact
                    </span>{' '}
                    · {p.frequencyLabel}
                  </p>
                  <h4 className="mt-0.5 text-sm font-semibold text-[#101828]">{p.category}</h4>
                  <p className="mt-1 text-sm text-[#344054]">{p.rootCause}</p>
                  <p className="mt-1.5 text-[13px] text-[#1E3A8A]">
                    <span className="font-medium">Guardrail:</span> {p.guardrailRule}
                  </p>
                </div>
              ))}
            </div>

            <div>
              <h4 className="text-sm font-semibold text-[#101828]">Pre-submission checklist</h4>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-[#344054]">
                {result.preventionChecklist.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-5">
            <h3 className="text-base font-semibold text-[#101828]">Targeted fix-it drills</h3>
            <div className="space-y-6">
              {result.drills.map((d, idx) => {
                const picked = drillPicks[idx];
                const answered = picked !== undefined;
                return (
                  <div key={idx} className="border-t border-[#EAECF0] pt-5 first:border-t-0 first:pt-0">
                    <p className="text-xs font-medium text-[#1D4ED8]">
                      Drill {idx + 1} · {d.patternTag}
                    </p>
                    <p className="mt-1 text-[15px] font-medium text-[#101828]">{d.prompt}</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {d.options.map((opt, optIdx) => {
                        let cls = 'border-[#D0D5DD] bg-white text-[#344054] hover:border-[#1D4ED8]';
                        if (answered) {
                          if (optIdx === d.correctIndex) cls = 'border-[#047857] bg-[#ECFDF3] text-[#065F46] font-medium';
                          else if (optIdx === picked) cls = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => setDrillPicks((prev) => ({ ...prev, [idx]: optIdx }))}
                            className={`min-h-[42px] cursor-pointer rounded-lg border px-3.5 py-2 text-left text-sm transition-colors ${cls}`}
                          >
                            {String.fromCharCode(65 + optIdx)}. {opt}
                          </button>
                        );
                      })}
                    </div>
                    {answered && (
                      <p className="mt-2.5 flex items-start gap-2 text-[13px] text-[#344054]">
                        {picked === d.correctIndex ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                        ) : (
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                        )}
                        <span>{d.explanation}</span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. ConceptGraph Tutor                                              */
/* ------------------------------------------------------------------ */

export function ConceptGraphView({ sprint }: { sprint: CourseSprint }) {
  const [topic, setTopic] = useState('Eigenvalues & Eigenvectors');
  const [result, setResult] = useState<ConceptGraphResult>(OFFLINE_CONCEPT_GRAPH);
  const [source, setSource] = useState<'gemini' | 'offline'>('offline');
  const [activePrereqId, setActivePrereqId] = useState<string | null>(OFFLINE_CONCEPT_GRAPH.prerequisites[0]?.id ?? null);
  const [unlockedIds, setUnlockedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const presets = [
    'Eigenvalues & Eigenvectors',
    'Recursion & Backtracking',
    'Pointers & Memory Layout',
    ...sprint.modules.slice(0, 2).map((m) => m.title),
  ];

  const handleMapLive = async (overrideTopic?: string) => {
    const clean = (overrideTopic ?? topic).trim();
    if (!clean) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<ConceptGraphResult>('concept-graph', {
        courseTitle: sprint.courseTitle,
        topic: clean,
      });
      setResult(res.data);
      setSource('gemini');
      setActivePrereqId(res.data.prerequisites[0]?.id ?? null);
      setUnlockedIds([]);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to map concept graph right now. Viewing previous graph.',
      );
    } finally {
      setLoading(false);
    }
  };

  const activePrereq = result.prerequisites.find((p) => p.id === activePrereqId) ?? null;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          ConceptGraph Tutor — prerequisites &amp; “why am I learning this?”
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Enter any tough concept to trace the foundations you need first, see where it unlocks later semesters or internships, and click <span className="font-medium text-[#101828]">Unlock prerequisite</span> whenever you hit a wall.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setTopic(p)}
              className="min-h-[34px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 py-1 text-xs font-medium text-[#344054] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
            >
              {p}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g., Laplace Transforms, Semaphores, Dynamic Programming"
            aria-label="Target concept"
            className="min-h-[42px] flex-1 rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          />
          <button
            type="button"
            disabled={loading || !topic.trim()}
            onClick={() => handleMapLive()}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Map prerequisites
          </button>
          <button
            type="button"
            onClick={() => {
              setTopic(OFFLINE_CONCEPT_GRAPH.topic);
              setResult(OFFLINE_CONCEPT_GRAPH);
              setSource('offline');
              setActivePrereqId(OFFLINE_CONCEPT_GRAPH.prerequisites[0]?.id ?? null);
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Sample demo
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">
            {errorMsg}
          </p>
        )}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Layer 1: Prerequisites */}
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#667085]">1. Need first</p>
            {result.prerequisites.map((pre) => {
              const selected = pre.id === activePrereqId;
              const done = unlockedIds.includes(pre.id);
              return (
                <div
                  key={pre.id}
                  className={`rounded-lg border p-4 transition-colors ${
                    done
                      ? 'border-[#A7F3D0] bg-[#ECFDF3]/60'
                      : selected
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
                        : 'border-[#E4E7EC] bg-white'
                  }`}
                >
                  <p className="text-[11px] font-medium text-[#667085]">
                    {pre.level} prerequisite {done ? '· Unlocked' : ''}
                  </p>
                  <h3 className="mt-0.5 text-sm font-semibold text-[#101828]">{pre.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#475467]">{pre.whyNeeded}</p>
                  <button
                    type="button"
                    onClick={() => setActivePrereqId(pre.id)}
                    className="mt-2.5 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
                  >
                    <LockOpen className="h-3.5 w-3.5" />
                    Unlock prerequisite
                  </button>
                </div>
              );
            })}
          </div>

          {/* Layer 2: Target topic */}
          <div className="flex flex-col justify-center space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
              2. Target topic · {source === 'gemini' ? 'Gemini' : 'Sample'}
            </p>
            <div className="rounded-xl border-2 border-[#1D4ED8] bg-[#EFF6FF]/50 p-5">
              <h3 className="text-lg font-bold tracking-tight text-[#101828]">{result.topic}</h3>
              <p className="mt-3 text-xs font-semibold text-[#1E40AF]">Core mental model</p>
              <p className="mt-1 text-sm font-medium leading-relaxed text-[#101828]">{result.coreMentalModel}</p>
              <p className="mt-4 text-xs font-semibold text-[#475467]">Why am I learning this?</p>
              <p className="mt-1 text-[13.5px] leading-relaxed text-[#344054]">{result.whyItMatters}</p>
            </div>
          </div>

          {/* Layer 3: Downstream */}
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#047857]">3. Unlocks later</p>
            {result.downstream.map((ds, i) => (
              <div key={i} className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
                <p className="text-[11px] font-medium text-[#047857]">{ds.context}</p>
                <h3 className="mt-0.5 text-sm font-semibold text-[#101828]">{ds.name}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#475467]">{ds.connection}</p>
              </div>
            ))}
          </div>
        </div>

        {activePrereq && (
          <div className="rounded-xl border border-[#BFDBFE] bg-[#F8FAFF] p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#1D4ED8]">Prerequisite micro-lesson</p>
                <h4 className="mt-0.5 text-base font-semibold text-[#101828]">{activePrereq.name}</h4>
              </div>
              <button
                type="button"
                onClick={() =>
                  setUnlockedIds((prev) =>
                    prev.includes(activePrereq.id)
                      ? prev.filter((x) => x !== activePrereq.id)
                      : [...prev, activePrereq.id],
                  )
                }
                className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  unlockedIds.includes(activePrereq.id)
                    ? 'bg-[#047857] text-white'
                    : 'border border-[#1D4ED8] bg-white text-[#1D4ED8] hover:bg-[#EFF6FF]'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                {unlockedIds.includes(activePrereq.id) ? 'Unlocked' : 'Mark unlocked'}
              </button>
            </div>
            <p className="mt-3 text-xs font-medium text-[#475467]">
              Quick check: <span className="text-[#101828]">{activePrereq.quickDiagnosticQuestion}</span>
            </p>
            <p className="mt-2.5 max-w-3xl text-sm leading-relaxed text-[#344054]">{activePrereq.miniLesson}</p>
            <p className="mt-3 rounded-lg bg-white px-4 py-3 font-mono text-xs leading-relaxed text-[#101828] border border-[#E4E7EC]">
              Example: {activePrereq.workedExample}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. SlideToDiagram                                                  */
/* ------------------------------------------------------------------ */

export function SlideToDiagramView({ sprint }: { sprint: CourseSprint }) {
  const [title, setTitle] = useState('Virtual Memory & TLB Lookup');
  const [notes, setNotes] = useState(SAMPLE_SLIDE_NOTES);
  const [result, setResult] = useState<SlideDiagramResult | null>(OFFLINE_SLIDE_DIAGRAM);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleConvert = async () => {
    if (!notes.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<SlideDiagramResult>('slide-diagram', {
        title: title.trim() || sprint.courseTitle,
        notes: notes.trim(),
      });
      setResult(res.data);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to convert notes right now. Use the offline demo instead.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!result) return;
    const lines = [
      `# ${result.title}`,
      '',
      `> ${result.oneLineModel}`,
      '',
      '## Step-by-step flow',
      ...result.flowSteps.map(
        (s) => `${s.step}. **${s.title}** — ${s.detail}${s.branchNote ? ` _(${s.branchNote})_` : ''}`,
      ),
      '',
      `## ${result.comparison.heading}`,
      `| ${result.comparison.columns.join(' | ')} |`,
      `| ${result.comparison.columns.map(() => '---').join(' | ')} |`,
      ...result.comparison.rows.map((r) => `| ${r.join(' | ')} |`),
      '',
      `## ${result.beforeAfter.beforeTitle} vs. ${result.beforeAfter.afterTitle}`,
      ...result.beforeAfter.beforePoints.map((p) => `- Before: ${p}`),
      ...result.beforeAfter.afterPoints.map((p) => `- After: ${p}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked inside iframe
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          SlideToDiagram — visual flow &amp; mental model sheet
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Turn messy slide bullets or textbook paragraphs into a crisp flowchart, comparison table, and before-vs-after mental model you can copy straight into your revision notes.
        </p>

        <div className="mt-4 space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Diagram title"
            className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828]"
          />
          <textarea
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Paste messy bullet points or a paragraph from your slides…"
            className="w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828]"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading || !notes.trim()}
            onClick={handleConvert}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Convert to visuals
          </button>
          <button
            type="button"
            onClick={() => {
              setTitle('Virtual Memory & TLB Lookup');
              setNotes(SAMPLE_SLIDE_NOTES);
              setResult(OFFLINE_SLIDE_DIAGRAM);
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Load offline demo
          </button>
          {result && (
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475467] hover:text-[#101828]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied Markdown' : 'Copy Markdown'}
            </button>
          )}
        </div>

        {errorMsg && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">
            {errorMsg}
          </p>
        )}
      </section>

      {result && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-8">
          <div className="rounded-lg bg-[#EFF6FF] p-4">
            <h3 className="text-base font-bold text-[#101828]">{result.title}</h3>
            <p className="mt-1 text-sm text-[#1E3A8A]">{result.oneLineModel}</p>
          </div>

          {/* Vertical Flowchart */}
          <div>
            <h4 className="text-sm font-semibold text-[#101828]">Step-by-step flowchart</h4>
            <div className="mt-4 flex flex-col items-stretch gap-2">
              {result.flowSteps.map((s, idx) => (
                <div key={idx} className="flex flex-col items-center">
                  <div className="flex w-full flex-col gap-2 rounded-lg border border-[#D0D5DD] bg-[#F8FAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#1D4ED8] font-mono text-xs font-semibold text-white tabular-nums">
                        {s.step}
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#101828]">{s.title}</p>
                        <p className="mt-0.5 text-[13px] text-[#475467]">{s.detail}</p>
                      </div>
                    </div>
                    {s.branchNote && (
                      <p className="rounded-md bg-white px-2.5 py-1.5 text-xs font-medium text-[#1E40AF] border border-[#BFDBFE] sm:max-w-[240px]">
                        {s.branchNote}
                      </p>
                    )}
                  </div>
                  {idx < result.flowSteps.length - 1 && (
                    <ArrowDown className="my-1 h-4 w-4 text-[#98A2B3]" aria-hidden="true" />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Comparison table */}
          <div>
            <h4 className="text-sm font-semibold text-[#101828]">{result.comparison.heading}</h4>
            <div className="mt-3 overflow-x-auto rounded-lg border border-[#EAECF0]">
              <table className="w-full min-w-[460px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAECF0] bg-[#F8FAFC] text-xs font-medium text-[#475467]">
                    {result.comparison.columns.map((c, i) => (
                      <th key={i} className="px-4 py-2.5">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECF0]">
                  {result.comparison.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-4 py-2.5 text-[13.5px] ${cIdx === 0 ? 'font-medium text-[#101828]' : 'text-[#344054]'}`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Before vs After */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-5">
              <p className="text-xs font-semibold text-[#667085]">Before</p>
              <h4 className="mt-0.5 text-sm font-semibold text-[#101828]">{result.beforeAfter.beforeTitle}</h4>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13.5px] text-[#475467]">
                {result.beforeAfter.beforePoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF3]/55 p-5">
              <p className="text-xs font-semibold text-[#047857]">After</p>
              <h4 className="mt-0.5 text-sm font-semibold text-[#101828]">{result.beforeAfter.afterTitle}</h4>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13.5px] text-[#065F46]">
                {result.beforeAfter.afterPoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. CommuteStudy                                                    */
/* ------------------------------------------------------------------ */

interface CommuteStudyViewProps {
  sprint: CourseSprint;
  commuteMinutesSaved: number;
  onLogCommuteMinutes: (minutes: number) => void;
}

const SPEEDS = [0.9, 1, 1.2, 1.4] as const;

export function CommuteStudyView({
  sprint,
  commuteMinutesSaved,
  onLogCommuteMinutes,
}: CommuteStudyViewProps) {
  const [topic, setTopic] = useState(sprint.modules[0]?.title ?? 'Deadlocks & Banker’s Algorithm');
  const [minutes, setMinutes] = useState<10 | 15 | 30>(15);
  const [notes, setNotes] = useState('');
  const [brief, setBrief] = useState<CommuteBriefResult>(OFFLINE_COMMUTE_BRIEF);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [revealedCheckpoints, setRevealedCheckpoints] = useState<Record<number, boolean>>({});
  const [recapPicks, setRecapPicks] = useState<Record<number, number>>({});
  const [loggedDone, setLoggedDone] = useState(false);

  const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopSpeech = () => {
    if (hasTts) window.speechSynthesis.cancel();
    setSpeakingIdx(null);
    setPaused(false);
  };

  const playSegment = (idx: number) => {
    if (!hasTts) return;
    window.speechSynthesis.cancel();
    const seg = brief.segments[idx];
    if (!seg) return;
    const utter = new SpeechSynthesisUtterance(
      `${seg.heading}. ${seg.spokenScript} Quick check: ${seg.checkpointPrompt}`,
    );
    utter.rate = speed;
    utter.lang = 'en-IN';
    utter.onend = () => {
      setSpeakingIdx(null);
      setPaused(false);
    };
    utter.onerror = () => {
      setSpeakingIdx(null);
      setPaused(false);
    };
    setSpeakingIdx(idx);
    setPaused(false);
    window.speechSynthesis.speak(utter);
  };

  const togglePause = () => {
    if (!hasTts || speakingIdx === null) return;
    if (paused) {
      window.speechSynthesis.resume();
      setPaused(false);
    } else {
      window.speechSynthesis.pause();
      setPaused(true);
    }
  };

  const handleGenerate = async () => {
    if (!topic.trim()) return;
    stopSpeech();
    setLoading(true);
    setErrorMsg(null);
    try {
      const matched = sprint.modules.find((m) => m.title === topic);
      const res = await runStudentToolWithGemini<CommuteBriefResult>('commute-brief', {
        topic: topic.trim(),
        minutes,
        notes: notes.trim() || matched?.summary || '',
      });
      setBrief(res.data);
      setRevealedCheckpoints({});
      setRecapPicks({});
      setLoggedDone(false);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to generate audio script right now. Try the offline sample.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              CommuteStudy — spoken-first audio briefing
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Designed for bus, metro, and auto rides where staring at dense notes strains your eyes. Listen segment by segment, tap pause-checkpoints, and finish with a 3-question recap.
            </p>
          </div>
          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[#047857] tabular-nums">
            <Headphones className="h-4 w-4" />
            {commuteMinutesSaved} commute min reclaimed
          </p>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_180px]">
          <div>
            <label htmlFor="commute-topic" className="block text-xs font-medium text-[#475467]">
              Topic to listen to
            </label>
            <input
              id="commute-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              list="commute-module-options"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828]"
            />
            <datalist id="commute-module-options">
              {sprint.modules.map((m) => (
                <option key={m.id} value={m.title} />
              ))}
            </datalist>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#475467]">Ride length</span>
            <div className="mt-1 inline-flex w-full rounded-lg bg-[#F2F4F7] p-1">
              {([10, 15, 30] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMinutes(m)}
                  className={`min-h-[32px] flex-1 cursor-pointer rounded-md font-mono text-xs font-medium ${
                    minutes === m ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467]'
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>
        </div>

        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional lecture notes snippet to narrate…"
          className="mt-3 w-full rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828]"
        />

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading || !topic.trim()}
            onClick={handleGenerate}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Create audio briefing
          </button>
          <button
            type="button"
            onClick={() => {
              stopSpeech();
              setBrief(OFFLINE_COMMUTE_BRIEF);
              setRevealedCheckpoints({});
              setRecapPicks({});
              setLoggedDone(false);
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Load offline demo
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">
            {errorMsg}
          </p>
        )}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAECF0] pb-4">
          <div>
            <h3 className="text-base font-semibold text-[#101828]">{brief.title}</h3>
            <p className="text-xs text-[#667085] tabular-nums">
              {brief.segments.length} audio chapters · ~{brief.estimatedMinutes} min ride
            </p>
          </div>
          {hasTts ? (
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md bg-[#F2F4F7] p-0.5" role="group" aria-label="Playback speed">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`cursor-pointer rounded px-2 py-1 font-mono text-[11px] font-medium ${
                      speed === s ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#667085]'
                    }`}
                  >
                    {s}×
                  </button>
                ))}
              </div>
              {speakingIdx !== null && (
                <>
                  <button
                    type="button"
                    onClick={togglePause}
                    className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-[#D0D5DD] px-2.5 text-xs font-medium text-[#344054]"
                  >
                    {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                    {paused ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    type="button"
                    onClick={stopSpeech}
                    aria-label="Stop audio"
                    className="inline-flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] text-[#344054]"
                  >
                    <Square className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          ) : (
            <span className="text-xs text-[#667085]">Read-aloud unavailable in this browser — tap cards below to scan.</span>
          )}
        </div>

        <div className="space-y-4">
          {brief.segments.map((seg, idx) => {
            const playing = speakingIdx === idx;
            const revealed = Boolean(revealedCheckpoints[idx]);
            return (
              <div
                key={idx}
                className={`rounded-lg border p-5 ${playing ? 'border-[#1D4ED8] bg-[#EFF6FF]/40' : 'border-[#EAECF0] bg-white'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-[#101828]">{seg.heading}</h4>
                  {hasTts && (
                    <button
                      type="button"
                      onClick={() => (playing ? stopSpeech() : playSegment(idx))}
                      className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1 text-xs font-medium text-[#101828] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                    >
                      {playing ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      {playing ? 'Stop' : 'Listen'}
                    </button>
                  )}
                </div>
                <p className="mt-2.5 text-[15px] leading-relaxed text-[#344054]">{seg.spokenScript}</p>
                <div className="mt-3.5 rounded-lg bg-[#F8FAFC] p-3.5">
                  <p className="text-xs font-medium text-[#1E3A8A]">{seg.checkpointPrompt}</p>
                  {revealed ? (
                    <p className="mt-1.5 text-xs text-[#065F46] font-medium">{seg.checkpointAnswer}</p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRevealedCheckpoints((prev) => ({ ...prev, [idx]: true }))}
                      className="mt-2 cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      Tap to reveal checkpoint answer
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="border-t border-[#EAECF0] pt-6 space-y-4">
          <h4 className="text-sm font-semibold text-[#101828]">Post-commute 3-question recap</h4>
          {brief.recapQuiz.map((q, idx) => {
            const pick = recapPicks[idx];
            return (
              <div key={idx} className="rounded-lg border border-[#EAECF0] p-4">
                <p className="text-sm font-medium text-[#101828]">
                  {idx + 1}. {q.prompt}
                </p>
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {q.options.map((opt, oi) => {
                    let cls = 'border-[#D0D5DD] bg-white text-[#344054]';
                    if (pick !== undefined) {
                      if (oi === q.correctIndex) cls = 'border-[#047857] bg-[#ECFDF3] text-[#065F46] font-medium';
                      else if (oi === pick) cls = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
                    }
                    return (
                      <button
                        key={oi}
                        type="button"
                        onClick={() => setRecapPicks((prev) => ({ ...prev, [idx]: oi }))}
                        className={`min-h-[38px] cursor-pointer rounded-lg border px-3 py-1.5 text-left text-xs ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {pick !== undefined && <p className="mt-2 text-xs text-[#475467]">{q.explanation}</p>}
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-xs text-[#667085]">Log this ride to add time straight to your active module.</p>
            <button
              type="button"
              disabled={loggedDone}
              onClick={() => {
                onLogCommuteMinutes(brief.estimatedMinutes);
                setLoggedDone(true);
              }}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#047857] px-4 py-2 text-xs font-medium text-white hover:bg-[#065F46] disabled:opacity-60 whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              {loggedDone ? `Logged +${brief.estimatedMinutes} min` : `Mark commute complete (+${brief.estimatedMinutes} min)`}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. PaperToPractice                                                 */
/* ------------------------------------------------------------------ */

export function PaperToPracticeView() {
  const [title, setTitle] = useState('Master Theorem Handout');
  const [content, setContent] = useState(SAMPLE_HANDOUT_TEXT);
  const [result, setResult] = useState<PaperPracticeResult>(OFFLINE_PAPER_PRACTICE);
  const [hintLevel, setHintLevel] = useState<Record<number, number>>({});
  const [showSolution, setShowSolution] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTitle(file.name.replace(/\.[^.]+$/, ''));
        setContent(reader.result.slice(0, 7500));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleGenerate = async () => {
    if (!content.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<PaperPracticeResult>('paper-practice', {
        title: title.trim() || 'Lecture Handout',
        content: content.trim(),
      });
      setResult(res.data);
      setHintLevel({});
      setShowSolution({});
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to generate graded problems right now. Try the offline demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              PaperToPractice — handout to worked practice ladder
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Paste lecture handout text (or upload a <code className="font-mono text-xs">.txt</code> / <code className="font-mono text-xs">.md</code> excerpt) to extract core rules and climb 3 graded problems with progressive hints—never spoiling the answer early.
            </p>
          </div>
          <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap">
            <Upload className="h-3.5 w-3.5" />
            Upload .txt / .md
            <input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={handleFileUpload} className="sr-only" />
          </label>
        </div>

        <div className="mt-4 space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Handout or reading title"
            className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828]"
          />
          <textarea
            rows={5}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828]"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading || !content.trim()}
            onClick={handleGenerate}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Extract &amp; build ladder
          </button>
          <button
            type="button"
            onClick={() => {
              setTitle('Master Theorem Handout');
              setContent(SAMPLE_HANDOUT_TEXT);
              setResult(OFFLINE_PAPER_PRACTICE);
              setHintLevel({});
              setShowSolution({});
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Load offline demo
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">
            {errorMsg}
          </p>
        )}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
        <div>
          <h3 className="text-base font-semibold text-[#101828]">{result.title}</h3>
          <dl className="mt-3 divide-y divide-[#EAECF0] rounded-lg bg-[#F8FAFC] px-4">
            {result.coreRules.map((r, i) => (
              <div key={i} className="py-3">
                <dt className="font-mono text-[13px] font-semibold text-[#101828]">{r.rule}</dt>
                <dd className="mt-0.5 text-xs text-[#475467]">{r.whenToUse}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="space-y-4">
          {result.problems.map((prob, idx) => {
            const revealedCount = hintLevel[idx] ?? 0;
            const totalHints = prob.hints.length;
            const solved = Boolean(showSolution[idx]);
            return (
              <article key={idx} className="rounded-lg border border-[#E4E7EC] p-5">
                <p className="text-xs font-medium tabular-nums">
                  <span
                    className={
                      /hard/i.test(prob.difficulty)
                        ? 'font-semibold text-[#B91C1C]'
                        : /med/i.test(prob.difficulty)
                          ? 'font-semibold text-[#B45309]'
                          : 'font-semibold text-[#047857]'
                    }
                  >
                    {prob.difficulty}
                  </span>{' '}
                  <span className="text-[#667085]">· Problem {idx + 1}</span>
                </p>
                <h4 className="mt-0.5 text-sm font-semibold text-[#101828]">{prob.title}</h4>
                <p className="mt-2 font-mono text-[13.5px] leading-relaxed text-[#101828]">{prob.prompt}</p>

                {revealedCount > 0 && (
                  <ol className="mt-3 space-y-2 rounded-lg bg-[#F8FAFC] p-3.5 text-[13px] text-[#344054]">
                    {prob.hints.slice(0, revealedCount).map((h, hi) => (
                      <li key={hi}>
                        <span className="font-mono text-xs font-semibold text-[#1D4ED8]">Hint {hi + 1}:</span> {h}
                      </li>
                    ))}
                  </ol>
                )}

                {solved && (
                  <div className="mt-3 rounded-lg border border-[#A7F3D0] bg-[#ECFDF3]/60 p-3.5 text-[13.5px] leading-relaxed text-[#065F46]">
                    <p className="text-xs font-semibold uppercase tracking-wide">Step-by-step solution</p>
                    <p className="mt-1">{prob.solution}</p>
                  </div>
                )}

                <div className="mt-3.5 flex flex-wrap items-center gap-3">
                  {revealedCount < totalHints && (
                    <button
                      type="button"
                      onClick={() => setHintLevel((prev) => ({ ...prev, [idx]: (prev[idx] ?? 0) + 1 }))}
                      className="min-h-[36px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                    >
                      Reveal hint {revealedCount + 1} of {totalHints}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSolution((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    className="cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
                  >
                    {solved ? 'Hide solution' : 'Show step-by-step solution'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
