import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
} from 'lucide-react';
import { SAMPLE_PYQ_PAPERS, analyzePastPapersOffline } from '../../data/examToolsData';
import type { CourseSprint, PyqAnalysisResult } from '../../types';
import { ApiClientError, analyzePastPapersWithGemini } from '../../utils/api';

interface PastPaperAnalyserProps {
  sprint: CourseSprint;
  onApplyRecommendations: (result: PyqAnalysisResult) => void;
  onOpenModule: (moduleId: string) => void;
}

export function PastPaperAnalyser({
  sprint,
  onApplyRecommendations,
  onOpenModule,
}: PastPaperAnalyserProps) {
  const sampleForCourse = useMemo(() => {
    const exact = SAMPLE_PYQ_PAPERS[sprint.courseCode.toUpperCase()];
    if (exact) return exact;
    if (/operating/i.test(sprint.courseTitle)) return SAMPLE_PYQ_PAPERS.CS304;
    if (/linear|calculus|math/i.test(sprint.courseTitle)) return SAMPLE_PYQ_PAPERS.MA201;
    if (/data structure|algorithm/i.test(sprint.courseTitle)) return SAMPLE_PYQ_PAPERS.CS301;
    return null;
  }, [sprint.courseCode, sprint.courseTitle]);

  const [rawPapers, setRawPapers] = useState(sampleForCourse?.text ?? '');
  const [result, setResult] = useState<PyqAnalysisResult | null>(null);
  const [applied, setApplied] = useState(false);
  const [showMatches, setShowMatches] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null);
    setApplied(false);
    const trimmed = rawPapers.trim();
    if (trimmed.length < 20) {
      setErrorMsg('Paste at least a few previous-year questions (20+ characters) to analyze.');
      return;
    }

    setLoading(true);
    try {
      const analysis = await analyzePastPapersWithGemini({
        courseTitle: sprint.courseTitle,
        rawPapers: trimmed,
        modules: sprint.modules.map((m) => ({
          id: m.id,
          title: m.title,
          unit: m.unit,
          priority: m.priority,
          keyTerms: m.keyTerms,
        })),
      });
      setResult(analysis);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Could not analyze past papers right now. Retry or run the offline keyword matcher.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOfflineAnalyze = () => {
    const trimmed = rawPapers.trim();
    if (trimmed.length < 20) return;
    setErrorMsg(null);
    setApplied(false);
    setResult(analyzePastPapersOffline(sprint.modules, trimmed));
  };

  const handleApply = () => {
    if (!result) return;
    onApplyRecommendations(result);
    setApplied(true);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleAnalyze} className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Past-paper frequency &amp; marks analyser
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
              Paste previous years’ university papers for <span className="font-medium text-[#101828]">{sprint.courseCode}</span>. Each question is mapped to a syllabus module to tally repeats, total marks, and transparent priority shifts.
            </p>
          </div>
          {sampleForCourse && (
            <button
              type="button"
              onClick={() => {
                setRawPapers(sampleForCourse.text);
                setErrorMsg(null);
              }}
              className="min-h-[38px] shrink-0 cursor-pointer self-start rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Load {sprint.courseCode} sample PYQs
            </button>
          )}
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between text-xs text-[#667085]">
            <label htmlFor="pyq-textarea" className="font-medium text-[#344054]">
              Question paper text (include year headings and [marks] if known)
            </label>
            {rawPapers && (
              <button
                type="button"
                onClick={() => {
                  setRawPapers('');
                  setResult(null);
                  setApplied(false);
                  setErrorMsg(null);
                }}
                className="cursor-pointer font-medium text-[#475467] hover:text-[#101828]"
              >
                Clear
              </button>
            )}
          </div>
          <textarea
            id="pyq-textarea"
            rows={8}
            value={rawPapers}
            onChange={(e) => {
              setRawPapers(e.target.value);
              setErrorMsg(null);
            }}
            placeholder="Paste questions like: Q1. Trace Dijkstra's algorithm and explain why negative edges break it. [10 marks]"
            className="mt-1.5 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
          />
        </div>

        {sprint.lastPyqSummary && !result && (
          <p className="mt-3 text-xs text-[#475467]">
            Last applied analysis: {sprint.lastPyqSummary}
          </p>
        )}

        {errorMsg && (
          <div role="alert" className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">
                <p className="font-medium">Could not run live Gemini analysis</p>
                <p className="mt-1 text-[13px] text-[#7F1D1D]">{errorMsg}</p>
                {rawPapers.trim().length >= 20 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleAnalyze()}
                      className="min-h-[36px] cursor-pointer rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-red-50"
                    >
                      Retry with Gemini
                    </button>
                    <button
                      type="button"
                      onClick={handleOfflineAnalyze}
                      className="min-h-[36px] cursor-pointer rounded-md bg-[#101828] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D2939]"
                    >
                      Run local keyword matcher
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-65 whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Matching questions to syllabus…
              </>
            ) : (
              <>
                Analyze past papers
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
          {rawPapers.trim().length >= 20 && !loading && (
            <button
              type="button"
              onClick={handleOfflineAnalyze}
              className="inline-flex min-h-[42px] cursor-pointer items-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2.5 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
            >
              Quick local match
            </button>
          )}
        </div>
      </form>

      {result && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white">
          <div className="flex flex-col gap-4 border-b border-[#EAECF0] p-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#667085] tabular-nums">
                {result.source === 'gemini' ? 'Analyzed with Gemini' : 'Offline keyword match'}
                <span aria-hidden="true" className="mx-1.5">·</span>
                {result.totalQuestionsMatched} questions matched
                <span aria-hidden="true" className="mx-1.5">·</span>
                {result.totalMarksAnalyzed} marks tallied
              </p>
              <p className="mt-1 text-sm leading-relaxed text-[#101828]">{result.paperSummary}</p>
            </div>
            <button
              type="button"
              onClick={handleApply}
              disabled={applied}
              className={`inline-flex min-h-[42px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                applied
                  ? 'bg-[#ECFDF3] text-[#065F46] cursor-default'
                  : 'bg-[#101828] text-white hover:bg-[#1D2939]'
              }`}
            >
              {applied && <Check className="h-4 w-4 stroke-[2.5]" />}
              {applied ? 'Priorities updated' : 'Apply priority boosts to plan'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#EAECF0] text-xs font-medium text-[#667085]">
                  <th className="py-3 pr-4 pl-6 sm:pl-8">Syllabus topic</th>
                  <th className="px-4 py-3 text-right">Asked</th>
                  <th className="px-4 py-3 text-right">Marks</th>
                  <th className="px-4 py-3 text-right">Priority shift</th>
                  <th className="py-3 pr-6 pl-4 sm:pr-8">Why it changed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {result.recommendations.map((rec) => {
                  const delta = rec.suggestedPriority - rec.previousPriority;
                  return (
                    <tr key={rec.moduleId} className="align-top hover:bg-[#F9FAFB]">
                      <td className="py-3.5 pr-4 pl-6 sm:pl-8">
                        <button
                          type="button"
                          onClick={() => onOpenModule(rec.moduleId)}
                          className="cursor-pointer text-left font-medium text-[#101828] hover:text-[#1D4ED8]"
                        >
                          {rec.moduleTitle}
                        </button>
                        <div className="mt-0.5 text-xs text-[#667085]">{rec.unit}</div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-[13px] text-[#101828] tabular-nums whitespace-nowrap">
                        {rec.frequency > 0 ? `${rec.frequency}×` : '0'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-[13px] text-[#101828] tabular-nums whitespace-nowrap">
                        {rec.totalMarks}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-[13px] tabular-nums whitespace-nowrap">
                        <span className="text-[#667085]">{rec.previousPriority}</span>
                        <span aria-hidden="true" className="mx-1 text-[#98A2B3]">→</span>
                        <span className="font-medium text-[#101828]">{rec.suggestedPriority}</span>
                        {delta !== 0 && (
                          <span
                            className={`ml-1.5 inline-flex items-center text-xs font-medium ${
                              delta > 0 ? 'text-[#047857]' : 'text-[#667085]'
                            }`}
                          >
                            {delta > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                            {Math.abs(delta)}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pr-6 pl-4 text-[13px] leading-relaxed text-[#475467] sm:pr-8">
                        {rec.reason}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#EAECF0] px-6 py-4 sm:px-8">
            <button
              type="button"
              onClick={() => setShowMatches((prev) => !prev)}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 text-xs font-medium text-[#344054] hover:text-[#1D4ED8]"
            >
              {showMatches ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              {showMatches
                ? 'Hide question-by-question mapping'
                : `Inspect ${result.matches.length} mapped exam questions`}
            </button>

            {showMatches && (
              <ul className="mt-3 divide-y divide-[#F2F4F7] border-t border-[#EAECF0]">
                {result.matches.map((m, i) => (
                  <li key={i} className="flex flex-col gap-1 py-3 text-[13px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                    <p className="min-w-0 flex-1 text-[#344054]">{m.questionSnippet}</p>
                    <p className="shrink-0 text-xs text-[#667085] tabular-nums">
                      <span>{m.paperLabel}</span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className="font-mono text-[#101828]">{m.marks}m</span>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className={m.moduleId ? 'font-medium text-[#1D4ED8]' : ''}>{m.moduleTitle}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
