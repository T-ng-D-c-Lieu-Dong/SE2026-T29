import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiFetch,
  ApiError,
  BookingLimitError,
  ConflictError,
  NetworkError,
  RateLimitError,
  RETRY_DELAYS_MS,
} from "./client";
import { browserUserId } from "./identity";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function abortableFetch(): typeof fetch {
  return vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      signal?.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
  }) as unknown as typeof fetch;
}

describe("apiFetch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("maps HTTP 409 to ConflictError with the server detail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "slot taken" }, 409)));

    await expect(apiFetch("/api/appointments", { method: "POST" })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("maps a 409 with code booking_limit_reached to BookingLimitError, not a slot conflict", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            detail: "One identity may hold at most 5 upcoming bookings",
            code: "booking_limit_reached",
          },
          409,
        ),
      ),
    );

    const error = await apiFetch("/api/appointments", { method: "POST" }).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(BookingLimitError);
    expect(error).not.toBeInstanceOf(ConflictError);
    expect((error as ApiError).message).toBe(
      "Bạn đã có đủ số lịch hẹn sắp tới được phép. Hãy huỷ bớt một lịch rồi đặt lại.",
    );
  });

  it("maps HTTP 429 to RateLimitError and does not retry it, even for GET", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { detail: "Too many requests from this address, retry later", code: "rate_limited" },
          429,
          { "Retry-After": "10" },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const error = await apiFetch("/api/slots?date=2026-12-12").catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as ApiError).message).toBe(
      "Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends the browser's identity, which the API uses to scope appointments", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/api/appointments");

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get("X-User-Id")).toBe(browserUserId());
  });

  it("keeps an identity the caller sets explicitly", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/api/appointments", { headers: { "X-User-Id": "e2e-user" } });

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get("X-User-Id")).toBe("e2e-user");
  });

  it("exposes the trace id from the traceparent response header", async () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ detail: "boom" }, 500, {
          traceparent: `00-${traceId}-00f067aa0ba902b7-01`,
        }),
      ),
    );

    const error = await apiFetch("/api/appointments", { method: "POST" }).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).traceId).toBe(traceId);
    expect((error as ApiError).status).toBe(500);
  });

  it("retries idempotent GET requests on network errors with bounded backoff", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValueOnce(jsonResponse({ release: "v1" }));
    vi.stubGlobal("fetch", fetchMock);

    const request = apiFetch<{ release: string }>("/api/version");
    const settled = expect(request).resolves.toEqual({ release: "v1" });

    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]);
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[1]);
    await settled;

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never retries POST requests", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("network down"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      apiFetch("/api/appointments", { method: "POST", body: JSON.stringify({}) }),
    ).rejects.toBeInstanceOf(NetworkError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports a timeout as NetworkError when the request hangs", async () => {
    vi.stubGlobal("fetch", abortableFetch());

    const request = apiFetch("/api/appointments", { method: "POST" });
    const settled = expect(request).rejects.toMatchObject({
      name: "NetworkError",
      message: "Yêu cầu quá thời gian chờ",
    });

    await vi.advanceTimersByTimeAsync(10_000);
    await settled;
  });

  it("returns undefined for 204 responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));

    await expect(apiFetch("/api/appointments/abc", { method: "DELETE" })).resolves.toBeUndefined();
  });
});
