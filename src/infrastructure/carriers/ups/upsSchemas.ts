/**
 * UPS-specific Zod schemas for runtime validation.
 *
 * These schemas validate:
 * 1. Domain inputs before mapping to UPS format (request validation)
 * 2. UPS API responses before mapping to domain models (response validation)
 *
 * Zod provides both TypeScript types (inferred) and runtime validation,
 * catching malformed data at the boundary rather than deep in business logic.
 */

import { z } from 'zod';

// ─── Domain input validation schemas ───

export const addressSchema = z.object({
  name: z.string().min(1, 'Name is required').max(35),
  street1: z.string().min(1, 'Street address is required').max(35),
  street2: z.string().max(35).optional(),
  city: z.string().min(1, 'City is required').max(30),
  stateCode: z.string().min(2).max(5),
  postalCode: z.string().min(1, 'Postal code is required').max(10),
  countryCode: z.string().length(2, 'Country code must be 2 characters'),
  isResidential: z.boolean().optional(),
});

export const packageWeightSchema = z.object({
  value: z.number().positive('Weight must be positive').max(150),
  unit: z.enum(['LBS', 'KGS']),
});

export const packageDimensionsSchema = z.object({
  length: z.number().positive(),
  width: z.number().positive(),
  height: z.number().positive(),
  unit: z.enum(['IN', 'CM']),
});

export const shipmentPackageSchema = z.object({
  weight: packageWeightSchema,
  dimensions: packageDimensionsSchema.optional(),
  packagingType: z
    .enum([
      'YOUR_PACKAGING',
      'CARRIER_SMALL_BOX',
      'CARRIER_MEDIUM_BOX',
      'CARRIER_LARGE_BOX',
      'CARRIER_PAK',
      'CARRIER_TUBE',
      'CARRIER_ENVELOPE',
    ])
    .optional(),
  declaredValue: z
    .object({
      amount: z.number().positive(),
      currency: z.string().length(3),
    })
    .optional(),
});

export const rateRequestSchema = z.object({
  origin: addressSchema,
  destination: addressSchema,
  packages: z.array(shipmentPackageSchema).min(1, 'At least one package is required'),
  serviceLevel: z
    .enum([
      'GROUND',
      'EXPRESS',
      'EXPRESS_PLUS',
      'EXPEDITED',
      'STANDARD',
      'NEXT_DAY_AIR',
      'NEXT_DAY_AIR_EARLY',
      'SECOND_DAY_AIR',
      'THREE_DAY_SELECT',
      'SAVER',
    ])
    .optional(),
  includeTransitTime: z.boolean().optional(),
  carriers: z.array(z.string()).optional(),
});

// ─── UPS API response validation schemas ───

/**
 * Schema for a single rated shipment charge from UPS.
 */
const upsChargeSchema = z.object({
  CurrencyCode: z.string(),
  MonetaryValue: z.string(),
});

/**
 * Schema for a UPS surcharge/itemized charge.
 */
const upsItemizedChargeSchema = z.object({
  Code: z.string(),
  CurrencyCode: z.string().optional(),
  MonetaryValue: z.string().optional(),
  SubType: z.string().optional(),
});

/**
 * Schema for a single UPS rated shipment within the response.
 */
const upsRatedShipmentSchema = z.object({
  Service: z.object({
    Code: z.string(),
    Description: z.string().optional(),
  }),
  RatedShipmentAlert: z
    .array(
      z.object({
        Code: z.string(),
        Description: z.string(),
      })
    )
    .optional(),
  BillingWeight: z
    .object({
      UnitOfMeasurement: z.object({
        Code: z.string(),
        Description: z.string().optional(),
      }),
      Weight: z.string(),
    })
    .optional(),
  TransportationCharges: upsChargeSchema,
  BaseServiceCharge: upsChargeSchema.optional(),
  ServiceOptionsCharges: upsChargeSchema.optional(),
  ItemizedCharges: z
    .union([z.array(upsItemizedChargeSchema), upsItemizedChargeSchema])
    .optional(),
  TotalCharges: upsChargeSchema,
  NegotiatedRateCharges: z
    .object({
      TotalCharge: upsChargeSchema,
    })
    .optional(),
  GuaranteedDelivery: z
    .object({
      BusinessDaysInTransit: z.string().optional(),
      DeliveryByTime: z.string().optional(),
    })
    .optional(),
  TimeInTransit: z
    .object({
      ServiceSummary: z
        .object({
          EstimatedArrival: z
            .object({
              BusinessDaysInTransit: z.string().optional(),
            })
            .optional(),
        })
        .optional(),
    })
    .optional(),
});

/**
 * Top-level UPS Rate API response schema.
 */
export const upsRateResponseSchema = z.object({
  RateResponse: z.object({
    Response: z.object({
      ResponseStatus: z.object({
        Code: z.string(),
        Description: z.string(),
      }),
      Alert: z
        .union([
          z.array(
            z.object({
              Code: z.string(),
              Description: z.string(),
            })
          ),
          z.object({
            Code: z.string(),
            Description: z.string(),
          }),
        ])
        .optional(),
    }),
    RatedShipment: z.union([
      z.array(upsRatedShipmentSchema),
      upsRatedShipmentSchema,
    ]),
  }),
});

/** Inferred types from schemas */
export type ValidatedRateRequest = z.infer<typeof rateRequestSchema>;
export type UPSRateApiResponse = z.infer<typeof upsRateResponseSchema>;
export type UPSRatedShipment = z.infer<typeof upsRatedShipmentSchema>;
