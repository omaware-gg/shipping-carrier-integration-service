/**
 * Mock HTTP Client for integration testing.
 *
 * This is the primary test seam — all HTTP traffic flows through this mock,
 * allowing us to control every request/response without real network calls.
 *
 * Features:
 * - Programmable responses per URL pattern
 * - Request capture for assertion
 * - Timeout simulation
 * - Network error simulation
 * - Call counting
 */

import {
  HttpClient,
  HttpRequestConfig,
  HttpResponse,
} from '../../../src/infrastructure/http/httpClient';

export interface MockResponse {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
}

export type MockHandler = (
  config: HttpRequestConfig
) => MockResponse | Promise<MockResponse>;

export class MockHttpClient implements HttpClient {
  /** All captured requests, in order */
  readonly requests: HttpRequestConfig[] = [];

  /** Registered handlers by URL substring match */
  private handlers: Array<{
    urlPattern: string;
    handler: MockHandler;
  }> = [];

  /** Default handler if no pattern matches */
  private defaultHandler: MockHandler | null = null;

  /**
   * Register a handler for a URL pattern (substring match).
   */
  onUrl(urlPattern: string, handler: MockHandler): this {
    this.handlers.push({ urlPattern, handler });
    return this;
  }

  /**
   * Convenience: respond with a fixed response for a URL pattern.
   */
  onUrlRespond(
    urlPattern: string,
    status: number,
    data: unknown,
    headers?: Record<string, string>
  ): this {
    return this.onUrl(urlPattern, () => ({ status, data, headers }));
  }

  /**
   * Set a default handler for unmatched URLs.
   */
  onDefault(handler: MockHandler): this {
    this.defaultHandler = handler;
    return this;
  }

  /**
   * Simulate a network error for a URL pattern.
   */
  onUrlNetworkError(urlPattern: string, message: string = 'Network error'): this {
    return this.onUrl(urlPattern, () => {
      throw new Error(message);
    });
  }

  /**
   * Simulate a timeout for a URL pattern.
   */
  onUrlTimeout(urlPattern: string, timeoutMs: number = 30000): this {
    return this.onUrl(urlPattern, () => {
      throw new Error(`Request to ${urlPattern} timed out after ${timeoutMs}ms`);
    });
  }

  /**
   * Get all requests to URLs matching a pattern.
   */
  getRequestsTo(urlPattern: string): HttpRequestConfig[] {
    return this.requests.filter((r) => r.url.includes(urlPattern));
  }

  /**
   * Get the number of requests made.
   */
  get requestCount(): number {
    return this.requests.length;
  }

  /**
   * Reset all handlers and captured requests.
   */
  reset(): void {
    this.handlers = [];
    this.defaultHandler = null;
    this.requests.length = 0;
  }

  /**
   * HttpClient implementation — routes to registered handlers.
   */
  async request<T = unknown>(config: HttpRequestConfig): Promise<HttpResponse<T>> {
    this.requests.push(config);

    // Find matching handler
    const match = this.handlers.find((h) => config.url.includes(h.urlPattern));
    const handler = match?.handler ?? this.defaultHandler;

    if (!handler) {
      throw new Error(
        `MockHttpClient: No handler registered for URL "${config.url}". ` +
        `Register one with onUrl() or onDefault().`
      );
    }

    const mockResponse = await handler(config);
    const rawBody =
      typeof mockResponse.data === 'string'
        ? mockResponse.data
        : JSON.stringify(mockResponse.data);

    return {
      status: mockResponse.status,
      headers: mockResponse.headers ?? {},
      data: mockResponse.data as T,
      rawBody,
    };
  }
}
