# Shipping Carrier Integration Service

A production-grade TypeScript service that wraps the UPS Rating API and is designed for multi-carrier extensibility (FedEx, USPS, DHL). Built with clean architecture, strong typing, token lifecycle management, and comprehensive integration tests.

---

## Architecture

The project follows **Hexagonal Architecture** (Ports & Adapters) with clear layer separation:

```
┌─────────────────────────────────────────────────────┐
│                  Application Layer                   │
│            (Use Cases — GetRatesUseCase)             │
│  Depends only on domain interfaces, never on infra  │
├─────────────────────────────────────────────────────┤
│                    Domain Layer                      │
│   Models: Address, Package, RateQuote, RateRequest   │
│   Interfaces: CarrierProvider, CarrierRegistry       │
│   Errors: CarrierError (structured, typed)           │
├─────────────────────────────────────────────────────┤
│                Infrastructure Layer                  │
│   UPS: UPSCarrier, UPSMapper, UPSOAuthClient         │
│   HTTP: HttpClient abstraction + FetchHttpClient     │
│   Config: Environment-based configuration            │
├─────────────────────────────────────────────────────┤
│                   Shared Layer                       │
│   Logger, Result<T, E> type                          │
└─────────────────────────────────────────────────────┘
```

### Layer Rules

| Layer | Can depend on | Cannot depend on |
|-------|--------------|-----------------|
| Domain | Nothing (pure) | Application, Infrastructure |
| Application | Domain | Infrastructure |
| Infrastructure | Domain, Shared | Application |
| Shared | Nothing | Any layer |

---

## Project Structure

```
src/
  domain/
    models/
      address.ts          # Normalized shipping address
      package.ts          # Package weight, dimensions, type
      rate.ts             # RateRequest, RateQuote, RateResponse
    carriers/
      carrier.interface.ts # CarrierProvider + CarrierRegistry interfaces
      carrier.registry.ts  # Default in-memory registry
    errors/
      carrier.error.ts     # Structured error types + factory helpers

  application/
    usecases/
      getRates.usecase.ts  # Rate shopping across carriers

  infrastructure/
    http/
      httpClient.ts        # HttpClient interface + Fetch implementation
    carriers/
      ups/
        upsCarrier.ts      # UPS CarrierProvider implementation
        upsMapper.ts       # Domain ↔ UPS format mappers
        upsAuth.ts         # OAuth2 client credentials + token caching
        upsSchemas.ts      # Zod schemas for request/response validation
    config/
      index.ts             # Central env-based configuration

  shared/
    logger.ts              # Structured logger interface
    result.ts              # Result<T, E> type (Ok | Fail)

  index.ts                 # Public API + factory function

tests/
  integration/
    ups-rating.test.ts     # 45 integration tests
    fixtures/              # Stubbed UPS API responses
    helpers/               # MockHttpClient for test seam
```

---

## Design Decisions

### 1. Carrier Abstraction via Interface

Every carrier implements `CarrierProvider`. The application layer calls carriers through this interface — it never imports `UPSCarrier` directly. Adding FedEx means implementing `CarrierProvider` and registering it; zero changes to existing code (Open/Closed Principle).

### 2. Domain Models Never Leak Carrier Shapes

The UPS API uses deeply nested objects with codes like `"03"` for Ground. The caller sees `serviceLevel: 'GROUND'` and `totalCost: { amount: 13.75, currency: 'USD' }`. All UPS-specific formats live exclusively in `upsMapper.ts` and `upsSchemas.ts`.

### 3. Token Lifecycle is Transparent

`UPSOAuthClient` handles acquisition, caching, TTL, and refresh. It prevents thundering-herd with inflight request deduplication. The carrier provider just calls `getAccessToken()` and always receives a valid token.

### 4. HttpClient as Test Seam

The `HttpClient` interface is the critical testing boundary. Tests inject `MockHttpClient` to control every HTTP response. This enables full pipeline testing — from Zod validation through mapping to response normalization — without network calls.

### 5. Zod for Runtime Validation

TypeScript types are compile-time only. Zod validates at runtime:
- **Inbound**: rate request inputs before sending to UPS
- **Outbound**: UPS API responses before mapping to domain models

This catches malformed data at the boundary instead of deep in business logic.

### 6. Structured Error System

All errors are `CarrierError` instances with:
- `type` enum for programmatic handling
- `carrier` identifier
- `retryable` flag
- `statusCode`, `retryAfterSeconds` when applicable
- `toJSON()` for consistent API responses

Factory helpers (`networkError()`, `authError()`, etc.) enforce consistency.

### 7. Result Type Over Exceptions

The use case returns `Result<RateResponse, CarrierError>` — callers destructure `{ ok, value }` or `{ ok, error }` without try/catch. This makes error handling explicit and visible.

---

## Tradeoffs

| Decision | Benefit | Cost |
|----------|---------|------|
| In-memory token cache | Simple, no external deps | Lost on restart, not shared across instances |
| Zod validation on every request | Catches bad data early | Slight performance overhead |
| `Result<T, E>` in use cases | Explicit error handling | Extra boilerplate vs try/catch |
| No HTTP retry logic built in | Simpler code | Callers must implement retry if needed |
| Fetch-based HTTP client | Zero dependencies | Less feature-rich than Axios |

---

## Future Improvements

- **FedEx/USPS/DHL providers**: Implement `CarrierProvider` for each carrier
- **Redis token cache**: Share tokens across service instances
- **HTTP retry with exponential backoff**: Built into the HTTP client
- **Circuit breaker**: Prevent cascading failures when a carrier is down
- **Rate caching**: Cache quotes for identical requests with short TTL
- **Label generation**: Extend `CarrierProvider` with `createLabel()` method
- **Tracking**: Extend with `trackShipment()` method
- **Webhook support**: Real-time tracking updates
- **OpenTelemetry**: Distributed tracing across carrier calls
- **Rate limiting**: Client-side rate limiting per carrier

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm

### Installation

```bash
npm install
```

### Configuration

Copy `.env.example` and fill in your UPS credentials:

```bash
cp .env.example .env
```

Required variables:
- `UPS_CLIENT_ID` — UPS API client ID
- `UPS_CLIENT_SECRET` — UPS API client secret
- `UPS_ACCOUNT_NUMBER` — UPS shipper account number

### Usage

```typescript
import { createShippingService } from './src';

const service = createShippingService();

const result = await service.getRates({
  origin: {
    name: 'Warehouse',
    street1: '123 Main St',
    city: 'New York',
    stateCode: 'NY',
    postalCode: '10001',
    countryCode: 'US',
  },
  destination: {
    name: 'Customer',
    street1: '456 Oak Ave',
    city: 'Los Angeles',
    stateCode: 'CA',
    postalCode: '90001',
    countryCode: 'US',
  },
  packages: [
    {
      weight: { value: 10, unit: 'LBS' },
      dimensions: { length: 12, width: 8, height: 6, unit: 'IN' },
    },
  ],
});

if (result.ok) {
  console.log('Quotes:', result.value.quotes);
} else {
  console.error('Failed:', result.error.message);
}
```

### Running Tests

```bash
# Run all tests
npm test

# Run in watch mode
npm run test:watch

# Run with coverage
npm run test:coverage
```

### Type Checking

```bash
npm run typecheck
```

---

## Test Coverage

**45 integration tests** covering:

| Category | Tests | What's verified |
|----------|-------|----------------|
| Request Mapping | 8 | UPS payload structure, address mapping, package mapping, multi-package |
| Response Parsing | 7 | Multi-service normalization, negotiated rates, transit days, warnings |
| Token Lifecycle | 6 | Acquire, cache reuse, expiry refresh, credential encoding, 401 handling |
| Error Handling | 8 | Auth failure, rate limit, HTTP 4xx/5xx, network error, timeout, JSON serialization |
| Validation | 6 | Empty packages, negative weight, missing fields, invalid country code |
| Malformed Response | 4 | Missing fields, wrong structure, empty body, bad token response |
| Use Case Integration | 4 | Full pipeline, empty registry, partial failures, carrier filtering |
| Carrier Registry | 3 | Register/retrieve, duplicate rejection, operation filtering |

All tests use stubbed HTTP — zero real API calls.
