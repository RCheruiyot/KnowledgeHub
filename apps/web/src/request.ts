export type RequestOptions = RequestInit & { token?: string; timeoutMs?: number };
type FailureKind = 'network' | 'timeout' | 'http' | 'invalid-response';

export class ApiRequestError extends Error {
  constructor(message: string, public readonly details: {
    kind: FailureKind; method: string; url: string; pageOrigin?: string; status?: number; requestId?: string;
  }) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export function createRequest(api: string) {
  return async function request<T>(path: string, options: RequestOptions = {}, read?: (response: Response) => Promise<T>): Promise<T> {
    const { token, timeoutMs = 120_000, ...fetchOptions } = options;
    const headers = new Headers(options.headers);
    if (token) headers.set('authorization', `Bearer ${token}`);
    const target = `${api.replace(/\/$/, '')}${path}`;
    const url = new URL(target, typeof location === 'undefined' ? 'http://localhost' : location.origin);
    const details = {
      method: options.method || 'GET', url: `${url.origin}${url.pathname}`,
      pageOrigin: typeof location === 'undefined' ? undefined : location.origin,
    };
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) controller.abort();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    function fail(message: string, kind: FailureKind, status?: number, requestId?: string): never {
      const error = new ApiRequestError(message, { ...details, kind, status, requestId });
      // Never log request bodies, authorization headers, or raw provider errors.
      console.error('[KnowledgeHub API]', { ...error.details, timestamp: new Date().toISOString() });
      throw error;
    }
    try {
      let response: Response;
      try {
        response = await fetch(target, { ...fetchOptions, headers, signal: controller.signal });
      } catch {
        if (timedOut) fail(path === '/auth/register' ? 'Account creation timed out. Try signing in first in case your account was created. If you cannot sign in, try creating the account again.' : 'The server took too long to respond. Please try again.', 'timeout');
        if (typeof navigator !== 'undefined' && !navigator.onLine) fail('You appear to be offline. Check your internet connection, then try again.', 'network');
        if (typeof location !== 'undefined' && location.protocol === 'https:' && url.protocol === 'http:') {
          fail('The API connection is insecure and was blocked by your browser. Contact support to update the API address.', 'network');
        }
        fail('Could not connect to the server. Check your connection and try again. If it continues, the API may be unavailable or blocked by browser security settings.', 'network');
      }
      const requestId = response.headers.get('X-Request-ID') || undefined;
      let data: unknown;
      try {
        if (response.ok && read) return await read(response);
        data = await response.json();
      } catch {
        if (timedOut) fail('The server took too long to send its response. Please try again.', 'timeout', response.status, requestId);
        if (response.ok && read) fail('The response was interrupted. Please try again.', 'invalid-response', response.status, requestId);
        fail('The server returned an unreadable response. Please try again or contact support.', 'invalid-response', response.status, requestId);
      }
      if (!response.ok) {
        const payload = data as { message?: unknown; requestId?: string } | null;
        const message = typeof payload?.message === 'string' ? payload.message
          : Array.isArray(payload?.message) ? payload.message.filter((item) => typeof item === 'string').join(' ') : undefined;
        fail(message || `The request failed (HTTP ${response.status}). Please try again.`, 'http', response.status, requestId || payload?.requestId);
      }
      return data as T;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
    }
  };
}
