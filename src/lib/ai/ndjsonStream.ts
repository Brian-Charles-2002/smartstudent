import { AIProviderError } from './errors';

export interface CreateNdjsonChatStreamParams<TSaved> {
  streamIterable: AsyncIterable<string>;
  persistTurn: (assistantText: string) => Promise<TSaved>;
}

/**
 * Wraps an AI text AsyncIterable into an HTTP-safe NDJSON ReadableStream that guards
 * against client disconnects/cancellations without throwing controller state errors.
 */
export function createNdjsonChatStream<TSaved extends Record<string, unknown>>(
  params: CreateNdjsonChatStreamParams<TSaved>
): ReadableStream<Uint8Array> {
  const { streamIterable, persistTurn } = params;
  const encoder = new TextEncoder();
  let closed = false;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const safeEnqueue = (payload: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          closed = true;
        }
      };

      const safeClose = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Stream was already cancelled or closed by the client
        }
      };

      try {
        let fullText = '';
        for await (const delta of streamIterable) {
          if (closed) {
            break;
          }
          if (delta.length > 0) {
            fullText += delta;
            safeEnqueue({ type: 'delta', text: delta });
          }
        }

        if (closed) {
          return;
        }

        const assistantText = fullText.trim();
        if (!assistantText) {
          throw new AIProviderError('AI provider returned an empty chat response.');
        }

        const saved = await persistTurn(assistantText);
        if (!closed) {
          safeEnqueue({ type: 'done', ...saved });
        }
      } catch (err) {
        if (!closed) {
          const code =
            err instanceof AIProviderError ? err.code : 'AI_PROVIDER_ERROR';
          const message =
            err instanceof Error ? err.message : 'AI streaming request failed.';
          safeEnqueue({ type: 'error', code, error: message });
        }
      } finally {
        safeClose();
      }
    },
    cancel() {
      closed = true;
    },
  });
}
