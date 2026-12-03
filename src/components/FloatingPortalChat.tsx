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
import { FormattedChatMessage } from '@/components/FormattedChatMessage';

export interface PortalChatMessageRow {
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

export interface FloatingPortalChatProps {
  endpoint: string;
  defaultPath: string;
  badgeLabel: string;
  welcomeTitle: string;
  welcomeDescription: string;
  inputAriaLabel: string;
  getPageLabel: (pathname: string) => string;
  getStarterPrompts: (pathname: string) => string[];
}

export function FloatingPortalChat({
  endpoint,
  defaultPath,
  badgeLabel,
  welcomeTitle,
  welcomeDescription,
  inputAriaLabel,
  getPageLabel,
  getStarterPrompts,
}: FloatingPortalChatProps) {
  const pathname = usePathname() || defaultPath;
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
  const [messages, setMessages] = useState<PortalChatMessageRow[]>([]);
  const [streamingContent, setStreamingContent] = useState('');
  const [draft, setDraft] = useState('');
  const [errorState, setErrorState] = useState<ChatErrorState | null>(null);

  const pageLabel = useMemo(() => getPageLabel(pathname), [getPageLabel, pathname]);
  const starterPrompts = useMemo(
    () => getStarterPrompts(pathname),
    [getStarterPrompts, pathname]
  );

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setErrorState(null);
    try {
      const response = await fetch(endpoint, { cache: 'no-store' });
      const json = (await response.json().catch(() => ({}))) as {
        messages?: PortalChatMessageRow[];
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
  }, [endpoint]);

  // Preload history silently on mount so opening the panel is instant
  useEffect(() => {
    if (!hasLoadedHistory && !loadingHistory) {
      void loadHistory();
    }
  }, [hasLoadedHistory, loadingHistory, loadHistory]);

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
  }, [isOpen, messages.length, streamingContent, sending, scrollToBottom]);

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
    setStreamingContent('');
    setErrorState(null);
    const optimisticId = `temp-${Date.now()}`;
    const optimisticUserMsg: PortalChatMessageRow = {
      id: optimisticId,
      role: 'USER',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setDraft('');

    const failAndRestore = (err: ChatErrorState) => {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setStreamingContent('');
      setDraft(trimmed);
      setErrorState(err);
    };

    try {
      const response = await fetch(`${endpoint}?stream=1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          currentPage: pathname,
        }),
      });

      const contentType = response.headers.get('content-type') ?? '';

      if (response.ok && contentType.includes('application/x-ndjson') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let lineBuffer = '';
        let completedUserMsg: PortalChatMessageRow | undefined;
        let completedAssistantMsg: PortalChatMessageRow | undefined;
        let accumulated = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          lineBuffer += decoder.decode(value, { stream: true });

          let newlineIdx = lineBuffer.indexOf('\n');
          while (newlineIdx !== -1) {
            const rawLine = lineBuffer.slice(0, newlineIdx).trim();
            lineBuffer = lineBuffer.slice(newlineIdx + 1);
            if (rawLine.length > 0) {
              const event = JSON.parse(rawLine) as {
                type: 'delta' | 'done' | 'error';
                text?: string;
                userMessage?: PortalChatMessageRow;
                assistantMessage?: PortalChatMessageRow;
                code?: string;
                error?: string;
              };
              if (event.type === 'delta' && event.text) {
                accumulated += event.text;
                setStreamingContent(accumulated);
              } else if (event.type === 'done') {
                completedUserMsg = event.userMessage;
                completedAssistantMsg = event.assistantMessage;
              } else if (event.type === 'error') {
                failAndRestore({
                  code: event.code ?? null,
                  message: event.error ?? 'Failed to get AI response.',
                  retryMessage: trimmed,
                });
                return;
              }
            }
            newlineIdx = lineBuffer.indexOf('\n');
          }
        }

        const trailing = `${lineBuffer}${decoder.decode()}`.trim();
        if (trailing.length > 0) {
          const event = JSON.parse(trailing) as {
            type: 'delta' | 'done' | 'error';
            text?: string;
            userMessage?: PortalChatMessageRow;
            assistantMessage?: PortalChatMessageRow;
            code?: string;
            error?: string;
          };
          if (event.type === 'done') {
            completedUserMsg = event.userMessage;
            completedAssistantMsg = event.assistantMessage;
          } else if (event.type === 'error') {
            failAndRestore({
              code: event.code ?? null,
              message: event.error ?? 'Failed to get AI response.',
              retryMessage: trimmed,
            });
            return;
          }
        }

        if (!completedUserMsg || !completedAssistantMsg) {
          failAndRestore({
            message: 'AI stream ended before completing the response.',
            retryMessage: trimmed,
          });
          return;
        }

        setStreamingContent('');
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== optimisticId),
          completedUserMsg,
          completedAssistantMsg,
        ]);
        setHasLoadedHistory(true);
        return;
      }

      const json = (await response.json().catch(() => ({}))) as {
        userMessage?: PortalChatMessageRow;
        assistantMessage?: PortalChatMessageRow;
        error?: string;
        code?: string;
      };

      if (!response.ok || !json.userMessage || !json.assistantMessage) {
        failAndRestore({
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
      failAndRestore({
        message: 'Network error while contacting AI assistant.',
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
      const response = await fetch(endpoint, { method: 'DELETE' });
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
                  {badgeLabel}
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

          {messages.length === 0 ? (
            <div className="space-y-4 py-2">
              {loadingHistory ? (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Syncing previous messages...
                </p>
              ) : null}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-slate-900">{welcomeTitle}</p>
                <p className="mt-1">
                  {welcomeDescription}{' '}
                  <span className="font-medium">{pageLabel}</span>.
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
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isUser
                        ? 'whitespace-pre-wrap bg-neutral-900 text-white'
                        : 'border border-slate-200/80 bg-slate-100 text-slate-800'
                    }`}
                  >
                    {isUser ? (
                      msg.content
                    ) : (
                      <FormattedChatMessage content={msg.content} />
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending ? (
            streamingContent.length > 0 ? (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl border border-slate-200/80 bg-slate-100 px-3.5 py-2.5 text-xs leading-relaxed text-slate-800">
                  <FormattedChatMessage content={streamingContent} />
                </div>
              </div>
            ) : (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-100 px-3.5 py-2 text-xs text-slate-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Thinking...
                </div>
              </div>
            )
          ) : null}

          <div ref={messagesEndRef} />
        </div>

        <form onSubmit={handleFormSubmit} className="bg-white p-3">
          <label htmlFor={inputId} className="sr-only">
            {inputAriaLabel}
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
