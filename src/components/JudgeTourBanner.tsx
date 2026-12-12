import { useEffect } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import type { ActiveView, PrepTab } from '../types';

export interface JudgeTourStep {
  number: number;
  title: string;
  duration: string;
  summary: string;
  tryHint: string;
  view: ActiveView;
  prepTab?: PrepTab;
  bonusLinks?: Array<{ label: string; view: ActiveView; prepTab?: PrepTab }>;
}

export const JUDGE_TOUR_STEPS: JudgeTourStep[] = [
  {
    number: 1,
    title: 'Paste or upload a syllabus',
    duration: '15s',
    summary:
      'Raw syllabus text, photos, or PDFs decompose into priority-weighted micro-modules with difficulty tags and realistic study hours.',
    tryHint: 'Pick an engineering preset or inspect the deadline and daily hours controls right here.',
    view: 'decomposer',
  },
  {
    number: 2,
    title: 'Find what you only think you know',
    duration: '15s',
    summary:
      'Students rate confidence, answer 3 unseen application checks, and teach a confused junior. Overconfident red topics move up automatically; Proven green cards unlock Resume Proof.',
    tryHint: 'Click any red or green card in the Knowledge illusion map, or hit “Turn mastery into proof”.',
    view: 'prep',
    prepTab: 'check',
  },
  {
    number: 3,
    title: 'Multi-subject graph conflict resolver',
    duration: '15s',
    summary:
      'Embeddings + cosine similarity, Union-Find clusters, greedy Set Cover anchors, Tarjan cycle breaking, PageRank hubs, and Critical Path eliminate duplicate study across courses.',
    tryHint: 'Drag the similarity or hour-budget slider and open the Dependency graph tab.',
    view: 'prep',
    prepTab: 'overlap',
  },
  {
    number: 4,
    title: 'One-night panic mode & exam forecast',
    duration: '15s',
    summary:
      'Under crunch time, triage high-yield modules automatically, track predicted vs. actual mock scores, or grade handwritten paper derivations with partial step-marks.',
    tryHint: 'Jump straight to related demo highlights or press Ctrl+K anytime to route by plain English.',
    view: 'prep',
    prepTab: 'panic',
    bonusLinks: [
      { label: 'Exam forecast', view: 'prep', prepTab: 'forecast' },
      { label: 'Handwritten grader', view: 'prep', prepTab: 'handwriting' },
      { label: 'IA & attendance', view: 'prep', prepTab: 'marks' },
    ],
  },
];

interface JudgeTourBannerProps {
  stepIndex: number;
  onGoToStep: (index: number) => void;
  onJumpTo: (view: ActiveView, prepTab?: PrepTab) => void;
  onClose: () => void;
}

export function JudgeTourBanner({
  stepIndex,
  onGoToStep,
  onJumpTo,
  onClose,
}: JudgeTourBannerProps) {
  const step = JUDGE_TOUR_STEPS[stepIndex] ?? JUDGE_TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === JUDGE_TOUR_STEPS.length - 1;
  const secondsLeft = (JUDGE_TOUR_STEPS.length - stepIndex) * 15;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <aside
      aria-label="60-Second Judge Tour"
      className="no-print fixed inset-x-3 bottom-3 z-40 mx-auto max-w-3xl rounded-xl border border-[#BFDBFE] bg-white/98 p-4 shadow-xl backdrop-blur-xs sm:inset-x-6 sm:bottom-5 sm:p-5"
    >
      {/* 4-segment clickable progress strip */}
      <div className="mb-3 grid grid-cols-4 gap-1.5">
        {JUDGE_TOUR_STEPS.map((item, idx) => (
          <button
            key={item.number}
            type="button"
            onClick={() => onGoToStep(idx)}
            aria-label={`Go to step ${item.number}: ${item.title}`}
            className={`h-1.5 cursor-pointer rounded-full transition-colors ${
              idx <= stepIndex ? 'bg-[#1D4ED8]' : 'bg-[#E4E7EC] hover:bg-[#CBD5E1]'
            }`}
          />
        ))}
      </div>

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8] tabular-nums">
            Judge tour · Step {step.number} of {JUDGE_TOUR_STEPS.length} · ~{secondsLeft}s remaining
          </p>
          <h2 className="mt-0.5 text-base font-bold tracking-tight text-[#101828]">
            {step.title}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#344054] sm:text-[13px]">
            {step.summary}
          </p>
          <p className="mt-1 text-xs text-[#667085]">
            <strong className="font-medium text-[#344054]">Try here:</strong> {step.tryHint}
          </p>
          {step.bonusLinks && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="text-[#667085]">Also inspect:</span>
              {step.bonusLinks.map((link) => (
                <button
                  key={link.label}
                  type="button"
                  onClick={() => onJumpTo(link.view, link.prepTab)}
                  className="cursor-pointer font-medium text-[#1D4ED8] hover:underline"
                >
                  {link.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Exit judge tour"
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#667085] hover:bg-[#F2F4F7] hover:text-[#101828]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#EAECF0] pt-3">
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer text-xs font-medium text-[#667085] hover:text-[#101828]"
        >
          End tour
        </button>
        <div className="flex items-center gap-2">
          {!isFirst && (
            <button
              type="button"
              onClick={() => onGoToStep(stepIndex - 1)}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
          )}
          <button
            type="button"
            onClick={() => (isLast ? onClose() : onGoToStep(stepIndex + 1))}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-medium text-white hover:bg-[#1E40AF]"
          >
            {isLast ? 'Finish tour' : `Next: ${JUDGE_TOUR_STEPS[stepIndex + 1].title}`}
            {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </aside>
  );
}
