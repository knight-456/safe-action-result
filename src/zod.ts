import { mapFieldName } from "./codes.js";
import { err, ok } from "./result.js";
import type { ActionFailure, ActionResult, FieldErrors, FieldMappingOptions } from "./types.js";

/**
 * Minimal structural representation of a Zod issue (compatible with Zod v3 and v4).
 */
export interface ZodIssueLike {
  path: Array<PropertyKey>;
  message: string;
  code?: string;
}

/**
 * Minimal structural representation of a ZodError (compatible with Zod v3 and v4).
 */
export interface ZodErrorLike {
  name: string;
  issues: ZodIssueLike[];
}

/**
 * Minimal structural representation of a Zod schema with safeParse / safeParseAsync.
 */
export interface ZodSchemaLike<TOutput = unknown> {
  safeParse: (
    data: unknown
  ) =>
    | { success: true; data: TOutput }
    | { success: false; error: ZodErrorLike };
  safeParseAsync?: (
    data: unknown
  ) => Promise<
    | { success: true; data: TOutput }
    | { success: false; error: ZodErrorLike }
  >;
}

export interface MapZodErrorOptions extends Pick<FieldMappingOptions, "fieldMap" | "ignoreFields"> {
  /** Override top-level error message. Defaults to the first issue message or "Validation failed.". */
  message?: string;
  /** Override error code. Defaults to "VALIDATION_ERROR". */
  code?: string;
  /** Override suggested HTTP status code. Defaults to 422. */
  statusCode?: number;
  /** Key used for root-level issues with an empty path. Defaults to "_root". */
  rootField?: string;
}

/**
 * Check if an unknown error looks like a ZodError (v3 or v4) without requiring Zod as a dependency.
 */
export function isZodError(error: unknown): error is ZodErrorLike {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as Record<string, unknown>;
  return (
    candidate["name"] === "ZodError" &&
    Array.isArray(candidate["issues"]) &&
    candidate["issues"].every(
      (issue) =>
        typeof issue === "object" &&
        issue !== null &&
        typeof (issue as Record<string, unknown>)["message"] === "string" &&
        Array.isArray((issue as Record<string, unknown>)["path"])
    )
  );
}

/**
 * Convert a ZodError into an ActionFailure with dot-notation fieldErrors.
 *
 * @example
 * const result = mapZodError(zodError);
 * // { ok: false, error: { code: "VALIDATION_ERROR", message: "Invalid email", statusCode: 422, fieldErrors: { email: ["Invalid email"] } } }
 */
export function mapZodError(
  error: unknown,
  options?: MapZodErrorOptions
): ActionFailure | null {
  if (!isZodError(error)) return null;

  const fieldErrors: FieldErrors = {};
  const rootKey = options?.rootField ?? "_root";
  let firstMessage: string | undefined;

  for (const issue of error.issues) {
    if (!firstMessage && issue.message) {
      firstMessage = issue.message;
    }

    const rawPath =
      issue.path.length > 0 ? issue.path.map((segment) => String(segment)).join(".") : rootKey;

    const mappedField = mapFieldName(rawPath, options);
    if (!mappedField) continue;

    const existing = fieldErrors[mappedField];
    if (existing) {
      existing.push(issue.message);
    } else {
      fieldErrors[mappedField] = [issue.message];
    }
  }

  return err(
    options?.code ?? "VALIDATION_ERROR",
    options?.message ?? firstMessage ?? "Please fix the highlighted validation errors.",
    Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined,
    { statusCode: options?.statusCode ?? 422 }
  );
}

/**
 * Safely parse input with a Zod schema and return an ActionResult directly.
 */
export function parseWithResult<TOutput>(
  schema: ZodSchemaLike<TOutput>,
  input: unknown,
  options?: MapZodErrorOptions
): ActionResult<TOutput> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return ok(parsed.data);
  }
  return (
    mapZodError(parsed.error, options) ??
    err(options?.code ?? "VALIDATION_ERROR", options?.message ?? "Invalid input.", undefined, {
      statusCode: options?.statusCode ?? 422,
    })
  );
}

/**
 * Safely parse input asynchronously with a Zod schema and return an ActionResult directly.
 */
export async function parseWithResultAsync<TOutput>(
  schema: ZodSchemaLike<TOutput>,
  input: unknown,
  options?: MapZodErrorOptions
): Promise<ActionResult<TOutput>> {
  const parsed = schema.safeParseAsync
    ? await schema.safeParseAsync(input)
    : schema.safeParse(input);

  if (parsed.success) {
    return ok(parsed.data);
  }
  return (
    mapZodError(parsed.error, options) ??
    err(options?.code ?? "VALIDATION_ERROR", options?.message ?? "Invalid input.", undefined, {
      statusCode: options?.statusCode ?? 422,
    })
  );
}
