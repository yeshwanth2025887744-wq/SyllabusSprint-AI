import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  MinusCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  OFFLINE_VIVA_QUESTIONS,
  SAMPLE_VIVA_SNIPPETS,
  buildOfflineVivaReport,
} from '../../data/examToolsData';
import type {
  CourseSprint,
  VivaFinalReport,
  VivaHistoryEntry,
  VivaPersona,
} from '../../types';
import { ApiClientError, runVivaTurnWithGemini } from '../../utils/api';
import { ProgressBar } from '../ReadinessRing';

interface VivaCoachProps {
  sprint: CourseSprint;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionInstance;

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const MAX_QUESTIONS = 4;

const PERSONA_OPTIONS: Array<{ id: VivaPersona; label: string }> = [
  { id: 'standard', label: 'Standard external' },
  { id: 'friendly', label: 'Friendly guide' },
  { id: 'strict', label: 'Strict GATE panel' },
  { id: 'interview', label: 'Tech interviewer' },
];

export function VivaCoach({ sprint }: VivaCoachProps) {
  const firstMod = sprint.modules[0];
  const [topicTitle, setTopicTitle] = useState(SAMPLE_VIVA_SNIPPETS[0].topicTitle);
  const [codeOrContext, setCodeOrContext] = useState(SAMPLE_VIVA_SNIPPETS[0].code);
  const [persona, setPersona] = useState<VivaPersona>('standard');

  const [started, setStarted] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [questionNum, setQuestionNum] = useState(0);
  const [history, setHistory] = useState<VivaHistoryEntry[]>([]);
  const [answerText, setAnswerText] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<VivaFinalReport | null>(null);

  const [listening, setListening] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const hasSpeech = getSpeechCtor() !== null;

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const stopMic = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  };

  const toggleMic = () => {
    setMicNote(null);
    if (listening) {
      stopMic();
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setMicNote('Voice input is not supported in this browser — type your response instead.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'en-IN';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (event) => {
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          const t = event.results[i]?.[0]?.transcript;
          if (t) parts.push(t.trim());
        }
        if (parts.length > 0) {
          setAnswerText((prev) => (prev.trim() ? `${prev.trim()} ${parts.join(' ')}` : parts.join(' ')));
        }
      };
      rec.onerror = () => {
        setListening(false);
        setMicNote('Microphone unavailable or blocked here — type your answer instead.');
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setMicNote('Could not start microphone — type your answer instead.');
    }
  };

  const handleStartLive = async () => {
    const cleanTopic = topicTitle.trim();
    if (!cleanTopic) {
      setErrorMsg('Choose a topic or enter a lab experiment title first.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    setOfflineMode(false);
    setReport(null);
    try {
      const res = await runVivaTurnWithGemini({
        courseTitle: sprint.courseTitle,
        topicTitle: cleanTopic,
        codeOrContext: codeOrContext.trim(),
        persona,
        questionNumber: 1,
        maxQuestions: MAX_QUESTIONS,
        history: [],
      });
      setHistory([{ role: 'examiner', text: res.nextQuestion ?? '', angle: res.nextAngle }]);
      setQuestionNum(1);
      setStarted(true);
      setAnswerText('');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Could not start live examiner right now. Retry or run the offline practice script.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStartOffline = () => {
    const cleanTopic = topicTitle.trim() || firstMod?.title || sprint.courseTitle;
    const first = OFFLINE_VIVA_QUESTIONS[0];
    setErrorMsg(null);
    setOfflineMode(true);
    setReport(null);
    setHistory([{ role: 'examiner', text: first.build(cleanTopic), angle: first.angle }]);
    setQuestionNum(1);
    setStarted(true);
    setAnswerText('');
  };

  const handleSubmitAnswer = async (e?: React.FormEvent) => {
    e?.preventDefault();
    stopMic();
    const reply = answerText.trim();
    if (!reply || loading || report) return;
    setErrorMsg(null);

    const isFinal = questionNum >= MAX_QUESTIONS;

    if (offlineMode) {
      const wordCount = reply.split(/\s+/).filter(Boolean).length;
      const verdict: 'Strong' | 'Partial' | 'Weak' = wordCount >= 22 ? 'Strong' : wordCount >= 10 ? 'Partial' : 'Weak';
      const studentEntry: VivaHistoryEntry = {
        role: 'student',
        text: reply,
        feedback: {
          verdict,
          briefNote:
            verdict === 'Strong'
              ? 'Clear length and structure recorded (offline script does not fact-check syntax).'
              : 'Try backing up your claim with one concrete invariant, edge case, or Big-O bound.',
          whatToMention: 'State the precondition, walk a tiny example, then compare one alternative.',
        },
      };
      const updated = [...history, studentEntry];
      setAnswerText('');

      if (isFinal) {
        setHistory(updated);
        const studentAnswers = updated.filter((h) => h.role === 'student').map((h) => h.text);
        setReport(buildOfflineVivaReport(topicTitle.trim(), studentAnswers));
      } else {
        const nextIdx = questionNum;
        const template = OFFLINE_VIVA_QUESTIONS[nextIdx % OFFLINE_VIVA_QUESTIONS.length];
        setHistory([
          ...updated,
          { role: 'examiner', text: template.build(topicTitle.trim()), angle: template.angle },
        ]);
        setQuestionNum(questionNum + 1);
      }
      return;
    }

    const nextHistoryRaw = [...history, { role: 'student' as const, text: reply }];
    setLoading(true);
    try {
      const res = await runVivaTurnWithGemini({
        courseTitle: sprint.courseTitle,
        topicTitle: topicTitle.trim(),
        codeOrContext: codeOrContext.trim(),
        persona,
        questionNumber: questionNum + 1,
        maxQuestions: MAX_QUESTIONS,
        history: nextHistoryRaw,
        finish: isFinal,
      });

      const gradedStudent: VivaHistoryEntry = {
        role: 'student',
        text: reply,
        feedback: res.previousFeedback,
      };
      setAnswerText('');

      if (res.done && res.report) {
        setHistory([...history, gradedStudent]);
        setReport(res.report);
      } else {
        setHistory([
          ...history,
          gradedStudent,
          { role: 'examiner', text: res.nextQuestion ?? '', angle: res.nextAngle },
        ]);
        setQuestionNum(questionNum + 1);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Examiner request failed. Your answer is still in the box — please retry.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    stopMic();
    setStarted(false);
    setOfflineMode(false);
    setHistory([]);
    setQuestionNum(0);
    setAnswerText('');
    setReport(null);
    setErrorMsg(null);
  };

  if (!started) {
    return (
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          Lab viva &amp; technical interview simulator
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Rehearse one question at a time with an external examiner or technical interviewer. Get probed on <span className="italic">why</span> you chose an approach, edge cases, and “what-if” follow-ups—ending with a 10-point rubric and three specific improvements.
        </p>

        <div className="mt-6">
          <span className="block text-xs font-medium text-[#475467]">Load a sample lab experiment</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {SAMPLE_VIVA_SNIPPETS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setTopicTitle(s.topicTitle);
                  setCodeOrContext(s.code);
                  setErrorMsg(null);
                }}
                className="min-h-[38px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="viva-topic-pick" className="block text-xs font-medium text-[#475467]">
              Or pick from {sprint.courseCode}
            </label>
            <select
              id="viva-topic-pick"
              value=""
              onChange={(e) => {
                const mod = sprint.modules.find((m) => m.id === e.target.value);
                if (mod) {
                  setTopicTitle(mod.title);
                  setCodeOrContext(`Key terms: ${mod.keyTerms.join(', ')}\nScope: ${mod.summary}`);
                }
              }}
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828]"
            >
              <option value="">Select a syllabus topic…</option>
              {sprint.modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.unit}: {m.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#475467]">Examiner style</span>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-[#F2F4F7] p-1" role="group" aria-label="Examiner style">
              {PERSONA_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPersona(p.id)}
                  className={`min-h-[34px] cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    persona === p.id ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5">
          <label htmlFor="viva-title-input" className="block text-xs font-medium text-[#475467]">
            Experiment title or viva topic
          </label>
          <input
            id="viva-title-input"
            type="text"
            value={topicTitle}
            onChange={(e) => setTopicTitle(e.target.value)}
            placeholder="e.g., Dijkstra’s Shortest Path using Min-Heap"
            className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          />
        </div>

        <div className="mt-4">
          <label htmlFor="viva-code-input" className="block text-xs font-medium text-[#475467]">
            Optional code snippet, formula, or lab manual notes
          </label>
          <textarea
            id="viva-code-input"
            rows={7}
            value={codeOrContext}
            onChange={(e) => setCodeOrContext(e.target.value)}
            placeholder="Paste the code or algorithm you have to defend in front of the examiner…"
            className="mt-1.5 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 font-mono text-[13px] leading-relaxed text-[#101828] placeholder:font-sans placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          />
        </div>

        {errorMsg && (
          <div role="alert" className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">Live viva examiner unavailable</p>
                <p className="mt-1 text-[13px] text-[#7F1D1D]">{errorMsg}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleStartLive}
                    className="min-h-[36px] cursor-pointer rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B]"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={handleStartOffline}
                    className="min-h-[36px] cursor-pointer rounded-md bg-[#101828] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    Use offline practice script
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={handleStartLive}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Preparing first question…
              </>
            ) : (
              <>
                Start {MAX_QUESTIONS}-question viva
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </section>
    );
  }

  const progressPct = report ? 100 : Math.round((questionNum / MAX_QUESTIONS) * 100);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAECF0] p-5 sm:px-8">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#667085] tabular-nums">
              {offlineMode ? 'Offline practice script' : 'Live Gemini examiner'}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {report ? 'Completed' : `Question ${questionNum} of ${MAX_QUESTIONS}`}
            </p>
            <h2 className="mt-0.5 truncate text-base font-semibold text-[#101828]">{topicTitle}</h2>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New topic
          </button>
        </header>

        <div className="px-5 pt-4 sm:px-8">
          <ProgressBar percent={progressPct} label="Viva progress" tone={report ? 'success' : 'primary'} height={5} />
        </div>

        {/* Transcript */}
        <div className="divide-y divide-[#EAECF0] px-5 py-3 sm:px-8">
          {history.map((entry, idx) => (
            <div key={idx} className="py-4">
              {entry.role === 'examiner' ? (
                <div>
                  <p className="text-xs font-medium text-[#1D4ED8]">
                    Examiner{entry.angle ? ` · ${entry.angle}` : ''}
                  </p>
                  <p className="mt-1.5 text-[15.5px] font-medium leading-relaxed text-[#101828]">
                    {entry.text}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <p className="text-xs font-medium text-[#667085]">Your response</p>
                    <p className="mt-1 text-[14.5px] leading-relaxed text-[#344054]">{entry.text}</p>
                  </div>
                  {entry.feedback && entry.feedback.briefNote && (
                    <div className="rounded-lg bg-[#F8FAFC] px-4 py-3 text-[13px] leading-relaxed text-[#344054]">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          entry.feedback.verdict === 'Strong'
                            ? 'text-[#047857]'
                            : entry.feedback.verdict === 'Weak'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {entry.feedback.verdict === 'Strong' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : entry.feedback.verdict === 'Weak' ? (
                          <XCircle className="h-3.5 w-3.5" />
                        ) : (
                          <MinusCircle className="h-3.5 w-3.5" />
                        )}
                        {entry.feedback.verdict}
                      </span>
                      <span className="ml-2">{entry.feedback.briefNote}</span>
                      {entry.feedback.whatToMention && (
                        <p className="mt-1 text-xs text-[#667085]">
                          What to mention: {entry.feedback.whatToMention}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Answer form while active */}
        {!report && (
          <form onSubmit={handleSubmitAnswer} className="border-t border-[#EAECF0] p-5 sm:p-8">
            <label htmlFor="viva-answer-box" className="block text-xs font-medium text-[#475467]">
              Answer clearly as you would speak at the lab desk
            </label>
            <textarea
              id="viva-answer-box"
              rows={3}
              disabled={loading}
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder="Explain your reasoning, edge case, or complexity in 2–4 crisp sentences…"
              className="mt-1.5 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            />

            {micNote && <p className="mt-2 text-xs text-[#B45309]">{micNote}</p>}
            {errorMsg && (
              <p role="alert" className="mt-2 text-xs font-medium text-[#B91C1C]">
                {errorMsg}
              </p>
            )}

            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
              {hasSpeech ? (
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    listening
                      ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                      : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-slate-50'
                  }`}
                >
                  {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {listening ? 'Stop dictating' : 'Speak answer'}
                </button>
              ) : (
                <span className="text-xs text-[#667085]">Type your answer above</span>
              )}

              <button
                type="submit"
                disabled={loading || !answerText.trim()}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {questionNum >= MAX_QUESTIONS ? 'Scoring viva…' : 'Examiner reviewing…'}
                  </>
                ) : (
                  <>
                    {questionNum >= MAX_QUESTIONS ? 'Finish & get rubric' : 'Submit answer'}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Final scorecard & 3 concrete improvements */}
      {report && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-medium text-[#667085]">Viva readiness rubric</p>
              <p className="mt-1 font-mono text-3xl font-medium text-[#101828] tabular-nums">
                {report.overallScore} / {report.maxScore}
              </p>
            </div>
            <button
              type="button"
              onClick={handleStartLive}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 self-start rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retake viva on this topic
            </button>
          </div>
          <p className="mt-2.5 max-w-3xl text-sm leading-relaxed text-[#344054]">{report.summary}</p>

          <dl className="mt-6 grid gap-5 border-y border-[#EAECF0] py-5 sm:grid-cols-3">
            {report.rubric.map((item, i) => (
              <div key={i}>
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-sm font-semibold text-[#101828]">{item.criterion}</dt>
                  <span className="font-mono text-sm font-medium text-[#1D4ED8] tabular-nums">
                    {item.score}/{item.maxScore}
                  </span>
                </div>
                <dd className="mt-1.5 text-[13px] leading-relaxed text-[#475467]">{item.note}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-6">
            <h3 className="text-sm font-semibold text-[#101828]">Three things to improve next</h3>
            <ol className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#344054]">
              {report.improvements.map((tip, i) => (
                <li key={i} className="flex items-baseline gap-2.5">
                  <span className="font-mono text-xs font-medium text-[#1D4ED8]">0{i + 1}.</span>
                  <span>{tip}</span>
                </li>
              ))}
            </ol>
          </div>

          {report.idealTakeaway && (
            <p className="mt-5 rounded-lg bg-[#F8FAFC] px-4 py-3 text-[13.5px] text-[#344054]">
              <span className="font-medium text-[#101828]">Key takeaway:</span> {report.idealTakeaway}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
