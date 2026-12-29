import { describe, expect, it, vi } from "vitest";
import {
  ActionException,
  createErrorMapper,
  fromError,
  mapPostgresError,
  mapPrismaError,
  mapZodError,
  parsePgKeyColumns,
  parseWithResult,
} from "../src/index.js";

describe("Zod error mapping", () => {
  it("maps Zod v3/v4 issues to dot-notation fieldErrors", () => {
    const zodError = {
      name: "ZodError",
      issues: [
        { path: ["email"], message: "Invalid email address", code: "invalid_string" },
        { path: ["email"], message: "Email must be company domain", code: "custom" },
        { path: ["address", "zip"], message: "Required", code: "too_small" },
        { path: [], message: "Passwords do not match", code: "custom" },
      ],
    };

    const result = mapZodError(zodError, {
      fieldMap: { "address.zip": "postalCode" },
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid email address",
        statusCode: 422,
        fieldErrors: {
          email: ["Invalid email address", "Email must be company domain"],
          postalCode: ["Required"],
          _root: ["Passwords do not match"],
        },
      },
    });
  });

  it("wraps schema.safeParse with parseWithResult", () => {
    const schema = {
      safeParse: (input: unknown) => {
        if (typeof input === "string" && input.includes("@")) {
          return { success: true as const, data: input.toLowerCase() };
        }
        return {
          success: false as const,
          error: {
            name: "ZodError",
            issues: [{ path: ["email"], message: "Enter a valid email" }],
          },
        };
      },
    };

    expect(parseWithResult(schema, "USER@EXAMPLE.COM")).toEqual({
      ok: true,
      data: "user@example.com",
    });
    expect(parseWithResult(schema, "nope")).toMatchObject({
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        fieldErrors: { email: ["Enter a valid email"] },
      },
    });
  });
});

describe("Prisma error mapping", () => {
  it("maps P2002 unique constraint with field extraction and remapping", () => {
    const prismaError = Object.assign(new Error("Unique constraint failed"), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
      meta: { target: ["user_email"] },
    });

    expect(mapPrismaError(prismaError, { fieldMap: { user_email: "email" } })).toEqual({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "This email is already in use.",
        statusCode: 409,
        sourceCode: "P2002",
        fieldErrors: { email: ["This email is already in use."] },
      },
    });
  });

  it("maps P2002 composite key while respecting ignoreFields and constraintMap", () => {
    const prismaError = Object.assign(new Error("Unique constraint failed"), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
      meta: { target: ["tenant_id", "slug"] },
    });

    expect(
      mapPrismaError(prismaError, {
        ignoreFields: ["tenant_id"],
        constraintMap: {
          "tenant_id,slug": { field: "slug", message: "Workspace slug is already taken." },
        },
      })
    ).toEqual({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "Workspace slug is already taken.",
        statusCode: 409,
        sourceCode: "P2002",
        fieldErrors: { slug: ["Workspace slug is already taken."] },
      },
    });
  });

  it("maps P2025, P2003, and PrismaClientValidationError", () => {
    expect(
      mapPrismaError({ name: "PrismaClientKnownRequestError", code: "P2025", message: "Missing" })
    ).toMatchObject({ ok: false, error: { code: "NOT_FOUND", statusCode: 404, sourceCode: "P2025" } });

    expect(
      mapPrismaError({
        name: "PrismaClientKnownRequestError",
        code: "P2003",
        message: "FK failed",
        meta: { field_name: "roleId" },
      })
    ).toMatchObject({
      ok: false,
      error: { code: "FOREIGN_KEY_ERROR", statusCode: 400, fieldErrors: { roleId: [expect.any(String)] } },
    });

    expect(
      mapPrismaError({ name: "PrismaClientValidationError", message: "Bad query" })
    ).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR", statusCode: 400 } });
  });
});

describe("PostgreSQL / Drizzle error mapping", () => {
  it("parses single and composite Key detail columns", () => {
    expect(parsePgKeyColumns("Key (email)=(a@b.com) already exists.")).toEqual(["email"]);
    expect(parsePgKeyColumns('Key ("tenant_id", slug)=(t1, acme) already exists.')).toEqual([
      "tenant_id",
      "slug",
    ]);
  });

  it("maps direct pg 23505 error into fieldErrors", () => {
    const pgError = {
      code: "23505",
      constraint: "users_email_key",
      detail: "Key (email)=(a@b.com) already exists.",
    };

    expect(mapPostgresError(pgError)).toEqual({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "This email is already in use.",
        statusCode: 409,
        sourceCode: "23505",
        fieldErrors: { email: ["This email is already in use."] },
      },
    });
  });

  it("unwraps Drizzle-wrapped pg errors from error.cause", () => {
    const drizzleError = new Error("Failed query: insert into users ...", {
      cause: {
        code: "23505",
        constraint: "users_tenant_slug_key",
        detail: "Key (tenant_id, slug)=(org_1, acme) already exists.",
      },
    });

    expect(
      mapPostgresError(drizzleError, {
        ignoreFields: ["tenant_id"],
        constraintMap: {
          users_tenant_slug_key: { message: "That slug is already taken.", field: "slug" },
        },
      })
    ).toEqual({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "That slug is already taken.",
        statusCode: 409,
        sourceCode: "23505",
        fieldErrors: { slug: ["That slug is already taken."] },
      },
    });
  });

  it("maps 23502 not-null, 23503 foreign key, and 42501 RLS/privilege errors", () => {
    expect(mapPostgresError({ code: "23502", column: "organization_name" })).toMatchObject({
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        statusCode: 422,
        sourceCode: "23502",
        fieldErrors: { organization_name: ["organization_name is required."] },
      },
    });

    expect(
      mapPostgresError({
        code: "23503",
        detail: 'Key (team_id)=(t_999) is not present in table "teams".',
      })
    ).toMatchObject({
      ok: false,
      error: {
        code: "FOREIGN_KEY_ERROR",
        statusCode: 400,
        sourceCode: "23503",
        fieldErrors: { team_id: [expect.any(String)] },
      },
    });

    expect(mapPostgresError({ code: "42501", message: "new row violates row-level security" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN", statusCode: 403, sourceCode: "42501" },
    });
  });
});

describe("unified fromError and createErrorMapper", () => {
  it("handles app errors compatible with nextjs-tenant-kit TenantError", () => {
    class FakeTenantNotFoundError extends Error {
      code = "TENANT_NOT_FOUND";
      statusCode = 404;
      constructor() {
        super("Tenant not found");
      }
    }

    expect(fromError(new FakeTenantNotFoundError())).toEqual({
      ok: false,
      error: {
        code: "TENANT_NOT_FOUND",
        message: "Tenant not found",
        statusCode: 404,
      },
    });
  });

  it("hides unknown error messages by default and invokes onError hook", () => {
    const onError = vi.fn();
    const mapper = createErrorMapper({
      onError,
      defaultMessage: "Safe fallback",
    });

    const mapped = mapper(new Error("SECRET SQL password leaked"));
    expect(mapped).toEqual({
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Safe fallback",
        statusCode: 500,
      },
    });
    expect(onError).toHaveBeenCalledTimes(1);

    expect(mapper(new Error("Visible in dev"), { exposeUnknownErrors: true })).toMatchObject({
      ok: false,
      error: { message: "Visible in dev" },
    });
  });

  it("runs customMapper first and handles ActionException", () => {
    const mapped = fromError(new Error("rate-limit"), {
      customMapper: (e) =>
        e instanceof Error && e.message === "rate-limit"
          ? { ok: false, error: { code: "RATE_LIMITED", message: "Slow down", statusCode: 429 } }
          : null,
    });
    expect(mapped.error.code).toBe("RATE_LIMITED");
    expect(mapped.error.statusCode).toBe(429);

    expect(fromError(new ActionException("FORBIDDEN", "Blocked"))).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN", statusCode: 403 },
    });
  });
});
