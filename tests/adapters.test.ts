import { describe, expect, it, vi } from "vitest";
import { err, ok } from "../src/index.js";
import {
  createSafeAction,
  isNextControlFlowError,
  toHttpStatus,
  toResponseInit,
  wrapServerAction,
} from "../src/next.js";
import {
  applyFieldErrors,
  applyResultErrors,
  handleActionResult,
} from "../src/react-hook-form.js";

describe("Next.js Server Action helpers", () => {
  it("detects Next.js control-flow errors and re-throws them", async () => {
    const redirectError = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;push;/dashboard;307;",
    });
    const notFoundError = Object.assign(new Error("NEXT_NOT_FOUND"), {
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });

    expect(isNextControlFlowError(redirectError)).toBe(true);
    expect(isNextControlFlowError(notFoundError)).toBe(true);
    expect(isNextControlFlowError(new Error("normal"))).toBe(false);

    const action = wrapServerAction(async () => {
      throw redirectError;
    });

    await expect(action()).rejects.toBe(redirectError);
  });

  it("validates input and catches database errors in createSafeAction", async () => {
    const schema = {
      safeParse: (input: unknown) => {
        const obj = input as { email?: string };
        if (!obj?.email?.includes("@")) {
          return {
            success: false as const,
            error: {
              name: "ZodError",
              issues: [{ path: ["email"], message: "Invalid email" }],
            },
          };
        }
        return { success: true as const, data: { email: obj.email.toLowerCase() } };
      },
    };

    const invite = createSafeAction({
      schema,
      handler: async ({ email }) => {
        if (email === "taken@example.com") {
          throw { code: "23505", detail: `Key (email)=(${email}) already exists.` };
        }
        return { email, invited: true };
      },
    });

    expect(await invite({ email: "bad" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", fieldErrors: { email: ["Invalid email"] } },
    });

    expect(await invite({ email: "taken@example.com" })).toMatchObject({
      ok: false,
      error: { code: "CONFLICT", sourceCode: "23505", fieldErrors: { email: [expect.any(String)] } },
    });

    expect(await invite({ email: "NEW@EXAMPLE.COM" })).toEqual(
      ok({ email: "new@example.com", invited: true })
    );
  });

  it("computes HTTP status and ResponseInit cleanly", () => {
    expect(toHttpStatus(ok(1), 201)).toBe(201);
    expect(toHttpStatus(err("CONFLICT", "dup"))).toBe(409);
    expect(toResponseInit(err("NOT_FOUND", "missing"))).toEqual({
      status: 404,
      headers: undefined,
    });
  });
});

describe("React Hook Form helpers", () => {
  it("applies fieldErrors with focus on first field and optional fieldMap", () => {
    const setError = vi.fn();
    const count = applyFieldErrors(
      setError,
      { user_email: ["Already taken", "Ignored second"], name: ["Required"] },
      { fieldMap: { user_email: "email" } }
    );

    expect(count).toBe(2);
    expect(setError).toHaveBeenNthCalledWith(
      1,
      "email",
      { type: "server", message: "Already taken" },
      { shouldFocus: true }
    );
    expect(setError).toHaveBeenNthCalledWith(
      2,
      "name",
      { type: "server", message: "Required" },
      undefined
    );
  });

  it("falls back to root.serverError when no fieldErrors exist", () => {
    const setError = vi.fn();
    const res = applyResultErrors(setError, err("UNAUTHORIZED", "Please sign in").error);

    expect(res).toEqual({ appliedFieldCount: 0, appliedRootError: true });
    expect(setError).toHaveBeenCalledWith("root.serverError", {
      type: "UNAUTHORIZED",
      message: "Please sign in",
    });
  });

  it("routes ok/err cleanly through handleActionResult", () => {
    const setError = vi.fn();
    const onSuccess = vi.fn();
    const onError = vi.fn();

    const succeeded = handleActionResult(ok({ id: "1" }), {
      setError,
      onSuccess,
      onError,
    });
    expect(succeeded).toBe(true);
    expect(onSuccess).toHaveBeenCalledWith({ id: "1" });
    expect(setError).not.toHaveBeenCalled();

    const failed = handleActionResult(
      err("VALIDATION_ERROR", "Fix fields", { slug: ["Taken"] }),
      { setError, onSuccess, onError }
    );
    expect(failed).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith(
      "slug",
      { type: "server", message: "Taken" },
      { shouldFocus: true }
    );
  });
});
