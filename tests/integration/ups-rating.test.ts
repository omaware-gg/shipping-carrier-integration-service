/**
 * UPS Rating Integration Tests
 *
 * These tests exercise the full UPS carrier pipeline with a stubbed HTTP client:
 *   RateRequest → validation → mapping → HTTP → response parsing → RateQuote[]
 *
 * NO real API calls are made. The MockHttpClient controls all responses.
 *
 * Test categories:
 * 1. Request mapping — verifies UPS API payloads are built correctly
 * 2. Response parsing — verifies UPS responses are normalized to domain models
 * 3. Token lifecycle — acquire, reuse, refresh on expiry
 * 4. Error scenarios — HTTP errors, auth failures, rate limits, timeouts
 * 5. Validation failures — bad inputs caught by Zod
 * 6. Malformed responses — unparseable carrier responses
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { MockHttpClient } from './helpers/mockHttpClient';
import { UPSCarrier } from '../../src/infrastructure/carriers/ups/upsCarrier';
import { UPSRequestMapper } from '../../src/infrastructure/carriers/ups/upsMapper';
import { NoopLogger } from '../../src/shared/logger';
import { CarrierError, CarrierErrorType } from '../../src/domain/errors/carrier.error';
import { RateRequest } from '../../src/domain/models/rate';
import { CarrierOperation } from '../../src/domain/carriers/carrier.interface';
import { GetRatesUseCase } from '../../src/application/usecases/getRates.usecase';
import { DefaultCarrierRegistry } from '../../src/domain/carriers/carrier.registry';
import {
  tokenResponse,
  shortLivedTokenResponse,
  refreshedTokenResponse,
  rateShopResponse,
  singleRateResponse,
  malformedResponse,
} from './fixtures/upsResponses';
import {
  validRateRequest,
  groundOnlyRateRequest,
  multiPackageRateRequest,
  shopWithTransitRequest,
  rateWithTransitRequest,
  testUPSConfig,
  originAddress,
  destinationAddress,
  standardPackage,
} from './fixtures/testData';

// ─── Test setup ───

let mockHttp: MockHttpClient;
let upsCarrier: UPSCarrier;
const logger = new NoopLogger();

beforeEach(() => {
  mockHttp = new MockHttpClient();
  upsCarrier = new UPSCarrier(mockHttp, testUPSConfig, logger);
});

/**
 * Helper: set up mock to return a valid token and the given rate response.
 */
function stubSuccessfulRateCall(rateData: unknown = rateShopResponse) {
  mockHttp
    .onUrlRespond('oauth/token', 200, tokenResponse)
    .onUrlRespond('rating', 200, rateData);
}

// ═══════════════════════════════════════════
// 1. REQUEST MAPPING
// ═══════════════════════════════════════════

describe('UPS Request Mapping', () => {
  it('should map a basic rate request to UPS API format', () => {
    const upsPayload = UPSRequestMapper.toUPSRateRequest(
      validRateRequest,
      testUPSConfig.accountNumber
    );

    // Verify top-level structure
    expect(upsPayload).toHaveProperty('RateRequest');
    const rr = upsPayload.RateRequest as Record<string, any>;
    expect(rr).toHaveProperty('Request');
    expect(rr).toHaveProperty('Shipment');

    // Verify shop mode when no service level specified
    expect(rr.Request.RequestOption).toBe('Shop');
  });

  it('should use "Rate" mode when service level is specified', () => {
    const upsPayload = UPSRequestMapper.toUPSRateRequest(
      groundOnlyRateRequest,
      testUPSConfig.accountNumber
    );

    const rr = upsPayload.RateRequest as Record<string, any>;
    expect(rr.Request.RequestOption).toBe('Rate');

    // Should include Service block
    expect(rr.Shipment.Service).toBeDefined();
    expect(rr.Shipment.Service.Code).toBe('03'); // UPS Ground
  });

  it('should map origin address correctly', () => {
    const upsPayload = UPSRequestMapper.toUPSRateRequest(
      validRateRequest,
      testUPSConfig.accountNumber
    );

    const shipment = (upsPayload.RateRequest as Record<string, any>).Shipment;
    const shipper = shipment.Shipper;

    expect(shipper.Name).toBe(originAddress.name);
    expect(shipper.ShipperNumber).toBe(testUPSConfig.accountNumber);
    expect(shipper.Address.City).toBe('New York');
    expect(shipper.Address.StateProvinceCode).toBe('NY');
    expect(shipper.Address.PostalCode).toBe('10001');
    expect(shipper.Address.CountryCode).toBe('US');
    expect(shipper.Address.AddressLine).toContain('123 Main Street');
  });

  it('should map destination with residential indicator', () => {
    const upsPayload = UPSRequestMapper.toUPSRateRequest(
      validRateRequest,
      testUPSConfig.accountNumber
    );

    const shipTo = (upsPayload.RateRequest as Record<string, any>).Shipment.ShipTo;
    expect(shipTo.Address.ResidentialAddressIndicator).toBe('');
  });

  it('should map package weight and dimensions', () => {
    const upsPayload = UPSRequestMapper.toUPSRateRequest(
      validRateRequest,
      testUPSConfig.accountNumber
    );

    const packages = (upsPayload.RateRequest as Record<string, any>).Shipment.Package;
    expect(Array.isArray(packages)).toBe(true);
    expect(packages).toHaveLength(1);

    const pkg = packages[0];
    expect(pkg.PackageWeight.Weight).toBe('10');
    expect(pkg.PackageWeight.UnitOfMeasurement.Code).toBe('LBS');
    expect(pkg.Dimensions.Length).toBe('12');
    expect(pkg.Dimensions.Width).toBe('8');
    expect(pkg.Dimensions.Height).toBe('6');
    expect(pkg.Dimensions.UnitOfMeasurement.Code).toBe('IN');
  });

  it('should map multiple packages', () => {
    const upsPayload = UPSRequestMapper.toUPSRateRequest(
      multiPackageRateRequest,
      testUPSConfig.accountNumber
    );

    const packages = (upsPayload.RateRequest as Record<string, any>).Shipment.Package;
    expect(packages).toHaveLength(2);
    expect(packages[0].PackageWeight.Weight).toBe('10');
    expect(packages[1].PackageWeight.Weight).toBe('2');
  });

  it('should include negotiated rates indicator', () => {
    const upsPayload = UPSRequestMapper.toUPSRateRequest(
      validRateRequest,
      testUPSConfig.accountNumber
    );

    const options = (upsPayload.RateRequest as Record<string, any>).Shipment
      .ShipmentRatingOptions;
    expect(options.NegotiatedRatesIndicator).toBe('');
  });

  it('should send correct HTTP request with auth token', async () => {
    stubSuccessfulRateCall();

    await upsCarrier.getRates(validRateRequest);

    // Verify auth request
    const authRequests = mockHttp.getRequestsTo('oauth/token');
    expect(authRequests).toHaveLength(1);
    expect(authRequests[0].method).toBe('POST');
    expect(authRequests[0].headers?.['Content-Type']).toBe(
      'application/x-www-form-urlencoded'
    );
    expect(authRequests[0].headers?.Authorization).toMatch(/^Basic /);

    // Verify rate request
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests).toHaveLength(1);
    expect(rateRequests[0].method).toBe('POST');
    expect(rateRequests[0].headers?.Authorization).toBe(
      `Bearer ${tokenResponse.access_token}`
    );
    expect(rateRequests[0].headers?.['Content-Type']).toBe('application/json');
  });

  it('should use path /Shop when no service level and /Rate when service level set (API path params)', async () => {
    stubSuccessfulRateCall();

    await upsCarrier.getRates(validRateRequest);
    const shopRequests = mockHttp.getRequestsTo('rating');
    expect(shopRequests[0].url).toContain('/Shop');

    mockHttp.reset();
    stubSuccessfulRateCall(singleRateResponse);
    await upsCarrier.getRates(groundOnlyRateRequest);
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests[0].url).toContain('/Rate');
  });

  it('should use API version v2409 in rating URL', async () => {
    stubSuccessfulRateCall();
    await upsCarrier.getRates(validRateRequest);
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests[0].url).toContain('/v2409/');
  });
});

// ═══════════════════════════════════════════
// TRANSIT TIME: PATH OPTIONS + QUERY PARAM
// ═══════════════════════════════════════════

describe('UPS Transit time (Shoptimeintransit / Ratetimeintransit + additionalinfo)', () => {
  it('should use Shoptimeintransit path and additionalinfo=timeintransit when includeTransitTime true, no service level', async () => {
    stubSuccessfulRateCall();
    await upsCarrier.getRates(shopWithTransitRequest);
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests[0].url).toContain('/Shoptimeintransit');
    expect(rateRequests[0].url).toContain('additionalinfo=timeintransit');
  });

  it('should use Ratetimeintransit path and additionalinfo=timeintransit when includeTransitTime true and service level set', async () => {
    stubSuccessfulRateCall(singleRateResponse);
    await upsCarrier.getRates(rateWithTransitRequest);
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests[0].url).toContain('/Ratetimeintransit');
    expect(rateRequests[0].url).toContain('additionalinfo=timeintransit');
  });

  it('should not add query param when includeTransitTime is false or omitted', async () => {
    stubSuccessfulRateCall();
    await upsCarrier.getRates(validRateRequest);
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests[0].url).not.toContain('additionalinfo');
    expect(rateRequests[0].url).toContain('/Shop');
  });

  it('should return quotes successfully when using transit path and query', async () => {
    stubSuccessfulRateCall();
    const quotes = await upsCarrier.getRates(shopWithTransitRequest);
    expect(quotes.length).toBeGreaterThan(0);
  });
});

// ═══════════════════════════════════════════
// 2. RESPONSE PARSING
// ═══════════════════════════════════════════

describe('UPS Response Parsing', () => {
  it('should normalize a multi-service rate shop response', async () => {
    stubSuccessfulRateCall();

    const quotes = await upsCarrier.getRates(validRateRequest);

    // 3 services in the fixture
    expect(quotes).toHaveLength(3);

    // Should be sorted by cost ascending
    expect(quotes[0].totalCost.amount).toBeLessThanOrEqual(quotes[1].totalCost.amount);
    expect(quotes[1].totalCost.amount).toBeLessThanOrEqual(quotes[2].totalCost.amount);
  });

  it('should correctly parse UPS Ground quote with negotiated rates', async () => {
    stubSuccessfulRateCall();

    const quotes = await upsCarrier.getRates(validRateRequest);
    const ground = quotes.find((q) => q.serviceLevel === 'GROUND');

    expect(ground).toBeDefined();
    expect(ground!.carrier).toBe('UPS');
    expect(ground!.serviceName).toBe('UPS Ground');
    expect(ground!.isNegotiatedRate).toBe(true);

    // Negotiated rate should be used for totalCost
    expect(ground!.totalCost.amount).toBe(13.75);
    expect(ground!.totalCost.currency).toBe('USD');

    // Base charge
    expect(ground!.baseCharge.amount).toBe(12.5);
    expect(ground!.baseCharge.currency).toBe('USD');

    // Surcharges
    expect(ground!.surcharges).toHaveLength(2);
    expect(ground!.surcharges[0].amount.amount).toBe(2.49);

    // Transit days
    expect(ground!.estimatedTransitDays).toBe(5);
  });

  it('should parse 2nd Day Air quote without negotiated rates', async () => {
    stubSuccessfulRateCall();

    const quotes = await upsCarrier.getRates(validRateRequest);
    const secondDay = quotes.find((q) => q.serviceLevel === 'SECOND_DAY_AIR');

    expect(secondDay).toBeDefined();
    expect(secondDay!.isNegotiatedRate).toBe(false);
    expect(secondDay!.totalCost.amount).toBe(28.5);
    expect(secondDay!.estimatedTransitDays).toBe(2);
    expect(secondDay!.guaranteedDelivery).toBe('end of day');
  });

  it('should parse Next Day Air quote with delivery time', async () => {
    stubSuccessfulRateCall();

    const quotes = await upsCarrier.getRates(validRateRequest);
    const nextDay = quotes.find((q) => q.serviceLevel === 'NEXT_DAY_AIR');

    expect(nextDay).toBeDefined();
    expect(nextDay!.totalCost.amount).toBe(45.99);
    expect(nextDay!.estimatedTransitDays).toBe(1);
    expect(nextDay!.guaranteedDelivery).toBe('10:30 A.M.');
  });

  it('should handle single-rate response (non-array RatedShipment)', async () => {
    stubSuccessfulRateCall(singleRateResponse);

    const quotes = await upsCarrier.getRates(validRateRequest);

    expect(quotes).toHaveLength(1);
    expect(quotes[0].serviceLevel).toBe('GROUND');
    expect(quotes[0].totalCost.amount).toBe(11.5);
  });

  it('should parse warnings from RatedShipmentAlert', async () => {
    stubSuccessfulRateCall();

    const quotes = await upsCarrier.getRates(validRateRequest);
    const ground = quotes.find((q) => q.serviceLevel === 'GROUND');

    expect(ground!.warnings).toHaveLength(1);
    expect(ground!.warnings[0]).toContain('110971');
    expect(ground!.warnings[0]).toContain('invoice may vary');
  });

  it('should set carrier to UPS on all quotes', async () => {
    stubSuccessfulRateCall();

    const quotes = await upsCarrier.getRates(validRateRequest);
    quotes.forEach((q) => {
      expect(q.carrier).toBe('UPS');
    });
  });
});

// ═══════════════════════════════════════════
// 3. TOKEN LIFECYCLE
// ═══════════════════════════════════════════

describe('UPS OAuth2 Token Lifecycle', () => {
  it('should acquire a token on first request', async () => {
    stubSuccessfulRateCall();

    await upsCarrier.getRates(validRateRequest);

    const authRequests = mockHttp.getRequestsTo('oauth/token');
    expect(authRequests).toHaveLength(1);
  });

  it('should reuse cached token for subsequent requests', async () => {
    stubSuccessfulRateCall();

    await upsCarrier.getRates(validRateRequest);
    await upsCarrier.getRates(validRateRequest);
    await upsCarrier.getRates(validRateRequest);

    // Token should be acquired only once
    const authRequests = mockHttp.getRequestsTo('oauth/token');
    expect(authRequests).toHaveLength(1);

    // But rate API should be called 3 times
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests).toHaveLength(3);
  });

  it('should refresh token when expired', async () => {
    let tokenCallCount = 0;

    mockHttp
      .onUrl('oauth/token', () => {
        tokenCallCount++;
        // First call: short-lived token; second call: fresh token
        if (tokenCallCount === 1) {
          return { status: 200, data: shortLivedTokenResponse };
        }
        return { status: 200, data: refreshedTokenResponse };
      })
      .onUrlRespond('rating', 200, rateShopResponse);

    // First call — acquires short-lived token
    await upsCarrier.getRates(validRateRequest);
    expect(tokenCallCount).toBe(1);

    // Wait for the short-lived token to expire (1 second TTL + buffer)
    // The token has 1s TTL and 60s buffer, so it's already expired
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Second call — token should be expired, triggers refresh
    await upsCarrier.getRates(validRateRequest);
    expect(tokenCallCount).toBe(2);

    // Verify the refreshed token was used
    const rateRequests = mockHttp.getRequestsTo('rating');
    expect(rateRequests[1].headers?.Authorization).toBe(
      `Bearer ${refreshedTokenResponse.access_token}`
    );
  });

  it('should encode credentials as Base64 in auth request', async () => {
    stubSuccessfulRateCall();

    await upsCarrier.getRates(validRateRequest);

    const authReq = mockHttp.getRequestsTo('oauth/token')[0];
    const expectedBase64 = Buffer.from(
      `${testUPSConfig.clientId}:${testUPSConfig.clientSecret}`
    ).toString('base64');

    expect(authReq.headers?.Authorization).toBe(`Basic ${expectedBase64}`);
  });

  it('should clear token and throw on 401 from rate API', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 401, { error: 'Unauthorized' });

    await expect(upsCarrier.getRates(validRateRequest)).rejects.toThrow(CarrierError);

    try {
      await upsCarrier.getRates(validRateRequest);
    } catch (err) {
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.AUTH);
    }
  });

  it('should send grant_type=client_credentials in auth body', async () => {
    stubSuccessfulRateCall();

    await upsCarrier.getRates(validRateRequest);

    const authReq = mockHttp.getRequestsTo('oauth/token')[0];
    expect(authReq.body).toBe('grant_type=client_credentials');
  });
});

// ═══════════════════════════════════════════
// 4. ERROR SCENARIOS
// ═══════════════════════════════════════════

describe('UPS Error Handling', () => {
  it('should throw AUTH error when token endpoint fails', async () => {
    mockHttp.onUrlRespond('oauth/token', 401, {
      error: 'invalid_client',
      error_description: 'Invalid client credentials',
    });

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.AUTH);
      expect(carrierErr.carrier).toBe('UPS');
      expect(carrierErr.retryable).toBe(false);
    }
  });

  it('should throw RATE_LIMIT error on 429', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 429, { error: 'Too many requests' }, {
        'retry-after': '30',
      });

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.RATE_LIMIT);
      expect(carrierErr.retryable).toBe(true);
      expect(carrierErr.retryAfterSeconds).toBe(30);
    }
  });

  it('should throw HTTP error on 500', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 500, { error: 'Internal Server Error' });

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.HTTP);
      expect(carrierErr.statusCode).toBe(500);
      expect(carrierErr.retryable).toBe(true); // 5xx is retryable
    }
  });

  it('should throw AUTH error on 403 Blocked Merchant', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 403, { error: 'Blocked Merchant' });

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.AUTH);
      expect(carrierErr.statusCode).toBe(403);
      expect(carrierErr.message).toContain('403');
      expect(carrierErr.retryable).toBe(false);
    }
  });

  it('should throw HTTP error on 400', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 400, {
        response: { errors: [{ code: '111210', message: 'Invalid request' }] },
      });

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.HTTP);
      expect(carrierErr.statusCode).toBe(400);
      expect(carrierErr.retryable).toBe(false); // 4xx not retryable
    }
  });

  it('should throw NETWORK error when HTTP client throws', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlNetworkError('rating', 'ECONNREFUSED');

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.NETWORK);
      expect(carrierErr.retryable).toBe(true);
    }
  });

  it('should throw TIMEOUT error when request times out', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlTimeout('rating', 30000);

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.TIMEOUT);
      expect(carrierErr.retryable).toBe(true);
    }
  });

  it('should serialize CarrierError to consistent JSON shape', () => {
    const error = new CarrierError({
      type: CarrierErrorType.HTTP,
      carrier: 'UPS',
      message: 'Test error',
      statusCode: 503,
      retryable: true,
    });

    const json = error.toJSON();
    expect(json).toEqual({
      name: 'CarrierError',
      type: 'HTTP',
      carrier: 'UPS',
      message: 'Test error',
      statusCode: 503,
      retryable: true,
      retryAfterSeconds: undefined,
      details: undefined,
    });
  });
});

// ═══════════════════════════════════════════
// 5. VALIDATION FAILURES
// ═══════════════════════════════════════════

describe('UPS Request Validation', () => {
  it('should reject empty packages array', async () => {
    const badRequest: RateRequest = {
      ...validRateRequest,
      packages: [],
    };

    try {
      await upsCarrier.getRates(badRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.VALIDATION);
      expect(carrierErr.message).toContain('At least one package');
    }
  });

  it('should reject negative package weight', async () => {
    const badRequest: RateRequest = {
      ...validRateRequest,
      packages: [
        {
          weight: { value: -5, unit: 'LBS' },
        },
      ],
    };

    try {
      await upsCarrier.getRates(badRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.VALIDATION);
      expect(carrierErr.message).toContain('positive');
    }
  });

  it('should reject missing origin city', async () => {
    const badRequest: RateRequest = {
      ...validRateRequest,
      origin: {
        ...originAddress,
        city: '',
      },
    };

    try {
      await upsCarrier.getRates(badRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.VALIDATION);
      expect(carrierErr.message).toContain('City');
    }
  });

  it('should reject invalid country code length', async () => {
    const badRequest: RateRequest = {
      ...validRateRequest,
      origin: {
        ...originAddress,
        countryCode: 'USA', // Should be 2 chars
      },
    };

    try {
      await upsCarrier.getRates(badRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.VALIDATION);
      expect(carrierErr.message).toContain('2 characters');
    }
  });

  it('should reject package weight over 150', async () => {
    const badRequest: RateRequest = {
      ...validRateRequest,
      packages: [
        {
          weight: { value: 200, unit: 'LBS' },
        },
      ],
    };

    try {
      await upsCarrier.getRates(badRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.VALIDATION);
    }
  });

  it('should pass validation for a correct request', async () => {
    stubSuccessfulRateCall();

    // Should NOT throw validation errors
    const quotes = await upsCarrier.getRates(validRateRequest);
    expect(quotes.length).toBeGreaterThan(0);
  });
});

// ═══════════════════════════════════════════
// 6. MALFORMED RESPONSE HANDLING
// ═══════════════════════════════════════════

describe('UPS Malformed Response Handling', () => {
  it('should throw MALFORMED_RESPONSE for response missing RatedShipment', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 200, malformedResponse);

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.MALFORMED_RESPONSE);
      expect(carrierErr.carrier).toBe('UPS');
    }
  });

  it('should throw MALFORMED_RESPONSE for completely invalid structure', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 200, { totally: 'wrong' });

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.MALFORMED_RESPONSE);
    }
  });

  it('should throw MALFORMED_RESPONSE for empty response body', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, tokenResponse)
      .onUrlRespond('rating', 200, {});

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.MALFORMED_RESPONSE);
    }
  });

  it('should throw AUTH error when token response missing access_token', async () => {
    mockHttp
      .onUrlRespond('oauth/token', 200, {
        token_type: 'Bearer',
        expires_in: 14399,
        // Missing access_token!
      });

    try {
      await upsCarrier.getRates(validRateRequest);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CarrierError);
      const carrierErr = err as CarrierError;
      expect(carrierErr.type).toBe(CarrierErrorType.AUTH);
    }
  });
});

// ═══════════════════════════════════════════
// 7. USE CASE INTEGRATION
// ═══════════════════════════════════════════

describe('GetRates Use Case Integration', () => {

  it('should return rate quotes through the full use case pipeline', async () => {
    stubSuccessfulRateCall();

    const registry = new DefaultCarrierRegistry();
    registry.register(upsCarrier);
    const useCase = new GetRatesUseCase(registry, logger);

    const result = await useCase.execute(validRateRequest);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.quotes.length).toBe(3);
      expect(result.value.errors).toHaveLength(0);
      expect(result.value.retrievedAt).toBeDefined();

      // Quotes sorted by cost
      const costs = result.value.quotes.map((q: any) => q.totalCost.amount);
      expect(costs).toEqual([...costs].sort((a: number, b: number) => a - b));
    }
  });

  it('should return error when no carriers are registered', async () => {
    const emptyRegistry = new DefaultCarrierRegistry();
    const useCase = new GetRatesUseCase(emptyRegistry, logger);

    const result = await useCase.execute(validRateRequest);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('No carriers available');
    }
  });

  it('should handle carrier failure with partial results', async () => {
    stubSuccessfulRateCall();

    // Create a failing "FedEx" stub
    const failingCarrier = {
      carrierId: 'FEDEX',
      carrierName: 'FedEx',
      getSupportedOperations: () => ['rate'] as CarrierOperation[],
      getRates: async () => {
        throw new CarrierError({
          type: CarrierErrorType.NETWORK,
          carrier: 'FEDEX',
          message: 'FedEx is down',
          retryable: true,
        });
      },
      healthCheck: async () => false,
    };

    const registry = new DefaultCarrierRegistry();
    registry.register(upsCarrier);
    registry.register(failingCarrier);
    const useCase = new GetRatesUseCase(registry, logger);

    const result = await useCase.execute(validRateRequest);

    // Should still succeed with UPS quotes
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.quotes.length).toBeGreaterThan(0);
      expect(result.value.quotes[0].carrier).toBe('UPS');

      // FedEx failure should be reported
      expect(result.value.errors).toHaveLength(1);
      expect(result.value.errors[0].carrier).toBe('FEDEX');
      expect(result.value.errors[0].error).toContain('FedEx is down');
    }
  });

  it('should filter carriers when specific ones are requested', async () => {
    stubSuccessfulRateCall();

    const registry = new DefaultCarrierRegistry();
    registry.register(upsCarrier);
    const useCase = new GetRatesUseCase(registry, logger);

    const request: RateRequest = {
      ...validRateRequest,
      carriers: ['UPS'],
    };

    const result = await useCase.execute(request);

    expect(result.ok).toBe(true);
    if (result.ok) {
      result.value.quotes.forEach((q: any) => {
        expect(q.carrier).toBe('UPS');
      });
    }
  });
});

// ═══════════════════════════════════════════
// 8. CARRIER REGISTRY
// ═══════════════════════════════════════════

describe('Carrier Registry', () => {

  it('should register and retrieve carriers', () => {
    const registry = new DefaultCarrierRegistry();
    registry.register(upsCarrier);

    expect(registry.getCarrier('UPS')).toBe(upsCarrier);
    expect(registry.getCarrier('FEDEX')).toBeUndefined();
    expect(registry.getAllCarriers()).toHaveLength(1);
  });

  it('should throw on duplicate registration', () => {
    const registry = new DefaultCarrierRegistry();
    registry.register(upsCarrier);

    expect(() => registry.register(upsCarrier)).toThrow('already registered');
  });

  it('should filter carriers by supported operations', () => {
    const registry = new DefaultCarrierRegistry();
    registry.register(upsCarrier); // supports 'rate'

    expect(registry.getCarriersByOperation('rate')).toHaveLength(1);
    expect(registry.getCarriersByOperation('tracking')).toHaveLength(0);
  });
});
