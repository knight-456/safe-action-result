import { getConstraintOverride, mapFieldName, resolveStatusCode } from "./codes.js";
import { err } from "./result.js";
import type { ActionErrorCode, ActionFailure, FieldErrors, FieldMappingOptions } from "./types.js";

/**
 * Structural shape of a PostgreSQL driver error (`pg`, `postgres.js`, Neon, Supabase, Drizzle cause).
 */
export interface PostgresErrorLike {
  code: string;
  message?: string;
  detail?: string;
  constraint?: string;
  column?: string;
  table?: string;
  schema?: string;
}

export interface PostgresErrorDefinition {
  code: ActionErrorCode;
  statusCode: number;
  message: string;
}

/**
 * Curated defaults for common PostgreSQL SQLSTATE codes.
 */
export const POSTGRES_ERROR_MAP: Readonly<Record<string, PostgresErrorDefinition>> = {
  "23505": {
    code: "CONFLICT",
    statusCode: 409,
    message: "A record with this value already exists.",
  },
  "23503": {
    code: "FOREIGN_KEY_ERROR",
    statusCode: 400,
    message: "The referenced record does not exist or is still in use.",
  },
  "23502": {
    code: "VALIDATION_ERROR",
    statusCode: 422,
    message: "A required field is missing.",
  },
  "23514": {
    code: "VALIDATION_ERROR",
    statusCode: 422,
    message: "One of the provided values does not meet validation rules.",
  },
  "22P02": {
    code: "INVALID_INPUT",
    statusCode: 400,
    message: "Invalid input format.",
  },
  "22001": {
    code: "VALIDATION_ERROR",
    statusCode: 422,
    message: "One of the provided values is too long.",
  },
  "22003": {
    code: "VALIDATION_ERROR",
    statusCode: 422,
    message: "A numeric value is out of the allowed range.",
  },
  "22007": {
    code: "INVALID_INPUT",
    statusCode: 400,
    message: "Invalid date or time format.",
  },
  "40001": {
    code: "CONCURRENCY_CONFLICT",
    statusCode: 409,
    message: "A conflicting transaction occurred. Please try again.",
  },
  "40P01": {
    code: "CONCURRENCY_CONFLICT",
    statusCode: 409,
    message: "A database deadlock occurred. Please try again.",
  },
  "42501": {
    code: "FORBIDDEN",
    statusCode: 403,
    message: "You do not have permission to perform this database operation.",
  },
  "42P01": {
    code: "DATABASE_ERROR",
    statusCode: 500,
    message: "A database configuration error occurred.",
  },
  "42703": {
    code: "DATABASE_ERROR",
    statusCode: 500,
    message: "A database schema mismatch occurred.",
  },
  "53300": {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    message: "The database is temporarily busy. Please try again shortly.",
  },
  "57014": {
    code: "TIMEOUT",
    statusCode: 408,
    message: "The request took too long to complete. Please try again.",
  },
};

const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;
const PG_KEY_DETAIL_PATTERN = /Key \(([^)]+)\)=\(/i;

/**
 * Check if an error (or its nested `cause`, as in Drizzle ORM) is a PostgreSQL SQLSTATE error.
 */
export function extractPgError(error: unknown, maxDepth = 3): PostgresErrorLike | null {
  let current: unknown = error;
  let depth = 0;

  while (typeof current === "object" && current !== null && depth <= maxDepth) {
    const candidate = current as Record<string, unknown>;
    const code = candidate["code"];

    if (typeof code === "string" && SQLSTATE_PATTERN.test(code)) {
      return {
        code,
        message: typeof candidate["message"] === "string" ? candidate["message"] : undefined,
        detail: typeof candidate["detail"] === "string" ? candidate["detail"] : undefined,
        constraint:
          typeof candidate["constraint"] === "string" ? candidate["constraint"] : undefined,
        column: typeof candidate["column"] === "string" ? candidate["column"] : undefined,
        table: typeof candidate["table"] === "string" ? candidate["table"] : undefined,
        schema: typeof candidate["schema"] === "string" ? candidate["schema"] : undefined,
      };
    }

    current = candidate["cause"];
    depth += 1;
  }

  return null;
}

/**
 * Type predicate for PostgreSQL errors (including wrapped Drizzle errors via `cause`).
 */
export function isPostgresError(error: unknown): boolean {
  return extractPgError(error) !== null;
}

/**
 * Extract column names from a Postgres `detail` message such as:
 * `Key (tenant_id, email)=(t1, user@example.com) already exists.`
 */
export function parsePgKeyColumns(detail: string | undefined): string[] {
  if (!detail) return [];
  const match = PG_KEY_DETAIL_PATTERN.exec(detail);
  if (!match || !match[1]) return [];
  return match[1]
    .split(",")
    .map((part) => part.trim().replace(/^"+|"+$/g, ""))
    .filter((part) => part.length > 0);
}

/**
 * Map a PostgreSQL / Drizzle / `pg` / `postgres.js` error into an ActionFailure.
 */
export function mapPostgresError(
  error: unknown,
  options?: FieldMappingOptions
): ActionFailure | null {
  const pgError = extractPgError(error);
  if (!pgError) return null;

  const def = POSTGRES_ERROR_MAP[pgError.code];
  const keyColumns = parsePgKeyColumns(pgError.detail);

  const override = getConstraintOverride(
    [pgError.constraint, ...keyColumns, pgError.column, pgError.code],
    options?.constraintMap
  );

  const code = override?.code ?? def?.code ?? "DATABASE_ERROR";
  const statusCode = override?.statusCode ?? def?.statusCode ?? resolveStatusCode(code);
  let message = override?.message ?? def?.message ?? "A database error occurred.";
  let fieldErrors: FieldErrors | undefined;

  if (pgError.code === "23505") {
    const mappedFields = keyColumns
      .map((col) => mapFieldName(col, options))
      .filter((col): col is string => col !== null);

    if (override?.field) {
      fieldErrors = { [override.field]: [message] };
    } else if (mappedFields.length > 0) {
      if (!override?.message && mappedFields.length === 1 && mappedFields[0]) {
        message = `This ${mappedFields[0]} is already in use.`;
      }
      fieldErrors = {};
      for (const field of mappedFields) {
        fieldErrors[field] = [message];
      }
    }
  } else if (pgError.code === "23502" && (override?.field || pgError.column)) {
    const targetField =
      override?.field ?? (pgError.column ? mapFieldName(pgError.column, options) : null);

    if (targetField) {
      if (!override?.message) {
        message = `${targetField} is required.`;
      }
      fieldErrors = { [targetField]: [message] };
    }
  } else if (pgError.code === "23503" && (override?.field || keyColumns.length > 0)) {
    const targetField =
      override?.field ?? (keyColumns[0] ? mapFieldName(keyColumns[0], options) : null);

    if (targetField) {
      fieldErrors = { [targetField]: [message] };
    }
  } else if (override?.field) {
    fieldErrors = { [override.field]: [message] };
  }

  return err(code, message, fieldErrors, {
    statusCode,
    sourceCode: pgError.code,
  });
}
