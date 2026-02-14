/**
 * Carrier Interface — the core abstraction for all shipping carrier integrations.
 *
 * Every carrier provider (UPS, FedEx, USPS, DHL, etc.) implements this interface.
 * The application layer depends ONLY on this interface, never on concrete carrier implementations.
 *
 * This follows the Dependency Inversion Principle: high-level modules (use cases)
 * do not depend on low-level modules (carrier implementations). Both depend on abstractions.
 */

import { RateRequest, RateQuote } from '../models/rate';

/**
 * Supported carrier operations.
 * Used to query carrier capabilities at runtime.
 */
export type CarrierOperation = 'rate' | 'label' | 'tracking' | 'void';

/**
 * Core carrier interface.
 * All carrier providers must implement this contract.
 */
export interface CarrierProvider {
  /** Unique carrier identifier (e.g., "UPS", "FEDEX", "USPS") */
  readonly carrierId: string;

  /** Human-readable carrier name */
  readonly carrierName: string;

  /**
   * Returns the list of operations this carrier supports.
   * Used by the application layer to skip carriers that don't support a requested operation.
   */
  getSupportedOperations(): CarrierOperation[];

  /**
   * Fetch rate quotes for the given request.
   * Returns normalized RateQuote[] — never carrier-specific response shapes.
   *
   * @throws CarrierError on failure
   */
  getRates(request: RateRequest): Promise<RateQuote[]>;

  /**
   * Health check — verifies the carrier integration is operational.
   * Implementations may ping the carrier API or validate credentials.
   */
  healthCheck(): Promise<boolean>;
}

/**
 * Carrier registry — manages available carrier providers.
 *
 * The application layer uses this to discover and invoke carriers
 * without knowing which concrete providers are registered.
 */
export interface CarrierRegistry {
  /**
   * Register a new carrier provider.
   * Throws if a provider with the same carrierId is already registered.
   */
  register(provider: CarrierProvider): void;

  /**
   * Get a specific carrier by ID.
   * Returns undefined if not found.
   */
  getCarrier(carrierId: string): CarrierProvider | undefined;

  /**
   * Get all registered carriers.
   */
  getAllCarriers(): CarrierProvider[];

  /**
   * Get carriers that support a specific operation.
   */
  getCarriersByOperation(operation: CarrierOperation): CarrierProvider[];
}
