import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { z } from 'zod';
import { AIConfigError, AIProviderError } from './errors';

export type AIProviderName = 'gemini' | 'openai' | 'nvidia';

export interface ChatHistoryTurn {
  role: 'USER' | 'ASSISTANT';
  content: string;
}

export interface StructuredJSONParams<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
}

export interface ChatResponseParams {
  systemPrompt: string;
  history: ChatHistoryTurn[];
  userMessage: string;
  fastMode?: boolean;
}

export interface AIProvider {
  readonly providerName: AIProviderName;
  readonly modelName: string;
  generateStructuredJSON<T>(params: StructuredJSONParams<T>): Promise<T>;
  generateChatResponse(params: ChatResponseParams): Promise<string>;
  generateChatStream?(params: ChatResponseParams): AsyncIterable<string>;
}

export interface AIProviderEnv {
  AI_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_FALLBACK_MODELS?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_FALLBACK_MODELS?: string;
  NVIDIA_API_KEY?: string;
  NVIDIA_MODEL?: string;
  NVIDIA_FALLBACK_MODELS?: string;
  NVIDIA_BASE_URL?: string;
  [key: string]: string | undefined;
}

export interface MockClients {
  gemini?: GoogleGenAI;
  openai?: OpenAI;
  nvidia?: OpenAI;
  retryDelayMs?: number;
  attemptTimeoutMs?: number;
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
// NVIDIA NIM hosted API is OpenAI-compatible; default model can be overridden with NVIDIA_MODEL.
const DEFAULT_NVIDIA_MODEL = 'qwen/qwen4-35b-a3b';
const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_RETRY_DELAY_MS = 350;
const DEFAULT_ATTEMPT_TIMEOUT_MS = 20_000;
const TRANSIENT_STATUS_CODES = new Set([429, 500, 502, 503, 504]);
const MODEL_NOT_FOUND_STATUS_CODES = new Set([404]);
const TRANSIENT_MESSAGE_RE =
  /\b(429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|Service Unavailable|high demand|overloaded|rate limit|temporarily unavailable)\b/i;
const MODEL_NOT_FOUND_MESSAGE_RE =
  /\b(404|NOT_FOUND|not found|not supported for generateContent)\b/i;

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Trims surrounding whitespace and removes optional markdown code fences (```json ... ```).
 */
export function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('```')) {
    return trimmed;
  }
  return trimmed
    .replace(/^```(?:json)?\s*\r?\n?/i, '')
    .replace(/\r?\n?```\s*$/, '')
    .trim();
}

function parseStructuredOutput<T>(
  rawText: string | null | undefined,
  schema: z.ZodType<T>,
  providerLabel: string
): T {
  const cleaned = stripJsonFences(rawText ?? '');
  if (!cleaned) {
    throw new AIProviderError(`${providerLabel} returned an empty response.`);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Invalid JSON';
    throw new AIProviderError(`${providerLabel} returned malformed JSON: ${detail}`);
  }

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => issue.message).join('; ');
    throw new AIProviderError(`${providerLabel} response failed schema validation: ${issues}`);
  }

  return result.data;
}

function extractReadableErrorMessage(err: unknown): string {
  let current = err instanceof Error ? err.message : String(err);
  let codePrefix = '';

  for (let depth = 0; depth < 3; depth += 1) {
    const trimmed = current.trim();
    if (!trimmed.startsWith('{')) {
      break;
    }
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: unknown; code?: unknown; status?: unknown };
        message?: unknown;
        code?: unknown;
        status?: unknown;
      };
      const node =
        parsed && typeof parsed.error === 'object' && parsed.error !== null
          ? parsed.error
          : parsed;
      const code =
        typeof node.code === 'number' || typeof node.code === 'string'
          ? String(node.code)
          : '';
      const status = typeof node.status === 'string' ? node.status.trim() : '';
      if (code || status) {
        codePrefix = [code, status].filter(Boolean).join(' ');
      }
      if (typeof node.message === 'string' && node.message.trim().length > 0) {
        current = node.message;
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  const normalized = current.replace(/\s+/g, ' ').trim();
  if (codePrefix && !normalized.startsWith(codePrefix)) {
    return `${codePrefix} — ${normalized}`;
  }
  return normalized || 'Unknown upstream error';
}

function hasErrorStatus(err: unknown, statuses: ReadonlySet<number>): boolean {
  if (typeof err === 'object' && err !== null) {
    const record = err as { status?: unknown; code?: unknown; statusCode?: unknown };
    for (const candidate of [record.status, record.code, record.statusCode]) {
      const numeric = Number(candidate);
      if (Number.isInteger(numeric) && statuses.has(numeric)) {
        return true;
      }
    }
  }
  return false;
}

function isTransientProviderError(err: unknown): boolean {
  if (err instanceof AIProviderError || err instanceof AIConfigError) {
    return false;
  }
  if (hasErrorStatus(err, TRANSIENT_STATUS_CODES)) {
    return true;
  }
  return TRANSIENT_MESSAGE_RE.test(extractReadableErrorMessage(err));
}

function isModelNotFoundError(err: unknown): boolean {
  if (err instanceof AIProviderError || err instanceof AIConfigError) {
    return false;
  }
  if (hasErrorStatus(err, MODEL_NOT_FOUND_STATUS_CODES)) {
    return true;
  }
  return MODEL_NOT_FOUND_MESSAGE_RE.test(extractReadableErrorMessage(err));
}

function parseFallbackModels(
  raw: string | undefined,
  primaryModel: string
): string[] {
  if (!raw) {
    return [];
  }
  const primaryLower = primaryModel.trim().toLowerCase();
  const seen = new Set<string>([primaryLower]);
  const parsed: string[] = [];

  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) {
      continue;
    }
    seen.add(key);
    parsed.push(trimmed);
  }

  return parsed;
}

function excludePrimary(candidates: string[], primaryModel: string): string[] {
  const primaryLower = primaryModel.trim().toLowerCase();
  const seen = new Set<string>([primaryLower]);
  const out: string[] = [];
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

function getGeminiFallbackModels(
  primaryModel: string,
  configuredFallbacks?: string
): string[] {
  const explicit = parseFallbackModels(configuredFallbacks, primaryModel);
  if (explicit.length > 0) {
    return explicit;
  }

  const normalized = primaryModel.trim().toLowerCase();
  if (normalized === 'gemini-2.5-flash') {
    return ['gemini-2.5-flash-lite'];
  }
  if (normalized === 'gemini-2.5-flash-lite') {
    return ['gemini-2.5-flash'];
  }
  if (normalized === 'gemini-2.5-pro') {
    return ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  }
  if (normalized.startsWith('gemini-4-')) {
    return excludePrimary(
      [
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
      ],
      primaryModel
    );
  }
  if (normalized.startsWith('gemini-3')) {
    return excludePrimary(
      ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
      primaryModel
    );
  }
  return excludePrimary(
    ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
    primaryModel
  );
}

function getOpenAIFallbackModels(
  primaryModel: string,
  configuredFallbacks?: string
): string[] {
  const explicit = parseFallbackModels(configuredFallbacks, primaryModel);
  if (explicit.length > 0) {
    return explicit;
  }
  if (primaryModel.trim().toLowerCase() !== DEFAULT_OPENAI_MODEL) {
    return [DEFAULT_OPENAI_MODEL];
  }
  return [];
}

function getNvidiaFallbackModels(
  primaryModel: string,
  configuredFallbacks?: string
): string[] {
  const explicit = parseFallbackModels(configuredFallbacks, primaryModel);
  if (explicit.length > 0) {
    return explicit;
  }
  if (primaryModel.trim().toLowerCase() !== DEFAULT_NVIDIA_MODEL) {
    return [DEFAULT_NVIDIA_MODEL];
  }
  return [];
}

function shouldTryNextModelAttempt(
  err: unknown,
  currentModel: string,
  nextModel: string | undefined
): boolean {
  if (!nextModel) {
    return false;
  }
  if (isTransientProviderError(err)) {
    return true;
  }
  return currentModel !== nextModel && isModelNotFoundError(err);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withAttemptTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  model: string
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(
            Object.assign(
              new Error(`504 Model "${model}" timed out after ${timeoutMs}ms`),
              { status: 504 }
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

async function runWithModelAttempts<T>(params: {
  models: string[];
  retryDelayMs: number;
  attemptTimeoutMs: number;
  operation: (candidateModel: string) => Promise<T>;
}): Promise<T> {
  const { models, retryDelayMs, attemptTimeoutMs, operation } = params;
  let lastError: unknown;

  for (let i = 0; i < models.length; i += 1) {
    if (i > 0 && models[i] === models[i - 1]) {
      await sleep(retryDelayMs);
    } else if (i > 0) {
      await sleep(Math.min(retryDelayMs, 100));
    }
    try {
      return await withAttemptTimeout(operation(models[i]), attemptTimeoutMs, models[i]);
    } catch (err) {
      lastError = err;
      if (!shouldTryNextModelAttempt(err, models[i], models[i + 1])) {
        throw err;
      }
    }
  }

  throw lastError;
}

function wrapProviderCallError(err: unknown, providerLabel: string): AIProviderError {
  if (err instanceof AIProviderError) {
    return err;
  }
  const detail = extractReadableErrorMessage(err);
  return new AIProviderError(`${providerLabel} request failed: ${detail}`);
}

function buildGeminiThinkingConfig(modelName: string, fastMode?: boolean) {
  if (!fastMode) {
    return undefined;
  }
  const normalized = modelName.toLowerCase();
  if (normalized.startsWith('gemini-2.5-flash')) {
    return { thinkingBudget: 0 };
  }
  if (normalized.startsWith('gemini-2.5-pro')) {
    return { thinkingBudget: 128 };
  }
  if (normalized.startsWith('gemini-3-flash')) {
    return { thinkingLevel: 'MINIMAL' as never };
  }
  if (normalized.startsWith('gemini-3-pro')) {
    return { thinkingLevel: 'LOW' as never };
  }
  return undefined;
}

function buildGeminiChatContents(history: ChatHistoryTurn[], userMessage: string) {
  return [
    ...history.map((turn) => ({
      role: turn.role === 'ASSISTANT' ? ('model' as const) : ('user' as const),
      parts: [{ text: turn.content }],
    })),
    {
      role: 'user' as const,
      parts: [{ text: userMessage }],
    },
  ];
}

async function* runStreamWithModelAttempts<TChunk>(params: {
  models: string[];
  retryDelayMs: number;
  attemptTimeoutMs: number;
  providerLabel: string;
  openStream: (candidateModel: string) => Promise<AsyncIterable<TChunk>>;
  extractText: (chunk: TChunk) => string | undefined;
}): AsyncIterable<string> {
  const { models, retryDelayMs, attemptTimeoutMs, providerLabel, openStream, extractText } =
    params;
  try {
    for (let i = 0; i < models.length; i += 1) {
      if (i > 0 && models[i] === models[i - 1]) {
        await sleep(retryDelayMs);
      } else if (i > 0) {
        await sleep(Math.min(retryDelayMs, 100));
      }
      const candidateModel = models[i];
      let yieldedAny = false;
      try {
        const stream = await withAttemptTimeout(
          openStream(candidateModel),
          attemptTimeoutMs,
          candidateModel
        );
        for await (const chunk of stream) {
          const piece = extractText(chunk);
          if (piece && piece.length > 0) {
            yieldedAny = true;
            yield piece;
          }
        }
        if (!yieldedAny) {
          throw new AIProviderError(`${providerLabel} returned an empty chat stream.`);
        }
        return;
      } catch (err) {
        if (yieldedAny || !shouldTryNextModelAttempt(err, models[i], models[i + 1])) {
          throw err;
        }
      }
    }
  } catch (err) {
    throw wrapProviderCallError(err, providerLabel);
  }
}

function createGeminiProvider(
  client: GoogleGenAI,
  modelName: string,
  retryDelayMs: number,
  attemptTimeoutMs: number,
  configuredFallbacks?: string
): AIProvider {
  const attemptModels = [
    modelName,
    modelName,
    ...getGeminiFallbackModels(modelName, configuredFallbacks),
  ];

  return {
    providerName: 'gemini',
    modelName,
    async generateStructuredJSON<T>({
      systemPrompt,
      userPrompt,
      schema,
    }: StructuredJSONParams<T>): Promise<T> {
      try {
        return await runWithModelAttempts({
          models: attemptModels,
          retryDelayMs,
          attemptTimeoutMs,
          operation: async (candidateModel) => {
            const response = await client.models.generateContent({
              model: candidateModel,
              contents: userPrompt,
              config: {
                systemInstruction: systemPrompt,
                responseMimeType: 'application/json',
              },
            });
            return parseStructuredOutput(response.text, schema, 'Gemini');
          },
        });
      } catch (err) {
        throw wrapProviderCallError(err, 'Gemini');
      }
    },
    async generateChatResponse({
      systemPrompt,
      history,
      userMessage,
      fastMode,
    }: ChatResponseParams): Promise<string> {
      try {
        return await runWithModelAttempts({
          models: attemptModels,
          retryDelayMs,
          attemptTimeoutMs,
          operation: async (candidateModel) => {
            const thinkingConfig = buildGeminiThinkingConfig(
              candidateModel,
              fastMode
            );
            const response = await client.models.generateContent({
              model: candidateModel,
              contents: buildGeminiChatContents(history, userMessage),
              config: {
                systemInstruction: systemPrompt,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            });

            const text = response.text?.trim();
            if (!text) {
              throw new AIProviderError('Gemini returned an empty chat response.');
            }
            return text;
          },
        });
      } catch (err) {
        throw wrapProviderCallError(err, 'Gemini');
      }
    },
    generateChatStream({
      systemPrompt,
      history,
      userMessage,
      fastMode,
    }: ChatResponseParams): AsyncIterable<string> {
      return runStreamWithModelAttempts({
        models: attemptModels,
        retryDelayMs,
        attemptTimeoutMs,
        providerLabel: 'Gemini',
        openStream: async (candidateModel) => {
          const thinkingConfig = buildGeminiThinkingConfig(
            candidateModel,
            fastMode
          );
          return client.models.generateContentStream({
            model: candidateModel,
            contents: buildGeminiChatContents(history, userMessage),
            config: {
              systemInstruction: systemPrompt,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          });
        },
        extractText: (chunk) => chunk.text,
      });
    },
  };
}

function buildOpenAIChatMessages(
  systemPrompt: string,
  history: ChatHistoryTurn[],
  userMessage: string
) {
  return [
    { role: 'system' as const, content: systemPrompt },
    ...history.map((turn) => ({
      role:
        turn.role === 'ASSISTANT'
          ? ('assistant' as const)
          : ('user' as const),
      content: turn.content,
    })),
    { role: 'user' as const, content: userMessage },
  ];
}

function createOpenAICompatibleProvider(
  client: OpenAI,
  modelName: string,
  retryDelayMs: number,
  attemptTimeoutMs: number,
  options: {
    providerName: 'openai' | 'nvidia';
    label: string;
    fallbackModels: string[];
    useJsonObjectFormat: boolean;
  }
): AIProvider {
  const { providerName, label, fallbackModels, useJsonObjectFormat } = options;
  const attemptModels = [modelName, modelName, ...fallbackModels];

  return {
    providerName,
    modelName,
    async generateStructuredJSON<T>({
      systemPrompt,
      userPrompt,
      schema,
    }: StructuredJSONParams<T>): Promise<T> {
      try {
        return await runWithModelAttempts({
          models: attemptModels,
          retryDelayMs,
          attemptTimeoutMs,
          operation: async (candidateModel) => {
            const completion = await client.chat.completions.create({
              model: candidateModel,
              ...(useJsonObjectFormat ? { response_format: { type: 'json_object' as const } } : {}),
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
            });
            const content = completion.choices[0]?.message?.content;
            return parseStructuredOutput(content, schema, label);
          },
        });
      } catch (err) {
        throw wrapProviderCallError(err, label);
      }
    },
    async generateChatResponse({
      systemPrompt,
      history,
      userMessage,
    }: ChatResponseParams): Promise<string> {
      try {
        return await runWithModelAttempts({
          models: attemptModels,
          retryDelayMs,
          attemptTimeoutMs,
          operation: async (candidateModel) => {
            const completion = await client.chat.completions.create({
              model: candidateModel,
              messages: buildOpenAIChatMessages(systemPrompt, history, userMessage),
            });
            const text = completion.choices[0]?.message?.content?.trim();
            if (!text) {
              throw new AIProviderError(`${label} returned an empty chat response.`);
            }
            return text;
          },
        });
      } catch (err) {
        throw wrapProviderCallError(err, label);
      }
    },
    generateChatStream({
      systemPrompt,
      history,
      userMessage,
    }: ChatResponseParams): AsyncIterable<string> {
      return runStreamWithModelAttempts({
        models: attemptModels,
        retryDelayMs,
        attemptTimeoutMs,
        providerLabel: label,
        openStream: (candidateModel) =>
          client.chat.completions.create({
            model: candidateModel,
            stream: true,
            messages: buildOpenAIChatMessages(systemPrompt, history, userMessage),
          }),
        extractText: (chunk) => chunk.choices[0]?.delta?.content ?? undefined,
      });
    },
  };
}

function resolveProviderSelection(env: AIProviderEnv): {
  provider: AIProviderName;
  apiKey: string;
} {
  const configuredProvider = nonEmpty(env.AI_PROVIDER)?.toLowerCase();
  const geminiKey = nonEmpty(env.GEMINI_API_KEY);
  const openaiKey = nonEmpty(env.OPENAI_API_KEY);
  const nvidiaKey = nonEmpty(env.NVIDIA_API_KEY);

  if (configuredProvider === 'gemini') {
    if (!geminiKey) {
      throw new AIConfigError(
        'AI_PROVIDER is set to "gemini" but GEMINI_API_KEY is missing in .env.local.'
      );
    }
    return { provider: 'gemini', apiKey: geminiKey };
  }

  if (configuredProvider === 'openai') {
    if (!openaiKey) {
      throw new AIConfigError(
        'AI_PROVIDER is set to "openai" but OPENAI_API_KEY is missing in .env.local.'
      );
    }
    return { provider: 'openai', apiKey: openaiKey };
  }

  if (configuredProvider === 'nvidia') {
    if (!nvidiaKey) {
      throw new AIConfigError(
        'AI_PROVIDER is set to "nvidia" but NVIDIA_API_KEY is missing in .env.local.'
      );
    }
    return { provider: 'nvidia', apiKey: nvidiaKey };
  }

  if (configuredProvider !== undefined) {
    throw new AIConfigError(
      `Unsupported AI_PROVIDER "${configuredProvider}". Expected "gemini", "openai" or "nvidia".`
    );
  }

  if (geminiKey) {
    return { provider: 'gemini', apiKey: geminiKey };
  }

  if (openaiKey) {
    return { provider: 'openai', apiKey: openaiKey };
  }

  if (nvidiaKey) {
    return { provider: 'nvidia', apiKey: nvidiaKey };
  }

  throw new AIConfigError();
}

/**
 * Instantiates an AIProvider from the provided environment and optional injected SDK clients.
 */
export function createAIProvider(
  env: AIProviderEnv = process.env,
  clients?: MockClients
): AIProvider {
  const { provider, apiKey } = resolveProviderSelection(env);
  const retryDelayMs = clients?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const attemptTimeoutMs = clients?.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;

  if (provider === 'gemini') {
    const modelName = nonEmpty(env.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL;
    const client = clients?.gemini ?? new GoogleGenAI({ apiKey });
    return createGeminiProvider(
      client,
      modelName,
      retryDelayMs,
      attemptTimeoutMs,
      env.GEMINI_FALLBACK_MODELS
    );
  }

  if (provider === 'nvidia') {
    const modelName = nonEmpty(env.NVIDIA_MODEL) ?? DEFAULT_NVIDIA_MODEL;
    const baseURL = nonEmpty(env.NVIDIA_BASE_URL) ?? DEFAULT_NVIDIA_BASE_URL;
    const client = clients?.nvidia ?? new OpenAI({ apiKey, baseURL });
    return createOpenAICompatibleProvider(client, modelName, retryDelayMs, attemptTimeoutMs, {
      providerName: 'nvidia',
      label: 'NVIDIA NIM',
      fallbackModels: getNvidiaFallbackModels(modelName, env.NVIDIA_FALLBACK_MODELS),
      // Not every NIM model supports response_format json_object; rely on prompt + Zod validation.
      useJsonObjectFormat: false,
    });
  }

  const modelName = nonEmpty(env.OPENAI_MODEL) ?? DEFAULT_OPENAI_MODEL;
  const client = clients?.openai ?? new OpenAI({ apiKey });
  return createOpenAICompatibleProvider(client, modelName, retryDelayMs, attemptTimeoutMs, {
    providerName: 'openai',
    label: 'OpenAI',
    fallbackModels: getOpenAIFallbackModels(modelName, env.OPENAI_FALLBACK_MODELS),
    useJsonObjectFormat: true,
  });
}

/**
 * Returns an AIProvider configured from the current process environment.
 */
export function getAIProvider(): AIProvider {
  return createAIProvider(process.env);
}
