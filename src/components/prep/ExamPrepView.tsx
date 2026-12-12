import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { PriorityAdjustment } from '../../data/calibrationData';
import type {
  AnonymousClassSubmission,
  CourseSprint,
  Difficulty,
  ExamForecastEntry,
  ExplanationSnapshot,
  MistakeItem,
  PrepTab,
  PyqAnalysisResult,
  QuizMissDetail,
  RephrasedQuestion,
  SprintStats,
  TeachReport,
  TopicCalibration,
} from '../../types';
import { toLocalDateString } from '../../utils/scheduler';
import {
  ClassIllusionMapView,
  DisguisedQuestionView,
  ExamForecastView,
  NoJargonTestView,
  PastVsPresentView,
  WhatIfView,
} from './AntiIllusionTools';
import {
  CampusHackView,
  GroupPeerView,
  LabIntegratorView,
  LabReportView,
  PitchCoachView,
  SkillBridgeView,
  StressResetView,
  TimePocketView,
} from './CampusLifeTools';
import { MockExamView, OverlapResolverView, SkipSimulatorView } from './ExamStrategyTools';
import { IllusionCheckView } from './IllusionCheckView';
import { MistakeNotebook } from './MistakeNotebook';
import { OneNightMode } from './OneNightMode';
import { PastPaperAnalyser } from './PastPaperAnalyser';
import {
  CommuteStudyView,
  ConceptGraphView,
  MistakeForensicsView,
  PaperToPracticeView,
  SlideToDiagramView,
} from './StudyFormatTools';
import {
  CheatSheetCompactorView,
  CodeTraceVisualizerView,
  DoubtMicroLessonView,
  SpacedRevisionQueueView,
  TestCaseFirstView,
} from './LearningLabTools';
import { VivaCoach } from './VivaCoach';
import {
  HandwrittenGraderView,
  MarksAttendanceStrategistView,
  MasteryProofBuilderView,
} from './FlagshipPowerTools';
import {
  IdeaStressTesterView,
  MultiSourceNoteMergerView,
  PlainEnglishRefinerView,
  RubricAuditorView,
  TimelineBackPlannerView,
} from './WorkflowRefinerTools';

interface ExamPrepViewProps {
  sprints: CourseSprint[];
  activeSprint: CourseSprint | null;
  stats: SprintStats | null;
  activeModuleId: string | null;
  activeTab: PrepTab;
  mistakes: MistakeItem[];
  resolvedMistakesCount: number;
  commuteMinutesSaved: number;
  explanationHistory: ExplanationSnapshot[];
  examForecasts: ExamForecastEntry[];
  classSubmissions: AnonymousClassSubmission[];
  onSaveExplanation: (entry: Omit<ExplanationSnapshot, 'id'>) => void;
  onAddExamForecast: (entry: Omit<ExamForecastEntry, 'id'>) => void;
  onAddClassSubmission: (submission: AnonymousClassSubmission) => void;
  onResetClassSubmissions: () => void;
  onTabChange: (tab: PrepTab) => void;
  onSelectSprint: (sprintId: string) => void;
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
  onRecordMockMisses: (items: Array<{ moduleId: string; miss: QuizMissDetail }>) => void;
  onApplyPyq: (result: PyqAnalysisResult) => void;
  onAddLabModules: (
    items: Array<{ title: string; unit: string; estimatedHours: number; difficulty: Difficulty; summary: string }>,
  ) => void;
  onLogCommuteMinutes: (minutes: number) => void;
  onLogMinutes: (moduleId: string, minutes: number) => void;
  onOpenModule: (moduleId: string, cramMode?: boolean) => void;
  onOpenRealityCheck: (moduleId: string) => void;
  onTurnIntoProof: (moduleId: string) => void;
  onOpenMistakeModule: (sprintId: string, moduleId: string) => void;
  onCacheMistakeQuestion: (mistakeId: string, q: RephrasedQuestion) => void;
  onRecordMistakeReview: (mistakeId: string, correct: boolean) => void;
  onDeleteMistake: (mistakeId: string) => void;
  onGoToSchedule: () => void;
  onGoToDecomposer: () => void;
}

interface ToolGroup {
  heading: string;
  items: Array<{ id: PrepTab; label: string; hint?: string }>;
}

export function ExamPrepView({
  sprints,
  activeSprint,
  stats,
  activeModuleId,
  activeTab,
  mistakes,
  resolvedMistakesCount,
  commuteMinutesSaved,
  explanationHistory,
  examForecasts,
  classSubmissions,
  onSaveExplanation,
  onAddExamForecast,
  onAddClassSubmission,
  onResetClassSubmissions,
  onTabChange,
  onSelectSprint,
  onSelectModule,
  onCompleteCalibration,
  onSaveTeachReport,
  onScheduleKeepRetest,
  onRecordMockMisses,
  onApplyPyq,
  onAddLabModules,
  onLogCommuteMinutes,
  onLogMinutes,
  onOpenModule,
  onOpenRealityCheck,
  onTurnIntoProof,
  onOpenMistakeModule,
  onCacheMistakeQuestion,
  onRecordMistakeReview,
  onDeleteMistake,
  onGoToSchedule,
  onGoToDecomposer,
}: ExamPrepViewProps) {
  const [filterQuery, setFilterQuery] = useState('');

  const today = toLocalDateString();
  const dueCount = mistakes.filter((m) => m.nextReviewDate <= today).length;
  const overconfidentCount = activeSprint
    ? activeSprint.modules.filter((m) => m.calibration?.status === 'overconfident').length
    : 0;

  const groups: ToolGroup[] = useMemo(
    () => [
      {
        heading: 'Mastery & testing',
        items: [
          {
            id: 'check',
            label: 'Reality check',
            hint: overconfidentCount > 0 ? `${overconfidentCount} red` : '4 stages',
          },
          { id: 'handwriting', label: 'Handwritten grader', hint: 'Photo' },
          { id: 'disguised', label: 'Disguised question', hint: '3 forms' },
          { id: 'nojargon', label: 'No-jargon test' },
          { id: 'whatif', label: 'What if?' },
          {
            id: 'evolution',
            label: 'Past vs. present',
            hint: String(explanationHistory.length),
          },
          {
            id: 'classmap',
            label: 'Class illusion map',
            hint: String(classSubmissions.length),
          },
          {
            id: 'forecast',
            label: 'Exam forecast',
            hint: String(examForecasts.length),
          },
          { id: 'mock', label: 'Mock exam & heatmap' },
          { id: 'pyq', label: 'Past papers' },
          { id: 'testcases', label: 'TestCase-First solver', hint: '3 cases' },
          { id: 'trace', label: 'Code trace visualizer' },
          { id: 'spacedqueue', label: 'Spaced-revision queue' },
          {
            id: 'mistakes',
            label: 'Mistake notebook',
            hint: dueCount > 0 ? `${dueCount} due` : String(mistakes.length),
          },
          { id: 'forensics', label: 'MistakeForensics' },
          { id: 'viva', label: 'Viva & interview' },
        ],
      },
      {
        heading: 'Strategy & planning',
        items: [
          { id: 'marks', label: 'IA marks & attendance', hint: '75/85%' },
          { id: 'backplan', label: 'Timeline back-planner' },
          { id: 'rubric', label: 'Rubric & checklist auditor' },
          { id: 'panic', label: 'One-night triage' },
          { id: 'skip', label: 'What if I skip this?' },
          { id: 'overlap', label: 'Subject overlaps' },
          { id: 'labs', label: 'Lab integrator' },
          { id: 'stress', label: 'Stress reset' },
        ],
      },
      {
        heading: 'Study formats',
        items: [
          { id: 'cheatsheet', label: 'CheatSheet compactor' },
          { id: 'notemerger', label: 'Multi-source note merger' },
          { id: 'microlesson', label: 'Doubt-to-micro-lesson', hint: '3 min' },
          { id: 'commute', label: 'CommuteStudy audio' },
          { id: 'practice', label: 'PaperToPractice' },
          { id: 'graph', label: 'ConceptGraph tutor' },
          { id: 'diagram', label: 'SlideToDiagram' },
          { id: 'labreport', label: 'LabReport helper' },
        ],
      },
      {
        heading: 'Group & campus',
        items: [
          { id: 'resumeproof', label: 'Resume & proof builder' },
          { id: 'plainenglish', label: 'Plain-English slide refiner' },
          { id: 'stresstest', label: 'Idea stress-tester' },
          { id: 'pockets', label: 'Time-pocket matcher' },
          { id: 'groups', label: 'GroupSync & PeerTeach' },
          { id: 'bridge', label: 'Skill-to-project bridge' },
          { id: 'hack', label: 'CampusHack scoper' },
          { id: 'pitch', label: 'Pitch rehearsal coach' },
        ],
      },
    ],
    [
      overconfidentCount,
      dueCount,
      mistakes.length,
      explanationHistory.length,
      classSubmissions.length,
      examForecasts.length,
    ],
  );

  const filteredGroups = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            g.heading.toLowerCase().includes(q) ||
            item.id.includes(q),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, filterQuery]);

  if (!activeSprint || !stats) {
    return (
      <section className="mx-auto max-w-2xl rounded-xl border border-[#E4E7EC] bg-white px-8 py-14 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-[#101828]">
          Add a course sprint to unlock Exam Prep
        </h1>
        <p className="mx-auto mt-2.5 max-w-md text-[15px] text-[#475467]">
          Access all 40 anti-illusion checks, handwritten grading, IA &amp; attendance planning, interactive tracers, mock exams, rubric auditors, and portfolio proof builders tied directly to your syllabus.
        </p>
        <button
          type="button"
          onClick={onGoToDecomposer}
          className="mt-6 inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF]"
        >
          Decompose a syllabus
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-balance-safe text-2xl font-bold tracking-tight text-[#101828] sm:text-3xl">
            Exam prep toolkit
          </h1>
          <p className="mt-1.5 text-[15px] text-[#475467]">
            40 focused tools across anti-illusion testing, handwritten grading, IA strategy, reference compactors, and resume proof—each with live AI and instant offline demo support.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <label htmlFor="prep-course-select" className="sr-only">
            Active course
          </label>
          <select
            id="prep-course-select"
            value={activeSprint.id}
            onChange={(e) => onSelectSprint(e.target.value)}
            className="min-h-[40px] max-w-[300px] truncate rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-sm font-medium text-[#101828]"
          >
            {sprints.map((s) => (
              <option key={s.id} value={s.id}>
                {s.courseCode} — {s.courseTitle}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Mobile grouped tool switcher */}
      <div className="lg:hidden">
        <label htmlFor="mobile-prep-tool-select" className="mb-1.5 block text-xs font-medium text-[#475467]">
          Select toolkit tool (40 available)
        </label>
        <select
          id="mobile-prep-tool-select"
          value={activeTab}
          onChange={(e) => onTabChange(e.target.value as PrepTab)}
          className="min-h-[42px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-sm font-medium text-[#101828]"
        >
          {groups.map((g) => (
            <optgroup key={g.heading} label={g.heading}>
              {g.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                  {item.hint ? ` (${item.hint})` : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[248px_1fr]">
        {/* Desktop grouped directory sidebar */}
        <aside className="hidden rounded-xl border border-[#E4E7EC] bg-white p-3 lg:sticky lg:top-24 lg:block">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
            <input
              type="search"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter 40 tools…"
              aria-label="Filter exam prep tools"
              className="min-h-[36px] w-full rounded-lg border border-[#D0D5DD] bg-white py-1.5 pr-2.5 pl-8 text-xs text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            />
          </div>

          <nav aria-label="Exam preparation tools" className="max-h-[calc(100vh-190px)] space-y-4 overflow-y-auto pr-0.5">
            {filteredGroups.length === 0 ? (
              <p className="px-2 py-3 text-xs text-[#667085]">No matching tool.</p>
            ) : (
              filteredGroups.map((group) => (
                <div key={group.heading}>
                  <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                    {group.heading}
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {group.items.map((item) => {
                      const active = activeTab === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onTabChange(item.id)}
                            aria-current={active ? 'page' : undefined}
                            className={`flex min-h-[36px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                              active
                                ? 'bg-[#EFF6FF] font-semibold text-[#1D4ED8]'
                                : 'font-medium text-[#344054] hover:bg-[#F9FAFB] hover:text-[#101828]'
                            }`}
                          >
                            <span className="truncate">{item.label}</span>
                            {item.hint && (
                              <span
                                className={`shrink-0 font-mono text-[11px] tabular-nums ${
                                  item.id === 'check' && overconfidentCount > 0
                                    ? 'text-[#B91C1C]'
                                    : item.id === 'mistakes' && dueCount > 0
                                      ? 'text-[#B45309]'
                                      : 'text-[#667085]'
                                }`}
                              >
                                {item.hint}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </nav>
        </aside>

        {/* Active tool workspace */}
        <div className="min-w-0">
          {activeTab === 'check' && (
            <IllusionCheckView
              key={activeSprint.id}
              sprint={activeSprint}
              selectedModuleId={activeModuleId}
              onSelectModule={onSelectModule}
              onCompleteCalibration={onCompleteCalibration}
              onSaveTeachReport={onSaveTeachReport}
              onScheduleKeepRetest={onScheduleKeepRetest}
              onOpenSchedule={onGoToSchedule}
              onOpenStudyModule={(moduleId) => onOpenModule(moduleId, false)}
              onTurnIntoProof={onTurnIntoProof}
            />
          )}
          {activeTab === 'disguised' && (
            <DisguisedQuestionView
              key={activeSprint.id}
              sprint={activeSprint}
              onRecordMisses={onRecordMockMisses}
            />
          )}
          {activeTab === 'nojargon' && (
            <NoJargonTestView
              key={activeSprint.id}
              sprint={activeSprint}
              onSaveExplanation={onSaveExplanation}
            />
          )}
          {activeTab === 'whatif' && (
            <WhatIfView key={activeSprint.id} sprint={activeSprint} />
          )}
          {activeTab === 'evolution' && (
            <PastVsPresentView
              key={activeSprint.id}
              sprint={activeSprint}
              history={explanationHistory}
              onSaveExplanation={onSaveExplanation}
            />
          )}
          {activeTab === 'classmap' && (
            <ClassIllusionMapView
              key={activeSprint.id}
              sprint={activeSprint}
              submissions={classSubmissions}
              onAddSubmission={onAddClassSubmission}
              onResetSamples={onResetClassSubmissions}
              onOpenRealityCheck={() => onTabChange('check')}
            />
          )}
          {activeTab === 'forecast' && (
            <ExamForecastView
              key={activeSprint.id}
              sprint={activeSprint}
              forecasts={examForecasts}
              onAddForecast={onAddExamForecast}
              onStartMock={() => onTabChange('mock')}
            />
          )}
          {activeTab === 'mock' && (
            <MockExamView
              key={activeSprint.id}
              sprint={activeSprint}
              forecastsCount={examForecasts.length}
              onRecordMisses={onRecordMockMisses}
              onSaveForecast={onAddExamForecast}
              onOpenForecastHistory={() => onTabChange('forecast')}
            />
          )}
          {activeTab === 'pyq' && (
            <PastPaperAnalyser
              key={activeSprint.id}
              sprint={activeSprint}
              onApplyRecommendations={onApplyPyq}
              onOpenModule={(moduleId) => onOpenModule(moduleId, false)}
            />
          )}
          {activeTab === 'mistakes' && (
            <MistakeNotebook
              sprints={sprints}
              activeSprint={activeSprint}
              mistakes={mistakes}
              resolvedCount={resolvedMistakesCount}
              onCacheQuestion={onCacheMistakeQuestion}
              onRecordReview={onRecordMistakeReview}
              onDeleteMistake={onDeleteMistake}
              onOpenModule={onOpenMistakeModule}
            />
          )}
          {activeTab === 'forensics' && (
            <MistakeForensicsView key={activeSprint.id} sprint={activeSprint} mistakes={mistakes} />
          )}
          {activeTab === 'viva' && <VivaCoach key={activeSprint.id} sprint={activeSprint} />}

          {activeTab === 'panic' && (
            <OneNightMode key={activeSprint.id} sprint={activeSprint} onOpenModule={onOpenModule} />
          )}
          {activeTab === 'skip' && (
            <SkipSimulatorView
              key={activeSprint.id}
              sprint={activeSprint}
              stats={stats}
              onOpenSchedule={onGoToSchedule}
            />
          )}
          {activeTab === 'overlap' && (
            <OverlapResolverView sprints={sprints} onGoToDecomposer={onGoToDecomposer} />
          )}
          {activeTab === 'labs' && (
            <LabIntegratorView key={activeSprint.id} sprint={activeSprint} onAddLabModules={onAddLabModules} />
          )}
          {activeTab === 'stress' && <StressResetView />}

          {activeTab === 'commute' && (
            <CommuteStudyView
              key={activeSprint.id}
              sprint={activeSprint}
              commuteMinutesSaved={commuteMinutesSaved}
              onLogCommuteMinutes={onLogCommuteMinutes}
            />
          )}
          {activeTab === 'practice' && <PaperToPracticeView />}
          {activeTab === 'graph' && <ConceptGraphView key={activeSprint.id} sprint={activeSprint} />}
          {activeTab === 'diagram' && <SlideToDiagramView key={activeSprint.id} sprint={activeSprint} />}
          {activeTab === 'labreport' && <LabReportView />}

          {activeTab === 'pockets' && (
            <TimePocketView
              key={activeSprint.id}
              sprint={activeSprint}
              onLogMinutes={onLogMinutes}
              onOpenModule={onOpenModule}
              onOpenRealityCheck={onOpenRealityCheck}
            />
          )}
          {activeTab === 'groups' && <GroupPeerView key={activeSprint.id} sprint={activeSprint} />}
          {activeTab === 'bridge' && <SkillBridgeView key={activeSprint.id} sprint={activeSprint} />}
          {activeTab === 'hack' && <CampusHackView />}
          {activeTab === 'pitch' && <PitchCoachView />}

          {activeTab === 'testcases' && (
            <TestCaseFirstView key={activeSprint.id} sprint={activeSprint} />
          )}
          {activeTab === 'trace' && <CodeTraceVisualizerView />}
          {activeTab === 'spacedqueue' && (
            <SpacedRevisionQueueView
              sprints={sprints}
              activeSprint={activeSprint}
              onOpenMistakeModule={onOpenMistakeModule}
              onSwitchPrepTab={onTabChange}
            />
          )}
          {activeTab === 'cheatsheet' && (
            <CheatSheetCompactorView key={activeSprint.id} sprint={activeSprint} />
          )}
          {activeTab === 'notemerger' && <MultiSourceNoteMergerView />}
          {activeTab === 'microlesson' && (
            <DoubtMicroLessonView key={activeSprint.id} sprint={activeSprint} />
          )}
          {activeTab === 'backplan' && (
            <TimelineBackPlannerView key={activeSprint.id} sprint={activeSprint} />
          )}
          {activeTab === 'rubric' && <RubricAuditorView />}
          {activeTab === 'plainenglish' && <PlainEnglishRefinerView />}
          {activeTab === 'stresstest' && <IdeaStressTesterView />}
          {activeTab === 'handwriting' && (
            <HandwrittenGraderView key={activeSprint.id} sprint={activeSprint} />
          )}
          {activeTab === 'marks' && (
            <MarksAttendanceStrategistView
              sprints={sprints}
              activeSprint={activeSprint}
              onOpenModule={onOpenModule}
              onOpenRealityCheck={onOpenRealityCheck}
            />
          )}
          {activeTab === 'resumeproof' && (
            <MasteryProofBuilderView
              key={activeSprint.id}
              sprint={activeSprint}
              initialModuleId={activeModuleId}
            />
          )}
        </div>
      </div>
    </div>
  );
}
