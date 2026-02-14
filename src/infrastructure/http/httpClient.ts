/**
 * HTTP Client abstraction.
 *
 * Defines a minimal HTTP interface that carrier implementations depend on.
 * The default implementation wraps Node.js fetch, but tests inject a stub.
 *
 * This abstraction is the seam where we mock HTTP in integration tests,
 * enabling full test coverage without real network calls.
 */

import { Logger } from '../../shared/logger';

// ─── HTTP types ───

export interface HttpRequestConfig {
  /** Full URL to call */
  url: string;

  /** HTTP method */
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

  /** Request headers */
  headers?: Record<string, string>;

  /** Request body (will be JSON.stringify'd if object) */
  body?: unknown;

  /** Timeout in milliseconds */
  timeoutMs?: number;
}

export interface HttpResponse<T = unknown> {
  /** HTTP status code */
  status: number;

  /** Response headers */
  headers: Record<string, string>;

  /** Parsed response body */
  data: T;

  /** Raw response body text */
  rawBody: string;
}

/**
 * HTTP client interface — the abstraction all carriers depend on.
 * Tests replace this with a stub to control responses.
 */
export interface HttpClient {
  request<T = unknown>(config: HttpRequestConfig): Promise<HttpResponse<T>>;
}

// ─── Default implementation using Node.js fetch ───

export class FetchHttpClient implements HttpClient {
  constructor(private readonly logger: Logger) {}

  async request<T = unknown>(config: HttpRequestConfig): Promise<HttpResponse<T>> {
    const { url, method, headers, body, timeoutMs } = config;

    this.logger.debug('HTTP request', { method, url });

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    if (timeoutMs) {
      timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    }

    try {
      const fetchOptions: RequestInit = {
        method,
        headers: headers as Record<string, string>,
        signal: controller.signal,
      };

      if (body !== undefined) {
        fetchOptions.body =
          typeof body === 'string' ? body : JSON.stringify(body);
      }

      const response = await fetch(url, fetchOptions);
      const rawBody = await response.text();

      this.logger.debug('HTTP response', {
        method,
        url,
        status: response.status,
      });

      let data: T;
      try {
        data = JSON.parse(rawBody) as T;
      } catch {
        data = rawBody as unknown as T;
      }

      // Collect response headers
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });

      return {
        status: response.status,
        headers: responseHeaders,
        data,
        rawBody,
      };
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error(`Request to ${url} timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }
}
