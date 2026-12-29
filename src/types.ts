/**
 * Map of field paths (including dot-notation like "address.city") to error messages.
 */
export type FieldErrors<TField extends string = string> = Partial<Record<TField, string[]>>;

/**
 * Standard machine-readable error codes returned by safe-action-result.
 * Custom string codes are also supported everywhere.
 */
export type StandardErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_INPUT"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "ALREADY_EXISTS"
  | "FOREIGN_KEY_ERROR"
  | "RATE_LIMITED"
  | "BAD_REQUEST"
  | "TIMEOUT"
  | "CONCURRENCY_CONFLICT"
  | "SERVICE_UNAVAILABLE"
  | "DATABASE_ERROR"
  | "INTERNAL_ERROR";

/**
 * Widened string union that provides autocomplete for standard codes while allowing custom codes.
 */
export type ActionErrorCode = StandardErrorCode | (string & {});

/**
 * Fully JSON-serializable error payload safe for Next.js Server Actions and REST APIs.
 */
export interface ActionError<TField extends string = string> {
  /** Machine-readable error code (e.g., "VALIDATION_ERROR", "CONFLICT", "NOT_FOUND"). */
  code: ActionErrorCode;
  /** Human-readable message safe to display to end users. */
  message: string;
  /** Suggested HTTP status code (e.g., 400, 401, 403, 404, 409, 422, 500). */
  statusCode?: number;
  /** Field-level errors keyed by field path (e.g., { email: ["Already taken"] }). */
  fieldErrors?: FieldErrors<TField>;
  /** Raw upstream code from a database or provider (e.g., "23505", "P2002"). */
  sourceCode?: string;
  /** Optional serializable metadata. */
  details?: Record<string, unknown>;
}

/**
 * Success branch of an ActionResult.
 */
export interface ActionSuccess<T> {
  ok: true;
  data: T;
}

/**
 * Failure branch of an ActionResult.
 */
export interface ActionFailure<TField extends string = string> {
  ok: false;
  error: ActionError<TField>;
}

/**
 * Discriminated union representing either a successful value or a structured error.
 */
export type ActionResult<T, TField extends string = string> =
  | ActionSuccess<T>
  | ActionFailure<TField>;

/**
 * Optional override for a specific database constraint name or field name.
 */
export interface ConstraintOverride {
  /** Friendly user-facing message for this constraint. */
  message: string;
  /** Form field name to attach the error to. */
  field?: string;
  /** Override machine-readable error code. */
  code?: ActionErrorCode;
  /** Override suggested HTTP status code. */
  statusCode?: number;
}

/**
 * Shared options for database and validation error mappers.
 */
export interface FieldMappingOptions {
  /** Remap raw column/path names to UI form field names (e.g., { user_email: "email" }). */
  fieldMap?: Record<string, string>;
  /** Column/field names to omit from fieldErrors (e.g., ["tenant_id"]). */
  ignoreFields?: string[];
  /** Override messages/fields for specific DB constraint names or Prisma targets. */
  constraintMap?: Record<string, ConstraintOverride | string>;
}

/**
 * Options controlling how unknown/provider errors are normalized into ActionFailure.
 */
export interface ErrorMapperOptions extends FieldMappingOptions {
  /** Fallback machine-readable code for unmapped errors. Defaults to "INTERNAL_ERROR". */
  defaultCode?: ActionErrorCode;
  /** Fallback message for unmapped errors. Defaults to "Something went wrong. Please try again.". */
  defaultMessage?: string;
  /**
   * When true, exposes `error.message` for generic Error instances instead of hiding behind `defaultMessage`.
   * Keep false (default) in production to avoid leaking internal DB/stack details.
   */
  exposeUnknownErrors?: boolean;
  /** Custom mapper executed first. Return an ActionFailure to claim the error, or null/undefined to continue. */
  customMapper?: (error: unknown) => ActionFailure | null | undefined;
  /** Optional observer invoked whenever an error is mapped (useful for Sentry / structured logging). */
  onError?: (error: unknown, mapped: ActionFailure) => void;
}
