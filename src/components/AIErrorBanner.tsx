'use client';

import { AlertTriangle, KeyRound, RefreshCw } from 'lucide-react';

export interface AIErrorBannerProps {
  errorCode?: string | null;
  message?: string | null;
  onRetry?: () => void;
}

/**
 * Displays actionable guidance when real AI insights cannot be generated
 * (for example, 503 AI_NOT_CONFIGURED or 502 AI_PROVIDER_ERROR).
 */
export function AIErrorBanner({ errorCode, message, onRetry }: AIErrorBannerProps) {
  const isNotConfigured = errorCode === 'AI_NOT_CONFIGURED';
  const isProviderError = errorCode === 'AI_PROVIDER_ERROR';

  return (
    <div
      role="alert"
      className={`rounded-xl border p-4 text-sm ${
        isNotConfigured
          ? 'border-amber-200 bg-amber-50/90 text-amber-950'
          : 'border-rose-200 bg-rose-50/90 text-rose-950'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            isNotConfigured ? 'bg-amber-100 text-amber-700' : 'bg-rose-100 text-rose-700'
          }`}
        >
          {isNotConfigured ? (
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {isNotConfigured
                ? 'AI Provider Not Configured'
                : isProviderError
                  ? 'AI Provider Unavailable'
                  : 'Unable to Generate AI Insight'}
            </p>
            {errorCode ? (
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-xs font-medium ${
                  isNotConfigured
                    ? 'bg-amber-200/70 text-amber-900'
                    : 'bg-rose-200/70 text-rose-900'
                }`}
              >
                {errorCode}
              </span>
            ) : null}
          </div>

          <p className="text-xs leading-relaxed opacity-90">
            {message ||
              (isNotConfigured
                ? 'No AI API key is configured for this environment.'
                : 'The AI provider request failed or returned an invalid response.')}
          </p>

          {isNotConfigured ? (
            <div className="mt-2 rounded-lg border border-amber-200/80 bg-white/80 p-3 text-xs text-slate-700">
              <p className="font-medium text-slate-900">How to enable real AI insights:</p>
              <ol className="mt-1 list-inside list-decimal space-y-0.5">
                <li>
                  Add <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">GEMINI_API_KEY</code>,{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">OPENAI_API_KEY</code> or{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">NVIDIA_API_KEY</code>{' '}
                  (and optional{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">AI_PROVIDER</code>) to{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">.env.local</code>.
                </li>
                <li>
                  Restart <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">npm run dev</code>{' '}
                  and click Generate again.
                </li>
              </ol>
            </div>
          ) : null}

          {onRetry ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={onRetry}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  isNotConfigured
                    ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100/70'
                    : 'border-rose-300 bg-white text-rose-900 hover:bg-rose-100/70'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
