/**
 * Domain model: Address
 *
 * Represents a normalized shipping address used across all carrier integrations.
 * Carrier-specific address formats are mapped to/from this model in the infrastructure layer.
 */
export interface Address {
  /** Full name of the person or company */
  readonly name: string;

  /** Street address line 1 */
  readonly street1: string;

  /** Street address line 2 (apt, suite, etc.) */
  readonly street2?: string;

  /** City name */
  readonly city: string;

  /** State or province code (e.g., "NY", "CA") */
  readonly stateCode: string;

  /** Postal/ZIP code */
  readonly postalCode: string;

  /** ISO 3166-1 alpha-2 country code (e.g., "US", "CA") */
  readonly countryCode: string;

  /** Whether this is a residential address */
  readonly isResidential?: boolean;
}
