/**
 * Shared test data — reusable domain models for all tests.
 */

import { Address } from '../../../src/domain/models/address';
import { ShipmentPackage } from '../../../src/domain/models/package';
import { RateRequest } from '../../../src/domain/models/rate';

export const originAddress: Address = {
  name: 'Test Shipper Inc.',
  street1: '123 Main Street',
  street2: 'Suite 100',
  city: 'New York',
  stateCode: 'NY',
  postalCode: '10001',
  countryCode: 'US',
};

export const destinationAddress: Address = {
  name: 'John Doe',
  street1: '456 Oak Avenue',
  city: 'Los Angeles',
  stateCode: 'CA',
  postalCode: '90001',
  countryCode: 'US',
  isResidential: true,
};

export const standardPackage: ShipmentPackage = {
  weight: {
    value: 10,
    unit: 'LBS',
  },
  dimensions: {
    length: 12,
    width: 8,
    height: 6,
    unit: 'IN',
  },
  packagingType: 'YOUR_PACKAGING',
};

export const smallPackage: ShipmentPackage = {
  weight: {
    value: 2,
    unit: 'LBS',
  },
  dimensions: {
    length: 6,
    width: 4,
    height: 3,
    unit: 'IN',
  },
};

export const validRateRequest: RateRequest = {
  origin: originAddress,
  destination: destinationAddress,
  packages: [standardPackage],
};

export const groundOnlyRateRequest: RateRequest = {
  ...validRateRequest,
  serviceLevel: 'GROUND',
};

/** Rate request with includeTransitTime for Shoptimeintransit path + query param */
export const shopWithTransitRequest: RateRequest = {
  ...validRateRequest,
  includeTransitTime: true,
};

/** Rate request for single service with transit (Ratetimeintransit path + query param) */
export const rateWithTransitRequest: RateRequest = {
  ...validRateRequest,
  serviceLevel: 'GROUND',
  includeTransitTime: true,
};

export const multiPackageRateRequest: RateRequest = {
  origin: originAddress,
  destination: destinationAddress,
  packages: [standardPackage, smallPackage],
};

/**
 * Test UPS configuration — no real credentials.
 */
export const testUPSConfig = {
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  baseUrl: 'https://onlinetools.ups.com',
  authUrl: 'https://onlinetools.ups.com/security/v1/oauth/token',
  accountNumber: '123456',
};
