/**
 * Domain model: Package
 *
 * Represents a normalized shipping package with weight and dimensions.
 * All measurements use a consistent unit system.
 */

/** Weight unit of measure */
export type WeightUnit = 'LBS' | 'KGS';

/** Dimension unit of measure */
export type DimensionUnit = 'IN' | 'CM';

/**
 * Package weight with unit of measure.
 */
export interface PackageWeight {
  /** Numeric weight value */
  readonly value: number;

  /** Unit of measure */
  readonly unit: WeightUnit;
}

/**
 * Package physical dimensions with unit of measure.
 */
export interface PackageDimensions {
  /** Length (longest side) */
  readonly length: number;

  /** Width */
  readonly width: number;

  /** Height */
  readonly height: number;

  /** Unit of measure */
  readonly unit: DimensionUnit;
}

/**
 * Packaging type abstraction. Each carrier maps these to their own codes.
 */
export type PackagingType =
  | 'YOUR_PACKAGING'
  | 'CARRIER_SMALL_BOX'
  | 'CARRIER_MEDIUM_BOX'
  | 'CARRIER_LARGE_BOX'
  | 'CARRIER_PAK'
  | 'CARRIER_TUBE'
  | 'CARRIER_ENVELOPE';

/**
 * A single package to be shipped.
 */
export interface ShipmentPackage {
  /** Package weight */
  readonly weight: PackageWeight;

  /** Package dimensions (optional for some services) */
  readonly dimensions?: PackageDimensions;

  /** Packaging type — defaults to YOUR_PACKAGING */
  readonly packagingType?: PackagingType;

  /** Optional declared value for insurance */
  readonly declaredValue?: {
    readonly amount: number;
    readonly currency: string;
  };
}
