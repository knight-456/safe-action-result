import type { ActionError, ActionResult, FieldErrors } from "./types.js";

/**
 * Structural subset of React Hook Form's `setError` function (compatible with v7/v8,
 * with zero runtime dependency on `react-hook-form`).
 */
export type UseFormSetErrorLike<TFieldName extends string = string> = (
  name: TFieldName | "root" | `root.${string}`,
  error: { type?: string; message?: string },
  options?: { shouldFocus?: boolean }
) => void;

export interface ApplyFieldErrorsOptions {
  /** Remap server field names to form field names (e.g., { user_email: "email" }). */
  fieldMap?: Record<string, string>;
  /** Set `type` passed to React Hook Form's `setError`. Defaults to "server". */
  errorType?: string;
  /** Automatically focus the first invalid field. Defaults to `true`. */
  shouldFocus?: boolean;
  /** Join multiple messages for one field with this separator (defaults to showing the first message). */
  joinMessages?: string;
}

export interface ApplyResultErrorsOptions extends ApplyFieldErrorsOptions {
  /** Root error key used when there are no field errors (or when `alwaysSetRoot` is true). Defaults to "root.serverError". */
  rootErrorName?: "root" | `root.${string}`;
  /** Set root error even if fieldErrors were also applied. Defaults to `false`. */
  alwaysSetRoot?: boolean;
}

/**
 * Apply a `FieldErrors` dictionary directly onto React Hook Form using `form.setError`.
 *
 * Returns the number of fields that had errors applied.
 */
export function applyFieldErrors<TFieldName extends string = string>(
  setError: UseFormSetErrorLike<TFieldName>,
  fieldErrors: FieldErrors | undefined,
  options?: ApplyFieldErrorsOptions
): number {
  if (!fieldErrors) return 0;

  const errorType = options?.errorType ?? "server";
  const shouldFocus = options?.shouldFocus ?? true;
  let applied = 0;

  for (const [rawField, messages] of Object.entries(fieldErrors)) {
    if (!Array.isArray(messages) || messages.length === 0) continue;

    const fieldName = (options?.fieldMap?.[rawField] ?? rawField) as TFieldName;
    const message = options?.joinMessages ? messages.join(options.joinMessages) : messages[0];
    if (!message) continue;

    setError(
      fieldName,
      { type: errorType, message },
      applied === 0 && shouldFocus ? { shouldFocus: true } : undefined
    );
    applied += 1;
  }

  return applied;
}

/**
 * Apply an `ActionError` onto React Hook Form.
 * - Maps `error.fieldErrors` onto individual fields.
 * - Falls back to `root.serverError` (configurable) when no field errors exist.
 */
export function applyResultErrors<TFieldName extends string = string>(
  setError: UseFormSetErrorLike<TFieldName>,
  error: ActionError,
  options?: ApplyResultErrorsOptions
): { appliedFieldCount: number; appliedRootError: boolean } {
  const appliedFieldCount = applyFieldErrors(setError, error.fieldErrors, options);
  const rootErrorName = options?.rootErrorName ?? "root.serverError";
  const shouldSetRoot = appliedFieldCount === 0 || (options?.alwaysSetRoot ?? false);

  if (shouldSetRoot) {
    setError(rootErrorName, {
      type: options?.errorType ?? error.code,
      message: error.message,
    });
  }

  return {
    appliedFieldCount,
    appliedRootError: shouldSetRoot,
  };
}

export interface HandleActionResultOptions<T, TFieldName extends string = string>
  extends ApplyResultErrorsOptions {
  /** Called with `result.data` when `result.ok === true`. */
  onSuccess?: (data: T) => void;
  /** Called with `result.error` when `result.ok === false` (after errors are applied to the form). */
  onError?: (error: ActionError) => void;
  /** React Hook Form's `setError` function. */
  setError: UseFormSetErrorLike<TFieldName>;
}

/**
 * One-liner helper for handling a Server Action result inside React Hook Form's `onSubmit`.
 *
 * @example
 * const onSubmit = form.handleSubmit(async (values) => {
 *   const res = await createInvite(values);
 *   handleActionResult(res, {
 *     setError: form.setError,
 *     onSuccess: () => toast.success("Invite sent!"),
 *   });
 * });
 */
export function handleActionResult<T, TFieldName extends string = string>(
  result: ActionResult<T>,
  options: HandleActionResultOptions<T, TFieldName>
): result is { ok: true; data: T } {
  if (result.ok) {
    options.onSuccess?.(result.data);
    return true;
  }

  applyResultErrors(options.setError, result.error, options);
  options.onError?.(result.error);
  return false;
}
