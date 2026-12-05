import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, NETWORK_MESSAGE, request } from "./client";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  return new Response(JSON.stringify(body), { ...init, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api client", () => {
  it("parses a successful JSON response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ok: true })));
    await expect(request<{ ok: boolean }>("/api/demo")).resolves.toEqual({
      ok: true,
    });
  });

  it("maps HTTP errors to ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          { detail: "boom" },
          { status: 400, headers: { "x-request-id": "req-1" } },
        ),
      ),
    );
    await expect(request("/api/demo")).rejects.toMatchObject({
      name: "ApiError",
      message: "boom",
      status: 400,
      requestId: "req-1",
    });
  });

  it("uses a friendly message when the server is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    await expect(request("/api/demo")).rejects.toMatchObject({
      name: "ApiError",
      message: NETWORK_MESSAGE,
      status: 0,
    });
    await expect(request("/api/demo")).rejects.toBeInstanceOf(ApiError);
  });
});
