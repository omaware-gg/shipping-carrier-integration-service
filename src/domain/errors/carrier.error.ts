/**
 * Structured error system for the carrier integration service.
 *
 * All errors thrown by carrier implementations are wrapped in a CarrierError
 * to provide a consistent error shape to the application layer.
 *
 * Error types cover every failure scenario: network, HTTP, auth, rate limits,
 * validation, malformed responses, and timeouts.
 */

/**
 * Exhaustive error type enum — every carrier error must have one of these types.
 * This enables callers to switch on error type for specific handling.
 */
export enum CarrierErrorType {
  /** Network-level failure (DNS, connection refused, etc.) */
  NETWORK = 'NETWORK',

  /** HTTP error response (4xx/5xx) */
  HTTP = 'HTTP',

  /** Rate limit exceeded (429) */
  RATE_LIMIT = 'RATE_LIMIT',

  /** Authentication/authorization failure (401/403) */
  AUTH = 'AUTH',

  /** Request or response validation failure */
  VALIDATION = 'VALIDATION',

  /** Carrier returned an unparseable or unexpected response */
  MALFORMED_RESPONSE = 'MALFORMED_RESPONSE',

  /** Request timed out */
  TIMEOUT = 'TIMEOUT',

  /** Generic/unknown carrier error */
  UNKNOWN = 'UNKNOWN',
}

/**
 * Consistent error shape returned by all carrier operations.
 * Extends Error for stack trace support.
 */
export class CarrierError extends Error {
  /** Error type for programmatic handling */
  readonly type: CarrierErrorType;

  /** Carrier that produced the error (e.g., "UPS") */
  readonly carrier: string;

  /** HTTP status code if applicable */
  readonly statusCode?: number;

  /** Original error for debugging */
  readonly cause?: Error;

  /** Whether this error is retryable */
  readonly retryable: boolean;

  /** Optional retry-after value in seconds (for rate limits) */
  readonly retryAfterSeconds?: number;

  /** Structured details for logging/debugging */
  readonly details?: Record<string, unknown>;

  constructor(params: {
    type: CarrierErrorType;
    carrier: string;
    message: string;
    statusCode?: number;
    cause?: Error;
    retryable?: boolean;
    retryAfterSeconds?: number;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'CarrierError';
    this.type = params.type;
    this.carrier = params.carrier;
    this.statusCode = params.statusCode;
    this.cause = params.cause;
    this.retryable = params.retryable ?? false;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.details = params.details;

    // Maintain proper prototype chain for instanceof checks
    Object.setPrototypeOf(this, CarrierError.prototype);
  }

  /**
   * Serialize to a JSON-safe structure for logging or API responses.
   */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      type: this.type,
      carrier: this.carrier,
      message: this.message,
      statusCode: this.statusCode,
      retryable: this.retryable,
      retryAfterSeconds: this.retryAfterSeconds,
      details: this.details,
    };
  }
}

// ─── Factory helpers for common error scenarios ───

export function networkError(carrier: string, cause: Error): CarrierError {
  return new CarrierError({
    type: CarrierErrorType.NETWORK,
    carrier,
    message: `Network error communicating with ${carrier}: ${cause.message}`,
    cause,
    retryable: true,
  });
}

export function httpError(
  carrier: string,
  statusCode: number,
  body?: string
): CarrierError {
  return new CarrierError({
    type: CarrierErrorType.HTTP,
    carrier,
    message: `${carrier} returned HTTP ${statusCode}`,
    statusCode,
    retryable: statusCode >= 500,
    details: body ? { responseBody: body } : undefined,
  });
}

export function rateLimitError(
  carrier: string,
  retryAfterSeconds?: number
): CarrierError {
  return new CarrierError({
    type: CarrierErrorType.RATE_LIMIT,
    carrier,
    message: `Rate limit exceeded for ${carrier}`,
    statusCode: 429,
    retryable: true,
    retryAfterSeconds,
  });
}

export function authError(carrier: string, message: string): CarrierError {
  return new CarrierError({
    type: CarrierErrorType.AUTH,
    carrier,
    message: `Authentication failed for ${carrier}: ${message}`,
    statusCode: 401,
    retryable: false,
  });
}

export function validationError(
  carrier: string,
  message: string,
  details?: Record<string, unknown>
): CarrierError {
  return new CarrierError({
    type: CarrierErrorType.VALIDATION,
    carrier,
    message: `Validation error for ${carrier}: ${message}`,
    retryable: false,
    details,
  });
}

export function malformedResponseError(
  carrier: string,
  message: string,
  cause?: Error
): CarrierError {
  return new CarrierError({
    type: CarrierErrorType.MALFORMED_RESPONSE,
    carrier,
    message: `Malformed response from ${carrier}: ${message}`,
    cause,
    retryable: false,
  });
}

export function timeoutError(carrier: string, timeoutMs: number): CarrierError {
  return new CarrierError({
    type: CarrierErrorType.TIMEOUT,
    carrier,
    message: `Request to ${carrier} timed out after ${timeoutMs}ms`,
    retryable: true,
  });
}
