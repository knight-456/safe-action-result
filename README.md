# safe-action-result

Tiny, zero-dependency, framework-agnostic result/error envelope (`ok` / `err`) with built-in mappers for **Zod (v3 & v4)**, **Prisma**, and **PostgreSQL / Drizzle** error codes (`23505`, `P2002`, etc.)—plus drop-in helpers for **Next.js Server Actions** and **React Hook Form**.

- **Zero runtime dependencies** (duck-typed mappers—no forced installs)
- **100% JSON-serializable** error envelopes safe for Server Actions & APIs
- **Preserves Next.js `redirect()`, `notFound()`, `forbidden()`, and `unauthorized()`**
- **Unwraps Drizzle-wrapped `pg` errors** via `error.cause`
- **Hides internal error messages by default** (`exposeUnknownErrors: false`)

## Installation

```bash
npm install safe-action-result
```

## Quick Start

### 1. Core `ok` / `err` Result Envelope

```ts
import { ok, err, fromError, type ActionResult } from "safe-action-result";

export async function updateSlug(slug: string): Promise<ActionResult<{ slug: string }>> {
  if (slug === "admin") {
    return err("CONFLICT", "This slug is reserved.", {
      slug: ["Choose a different slug."],
    });
  }

  try {
    // db update...
    return ok({ slug });
  } catch (error) {
    // Automatically maps Zod, Prisma, Postgres/Drizzle, and app errors
    return fromError(error);
  }
}
```

Returned shapes:

```ts
// Success
{ ok: true, data: { slug: "acme" } }

// Failure (always JSON-serializable)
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

### 2. Next.js Server Action Helper (`safe-action-result/next`)

```ts
"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSafeAction } from "safe-action-result/next";

const inviteSchema = z.object({
  email: z.string().email(),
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
    if (mapped.error.statusCode === 500) console.error(raw);
  },
  handler: async (input) => {
    const invite = await db.invite.create({ data: input });
    // redirect() / notFound() are automatically re-thrown, never swallowed!
    if (invite.autoRedirect) redirect(`/invites/${invite.id}`);
    return { id: invite.id };
  },
});
```

### 3. React Hook Form Bridge (`safe-action-result/react-hook-form`)

```tsx
"use client";

import { useForm } from "react-hook-form";
import { handleActionResult } from "safe-action-result/react-hook-form";
import { createInvite } from "./actions";

export function InviteForm() {
  const form = useForm({ defaultValues: { email: "", role: "member" } });

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await createInvite(values);

    handleActionResult(result, {
      setError: form.setError,
      onSuccess: (data) => console.log("Invited:", data.id),
    });
  });

  return (
    <form onSubmit={onSubmit}>
      <input {...form.register("email")} />
      {form.formState.errors.email?.message}
      {form.formState.errors.root?.serverError?.message}
      <button type="submit">Send Invite</button>
    </form>
  );
}
```

### 4. Reusable App Error Mapper

```ts
import { createErrorMapper } from "safe-action-result";

export const mapAppError = createErrorMapper({
  ignoreFields: ["tenant_id"],
  fieldMap: { org_slug: "slug" },
  constraintMap: {
    organizations_slug_key: { field: "slug", message: "That workspace URL is taken." },
  },
  onError: (raw, mapped) => {
    if ((mapped.error.statusCode ?? 500) >= 500) {
      // report to Sentry / logger
      console.error(raw);
    }
  },
});
```

### 5. Route Handlers (`toResponseInit`)

```ts
import { toResponseInit } from "safe-action-result/next";

export async function POST(req: Request) {
  const result = await createInvite(await req.json());
  return Response.json(result, toResponseInit(result, 201));
}
```

## Subpath Exports

| Import | Contents |
| --- | --- |
| `safe-action-result` | `ok`, `err`, `errFrom`, `isOk`, `isErr`, `unwrap`, `unwrapOr`, `map`, `mapError`, `flatMap`, `tryCatch`, `tryCatchAsync`, `mergeFieldErrors`, `firstFieldError`, `ActionException`, `fromError`, `createErrorMapper`, plus all mappers |
| `safe-action-result/zod` | `isZodError`, `mapZodError`, `parseWithResult`, `parseWithResultAsync` |
| `safe-action-result/prisma` | `isPrismaKnownRequestError`, `isPrismaValidationError`, `isPrismaInitializationError`, `mapPrismaError`, `PRISMA_ERROR_MAP` |
| `safe-action-result/postgres` | `extractPgError`, `isPostgresError`, `parsePgKeyColumns`, `mapPostgresError`, `POSTGRES_ERROR_MAP` |
| `safe-action-result/next` | `createSafeAction`, `wrapServerAction`, `isNextControlFlowError`, `toHttpStatus`, `toResponseInit` |
| `safe-action-result/react-hook-form` | `applyFieldErrors`, `applyResultErrors`, `handleActionResult` |

## Supported Error Codes Out of the Box

- **Zod (v3 & v4):** `ZodError` issues mapped to dot-notation `fieldErrors` (e.g., `address.zip`), with root issues on `_root`.
- **Prisma:** `P2000`, `P2001`, `P2002` (unique constraint → `fieldErrors`), `P2003`, `P2004`, `P2005`, `P2006`, `P2011`, `P2012`, `P2014`, `P2015`, `P2018`, `P2021`, `P2022`, `P2023`, `P2024`, `P2025`, `P2034`, `PrismaClientValidationError`, `PrismaClientInitializationError`.
- **PostgreSQL / Drizzle / `pg` / `postgres.js`:** `23505` (unique — parses `Key (...)` single & composite keys!), `23503` (foreign key), `23502` (not null), `23514` (check), `22P02`, `22001`, `22003`, `22007`, `40001`, `40P01`, `42501` (RLS / insufficient privilege → `FORBIDDEN`), `42P01`, `42703`, `53300`, `57014`.
- **Custom / SaaS Errors:** `ActionException` and duck-typed errors shaped like `{ code, message, statusCode }` (works out of the box with `nextjs-tenant-kit`'s `TenantError`!).

## Part of the SaaS Kit Ecosystem

- `nextjs-tenant-kit` — Multi-tenancy, subdomain resolution, RBAC, and PostgreSQL RLS for Next.js
- `rbac-manager` — React RBAC permission guards and admin master-data components
- `create-devblueprint` — Modular React, Vite, and Next.js project generator

## License

MIT
