/**
 * UPS Carrier Provider — the concrete CarrierProvider implementation for UPS.
 *
 * Orchestrates:
 * - Request validation (Zod schemas)
 * - Request mapping (domain → UPS format)
 * - OAuth2 authentication
 * - HTTP communication
 * - Response validation (Zod schemas)
 * - Response mapping (UPS format → domain)
 * - Error mapping (UPS errors → CarrierError)
 *
 * This class is the ONLY place that knows about UPS API specifics.
 * It implements CarrierProvider, so the rest of the system treats it generically.
 */

import { CarrierProvider, CarrierOperation } from '../../../domain/carriers/carrier.interface';
import { RateRequest, RateQuote } from '../../../domain/models/rate';
import {
  CarrierError,
  CarrierErrorType,
  validationError,
  malformedResponseError,
  httpError,
  rateLimitError,
  networkError,
  timeoutError,
} from '../../../domain/errors/carrier.error';
import { HttpClient } from '../../http/httpClient';
import { UPSConfig } from '../../config';
import { Logger } from '../../../shared/logger';
import { UPSOAuthClient } from './upsAuth';
import { UPSRequestMapper } from './upsMapper';
import { UPSResponseMapper } from './upsMapper';
import { rateRequestSchema, upsRateResponseSchema, UPSRatedShipment } from './upsSchemas';

/** UPS path requestoption: Shop | Rate | Shoptimeintransit | Ratetimeintransit per API docs */
type UPSRateRequestOption = 'Shop' | 'Rate' | 'Shoptimeintransit' | 'Ratetimeintransit';

function resolveRequestOption(request: RateRequest): UPSRateRequestOption {
  const wantTransit = request.includeTransitTime === true;
  const singleService = !!request.serviceLevel;
  if (wantTransit && singleService) return 'Ratetimeintransit';
  if (wantTransit && !singleService) return 'Shoptimeintransit';
  if (singleService) return 'Rate';
  return 'Shop';
}

export class UPSCarrier implements CarrierProvider {
  readonly carrierId = 'UPS';
  readonly carrierName = 'United Parcel Service';

  private readonly authClient: UPSOAuthClient;

  constructor(
    private readonly httpClient: HttpClient,
    private readonly config: UPSConfig,
    private readonly logger: Logger
  ) {
    this.authClient = new UPSOAuthClient(httpClient, config, logger);
  }

  getSupportedOperations(): CarrierOperation[] {
    return ['rate'];
  }

  /**
   * Fetch rate quotes from UPS Rating API.
   *
   * Flow:
   * 1. Validate request with Zod
   * 2. Map domain request → UPS request
   * 3. Acquire OAuth2 token (cached/refreshed transparently)
   * 4. Send HTTP request
   * 5. Handle HTTP errors
   * 6. Validate response with Zod
   * 7. Map UPS response → domain RateQuote[]
   */
  async getRates(request: RateRequest): Promise<RateQuote[]> {
    // Step 1: Validate the request
    const validation = rateRequestSchema.safeParse(request);
    if (!validation.success) {
      const issues = validation.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      throw validationError('UPS', `Invalid rate request: ${issues}`, {
        zodErrors: validation.error.issues,
      });
    }

    // Step 2: Map to UPS request format
    const upsRequest = UPSRequestMapper.toUPSRateRequest(
      request,
      this.config.accountNumber
    );

    // Step 3: Acquire token
    let accessToken: string;
    try {
      accessToken = await this.authClient.getAccessToken();
    } catch (err) {
      throw err instanceof CarrierError
        ? err
        : new CarrierError({
            type: CarrierErrorType.AUTH,
            carrier: 'UPS',
            message: `Failed to authenticate: ${(err as Error).message}`,
            cause: err as Error,
            retryable: false,
          });
    }

    // Step 4: Call UPS Rating API
    // Docs: version (path) = v2409; requestoption (path) = Shop | Rate | Ratetimeintransit | Shoptimeintransit
    // Query: additionalinfo=timeintransit when transit time is requested
    const rateVersion = 'v2409';
    const requestOption = resolveRequestOption(request);
    const basePath = `${this.config.baseUrl}/api/rating/${rateVersion}/${requestOption}`;
    const url = request.includeTransitTime
      ? `${basePath}?additionalinfo=timeintransit`
      : basePath;

    try {
      const response = await this.httpClient.request({
        url,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          // transId: unique request id, max 32 chars per API docs
          transId: `txn-${Date.now()}`.slice(0, 32),
          transactionSrc: 'shipping-integration-service',
        },
        body: upsRequest,
        timeoutMs: 30000,
      });

      // Step 5: Handle HTTP errors
      if (response.status === 401) {
        // Token might have expired between acquisition and use — clear cache and throw
        this.authClient.clearToken();
        throw new CarrierError({
          type: CarrierErrorType.AUTH,
          carrier: 'UPS',
          message: 'UPS returned 401 — access token may have expired',
          statusCode: 401,
          retryable: true,
        });
      }

      if (response.status === 403) {
        throw new CarrierError({
          type: CarrierErrorType.AUTH,
          carrier: 'UPS',
          message: 'UPS returned 403 — Blocked Merchant or access forbidden',
          statusCode: 403,
          retryable: false,
        });
      }

      if (response.status === 429) {
        const retryAfter = response.headers['retry-after'];
        throw rateLimitError(
          'UPS',
          retryAfter ? parseInt(retryAfter, 10) : undefined
        );
      }

      if (response.status >= 400) {
        throw httpError('UPS', response.status, response.rawBody);
      }

      // Step 6: Validate response structure
      const parseResult = upsRateResponseSchema.safeParse(response.data);
      if (!parseResult.success) {
        this.logger.error('UPS response validation failed', {
          errors: parseResult.error.issues,
          rawBody: response.rawBody.substring(0, 500),
        });
        throw malformedResponseError(
          'UPS',
          `Response failed schema validation: ${parseResult.error.issues
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')}`
        );
      }

      // Step 7: Map to domain models
      const rateResponse = parseResult.data;
      const ratedShipments = rateResponse.RateResponse.RatedShipment;
      const shipmentArray: UPSRatedShipment[] = Array.isArray(ratedShipments)
        ? ratedShipments
        : [ratedShipments];

      const quotes = shipmentArray.map((rs) =>
        UPSResponseMapper.toRateQuote(rs)
      );

      // Sort by total cost ascending
      quotes.sort((a, b) => a.totalCost.amount - b.totalCost.amount);

      this.logger.info('UPS rate quotes retrieved', {
        quoteCount: quotes.length,
      });

      return quotes;
    } catch (err) {
      // Re-throw CarrierErrors as-is
      if (err instanceof CarrierError) throw err;

      // Map network/timeout errors
      const error = err as Error;
      if (error.message?.includes('timed out')) {
        throw timeoutError('UPS', 30000);
      }

      throw networkError('UPS', error);
    }
  }

  /**
   * Health check — attempts to acquire a token as a connectivity test.
   */
  async healthCheck(): Promise<boolean> {
    try {
      await this.authClient.getAccessToken();
      return true;
    } catch {
      return false;
    }
  }
}
