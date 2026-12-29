import { resolveStatusCode } from "./codes.js";
import { err } from "./result.js";
import type { ActionErrorCode, ActionFailure, FieldErrors } from "./types.js";

/**
 * Optional throwable domain error that carries structured ActionError metadata.
 * When thrown inside `wrapServerAction`, `createSafeAction`, or passed to `fromError`,
 * it automatically converts to a clean `ActionFailure`.
 */
export class ActionException<TField extends string = string> extends Error {
  public readonly code: ActionErrorCode;
  public readonly statusCode: number;
  public readonly fieldErrors?: FieldErrors<TField>;
  public readonly sourceCode?: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ActionErrorCode,
    message: string,
    options?: {
      statusCode?: number;
      fieldErrors?: FieldErrors<TField>;
      sourceCode?: string;
      details?: Record<string, unknown>;
      cause?: unknown;
    }
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = resolveStatusCode(code, options?.statusCode);
    this.fieldErrors = options?.fieldErrors;
    this.sourceCode = options?.sourceCode;
    this.details = options?.details;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toResult(): ActionFailure<TField> {
    return err(this.code, this.message, this.fieldErrors, {
      statusCode: this.statusCode,
      sourceCode: this.sourceCode,
      details: this.details,
    });
  }
}

/**
 * Duck-typed interface compatible with ActionException, nextjs-tenant-kit's TenantError,
 * and similar custom application error classes.
 */
export interface AppErrorLike {
  code: string;
  message: string;
  statusCode?: number;
  fieldErrors?: FieldErrors;
  details?: Record<string, unknown>;
}

const DB_ERROR_CODE_PATTERN = /^P\d{4}$|^[0-9A-Z]{5}$/;

/**
 * Detects structured application errors (e.g., ActionException, TenantError)
 * while avoiding misclassifying raw Prisma/PostgreSQL errors.
 */
export function isAppErrorLike(error: unknown): error is AppErrorLike {
  if (typeof error !== "object" || error === null) return false;
  if (error instanceof ActionException) return true;

  const candidate = error as Record<string, unknown>;
  if (typeof candidate["code"] !== "string" || typeof candidate["message"] !== "string") {
    return false;
  }

  // Leave raw Prisma (Pxxxx) and SQLSTATE (5-char) codes to dedicated DB mappers.
  if (DB_ERROR_CODE_PATTERN.test(candidate["code"])) {
    return false;
  }

  // Require an HTTP statusCode or fieldErrors, or an Error instance with an uppercase snake_case code
  const hasStructuredProp =
    typeof candidate["statusCode"] === "number" ||
    (typeof candidate["fieldErrors"] === "object" && candidate["fieldErrors"] !== null);

  const looksLikeAppCode = /^[A-Z][A-Z0-9_]+$/.test(candidate["code"]);

  return hasStructuredProp || (error instanceof Error && looksLikeAppCode);
}

/**
 * Map an ActionException or duck-typed AppErrorLike object into an ActionFailure.
 */
export function mapAppErrorLike(error: unknown): ActionFailure | null {
  if (!isAppErrorLike(error)) return null;

  return err(error.code, error.message, error.fieldErrors, {
    statusCode: error.statusCode ?? resolveStatusCode(error.code),
    details: error.details,
  });
}
