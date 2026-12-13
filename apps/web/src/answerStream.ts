import type { Citation } from './api';

type Answer = { conversationId: string; answer: string; citations: Citation[] };

export async function readAnswer(response: Response, onDelta: (delta: string) => void): Promise<Answer> {
  if (!response.body) throw new Error('Missing response body');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error('Answer did not complete');
      const lines = (pending + value).split('\n');
      pending = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.error) throw new Error('Answer interrupted');
        if (typeof event.delta === 'string') onDelta(event.delta);
        if (event.result?.conversationId && typeof event.result.answer === 'string' && Array.isArray(event.result.citations)) {
          return event.result;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
