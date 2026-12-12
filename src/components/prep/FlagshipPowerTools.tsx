import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Loader2,
  Upload,
} from 'lucide-react';
import {
  EXAM_SCHEMES,
  IA_STRATEGY_STORAGE_KEY,
  SAMPLE_HANDWRITTEN_SHEETS,
  buildOfflineMasteryProof,
  computeAttendanceBuffer,
  computeGradeMatrix,
  defaultMarksConfigForSprint,
  recommendModulesForTarget,
  type ExamSchemeId,
  type HandwrittenGradeResult,
  type MasteryProofResult,
  type SampleHandwrittenSheet,
  type SubjectMarksConfig,
} from '../../data/flagshipToolsData';
import {
  SPACED_QUEUE_STORAGE_KEY,
  downloadTextFile,
  type SpacedConceptCard,
} from '../../data/rapidToolsData';
import type { CourseSprint } from '../../types';
import {
  ApiClientError,
  gradeHandwritingWithGemini,
  runStudentToolWithGemini,
} from '../../utils/api';
import { toLocalDateString } from '../../utils/scheduler';

function RatioBar({ value, max, color }: { value: number; max: number; color: string }) {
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
/* 1. Handwritten Answer / Solution Grader (Multimodal Vision)        */
/* ================================================================== */

function RuledNotebookPreview({ sheet }: { sheet: SampleHandwrittenSheet }) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#D0D5DD] bg-[#FFFDF7]">
      <div className="flex items-center justify-between border-b border-[#E7DEC8] bg-[#FAF4E4] px-4 py-2 font-mono text-[11px] text-[#5C4B28]">
        <span>{sheet.notebookHeader}</span>
        <span>Sample sheet · {sheet.courseCode}</span>
      </div>
      <div className="divide-y divide-[#EDE6D3] px-4 py-2 font-mono text-xs leading-7 text-[#1E293B] overflow-x-auto">
        {sheet.notebookLines.map((line, i) => (
          <div
            key={`${sheet.id}-l-${i}`}
            className={`whitespace-pre px-2 ${
              line.flagged ? 'rounded bg-[#FEE2E2]/80 font-semibold text-[#991B1B]' : ''
            }`}
          >
            {line.text}
          </div>
        ))}
      </div>
    </div>
  );
}

export function HandwrittenGraderView({ sprint }: { sprint: CourseSprint }) {
  const [activeSample, setActiveSample] = useState<SampleHandwrittenSheet | null>(
    SAMPLE_HANDWRITTEN_SHEETS[0],
  );
  const [questionPrompt, setQuestionPrompt] = useState(SAMPLE_HANDWRITTEN_SHEETS[0].questionPrompt);
  const [maxMarks, setMaxMarks] = useState(SAMPLE_HANDWRITTEN_SHEETS[0].maxMarks);
  const [rubricNotes, setRubricNotes] = useState(SAMPLE_HANDWRITTEN_SHEETS[0].rubricNotes);

  const [uploadFile, setUploadFile] = useState<{
    name: string;
    mimeType: string;
    dataBase64: string;
    previewUrl: string | null;
  } | null>(null);

  const [result, setResult] = useState<HandwrittenGradeResult>(SAMPLE_HANDWRITTEN_SHEETS[0].result);
  const [source, setSource] = useState<'sample' | 'gemini'>('sample');
  const [savedToQueue, setSavedToQueue] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleSelectFile = (file: File | undefined) => {
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setErrorMsg('Please upload a PNG, JPG, WebP photo, or PDF scan of your handwritten work.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setErrorMsg('File exceeds the 8 MB limit. Crop or lower the photo resolution and try again.');
      return;
    }
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      setUploadFile({
        name: file.name,
        mimeType: file.type,
        dataBase64,
        previewUrl: file.type.startsWith('image/') ? dataUrl : null,
      });
      setActiveSample(null);
      setSavedToQueue(false);
    };
    reader.onerror = () => setErrorMsg('Could not read the selected file.');
    reader.readAsDataURL(file);
  };

  const loadSample = (sheet: SampleHandwrittenSheet) => {
    setActiveSample(sheet);
    setUploadFile(null);
    setQuestionPrompt(sheet.questionPrompt);
    setMaxMarks(sheet.maxMarks);
    setRubricNotes(sheet.rubricNotes);
    setResult(sheet.result);
    setSource('sample');
    setSavedToQueue(false);
    setErrorMsg(null);
  };

  const handleGradePhoto = async () => {
    if (!uploadFile) {
      setErrorMsg('Snap or upload a photo/PDF of your handwritten answer first, or switch between the sample graded sheets.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSavedToQueue(false);
    try {
      const res = await gradeHandwritingWithGemini<HandwrittenGradeResult>({
        mimeType: uploadFile.mimeType,
        dataBase64: uploadFile.dataBase64,
        courseTitle: `${sprint.courseCode} — ${sprint.courseTitle}`,
        questionPrompt: questionPrompt.trim(),
        maxMarks,
        rubricNotes: rubricNotes.trim() || undefined,
      });
      setResult(res.data);
      setSource('gemini');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to grade that photo right now. Inspect a sample graded sheet or retry shortly.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSaveErrorToQueue = () => {
    try {
      const raw = window.localStorage.getItem(SPACED_QUEUE_STORAGE_KEY);
      const existing: SpacedConceptCard[] = raw ? (JSON.parse(raw) as SpacedConceptCard[]) : [];
      const card: SpacedConceptCard = {
        id: `hw-${Date.now()}`,
        concept: `${result.detectedTopic || 'Derivation check'} (Step ${result.firstErrorStep} slip)`,
        courseLabel: activeSample?.courseCode ?? sprint.courseCode,
        recallCue: result.firstErrorDiagnosis,
        intervalDays: 1,
        streak: 0,
        lastRating: 'forgot',
        nextReviewDate: toLocalDateString(),
      };
      window.localStorage.setItem(SPACED_QUEUE_STORAGE_KEY, JSON.stringify([card, ...existing]));
      setSavedToQueue(true);
    } catch {
      // ignore storage errors
    }
  };

  const pct = result.maxMarks > 0 ? Math.round((result.awardedMarks / result.maxMarks) * 100) : 0;
  const barColor = pct >= 80 ? '#059669' : pct >= 55 ? '#D97706' : '#DC2626';

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Handwritten Answer &amp; Solution Grader
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Snap or upload a photo of a handwritten derivation, numerical, SQL query, circuit, or pseudocode. Pinpoints the exact failing step and awards partial marks using step-marking rubrics.
            </p>
          </div>
          <span className="font-mono text-xs text-[#667085]">
            {source === 'gemini' ? 'Live vision grade' : 'Sample graded sheet'}
          </span>
        </div>

        {/* Upload / camera actions */}
        <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-dashed border-[#D0D5DD] bg-[#F9FAFB] p-4 sm:flex-row sm:items-center">
          <div className="text-xs text-[#475467]">
            <p className="font-semibold text-[#101828]">
              {uploadFile ? uploadFile.name : 'Upload or capture your notebook page'}
            </p>
            <p className="mt-0.5">PNG, JPG, WebP, or PDF up to 8 MB — keep equations flat and well-lit.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
              className="hidden"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              <Camera className="h-3.5 w-3.5" />
              Snap photo
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              <Upload className="h-3.5 w-3.5" />
              Choose file
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
          <div>
            <label htmlFor="hw-question" className="mb-1 block text-xs font-medium text-[#344054]">
              Question statement (optional if written at top of sheet)
            </label>
            <input
              id="hw-question"
              type="text"
              value={questionPrompt}
              onChange={(e) => setQuestionPrompt(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs text-[#101828]"
            />
          </div>
          <div>
            <label htmlFor="hw-max" className="mb-1 block text-xs font-medium text-[#344054]">
              Max marks
            </label>
            <input
              id="hw-max"
              type="number"
              min={1}
              max={100}
              value={maxMarks}
              onChange={(e) => setMaxMarks(Math.max(1, Number(e.target.value) || 10))}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 font-mono text-xs text-[#101828] tabular-nums"
            />
          </div>
        </div>

        <div>
          <label htmlFor="hw-rubric" className="mb-1 block text-xs font-medium text-[#344054]">
            University step-marking hint (optional)
          </label>
          <input
            id="hw-rubric"
            type="text"
            value={rubricNotes}
            onChange={(e) => setRubricNotes(e.target.value)}
            placeholder="e.g., 2m formula, 4m intermediate steps, 2m final units"
            className="min-h-[38px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs text-[#101828]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleGradePhoto}
            disabled={loading || !uploadFile}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Grade uploaded sheet
          </button>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-medium text-[#667085]">Instant samples:</span>
            {SAMPLE_HANDWRITTEN_SHEETS.map((sheet) => (
              <button
                key={sheet.id}
                type="button"
                onClick={() => loadSample(sheet)}
                className={`cursor-pointer underline-offset-4 hover:underline ${
                  activeSample?.id === sheet.id
                    ? 'font-semibold text-[#1D4ED8] underline'
                    : 'text-[#344054]'
                }`}
              >
                {sheet.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Sheet preview */}
      {uploadFile && (
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-4">
          {uploadFile.previewUrl ? (
            <img
              src={uploadFile.previewUrl}
              alt="Uploaded handwritten solution"
              className="mx-auto max-h-80 rounded-lg border border-[#E4E7EC] object-contain"
            />
          ) : (
            <div className="flex items-center gap-2.5 text-sm text-[#344054]">
              <FileText className="h-5 w-5 text-[#1D4ED8]" />
              <span>{uploadFile.name} ready for step-marking evaluation.</span>
            </div>
          )}
        </div>
      )}
      {activeSample && <RuledNotebookPreview sheet={activeSample} />}

      {/* Step-marking report */}
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-5">
        <div className="space-y-2 border-b border-[#E4E7EC] pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#101828]">{result.questionSummary}</h3>
              <p className="mt-0.5 text-xs text-[#475467]">{result.gradeBand}</p>
            </div>
            <div className="text-right font-mono tabular-nums">
              <span className="text-2xl font-bold text-[#101828]">{result.awardedMarks}</span>
              <span className="text-sm text-[#667085]"> / {result.maxMarks} marks ({pct}%)</span>
            </div>
          </div>
          <RatioBar value={result.awardedMarks} max={result.maxMarks} color={barColor} />
        </div>

        {/* Exact failing step pinpoint */}
        {result.firstErrorStep > 0 ? (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/70 p-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="text-xs leading-relaxed text-[#7F1D1D]">
              <p className="font-semibold text-[#991B1B]">
                First break detected at Step {result.firstErrorStep}
              </p>
              <p className="mt-1">{result.firstErrorDiagnosis}</p>
            </div>
            <button
              type="button"
              onClick={handleSaveErrorToQueue}
              disabled={savedToQueue}
              className="inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-white px-3 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] disabled:cursor-default disabled:opacity-75"
            >
              {savedToQueue ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#047857]" />
                  Queued for review
                </>
              ) : (
                <>
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Save to revision queue
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 flex items-center gap-2 text-xs font-medium text-[#065F46]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{result.firstErrorDiagnosis || 'Clean derivation with no logical errors flagged.'}</span>
          </div>
        )}

        {/* Transcribed step-by-step rubric table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4E7EC] text-[#667085]">
              <tr>
                <th className="py-2 pr-3 font-semibold">Step</th>
                <th className="py-2 pr-3 font-semibold">Transcribed work</th>
                <th className="py-2 pr-3 font-semibold">Verdict</th>
                <th className="py-2 pr-3 text-right font-semibold">Marks</th>
                <th className="py-2 font-semibold">Examiner feedback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC]">
              {result.transcribedSteps.map((st) => {
                const statusColor =
                  st.status === 'Correct'
                    ? 'text-[#047857]'
                    : st.status === 'Partial'
                      ? 'text-[#B45309]'
                      : 'text-[#B91C1C]';
                return (
                  <tr
                    key={st.stepNumber}
                    className={`align-top ${st.status === 'Error' ? 'bg-[#FEF2F2]/50' : ''}`}
                  >
                    <td className="py-3 pr-3 font-mono font-semibold text-[#667085] tabular-nums">
                      S{st.stepNumber}
                    </td>
                    <td className="py-3 pr-3 font-mono text-[#101828]">{st.transcribedLine}</td>
                    <td className={`py-3 pr-3 whitespace-nowrap font-semibold ${statusColor}`}>
                      {st.status}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-right font-mono text-[#101828] tabular-nums">
                      {st.marksAwarded} / {st.marksPossible}
                    </td>
                    <td className="py-3 text-[#475467]">{st.feedback}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="grid gap-6 border-t border-[#E4E7EC] pt-4 md:grid-cols-2">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#047857]">
              Corrected continuation
            </h4>
            <div className="mt-2 space-y-1.5 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3.5 font-mono text-xs text-[#101828]">
              {result.correctedContinuation.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Step-marking tips for exam day
            </h4>
            <ul className="mt-2 space-y-2 text-xs leading-relaxed text-[#344054]">
              {result.examinerTips.map((tip) => (
                <li key={tip}>• {tip}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/* 2. University Internal Marks & Attendance Strategist               */
/* ================================================================== */

interface MarksAttendanceStrategistViewProps {
  sprints: CourseSprint[];
  activeSprint: CourseSprint;
  onOpenModule: (moduleId: string, cramMode?: boolean) => void;
  onOpenRealityCheck: (moduleId: string) => void;
}

export function MarksAttendanceStrategistView({
  sprints,
  activeSprint,
  onOpenModule,
  onOpenRealityCheck,
}: MarksAttendanceStrategistViewProps) {
  const [store, setStore] = useState<Record<string, SubjectMarksConfig>>(() => {
    try {
      const raw = window.localStorage.getItem(IA_STRATEGY_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as Record<string, SubjectMarksConfig>;
    } catch {
      // ignore corrupted data
    }
    return {};
  });

  const sprintIdx = Math.max(0, sprints.findIndex((s) => s.id === activeSprint.id));
  const cfg: SubjectMarksConfig = store[activeSprint.id] ?? defaultMarksConfigForSprint(sprintIdx);

  useEffect(() => {
    try {
      window.localStorage.setItem(IA_STRATEGY_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // ignore quota error
    }
  }, [store]);

  const updateCfg = (patch: Partial<SubjectMarksConfig>) => {
    setStore((prev) => ({
      ...prev,
      [activeSprint.id]: { ...cfg, ...patch },
    }));
  };

  const applyScheme = (schemeId: ExamSchemeId) => {
    const preset = EXAM_SCHEMES.find((s) => s.id === schemeId);
    if (!preset) return;
    if (schemeId === 'custom') {
      updateCfg({ scheme: 'custom' });
      return;
    }
    updateCfg({
      scheme: schemeId,
      iaMax: preset.iaMax,
      iaObtained: Math.min(cfg.iaObtained, preset.iaMax),
      extRawMax: preset.extRawMax,
      extWeightMax: preset.extWeightMax,
      extMinPassPercent: preset.extMinPassPercent,
    });
  };

  const matrix = useMemo(() => computeGradeMatrix(cfg), [cfg]);
  const attendance = useMemo(() => computeAttendanceBuffer(cfg), [cfg]);
  const selectedRow =
    matrix.rows.find((r) => r.code === cfg.targetGradeCode) ?? matrix.rows[2];

  const focusModules = useMemo(
    () => recommendModulesForTarget(activeSprint, selectedRow.rawPercentRequired),
    [activeSprint, selectedRow.rawPercentRequired],
  );
  const focusHours =
    Math.round(focusModules.reduce((s, m) => s + m.estimatedHours, 0) * 10) / 10;

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Internal Marks &amp; Attendance Strategist
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Calculate exact final-exam marks needed for your target grade in {activeSprint.courseCode} and track your {cfg.attendanceThreshold}% attendance safety buffer.
            </p>
          </div>
          <select
            value={cfg.scheme}
            onChange={(e) => applyScheme(e.target.value as ExamSchemeId)}
            aria-label="University grading scheme"
            className="min-h-[38px] rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828]"
          >
            {EXAM_SCHEMES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {/* Inputs */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="ia-got" className="mb-1 block text-xs font-medium text-[#344054]">
              Internals obtained
            </label>
            <input
              id="ia-got"
              type="number"
              min={0}
              max={cfg.iaMax}
              value={cfg.iaObtained}
              onChange={(e) => updateCfg({ iaObtained: Math.max(0, Number(e.target.value) || 0) })}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="ia-max" className="mb-1 block text-xs font-medium text-[#344054]">
              Internals max
            </label>
            <input
              id="ia-max"
              type="number"
              min={1}
              max={100}
              value={cfg.iaMax}
              onChange={(e) => updateCfg({ scheme: 'custom', iaMax: Math.max(1, Number(e.target.value) || 50) })}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="ext-raw" className="mb-1 block text-xs font-medium text-[#344054]">
              Final paper max
            </label>
            <input
              id="ext-raw"
              type="number"
              min={10}
              max={200}
              value={cfg.extRawMax}
              onChange={(e) => updateCfg({ scheme: 'custom', extRawMax: Math.max(10, Number(e.target.value) || 100) })}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="ext-wt" className="mb-1 block text-xs font-medium text-[#344054]">
              External weightage
            </label>
            <input
              id="ext-wt"
              type="number"
              min={10}
              max={100}
              value={cfg.extWeightMax}
              onChange={(e) => updateCfg({ scheme: 'custom', extWeightMax: Math.max(10, Number(e.target.value) || 50) })}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="ext-pass" className="mb-1 block text-xs font-medium text-[#344054]">
              Min external pass %
            </label>
            <input
              id="ext-pass"
              type="number"
              min={0}
              max={60}
              value={cfg.extMinPassPercent}
              onChange={(e) => updateCfg({ scheme: 'custom', extMinPassPercent: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 font-mono text-sm tabular-nums"
            />
          </div>
        </div>

        {/* Hero calculation summary */}
        <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-4">
          <p className="text-sm leading-relaxed text-[#1E3A8A]">
            You have{' '}
            <strong className="font-mono font-semibold tabular-nums">
              {matrix.iaClamped}/{cfg.iaMax}
            </strong>{' '}
            in Internals.{' '}
            {selectedRow.status === 'Unreachable' ? (
              <>
                An <strong className="font-semibold">{selectedRow.code}</strong> grade ({selectedRow.minTotalPercent}% total) is slightly out of reach mathematically—pick a realistic target row below.
              </>
            ) : (
              <>
                You need{' '}
                <strong className="font-mono font-semibold tabular-nums">
                  {selectedRow.effectiveRawExternal}/{cfg.extRawMax}
                </strong>{' '}
                in Finals
                {cfg.extRawMax !== cfg.extWeightMax
                  ? ` (${selectedRow.neededScaledExternal}/${cfg.extWeightMax} scaled, min pass ${matrix.minPassRawExternal}/${cfg.extRawMax})`
                  : ''}{' '}
                to lock an <strong className="font-semibold">{selectedRow.code} grade</strong> ({selectedRow.gradePoint} GP) — focus on the{' '}
                <strong className="font-semibold">{focusModules.length} high-weightage modules</strong> (~{focusHours}h) below.
              </>
            )}
          </p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        {/* Grade matrix */}
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
          <div className="flex items-baseline justify-between border-b border-[#E4E7EC] pb-3">
            <h3 className="text-sm font-semibold text-[#101828]">Target grade breakdown</h3>
            <span className="text-[11px] text-[#667085]">Click a row to update module focus</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E4E7EC] text-[#667085]">
                <tr>
                  <th className="py-2 pr-2 font-semibold">Grade</th>
                  <th className="py-2 pr-2 font-semibold">Total</th>
                  <th className="py-2 pr-2 text-right font-semibold">Finals needed</th>
                  <th className="py-2 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {matrix.rows.map((row) => {
                  const selected = row.code === selectedRow.code;
                  const tone =
                    row.status === 'Secured'
                      ? 'text-[#047857]'
                      : row.status === 'Achievable'
                        ? 'text-[#1D4ED8]'
                        : row.status === 'Stretch'
                          ? 'text-[#B45309]'
                          : 'text-[#98A2B3]';
                  return (
                    <tr
                      key={row.code}
                      onClick={() => updateCfg({ targetGradeCode: row.code })}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-[#EFF6FF] font-semibold' : 'hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <td className="py-2.5 pr-2 text-[#101828]">
                        <span className="font-mono font-bold">{row.code}</span>
                        <span className="ml-1.5 text-[#667085] font-normal">({row.gradePoint} GP)</span>
                      </td>
                      <td className="py-2.5 pr-2 font-mono text-[#475467] tabular-nums">
                        {row.minTotalPercent}%
                      </td>
                      <td className="py-2.5 pr-2 text-right font-mono text-[#101828] tabular-nums">
                        {row.status === 'Unreachable'
                          ? `>${cfg.extRawMax}`
                          : `${row.effectiveRawExternal} / ${cfg.extRawMax} (${row.rawPercentRequired}%)`}
                      </td>
                      <td className={`py-2.5 text-right font-medium ${tone}`}>{row.status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Attendance buffer */}
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#E4E7EC] pb-3">
            <h3 className="text-sm font-semibold text-[#101828]">Attendance buffer</h3>
            <div role="group" aria-label="Attendance threshold" className="inline-flex rounded-lg bg-[#F2F4F7] p-0.5 text-xs">
              {([75, 85] as const).map((th) => (
                <button
                  key={th}
                  type="button"
                  onClick={() => updateCfg({ attendanceThreshold: th })}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-mono font-medium tabular-nums ${
                    cfg.attendanceThreshold === th
                      ? 'bg-white text-[#101828] shadow-2xs'
                      : 'text-[#667085]'
                  }`}
                >
                  {th}%
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="att-got" className="mb-1 block text-[11px] font-medium text-[#475467]">
                Attended
              </label>
              <input
                id="att-got"
                type="number"
                min={0}
                max={cfg.classesConducted}
                value={cfg.classesAttended}
                onChange={(e) =>
                  updateCfg({ classesAttended: Math.max(0, Number(e.target.value) || 0) })
                }
                className="min-h-[38px] w-full rounded-lg border border-[#D0D5DD] px-2.5 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="att-tot" className="mb-1 block text-[11px] font-medium text-[#475467]">
                Conducted
              </label>
              <input
                id="att-tot"
                type="number"
                min={0}
                max={300}
                value={cfg.classesConducted}
                onChange={(e) => {
                  const next = Math.max(0, Number(e.target.value) || 0);
                  updateCfg({
                    classesConducted: next,
                    classesAttended: Math.min(cfg.classesAttended, next),
                  });
                }}
                className="min-h-[38px] w-full rounded-lg border border-[#D0D5DD] px-2.5 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="att-rem" className="mb-1 block text-[11px] font-medium text-[#475467]">
                Remaining
              </label>
              <input
                id="att-rem"
                type="number"
                min={0}
                max={120}
                value={cfg.classesRemaining}
                onChange={(e) =>
                  updateCfg({ classesRemaining: Math.max(0, Number(e.target.value) || 0) })
                }
                className="min-h-[38px] w-full rounded-lg border border-[#D0D5DD] px-2.5 font-mono text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-[#101828] tabular-nums">
                {attendance.currentPercent}%
              </span>
              <span
                className={`text-xs font-semibold ${
                  attendance.meetsThreshold ? 'text-[#047857]' : 'text-[#B91C1C]'
                }`}
              >
                {attendance.meetsThreshold
                  ? `Safe above ${cfg.attendanceThreshold}%`
                  : `Below ${cfg.attendanceThreshold}% cutoff`}
              </span>
            </div>
            <RatioBar
              value={attendance.currentPercent}
              max={100}
              color={attendance.meetsThreshold ? '#059669' : '#DC2626'}
            />
          </div>

          <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3.5 text-xs leading-relaxed text-[#344054] space-y-1">
            {attendance.meetsThreshold ? (
              <p>
                {attendance.canSafelyMiss > 0 ? (
                  <>
                    You can safely skip{' '}
                    <strong className="font-mono font-semibold text-[#047857] tabular-nums">
                      {attendance.canSafelyMiss}
                    </strong>{' '}
                    more consecutive {attendance.canSafelyMiss === 1 ? 'class' : 'classes'} for exam prep and still hold {cfg.attendanceThreshold}%.
                  </>
                ) : (
                  <>Right on the cutoff — skipping the very next class drops you under {cfg.attendanceThreshold}%.</>
                )}
              </p>
            ) : (
              <p>
                Attend the next{' '}
                <strong className="font-mono font-semibold text-[#B91C1C] tabular-nums">
                  {attendance.mustAttendConsecutive}
                </strong>{' '}
                consecutive {attendance.mustAttendConsecutive === 1 ? 'class' : 'classes'} straight to climb back to {cfg.attendanceThreshold}%.
              </p>
            )}
            <p className="text-[#667085] tabular-nums">
              Attending all {cfg.classesRemaining} remaining classes lands at{' '}
              <span className="font-mono font-medium text-[#101828]">
                {attendance.maxPossiblePercent}%
              </span>{' '}
              ({attendance.projectedIfAttendAllAttended}/{attendance.projectedTotalClasses})
              {!attendance.canReachByEndOfTerm ? ' — check condonation/medical policy early.' : '.'}
            </p>
          </div>
        </div>
      </div>

      {/* Connected high-weightage modules */}
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E4E7EC] pb-3">
          <h3 className="text-sm font-semibold text-[#101828]">
            Priority modules to lock {selectedRow.code} grade ({focusModules.length} topics · {focusHours}h)
          </h3>
          <span className="text-xs text-[#667085]">Ranked by exam priority &amp; illusion risk</span>
        </div>
        <ul className="divide-y divide-[#E4E7EC]">
          {focusModules.map((mod) => (
            <li
              key={mod.id}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#101828]">{mod.title}</p>
                <p className="text-xs text-[#667085] tabular-nums">
                  {mod.unit} · {mod.difficulty} · {mod.estimatedHours}h · Priority {mod.priority}/100
                  {mod.calibration ? ` · ${mod.calibration.status}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenRealityCheck(mod.id)}
                  className="cursor-pointer font-medium text-[#344054] hover:text-[#1D4ED8] hover:underline"
                >
                  Reality check
                </button>
                <button
                  type="button"
                  onClick={() => onOpenModule(mod.id, false)}
                  className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#1D4ED8] hover:underline"
                >
                  Study now
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ================================================================== */
/* 3. Post-Exam "Syllabus-to-Resume" Proof Builder                    */
/* ================================================================== */

interface MasteryProofBuilderViewProps {
  sprint: CourseSprint;
  initialModuleId?: string | null;
}

export function MasteryProofBuilderView({
  sprint,
  initialModuleId,
}: MasteryProofBuilderViewProps) {
  const sortedModules = useMemo(() => {
    const rank = (status?: string) =>
      status === 'proven' ? 0 : status === 'shaky' ? 1 : status === 'untested' ? 2 : 3;
    return [...sprint.modules].sort(
      (a, b) => rank(a.calibration?.status) - rank(b.calibration?.status) || b.priority - a.priority,
    );
  }, [sprint.modules]);

  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialModuleId && sprint.modules.some((m) => m.id === initialModuleId)) {
      return initialModuleId;
    }
    return sortedModules[0]?.id ?? '';
  });

  useEffect(() => {
    if (initialModuleId && sprint.modules.some((m) => m.id === initialModuleId)) {
      setSelectedId(initialModuleId);
    }
  }, [initialModuleId, sprint.modules]);

  const activeModule = sprint.modules.find((m) => m.id === selectedId) ?? sortedModules[0];
  const [projectNote, setProjectNote] = useState('');
  const [formatTab, setFormatTab] = useState<'resume' | 'readme' | 'linkedin'>('resume');
  const [geminiProof, setGeminiProof] = useState<{ moduleId: string; data: MasteryProofResult } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const offlineProof = useMemo(() => {
    if (!activeModule) return null;
    return buildOfflineMasteryProof({ sprint, module: activeModule, projectNote });
  }, [sprint, activeModule, projectNote]);

  const proof =
    geminiProof && activeModule && geminiProof.moduleId === activeModule.id
      ? geminiProof.data
      : offlineProof;
  const isLive = Boolean(geminiProof && activeModule && geminiProof.moduleId === activeModule.id);
  const provenCount = sprint.modules.filter((m) => m.calibration?.status === 'proven').length;

  const handleGenerateLive = async () => {
    if (!activeModule) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const score = activeModule.calibration?.demonstratedScore ?? activeModule.masteryScore;
      const res = await runStudentToolWithGemini<MasteryProofResult>('mastery-to-proof', {
        courseTitle: sprint.courseTitle,
        courseCode: sprint.courseCode,
        moduleTitle: activeModule.title,
        unit: activeModule.unit,
        summary: activeModule.summary,
        keyTerms: activeModule.keyTerms.join(', '),
        verifiedScore: score !== null ? `${score}%` : 'Proven',
        projectNote: projectNote.trim(),
      });
      setGeminiProof({ moduleId: activeModule.id, data: res.data });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to polish with Gemini right now—your tailored resume bullets, README, and LinkedIn draft are already ready below.',
      );
    } finally {
      setLoading(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  if (!activeModule || !proof) return null;

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Syllabus-to-Resume Proof Builder
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Turn proven exam mastery into crisp resume bullets, a GitHub README starter, or a grounded LinkedIn “What I Built &amp; Learned” post before momentum fades.
            </p>
          </div>
          <span className="font-mono text-xs text-[#047857] tabular-nums">
            {provenCount} proven in {sprint.courseCode}
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_1.2fr]">
          <div>
            <label htmlFor="mp-mod" className="mb-1 block text-xs font-medium text-[#344054]">
              Module (Proven green topics listed first)
            </label>
            <select
              id="mp-mod"
              value={activeModule.id}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setErrorMsg(null);
              }}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828]"
            >
              {sortedModules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.calibration?.status === 'proven' ? '✓ Proven — ' : ''}
                  {m.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="mp-note" className="mb-1 block text-xs font-medium text-[#344054]">
              Optional lab / mini-project detail you built
            </label>
            <input
              id="mp-note"
              type="text"
              value={projectNote}
              onChange={(e) => setProjectNote(e.target.value)}
              placeholder="e.g., Coded in C++ and tested on 500-node weighted graph fixture"
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleGenerateLive}
            disabled={loading}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Tailor with Gemini
          </button>
          <span className="font-mono text-xs text-[#667085]">
            Repo slug: {proof.suggestedRepoSlug} · {isLive ? 'Live Gemini' : 'Instant tailored draft'}
          </span>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Output segmented tabs */}
      <div className="rounded-xl border border-[#E4E7EC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EC] px-6">
          <div className="flex items-center gap-6 text-sm">
            {([
              ['resume', 'Resume bullets'],
              ['readme', 'GitHub README'],
              ['linkedin', 'LinkedIn post'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFormatTab(key)}
                className={`cursor-pointer border-b-2 py-3 font-medium transition-colors ${
                  formatTab === key
                    ? 'border-[#1D4ED8] text-[#1D4ED8]'
                    : 'border-transparent text-[#667085] hover:text-[#101828]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 py-2">
            {formatTab === 'readme' && (
              <button
                type="button"
                onClick={() => downloadTextFile('README.md', proof.githubReadme)}
                className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
              >
                <Download className="h-3.5 w-3.5" />
                README.md
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                copyText(
                  formatTab,
                  formatTab === 'resume'
                    ? proof.resumeBullets.map((b) => `• ${b}`).join('\n')
                    : formatTab === 'readme'
                      ? proof.githubReadme
                      : proof.linkedinPost,
                )
              }
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              {copiedKey === formatTab ? (
                <Check className="h-3.5 w-3.5 text-[#047857]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedKey === formatTab ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="p-6">
          {formatTab === 'resume' && (
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#667085]">
                Skills reflected: {proof.skillsTags.join(' · ')}
              </p>
              <ul className="divide-y divide-[#E4E7EC] border-y border-[#E4E7EC]">
                {proof.resumeBullets.map((bullet, i) => (
                  <li key={`${i}-${bullet.slice(0, 18)}`} className="flex items-start justify-between gap-4 py-3.5">
                    <p className="text-sm leading-relaxed text-[#101828]">• {bullet}</p>
                    <button
                      type="button"
                      onClick={() => copyText(`b-${i}`, bullet)}
                      className="shrink-0 cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      {copiedKey === `b-${i}` ? 'Copied' : 'Copy'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {formatTab === 'readme' && (
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-4 font-mono text-xs leading-relaxed text-[#101828]">
              {proof.githubReadme}
            </pre>
          )}

          {formatTab === 'linkedin' && (
            <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-5 whitespace-pre-wrap text-sm leading-relaxed text-[#101828]">
              {proof.linkedinPost}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
