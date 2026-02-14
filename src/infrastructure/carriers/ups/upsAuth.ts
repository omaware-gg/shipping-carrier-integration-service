/**
 * UPS OAuth2 Client Credentials flow implementation.
 *
 * Handles:
 * - Token acquisition via client_credentials grant
 * - In-memory token caching
 * - Automatic refresh when tokens expire (with safety buffer)
 * - Thread-safe: concurrent callers share a single inflight token request
 *
 * The caller never needs to think about token management — they just call
 * getAccessToken() and always receive a valid token.
 */

import { HttpClient } from '../../http/httpClient';
import { UPSConfig } from '../../config';
import { Logger } from '../../../shared/logger';
import {
  CarrierError,
  CarrierErrorType,
  authError,
} from '../../../domain/errors/carrier.error';

/** In-memory cached token */
interface CachedToken {
  accessToken: string;
  expiresAt: number; // Unix timestamp in ms
}

/**
 * Safety buffer: refresh tokens this many seconds before actual expiry.
 * Prevents edge cases where a token expires between check and use.
 */
const TOKEN_EXPIRY_BUFFER_SECONDS = 60;

export class UPSOAuthClient {
  private cachedToken: CachedToken | null = null;
  private inflightRequest: Promise<string> | null = null;

  constructor(
    private readonly httpClient: HttpClient,
    private readonly config: UPSConfig,
    private readonly logger: Logger
  ) {}

  /**
   * Get a valid access token. Handles caching and refresh transparently.
   *
   * Multiple concurrent callers will share the same inflight request,
   * avoiding thundering-herd token requests.
   */
  async getAccessToken(): Promise<string> {
    // Return cached token if still valid
    if (this.cachedToken && !this.isExpired(this.cachedToken)) {
      this.logger.debug('Using cached UPS access token');
      return this.cachedToken.accessToken;
    }

    // If a request is already inflight, wait for it
    if (this.inflightRequest) {
      this.logger.debug('Waiting for inflight UPS token request');
      return this.inflightRequest;
    }

    // Acquire a new token
    this.logger.info('Acquiring new UPS access token');
    this.inflightRequest = this.acquireToken();

    try {
      const token = await this.inflightRequest;
      return token;
    } finally {
      this.inflightRequest = null;
    }
  }

  /**
   * Force clear the cached token (useful for retry-on-401 scenarios).
   */
  clearToken(): void {
    this.cachedToken = null;
    this.logger.info('UPS token cache cleared');
  }

  /**
   * Check if a token is expired (with safety buffer).
   */
  private isExpired(token: CachedToken): boolean {
    const bufferMs = TOKEN_EXPIRY_BUFFER_SECONDS * 1000;
    return Date.now() >= token.expiresAt - bufferMs;
  }

  /**
   * Acquire a new token from the UPS OAuth2 endpoint.
   */
  private async acquireToken(): Promise<string> {
    const credentials = Buffer.from(
      `${this.config.clientId}:${this.config.clientSecret}`
    ).toString('base64');

    try {
      const response = await this.httpClient.request<{
        access_token: string;
        token_type: string;
        expires_in: number;
        issued_at: string;
      }>({
        url: this.config.authUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${credentials}`,
        },
        body: 'grant_type=client_credentials',
        timeoutMs: 10000,
      });

      if (response.status !== 200) {
        throw authError(
          'UPS',
          `Token endpoint returned HTTP ${response.status}: ${response.rawBody}`
        );
      }

      const { access_token, expires_in } = response.data;

      if (!access_token || !expires_in) {
        throw authError(
          'UPS',
          'Token response missing access_token or expires_in'
        );
      }

      // Cache the token with computed expiry
      this.cachedToken = {
        accessToken: access_token,
        expiresAt: Date.now() + expires_in * 1000,
      };

      this.logger.info('UPS access token acquired', {
        expiresInSeconds: expires_in,
      });

      return access_token;
    } catch (err) {
      if (err instanceof CarrierError) throw err;

      throw new CarrierError({
        type: CarrierErrorType.AUTH,
        carrier: 'UPS',
        message: `Failed to acquire UPS access token: ${(err as Error).message}`,
        cause: err as Error,
        retryable: false,
      });
    }
  }
}
