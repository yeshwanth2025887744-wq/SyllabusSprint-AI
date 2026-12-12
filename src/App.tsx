import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthModal, LogoutConfirmModal } from './components/AuthModal';
import { CommandPalette } from './components/CommandPalette';
import { DecomposerView } from './components/DecomposerView';
import { JUDGE_TOUR_STEPS, JudgeTourBanner } from './components/JudgeTourBanner';
import { OverviewView } from './components/OverviewView';
import { ExamPrepView } from './components/prep/ExamPrepView';
import { ScheduleView } from './components/ScheduleView';
import { StudyStudioView } from './components/StudyStudioView';
import { TopBar } from './components/TopBar';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  completeFirebaseEmailLink,
  isIncomingEmailLinkIntent,
  isIncomingFirebaseEmailLink,
  mapFirebaseUserToProfile,
  signOutFirebase,
  syncFirebaseUserToFirestore,
} from './firebase';
import {
  createSeededClassSubmissions,
  createSeededExamForecasts,
  createSeededExplanationHistory,
} from './data/antiIllusionData';
import {
  computeCalibrationPriorityUpdate,
  findFlagshipDemoModule,
  type PriorityAdjustment,
} from './data/calibrationData';
import { SPACED_INTERVAL_DAYS } from './data/examToolsData';
import { createDefaultDemoWorkspace } from './data/presets';
import type {
  ActiveView,
  AnonymousClassSubmission,
  AuthChannel,
  AuthSessionProfile,
  CourseSprint,
  Difficulty,
  ExamForecastEntry,
  ExplanationSnapshot,
  FocusMode,
  MistakeItem,
  PrepTab,
  PyqAnalysisResult,
  QuizMissDetail,
  RephrasedQuestion,
  StudyGuide,
  StudyLanguage,
  StudyResource,
  TeachReport,
  TopicCalibration,
  WorkspaceState,
} from './types';
import { logoutSession } from './utils/api';
import {
  clearAllStudyLocalData,
  clearSessionProfile,
  createDefaultGuestProfile,
  getMemoryAuthToken,
  getPendingEmailLinkAddress,
  loadSessionProfile,
  saveSessionProfile,
  setMemoryAuthToken,
  setPendingEmailLinkAddress,
} from './utils/authStorage';
import { addDays, buildSchedulePlan, computeSprintStats, toLocalDateString } from './utils/scheduler';
import { exportWorkspaceJson, loadWorkspace, saveWorkspace } from './utils/storage';

const VALID_VIEWS: ActiveView[] = ['overview', 'decomposer', 'studio', 'schedule', 'prep'];
const VALID_PREP_TABS: PrepTab[] = [
  'check',
  'disguised',
  'nojargon',
  'whatif',
  'evolution',
  'classmap',
  'forecast',
  'mock',
  'pyq',
  'mistakes',
  'forensics',
  'viva',
  'panic',
  'skip',
  'overlap',
  'labs',
  'stress',
  'commute',
  'practice',
  'graph',
  'diagram',
  'labreport',
  'pockets',
  'groups',
  'bridge',
  'hack',
  'pitch',
  'testcases',
  'trace',
  'cheatsheet',
  'notemerger',
  'microlesson',
  'plainenglish',
  'rubric',
  'backplan',
  'spacedqueue',
  'stresstest',
  'handwriting',
  'marks',
  'resumeproof',
];

function parseHash(): { view: ActiveView; prepTab: PrepTab } {
  const cleaned = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  const [rawView, rawSub] = cleaned.split('/');
  const view = VALID_VIEWS.includes(rawView as ActiveView) ? (rawView as ActiveView) : 'overview';
  const prepTab = VALID_PREP_TABS.includes(rawSub as PrepTab) ? (rawSub as PrepTab) : 'check';
  return { view, prepTab };
}

export default function App() {
  const initial = parseHash();
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    loadWorkspace(createDefaultDemoWorkspace),
  );
  const [activeView, setActiveView] = useState<ActiveView>(initial.view);
  const [prepTab, setPrepTab] = useState<PrepTab>(initial.prepTab);
  const [missedDayOffsets, setMissedDayOffsets] = useState<Record<string, number>>({});
  const [cramSignal, setCramSignal] = useState<{ nonce: number; enabled: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [session, setSession] = useState<AuthSessionProfile | null>(
    () => loadSessionProfile() ?? createDefaultGuestProfile(),
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialChannel, setAuthInitialChannel] = useState<AuthChannel | undefined>(undefined);
  const [pendingEmailLinkCompletion, setPendingEmailLinkCompletion] = useState(false);
  const [authLogoutBanner, setAuthLogoutBanner] = useState<'kept' | 'wiped' | null>(null);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const skipNextWorkspaceSaveRef = useRef(false);

  useEffect(() => {
    if (skipNextWorkspaceSaveRef.current) {
      skipNextWorkspaceSaveRef.current = false;
      return;
    }
    saveWorkspace(workspace);
  }, [workspace]);

  // Firebase Auth listener + incoming Passwordless Email Link completion
  useEffect(() => {
    let handledIncomingLink = false;
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        const profile = mapFirebaseUserToProfile(firebaseUser);
        saveSessionProfile(profile);
        setSession(profile);
        void syncFirebaseUserToFirestore(firebaseUser).catch(() => {
          // Non-blocking sync; structured error already logged by handleFirestoreError
        });
      }

      if (!handledIncomingLink && isIncomingFirebaseEmailLink()) {
        handledIncomingLink = true;
        const shouldLink =
          isIncomingEmailLinkIntent() &&
          Boolean(firebaseUser?.phoneNumber) &&
          !firebaseUser?.email;
        const remembered = getPendingEmailLinkAddress();

        if (remembered) {
          void completeFirebaseEmailLink(remembered, shouldLink)
            .then(({ credential, linked }) => {
              setPendingEmailLinkAddress(null);
              const profile = mapFirebaseUserToProfile(
                credential.user,
                linked ? 'firebase_phone' : 'firebase_email_link',
              );
              saveSessionProfile(profile);
              setSession(profile);
              setNotice(
                linked
                  ? `Email verified and linked to your SMS account (${profile.maskedIdentifier}).`
                  : `Signed in via Firebase Email Link as ${profile.maskedIdentifier}.`,
              );
              return syncFirebaseUserToFirestore(
                credential.user,
                linked ? 'firebase_phone' : 'firebase_email_link',
              ).catch(() => undefined);
            })
            .catch(() => {
              setPendingEmailLinkCompletion(true);
              setAuthInitialChannel('email');
              setAuthModalOpen(true);
            });
        } else {
          setPendingEmailLinkCompletion(true);
          setAuthInitialChannel('email');
          setAuthModalOpen(true);
        }
      }
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHash();
      setActiveView(parsed.view);
      if (parsed.view === 'prep') setPrepTab(parsed.prepTab);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const navigate = useCallback(
    (view: ActiveView, nextPrepTab?: PrepTab) => {
      const resolvedPrep = nextPrepTab ?? prepTab;
      setActiveView(view);
      if (nextPrepTab) setPrepTab(nextPrepTab);
      const targetHash = view === 'prep' ? `#prep/${resolvedPrep}` : `#${view}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [prepTab],
  );

  const activeSprint = useMemo<CourseSprint | null>(() => {
    if (workspace.sprints.length === 0) return null;
    return workspace.sprints.find((s) => s.id === workspace.activeSprintId) ?? workspace.sprints[0];
  }, [workspace.sprints, workspace.activeSprintId]);

  const activeMissedOffset = activeSprint ? (missedDayOffsets[activeSprint.id] ?? 0) : 0;

  const stats = useMemo(() => (activeSprint ? computeSprintStats(activeSprint) : null), [activeSprint]);
  const baseSchedule = useMemo(
    () => (activeSprint ? buildSchedulePlan(activeSprint, 0) : null),
    [activeSprint],
  );
  const schedule = useMemo(
    () => (activeSprint ? buildSchedulePlan(activeSprint, activeMissedOffset) : null),
    [activeSprint, activeMissedOffset],
  );

  const dueMistakesCount = useMemo(() => {
    const today = toLocalDateString();
    return workspace.mistakes.filter((m) => m.nextReviewDate <= today).length;
  }, [workspace.mistakes]);

  const updateActiveSprint = useCallback((updater: (sprint: CourseSprint) => CourseSprint) => {
    setWorkspace((prev) => ({
      ...prev,
      sprints: prev.sprints.map((s) => (s.id === prev.activeSprintId ? updater(s) : s)),
    }));
  }, []);

  const handleSelectSprint = useCallback((sprintId: string) => {
    setWorkspace((prev) => {
      const target = prev.sprints.find((s) => s.id === sprintId);
      if (!target) return prev;
      const firstOpen = [...target.modules]
        .filter((m) => !m.completed)
        .sort((a, b) => b.priority - a.priority)[0];
      return {
        ...prev,
        activeSprintId: sprintId,
        activeModuleId: firstOpen?.id ?? target.modules[0]?.id ?? null,
      };
    });
  }, []);

  const handleDeleteSprint = useCallback((sprintId: string) => {
    setWorkspace((prev) => {
      const remaining = prev.sprints.filter((s) => s.id !== sprintId);
      const remainingMistakes = prev.mistakes.filter((m) => m.sprintId !== sprintId);
      if (remaining.length === 0) {
        return {
          ...prev,
          sprints: [],
          activeSprintId: '',
          activeModuleId: null,
          mistakes: remainingMistakes,
        };
      }
      const nextActive =
        prev.activeSprintId === sprintId
          ? remaining[0]
          : remaining.find((s) => s.id === prev.activeSprintId) ?? remaining[0];
      return {
        ...prev,
        sprints: remaining,
        activeSprintId: nextActive.id,
        activeModuleId: nextActive.modules.some((m) => m.id === prev.activeModuleId)
          ? prev.activeModuleId
          : (nextActive.modules[0]?.id ?? null),
        mistakes: remainingMistakes,
      };
    });
    setNotice('Course sprint removed.');
  }, []);

  const handleSprintCreated = useCallback(
    (sprint: CourseSprint) => {
      const firstPriority = [...sprint.modules].sort((a, b) => b.priority - a.priority)[0];
      setWorkspace((prev) => ({
        ...prev,
        sprints: [sprint, ...prev.sprints],
        activeSprintId: sprint.id,
        activeModuleId: firstPriority?.id ?? sprint.modules[0]?.id ?? null,
      }));
      navigate('overview');
      setNotice(`Created ${sprint.courseCode} with ${sprint.modules.length} prioritized modules.`);
    },
    [navigate],
  );

  const handleOpenModule = useCallback(
    (moduleId: string, openInCram = false) => {
      setWorkspace((prev) => ({ ...prev, activeModuleId: moduleId }));
      setCramSignal({ nonce: Date.now(), enabled: openInCram });
      navigate('studio');
    },
    [navigate],
  );

  const handleOpenMistakeModule = useCallback(
    (sprintId: string, moduleId: string) => {
      setWorkspace((prev) => ({
        ...prev,
        activeSprintId: sprintId,
        activeModuleId: moduleId,
      }));
      setCramSignal({ nonce: Date.now(), enabled: false });
      navigate('studio');
    },
    [navigate],
  );

  const handleSelectModuleInStudio = useCallback((moduleId: string) => {
    setWorkspace((prev) => ({ ...prev, activeModuleId: moduleId }));
  }, []);

  const handleOpenRealityCheck = useCallback(
    (moduleId?: string) => {
      if (moduleId) {
        setWorkspace((prev) => ({ ...prev, activeModuleId: moduleId }));
      } else if (activeSprint && !activeSprint.modules.some((m) => m.id === workspace.activeModuleId)) {
        const fallback = findFlagshipDemoModule(activeSprint.modules);
        if (fallback) {
          setWorkspace((prev) => ({ ...prev, activeModuleId: fallback.id }));
        }
      }
      navigate('prep', 'check');
    },
    [activeSprint, workspace.activeModuleId, navigate],
  );

  const handleToggleComplete = useCallback(
    (moduleId: string) => {
      updateActiveSprint((sprint) => ({
        ...sprint,
        modules: sprint.modules.map((m) =>
          m.id === moduleId ? { ...m, completed: !m.completed } : m,
        ),
      }));
    },
    [updateActiveSprint],
  );

  const handleAddQuickModule = useCallback(
    (input: { title: string; unit: string; estimatedHours: number; difficulty: Difficulty }) => {
      updateActiveSprint((sprint) => {
        const nextId = `${sprint.id}-m-${Date.now().toString(36)}`;
        const priority = input.difficulty === 'Hard' ? 90 : input.difficulty === 'Medium' ? 82 : 74;
        return {
          ...sprint,
          modules: [
            ...sprint.modules,
            {
              id: nextId,
              title: input.title,
              unit: input.unit,
              summary: `Focused revision, core rules, and worked exam questions for ${input.title}.`,
              estimatedHours: input.estimatedHours,
              difficulty: input.difficulty,
              priority,
              sessionType: 'Concept',
              keyTerms: [input.title],
              completed: false,
              masteryScore: null,
              quizAttempts: 0,
              lastQuizScore: null,
              minutesSpent: 0,
            },
          ],
        };
      });
      setNotice(`Added "${input.title}" to your sprint.`);
    },
    [updateActiveSprint],
  );

  const handleDeleteModule = useCallback((moduleId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      sprints: prev.sprints.map((s) =>
        s.id === prev.activeSprintId
          ? { ...s, modules: s.modules.filter((m) => m.id !== moduleId) }
          : s,
      ),
      activeModuleId: prev.activeModuleId === moduleId ? null : prev.activeModuleId,
      mistakes: prev.mistakes.filter((m) => m.moduleId !== moduleId),
    }));
  }, []);

  const handleSaveGuide = useCallback(
    (moduleId: string, guide: StudyGuide, language: StudyLanguage) => {
      updateActiveSprint((sprint) => ({
        ...sprint,
        modules: sprint.modules.map((m) => {
          if (m.id !== moduleId) return m;
          return {
            ...m,
            studyGuide: language === 'english' ? guide : (m.studyGuide ?? guide),
            localizedGuides: {
              ...(m.localizedGuides ?? {}),
              [language]: guide,
            },
          };
        }),
      }));
    },
    [updateActiveSprint],
  );

  const handleSaveModuleResources = useCallback(
    (moduleId: string, resources: StudyResource[]) => {
      updateActiveSprint((sprint) => ({
        ...sprint,
        modules: sprint.modules.map((m) => (m.id === moduleId ? { ...m, resources } : m)),
      }));
      setNotice('Updated free study resource pointers for this topic.');
    },
    [updateActiveSprint],
  );

  const handleAddBatchModules = useCallback(
    (
      items: Array<{ title: string; unit: string; estimatedHours: number; difficulty: Difficulty; summary: string }>,
    ) => {
      if (items.length === 0) return;
      const stamp = Date.now().toString(36);
      updateActiveSprint((sprint) => ({
        ...sprint,
        modules: [
          ...sprint.modules,
          ...items.map((item, idx) => ({
            id: `${sprint.id}-lab-${stamp}-${idx}`,
            title: item.title,
            unit: item.unit || 'Lab',
            summary: item.summary,
            estimatedHours: item.estimatedHours,
            difficulty: item.difficulty,
            priority: item.difficulty === 'Hard' ? 88 : item.difficulty === 'Medium' ? 80 : 72,
            sessionType: 'Lab & Proof' as const,
            keyTerms: [item.title],
            completed: false,
            masteryScore: null,
            quizAttempts: 0,
            lastQuizScore: null,
            minutesSpent: 0,
          })),
        ],
      }));
      setNotice(`Added ${items.length} lab experiment${items.length === 1 ? '' : 's'} into your sprint schedule.`);
    },
    [updateActiveSprint],
  );

  const handleRecordQuizScore = useCallback(
    (moduleId: string, scorePercent: number, misses: QuizMissDetail[]) => {
      const today = toLocalDateString();
      const tomorrow = addDays(today, SPACED_INTERVAL_DAYS[0]);

      setWorkspace((prev) => {
        const sprint = prev.sprints.find((s) => s.id === prev.activeSprintId);
        const mod = sprint?.modules.find((m) => m.id === moduleId);
        const nextMistakes = [...prev.mistakes];

        if (sprint && mod && misses.length > 0) {
          for (const miss of misses) {
            const norm = miss.prompt.trim().toLowerCase();
            const existingIdx = nextMistakes.findIndex(
              (item) => item.moduleId === moduleId && item.originalPrompt.trim().toLowerCase() === norm,
            );
            if (existingIdx >= 0) {
              nextMistakes[existingIdx] = {
                ...nextMistakes[existingIdx],
                userAttempt: miss.userAttempt,
                stageIndex: 0,
                consecutiveCorrect: 0,
                nextReviewDate: tomorrow,
                cachedFreshQuestion: undefined,
              };
            } else {
              const card: MistakeItem = {
                id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                sprintId: sprint.id,
                courseCode: sprint.courseCode,
                moduleId: mod.id,
                moduleTitle: mod.title,
                originalPrompt: miss.prompt,
                correctSummary: miss.correctSummary,
                explanation: miss.explanation,
                userAttempt: miss.userAttempt,
                stageIndex: 0,
                consecutiveCorrect: 0,
                nextReviewDate: tomorrow,
                createdAt: today,
              };
              nextMistakes.unshift(card);
            }
          }
        }

        return {
          ...prev,
          sprints: prev.sprints.map((s) =>
            s.id !== prev.activeSprintId
              ? s
              : {
                  ...s,
                  modules: s.modules.map((m) => {
                    if (m.id !== moduleId) return m;
                    const nextBest =
                      m.masteryScore === null ? scorePercent : Math.max(m.masteryScore, scorePercent);
                    return {
                      ...m,
                      masteryScore: nextBest,
                      lastQuizScore: scorePercent,
                      quizAttempts: m.quizAttempts + 1,
                      completed: m.completed || scorePercent >= 80,
                    };
                  }),
                },
          ),
          mistakes: nextMistakes,
        };
      });

      const missSuffix =
        misses.length > 0
          ? ` ${misses.length} missed question${misses.length === 1 ? '' : 's'} added to Mistake Notebook.`
          : '';
      setNotice(
        scorePercent >= 80
          ? `Quiz saved (${scorePercent}%). Module marked complete.${missSuffix}`
          : `Quiz saved (${scorePercent}%). Readiness updated.${missSuffix}`,
      );
    },
    [],
  );

  const handleCompleteCalibration = useCallback(
    (
      moduleId: string,
      calibration: TopicCalibration,
      misses: QuizMissDetail[],
    ): PriorityAdjustment | null => {
      const targetMod = activeSprint?.modules.find((m) => m.id === moduleId);
      if (!activeSprint || !targetMod) return null;

      const adjustment = computeCalibrationPriorityUpdate(targetMod, calibration);
      const today = toLocalDateString();
      const tomorrow = addDays(today, SPACED_INTERVAL_DAYS[0]);
      const savedCalibration: TopicCalibration = {
        ...calibration,
        reopenedFromCompleted: adjustment.reopened,
      };

      setWorkspace((prev) => {
        const sprint = prev.sprints.find((s) => s.id === prev.activeSprintId);
        const mod = sprint?.modules.find((m) => m.id === moduleId);
        const nextMistakes = [...prev.mistakes];

        if (sprint && mod && misses.length > 0) {
          for (const miss of misses) {
            const norm = miss.prompt.trim().toLowerCase();
            const existingIdx = nextMistakes.findIndex(
              (item) =>
                item.moduleId === moduleId &&
                item.originalPrompt.trim().toLowerCase() === norm,
            );
            if (existingIdx >= 0) {
              nextMistakes[existingIdx] = {
                ...nextMistakes[existingIdx],
                userAttempt: miss.userAttempt,
                stageIndex: 0,
                consecutiveCorrect: 0,
                nextReviewDate: tomorrow,
                cachedFreshQuestion: undefined,
              };
            } else {
              nextMistakes.unshift({
                id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                sprintId: sprint.id,
                courseCode: sprint.courseCode,
                moduleId: mod.id,
                moduleTitle: mod.title,
                originalPrompt: miss.prompt,
                correctSummary: miss.correctSummary,
                explanation: miss.explanation,
                userAttempt: miss.userAttempt,
                stageIndex: 0,
                consecutiveCorrect: 0,
                nextReviewDate: tomorrow,
                createdAt: today,
              });
            }
          }
        }

        return {
          ...prev,
          sprints: prev.sprints.map((s) =>
            s.id !== prev.activeSprintId
              ? s
              : {
                  ...s,
                  modules: s.modules.map((m) => {
                    if (m.id !== moduleId) return m;
                    return {
                      ...m,
                      basePriority: adjustment.basePriority,
                      priority: adjustment.newPriority,
                      priorityReason: adjustment.reason,
                      completed: adjustment.reopened ? false : m.completed,
                      calibration: savedCalibration,
                    };
                  }),
                },
          ),
          mistakes: nextMistakes,
        };
      });

      setNotice(
        adjustment.movedUp
          ? `"${targetMod.title}" flagged overconfident — moved up your study plan and schedule.`
          : `Saved calibration for "${targetMod.title}" (${calibration.demonstratedScore}% proved vs ${calibration.claimedConfidence}% claimed).`,
      );
      return adjustment;
    },
    [activeSprint],
  );

  const handleSaveTeachReport = useCallback(
    (moduleId: string, report: TeachReport) => {
      updateActiveSprint((sprint) => ({
        ...sprint,
        modules: sprint.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const existing = m.calibration ?? {
            status: report.clarityScore >= 75 && report.caughtMisconception ? ('proven' as const) : ('shaky' as const),
            claimedConfidence: 70,
            demonstratedScore: report.clarityScore,
            illusionScore: 70 - report.clarityScore,
            testedAt: toLocalDateString(),
            source: report.source,
            questionsCorrect: 0,
            totalQuestions: 0,
            summaryNote: report.feedback,
          };
          return {
            ...m,
            calibration: {
              ...existing,
              teachReport: report,
            },
          };
        }),
      }));
      setNotice(
        report.caughtMisconception
          ? `Teach check saved (${report.clarityScore}% clarity — misconception caught).`
          : `Teach check saved (${report.clarityScore}% clarity — revisit the junior’s misconception before exam day).`,
      );
    },
    [updateActiveSprint],
  );

  const handleScheduleKeepRetest = useCallback(
    (
      moduleId: string,
      retest: { nextRetestDate: string; retestReason: string; retestIntervalDays: number; sm2IntervalDays: number },
    ) => {
      updateActiveSprint((sprint) => ({
        ...sprint,
        modules: sprint.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const base = m.calibration ?? {
            status: 'shaky' as const,
            claimedConfidence: 60,
            demonstratedScore: m.masteryScore ?? 0,
            illusionScore: 60 - (m.masteryScore ?? 0),
            testedAt: toLocalDateString(),
            source: 'offline' as const,
            questionsCorrect: 0,
            totalQuestions: 0,
            summaryNote: retest.retestReason,
          };
          return {
            ...m,
            calibration: {
              ...base,
              nextRetestDate: retest.nextRetestDate,
              retestReason: retest.retestReason,
              retestIntervalDays: retest.retestIntervalDays,
              sm2IntervalDays: retest.sm2IntervalDays,
            },
          };
        }),
      }));
      setNotice(`Scheduled retest for ${retest.nextRetestDate}.`);
    },
    [updateActiveSprint],
  );

  const explanationHistory = useMemo(
    () => workspace.explanationHistory ?? createSeededExplanationHistory(),
    [workspace.explanationHistory],
  );
  const examForecasts = useMemo(
    () => workspace.examForecasts ?? createSeededExamForecasts(),
    [workspace.examForecasts],
  );
  const classSubmissions = useMemo(
    () => workspace.classSubmissions ?? createSeededClassSubmissions(),
    [workspace.classSubmissions],
  );

  const handleSaveExplanation = useCallback((entry: Omit<ExplanationSnapshot, 'id'>) => {
    const next: ExplanationSnapshot = {
      ...entry,
      id: `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    };
    setWorkspace((prev) => ({
      ...prev,
      explanationHistory: [...(prev.explanationHistory ?? createSeededExplanationHistory()), next],
    }));
    setNotice(
      entry.source === 'nojargon'
        ? `Saved plain-English draft for “${entry.topicTitle}” to Past vs. present.`
        : `Saved today’s snapshot for “${entry.topicTitle}”.`,
    );
  }, []);

  const handleAddExamForecast = useCallback((entry: Omit<ExamForecastEntry, 'id'>) => {
    const next: ExamForecastEntry = {
      ...entry,
      id: `fc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    };
    setWorkspace((prev) => ({
      ...prev,
      examForecasts: [...(prev.examForecasts ?? createSeededExamForecasts()), next],
    }));
    const gap = next.predictedPercent - next.actualPercent;
    setNotice(
      `Saved forecast: predicted ${next.predictedPercent}%, actual ${next.actualPercent}% (${gap > 0 ? `+${gap}` : gap} pts).`,
    );
  }, []);

  const handleAddClassSubmission = useCallback((submission: AnonymousClassSubmission) => {
    setWorkspace((prev) => ({
      ...prev,
      classSubmissions: [...(prev.classSubmissions ?? createSeededClassSubmissions()), submission],
    }));
  }, []);

  const handleResetClassSubmissions = useCallback(() => {
    setWorkspace((prev) => ({
      ...prev,
      classSubmissions: createSeededClassSubmissions(),
    }));
  }, []);

  const handleRecordMockMisses = useCallback(
    (items: Array<{ moduleId: string; miss: QuizMissDetail }>) => {
      if (items.length === 0) return;
      const today = toLocalDateString();
      const tomorrow = addDays(today, SPACED_INTERVAL_DAYS[0]);
      setWorkspace((prev) => {
        const sprint = prev.sprints.find((s) => s.id === prev.activeSprintId);
        if (!sprint) return prev;
        const nextMistakes = [...prev.mistakes];
        for (const { moduleId, miss } of items) {
          const mod = sprint.modules.find((m) => m.id === moduleId) ?? sprint.modules[0];
          if (!mod) continue;
          const norm = miss.prompt.trim().toLowerCase();
          if (
            nextMistakes.some(
              (m) => m.moduleId === mod.id && m.originalPrompt.trim().toLowerCase() === norm,
            )
          ) {
            continue;
          }
          nextMistakes.unshift({
            id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            sprintId: sprint.id,
            courseCode: sprint.courseCode,
            moduleId: mod.id,
            moduleTitle: mod.title,
            originalPrompt: miss.prompt,
            correctSummary: miss.correctSummary,
            explanation: miss.explanation,
            userAttempt: miss.userAttempt,
            stageIndex: 0,
            consecutiveCorrect: 0,
            nextReviewDate: tomorrow,
            createdAt: today,
          });
        }
        return { ...prev, mistakes: nextMistakes };
      });
      setNotice(`Saved ${items.length} missed mock question${items.length === 1 ? '' : 's'} to your Mistake Notebook.`);
    },
    [],
  );

  const handleApplyPyq = useCallback(
    (result: PyqAnalysisResult) => {
      const recMap = new Map(result.recommendations.map((r) => [r.moduleId, r]));
      updateActiveSprint((sprint) => ({
        ...sprint,
        lastPyqSummary: result.paperSummary,
        modules: sprint.modules.map((m) => {
          const rec = recMap.get(m.id);
          if (!rec) return m;
          const delta = rec.suggestedPriority - m.priority;
          const sign = delta > 0 ? `+${delta}` : String(delta);
          return {
            ...m,
            basePriority: m.basePriority ?? m.priority,
            priority: rec.suggestedPriority,
            pyqFrequency: rec.frequency,
            pyqMarks: rec.totalMarks,
            priorityReason: delta === 0 ? rec.reason : `Priority ${m.priority} → ${rec.suggestedPriority} (${sign}): ${rec.reason}`,
          };
        }),
      }));
      setNotice('Updated module priorities and reflowed your schedule using past-paper weightage.');
    },
    [updateActiveSprint],
  );

  const handleCacheMistakeQuestion = useCallback((mistakeId: string, q: RephrasedQuestion) => {
    setWorkspace((prev) => ({
      ...prev,
      mistakes: prev.mistakes.map((m) => (m.id === mistakeId ? { ...m, cachedFreshQuestion: q } : m)),
    }));
  }, []);

  const handleRecordMistakeReview = useCallback((mistakeId: string, correct: boolean) => {
    const today = toLocalDateString();
    let graduated = false;
    let nextDays = 1;

    setWorkspace((prev) => {
      const target = prev.mistakes.find((m) => m.id === mistakeId);
      if (!target) return prev;

      if (correct && target.consecutiveCorrect + 1 >= 2) {
        graduated = true;
        return {
          ...prev,
          mistakes: prev.mistakes.filter((m) => m.id !== mistakeId),
          resolvedMistakesCount: prev.resolvedMistakesCount + 1,
        };
      }

      const nextStage: 0 | 1 | 2 = correct
        ? (Math.min(2, target.stageIndex + 1) as 0 | 1 | 2)
        : 0;
      nextDays = SPACED_INTERVAL_DAYS[nextStage];

      return {
        ...prev,
        mistakes: prev.mistakes.map((m) =>
          m.id !== mistakeId
            ? m
            : {
                ...m,
                stageIndex: nextStage,
                consecutiveCorrect: correct ? m.consecutiveCorrect + 1 : 0,
                nextReviewDate: addDays(today, nextDays),
                lastReviewedAt: today,
                cachedFreshQuestion: undefined,
              },
        ),
      };
    });

    setNotice(
      graduated
        ? 'Two correct answers in a row — concept graduated and cleared from your Mistake Notebook.'
        : correct
          ? `Nice recall (1/2 streak). Scheduled again in ${nextDays} day${nextDays === 1 ? '' : 's'}.`
          : 'Streak reset to 0/2 — scheduled back tomorrow with a fresh angle.',
    );
  }, []);

  const handleDeleteMistake = useCallback((mistakeId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      mistakes: prev.mistakes.filter((m) => m.id !== mistakeId),
    }));
  }, []);

  const handleLogMinutes = useCallback(
    (moduleId: string, minutes: number) => {
      if (minutes <= 0) return;
      updateActiveSprint((sprint) => ({
        ...sprint,
        modules: sprint.modules.map((m) =>
          m.id === moduleId ? { ...m, minutesSpent: m.minutesSpent + minutes } : m,
        ),
      }));
    },
    [updateActiveSprint],
  );

  const handleAddCommuteMinutes = useCallback((minutes: number) => {
    if (minutes <= 0) return;
    setWorkspace((prev) => {
      const targetId = prev.activeModuleId;
      return {
        ...prev,
        commuteMinutesSaved: (prev.commuteMinutesSaved ?? 0) + minutes,
        sprints: prev.sprints.map((s) => {
          if (s.id !== prev.activeSprintId) return s;
          const modId = targetId && s.modules.some((m) => m.id === targetId) ? targetId : s.modules[0]?.id;
          if (!modId) return s;
          return {
            ...s,
            modules: s.modules.map((m) =>
              m.id === modId ? { ...m, minutesSpent: m.minutesSpent + minutes } : m,
            ),
          };
        }),
      };
    });
    setNotice(`Logged +${minutes} commute study minutes.`);
  }, []);

  const handleSaveDailyCommitment = useCallback((text: string) => {
    const today = toLocalDateString();
    const yesterday = addDays(today, -1);
    setWorkspace((prev) => {
      const prevStreak = prev.streakDays ?? 0;
      const nextStreak =
        prev.lastActiveDate === today
          ? Math.max(1, prevStreak)
          : prev.lastActiveDate === yesterday
            ? prevStreak + 1
            : 1;
      return {
        ...prev,
        streakDays: nextStreak,
        lastActiveDate: today,
        dailyCommitment: { date: today, text },
      };
    });
    setNotice('Saved today’s study focus.');
  }, []);

  const handleUpdateScheduleSettings = useCallback(
    (patch: {
      examDate?: string;
      dailyHours?: number;
      focusMode?: FocusMode;
      afterCollegeStartHour?: number;
      holidays?: string[];
    }) => {
      updateActiveSprint((sprint) => ({
        ...sprint,
        ...patch,
      }));
    },
    [updateActiveSprint],
  );

  const handleShiftMissedDay = useCallback(
    (nextOffset: number) => {
      if (!activeSprint) return;
      setMissedDayOffsets((prev) => ({ ...prev, [activeSprint.id]: Math.max(0, nextOffset) }));
    },
    [activeSprint],
  );

  const handleLoadDemo = useCallback(() => {
    setWorkspace({
      ...createDefaultDemoWorkspace(),
      explanationHistory: createSeededExplanationHistory(),
      examForecasts: createSeededExamForecasts(),
      classSubmissions: createSeededClassSubmissions(),
    });
    setMissedDayOffsets({});
    setNotice('Loaded sample sprints, calibration states, seeded baselines, class cohort samples, and forecast history.');
  }, []);

  const handleExportJson = useCallback(() => {
    exportWorkspaceJson(workspace);
    setNotice('Exported study plan snapshot as JSON.');
  }, [workspace]);

  const handleResetWorkspace = useCallback(() => {
    setWorkspace({
      version: 1,
      sprints: [],
      activeSprintId: '',
      activeModuleId: null,
      mistakes: [],
      resolvedMistakesCount: 0,
    });
    setMissedDayOffsets({});
    setNotice('Cleared all saved study plans and mistakes from this browser.');
  }, []);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState<number | null>(null);

  const handleOpenAuthModal = useCallback((preferredChannel?: AuthChannel) => {
    setAuthLogoutBanner(null);
    setPendingEmailLinkCompletion(false);
    setAuthInitialChannel(preferredChannel);
    setAuthModalOpen(true);
  }, []);

  const handleAuthenticated = useCallback(
    (profile: AuthSessionProfile, token: string | null, customNotice?: string) => {
      setMemoryAuthToken(token);
      saveSessionProfile(profile);
      setSession(profile);
      setAuthModalOpen(false);
      setPendingEmailLinkCompletion(false);
      setAuthInitialChannel(undefined);
      setAuthLogoutBanner(null);
      if (profile.method === 'guest' && workspace.sprints.length === 0) {
        setWorkspace({
          ...createDefaultDemoWorkspace(),
          explanationHistory: createSeededExplanationHistory(),
          examForecasts: createSeededExamForecasts(),
          classSubmissions: createSeededClassSubmissions(),
        });
        setMissedDayOffsets({});
        setNotice(customNotice ?? 'Signed in as Guest Demo with sample sprints ready.');
        return;
      }
      setNotice(
        customNotice ??
          (profile.method === 'guest'
            ? 'Continuing as Guest Demo. All saved study tools are ready.'
            : `Signed in as ${profile.maskedIdentifier}.`),
      );
    },
    [workspace.sprints.length],
  );

  const handleConfirmLogout = useCallback(async (wipeLocalData: boolean) => {
    const activeToken = getMemoryAuthToken();
    await Promise.all([
      logoutSession(activeToken),
      auth.currentUser ? signOutFirebase().catch(() => undefined) : Promise.resolve(),
    ]);
    setMemoryAuthToken(null);
    clearSessionProfile();
    setSession(null);
    setLogoutModalOpen(false);
    setTourStepIndex(null);

    if (wipeLocalData) {
      skipNextWorkspaceSaveRef.current = true;
      clearAllStudyLocalData();
      setWorkspace({
        version: 1,
        sprints: [],
        activeSprintId: '',
        activeModuleId: null,
        mistakes: [],
        resolvedMistakesCount: 0,
      });
      setMissedDayOffsets({});
      setAuthLogoutBanner('wiped');
      setNotice('Logged out and cleared local study data from this browser.');
    } else {
      setAuthLogoutBanner('kept');
      setNotice('Logged out. Your local study data stayed safely in this browser.');
    }
    setAuthInitialChannel(undefined);
    setPendingEmailLinkCompletion(false);
    setAuthModalOpen(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleGoToTourStep = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(JUDGE_TOUR_STEPS.length - 1, index));
      const step = JUDGE_TOUR_STEPS[clamped];
      setTourStepIndex(clamped);
      navigate(step.view, step.prepTab);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate],
  );

  const handleStartJudgeTour = useCallback(() => {
    if (tourStepIndex !== null) {
      setTourStepIndex(null);
      return;
    }
    if (workspace.sprints.length === 0) {
      handleLoadDemo();
    }
    handleGoToTourStep(0);
  }, [tourStepIndex, workspace.sprints.length, handleLoadDemo, handleGoToTourStep]);

  const handleTurnIntoProof = useCallback(
    (moduleId: string) => {
      setWorkspace((prev) => ({ ...prev, activeModuleId: moduleId }));
      navigate('prep', 'resumeproof');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate],
  );

  const handleCommandRoute = useCallback(
    (target: {
      view: ActiveView;
      prepTab?: PrepTab;
      sprintId?: string;
      moduleId?: string;
      notice?: string;
    }) => {
      if (target.sprintId || target.moduleId) {
        setWorkspace((prev) => {
          const nextSprintId = target.sprintId ?? prev.activeSprintId;
          const nextSprint = prev.sprints.find((s) => s.id === nextSprintId);
          return {
            ...prev,
            activeSprintId: nextSprintId,
            activeModuleId: target.moduleId ?? nextSprint?.modules[0]?.id ?? prev.activeModuleId,
          };
        });
      }
      if (target.notice) {
        setNotice(target.notice);
      }
      navigate(target.view, target.prepTab);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate],
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F8FA] text-[#101828]">
      <TopBar
        activeView={activeView}
        tourActive={tourStepIndex !== null}
        session={session}
        onNavigate={(view) => navigate(view)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onStartJudgeTour={handleStartJudgeTour}
        onOpenAuth={handleOpenAuthModal}
        onRequestLogout={() => setLogoutModalOpen(true)}
      />

      <main className={`mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8 ${tourStepIndex !== null ? 'pb-48' : ''}`}>
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="no-print mb-6 flex items-center justify-between gap-4 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-sm text-[#1E3A8A]"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeView === 'overview' && (
          <OverviewView
            sprints={workspace.sprints}
            activeSprint={activeSprint}
            stats={stats}
            schedule={schedule}
            dueMistakesCount={dueMistakesCount}
            streakDays={workspace.streakDays ?? 0}
            dailyCommitment={workspace.dailyCommitment}
            onSaveDailyCommitment={handleSaveDailyCommitment}
            onSelectSprint={handleSelectSprint}
            onDeleteSprint={handleDeleteSprint}
            onOpenModule={(id) => handleOpenModule(id, false)}
            onToggleComplete={handleToggleComplete}
            onAddQuickModule={handleAddQuickModule}
            onDeleteModule={handleDeleteModule}
            onGoToDecomposer={() => navigate('decomposer')}
            onGoToSchedule={() => navigate('schedule')}
            onOpenPrepTab={(tab) => navigate('prep', tab)}
            onOpenRealityCheck={handleOpenRealityCheck}
            onTurnIntoProof={handleTurnIntoProof}
            onLoadDemo={handleLoadDemo}
            onExportJson={handleExportJson}
            onResetWorkspace={handleResetWorkspace}
          />
        )}

        {activeView === 'decomposer' && (
          <DecomposerView onSprintCreated={handleSprintCreated} />
        )}

        {activeView === 'studio' && (
          <StudyStudioView
            sprint={activeSprint}
            activeModuleId={workspace.activeModuleId}
            cramSignal={cramSignal}
            onSelectModule={handleSelectModuleInStudio}
            onSaveGuide={handleSaveGuide}
            onSaveResources={handleSaveModuleResources}
            onToggleComplete={handleToggleComplete}
            onRecordQuizScore={handleRecordQuizScore}
            onLogMinutes={handleLogMinutes}
            onOpenRealityCheck={handleOpenRealityCheck}
            onGoToDecomposer={() => navigate('decomposer')}
          />
        )}

        {activeView === 'schedule' && (
          <ScheduleView
            sprint={activeSprint}
            stats={stats}
            schedule={schedule}
            baseSchedule={baseSchedule}
            missedDayOffset={activeMissedOffset}
            onShiftMissedDay={handleShiftMissedDay}
            onUpdateSettings={handleUpdateScheduleSettings}
            onOpenModule={(id) => handleOpenModule(id, false)}
            onToggleComplete={handleToggleComplete}
            onGoToDecomposer={() => navigate('decomposer')}
          />
        )}

        {activeView === 'prep' && (
          <ExamPrepView
            sprints={workspace.sprints}
            activeSprint={activeSprint}
            stats={stats}
            activeModuleId={workspace.activeModuleId}
            activeTab={prepTab}
            mistakes={workspace.mistakes}
            resolvedMistakesCount={workspace.resolvedMistakesCount}
            commuteMinutesSaved={workspace.commuteMinutesSaved ?? 0}
            explanationHistory={explanationHistory}
            examForecasts={examForecasts}
            classSubmissions={classSubmissions}
            onSaveExplanation={handleSaveExplanation}
            onAddExamForecast={handleAddExamForecast}
            onAddClassSubmission={handleAddClassSubmission}
            onResetClassSubmissions={handleResetClassSubmissions}
            onTabChange={(tab) => navigate('prep', tab)}
            onSelectSprint={handleSelectSprint}
            onSelectModule={handleSelectModuleInStudio}
            onCompleteCalibration={handleCompleteCalibration}
            onSaveTeachReport={handleSaveTeachReport}
            onScheduleKeepRetest={handleScheduleKeepRetest}
            onRecordMockMisses={handleRecordMockMisses}
            onApplyPyq={handleApplyPyq}
            onAddLabModules={handleAddBatchModules}
            onLogCommuteMinutes={handleAddCommuteMinutes}
            onLogMinutes={handleLogMinutes}
            onOpenModule={handleOpenModule}
            onOpenRealityCheck={handleOpenRealityCheck}
            onTurnIntoProof={handleTurnIntoProof}
            onOpenMistakeModule={handleOpenMistakeModule}
            onCacheMistakeQuestion={handleCacheMistakeQuestion}
            onRecordMistakeReview={handleRecordMistakeReview}
            onDeleteMistake={handleDeleteMistake}
            onGoToSchedule={() => navigate('schedule')}
            onGoToDecomposer={() => navigate('decomposer')}
          />
        )}
      </main>

      <footer className="border-t border-[#E4E7EC] bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-4 py-4 text-xs text-[#667085] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>SyllabusSprint AI · Plans, language guides, and mistakes stay saved locally in your browser.</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('prep', 'panic')}
              className="cursor-pointer hover:text-[#101828]"
            >
              One-night mode
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="cursor-pointer hover:text-[#101828]"
            >
              Export plan
            </button>
            <button
              type="button"
              onClick={() => navigate('decomposer')}
              className="cursor-pointer hover:text-[#101828]"
            >
              New syllabus
            </button>
          </div>
        </div>
      </footer>

      {tourStepIndex !== null && (
        <JudgeTourBanner
          stepIndex={tourStepIndex}
          onGoToStep={handleGoToTourStep}
          onJumpTo={(view, tab) => {
            navigate(view, tab);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onClose={() => setTourStepIndex(null)}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        sprints={workspace.sprints}
        onClose={() => setPaletteOpen(false)}
        onRoute={handleCommandRoute}
        onStartTour={handleStartJudgeTour}
      />

      <AuthModal
        open={authModalOpen}
        initialChannel={authInitialChannel}
        pendingEmailLinkCompletion={pendingEmailLinkCompletion}
        currentSession={session}
        logoutBanner={authLogoutBanner}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingEmailLinkCompletion(false);
          setAuthInitialChannel(undefined);
          setAuthLogoutBanner(null);
        }}
        onAuthenticated={handleAuthenticated}
      />

      <LogoutConfirmModal
        open={logoutModalOpen}
        session={session}
        hasActiveDraftHint={activeView === 'decomposer' || activeView === 'studio' || activeView === 'prep'}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleConfirmLogout}
      />
    </div>
  );
}
