import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { z } from 'zod';
import { AIConfigError, AIProviderError } from './errors';

export type AIProviderName = 'gemini' | 'openai';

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
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  [key: string]: string | undefined;
}

export interface MockClients {
  gemini?: GoogleGenAI;
  openai?: OpenAI;
  retryDelayMs?: number;
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_RETRY_DELAY_MS = 350;
const TRANSIENT_STATUS_CODES = new Set([429, 500, 502, 503, 504]);
const TRANSIENT_MESSAGE_RE =
  /\b(429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|Service Unavailable|high demand|overloaded|rate limit|temporarily unavailable)\b/i;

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

function isTransientProviderError(err: unknown): boolean {
  if (err instanceof AIProviderError || err instanceof AIConfigError) {
    return false;
  }

  if (typeof err === 'object' && err !== null) {
    const record = err as { status?: unknown; code?: unknown; statusCode?: unknown };
    for (const candidate of [record.status, record.code, record.statusCode]) {
      const numeric = Number(candidate);
      if (Number.isInteger(numeric) && TRANSIENT_STATUS_CODES.has(numeric)) {
        return true;
      }
    }
  }

  return TRANSIENT_MESSAGE_RE.test(extractReadableErrorMessage(err));
}

function getGeminiFallbackModels(primaryModel: string): string[] {
  const normalized = primaryModel.trim().toLowerCase();
  if (normalized === 'gemini-2.5-flash') {
    return ['gemini-2.5-flash-lite'];
  }
  if (normalized === 'gemini-2.5-flash-lite') {
    return ['gemini-2.5-flash'];
  }
  if (normalized === 'gemini-2.5-pro') {
    return ['gemini-2.5-flash'];
  }
  if (normalized.startsWith('gemini-3-')) {
    return ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  }
  return [];
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithModelAttempts<T>(params: {
  models: string[];
  retryDelayMs: number;
  operation: (candidateModel: string) => Promise<T>;
}): Promise<T> {
  const { models, retryDelayMs, operation } = params;
  let lastError: unknown;

  for (let i = 0; i < models.length; i += 1) {
    if (i > 0) {
      await sleep(retryDelayMs);
    }
    try {
      return await operation(models[i]);
    } catch (err) {
      lastError = err;
      if (i >= models.length - 1 || !isTransientProviderError(err)) {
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

function createGeminiProvider(
  client: GoogleGenAI,
  modelName: string,
  retryDelayMs: number
): AIProvider {
  const attemptModels = [
    modelName,
    modelName,
    ...getGeminiFallbackModels(modelName),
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
    async *generateChatStream({
      systemPrompt,
      history,
      userMessage,
      fastMode,
    }: ChatResponseParams): AsyncIterable<string> {
      try {
        for (let i = 0; i < attemptModels.length; i += 1) {
          if (i > 0) {
            await sleep(retryDelayMs);
          }
          const candidateModel = attemptModels[i];
          const thinkingConfig = buildGeminiThinkingConfig(
            candidateModel,
            fastMode
          );
          let yieldedAny = false;
          try {
            const stream = await client.models.generateContentStream({
              model: candidateModel,
              contents: buildGeminiChatContents(history, userMessage),
              config: {
                systemInstruction: systemPrompt,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            });

            for await (const chunk of stream) {
              const piece = chunk.text;
              if (piece && piece.length > 0) {
                yieldedAny = true;
                yield piece;
              }
            }
            if (!yieldedAny) {
              throw new AIProviderError('Gemini returned an empty chat stream.');
            }
            return;
          } catch (err) {
            if (
              yieldedAny ||
              i >= attemptModels.length - 1 ||
              !isTransientProviderError(err)
            ) {
              throw err;
            }
          }
        }
      } catch (err) {
        throw wrapProviderCallError(err, 'Gemini');
      }
    },
  };
}

function createOpenAIProvider(
  client: OpenAI,
  modelName: string,
  retryDelayMs: number
): AIProvider {
  const attemptModels = [modelName, modelName];

  return {
    providerName: 'openai',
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
          operation: async (candidateModel) => {
            const completion = await client.chat.completions.create({
              model: candidateModel,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
            });
            const content = completion.choices[0]?.message?.content;
            return parseStructuredOutput(content, schema, 'OpenAI');
          },
        });
      } catch (err) {
        throw wrapProviderCallError(err, 'OpenAI');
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
          operation: async (candidateModel) => {
            const completion = await client.chat.completions.create({
              model: candidateModel,
              messages: [
                { role: 'system', content: systemPrompt },
                ...history.map((turn) => ({
                  role:
                    turn.role === 'ASSISTANT'
                      ? ('assistant' as const)
                      : ('user' as const),
                  content: turn.content,
                })),
                { role: 'user', content: userMessage },
              ],
            });
            const text = completion.choices[0]?.message?.content?.trim();
            if (!text) {
              throw new AIProviderError('OpenAI returned an empty chat response.');
            }
            return text;
          },
        });
      } catch (err) {
        throw wrapProviderCallError(err, 'OpenAI');
      }
    },
    async *generateChatStream({
      systemPrompt,
      history,
      userMessage,
    }: ChatResponseParams): AsyncIterable<string> {
      try {
        for (let i = 0; i < attemptModels.length; i += 1) {
          if (i > 0) {
            await sleep(retryDelayMs);
          }
          const candidateModel = attemptModels[i];
          let yieldedAny = false;
          try {
            const stream = await client.chat.completions.create({
              model: candidateModel,
              stream: true,
              messages: [
                { role: 'system', content: systemPrompt },
                ...history.map((turn) => ({
                  role:
                    turn.role === 'ASSISTANT'
                      ? ('assistant' as const)
                      : ('user' as const),
                  content: turn.content,
                })),
                { role: 'user', content: userMessage },
              ],
            });

            for await (const chunk of stream) {
              const delta = chunk.choices[0]?.delta?.content;
              if (delta && delta.length > 0) {
                yieldedAny = true;
                yield delta;
              }
            }
            if (!yieldedAny) {
              throw new AIProviderError('OpenAI returned an empty chat stream.');
            }
            return;
          } catch (err) {
            if (
              yieldedAny ||
              i >= attemptModels.length - 1 ||
              !isTransientProviderError(err)
            ) {
              throw err;
            }
          }
        }
      } catch (err) {
        throw wrapProviderCallError(err, 'OpenAI');
      }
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

  if (configuredProvider !== undefined) {
    throw new AIConfigError(
      `Unsupported AI_PROVIDER "${configuredProvider}". Expected "gemini" or "openai".`
    );
  }

  if (geminiKey) {
    return { provider: 'gemini', apiKey: geminiKey };
  }

  if (openaiKey) {
    return { provider: 'openai', apiKey: openaiKey };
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

  if (provider === 'gemini') {
    const modelName = nonEmpty(env.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL;
    const client = clients?.gemini ?? new GoogleGenAI({ apiKey });
    return createGeminiProvider(client, modelName, retryDelayMs);
  }

  const modelName = nonEmpty(env.OPENAI_MODEL) ?? DEFAULT_OPENAI_MODEL;
  const client = clients?.openai ?? new OpenAI({ apiKey });
  return createOpenAIProvider(client, modelName, retryDelayMs);
}

/**
 * Returns an AIProvider configured from the current process environment.
 */
export function getAIProvider(): AIProvider {
  return createAIProvider(process.env);
}
