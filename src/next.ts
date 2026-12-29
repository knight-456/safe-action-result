import { resolveStatusCode } from "./codes.js";
import { fromError } from "./mapper.js";
import { ok } from "./result.js";
import type { ActionFailure, ActionResult, ErrorMapperOptions } from "./types.js";
import { parseWithResultAsync, type ZodSchemaLike } from "./zod.js";

/**
 * Detect Next.js App Router control-flow errors thrown by `redirect()`, `permanentRedirect()`,
 * `notFound()`, `forbidden()`, and `unauthorized()`.
 *
 * These errors MUST be re-thrown instead of caught into `err(...)`, or Next.js navigation breaks.
 */
export function isNextControlFlowError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as Record<string, unknown>;
  const digest = candidate["digest"];
  if (typeof digest !== "string") return false;

  return (
    digest.startsWith("NEXT_REDIRECT") ||
    digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") ||
    digest === "NEXT_NOT_FOUND"
  );
}

/**
 * Convert an ActionResult into its suggested HTTP status code.
 */
export function toHttpStatus<T, TField extends string = string>(
  result: ActionResult<T, TField>,
  successStatus = 200
): number {
  if (result.ok) return successStatus;
  return result.error.statusCode ?? resolveStatusCode(result.error.code);
}

/**
 * Build a `ResponseInit` object from an ActionResult (useful in Next.js Route Handlers).
 *
 * @example
 * return Response.json(result, toResponseInit(result, 201));
 */
export function toResponseInit<T, TField extends string = string>(
  result: ActionResult<T, TField>,
  successStatus = 200,
  headers?: HeadersInit
): ResponseInit {
  return {
    status: toHttpStatus(result, successStatus),
    headers,
  };
}

export interface WrapServerActionOptions extends ErrorMapperOptions {
  /**
   * Whether to re-throw Next.js control-flow errors (`redirect()`, `notFound()`, etc.).
   * Defaults to `true`.
   */
  rethrowNextErrors?: boolean;
}

/**
 * Wrap any Next.js Server Action so thrown Zod, Prisma, Postgres, or app errors
 * automatically return a clean, serializable `ActionResult`.
 *
 * Preserves Next.js `redirect()` / `notFound()` / `forbidden()` / `unauthorized()` throws.
 */
export function wrapServerAction<TArgs extends unknown[], TOutput>(
  handler: (...args: TArgs) => Promise<ActionResult<TOutput> | TOutput>,
  options?: WrapServerActionOptions
): (...args: TArgs) => Promise<ActionResult<TOutput>> {
  const shouldRethrowNext = options?.rethrowNextErrors ?? true;

  return async (...args: TArgs): Promise<ActionResult<TOutput>> => {
    try {
      const value = await handler(...args);
      if (
        typeof value === "object" &&
        value !== null &&
        "ok" in value &&
        typeof (value as { ok: unknown }).ok === "boolean"
      ) {
        return value as ActionResult<TOutput>;
      }
      return ok(value as TOutput);
    } catch (error) {
      if (shouldRethrowNext && isNextControlFlowError(error)) {
        throw error;
      }
      return fromError(error, options);
    }
  };
}

export interface SafeActionConfig<TInput, TOutput> extends WrapServerActionOptions {
  /** Optional Zod-compatible schema used to validate the raw input before invoking `handler`. */
  schema?: ZodSchemaLike<TInput>;
  /** Action handler. Return plain data (wrapped in `ok(...)`) or an explicit `ActionResult`. */
  handler: (input: TInput) => Promise<ActionResult<TOutput> | TOutput>;
}

/**
 * Create a typed, validated Next.js Server Action that always resolves to `ActionResult<TOutput>`.
 *
 * @example
 * export const createInvite = createSafeAction({
 *   schema: inviteSchema,
 *   handler: async (input) => {
 *     const invite = await db.invite.create({ data: input });
 *     return { id: invite.id };
 *   },
 * });
 */
export function createSafeAction<TInput, TOutput>(
  config: SafeActionConfig<TInput, TOutput>
): (rawInput: unknown) => Promise<ActionResult<TOutput>> {
  const { schema, handler, rethrowNextErrors = true, ...mapperOptions } = config;

  return async (rawInput: unknown): Promise<ActionResult<TOutput>> => {
    let parsedInput = rawInput as TInput;

    if (schema) {
      const validation = await parseWithResultAsync(schema, rawInput, mapperOptions);
      if (!validation.ok) {
        mapperOptions.onError?.(validation, validation as ActionFailure);
        return validation;
      }
      parsedInput = validation.data;
    }

    try {
      const value = await handler(parsedInput);
      if (
        typeof value === "object" &&
        value !== null &&
        "ok" in value &&
        typeof (value as { ok: unknown }).ok === "boolean"
      ) {
        return value as ActionResult<TOutput>;
      }
      return ok(value as TOutput);
    } catch (error) {
      if (rethrowNextErrors && isNextControlFlowError(error)) {
        throw error;
      }
      return fromError(error, mapperOptions);
    }
  };
}
