import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { createAIProvider, stripJsonFences } from '@/lib/ai/provider';
import { AIConfigError, AIProviderError } from '@/lib/ai/errors';
import {
  EarlyWarningReportSchema,
  ClassWeakSpotsSchema,
  StudyPlanSchema,
  SchoolSummarySchema,
  FeedbackDraftSchema,
} from '@/lib/ai/schemas';

const SampleSchema = z.object({ summary: z.string(), items: z.array(z.string()) });

describe('AIProvider layer', () => {
  it('[Review Focus #3] throws AIConfigError (503) when no API key is configured', () => {
    expect(() => createAIProvider({})).toThrowError(AIConfigError);
    try {
      createAIProvider({});
    } catch (e: unknown) {
      expect((e as AIConfigError).status).toBe(503);
      expect((e as AIConfigError).code).toBe('AI_NOT_CONFIGURED');
    }
  });

  it('requires the matching key when AI_PROVIDER is explicitly set', () => {
    expect(() =>
      createAIProvider({ AI_PROVIDER: 'gemini', OPENAI_API_KEY: 'sk-test' })
    ).toThrowError(AIConfigError);

    expect(() =>
      createAIProvider({ AI_PROVIDER: 'openai', GEMINI_API_KEY: 'gem-test' })
    ).toThrowError(AIConfigError);

    expect(() =>
      createAIProvider({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: '   ' })
    ).toThrowError(AIConfigError);
  });

  it('prefers gemini when AI_PROVIDER is unset and both keys are configured', () => {
    const fakeGemini = { models: { generateContent: vi.fn() } };
    const fakeOpenAI = { chat: { completions: { create: vi.fn() } } };
    const provider = createAIProvider(
      { GEMINI_API_KEY: 'gem-test', OPENAI_API_KEY: 'sk-test' },
      { gemini: fakeGemini as never, openai: fakeOpenAI as never }
    );
    expect(provider.providerName).toBe('gemini');
    expect(provider.modelName).toBe('gemini-2.5-flash');
  });

  it('[Review Focus #3] strips markdown JSON fences and validates structured output with Zod', async () => {
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: '```json\n{"summary":"All good","items":["Recursion"]}\n```',
        }),
      },
    };
    const provider = createAIProvider(
      { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' },
      { gemini: fakeGemini as never }
    );
    const parsed = await provider.generateStructuredJSON({
      systemPrompt: 'Return JSON',
      userPrompt: 'Analyze',
      schema: SampleSchema,
    });
    expect(parsed).toEqual({ summary: 'All good', items: ['Recursion'] });
    expect(provider.providerName).toBe('gemini');
    expect(fakeGemini.models.generateContent).toHaveBeenCalledWith({
      model: 'gemini-2.5-flash',
      contents: 'Analyze',
      config: {
        systemInstruction: 'Return JSON',
        responseMimeType: 'application/json',
      },
    });
  });

  it('[Review Focus #3] throws AIProviderError (502) on malformed JSON or schema mismatch', async () => {
    const fakeOpenAI = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [{ message: { content: '{"summary": 123}' } }],
          }),
        },
      },
    };
    const provider = createAIProvider(
      { AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test-key' },
      { openai: fakeOpenAI as never }
    );
    await expect(
      provider.generateStructuredJSON({
        systemPrompt: 'Return JSON',
        userPrompt: 'Analyze',
        schema: SampleSchema,
      })
    ).rejects.toMatchObject({
      status: 502,
      code: 'AI_PROVIDER_ERROR',
    });
    await expect(
      provider.generateStructuredJSON({
        systemPrompt: 'Return JSON',
        userPrompt: 'Analyze',
        schema: SampleSchema,
      })
    ).rejects.toBeInstanceOf(AIProviderError);
  });

  it('auto-detects openai when only OPENAI_API_KEY is present and supports chat responses', async () => {
    const fakeOpenAI = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [{ message: { content: 'Focus on Recursion this week.' } }],
          }),
        },
      },
    };
    const provider = createAIProvider(
      { OPENAI_API_KEY: 'test-key' },
      { openai: fakeOpenAI as never }
    );
    expect(provider.providerName).toBe('openai');
    expect(provider.modelName).toBe('gpt-4o-mini');
    const reply = await provider.generateChatResponse({
      systemPrompt: 'Coach',
      history: [{ role: 'USER', content: 'Hi' }],
      userMessage: 'What next?',
    });
    expect(reply).toBe('Focus on Recursion this week.');
    expect(fakeOpenAI.chat.completions.create).toHaveBeenCalledWith({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'Coach' },
        { role: 'user', content: 'Hi' },
        { role: 'user', content: 'What next?' },
      ],
    });
  });

  it('maps Gemini chat history roles USER -> user and ASSISTANT -> model', async () => {
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: 'Let us review dynamic programming.',
        }),
      },
    };
    const provider = createAIProvider(
      { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-2.5-pro' },
      { gemini: fakeGemini as never }
    );
    const reply = await provider.generateChatResponse({
      systemPrompt: 'Study coach',
      history: [
        { role: 'USER', content: 'Hello' },
        { role: 'ASSISTANT', content: 'Hi! How can I help?' },
      ],
      userMessage: 'Help with DP',
    });
    expect(reply).toBe('Let us review dynamic programming.');
    expect(fakeGemini.models.generateContent).toHaveBeenCalledWith({
      model: 'gemini-2.5-pro',
      contents: [
        { role: 'user', parts: [{ text: 'Hello' }] },
        { role: 'model', parts: [{ text: 'Hi! How can I help?' }] },
        { role: 'user', parts: [{ text: 'Help with DP' }] },
      ],
      config: { systemInstruction: 'Study coach' },
    });
  });

  it('applies fastMode thinkingConfig (thinkingBudget: 0) on gemini-2.5-flash and streams chunks for Gemini & OpenAI', async () => {
    async function* geminiChunkIterable() {
      yield { text: 'Hello ' };
      yield { text: 'Admin!' };
    }
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({ text: 'Fast reply' }),
        generateContentStream: vi.fn().mockResolvedValue(geminiChunkIterable()),
      },
    };
    const geminiProvider = createAIProvider(
      { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' },
      { gemini: fakeGemini as never }
    );

    const fastReply = await geminiProvider.generateChatResponse({
      systemPrompt: 'Admin',
      history: [],
      userMessage: 'Status?',
      fastMode: true,
    });
    expect(fastReply).toBe('Fast reply');
    expect(fakeGemini.models.generateContent).toHaveBeenCalledWith({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: 'Status?' }] }],
      config: {
        systemInstruction: 'Admin',
        thinkingConfig: { thinkingBudget: 0 },
      },
    });

    const geminiChunks: string[] = [];
    for await (const chunk of geminiProvider.generateChatStream!({
      systemPrompt: 'Admin',
      history: [],
      userMessage: 'Stream?',
      fastMode: true,
    })) {
      geminiChunks.push(chunk);
    }
    expect(geminiChunks).toEqual(['Hello ', 'Admin!']);

    async function* openaiChunkIterable() {
      yield { choices: [{ delta: { content: 'USD ' } }] };
      yield { choices: [{ delta: { content: 'ok' } }] };
    }
    const fakeOpenAI = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue(openaiChunkIterable()),
        },
      },
    };
    const openaiProvider = createAIProvider(
      { AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test-key' },
      { openai: fakeOpenAI as never }
    );
    const openaiChunks: string[] = [];
    for await (const chunk of openaiProvider.generateChatStream!({
      systemPrompt: 'Admin',
      history: [],
      userMessage: 'Stream?',
      fastMode: true,
    })) {
      openaiChunks.push(chunk);
    }
    expect(openaiChunks).toEqual(['USD ', 'ok']);
  });

  it('wraps upstream SDK errors in AIProviderError (502)', async () => {
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockRejectedValue(new Error('network timeout')),
      },
    };
    const provider = createAIProvider(
      { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' },
      { gemini: fakeGemini as never }
    );
    await expect(
      provider.generateChatResponse({
        systemPrompt: 'Coach',
        history: [],
        userMessage: 'Hello',
      })
    ).rejects.toBeInstanceOf(AIProviderError);
    expect(fakeGemini.models.generateContent).toHaveBeenCalledTimes(1);
  });

  it('retries transient 503 errors on primary Gemini model, falls back to gemini-2.5-flash-lite, and unwraps nested error JSON', async () => {
    const nested503Error = new Error(
      JSON.stringify({
        error: {
          message: JSON.stringify({
            error: {
              code: 503,
              message:
                'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
              status: 'UNAVAILABLE',
            },
          }),
          code: 503,
          status: 'Service Unavailable',
        },
      })
    );

    // 1. Retries transient 503 once on primary model and succeeds
    const retryMock = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValueOnce(nested503Error)
          .mockResolvedValueOnce({ text: 'Recovered on retry' }),
      },
    };
    const retryProvider = createAIProvider(
      { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' },
      { gemini: retryMock as never, retryDelayMs: 0 }
    );
    expect(
      await retryProvider.generateChatResponse({
        systemPrompt: 'Admin',
        history: [],
        userMessage: 'Status',
        fastMode: true,
      })
    ).toBe('Recovered on retry');
    expect(retryMock.models.generateContent).toHaveBeenCalledTimes(2);
    expect(retryMock.models.generateContent).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ model: 'gemini-2.5-flash' })
    );

    // 2. Falls back to gemini-2.5-flash-lite after two 503s on primary (chat & stream)
    async function* fallbackStreamChunks() {
      yield { text: 'Streamed via Lite' };
    }
    const fallbackMock = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValueOnce(nested503Error)
          .mockRejectedValueOnce(nested503Error)
          .mockResolvedValueOnce({ text: 'Fallback reply' }),
        generateContentStream: vi
          .fn()
          .mockRejectedValueOnce(nested503Error)
          .mockRejectedValueOnce(nested503Error)
          .mockResolvedValueOnce(fallbackStreamChunks()),
      },
    };
    const fallbackProvider = createAIProvider(
      { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' },
      { gemini: fallbackMock as never, retryDelayMs: 0 }
    );
    expect(
      await fallbackProvider.generateChatResponse({
        systemPrompt: 'Admin',
        history: [],
        userMessage: 'Fees',
        fastMode: true,
      })
    ).toBe('Fallback reply');
    expect(fallbackMock.models.generateContent).toHaveBeenCalledTimes(3);
    expect(fallbackMock.models.generateContent).toHaveBeenNthCalledWith(3, {
      model: 'gemini-2.5-flash-lite',
      contents: [{ role: 'user', parts: [{ text: 'Fees' }] }],
      config: {
        systemInstruction: 'Admin',
        thinkingConfig: { thinkingBudget: 0 },
      },
    });

    const streamed: string[] = [];
    for await (const chunk of fallbackProvider.generateChatStream!({
      systemPrompt: 'Admin',
      history: [],
      userMessage: 'Stream fees',
      fastMode: true,
    })) {
      streamed.push(chunk);
    }
    expect(streamed).toEqual(['Streamed via Lite']);
    expect(fallbackMock.models.generateContentStream).toHaveBeenCalledTimes(3);
    expect(fallbackMock.models.generateContentStream).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ model: 'gemini-2.5-flash-lite' })
    );

    // 3. Unwraps nested 503 JSON cleanly when all attempts fail
    const allFailMock = {
      models: {
        generateContent: vi.fn().mockRejectedValue(nested503Error),
      },
    };
    const allFailProvider = createAIProvider(
      { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' },
      { gemini: allFailMock as never, retryDelayMs: 0 }
    );
    await expect(
      allFailProvider.generateChatResponse({
        systemPrompt: 'Admin',
        history: [],
        userMessage: 'Status',
      })
    ).rejects.toMatchObject({
      status: 502,
      code: 'AI_PROVIDER_ERROR',
      message: expect.stringMatching(/503 UNAVAILABLE — This model is currently experiencing high demand/),
    });
    expect(allFailMock.models.generateContent).toHaveBeenCalledTimes(3);
    try {
      await allFailProvider.generateChatResponse({
        systemPrompt: 'Admin',
        history: [],
        userMessage: 'Status',
      });
    } catch (err: unknown) {
      expect((err as Error).message).not.toContain('{"error":');
    }
  });

  it('automatically falls back from gemini-4-hydrogen on 503 and skips 404 intermediate fallbacks', async () => {
    const err503 = Object.assign(new Error('503 UNAVAILABLE — high demand'), { status: 503 });
    const err404 = Object.assign(new Error('404 NOT_FOUND — model unavailable'), { status: 404 });

    const mockGemini = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValueOnce(err503) // attempt 1: gemini-4-hydrogen
          .mockRejectedValueOnce(err503) // attempt 2: gemini-4-hydrogen retry
          .mockRejectedValueOnce(err503) // attempt 3: gemini-3.8-flash (503)
          .mockRejectedValueOnce(err404) // attempt 4: gemini-3.5-flash-lite (404)
          .mockResolvedValueOnce({ text: 'Recovered on Gemini 2.5 Flash' }), // attempt 5: gemini-2.5-flash
      },
    };

    const provider = createAIProvider(
      {
        AI_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'test-key',
        GEMINI_MODEL: 'gemini-4-hydrogen',
      },
      { gemini: mockGemini as never, retryDelayMs: 0 }
    );

    const reply = await provider.generateChatResponse({
      systemPrompt: 'Admin',
      history: [],
      userMessage: 'Today summary',
      fastMode: true,
    });

    expect(reply).toBe('Recovered on Gemini 2.5 Flash');
    expect(mockGemini.models.generateContent.mock.calls.map((c) => c[0].model)).toEqual([
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-2.5-flash',
    ]);
  });

  it('respects custom GEMINI_FALLBACK_MODELS and OPENAI_FALLBACK_MODELS env overrides', async () => {
    const err503 = Object.assign(new Error('503 UNAVAILABLE'), { status: 503 });

    async function* streamChunks() {
      yield { text: 'Streamed fallback' };
    }
    const mockGemini = {
      models: {
        generateContent: vi
          .fn()
          .mockRejectedValueOnce(err503)
          .mockRejectedValueOnce(err503)
          .mockResolvedValueOnce({ text: 'Custom Gemini fallback' }),
        generateContentStream: vi
          .fn()
          .mockRejectedValueOnce(err503)
          .mockRejectedValueOnce(err503)
          .mockResolvedValueOnce(streamChunks()),
      },
    };

    const geminiProvider = createAIProvider(
      {
        AI_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'test-key',
        GEMINI_MODEL: 'gemini-4-hydrogen',
        GEMINI_FALLBACK_MODELS: 'gemini-4-hydrogen, gemini-2.5-flash, gemini-2.5-flash-lite, gemini-2.5-flash',
      },
      { gemini: mockGemini as never, retryDelayMs: 0 }
    );

    expect(
      await geminiProvider.generateChatResponse({
        systemPrompt: 'Teacher',
        history: [],
        userMessage: 'Help',
      })
    ).toBe('Custom Gemini fallback');
    expect(mockGemini.models.generateContent.mock.calls.map((c) => c[0].model)).toEqual([
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
      'gemini-2.5-flash',
    ]);

    const streamed: string[] = [];
    for await (const chunk of geminiProvider.generateChatStream!({
      systemPrompt: 'Teacher',
      history: [],
      userMessage: 'Help',
    })) {
      streamed.push(chunk);
    }
    expect(streamed).toEqual(['Streamed fallback']);
    expect(mockGemini.models.generateContentStream.mock.calls.map((c) => c[0].model)).toEqual([
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
      'gemini-2.5-flash',
    ]);

    const mockOpenAI = {
      chat: {
        completions: {
          create: vi
            .fn()
            .mockRejectedValueOnce(Object.assign(new Error('429 rate limit'), { status: 429 }))
            .mockRejectedValueOnce(Object.assign(new Error('429 rate limit'), { status: 429 }))
            .mockResolvedValueOnce({ choices: [{ message: { content: 'OpenAI fallback ok' } }] }),
        },
      },
    };
    const openaiProvider = createAIProvider(
      {
        AI_PROVIDER: 'openai',
        OPENAI_API_KEY: 'test-key',
        OPENAI_MODEL: 'gpt-4o-mini',
        OPENAI_FALLBACK_MODELS: 'gpt-4o',
      },
      { openai: mockOpenAI as never, retryDelayMs: 0 }
    );
    expect(
      await openaiProvider.generateChatResponse({
        systemPrompt: 'Teacher',
        history: [],
        userMessage: 'Help',
      })
    ).toBe('OpenAI fallback ok');
    expect(mockOpenAI.chat.completions.create.mock.calls.map((c) => c[0].model)).toEqual([
      'gpt-4o-mini',
      'gpt-4o-mini',
      'gpt-4o',
    ]);
  });

  it('auto-detects and runs the nvidia NIM provider through the OpenAI-compatible client', async () => {
    async function* nvidiaStream() {
      yield { choices: [{ delta: { content: 'NIM ' } }] };
      yield { choices: [{ delta: { content: 'stream' } }] };
    }
    const fakeNvidia = {
      chat: {
        completions: {
          create: vi.fn().mockImplementation(async (args: { stream?: boolean }) => {
            if (args.stream) return nvidiaStream();
            return { choices: [{ message: { content: '{"summary":"NIM ok","items":["Loops"]}' } }] };
          }),
        },
      },
    };
    const provider = createAIProvider(
      { NVIDIA_API_KEY: 'nvapi-test' },
      { nvidia: fakeNvidia as never }
    );
    expect(provider.providerName).toBe('nvidia');
    expect(provider.modelName).toBe('qwen/qwen4-35b-a3b');

    const parsed = await provider.generateStructuredJSON({
      systemPrompt: 'Return JSON',
      userPrompt: 'Analyze',
      schema: SampleSchema,
    });
    expect(parsed).toEqual({ summary: 'NIM ok', items: ['Loops'] });
    expect(fakeNvidia.chat.completions.create).toHaveBeenCalledWith({
      model: 'qwen/qwen4-35b-a3b',
      messages: [
        { role: 'system', content: 'Return JSON' },
        { role: 'user', content: 'Analyze' },
      ],
    });

    const reply = await provider.generateChatResponse({
      systemPrompt: 'Coach',
      history: [{ role: 'USER', content: 'Hi' }],
      userMessage: 'Next?',
    });
    expect(typeof reply).toBe('string');

    const chunks: string[] = [];
    for await (const chunk of provider.generateChatStream!({
      systemPrompt: 'Coach',
      history: [],
      userMessage: 'Stream?',
    })) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['NIM ', 'stream']);
  });

  it('requires NVIDIA_API_KEY when AI_PROVIDER is set to nvidia and reports NVIDIA errors with its label', async () => {
    expect(() =>
      createAIProvider({ AI_PROVIDER: 'nvidia', GEMINI_API_KEY: 'gem-test' })
    ).toThrowError(AIConfigError);

    const fakeNvidia = {
      chat: {
        completions: {
          create: vi.fn().mockRejectedValue(new Error('bad model')),
        },
      },
    };
    const provider = createAIProvider(
      { AI_PROVIDER: 'nvidia', NVIDIA_API_KEY: 'nvapi-test' },
      { nvidia: fakeNvidia as never, retryDelayMs: 0 }
    );
    await expect(
      provider.generateChatResponse({ systemPrompt: 'Coach', history: [], userMessage: 'Hi' })
    ).rejects.toMatchObject({
      status: 502,
      code: 'AI_PROVIDER_ERROR',
      message: expect.stringContaining('NVIDIA NIM request failed'),
    });
  });

  it('stripJsonFences handles fenced and unfenced JSON cleanly', () => {
    expect(stripJsonFences('  ```json\r\n{"a":1}\r\n```  ')).toBe('{"a":1}');
    expect(stripJsonFences('```\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripJsonFences('  {"a":1}  ')).toBe('{"a":1}');
  });

  it('validates all exported domain Zod schemas', () => {
    expect(
      EarlyWarningReportSchema.parse({
        summary: '2 students need attention.',
        flaggedStudents: [
          {
            studentId: 'stu-1',
            studentName: 'Jordan Lee',
            severity: 'HIGH',
            rationale: 'Grade dropped below 65% with 2 missing labs.',
            recommendedActions: ['Schedule office hours'],
          },
        ],
      })
    ).toBeTruthy();

    expect(
      ClassWeakSpotsSchema.parse({
        summary: 'Students struggled with recursion.',
        weakTopics: [
          {
            topic: 'Recursion',
            averagePct: 62.5,
            concern: 'Base cases frequently omitted.',
            reteachStrategy: 'Walk through call-stack diagrams.',
          },
        ],
        nextClassFocus: 'Trace recursive tree traversal.',
      })
    ).toBeTruthy();

    expect(
      StudyPlanSchema.parse({
        overview: 'Focus on CS201 and MATH101 this week.',
        priorities: [
          {
            courseCode: 'CS201',
            topic: 'Graphs',
            reason: 'Upcoming midterm and low quiz average.',
            actionItems: ['Implement BFS and DFS'],
          },
        ],
        weeklySchedule: [
          {
            day: 'Monday',
            focus: 'CS201 Graphs',
            tasks: ['Review adjacency lists'],
          },
        ],
      })
    ).toBeTruthy();

    expect(
      SchoolSummarySchema.parse({
        executiveSummary: 'Overall attendance is 93%.',
        highlights: ['CS department average rose 4%.'],
        risksAndPriorities: ['MATH101 missing submission rate is elevated.'],
        departmentNotes: [
          {
            department: 'Computer Science',
            observation: 'Strong lab completion across sections.',
          },
        ],
      })
    ).toBeTruthy();

    expect(
      FeedbackDraftSchema.parse({
        draftFeedback: 'Solid algorithm structure; watch edge cases on empty inputs.',
        strengths: ['Clean modular helper functions'],
        improvements: ['Add null/empty array guard'],
      })
    ).toBeTruthy();
  });
});
