'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  HelpCircle,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { AIErrorBanner } from '@/components/AIErrorBanner';
import type { PracticeQuiz } from '@/lib/ai/schemas';
import type { StudentProgressSnapshot } from '@/lib/analytics/studentMetrics';

interface QuizAttempt {
  answers: number[];
  score: number;
  total: number;
  percentage: number;
  completedAt: string;
}

interface StoredQuiz {
  id: string;
  provider: string;
  model: string;
  generatedAt: string;
  courseId: string;
  payload: PracticeQuiz;
  attempt: QuizAttempt | null;
}

export function PracticeQuizPanel() {
  const [snapshot, setSnapshot] = useState<StudentProgressSnapshot | null>(null);
  const [quizzes, setQuizzes] = useState<StoredQuiz[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [topicInput, setTopicInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [quizAIError, setQuizAIError] = useState<{
    code: string | null;
    message: string;
  } | null>(null);

  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [answersByQuizId, setAnswersByQuizId] = useState<Record<string, number[]>>({});
  const [submittingQuizId, setSubmittingQuizId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadQuizContext = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, quizzesRes] = await Promise.all([
        fetch('/api/student/dashboard', { cache: 'no-store' }),
        fetch('/api/student/coach/practice-quiz', { cache: 'no-store' }),
      ]);
      const dashJson = (await dashRes.json().catch(() => ({}))) as {
        snapshot?: StudentProgressSnapshot;
      };
      if (dashRes.ok && dashJson.snapshot) {
        setSnapshot(dashJson.snapshot);
        setSelectedCourseId((prev) => prev || dashJson.snapshot!.courses[0]?.courseId || '');
      }
      const quizzesJson = (await quizzesRes.json().catch(() => ({}))) as {
        quizzes?: StoredQuiz[];
      };
      if (quizzesRes.ok && Array.isArray(quizzesJson.quizzes)) {
        setQuizzes(quizzesJson.quizzes);
        setActiveQuizId((prev) => prev || quizzesJson.quizzes![0]?.id || null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQuizContext();
  }, [loadQuizContext]);

  const selectedCourse = useMemo(
    () =>
      snapshot?.courses.find((c) => c.courseId === selectedCourseId) ??
      snapshot?.courses[0] ??
      null,
    [snapshot, selectedCourseId]
  );

  const suggestedTopics = useMemo(() => {
    if (!selectedCourse) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const wt of selectedCourse.weakTopics) {
      if (wt.topic && !seen.has(wt.topic)) {
        seen.add(wt.topic);
        list.push(wt.topic);
      }
    }
    return list;
  }, [selectedCourse]);

  useEffect(() => {
    if (selectedCourse && !topicInput && suggestedTopics[0]) {
      setTopicInput(suggestedTopics[0]);
    }
  }, [selectedCourse, suggestedTopics, topicInput]);

  async function handleGenerateQuiz(event: FormEvent) {
    event.preventDefault();
    if (!selectedCourseId || generating) return;

    setGenerating(true);
    setQuizAIError(null);
    setSubmitError(null);
    try {
      const response = await fetch('/api/student/coach/practice-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: selectedCourseId,
          ...(topicInput.trim() ? { topic: topicInput.trim() } : {}),
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        quiz?: StoredQuiz;
        error?: string;
        code?: string;
      };
      if (!response.ok || !json.quiz) {
        setQuizAIError({
          code: json.code ?? null,
          message: json.error ?? 'Failed to generate ZIMSEC practice quiz.',
        });
        return;
      }
      setQuizzes((prev) => [json.quiz!, ...prev]);
      setActiveQuizId(json.quiz.id);
      setAnswersByQuizId((prev) => ({
        ...prev,
        [json.quiz!.id]: Array(json.quiz!.payload.questions.length).fill(-1),
      }));
    } catch {
      setQuizAIError({
        code: 'NETWORK_ERROR',
        message: 'Network error while generating practice quiz.',
      });
    } finally {
      setGenerating(false);
    }
  }

  const activeQuiz = useMemo(
    () => quizzes.find((q) => q.id === activeQuizId) ?? quizzes[0] ?? null,
    [quizzes, activeQuizId]
  );

  const currentAnswers = useMemo(() => {
    if (!activeQuiz) return [];
    if (activeQuiz.attempt) return activeQuiz.attempt.answers;
    return (
      answersByQuizId[activeQuiz.id] ??
      Array(activeQuiz.payload.questions.length).fill(-1)
    );
  }, [activeQuiz, answersByQuizId]);

  function selectOption(questionIndex: number, optionIndex: number) {
    if (!activeQuiz || activeQuiz.attempt) return;
    setSubmitError(null);
    setAnswersByQuizId((prev) => {
      const existing =
        prev[activeQuiz.id] ?? Array(activeQuiz.payload.questions.length).fill(-1);
      const next = [...existing];
      next[questionIndex] = optionIndex;
      return { ...prev, [activeQuiz.id]: next };
    });
  }

  async function handleSubmitQuiz() {
    if (!activeQuiz || activeQuiz.attempt || submittingQuizId) return;
    const answers = currentAnswers;
    if (answers.some((a) => a < 0 || a > 3)) {
      setSubmitError('Please select an answer for every question before marking.');
      return;
    }

    setSubmittingQuizId(activeQuiz.id);
    setSubmitError(null);
    try {
      const response = await fetch(`/api/student/coach/practice-quiz/${activeQuiz.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        quiz?: StoredQuiz;
        error?: string;
      };
      if (!response.ok || !json.quiz) {
        setSubmitError(json.error ?? 'Failed to mark practice quiz.');
        return;
      }
      setQuizzes((prev) =>
        prev.map((q) => (q.id === json.quiz!.id ? json.quiz! : q))
      );
    } catch {
      setSubmitError('Network error while grading quiz.');
    } finally {
      setSubmittingQuizId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              AI ZIMSEC Practice Quiz &amp; Weak-Topic Revision
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Pick a subject and weak topic to generate a 5-question practice quiz with instant marking and worked explanations.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadQuizContext()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Reload Quizzes
        </button>
      </div>

      {/* Generator Bar */}
      <form
        onSubmit={(e) => void handleGenerateQuiz(e)}
        className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 md:grid-cols-12"
      >
        <div className="md:col-span-4">
          <label
            htmlFor="quiz-subject"
            className="block text-xs font-semibold text-slate-700"
          >
            Subject
          </label>
          <select
            id="quiz-subject"
            value={selectedCourseId}
            onChange={(e) => {
              setSelectedCourseId(e.target.value);
              setTopicInput('');
            }}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
          >
            {(snapshot?.courses ?? []).map((c) => (
              <option key={c.courseId} value={c.courseId}>
                {c.courseCode} · {c.courseTitle}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-5">
          <label
            htmlFor="quiz-topic"
            className="block text-xs font-semibold text-slate-700"
          >
            Topic to Practice
          </label>
          <input
            id="quiz-topic"
            type="text"
            value={topicInput}
            onChange={(e) => setTopicInput(e.target.value)}
            placeholder="e.g., Percentages, Quadratic Equations, Photosynthesis"
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          {suggestedTopics.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {suggestedTopics.slice(0, 4).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTopicInput(t)}
                  className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100"
                >
                  {t}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex items-end md:col-span-3">
          <button
            type="submit"
            disabled={!selectedCourseId || generating}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {generating ? 'Generating Quiz...' : 'Generate 5-Question Quiz'}
          </button>
        </div>
      </form>

      {quizAIError ? (
        <div className="mt-4">
          <AIErrorBanner
            errorCode={quizAIError.code}
            message={quizAIError.message}
          />
        </div>
      ) : null}

      {/* Quiz Selector & Interactive Runner */}
      {quizzes.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center text-xs text-slate-500">
          No practice quizzes generated yet. Choose a subject and topic above to start revising.
        </div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          {/* Quiz History List */}
          <div className="space-y-2 lg:col-span-4">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Recent Practice Quizzes
            </p>
            <div className="space-y-2">
              {quizzes.map((quiz) => {
                const isSelected = activeQuiz?.id === quiz.id;
                return (
                  <button
                    key={quiz.id}
                    type="button"
                    onClick={() => {
                      setActiveQuizId(quiz.id);
                      setSubmitError(null);
                    }}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-indigo-400 bg-indigo-50/60'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-700">
                        {quiz.payload.courseCode}
                      </span>
                      {quiz.attempt ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                          {quiz.attempt.score}/{quiz.attempt.total} ({quiz.attempt.percentage}%)
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                          In Progress
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-slate-900">
                      {quiz.payload.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Topic: {quiz.payload.topic}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Quiz Runner */}
          {activeQuiz ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/40 p-4 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {activeQuiz.payload.title}
                  </p>
                  <p className="text-xs text-slate-500">
                    {activeQuiz.payload.courseCode} · Topic: {activeQuiz.payload.topic}
                  </p>
                </div>
                {activeQuiz.attempt ? (
                  <span className="rounded-xl bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                    Score: {activeQuiz.attempt.score}/{activeQuiz.attempt.total} (
                    {activeQuiz.attempt.percentage}%)
                  </span>
                ) : null}
              </div>

              {submitError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {submitError}
                </div>
              ) : null}

              <div className="space-y-4">
                {activeQuiz.payload.questions.map((q, qIdx) => {
                  const chosen = currentAnswers[qIdx] ?? -1;
                  const isGraded = Boolean(activeQuiz.attempt);
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 text-xs"
                    >
                      <p className="font-semibold text-slate-900">
                        {qIdx + 1}. {q.question}
                      </p>

                      <div className="mt-2.5 space-y-1.5">
                        {q.options.map((opt, oIdx) => {
                          const selected = chosen === oIdx;
                          const isCorrectOption = q.correctIndex === oIdx;
                          let style = 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
                          if (isGraded) {
                            if (isCorrectOption) {
                              style = 'border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold';
                            } else if (selected && !isCorrectOption) {
                              style = 'border-rose-300 bg-rose-50 text-rose-900';
                            }
                          } else if (selected) {
                            style = 'border-indigo-500 bg-indigo-50 text-indigo-900 font-semibold';
                          }

                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={isGraded}
                              onClick={() => selectOption(qIdx, oIdx)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition ${style}`}
                            >
                              <span>
                                {String.fromCharCode(65 + oIdx)}. {opt}
                              </span>
                              {isGraded && isCorrectOption ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                              ) : isGraded && selected && !isCorrectOption ? (
                                <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>

                      {isGraded ? (
                        <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-700">
                          <span className="font-semibold text-slate-900">Explanation: </span>
                          {q.explanation}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {!activeQuiz.attempt ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={submittingQuizId === activeQuiz.id}
                    onClick={() => void handleSubmitQuiz()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {submittingQuizId === activeQuiz.id ? 'Marking...' : 'Check Answers'}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
