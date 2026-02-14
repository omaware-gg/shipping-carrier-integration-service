/**
 * GetRates Use Case — the application layer entry point for rate shopping.
 *
 * This use case:
 * 1. Accepts a carrier-agnostic RateRequest
 * 2. Resolves which carriers to query (all or a specific subset)
 * 3. Calls each carrier's getRates() in parallel
 * 4. Aggregates results, handling partial failures gracefully
 * 5. Returns a unified RateResponse sorted by cost
 *
 * The use case depends ONLY on the CarrierRegistry interface —
 * it has no knowledge of UPS, FedEx, or any specific carrier.
 */

import { CarrierRegistry } from '../../domain/carriers/carrier.interface';
import { RateRequest, RateResponse, RateQuote } from '../../domain/models/rate';
import { CarrierError } from '../../domain/errors/carrier.error';
import { Result, ok, fail } from '../../shared/result';
import { Logger } from '../../shared/logger';

export class GetRatesUseCase {
  constructor(
    private readonly carrierRegistry: CarrierRegistry,
    private readonly logger: Logger
  ) {}

  /**
   * Execute the rate shopping use case.
   *
   * Returns a Result to let callers handle success/failure without try/catch.
   * Partial failures (one carrier fails, others succeed) still return quotes
   * from successful carriers along with error details.
   */
  async execute(request: RateRequest): Promise<Result<RateResponse, CarrierError>> {
    this.logger.info('GetRates use case executing', {
      origin: `${request.origin.city}, ${request.origin.stateCode}`,
      destination: `${request.destination.city}, ${request.destination.stateCode}`,
      packageCount: request.packages.length,
      requestedCarriers: request.carriers,
    });

    // Resolve carriers to query
    const carriers = this.resolveCarriers(request);

    if (carriers.length === 0) {
      return fail(
        new CarrierError({
          type: 'VALIDATION' as any,
          carrier: 'SYSTEM',
          message: 'No carriers available for rate shopping',
          retryable: false,
        })
      );
    }

    // Query all carriers in parallel
    const results = await Promise.allSettled(
      carriers.map(async (carrier) => {
        this.logger.debug(`Querying carrier: ${carrier.carrierId}`);
        return {
          carrierId: carrier.carrierId,
          quotes: await carrier.getRates(request),
        };
      })
    );

    // Aggregate results
    const allQuotes: RateQuote[] = [];
    const errors: { carrier: string; error: string }[] = [];

    for (const result of results) {
      if (result.status === 'fulfilled') {
        allQuotes.push(...result.value.quotes);
      } else {
        const reason = result.reason;
        const carrierError =
          reason instanceof CarrierError
            ? reason
            : new CarrierError({
                type: 'UNKNOWN' as any,
                carrier: 'UNKNOWN',
                message: reason?.message ?? 'Unknown error',
                retryable: false,
              });

        errors.push({
          carrier: carrierError.carrier,
          error: carrierError.message,
        });

        this.logger.error(`Carrier ${carrierError.carrier} failed`, {
          errorType: carrierError.type,
          message: carrierError.message,
        });
      }
    }

    // If ALL carriers failed, return failure
    if (allQuotes.length === 0 && errors.length > 0) {
      return fail(
        new CarrierError({
          type: 'UNKNOWN' as any,
          carrier: 'SYSTEM',
          message: `All carriers failed: ${errors.map((e) => `${e.carrier}: ${e.error}`).join('; ')}`,
          retryable: false,
        })
      );
    }

    // Sort quotes by total cost ascending
    allQuotes.sort((a, b) => a.totalCost.amount - b.totalCost.amount);

    const response: RateResponse = {
      quotes: allQuotes,
      retrievedAt: new Date().toISOString(),
      errors,
    };

    this.logger.info('GetRates use case completed', {
      totalQuotes: allQuotes.length,
      carrierErrors: errors.length,
    });

    return ok(response);
  }

  /**
   * Resolve which carriers to query based on the request.
   * If specific carriers are requested, filter to those. Otherwise, use all.
   */
  private resolveCarriers(request: RateRequest) {
    if (request.carriers && request.carriers.length > 0) {
      return request.carriers
        .map((id) => this.carrierRegistry.getCarrier(id))
        .filter(
          (c): c is NonNullable<typeof c> =>
            c !== undefined && c.getSupportedOperations().includes('rate')
        );
    }

    return this.carrierRegistry.getCarriersByOperation('rate');
  }
}
