import type { ActionErrorCode, ConstraintOverride, FieldMappingOptions } from "./types.js";

export const DEFAULT_ERROR_CODE: ActionErrorCode = "INTERNAL_ERROR";
export const DEFAULT_ERROR_MESSAGE = "Something went wrong. Please try again.";

/**
 * Default HTTP status code suggestions for standard error codes.
 */
export const ERROR_STATUS_CODES: Readonly<Record<string, number>> = {
  VALIDATION_ERROR: 422,
  INVALID_INPUT: 400,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  ALREADY_EXISTS: 409,
  FOREIGN_KEY_ERROR: 400,
  CONCURRENCY_CONFLICT: 409,
  RATE_LIMITED: 429,
  TIMEOUT: 408,
  SERVICE_UNAVAILABLE: 503,
  DATABASE_ERROR: 500,
  INTERNAL_ERROR: 500,
};

/**
 * Resolve an HTTP status code from an error code or explicit override.
 */
export function resolveStatusCode(code: string, explicitStatus?: number): number {
  if (typeof explicitStatus === "number" && explicitStatus >= 100 && explicitStatus <= 599) {
    return explicitStatus;
  }
  return ERROR_STATUS_CODES[code] ?? 500;
}

/**
 * Normalize a raw field name using fieldMap and ignoreFields.
 */
export function mapFieldName(
  rawField: string,
  options?: Pick<FieldMappingOptions, "fieldMap" | "ignoreFields">
): string | null {
  if (options?.ignoreFields?.includes(rawField)) {
    return null;
  }
  return options?.fieldMap?.[rawField] ?? rawField;
}

/**
 * Normalize a constraintMap entry into a ConstraintOverride object.
 */
export function getConstraintOverride(
  keys: Array<string | undefined>,
  constraintMap?: Record<string, ConstraintOverride | string>
): ConstraintOverride | undefined {
  if (!constraintMap) return undefined;
  for (const key of keys) {
    if (!key) continue;
    const entry = constraintMap[key];
    if (typeof entry === "string") {
      return { message: entry };
    }
    if (entry) {
      return entry;
    }
  }
  return undefined;
}
