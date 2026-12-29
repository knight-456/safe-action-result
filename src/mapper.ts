import { DEFAULT_ERROR_CODE, DEFAULT_ERROR_MESSAGE, resolveStatusCode } from "./codes.js";
import { mapAppErrorLike } from "./errors.js";
import { mapPostgresError } from "./postgres.js";
import { mapPrismaError } from "./prisma.js";
import { err } from "./result.js";
import type { ActionFailure, ErrorMapperOptions } from "./types.js";
import { mapZodError } from "./zod.js";

/**
 * Convert any unknown thrown value into a safe, serializable ActionFailure.
 *
 * Resolution order:
 * 1. `options.customMapper` (if provided)
 * 2. Already-shaped `ActionFailure` (`{ ok: false, error: { code, message } }`)
 * 3. `ActionException` / duck-typed app errors (e.g., `TenantError`)
 * 4. `ZodError` (v3 or v4)
 * 5. Prisma errors (`P2002`, `P2025`, `P2003`, etc.)
 * 6. PostgreSQL / Drizzle SQLSTATE errors (`23505`, `23503`, `23502`, `42501`, etc.)
 * 7. Safe fallback (`INTERNAL_ERROR` with `defaultMessage`, unless `exposeUnknownErrors: true`)
 */
export function fromError(error: unknown, options?: ErrorMapperOptions): ActionFailure {
  const mapped = resolveMappedError(error, options);
  options?.onError?.(error, mapped);
  return mapped;
}

function isActionFailureLike(error: unknown): error is ActionFailure {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as Record<string, unknown>;
  if (candidate["ok"] !== false) return false;
  const inner = candidate["error"];
  if (typeof inner !== "object" || inner === null) return false;
  const innerObj = inner as Record<string, unknown>;
  return typeof innerObj["code"] === "string" && typeof innerObj["message"] === "string";
}

function resolveMappedError(error: unknown, options?: ErrorMapperOptions): ActionFailure {
  if (options?.customMapper) {
    const custom = options.customMapper(error);
    if (custom) return custom;
  }

  if (isActionFailureLike(error)) {
    return error;
  }

  const appMapped = mapAppErrorLike(error);
  if (appMapped) return appMapped;

  const zodMapped = mapZodError(error, options);
  if (zodMapped) return zodMapped;

  const prismaMapped = mapPrismaError(error, options);
  if (prismaMapped) return prismaMapped;

  const pgMapped = mapPostgresError(error, options);
  if (pgMapped) return pgMapped;

  const defaultCode = options?.defaultCode ?? DEFAULT_ERROR_CODE;
  const defaultMessage = options?.defaultMessage ?? DEFAULT_ERROR_MESSAGE;

  const message =
    options?.exposeUnknownErrors && error instanceof Error && error.message.length > 0
      ? error.message
      : defaultMessage;

  return err(defaultCode, message, undefined, {
    statusCode: resolveStatusCode(defaultCode),
  });
}

/**
 * Create a reusable error mapper pre-configured with your app's `fieldMap`,
 * `constraintMap`, `ignoreFields`, `customMapper`, and logging hook (`onError`).
 *
 * @example
 * export const mapAppError = createErrorMapper({
 *   fieldMap: { user_email: "email" },
 *   ignoreFields: ["tenant_id"],
 *   constraintMap: {
 *     users_email_key: { field: "email", message: "That email is already registered." },
 *   },
 *   onError: (raw, mapped) => {
 *     if (mapped.error.statusCode === 500) console.error(raw);
 *   },
 * });
 */
export function createErrorMapper(defaultOptions?: ErrorMapperOptions) {
  return (error: unknown, overrideOptions?: ErrorMapperOptions): ActionFailure => {
    const merged: ErrorMapperOptions = {
      ...defaultOptions,
      ...overrideOptions,
      fieldMap:
        defaultOptions?.fieldMap || overrideOptions?.fieldMap
          ? { ...defaultOptions?.fieldMap, ...overrideOptions?.fieldMap }
          : undefined,
      constraintMap:
        defaultOptions?.constraintMap || overrideOptions?.constraintMap
          ? { ...defaultOptions?.constraintMap, ...overrideOptions?.constraintMap }
          : undefined,
      ignoreFields: overrideOptions?.ignoreFields ?? defaultOptions?.ignoreFields,
    };
    return fromError(error, merged);
  };
}
