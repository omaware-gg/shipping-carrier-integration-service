/**
 * Shipping Carrier Integration Service — Public API
 *
 * This is the main entry point. It wires up infrastructure (config, HTTP, carriers)
 * and exposes the application-layer use cases.
 *
 * Usage:
 *   import { createShippingService } from './index';
 *   const service = createShippingService();
 *   const result = await service.getRates({ origin, destination, packages });
 */

// Domain exports
export { Address } from './domain/models/address';
export {
  ShipmentPackage,
  PackageWeight,
  PackageDimensions,
  WeightUnit,
  DimensionUnit,
  PackagingType,
} from './domain/models/package';
export {
  RateRequest,
  RateQuote,
  RateResponse,
  ServiceLevel,
  Money,
} from './domain/models/rate';
export {
  CarrierProvider,
  CarrierRegistry,
  CarrierOperation,
} from './domain/carriers/carrier.interface';
export { DefaultCarrierRegistry } from './domain/carriers/carrier.registry';
export {
  CarrierError,
  CarrierErrorType,
} from './domain/errors/carrier.error';

// Application exports
export { GetRatesUseCase } from './application/usecases/getRates.usecase';

// Infrastructure exports (for advanced usage / wiring)
export { UPSCarrier } from './infrastructure/carriers/ups/upsCarrier';
export { loadConfig, AppConfig } from './infrastructure/config';
export { HttpClient } from './infrastructure/http/httpClient';

// Shared exports
export { Result, ok, fail } from './shared/result';
export { Logger, ConsoleLogger, NoopLogger } from './shared/logger';

// ─── Convenience factory ───

import { loadConfig } from './infrastructure/config';
import { FetchHttpClient } from './infrastructure/http/httpClient';
import { UPSCarrier } from './infrastructure/carriers/ups/upsCarrier';
import { DefaultCarrierRegistry } from './domain/carriers/carrier.registry';
import { GetRatesUseCase } from './application/usecases/getRates.usecase';
import { ConsoleLogger, LogLevel } from './shared/logger';

/**
 * Create a fully wired shipping service.
 * Reads configuration from environment variables and registers all carriers.
 */
export function createShippingService() {
  const config = loadConfig();
  const logger = new ConsoleLogger(config.logLevel as LogLevel);
  const httpClient = new FetchHttpClient(logger);

  // Register carriers
  const registry = new DefaultCarrierRegistry();
  registry.register(new UPSCarrier(httpClient, config.ups, logger));

  // Create use cases
  const getRates = new GetRatesUseCase(registry, logger);

  return {
    getRates: getRates.execute.bind(getRates),
    registry,
    logger,
  };
}
