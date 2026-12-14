/**
 * Public url of PlayHex, used to build absolute urls (OAuth issuer, links...).
 */
export const getBaseUrl = (): string => process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;
