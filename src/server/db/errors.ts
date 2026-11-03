import "server-only";

export type StorageErrorCode = "not_configured" | "unavailable" | "conflict" | "forbidden";

/**
 * Explicit storage failure. Callers in APP_DATA_MODE=supabase must surface
 * these — never silently fall back to the demo adapter.
 */
export class StorageError extends Error {
  readonly code: StorageErrorCode;

  constructor(message: string, code: StorageErrorCode, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "StorageError";
    this.code = code;
  }
}

export function isStorageError(err: unknown): err is StorageError {
  return err instanceof StorageError;
}
