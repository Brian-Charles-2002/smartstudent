'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CalendarDays,
  CheckSquare,
  ListChecks,
  RefreshCw,
  Send,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { AIErrorBanner } from '@/components/AIErrorBanner';
import { FormattedChatMessage } from '@/components/FormattedChatMessage';
import { PracticeQuizPanel } from '@/components/student/PracticeQuizPanel';
import type { StudyPlan } from '@/lib/ai/schemas';

interface StudyPlanInsight {
  id: string;
  scope: string;
  targetId: string;
  type: string;
  provider: string;
  model: string;
  generatedAt: string;
  createdBy: {
    id: string;
    name: string;
    email: string;
  };
  payload: StudyPlan;
}

interface CoachMessage {
  id: string;
  studentId: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  createdAt: string;
}

const STARTER_PROMPTS = [
  'What should I focus on this week?',
  'What do I need on remaining work to reach 85%?',
  'Which topic is hurting my average most?',
] as const;

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function StudentCoachPage() {
  const [planInsight, setPlanInsight] = useState<StudyPlanInsight | null>(null);
  const [loadingPlan, setLoadingPlan] = useState(true);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [planLoadError, setPlanLoadError] = useState<string | null>(null);
  const [planAIError, setPlanAIError] = useState<{
    code: string | null;
    message: string;
  } | null>(null);

  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [streamingContent, setStreamingContent] = useState('');
  const [loadingChat, setLoadingChat] = useState(true);
  const [chatLoadError, setChatLoadError] = useState<string | null>(null);
  const [sendingChat, setSendingChat] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(null);
  const [chatAIError, setChatAIError] = useState<{
    code: string | null;
    message: string;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const skipNextScrollRef = useRef(true);

  const loadStudyPlan = useCallback(async () => {
    setLoadingPlan(true);
    setPlanLoadError(null);
    try {
      const response = await fetch('/api/student/coach/study-plan', {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as {
        insight?: StudyPlanInsight | null;
        error?: string;
      };
      if (!response.ok) {
        setPlanLoadError(json.error ?? 'Failed to load cached study plan.');
        return;
      }
      setPlanInsight(json.insight ?? null);
    } catch {
      setPlanLoadError('Unable to reach server while loading study plan.');
    } finally {
      setLoadingPlan(false);
    }
  }, []);

  const loadChatHistory = useCallback(async () => {
    skipNextScrollRef.current = true;
    setLoadingChat(true);
    setChatLoadError(null);
    try {
      const response = await fetch('/api/student/coach/chat', {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as {
        messages?: CoachMessage[];
        error?: string;
      };
      if (!response.ok) {
        setChatLoadError(json.error ?? 'Failed to load Study Coach conversation.');
        return;
      }
      setMessages(Array.isArray(json.messages) ? json.messages : []);
    } catch {
      setChatLoadError('Unable to reach server while loading chat history.');
    } finally {
      setLoadingChat(false);
    }
  }, []);

  useEffect(() => {
    void loadStudyPlan();
    void loadChatHistory();
  }, [loadStudyPlan, loadChatHistory]);

  useEffect(() => {
    if (skipNextScrollRef.current) {
      if (!loadingChat) {
        skipNextScrollRef.current = false;
      }
      return;
    }
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sendingChat, loadingChat]);

  async function handleGenerateStudyPlan() {
    setGeneratingPlan(true);
    setPlanAIError(null);
    try {
      const response = await fetch('/api/student/coach/study-plan', {
        method: 'POST',
      });
      const json = (await response.json().catch(() => ({}))) as {
        insight?: StudyPlanInsight;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setPlanAIError({
          code: json.code ?? null,
          message: json.error ?? 'Failed to generate weekly study plan.',
        });
        return;
      }
      if (json.insight) {
        setPlanInsight(json.insight);
      }
    } catch {
      setPlanAIError({
        code: 'NETWORK_ERROR',
        message: 'Network error while generating weekly study plan.',
      });
    } finally {
      setGeneratingPlan(false);
    }
  }

  async function sendChatMessage(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || loadingChat || sendingChat) return;

    skipNextScrollRef.current = false;
    setSendingChat(true);
    setStreamingContent('');
    setChatAIError(null);
    setLastFailedMessage(null);

    try {
      const response = await fetch('/api/student/coach/chat?stream=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed, currentPage: '/student/coach' }),
      });

      const contentType = response.headers.get('content-type') ?? '';
      if (response.ok && contentType.includes('application/x-ndjson') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let completedUser: CoachMessage | undefined;
        let completedAssistant: CoachMessage | undefined;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let nl = buffer.indexOf('\n');
          while (nl !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (line) {
              const event = JSON.parse(line) as {
                type: 'delta' | 'done' | 'error';
                text?: string;
                userMessage?: CoachMessage;
                assistantMessage?: CoachMessage;
                code?: string;
                error?: string;
              };
              if (event.type === 'delta' && event.text) {
                accumulated += event.text;
                setStreamingContent(accumulated);
              } else if (event.type === 'done') {
                completedUser = event.userMessage;
                completedAssistant = event.assistantMessage;
              } else if (event.type === 'error') {
                setLastFailedMessage(trimmed);
                setStreamingContent('');
                setChatAIError({
                  code: event.code ?? null,
                  message: event.error ?? 'Unable to reach AI Study Coach.',
                });
                return;
              }
            }
            nl = buffer.indexOf('\n');
          }
        }

        const tail = `${buffer}${decoder.decode()}`.trim();
        if (tail) {
          const event = JSON.parse(tail) as {
            type: 'delta' | 'done' | 'error';
            userMessage?: CoachMessage;
            assistantMessage?: CoachMessage;
            code?: string;
            error?: string;
          };
          if (event.type === 'done') {
            completedUser = event.userMessage;
            completedAssistant = event.assistantMessage;
          } else if (event.type === 'error') {
            setLastFailedMessage(trimmed);
            setStreamingContent('');
            setChatAIError({
              code: event.code ?? null,
              message: event.error ?? 'Unable to reach AI Study Coach.',
            });
            return;
          }
        }

        if (!completedUser || !completedAssistant) {
          setLastFailedMessage(trimmed);
          setStreamingContent('');
          setChatAIError({
            code: 'AI_PROVIDER_ERROR',
            message: 'AI stream ended before completing the response.',
          });
          return;
        }

        setStreamingContent('');
        setChatInput('');
        setMessages((prev) => [...prev, completedUser, completedAssistant]);
        return;
      }

      const json = (await response.json().catch(() => ({}))) as {
        userMessage?: CoachMessage;
        assistantMessage?: CoachMessage;
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        setLastFailedMessage(trimmed);
        setChatAIError({
          code: json.code ?? null,
          message: json.error ?? 'Unable to reach AI Study Coach.',
        });
        return;
      }

      setChatInput('');
      setMessages((prev) => {
        const next = [...prev];
        if (json.userMessage) next.push(json.userMessage);
        if (json.assistantMessage) next.push(json.assistantMessage);
        return next;
      });
    } catch {
      setLastFailedMessage(trimmed);
      setStreamingContent('');
      setChatAIError({
        code: 'NETWORK_ERROR',
        message: 'Network error while sending message to AI Study Coach.',
      });
    } finally {
      setSendingChat(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendChatMessage(chatInput);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendChatMessage(chatInput);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <Link
            href="/student"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
          <div className="mt-2 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                AI Personal Study Coach
              </h1>
              <p className="text-xs text-slate-600">
                Grounded in your live grades, weak topics, target-grade math, and upcoming
                deadlines
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadStudyPlan();
            void loadChatHistory();
          }}
          disabled={loadingPlan || loadingChat}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 sm:self-center"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingPlan || loadingChat ? 'animate-spin' : ''}`}
          />
          Refresh
        </button>
      </div>

      {/* Main 2-column layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left/Top Panel: Weekly Study Plan */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-slate-900">Weekly Study Plan</h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Prioritized by weak topics, missing work, and upcoming due dates
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerateStudyPlan()}
              disabled={generatingPlan || loadingPlan}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
            >
              <Sparkles className={`h-3.5 w-3.5 ${generatingPlan ? 'animate-pulse' : ''}`} />
              {generatingPlan
                ? 'Generating...'
                : planInsight
                  ? 'Regenerate Plan'
                  : 'Generate Plan'}
            </button>
          </div>

          {planLoadError ? (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {planLoadError}
            </div>
          ) : null}

          {planAIError ? (
            <div className="mt-4">
              <AIErrorBanner
                errorCode={planAIError.code}
                message={planAIError.message}
                onRetry={() => void handleGenerateStudyPlan()}
              />
            </div>
          ) : null}

          {loadingPlan ? (
            <div className="mt-4 space-y-3">
              <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : planInsight ? (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                <span>
                  Generated {formatDateTime(planInsight.generatedAt)}
                </span>
                <span className="font-mono">
                  {planInsight.provider}/{planInsight.model}
                </span>
              </div>

              <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5">
                <p className="text-xs font-semibold text-indigo-950">Plan Overview</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">
                  {planInsight.payload.overview}
                </p>
              </div>

              {planInsight.payload.priorities.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <ListChecks className="h-4 w-4 text-indigo-600" />
                    Top Priorities
                  </div>
                  {planInsight.payload.priorities.map((priority, idx) => (
                    <div
                      key={`${priority.courseCode}-${priority.topic}-${idx}`}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                          {priority.courseCode}
                        </span>
                        <span className="font-semibold text-slate-900">{priority.topic}</span>
                      </div>
                      <p className="mt-1.5 text-slate-600">{priority.reason}</p>
                      {priority.actionItems.length > 0 ? (
                        <ul className="mt-2 space-y-1 text-slate-700">
                          {priority.actionItems.map((action, aIdx) => (
                            <li key={aIdx} className="flex items-start gap-1.5">
                              <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              <span>{action}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {planInsight.payload.weeklySchedule.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-800">Weekly Schedule</p>
                  <div className="space-y-2">
                    {planInsight.payload.weeklySchedule.map((slot, idx) => (
                      <div
                        key={`${slot.day}-${idx}`}
                        className="rounded-xl border border-slate-200/80 bg-white p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{slot.day}</span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {slot.focus}
                          </span>
                        </div>
                        {slot.tasks.length > 0 ? (
                          <ul className="mt-1.5 list-inside list-disc space-y-0.5 text-slate-600">
                            {slot.tasks.map((task, tIdx) => (
                              <li key={tIdx}>{task}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
              <CalendarDays className="h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-900">
                No study plan generated yet
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Click &ldquo;Generate Plan&rdquo; to create a personalized weekly schedule tailored
                to your subjects and deadlines.
              </p>
            </div>
          )}
        </section>

        {/* Right/Main Panel: Persistent Progress Q&A Chat */}
        <section className="flex min-h-[36rem] flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Progress Q&amp;A Assistant
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Ask about target grades, weak topics, or what to tackle next. Conversation history is
              saved automatically.
            </p>

            {/* Quick Starter Chips */}
            <div className="mt-3 flex flex-wrap gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loadingChat || sendingChat}
                  onClick={() => void sendChatMessage(prompt)}
                  className="rounded-full border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-left text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {chatLoadError ? (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{chatLoadError}</span>
            </div>
          ) : null}

          {/* Message History */}
          <div className="my-4 flex-1 space-y-3 overflow-y-auto pr-1">
            {loadingChat ? (
              <div className="space-y-3">
                <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
                <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full min-h-[14rem] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
                <Sparkles className="h-8 w-8 text-indigo-300" />
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  Start a conversation with your Study Coach
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Pick a quick question above or type your own question below about your current
                  grades, attendance, or upcoming work.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'USER';
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2.5 ${
                      isUser ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {!isUser ? (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                        <Bot className="h-4 w-4" />
                      </div>
                    ) : null}

                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed ${
                        isUser
                          ? 'bg-indigo-600 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-800'
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      ) : (
                        <FormattedChatMessage content={msg.content} />
                      )}
                      <p
                        className={`mt-1 text-[10px] ${
                          isUser ? 'text-indigo-200' : 'text-slate-400'
                        }`}
                      >
                        {formatTime(msg.createdAt)}
                      </p>
                    </div>

                    {isUser ? (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-700">
                        <UserIcon className="h-4 w-4" />
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}

            {sendingChat ? (
              <div className="flex items-start gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="max-w-[85%] rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-800">
                  {streamingContent.length > 0 ? (
                    <FormattedChatMessage content={streamingContent} />
                  ) : (
                    <span className="text-slate-500">Analyzing your course metrics...</span>
                  )}
                </div>
              </div>
            ) : null}

            <div ref={chatEndRef} />
          </div>

          {chatAIError ? (
            <div className="mb-3">
              <AIErrorBanner
                errorCode={chatAIError.code}
                message={chatAIError.message}
                onRetry={
                  lastFailedMessage
                    ? () => void sendChatMessage(lastFailedMessage)
                    : undefined
                }
              />
            </div>
          ) : null}

          {/* Input Bar */}
          <form
            onSubmit={handleFormSubmit}
            className="flex items-end gap-2 border-t border-slate-100 pt-3"
          >
            <label htmlFor="coach-chat-input" className="sr-only">
              Ask your AI Study Coach
            </label>
            <textarea
              id="coach-chat-input"
              rows={2}
              value={chatInput}
              disabled={sendingChat}
              onChange={(event) => setChatInput(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about your grades, weak topics, or target feasibility..."
              className="min-h-[2.75rem] flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={loadingChat || sendingChat || !chatInput.trim()}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>
        </section>
      </div>

      {/* Interactive ZIMSEC Practice Quiz */}
      <PracticeQuizPanel />
    </div>
  );
}
