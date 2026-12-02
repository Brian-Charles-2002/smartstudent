'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  ArrowUp,
  ChevronDown,
  Loader2,
  MessageCircle,
  MoreVertical,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { AIErrorBanner } from '@/components/AIErrorBanner';

interface AdminChatMessageRow {
  id: string;
  role: 'USER' | 'ASSISTANT' | string;
  content: string;
  createdAt: string;
}

interface ChatErrorState {
  code?: string | null;
  message: string;
  retryMessage?: string;
}

const PAGE_LABELS: Record<string, string> = {
  '/admin': 'Overview',
  '/admin/users': 'Users & Guardians',
  '/admin/courses': 'Classes & Subjects',
  '/admin/schedule': 'Rooms & Timetables',
  '/admin/announcements': 'Announcements',
  '/admin/approvals': 'Approvals',
  '/admin/records': 'Records & Rollover',
  '/admin/fees': 'Fees (USD / ZWG)',
  '/admin/audit-logs': 'Audit Logs',
};

function getPageLabel(pathname: string): string {
  if (PAGE_LABELS[pathname]) {
    return PAGE_LABELS[pathname];
  }
  if (pathname.startsWith('/admin/records/report-card/')) {
    return 'Report Card';
  }
  return 'Admin Portal';
}

function getStarterPrompts(pathname: string): string[] {
  if (pathname.startsWith('/admin/fees')) {
    return [
      'Summarize our USD vs ZWG fee collection rates and overdue invoices this term.',
      'How do I bulk-generate Form 4 USD tuition invoices without duplicating existing ones?',
      'Which fee payment methods are supported for recording receipts?',
    ];
  }
  if (pathname.startsWith('/admin/approvals')) {
    return [
      'Summarize all currently pending approval requests by type.',
      'Explain what happens when I approve a Stream Transfer vs Teacher Leave.',
      'Does Relief Teacher approval change permanent subject ownership?',
    ];
  }
  if (pathname.startsWith('/admin/records')) {
    return [
      'Summarize active school classes, scholars, and exam readiness this term.',
      'Explain ZIMSEC Primary Units vs O-Level vs A-Level grading scales.',
      'Walk me through running an Intra-Year vs Year-End term rollover safely.',
    ];
  }
  if (pathname.startsWith('/admin/schedule')) {
    return [
      'How many rooms and timetable slots are scheduled in the active term?',
      'What conflict rules does EduPulse enforce when scheduling lessons?',
      'Summarize pending Teacher Leave requests affecting classes right now.',
    ];
  }
  if (pathname.startsWith('/admin/announcements')) {
    return [
      'Draft a concise Term 3 closing & ZIMSEC exam readiness notice for parents/scholars.',
      'What announcements are currently active or pinned?',
      'How does Division vs Class announcement targeting work?',
    ];
  }
  if (pathname.startsWith('/admin/users')) {
    return [
      'Break down active Admins, Teachers, Scholars (Day vs Boarding) right now.',
      'What CSV columns are required for bulk scholar import?',
      'How do I capture emergency & guardian contacts when onboarding scholars?',
    ];
  }
  if (pathname.startsWith('/admin/courses')) {
    return [
      'List active homeroom classes, teachers, and capacities for this term.',
      'What happens when I place scholars into a homeroom class stream?',
      'How do compulsory vs elective subjects work across Grade 1 to Form 6?',
    ];
  }
  return [
    'Give me a quick operational briefing for this term (scholars, fees, approvals).',
    'Which approvals or overdue fee ledgers need attention right now?',
    'Draft a short staff & scholar notice reminding everyone about term deadlines.',
  ];
}

export function AdminChatWidget() {
  const pathname = usePathname() || '/admin';
  const dialogId = useId();
  const titleId = useId();
  const inputId = useId();
  const menuId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [messages, setMessages] = useState<AdminChatMessageRow[]>([]);
  const [draft, setDraft] = useState('');
  const [errorState, setErrorState] = useState<ChatErrorState | null>(null);

  const pageLabel = useMemo(() => getPageLabel(pathname), [pathname]);
  const starterPrompts = useMemo(() => getStarterPrompts(pathname), [pathname]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setErrorState(null);
    try {
      const response = await fetch('/api/admin/assistant/chat', {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => ({}))) as {
        messages?: AdminChatMessageRow[];
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setErrorState({
          code: json.code ?? null,
          message: json.error ?? 'Failed to load chat history.',
        });
        return;
      }
      setMessages(Array.isArray(json.messages) ? json.messages : []);
      setHasLoadedHistory(true);
    } catch {
      setErrorState({
        message: 'Network error while loading chat history.',
      });
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const openChat = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.show();
    }
    setIsOpen(true);
    if (!hasLoadedHistory && !loadingHistory) {
      void loadHistory();
    }
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [hasLoadedHistory, loadingHistory, loadHistory]);

  const closeChat = useCallback(() => {
    setMenuOpen(false);
    const dialog = dialogRef.current;
    if (dialog && dialog.open) {
      dialog.close();
    }
    setIsOpen(false);
    requestAnimationFrame(() => {
      launcherRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [isOpen, messages.length, sending, scrollToBottom]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [menuOpen]);

  async function sendMessage(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setErrorState(null);
    const optimisticId = `temp-${Date.now()}`;
    const optimisticUserMsg: AdminChatMessageRow = {
      id: optimisticId,
      role: 'USER',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setDraft('');

    try {
      const response = await fetch('/api/admin/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          currentPage: pathname,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        userMessage?: AdminChatMessageRow;
        assistantMessage?: AdminChatMessageRow;
        error?: string;
        code?: string;
      };

      if (!response.ok || !json.userMessage || !json.assistantMessage) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        setDraft(trimmed);
        setErrorState({
          code: json.code ?? null,
          message: json.error ?? 'Failed to get AI response.',
          retryMessage: trimmed,
        });
        return;
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        json.userMessage!,
        json.assistantMessage!,
      ]);
      setHasLoadedHistory(true);
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setDraft(trimmed);
      setErrorState({
        message: 'Network error while contacting Admin AI.',
        retryMessage: trimmed,
      });
    } finally {
      setSending(false);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }

  async function handleClearHistory() {
    if (clearing || sending) return;
    setMenuOpen(false);
    setClearing(true);
    setErrorState(null);
    try {
      const response = await fetch('/api/admin/assistant/chat', {
        method: 'DELETE',
      });
      const json = (await response.json().catch(() => ({}))) as {
        cleared?: boolean;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setErrorState({
          code: json.code ?? null,
          message: json.error ?? 'Failed to clear chat history.',
        });
        return;
      }
      setMessages([]);
      setHasLoadedHistory(true);
    } catch {
      setErrorState({
        message: 'Network error while clearing chat history.',
      });
    } finally {
      setClearing(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(draft);
    }
  }

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (menuOpen) {
        setMenuOpen(false);
        return;
      }
      closeChat();
    }
  }

  return (
    <div className="print:hidden">
      {!isOpen ? (
        <button
          ref={launcherRef}
          type="button"
          onClick={openChat}
          aria-expanded={isOpen}
          aria-controls={dialogId}
          className="fixed right-5 bottom-5 z-40 inline-flex items-center gap-2.5 rounded-full bg-neutral-900 px-5 py-3 text-sm font-medium text-white shadow-lg ring-1 ring-black/10 transition hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        >
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
          <span>Chat with AI</span>
        </button>
      ) : null}

      <dialog
        id={dialogId}
        ref={dialogRef}
        aria-labelledby={titleId}
        onKeyDown={handleDialogKeyDown}
        className="fixed inset-auto right-5 bottom-5 z-40 m-0 hidden h-[min(560px,calc(100vh-3rem))] w-[min(390px,calc(100vw-2rem))] max-h-none max-w-none flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl open:flex print:hidden"
      >
        {/* Clean white top header matching floating chat card */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageCircle
              className="h-5 w-5 shrink-0 text-neutral-900"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id={titleId}
                  className="text-sm font-semibold text-neutral-900"
                >
                  Chat
                </h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  Admin AI
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500">{pageLabel}</p>
            </div>
          </div>

          <div className="flex items-center gap-1" ref={menuContainerRef}>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Chat options"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-controls={menuId}
                className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
              >
                <MoreVertical className="h-4 w-4" aria-hidden="true" />
              </button>

              {menuOpen ? (
                <div
                  id={menuId}
                  role="menu"
                  aria-label="Chat actions"
                  className="absolute right-0 z-50 mt-1 w-44 rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void loadHistory();
                    }}
                    disabled={loadingHistory}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Refresh history
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleClearHistory()}
                    disabled={clearing || messages.length === 0}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {clearing ? 'Clearing...' : 'Clear chat'}
                  </button>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={closeChat}
              aria-label="Minimize chat"
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Scrollable message thread */}
        <div
          aria-live="polite"
          aria-relevant="additions"
          className="flex-1 space-y-3 overflow-y-auto overscroll-contain bg-white px-4 py-4"
        >
          {errorState ? (
            <AIErrorBanner
              errorCode={errorState.code}
              message={errorState.message}
              onRetry={
                errorState.retryMessage
                  ? () => void sendMessage(errorState.retryMessage!)
                  : () => void loadHistory()
              }
            />
          ) : null}

          {loadingHistory && messages.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-4 py-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-slate-900">
                  EduPulse Admin AI Assistant
                </p>
                <p className="mt-1">
                  Ask questions about active term classes, ZIMSEC report workflows,
                  pending approvals, or strictly separated USD &amp; ZWG fee ledgers
                  while you work on <span className="font-medium">{pageLabel}</span>.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  Suggested questions
                </p>
                <div className="flex flex-col gap-2">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      disabled={sending}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'USER';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-neutral-900 text-white'
                        : 'border border-slate-200/80 bg-slate-100 text-slate-800'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              );
            })
          )}

          {sending ? (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-100 px-3.5 py-2 text-xs text-slate-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Thinking...
              </div>
            </div>
          ) : null}

          <div ref={messagesEndRef} />
        </div>

        {/* Bottom rounded input box matching floating chat reference */}
        <form onSubmit={handleFormSubmit} className="bg-white p-3">
          <label htmlFor={inputId} className="sr-only">
            Message Admin AI assistant
          </label>
          <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2 shadow-sm transition focus-within:border-neutral-400 focus-within:ring-2 focus-within:ring-neutral-900/10">
            <textarea
              ref={inputRef}
              id={inputId}
              rows={1}
              maxLength={4000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
              disabled={sending}
              placeholder="Type your message..."
              className="max-h-28 min-h-6 flex-1 resize-none bg-transparent py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || draft.trim().length === 0}
              aria-label="Send message"
              className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white transition hover:bg-neutral-800 disabled:bg-slate-200 disabled:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
