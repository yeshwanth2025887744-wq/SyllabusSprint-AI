import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Compass, Search, X } from 'lucide-react';
import type { ActiveView, CourseSprint, PrepTab } from '../types';

export interface PaletteAction {
  id: string;
  label: string;
  subtitle: string;
  category: string;
  score: number;
  run: () => void;
}

interface ToolCatalogEntry {
  tab: PrepTab;
  label: string;
  group: string;
  keywords: string;
}

const TOOL_CATALOG: ToolCatalogEntry[] = [
  { tab: 'check', label: 'Reality check & illusion map', group: 'Mastery & testing', keywords: 'claim prove teach keep overconfident illusion confidence map calibration' },
  { tab: 'handwriting', label: 'Handwritten answer grader', group: 'Mastery & testing', keywords: 'handwritten photo camera scan paper derivation partial marks grade solution vision' },
  { tab: 'testcases', label: 'TestCase-First solver', group: 'Mastery & testing', keywords: 'edge case boundary test cases deduce rule examples' },
  { tab: 'trace', label: 'Code trace visualizer', group: 'Mastery & testing', keywords: 'trace loop recursion dry run variable stack debugger step by step' },
  { tab: 'spacedqueue', label: 'Spaced-revision queue', group: 'Mastery & testing', keywords: 'forgot spaced repetition resurface review interval flashcard memory' },
  { tab: 'disguised', label: 'Disguised question (3 forms)', group: 'Mastery & testing', keywords: 'story diagram numerical memorized pattern transfer' },
  { tab: 'nojargon', label: 'No-jargon test', group: 'Mastery & testing', keywords: 'forbidden words simple plain explain deadlock without textbook' },
  { tab: 'whatif', label: 'What if? condition check', group: 'Mastery & testing', keywords: 'mutation change condition sorted tree predict complexity' },
  { tab: 'evolution', label: 'Past vs. present', group: 'Mastery & testing', keywords: 'earlier explanation today progress faded compare' },
  { tab: 'classmap', label: 'Class illusion map', group: 'Mastery & testing', keywords: 'anonymous cohort teacher class results' },
  { tab: 'forecast', label: 'Exam forecast', group: 'Mastery & testing', keywords: 'predict marks mock calibration judgement' },
  { tab: 'mock', label: 'Mock exam & heatmap', group: 'Mastery & testing', keywords: 'timed test quiz score heatmap practice' },
  { tab: 'pyq', label: 'Past papers analyser', group: 'Mastery & testing', keywords: 'pyq previous year question repeated high weightage' },
  { tab: 'mistakes', label: 'Mistake notebook', group: 'Mastery & testing', keywords: 'wrong answer failed quiz retry log' },
  { tab: 'forensics', label: 'MistakeForensics debugger', group: 'Mastery & testing', keywords: 'failed bug error pattern sign flip off by one diagnose' },
  { tab: 'viva', label: 'Viva & interview coach', group: 'Mastery & testing', keywords: 'viva oral lab practical examiner defense tomorrow interview' },
  { tab: 'marks', label: 'Internal marks & attendance strategist', group: 'Strategy & planning', keywords: 'ia internal marks cgpa gpa grade target finals attendance 75 85 bunk skip class' },
  { tab: 'backplan', label: 'Timeline back-planner', group: 'Strategy & planning', keywords: 'reverse calendar deadline submission backward buffer demo day' },
  { tab: 'rubric', label: 'Rubric & checklist auditor', group: 'Strategy & planning', keywords: 'assignment submit rubric audit missing section draft checklist' },
  { tab: 'panic', label: 'One-night panic triage', group: 'Strategy & planning', keywords: 'tomorrow tonight cram emergency one night panic hours left' },
  { tab: 'skip', label: 'What if I skip this?', group: 'Strategy & planning', keywords: 'skip leave out drop chapter risk impact' },
  { tab: 'overlap', label: 'Subject overlaps (graph resolver)', group: 'Strategy & planning', keywords: 'conflict overlap two subjects duplicate graph pagerank critical path embeddings' },
  { tab: 'labs', label: 'Lab integrator', group: 'Strategy & planning', keywords: 'lab record experiment practical schedule' },
  { tab: 'stress', label: 'Stress reset', group: 'Strategy & planning', keywords: 'anxious overwhelmed breathing break calm panic' },
  { tab: 'cheatsheet', label: 'CheatSheet compactor', group: 'Study formats', keywords: 'one page cheat sheet formula syntax notes summary compact' },
  { tab: 'notemerger', label: 'Multi-source note merger', group: 'Study formats', keywords: 'merge combine notes slides textbook duplicates contradiction' },
  { tab: 'microlesson', label: 'Doubt-to-micro-lesson (3 min)', group: 'Study formats', keywords: 'stuck doubt confused single line why does quick mini lesson' },
  { tab: 'commute', label: 'CommuteStudy audio', group: 'Study formats', keywords: 'bus train metro auto commute travel audio listen spoken' },
  { tab: 'practice', label: 'PaperToPractice', group: 'Study formats', keywords: 'pdf slide handout worked example practice' },
  { tab: 'graph', label: 'ConceptGraph tutor', group: 'Study formats', keywords: 'prerequisite why am i learning dependency foundation' },
  { tab: 'diagram', label: 'SlideToDiagram', group: 'Study formats', keywords: 'flowchart diagram table visual mental model' },
  { tab: 'labreport', label: 'LabReport helper', group: 'Study formats', keywords: 'lab report observation conclusion writeup' },
  { tab: 'resumeproof', label: 'Syllabus-to-resume proof builder', group: 'Group & campus', keywords: 'resume github readme linkedin portfolio proof post exam proven bullet' },
  { tab: 'plainenglish', label: 'Plain-English slide refiner', group: 'Group & campus', keywords: 'slides presentation jargon rewrite spoken delivery pacing' },
  { tab: 'stresstest', label: 'Idea stress-tester', group: 'Group & campus', keywords: 'hackathon capstone project idea judge scope cut pitch' },
  { tab: 'pockets', label: 'Time-pocket matcher', group: 'Group & campus', keywords: '10 min 15 min free gap break pocket' },
  { tab: 'groups', label: 'GroupSync & PeerTeach', group: 'Group & campus', keywords: 'friends group study peer teach split' },
  { tab: 'bridge', label: 'Skill-to-project bridge', group: 'Group & campus', keywords: 'mini project apply topic portfolio' },
  { tab: 'hack', label: 'CampusHack scoper', group: 'Group & campus', keywords: 'hackathon mvp sprint build' },
  { tab: 'pitch', label: 'Pitch rehearsal coach', group: 'Group & campus', keywords: 'pitch deck demo day rehearse timer' },
];

const EXAMPLE_PROMPTS = [
  'I have an OS viva tomorrow',
  'I failed my recursion quiz',
  'Need marks in finals for A grade',
  'Grade handwritten derivation',
  'Turn proven topic into resume bullet',
];

const SUBJECT_ALIASES: Array<{ pattern: RegExp; matchCourse: RegExp }> = [
  { pattern: /\b(os|operating system|deadlock|paging|tlb|semaphore|inode|banker)\b/i, matchCourse: /CS301|operating/i },
  { pattern: /\b(dsa|data structure|algorithm|graph|dijkstra|avl|tree|dp|recursion|binary search|bfs|dfs)\b/i, matchCourse: /CS201|data struct|algorithm/i },
  { pattern: /\b(math|maths|linear algebra|calculus|eigen|laplace|ode|matrix|diagonaliz)\b/i, matchCourse: /MA101|algebra|calculus/i },
];

interface CommandPaletteProps {
  open: boolean;
  sprints: CourseSprint[];
  onClose: () => void;
  onRoute: (target: {
    view: ActiveView;
    prepTab?: PrepTab;
    sprintId?: string;
    moduleId?: string;
    notice?: string;
  }) => void;
  onStartTour: () => void;
}

export function CommandPalette({
  open,
  sprints,
  onClose,
  onRoute,
  onStartTour,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const raw = query.trim();
    const q = raw.toLowerCase();
    const tokens = (q.match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 2);
    const list: PaletteAction[] = [];

    // Detect course mentioned naturally inside a query ("OS viva tomorrow")
    const matchedSprint =
      sprints.find((s) =>
        SUBJECT_ALIASES.some(
          (a) => a.pattern.test(q) && a.matchCourse.test(`${s.courseCode} ${s.courseTitle}`),
        ),
      ) ??
      sprints.find(
        (s) =>
          q.includes(s.courseCode.toLowerCase()) ||
          q.includes(s.courseTitle.toLowerCase()),
      );

    // Detect closest module mentioned inside query ("failed my recursion quiz" / "dijkstra doubt")
    const stop = new Set(['have', 'quiz', 'exam', 'test', 'need', 'want', 'help', 'with', 'tomorrow', 'today', 'failed', 'viva', 'for', 'the', 'and', 'into', 'from']);
    const topicTokens = tokens.filter((t) => t.length >= 3 && !stop.has(t));
    let matchedMod: { sprint: CourseSprint; mod: CourseSprint['modules'][number]; hits: number } | null = null;
    if (topicTokens.length > 0) {
      for (const s of sprints) {
        for (const m of s.modules) {
          const hay = `${m.title} ${m.keyTerms.join(' ')}`.toLowerCase();
          const hits = topicTokens.filter((t) => hay.includes(t)).length;
          if (hits > 0 && (!matchedMod || hits > matchedMod.hits)) {
            matchedMod = { sprint: s, mod: m, hits };
          }
        }
      }
    }

    // Score natural-language intent rules for direct instant launch
    if (raw.length > 0) {
      const targetSprint = matchedMod?.sprint ?? matchedSprint;
      const pushSmart = (tab: PrepTab, title: string, reason: string, bonus = 140) => {
        list.push({
          id: `smart-${tab}`,
          label: title,
          subtitle: reason,
          category: 'Smart match',
          score: bonus,
          run: () => {
            onRoute({
              view: 'prep',
              prepTab: tab,
              sprintId: targetSprint?.id,
              moduleId: matchedMod?.mod.id,
              notice: `Routed from “${raw}” → ${title}.`,
            });
            onClose();
          },
        });
      };

      if (/\b(viva|oral|examiner|practical defense)\b/i.test(q)) {
        pushSmart(
          'viva',
          `Launch Viva coach${targetSprint ? ` for ${targetSprint.courseCode}` : ''}`,
          'Loaded with realistic examiner follow-ups & rubric grading',
          200,
        );
      }
      if (/\b(failed|fail|wrong|mistake|bug|flunked)\b/i.test(q)) {
        pushSmart(
          'forensics',
          `Diagnose error in MistakeForensics${matchedMod ? ` · ${matchedMod.mod.title}` : targetSprint ? ` (${targetSprint.courseCode})` : ''}`,
          'Pinpoint why you missed it and run a targeted fix-it drill',
          195,
        );
        pushSmart(
          'microlesson',
          `Take a 3-min micro-lesson${matchedMod ? ` on ${matchedMod.mod.title}` : ''}`,
          'Fast intuition → worked example → single lock-in check',
          175,
        );
      }
      if (/\b(handwrit|photo|snap|scan|paper solution|grade my)\b/i.test(q)) {
        pushSmart(
          'handwriting',
          `Open Handwritten answer grader${targetSprint ? ` (${targetSprint.courseCode})` : ''}`,
          'Upload or snap your paper derivation for step-marking partial credit',
          200,
        );
      }
      if (/\b(ia|internal|cgpa|gpa|grade|attendance|75%|85%|bunk|finals)\b/i.test(q)) {
        pushSmart(
          'marks',
          `Calculate target grade & attendance${targetSprint ? ` for ${targetSprint.courseCode}` : ''}`,
          'See exact final marks needed and safe class-skip buffer',
          198,
        );
      }
      if (/\b(resume|github|readme|linkedin|portfolio|proof)\b/i.test(q)) {
        pushSmart(
          'resumeproof',
          `Turn mastery into resume proof${matchedMod ? ` · ${matchedMod.mod.title}` : ''}`,
          'Generate 2-line resume bullets, GitHub README, or LinkedIn post',
          198,
        );
      }
      if (/\b(recursion|loop|dry run|trace|stack)\b/i.test(q)) {
        pushSmart(
          'trace',
          'Step through Code trace visualizer',
          'Watch active line, variables, and call stack frame by frame',
          185,
        );
      }
      if (/\b(tomorrow|tonight|panic|cram|one night)\b/i.test(q)) {
        pushSmart(
          'panic',
          `Start One-night triage${targetSprint ? ` for ${targetSprint.courseCode}` : ''}`,
          'Focus strictly on highest-yield modules under crunch time',
          170,
        );
      }
      if (/\b(overlap|conflict|duplicate|two subjects)\b/i.test(q)) {
        pushSmart(
          'overlap',
          'Run Multi-subject graph conflict resolver',
          'Cluster shared concepts, break cycles, and cut redundant hours',
          192,
        );
      }
    }

    // Core navigation + Judge Tour
    const tourScore =
      !q ? 110 : '60 second judge tour demo walkthrough flagship'.includes(q) || tokens.some((t) => ['tour', 'judge', 'demo', 'guide'].includes(t)) ? 160 : 0;
    if (tourScore > 0) {
      list.push({
        id: 'action-judge-tour',
        label: 'Start 60-Second Judge Tour',
        subtitle: 'Guided 4-step walkthrough of SyllabusSprint AI’s flagship features',
        category: 'Quick start',
        score: tourScore,
        run: () => {
          onClose();
          onStartTour();
        },
      });
    }

    const coreViews: Array<{ view: ActiveView; label: string; subtitle: string; kw: string }> = [
      { view: 'overview', label: 'Overview dashboard', subtitle: 'Readiness, daily plan & Knowledge illusion map', kw: 'home overview dashboard map' },
      { view: 'decomposer', label: 'Syllabus decomposer', subtitle: 'Paste raw text or upload PDF/photo syllabus', kw: 'new sprint paste upload decompose pdf syllabus' },
      { view: 'studio', label: 'Study studio', subtitle: 'Concept guides, cram toggle & explain-your-why quiz', kw: 'study studio notes quiz cram' },
      { view: 'schedule', label: 'Smart daily schedule', subtitle: 'Calendar blocks, catch-up & .ics export', kw: 'schedule calendar timetable ics' },
    ];
    for (const cv of coreViews) {
      const hay = `${cv.label} ${cv.subtitle} ${cv.kw}`.toLowerCase();
      const hits = tokens.filter((t) => hay.includes(t)).length;
      if (!q || hits > 0) {
        list.push({
          id: `view-${cv.view}`,
          label: cv.label,
          subtitle: cv.subtitle,
          category: 'Workspace',
          score: !q ? 70 : hits * 22 + (cv.label.toLowerCase().includes(q) ? 35 : 0),
          run: () => {
            onRoute({ view: cv.view, sprintId: matchedSprint?.id });
            onClose();
          },
        });
      }
    }

    // All 40 prep tools
    const smartIds = new Set(list.map((a) => a.id.replace('smart-', '')));
    for (const tool of TOOL_CATALOG) {
      if (smartIds.has(tool.tab)) continue;
      const hay = `${tool.label} ${tool.group} ${tool.keywords} ${tool.tab}`.toLowerCase();
      const hits = tokens.filter((t) => hay.includes(t)).length;
      if (!q && ['check', 'handwriting', 'overlap', 'marks', 'resumeproof', 'trace', 'testcases'].includes(tool.tab)) {
        list.push({
          id: `tool-${tool.tab}`,
          label: tool.label,
          subtitle: tool.group,
          category: 'Flagship tools',
          score: 95,
          run: () => {
            onRoute({ view: 'prep', prepTab: tool.tab });
            onClose();
          },
        });
      } else if (q && hits > 0) {
        list.push({
          id: `tool-${tool.tab}`,
          label: tool.label,
          subtitle: `${tool.group}${matchedSprint ? ` · switches to ${matchedSprint.courseCode}` : ''}`,
          category: 'Tools',
          score: hits * 20 + (tool.label.toLowerCase().includes(q) ? 40 : 0),
          run: () => {
            onRoute({
              view: 'prep',
              prepTab: tool.tab,
              sprintId: matchedSprint?.id,
              moduleId: matchedMod?.mod.id,
            });
            onClose();
          },
        });
      }
    }

    // Matching modules across all sprints
    if (q) {
      for (const s of sprints) {
        for (const m of s.modules) {
          const hay = `${m.title} ${s.courseCode} ${m.unit} ${m.keyTerms.join(' ')}`.toLowerCase();
          const hits = topicTokens.filter((t) => hay.includes(t)).length;
          if (hits > 0) {
            list.push({
              id: `mod-${s.id}-${m.id}`,
              label: m.title,
              subtitle: `${s.courseCode} · ${m.unit} · Open in Study Studio`,
              category: 'Syllabus topics',
              score: hits * 24 + (m.title.toLowerCase().includes(q) ? 30 : 0),
              run: () => {
                onRoute({ view: 'studio', sprintId: s.id, moduleId: m.id });
                onClose();
              },
            });
          }
        }
      }
    }

    return list.sort((a, b) => b.score - a.score).slice(0, 12);
  }, [query, sprints, onClose, onRoute, onStartTour]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (actions.length > 0 ? (i + 1) % actions.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (actions.length > 0 ? (i - 1 + actions.length) % actions.length : 0));
      } else if (e.key === 'Enter' && actions[activeIndex]) {
        e.preventDefault();
        actions[activeIndex].run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, actions, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0F172A]/45 px-4 pt-[10vh] backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[#E4E7EC] bg-white shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-[#E4E7EC] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#667085]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="What do you need right now? Try “I have an OS viva tomorrow”…"
            aria-label="Search tools, topics, or type what you need"
            className="w-full bg-transparent text-sm text-[#101828] placeholder:text-[#667085] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#667085] hover:bg-[#F2F4F7] hover:text-[#101828]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!query.trim() && (
          <div className="border-b border-[#EAECF0] bg-[#F9FAFB] px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="font-medium text-[#667085]">Try asking:</span>
            {EXAMPLE_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => setQuery(prompt)}
                className="cursor-pointer text-[#1D4ED8] hover:underline"
              >
                “{prompt}”
              </button>
            ))}
          </div>
        )}

        <ul className="max-h-[52vh] divide-y divide-[#F2F4F7] overflow-y-auto py-1">
          {actions.length === 0 ? (
            <li className="px-4 py-8 text-center text-sm text-[#667085]">
              No matching tool or topic for “{query}”. Try keywords like viva, handwriting, marks, trace, or resume.
            </li>
          ) : (
            actions.map((action, idx) => {
              const selected = idx === activeIndex;
              return (
                <li key={action.id}>
                  <button
                    type="button"
                    onClick={action.run}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                      selected ? 'bg-[#EFF6FF]' : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {action.id === 'action-judge-tour' && (
                          <Compass className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                        )}
                        <span
                          className={`truncate text-sm font-medium ${
                            selected ? 'text-[#1D4ED8]' : 'text-[#101828]'
                          }`}
                        >
                          {action.label}
                        </span>
                      </div>
                      <p className="truncate text-xs text-[#667085]">{action.subtitle}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`font-mono text-[11px] ${
                          action.category === 'Smart match'
                            ? 'font-semibold text-[#1D4ED8]'
                            : 'text-[#98A2B3]'
                        }`}
                      >
                        {action.category}
                      </span>
                      <ArrowRight
                        className={`h-3.5 w-3.5 ${
                          selected ? 'text-[#1D4ED8]' : 'text-[#CBD5E1]'
                        }`}
                      />
                    </div>
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex items-center justify-between border-t border-[#E4E7EC] bg-[#F9FAFB] px-4 py-2 text-[11px] text-[#667085]">
          <span>40 toolkit tools · intent routing across all courses</span>
          <span className="font-mono">↑↓ select · Enter open · Esc close</span>
        </div>
      </div>
    </div>
  );
}
