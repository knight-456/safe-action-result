import { getConstraintOverride, mapFieldName, resolveStatusCode } from "./codes.js";
import { err } from "./result.js";
import type { ActionErrorCode, ActionFailure, FieldErrors, FieldMappingOptions } from "./types.js";

/**
 * Structural shape of PrismaClientKnownRequestError (no Prisma runtime import required).
 */
export interface PrismaKnownRequestErrorLike {
  name?: string;
  code: string;
  message: string;
  meta?: Record<string, unknown>;
}

export interface PrismaErrorDefinition {
  code: ActionErrorCode;
  statusCode: number;
  message: string;
}

/**
 * Curated defaults for common Prisma known request error codes.
 */
export const PRISMA_ERROR_MAP: Readonly<Record<string, PrismaErrorDefinition>> = {
  P2000: {
    code: "VALIDATION_ERROR",
    statusCode: 400,
    message: "One of the provided values is too long for this field.",
  },
  P2001: {
    code: "NOT_FOUND",
    statusCode: 404,
    message: "The requested record was not found.",
  },
  P2002: {
    code: "CONFLICT",
    statusCode: 409,
    message: "A record with this value already exists.",
  },
  P2003: {
    code: "FOREIGN_KEY_ERROR",
    statusCode: 400,
    message: "The referenced record does not exist or is still in use.",
  },
  P2004: {
    code: "DATABASE_ERROR",
    statusCode: 400,
    message: "A database constraint failed for this request.",
  },
  P2005: {
    code: "INVALID_INPUT",
    statusCode: 400,
    message: "An invalid value was stored for the requested field.",
  },
  P2006: {
    code: "INVALID_INPUT",
    statusCode: 400,
    message: "One of the provided values is not valid.",
  },
  P2011: {
    code: "VALIDATION_ERROR",
    statusCode: 422,
    message: "A required field is missing.",
  },
  P2012: {
    code: "VALIDATION_ERROR",
    statusCode: 422,
    message: "A required value is missing.",
  },
  P2014: {
    code: "CONFLICT",
    statusCode: 409,
    message: "This change would violate a required relationship between records.",
  },
  P2015: {
    code: "NOT_FOUND",
    statusCode: 404,
    message: "A related record could not be found.",
  },
  P2018: {
    code: "NOT_FOUND",
    statusCode: 404,
    message: "Required connected records were not found.",
  },
  P2021: {
    code: "DATABASE_ERROR",
    statusCode: 500,
    message: "A database configuration error occurred.",
  },
  P2022: {
    code: "DATABASE_ERROR",
    statusCode: 500,
    message: "A database schema mismatch occurred.",
  },
  P2023: {
    code: "INVALID_INPUT",
    statusCode: 400,
    message: "Inconsistent or invalid identifier format.",
  },
  P2024: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    message: "The database is temporarily busy. Please try again shortly.",
  },
  P2025: {
    code: "NOT_FOUND",
    statusCode: 404,
    message: "The requested record could not be found.",
  },
  P2034: {
    code: "CONCURRENCY_CONFLICT",
    statusCode: 409,
    message: "A conflicting update occurred. Please try again.",
  },
};

function isPrismaCode(value: unknown): value is string {
  return typeof value === "string" && /^P\d{4}$/.test(value);
}

/**
 * Check if an error looks like a PrismaClientKnownRequestError.
 */
export function isPrismaKnownRequestError(
  error: unknown
): error is PrismaKnownRequestErrorLike {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as Record<string, unknown>;
  return (
    candidate["name"] === "PrismaClientKnownRequestError" ||
    (isPrismaCode(candidate["code"]) && typeof candidate["message"] === "string")
  );
}

/**
 * Check if an error looks like a PrismaClientValidationError.
 */
export function isPrismaValidationError(error: unknown): error is Error {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as Record<string, unknown>)["name"] === "PrismaClientValidationError"
  );
}

/**
 * Check if an error looks like a PrismaClientInitializationError.
 */
export function isPrismaInitializationError(error: unknown): error is Error {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as Record<string, unknown>)["name"] === "PrismaClientInitializationError"
  );
}

function extractPrismaTargets(meta: Record<string, unknown> | undefined): string[] {
  if (!meta) return [];

  const target = meta["target"];
  if (Array.isArray(target)) {
    return target.filter((item): item is string => typeof item === "string");
  }
  if (typeof target === "string" && target.length > 0) {
    return [target];
  }

  const fieldName = meta["field_name"];
  if (typeof fieldName === "string" && fieldName.length > 0) {
    return [fieldName];
  }

  const constraint = meta["constraint"];
  if (typeof constraint === "string" && constraint.length > 0) {
    return [constraint];
  }

  const columnName = meta["column_name"];
  if (typeof columnName === "string" && columnName.length > 0) {
    return [columnName];
  }

  return [];
}

/**
 * Map a Prisma error (known request, validation, or initialization error) into an ActionFailure.
 */
export function mapPrismaError(
  error: unknown,
  options?: FieldMappingOptions
): ActionFailure | null {
  if (isPrismaValidationError(error)) {
    return err("VALIDATION_ERROR", "Invalid data provided for this operation.", undefined, {
      statusCode: 400,
    });
  }

  if (isPrismaInitializationError(error)) {
    return err("SERVICE_UNAVAILABLE", "Unable to connect to the database. Please try again.", undefined, {
      statusCode: 503,
    });
  }

  if (!isPrismaKnownRequestError(error)) {
    return null;
  }

  const def = PRISMA_ERROR_MAP[error.code];
  const rawTargets = extractPrismaTargets(error.meta);
  const override = getConstraintOverride(
    [...rawTargets, rawTargets.join(","), error.code],
    options?.constraintMap
  );

  const code = override?.code ?? def?.code ?? "DATABASE_ERROR";
  const statusCode = override?.statusCode ?? def?.statusCode ?? resolveStatusCode(code);

  let message = override?.message ?? def?.message ?? "A database error occurred.";
  let fieldErrors: FieldErrors | undefined;

  if (error.code === "P2002" && rawTargets.length > 0) {
    const mappedFields = rawTargets
      .map((field) => mapFieldName(field, options))
      .filter((field): field is string => field !== null);

    if (override?.field) {
      fieldErrors = { [override.field]: [message] };
    } else if (mappedFields.length > 0) {
      fieldErrors = {};
      if (!override?.message && mappedFields.length === 1 && mappedFields[0]) {
        message = `This ${mappedFields[0]} is already in use.`;
      }
      for (const field of mappedFields) {
        fieldErrors[field] = [message];
      }
    }
  } else if (
    (error.code === "P2000" ||
      error.code === "P2003" ||
      error.code === "P2011" ||
      error.code === "P2012") &&
    (override?.field || rawTargets.length > 0)
  ) {
    const targetField =
      override?.field ??
      (rawTargets[0] ? mapFieldName(rawTargets[0], options) : null);

    if (targetField) {
      fieldErrors = { [targetField]: [message] };
    }
  }

  return err(code, message, fieldErrors, {
    statusCode,
    sourceCode: error.code,
  });
}
