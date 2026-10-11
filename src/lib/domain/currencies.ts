export const SUPPORTED_CURRENCIES = ["AUD", "NZD", "USD", "GBP", "EUR", "CAD", "SGD"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];
