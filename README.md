# safe-action-result

**Zero-dependency, framework-agnostic result envelope (`ok` / `err`) for TypeScript apps.**  
Automatically maps **Zod (v3 & v4)**, **Prisma**, and **PostgreSQL / Drizzle** errors (`23505`, `P2002`, etc.) into clean, JSON-serializable, form-ready payloads—with drop-in helpers for **Next.js Server Actions** and **React Hook Form**.

[![npm version](https://img.shields.io/npm/v/safe-action-result)](https://www.npmjs.com/package/safe-action-result)
[![license](https://img.shields.io/npm/l/safe-action-result)](./LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](#why-safe-action-result)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)](#subpath-exports)

---

## Why `safe-action-result`?

Every full-stack TypeScript app ends up rewriting the same glue code: catching Zod validation issues, translating Prisma `P2002` or Postgres `23505` errors, avoiding leaking raw SQL details to users, remembering to re-throw Next.js `redirect()` / `notFound()`, and wiring field errors back into React Hook Form.

`safe-action-result` solves all of that with one tiny, predictable contract:

```ts
// Success
{ ok: true, data: { id: "inv_123" } }

// Failure (100% JSON-serializable, safe for Server Actions & APIs)
{
  ok: false,
  error: {
    code: "CONFLICT",
    message: "This email is already in use.",
    statusCode: 409,
    sourceCode: "23505",
    fieldErrors: { email: ["This email is already in use."] }
  }
}
```

### Key Features

- **Zero runtime dependencies** — all mappers are duck-typed; install only the libraries you already use.
- **Framework-agnostic core** — works in Next.js, Node, Express, Hono, Fastify, Remix, Vite, or React Native.
- **Zod v3 & v4 ready** — converts `ZodError` issues into dot-notation `fieldErrors` (e.g. `address.zip`, `_root`).
- **Prisma & PostgreSQL / Drizzle aware** — handles `P2002`/`23505` single & composite keys, `P2025`, `23503`, `23502`, `42501` (RLS), and unwraps Drizzle's nested `error.cause`.
- **Safe by default** — hides raw error messages from unknown exceptions (`exposeUnknownErrors: false`) while giving you an `onError` hook for Sentry/logging.
- **Next.js control-flow safe** — `createSafeAction` and `wrapServerAction` automatically re-throw `redirect()`, `permanentRedirect()`, `notFound()`, `forbidden()`, and `unauthorized()`.
- **React Hook Form bridge** — one-line `handleActionResult` applies field errors, focuses the first invalid input, and falls back to `root.serverError`.
- **Tree-shakeable dual ESM + CJS** — ships granular subpath exports with full `.d.ts` and `.d.cts` types.

---

## Installation

```bash
npm install safe-action-result
```

```bash
pnpm add safe-action-result
```

```bash
yarn add safe-action-result
```

**Requirements:** Node.js `>=18.0.0`. No peer dependencies required.

---

## 30-Second Quick Start

```ts
import { ok, err, fromError, type ActionResult } from "safe-action-result";

export async function createWorkspace(slug: string): Promise<ActionResult<{ slug: string }>> {
  if (slug === "admin") {
    return err("CONFLICT", "This slug is reserved.", {
      slug: ["Choose a different slug."],
    });
  }

  try {
    // Call Prisma, Drizzle, pg, Zod, or throw ActionException
    return ok({ slug });
  } catch (error) {
    // Automatically converts Zod, Prisma, Postgres/Drizzle, and app errors
    return fromError(error);
  }
}
```

---

## Integration Guides

### 1. Next.js App Router Server Actions (`safe-action-result/next`)

Use `createSafeAction` to validate inputs, catch database/app errors, preserve Next.js navigation throws, and always return a typed `ActionResult`:

```ts
"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSafeAction } from "safe-action-result/next";

const inviteSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  role: z.enum(["admin", "member"]),
});

export const createInvite = createSafeAction({
  schema: inviteSchema,
  ignoreFields: ["tenant_id"],
  fieldMap: { user_email: "email" },
  constraintMap: {
    invites_tenant_email_key: {
      field: "email",
      message: "This person has already been invited.",
    },
  },
  onError: (raw, mapped) => {
    if ((mapped.error.statusCode ?? 500) >= 500) {
      console.error("Server action error:", raw);
    }
  },
  handler: async (input) => {
    const invite = await db.invite.create({ data: input });
    // redirect() / notFound() are automatically re-thrown, never swallowed!
    if (invite.autoRedirect) redirect(`/invites/${invite.id}`);
    return { id: invite.id };
  },
});
```

If you already manage your own input validation or have multiple arguments, use `wrapServerAction`:

```ts
"use server";

import { wrapServerAction } from "safe-action-result/next";

export const deleteMember = wrapServerAction(async (memberId: string, reason?: string) => {
  await db.member.delete({ where: { id: memberId } });
  return { deletedId: memberId, reason };
});
```

### 2. React Hook Form (`safe-action-result/react-hook-form`)

Handle server results in one call—automatically maps `fieldErrors` to `form.setError`, focuses the first invalid field, and falls back to `root.serverError` when there are no field-level errors:

```tsx
"use client";

import { useForm } from "react-hook-form";
import { handleActionResult } from "safe-action-result/react-hook-form";
import { createInvite } from "./actions";

export function InviteForm() {
  const form = useForm({
    defaultValues: { email: "", role: "member" as const },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await createInvite(values);

    handleActionResult(result, {
      setError: form.setError,
      fieldMap: { user_email: "email" }, // optional
      onSuccess: (data) => {
        form.reset();
        console.log("Invite created:", data.id);
      },
      onError: (error) => {
        console.warn("Request failed:", error.code);
      },
    });
  });

  return (
    <form onSubmit={onSubmit}>
      <input {...form.register("email")} />
      {form.formState.errors.email?.message && (
        <p>{form.formState.errors.email.message}</p>
      )}

      {form.formState.errors.root?.serverError?.message && (
        <p role="alert">{form.formState.errors.root.serverError.message}</p>
      )}

      <button type="submit">Send Invite</button>
    </form>
  );
}
```

Need lower-level control? Use `applyFieldErrors(setError, fieldErrors, options)` or `applyResultErrors(setError, error, options)` directly.

### 3. Next.js Route Handlers / REST APIs

```ts
import { toResponseInit } from "safe-action-result/next";
import { createInvite } from "./actions";

export async function POST(req: Request) {
  const result = await createInvite(await req.json());
  return Response.json(result, toResponseInit(result, 201));
}
```

### 4. Reusable App-Wide Error Mapper (`createErrorMapper`)

Define your database field mappings, constraint messages, and logging hook once and reuse it across your entire backend:

```ts
import { createErrorMapper } from "safe-action-result";

export const mapAppError = createErrorMapper({
  ignoreFields: ["tenant_id"],
  fieldMap: {
    org_slug: "slug",
    user_email: "email",
  },
  constraintMap: {
    organizations_slug_key: {
      field: "slug",
      message: "That workspace URL is already taken.",
    },
    users_email_key: "This email address is already registered.",
  },
  customMapper: (error) => {
    if (error instanceof MyRateLimitError) {
      return {
        ok: false,
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests. Please wait a moment.",
          statusCode: 429,
        },
      };
    }
    return null;
  },
  onError: (raw, mapped) => {
    if ((mapped.error.statusCode ?? 500) >= 500) {
      // Send to Sentry, Datadog, Pino, etc.
      console.error(raw);
    }
  },
});
```

### 5. Standalone Zod Validation (`safe-action-result/zod`)

```ts
import { z } from "zod";
import { parseWithResult, parseWithResultAsync } from "safe-action-result/zod";

const schema = z.object({
  email: z.string().email(),
  address: z.object({ zip: z.string().min(5) }),
});

const syncResult = parseWithResult(schema, rawInput);
const asyncResult = await parseWithResultAsync(schema, rawInput, {
  fieldMap: { "address.zip": "postalCode" },
});
```

### 6. Prisma & PostgreSQL / Drizzle Mappers

```ts
import { mapPrismaError } from "safe-action-result/prisma";
import { mapPostgresError } from "safe-action-result/postgres";

// Prisma P2002 -> { ok: false, error: { code: "CONFLICT", statusCode: 409, sourceCode: "P2002", fieldErrors: { email: [...] } } }
const prismaResult = mapPrismaError(error, {
  fieldMap: { user_email: "email" },
});

// Drizzle wraps pg errors inside `error.cause` — unwrapped automatically!
const pgResult = mapPostgresError(drizzleError, {
  ignoreFields: ["tenant_id"],
  constraintMap: {
    users_tenant_email_key: { field: "email", message: "Email already exists in this workspace." },
  },
});
```

### 7. Custom Domain Errors (`ActionException` & `nextjs-tenant-kit`)

Throw `ActionException` anywhere in your service layer and let `fromError` / `createSafeAction` convert it automatically:

```ts
import { ActionException } from "safe-action-result";

throw new ActionException("FORBIDDEN", "Only workspace admins can invite members.");
```

`fromError` also duck-types any error object with `{ code, message, statusCode? }` — so errors from **`nextjs-tenant-kit`** (`TenantNotFoundError`, `TenantSuspendedError`, `UnauthorizedError`, `ForbiddenError`, etc.) map cleanly out of the box with no extra adapter.

### 8. Functional Result Helpers

```ts
import { ok, err, map, flatMap, unwrapOr, mergeFieldErrors, firstFieldError, tryCatchAsync } from "safe-action-result";

const doubled = map(ok(2), (n) => n * 2); // { ok: true, data: 4 }
const chained = flatMap(doubled, (n) => (n > 0 ? ok(n) : err("BAD_REQUEST", "Must be positive")));
const value = unwrapOr(chained, 0); // 4

const merged = mergeFieldErrors({ email: ["Required"] }, { email: ["Invalid"] });
firstFieldError(merged, "email"); // "Required"

const safe = await tryCatchAsync(
  () => fetchUser(id),
  (e) => mapAppError(e)
);
```

---

## Subpath Exports & API Reference

| Subpath | Exports |
| --- | --- |
| `safe-action-result` | `ok`, `err`, `errFrom`, `isOk`, `isErr`, `unwrap`, `unwrapOr`, `map`, `mapError`, `flatMap`, `tryCatch`, `tryCatchAsync`, `mergeFieldErrors`, `firstFieldError`, `ActionException`, `isAppErrorLike`, `mapAppErrorLike`, `fromError`, `createErrorMapper`, `DEFAULT_ERROR_CODE`, `DEFAULT_ERROR_MESSAGE`, `ERROR_STATUS_CODES`, `resolveStatusCode`, plus all mappers below |
| `safe-action-result/zod` | `isZodError`, `mapZodError`, `parseWithResult`, `parseWithResultAsync` |
| `safe-action-result/prisma` | `isPrismaKnownRequestError`, `isPrismaValidationError`, `isPrismaInitializationError`, `mapPrismaError`, `PRISMA_ERROR_MAP` |
| `safe-action-result/postgres` | `extractPgError`, `isPostgresError`, `parsePgKeyColumns`, `mapPostgresError`, `POSTGRES_ERROR_MAP` |
| `safe-action-result/next` | `createSafeAction`, `wrapServerAction`, `isNextControlFlowError`, `toHttpStatus`, `toResponseInit` |
| `safe-action-result/react-hook-form` | `applyFieldErrors`, `applyResultErrors`, `handleActionResult` |

---

## Resolution Order of `fromError(error, options)`

1. `options.customMapper(error)` (if provided and returns a failure)
2. Already-shaped `ActionFailure` (`{ ok: false, error: { code, message } }`)
3. `ActionException` or duck-typed `AppErrorLike` (e.g., `TenantError`)
4. `ZodError` (v3 & v4)
5. Prisma errors (`PrismaClientKnownRequestError`, `PrismaClientValidationError`, `PrismaClientInitializationError`)
6. PostgreSQL / Drizzle SQLSTATE errors (inspecting `error.code` and nested `error.cause` up to 3 levels deep)
7. Safe fallback (`INTERNAL_ERROR` with `defaultMessage`, or `error.message` only when `exposeUnknownErrors: true`)

---

## Supported Error Codes

### Standard Codes & Default HTTP Status

| Code | HTTP Status |
| --- | --- |
| `INVALID_INPUT`, `BAD_REQUEST`, `FOREIGN_KEY_ERROR` | `400` |
| `UNAUTHORIZED` | `401` |
| `FORBIDDEN` | `403` |
| `NOT_FOUND` | `404` |
| `TIMEOUT` | `408` |
| `CONFLICT`, `ALREADY_EXISTS`, `CONCURRENCY_CONFLICT` | `409` |
| `VALIDATION_ERROR` | `422` |
| `RATE_LIMITED` | `429` |
| `DATABASE_ERROR`, `INTERNAL_ERROR` | `500` |
| `SERVICE_UNAVAILABLE` | `503` |

### Prisma Codes

| Prisma Code | Mapped Code | Status | Extracts `fieldErrors`? |
| --- | --- | --- | --- |
| `P2000` | `VALIDATION_ERROR` | `400` | Yes |
| `P2001`, `P2015`, `P2018`, `P2025` | `NOT_FOUND` | `404` | — |
| `P2002` | `CONFLICT` | `409` | Yes (`meta.target`) |
| `P2003` | `FOREIGN_KEY_ERROR` | `400` | Yes |
| `P2004` | `DATABASE_ERROR` | `400` | — |
| `P2005`, `P2006`, `P2023` | `INVALID_INPUT` | `400` | — |
| `P2011`, `P2012` | `VALIDATION_ERROR` | `422` | Yes |
| `P2014` | `CONFLICT` | `409` | — |
| `P2021`, `P2022` | `DATABASE_ERROR` | `500` | — |
| `P2024` | `SERVICE_UNAVAILABLE` | `503` | — |
| `P2034` | `CONCURRENCY_CONFLICT` | `409` | — |
| `PrismaClientValidationError` | `VALIDATION_ERROR` | `400` | — |
| `PrismaClientInitializationError` | `SERVICE_UNAVAILABLE` | `503` | — |

### PostgreSQL SQLSTATE Codes

| SQLSTATE | Mapped Code | Status | Extracts `fieldErrors`? |
| --- | --- | --- | --- |
| `23505` (unique violation) | `CONFLICT` | `409` | Yes (`Key (...)`) |
| `23503` (foreign key violation) | `FOREIGN_KEY_ERROR` | `400` | Yes (`Key (...)`) |
| `23502` (not null violation) | `VALIDATION_ERROR` | `422` | Yes (`error.column`) |
| `23514` (check violation) | `VALIDATION_ERROR` | `422` | Via `constraintMap` |
| `22P02`, `22007` | `INVALID_INPUT` | `400` | Via `constraintMap` |
| `22001`, `22003` | `VALIDATION_ERROR` | `422` | Via `constraintMap` |
| `40001`, `40P01` | `CONCURRENCY_CONFLICT` | `409` | — |
| `42501` (RLS / insufficient privilege) | `FORBIDDEN` | `403` | — |
| `42P01`, `42703` | `DATABASE_ERROR` | `500` | — |
| `53300` | `SERVICE_UNAVAILABLE` | `503` | — |
| `57014` | `TIMEOUT` | `408` | — |

---

## Security Note

By default, `exposeUnknownErrors` is `false`. Unrecognized errors return:

```ts
{ ok: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again.", statusCode: 500 } }
```

This prevents accidentally leaking SQL queries, stack traces, or internal host details to clients. Use `onError` to log the raw error server-side.

---

## Part of the SaaS Kit Ecosystem

- **`nextjs-tenant-kit`** — Multi-tenancy, subdomain resolution, RBAC, and PostgreSQL RLS for Next.js
- **`rbac-manager`** — React RBAC permission guards and admin master-data components
- **`create-devblueprint`** — Modular React, Vite, and Next.js project generator

## License

[MIT](./LICENSE) © knight-456
