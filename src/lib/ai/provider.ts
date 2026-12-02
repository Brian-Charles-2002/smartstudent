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
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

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

function wrapProviderCallError(err: unknown, providerLabel: string): AIProviderError {
  if (err instanceof AIProviderError) {
    return err;
  }
  const detail = err instanceof Error ? err.message : String(err);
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

function createGeminiProvider(client: GoogleGenAI, modelName: string): AIProvider {
  return {
    providerName: 'gemini',
    modelName,
    async generateStructuredJSON<T>({
      systemPrompt,
      userPrompt,
      schema,
    }: StructuredJSONParams<T>): Promise<T> {
      try {
        const response = await client.models.generateContent({
          model: modelName,
          contents: userPrompt,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
          },
        });
        return parseStructuredOutput(response.text, schema, 'Gemini');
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
        const thinkingConfig = buildGeminiThinkingConfig(modelName, fastMode);
        const response = await client.models.generateContent({
          model: modelName,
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
        const thinkingConfig = buildGeminiThinkingConfig(modelName, fastMode);
        const stream = await client.models.generateContentStream({
          model: modelName,
          contents: buildGeminiChatContents(history, userMessage),
          config: {
            systemInstruction: systemPrompt,
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        });

        let yieldedAny = false;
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
      } catch (err) {
        throw wrapProviderCallError(err, 'Gemini');
      }
    },
  };
}

function createOpenAIProvider(client: OpenAI, modelName: string): AIProvider {
  return {
    providerName: 'openai',
    modelName,
    async generateStructuredJSON<T>({
      systemPrompt,
      userPrompt,
      schema,
    }: StructuredJSONParams<T>): Promise<T> {
      try {
        const completion = await client.chat.completions.create({
          model: modelName,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        });
        const content = completion.choices[0]?.message?.content;
        return parseStructuredOutput(content, schema, 'OpenAI');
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
        const completion = await client.chat.completions.create({
          model: modelName,
          messages: [
            { role: 'system', content: systemPrompt },
            ...history.map((turn) => ({
              role: turn.role === 'ASSISTANT' ? ('assistant' as const) : ('user' as const),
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
        const stream = await client.chat.completions.create({
          model: modelName,
          stream: true,
          messages: [
            { role: 'system', content: systemPrompt },
            ...history.map((turn) => ({
              role: turn.role === 'ASSISTANT' ? ('assistant' as const) : ('user' as const),
              content: turn.content,
            })),
            { role: 'user', content: userMessage },
          ],
        });

        let yieldedAny = false;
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

  if (provider === 'gemini') {
    const modelName = nonEmpty(env.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL;
    const client = clients?.gemini ?? new GoogleGenAI({ apiKey });
    return createGeminiProvider(client, modelName);
  }

  const modelName = nonEmpty(env.OPENAI_MODEL) ?? DEFAULT_OPENAI_MODEL;
  const client = clients?.openai ?? new OpenAI({ apiKey });
  return createOpenAIProvider(client, modelName);
}

/**
 * Returns an AIProvider configured from the current process environment.
 */
export function getAIProvider(): AIProvider {
  return createAIProvider(process.env);
}
