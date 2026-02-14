/**
 * Default carrier registry implementation.
 *
 * Stores carrier providers in-memory and provides lookup by ID or capability.
 * New carriers are added by calling register() — no existing code needs modification.
 */

import {
  CarrierProvider,
  CarrierRegistry,
  CarrierOperation,
} from './carrier.interface';

export class DefaultCarrierRegistry implements CarrierRegistry {
  private readonly providers = new Map<string, CarrierProvider>();

  register(provider: CarrierProvider): void {
    if (this.providers.has(provider.carrierId)) {
      throw new Error(
        `Carrier "${provider.carrierId}" is already registered. ` +
        `Each carrier must have a unique carrierId.`
      );
    }
    this.providers.set(provider.carrierId, provider);
  }

  getCarrier(carrierId: string): CarrierProvider | undefined {
    return this.providers.get(carrierId);
  }

  getAllCarriers(): CarrierProvider[] {
    return Array.from(this.providers.values());
  }

  getCarriersByOperation(operation: CarrierOperation): CarrierProvider[] {
    return this.getAllCarriers().filter((carrier) =>
      carrier.getSupportedOperations().includes(operation)
    );
  }
}
