import { resolveStatusCode } from "./codes.js";
import type {
  ActionError,
  ActionErrorCode,
  ActionFailure,
  ActionResult,
  ActionSuccess,
  FieldErrors,
} from "./types.js";

/**
 * Create a successful ActionResult.
 */
export function ok<T>(data: T): ActionSuccess<T> {
  return { ok: true, data };
}

/**
 * Create a failed ActionResult with a clean, serializable error envelope.
 *
 * @example
 * err("CONFLICT", "Email is already registered", { email: ["Already in use"] })
 * err("NOT_FOUND", "Workspace not found")
 */
export function err<TField extends string = string>(
  code: ActionErrorCode,
  message: string,
  fieldErrors?: FieldErrors<TField>,
  options?: Omit<ActionError<TField>, "code" | "message" | "fieldErrors">
): ActionFailure<TField> {
  const error: ActionError<TField> = {
    code,
    message,
    statusCode: options?.statusCode ?? resolveStatusCode(code),
  };

  if (fieldErrors && Object.keys(fieldErrors).length > 0) {
    error.fieldErrors = fieldErrors;
  }
  if (options?.sourceCode !== undefined) {
    error.sourceCode = options.sourceCode;
  }
  if (options?.details !== undefined) {
    error.details = options.details;
  }

  return { ok: false, error };
}

/**
 * Create a failed ActionResult directly from an ActionError object.
 */
export function errFrom<TField extends string = string>(
  error: ActionError<TField>
): ActionFailure<TField> {
  return err(error.code, error.message, error.fieldErrors, {
    statusCode: error.statusCode,
    sourceCode: error.sourceCode,
    details: error.details,
  });
}

/**
 * Type guard checking if a result succeeded.
 */
export function isOk<T, TField extends string = string>(
  result: ActionResult<T, TField>
): result is ActionSuccess<T> {
  return result.ok === true;
}

/**
 * Type guard checking if a result failed.
 */
export function isErr<T, TField extends string = string>(
  result: ActionResult<T, TField>
): result is ActionFailure<TField> {
  return result.ok === false;
}

/**
 * Extract data from a successful result, or throw an Error if it failed.
 */
export function unwrap<T, TField extends string = string>(
  result: ActionResult<T, TField>
): T {
  if (result.ok) return result.data;
  const error = new Error(result.error.message) as Error & {
    code: ActionErrorCode;
    statusCode?: number;
    fieldErrors?: FieldErrors<TField>;
  };
  error.name = "ActionResultError";
  error.code = result.error.code;
  error.statusCode = result.error.statusCode;
  error.fieldErrors = result.error.fieldErrors;
  throw error;
}

/**
 * Extract data from a successful result, or return a fallback value on failure.
 */
export function unwrapOr<T, TFallback, TField extends string = string>(
  result: ActionResult<T, TField>,
  fallback: TFallback
): T | TFallback {
  return result.ok ? result.data : fallback;
}

/**
 * Transform the data of a successful result while preserving failures unchanged.
 */
export function map<T, U, TField extends string = string>(
  result: ActionResult<T, TField>,
  fn: (data: T) => U
): ActionResult<U, TField> {
  return result.ok ? ok(fn(result.data)) : result;
}

/**
 * Transform the error of a failed result while preserving successes unchanged.
 */
export function mapError<T, TField extends string = string, TOutField extends string = TField>(
  result: ActionResult<T, TField>,
  fn: (error: ActionError<TField>) => ActionError<TOutField>
): ActionResult<T, TOutField> {
  return result.ok ? result : errFrom(fn(result.error));
}

/**
 * Chain another ActionResult-returning operation onto a successful result.
 */
export function flatMap<T, U, TField extends string = string, TNextField extends string = TField>(
  result: ActionResult<T, TField>,
  fn: (data: T) => ActionResult<U, TNextField>
): ActionResult<U, TField | TNextField> {
  return result.ok
    ? (fn(result.data) as ActionResult<U, TField | TNextField>)
    : (result as ActionFailure<TField | TNextField>);
}

/**
 * Execute a synchronous function and capture thrown errors as an ActionFailure.
 */
export function tryCatch<T>(
  fn: () => T,
  onError: (error: unknown) => ActionFailure
): ActionResult<T> {
  try {
    return ok(fn());
  } catch (error) {
    return onError(error);
  }
}

/**
 * Execute an asynchronous function and capture rejections as an ActionFailure.
 */
export async function tryCatchAsync<T>(
  fn: () => Promise<T>,
  onError: (error: unknown) => ActionFailure
): Promise<ActionResult<T>> {
  try {
    return ok(await fn());
  } catch (error) {
    return onError(error);
  }
}

/**
 * Merge multiple FieldErrors maps into a single map without losing duplicate keys.
 */
export function mergeFieldErrors<TField extends string = string>(
  ...sources: Array<FieldErrors<TField> | undefined>
): FieldErrors<TField> {
  const merged: Record<string, string[]> = {};
  for (const source of sources) {
    if (!source) continue;
    for (const [field, messages] of Object.entries(source)) {
      if (!Array.isArray(messages) || messages.length === 0) continue;
      const existing = merged[field] ?? [];
      merged[field] = [...existing, ...messages];
    }
  }
  return merged as FieldErrors<TField>;
}

/**
 * Return the first error message for a given field, if present.
 */
export function firstFieldError<TField extends string = string>(
  fieldErrors: FieldErrors<TField> | undefined,
  field: TField
): string | undefined {
  return fieldErrors?.[field]?.[0];
}
