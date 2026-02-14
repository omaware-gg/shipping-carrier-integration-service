/**
 * UPS Request/Response Mappers.
 *
 * These mappers are the ONLY place where UPS-specific data formats exist.
 * They translate between domain models and UPS API shapes in both directions.
 *
 * The rest of the codebase NEVER sees UPS request/response structures —
 * this is the boundary where carrier-specific details are encapsulated.
 */

import { Address } from '../../../domain/models/address';
import { ShipmentPackage, PackagingType } from '../../../domain/models/package';
import { RateRequest, RateQuote, ServiceLevel, Money } from '../../../domain/models/rate';
import { UPSRatedShipment } from './upsSchemas';

// ─── Service Code Mappings ───

/**
 * Bidirectional mapping between domain ServiceLevel and UPS service codes.
 * UPS uses numeric string codes for service types.
 */
const SERVICE_LEVEL_TO_UPS_CODE: Record<ServiceLevel, string> = {
  NEXT_DAY_AIR: '01',
  SECOND_DAY_AIR: '02',
  GROUND: '03',
  EXPRESS: '07',
  EXPEDITED: '08',
  STANDARD: '11',
  THREE_DAY_SELECT: '12',
  NEXT_DAY_AIR_EARLY: '14',
  EXPRESS_PLUS: '54',
  SAVER: '65',
};

const UPS_CODE_TO_SERVICE_LEVEL: Record<string, ServiceLevel> = Object.fromEntries(
  Object.entries(SERVICE_LEVEL_TO_UPS_CODE).map(([level, code]) => [code, level as ServiceLevel])
);

const UPS_CODE_TO_SERVICE_NAME: Record<string, string> = {
  '01': 'UPS Next Day Air',
  '02': 'UPS 2nd Day Air',
  '03': 'UPS Ground',
  '07': 'UPS Worldwide Express',
  '08': 'UPS Worldwide Expedited',
  '11': 'UPS Standard',
  '12': 'UPS 3 Day Select',
  '14': 'UPS Next Day Air Early',
  '54': 'UPS Worldwide Express Plus',
  '65': 'UPS Worldwide Saver',
};

/**
 * Map domain packaging type to UPS packaging type code.
 */
const PACKAGING_TYPE_TO_UPS_CODE: Record<PackagingType, string> = {
  YOUR_PACKAGING: '02',
  CARRIER_SMALL_BOX: '21',
  CARRIER_MEDIUM_BOX: '22',
  CARRIER_LARGE_BOX: '24',
  CARRIER_PAK: '04',
  CARRIER_TUBE: '03',
  CARRIER_ENVELOPE: '01',
};

// ─── Request Mapper ───

export class UPSRequestMapper {
  /**
   * Map a domain RateRequest to UPS Rating API request body.
   * This is the complete UPS-specific request structure.
   */
  static toUPSRateRequest(
    request: RateRequest,
    accountNumber: string
  ): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      RateRequest: {
        Request: {
          // Path requestoption must match: Shop (all services) or Rate (single service). v2409 per API docs.
          RequestOption: request.serviceLevel ? 'Rate' : 'Shop',
          SubVersion: '2409',
          TransactionReference: {
            CustomerContext: `rate-${Date.now()}`,
          },
        },
        Shipment: {
          Shipper: {
            Name: request.origin.name,
            ShipperNumber: accountNumber,
            Address: this.mapAddress(request.origin),
          },
          ShipFrom: {
            Name: request.origin.name,
            Address: this.mapAddress(request.origin),
          },
          ShipTo: {
            Name: request.destination.name,
            Address: {
              ...this.mapAddress(request.destination),
              ...(request.destination.isResidential
                ? { ResidentialAddressIndicator: '' }
                : {}),
            },
          },
          ...(request.serviceLevel
            ? {
                Service: {
                  Code: SERVICE_LEVEL_TO_UPS_CODE[request.serviceLevel],
                  Description: UPS_CODE_TO_SERVICE_NAME[
                    SERVICE_LEVEL_TO_UPS_CODE[request.serviceLevel]
                  ],
                },
              }
            : {}),
          Package: request.packages.map((pkg) => this.mapPackage(pkg)),
          ShipmentRatingOptions: {
            NegotiatedRatesIndicator: '',
          },
        },
      },
    };

    return payload;
  }

  /**
   * Map a domain Address to UPS address structure.
   */
  private static mapAddress(
    address: Address
  ): Record<string, unknown> {
    const upsAddress: Record<string, unknown> = {
      AddressLine: address.street2
        ? [address.street1, address.street2]
        : [address.street1],
      City: address.city,
      StateProvinceCode: address.stateCode,
      PostalCode: address.postalCode,
      CountryCode: address.countryCode,
    };

    return upsAddress;
  }

  /**
   * Map a domain ShipmentPackage to UPS package structure.
   */
  private static mapPackage(
    pkg: ShipmentPackage
  ): Record<string, unknown> {
    const upsPackage: Record<string, unknown> = {
      PackagingType: {
        Code: PACKAGING_TYPE_TO_UPS_CODE[pkg.packagingType ?? 'YOUR_PACKAGING'],
        Description: 'Package',
      },
      PackageWeight: {
        UnitOfMeasurement: {
          Code: pkg.weight.unit,
          Description: pkg.weight.unit === 'LBS' ? 'Pounds' : 'Kilograms',
        },
        Weight: pkg.weight.value.toString(),
      },
    };

    if (pkg.dimensions) {
      upsPackage.Dimensions = {
        UnitOfMeasurement: {
          Code: pkg.dimensions.unit,
          Description: pkg.dimensions.unit === 'IN' ? 'Inches' : 'Centimeters',
        },
        Length: pkg.dimensions.length.toString(),
        Width: pkg.dimensions.width.toString(),
        Height: pkg.dimensions.height.toString(),
      };
    }

    if (pkg.declaredValue) {
      upsPackage.PackageServiceOptions = {
        DeclaredValue: {
          CurrencyCode: pkg.declaredValue.currency,
          MonetaryValue: pkg.declaredValue.amount.toString(),
        },
      };
    }

    return upsPackage;
  }
}

// ─── Response Mapper ───

export class UPSResponseMapper {
  /**
   * Map a UPS rated shipment to a domain RateQuote.
   * Normalizes all carrier-specific fields into our standard model.
   */
  static toRateQuote(rated: UPSRatedShipment): RateQuote {
    const serviceCode = rated.Service.Code;
    const serviceLevel = UPS_CODE_TO_SERVICE_LEVEL[serviceCode] ?? 'STANDARD';
    const serviceName =
      UPS_CODE_TO_SERVICE_NAME[serviceCode] ??
      rated.Service.Description ??
      `UPS Service ${serviceCode}`;

    // Prefer negotiated rates if available
    const hasNegotiatedRates = !!rated.NegotiatedRateCharges;
    const totalCost = hasNegotiatedRates
      ? this.parseMoney(rated.NegotiatedRateCharges!.TotalCharge)
      : this.parseMoney(rated.TotalCharges);

    const baseCharge = rated.BaseServiceCharge
      ? this.parseMoney(rated.BaseServiceCharge)
      : this.parseMoney(rated.TransportationCharges);

    // Parse surcharges
    const surcharges = this.parseSurcharges(rated.ItemizedCharges);

    // Parse transit days from multiple possible locations
    const estimatedTransitDays = this.parseTransitDays(rated);

    // Parse guaranteed delivery
    const guaranteedDelivery = rated.GuaranteedDelivery?.DeliveryByTime;

    // Parse warnings from alerts
    const warnings = this.parseWarnings(rated.RatedShipmentAlert);

    return {
      carrier: 'UPS',
      serviceLevel,
      serviceName,
      totalCost,
      baseCharge,
      surcharges,
      estimatedTransitDays,
      guaranteedDelivery,
      isNegotiatedRate: hasNegotiatedRates,
      warnings,
    };
  }

  private static parseMoney(charge: {
    CurrencyCode: string;
    MonetaryValue: string;
  }): Money {
    return {
      amount: parseFloat(charge.MonetaryValue),
      currency: charge.CurrencyCode,
    };
  }

  private static parseSurcharges(
    itemizedCharges?: UPSRatedShipment['ItemizedCharges']
  ): RateQuote['surcharges'] {
    if (!itemizedCharges) return [];

    const charges = Array.isArray(itemizedCharges)
      ? itemizedCharges
      : [itemizedCharges];

    return charges
      .filter((c) => c.MonetaryValue && c.CurrencyCode)
      .map((charge) => ({
        name: charge.Code,
        amount: {
          amount: parseFloat(charge.MonetaryValue!),
          currency: charge.CurrencyCode!,
        },
      }));
  }

  private static parseTransitDays(rated: UPSRatedShipment): number | undefined {
    // Check GuaranteedDelivery first
    const guaranteed = rated.GuaranteedDelivery?.BusinessDaysInTransit;
    if (guaranteed) return parseInt(guaranteed, 10);

    // Check TimeInTransit
    const transit =
      rated.TimeInTransit?.ServiceSummary?.EstimatedArrival?.BusinessDaysInTransit;
    if (transit) return parseInt(transit, 10);

    return undefined;
  }

  private static parseWarnings(
    alerts?: UPSRatedShipment['RatedShipmentAlert']
  ): string[] {
    if (!alerts) return [];
    return alerts.map((a) => `[${a.Code}] ${a.Description}`);
  }
}
