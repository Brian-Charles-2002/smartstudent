/**
 * Error thrown when no valid AI provider key or configuration is available.
 * Maps to HTTP 503 via handleApiError without requiring circular imports.
 */
export class AIConfigError extends Error {
  readonly status = 503 as const;
  readonly code = 'AI_NOT_CONFIGURED' as const;

  constructor(
    message = 'AI provider is not configured. Set GEMINI_API_KEY, OPENAI_API_KEY or NVIDIA_API_KEY in .env.local.'
  ) {
    super(message);
    this.name = 'AIConfigError';
  }
}

/**
 * Error thrown when an upstream AI provider call fails or returns invalid output.
 * Maps to HTTP 502 via handleApiError without requiring circular imports.
 */
export class AIProviderError extends Error {
  readonly status = 502 as const;
  readonly code = 'AI_PROVIDER_ERROR' as const;

  constructor(message = 'AI provider request failed or returned an invalid response.') {
    super(message);
    this.name = 'AIProviderError';
  }
}
