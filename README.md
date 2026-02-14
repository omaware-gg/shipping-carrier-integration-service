# Shipping Carrier Integration Service

A service that wraps the **UPS Rating API** and is designed for multi-carrier extensibility (FedEx, USPS, DHL). It provides normalized rate shopping, OAuth2 token management, and a clean hexagonal architecture.

**Features:**
- **Rate shopping** — Origin, destination, packages; optional service level; normalized quotes (no carrier-specific shapes exposed).
- **UPS OAuth2** — Client credentials, in-memory token cache, automatic refresh on expiry, transparent to callers.
- **Extensible carriers** — `CarrierProvider` interface and registry; add carriers without changing existing code.
- **Transit time** — Optional `includeTransitTime` uses UPS path options (`Shoptimeintransit` / `Ratetimeintransit`) and query param `additionalinfo=timeintransit`.
- **Structured errors** — Network, HTTP, rate limit, auth, validation, malformed response, timeout; consistent `CarrierError` shape.
- **Validation** — TypeScript + Zod for addresses, packages, rate requests, and API responses.
- **Tests** — 52 integration tests with stubbed HTTP; no real API calls.

---

## Architecture

The project follows **Hexagonal Architecture** (Ports & Adapters) with clear layer separation:

```
┌─────────────────────────────────────────────────────┐
│                  Application Layer                  │
│            (Use Cases — GetRatesUseCase)            │
│  Depends only on domain interfaces, never on infra  │
├─────────────────────────────────────────────────────┤
│                    Domain Layer                     │
│   Models: Address, Package, RateQuote, RateRequest  │
│   Interfaces: CarrierProvider, CarrierRegistry      │
│   Errors: CarrierError (structured, typed)          │
├─────────────────────────────────────────────────────┤
│                Infrastructure Layer                 │
│   UPS: UPSCarrier, UPSMapper, UPSOAuthClient        │
│   HTTP: HttpClient abstraction + FetchHttpClient    │
│   Config: Environment-based configuration           │
├─────────────────────────────────────────────────────┤
│                   Shared Layer                      │
│   Logger, Result<T, E> type                         │
└─────────────────────────────────────────────────────┘
```

### Layer Rules

| Layer         | Can depend on     | Cannot depend on        |
|---------------|-------------------|-------------------------|
| Domain        | Nothing (pure)    | Application, Infrastructure |
| Application   | Domain            | Infrastructure          |
| Infrastructure| Domain, Shared   | Application             |
| Shared        | Nothing           | Any layer               |

---

## Project Structure

```
src/
  domain/
    models/
      address.ts           # Normalized shipping address
      package.ts           # Package weight, dimensions, type
      rate.ts              # RateRequest, RateQuote, RateResponse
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
    ups-rating.test.ts     # 52 integration tests
    fixtures/              # Stubbed UPS API responses
    helpers/               # MockHttpClient for test seam
```

---

## Design Decisions

### 1. Carrier Abstraction via Interface

Every carrier implements `CarrierProvider`. The application layer uses only this interface. Adding a new carrier (e.g. FedEx) means implementing the interface and registering it — no changes to existing code (Open/Closed Principle).

### 2. Domain Models Never Leak Carrier Shapes

UPS-specific structures stay in the infrastructure layer. Callers see `serviceLevel: 'GROUND'`, `totalCost: { amount, currency }`, and optional `estimatedTransitDays` / `guaranteedDelivery`.

### 3. Token Lifecycle is Transparent

`UPSOAuthClient` handles acquisition, caching, TTL, and refresh, with inflight-request deduplication. Carriers call `getAccessToken()` and receive a valid token without dealing with expiry.

### 4. HttpClient as Test Seam

The `HttpClient` interface is the testing boundary. Tests inject `MockHttpClient` to control responses, enabling full pipeline tests (validation → mapping → HTTP → parsing → normalization) without real network calls.

### 5. Zod for Runtime Validation

Zod validates at the boundary: rate request inputs before calling UPS, and UPS responses before mapping to domain models. TypeScript covers compile-time types.

### 6. Structured Error System

All carrier failures are `CarrierError` with `type`, `carrier`, `retryable`, optional `statusCode` / `retryAfterSeconds`, and `toJSON()`. Factory helpers (`networkError()`, `authError()`, etc.) keep the shape consistent.

### 7. Result Type in Use Cases

`GetRatesUseCase` returns `Result<RateResponse, CarrierError>`. Callers use `result.ok` and `result.value` or `result.error` instead of try/catch.

---

## Tradeoffs

| Decision                  | Benefit                    | Cost |
|---------------------------|----------------------------|------|
| In-memory token cache     | Simple, no extra deps      | Lost on restart; not shared across instances |
| Zod on every request      | Catches bad data early     | Small performance cost |
| `Result<T, E>` in use cases | Explicit error handling  | More boilerplate than try/catch |
| No built-in HTTP retry    | Simpler code               | Callers implement retry if needed |
| Fetch-based HTTP client   | No extra dependencies      | Fewer features than e.g. Axios |

---

## Future Improvements

- **FedEx / USPS / DHL** — Implement `CarrierProvider` for each.
- **Redis token cache** — Share tokens across instances.
- **HTTP retry** — Exponential backoff in the HTTP client.
- **Circuit breaker** — Limit impact when a carrier is down.
- **Rate caching** — Short TTL cache for identical requests.
- **Labels & tracking** — Extend `CarrierProvider` with `createLabel()`, `trackShipment()`.
- **OpenTelemetry** — Tracing across carrier calls.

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

Copy `.env.example` to `.env` and set:

- `UPS_CLIENT_ID` — UPS API client ID  
- `UPS_CLIENT_SECRET` — UPS API client secret  
- `UPS_ACCOUNT_NUMBER` — UPS shipper account number  

Optional: `UPS_BASE_URL`, `UPS_AUTH_URL`, `HTTP_TIMEOUT_MS`, `LOG_LEVEL`, etc.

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
  // Optional:
  serviceLevel: 'GROUND',           // single service only
  includeTransitTime: true,        // Shoptimeintransit/Ratetimeintransit + additionalinfo=timeintransit
  carriers: ['UPS'],              // limit to specific carriers
});

if (result.ok) {
  console.log('Quotes:', result.value.quotes);
  // Each quote: carrier, serviceLevel, serviceName, totalCost, baseCharge,
  // surcharges, estimatedTransitDays?, guaranteedDelivery?, isNegotiatedRate, warnings
} else {
  console.error('Failed:', result.error.message, result.error.type);
}
```

### Running Tests

```bash
npm test              # Run all tests
npm run test:watch    # Watch mode
npm run test:coverage # Coverage report
```

### Type Checking

```bash
npm run typecheck
```

---

## Test Coverage

**52 integration tests** (stubbed HTTP, no real API calls):

| Category              | Count | What's verified |
|-----------------------|-------|-----------------|
| Request Mapping       | 9     | UPS payload, address/package mapping, Shop vs Rate path, v2409, auth headers |
| Response Parsing      | 7     | Multi-service normalization, negotiated rates, transit days, warnings |
| Token Lifecycle       | 6     | Acquire, cache reuse, expiry refresh, 401 handling |
| Error Handling        | 9     | 401, 403, 429, 4xx/5xx, network, timeout, error JSON shape |
| Validation            | 6     | Empty packages, invalid weight/address/country code |
| Malformed Response    | 4     | Missing/wrong structure, bad token response |
| Transit Time (path + query) | 4 | Shoptimeintransit, Ratetimeintransit, additionalinfo param |
| Use Case Integration  | 4     | Full pipeline, empty registry, partial failures, carrier filter |
| Carrier Registry      | 3     | Register/retrieve, duplicate rejection, operation filter |
