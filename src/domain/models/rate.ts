/**
 * Domain model: Rate
 *
 * Represents normalized rate shopping request and response models.
 * These models are carrier-agnostic — the caller never sees carrier-specific formats.
 */

import { Address } from './address';
import { ShipmentPackage } from './package';

/**
 * Normalized service level abstraction.
 * Carriers map their specific service codes to/from these.
 */
export type ServiceLevel =
  | 'GROUND'
  | 'EXPRESS'
  | 'EXPRESS_PLUS'
  | 'EXPEDITED'
  | 'STANDARD'
  | 'NEXT_DAY_AIR'
  | 'NEXT_DAY_AIR_EARLY'
  | 'SECOND_DAY_AIR'
  | 'THREE_DAY_SELECT'
  | 'SAVER';

/**
 * Rate request — the input for a rate shopping operation.
 */
export interface RateRequest {
  /** Origin/ship-from address */
  readonly origin: Address;

  /** Destination/ship-to address */
  readonly destination: Address;

  /** One or more packages */
  readonly packages: ReadonlyArray<ShipmentPackage>;

  /** Optional: request specific service level only */
  readonly serviceLevel?: ServiceLevel;

  /** Optional: request transit time in response (carrier-dependent; UPS uses Shoptimeintransit/Ratetimeintransit + additionalinfo) */
  readonly includeTransitTime?: boolean;

  /** Optional: which carriers to query (defaults to all registered) */
  readonly carriers?: ReadonlyArray<string>;
}

/**
 * A monetary amount with currency code.
 */
export interface Money {
  readonly amount: number;
  readonly currency: string;
}

/**
 * A single rate quote returned by a carrier.
 */
export interface RateQuote {
  /** Carrier identifier (e.g., "UPS", "FEDEX") */
  readonly carrier: string;

  /** Normalized service level */
  readonly serviceLevel: ServiceLevel;

  /** Carrier-specific service name for display */
  readonly serviceName: string;

  /** Total shipment cost */
  readonly totalCost: Money;

  /** Base transportation charge */
  readonly baseCharge: Money;

  /** Surcharges and accessorial fees */
  readonly surcharges: ReadonlyArray<{
    readonly name: string;
    readonly amount: Money;
  }>;

  /** Estimated transit days (if provided by carrier) */
  readonly estimatedTransitDays?: number;

  /** Guaranteed delivery date/time (if applicable) */
  readonly guaranteedDelivery?: string;

  /** Whether negotiated/account rates were used */
  readonly isNegotiatedRate: boolean;

  /** Carrier-specific warnings or notes */
  readonly warnings: ReadonlyArray<string>;
}

/**
 * The full result of a rate shopping request.
 */
export interface RateResponse {
  /** All rate quotes across carriers, sorted by total cost ascending */
  readonly quotes: ReadonlyArray<RateQuote>;

  /** Timestamp of when the rates were retrieved */
  readonly retrievedAt: string;

  /** Any carriers that failed (partial results scenario) */
  readonly errors: ReadonlyArray<{
    readonly carrier: string;
    readonly error: string;
  }>;
}
