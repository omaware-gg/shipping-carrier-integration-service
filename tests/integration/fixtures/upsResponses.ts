/**
 * Stubbed UPS API responses for integration testing.
 *
 * Based on UPS Rating API documentation examples.
 * These fixtures let us test the full integration pipeline
 * (validation → mapping → HTTP → parsing → normalization)
 * without making real API calls.
 */

/** Successful OAuth2 token response */
export const tokenResponse = {
  access_token: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.test-token',
  token_type: 'Bearer',
  issued_at: '1704067200000',
  expires_in: 14399,
  status: 'approved',
  scope: 'public',
  issuer: 'ups.com',
  client_id: 'test-client-id',
};

/** Token response with very short TTL (for testing refresh) */
export const shortLivedTokenResponse = {
  ...tokenResponse,
  access_token: 'short-lived-token',
  expires_in: 1, // 1 second — will be expired almost immediately
};

/** Second token after refresh */
export const refreshedTokenResponse = {
  ...tokenResponse,
  access_token: 'refreshed-access-token-v2',
  expires_in: 14399,
};

/** Successful UPS Rate Shop response with multiple services */
export const rateShopResponse = {
  RateResponse: {
    Response: {
      ResponseStatus: {
        Code: '1',
        Description: 'Success',
      },
      Alert: [
        {
          Code: '110971',
          Description: 'Your invoice may vary from the displayed reference rates',
        },
      ],
    },
    RatedShipment: [
      {
        Service: {
          Code: '03',
          Description: '',
        },
        RatedShipmentAlert: [
          {
            Code: '110971',
            Description: 'Your invoice may vary from the displayed reference rates',
          },
        ],
        BillingWeight: {
          UnitOfMeasurement: {
            Code: 'LBS',
            Description: 'Pounds',
          },
          Weight: '10.0',
        },
        TransportationCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '15.99',
        },
        BaseServiceCharge: {
          CurrencyCode: 'USD',
          MonetaryValue: '12.50',
        },
        ServiceOptionsCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '0.00',
        },
        ItemizedCharges: [
          {
            Code: '376',
            CurrencyCode: 'USD',
            MonetaryValue: '2.49',
            SubType: 'Fuel Surcharge',
          },
          {
            Code: '100',
            CurrencyCode: 'USD',
            MonetaryValue: '1.00',
            SubType: 'Residential Surcharge',
          },
        ],
        TotalCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '15.99',
        },
        NegotiatedRateCharges: {
          TotalCharge: {
            CurrencyCode: 'USD',
            MonetaryValue: '13.75',
          },
        },
        GuaranteedDelivery: {
          BusinessDaysInTransit: '5',
        },
      },
      {
        Service: {
          Code: '02',
          Description: '',
        },
        RatedShipmentAlert: [
          {
            Code: '110971',
            Description: 'Your invoice may vary from the displayed reference rates',
          },
        ],
        BillingWeight: {
          UnitOfMeasurement: {
            Code: 'LBS',
            Description: 'Pounds',
          },
          Weight: '10.0',
        },
        TransportationCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '28.50',
        },
        BaseServiceCharge: {
          CurrencyCode: 'USD',
          MonetaryValue: '25.00',
        },
        ServiceOptionsCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '0.00',
        },
        TotalCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '28.50',
        },
        GuaranteedDelivery: {
          BusinessDaysInTransit: '2',
          DeliveryByTime: 'end of day',
        },
      },
      {
        Service: {
          Code: '01',
          Description: '',
        },
        BillingWeight: {
          UnitOfMeasurement: {
            Code: 'LBS',
            Description: 'Pounds',
          },
          Weight: '10.0',
        },
        TransportationCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '45.99',
        },
        TotalCharges: {
          CurrencyCode: 'USD',
          MonetaryValue: '45.99',
        },
        GuaranteedDelivery: {
          BusinessDaysInTransit: '1',
          DeliveryByTime: '10:30 A.M.',
        },
      },
    ],
  },
};

/** Single-rate response (when a specific service is requested) */
export const singleRateResponse = {
  RateResponse: {
    Response: {
      ResponseStatus: {
        Code: '1',
        Description: 'Success',
      },
    },
    RatedShipment: {
      Service: {
        Code: '03',
        Description: '',
      },
      BillingWeight: {
        UnitOfMeasurement: {
          Code: 'LBS',
          Description: 'Pounds',
        },
        Weight: '5.0',
      },
      TransportationCharges: {
        CurrencyCode: 'USD',
        MonetaryValue: '11.50',
      },
      TotalCharges: {
        CurrencyCode: 'USD',
        MonetaryValue: '11.50',
      },
    },
  },
};

/** UPS error response — invalid address */
export const upsErrorResponse = {
  response: {
    errors: [
      {
        code: '111210',
        message:
          'The requested service is unavailable between the selected locations.',
      },
    ],
  },
};

/** Malformed response — missing required fields */
export const malformedResponse = {
  RateResponse: {
    Response: {
      ResponseStatus: {
        Code: '1',
        Description: 'Success',
      },
    },
    // Missing RatedShipment entirely
  },
};

/** Completely invalid JSON */
export const invalidJsonString = '{ invalid json [[[ }}}';
