import { describe, expect, it } from "vitest";
import {
  ActionException,
  err,
  errFrom,
  firstFieldError,
  flatMap,
  isErr,
  isOk,
  map,
  mapError,
  mergeFieldErrors,
  ok,
  tryCatch,
  tryCatchAsync,
  unwrap,
  unwrapOr,
} from "../src/index.js";

describe("core result helpers", () => {
  it("creates ok and err envelopes with resolved HTTP status codes", () => {
    const success = ok({ id: "123" });
    expect(success).toEqual({ ok: true, data: { id: "123" } });
    expect(isOk(success)).toBe(true);
    expect(isErr(success)).toBe(false);

    const failure = err("CONFLICT", "Email already exists", { email: ["Already taken"] });
    expect(failure).toEqual({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "Email already exists",
        statusCode: 409,
        fieldErrors: { email: ["Already taken"] },
      },
    });
    expect(isOk(failure)).toBe(false);
    expect(isErr(failure)).toBe(true);
  });

  it("omits empty fieldErrors and preserves optional metadata", () => {
    const failure = err("NOT_FOUND", "Missing", {}, { sourceCode: "P2025", details: { id: 1 } });
    expect(failure.error.fieldErrors).toBeUndefined();
    expect(failure.error.statusCode).toBe(404);
    expect(failure.error.sourceCode).toBe("P2025");
    expect(failure.error.details).toEqual({ id: 1 });
    expect(errFrom(failure.error)).toEqual(failure);
  });

  it("supports unwrap, unwrapOr, map, mapError, and flatMap", () => {
    expect(unwrap(ok(42))).toBe(42);
    expect(() => unwrap(err("FORBIDDEN", "No access"))).toThrow("No access");
    expect(unwrapOr(err("FORBIDDEN", "No access"), "fallback")).toBe("fallback");

    expect(map(ok(2), (n) => n * 3)).toEqual(ok(6));
    expect(map(err("BAD_REQUEST", "Oops"), (n: number) => n * 3)).toMatchObject({ ok: false });

    expect(
      mapError(err("BAD_REQUEST", "Oops"), (e) => ({ ...e, message: `Wrapped: ${e.message}` }))
    ).toMatchObject({ ok: false, error: { message: "Wrapped: Oops" } });

    expect(flatMap(ok(2), (n) => ok(n + 1))).toEqual(ok(3));
    expect(flatMap(ok(2), () => err("CONFLICT", "Stop"))).toMatchObject({
      ok: false,
      error: { code: "CONFLICT" },
    });
  });

  it("captures sync/async errors via tryCatch helpers", async () => {
    const syncRes = tryCatch(
      () => {
        throw new Error("boom");
      },
      () => err("INTERNAL_ERROR", "handled")
    );
    expect(syncRes).toMatchObject({ ok: false, error: { message: "handled" } });

    const asyncRes = await tryCatchAsync(
      async () => "value",
      () => err("INTERNAL_ERROR", "nope")
    );
    expect(asyncRes).toEqual(ok("value"));
  });

  it("merges and reads field errors cleanly", () => {
    const merged = mergeFieldErrors(
      { email: ["Required"] },
      { email: ["Invalid format"], name: ["Too short"] },
      undefined
    );
    expect(merged).toEqual({
      email: ["Required", "Invalid format"],
      name: ["Too short"],
    });
    expect(firstFieldError(merged, "email")).toBe("Required");
    expect(firstFieldError({} as Record<string, string[]>, "missing")).toBeUndefined();
  });

  it("converts ActionException cleanly via toResult", () => {
    const exc = new ActionException("VALIDATION_ERROR", "Bad input", {
      fieldErrors: { slug: ["Invalid characters"] },
    });
    expect(exc.toResult()).toEqual({
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Bad input",
        statusCode: 422,
        fieldErrors: { slug: ["Invalid characters"] },
      },
    });
  });
});
