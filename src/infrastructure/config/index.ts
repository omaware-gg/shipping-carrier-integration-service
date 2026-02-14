/**
 * Central configuration module.
 *
 * All configuration is sourced exclusively from environment variables.
 * This module provides typed access and defaults, keeping config concerns
 * centralized and out of business logic.
 */

export interface UPSConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly baseUrl: string;
  readonly authUrl: string;
  readonly accountNumber: string;
}

export interface HttpConfig {
  readonly timeoutMs: number;
  readonly retryCount: number;
  readonly retryDelayMs: number;
}

export interface AppConfig {
  readonly ups: UPSConfig;
  readonly http: HttpConfig;
  readonly logLevel: string;
  readonly nodeEnv: string;
}

/**
 * Load configuration from environment variables.
 * Throws on missing required values.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  return {
    ups: {
      clientId: requireEnv(env, 'UPS_CLIENT_ID'),
      clientSecret: requireEnv(env, 'UPS_CLIENT_SECRET'),
      baseUrl: env.UPS_BASE_URL ?? 'https://onlinetools.ups.com',
      authUrl: env.UPS_AUTH_URL ?? 'https://onlinetools.ups.com/security/v1/oauth/token',
      accountNumber: requireEnv(env, 'UPS_ACCOUNT_NUMBER'),
    },
    http: {
      timeoutMs: parseInt(env.HTTP_TIMEOUT_MS ?? '30000', 10),
      retryCount: parseInt(env.HTTP_RETRY_COUNT ?? '3', 10),
      retryDelayMs: parseInt(env.HTTP_RETRY_DELAY_MS ?? '1000', 10),
    },
    logLevel: env.LOG_LEVEL ?? 'info',
    nodeEnv: env.NODE_ENV ?? 'production',
  };
}

function requireEnv(env: Record<string, string | undefined>, key: string): string {
  const value = env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}
