import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, fieldErrors, readCookie } from "./client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("API client", () => {
  beforeEach(() => {
    document.cookie = "kiut_csrftoken=test-csrf-token; path=/";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.cookie = "kiut_csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  });

  it("reads the CSRF cookie", () => {
    expect(readCookie("kiut_csrftoken")).toBe("test-csrf-token");
    expect(readCookie("missing")).toBe("");
  });

  it("sends credentials and the CSRF header on state-changing requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ mfa_required: false, session: { user: { email: "a@example.ac.tz" } } }),
    );

    await api.login("a@example.ac.tz", "password");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/v1/auth/login/");
    expect(options?.credentials).toBe("include");
    expect((options?.headers as Headers).get("X-CSRFToken")).toBe("test-csrf-token");
    expect((options?.headers as Headers).get("Content-Type")).toBe("application/json");
    expect(options?.body).toBe(JSON.stringify({ identifier: "a@example.ac.tz", password: "password" }));
  });

  it("does not put the CSRF header on GET requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ user: { email: "a@example.ac.tz" } }),
    );
    await api.getSession();
    const [, options] = fetchMock.mock.calls[0];
    expect((options?.headers as Headers).get("X-CSRFToken")).toBeNull();
  });

  it("turns the backend error envelope into a typed ApiError", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Some fields are invalid.",
            details: { fields: { email: ["Enter a valid email address."] } },
            request_id: "req-1",
          },
        },
        400,
      ),
    );

    try {
      await api.login("bad", "password");
      throw new Error("expected login to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 400, code: "VALIDATION_ERROR", requestId: "req-1" });
      expect(fieldErrors(error)).toEqual({ email: ["Enter a valid email address."] });
    }
  });

  it("refreshes the CSRF cookie and retries once after CSRF_FAILED", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ error: { code: "CSRF_FAILED", message: "CSRF failed" } }, 403))
      .mockResolvedValueOnce(jsonResponse({}, 200))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const result = await api.logout();
    expect(result).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[1][0])).toContain("/auth/session/");
  });

  it("reports network failures without leaking internals", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(api.getSession()).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("gives a friendly error when the API proxy returns a non-JSON server error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<html>Bad Gateway</html>", { status: 502, headers: { "Content-Type": "text/html" } }),
    );
    await expect(api.getSession()).rejects.toMatchObject({
      status: 502,
      code: "SERVICE_UNAVAILABLE",
      message: "The service is temporarily unavailable. Please try again shortly.",
    });
  });
});
