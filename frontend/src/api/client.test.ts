import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiFetch,
  ApiError,
  BookingLimitError,
  ConflictError,
  NetworkError,
  RateLimitError,
  RETRY_DELAYS_MS,
  UnauthorizedError,
} from "./client";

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

  it("maps a 409 without a code to ConflictError: the slot was taken", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "slot taken" }, 409)));

    const error = await apiFetch("/api/visits", { method: "POST" }).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ApiError).message).toBe("Giờ khám này vừa có người đặt. Hãy chọn giờ khác.");
  });

  it("explains the other 409s by their code and keeps the code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            detail: "You already have a visit in this specialty on that day",
            code: "specialty_daily_limit",
          },
          409,
        ),
      ),
    );

    const error = await apiFetch("/api/visits", { method: "POST" }).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(ConflictError);
    expect((error as ApiError).code).toBe("specialty_daily_limit");
    expect((error as ApiError).message).toBe(
      "Mỗi ngày bạn chỉ đặt được một lịch cho mỗi chuyên khoa.",
    );
  });

  it("says a wrong current password in Vietnamese, as a 400 and not a sign-out", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { detail: "The current password is incorrect", code: "wrong_password" },
            400,
          ),
        ),
    );

    const error = await apiFetch("/api/me/password", { method: "POST" }).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(UnauthorizedError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).code).toBe("wrong_password");
    expect((error as ApiError).message).toBe("Mật khẩu hiện tại không đúng.");
  });

  it("names the medicines a prescription lacks from the 409 body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            detail: "Not enough stock for: Amoxicillin 250 mg",
            code: "stock_short",
            lacking: [
              {
                medicine_id: "m-2",
                name: "Amoxicillin",
                strength: "250 mg",
                unit: "viên",
                needed: 20,
                in_stock: 4,
              },
              {
                medicine_id: "m-3",
                name: "Oresol",
                strength: null,
                unit: "gói",
                needed: 3,
                in_stock: 0,
              },
            ],
          },
          409,
        ),
      ),
    );

    const error = await apiFetch("/api/admin/prescriptions/p-1/dispense", {
      method: "POST",
    }).catch((reason: unknown) => reason);

    expect((error as ApiError).code).toBe("stock_short");
    expect((error as ApiError).message).toBe(
      "Không đủ thuốc để phát: Amoxicillin 250 mg cần 20, còn 4 viên; Oresol cần 3, còn 0 gói. Hãy nhập kho rồi phát lại.",
    );
  });

  it("maps 401 to UnauthorizedError and says when the password was wrong", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ detail: "Email or password is incorrect" }, 401))
        .mockResolvedValueOnce(jsonResponse({ detail: "Sign in required" }, 401)),
    );

    const login = await apiFetch("/api/auth/login", { method: "POST" }).catch(
      (reason: unknown) => reason,
    );
    const me = await apiFetch("/api/auth/me").catch((reason: unknown) => reason);

    expect(login).toBeInstanceOf(UnauthorizedError);
    expect((login as ApiError).message).toBe("Email hoặc mật khẩu không đúng.");
    expect((me as ApiError).message).toBe("Bạn cần đăng nhập để tiếp tục.");
  });

  it("names the fields a 422 rejected", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            detail: [
              { type: "string_too_short", loc: ["body", "password"], msg: "too short" },
              { type: "string_pattern_mismatch", loc: ["body", "phone"], msg: "bad" },
            ],
          },
          422,
        ),
      ),
    );

    const error = await apiFetch("/api/auth/register", { method: "POST" }).catch(
      (reason: unknown) => reason,
    );

    expect((error as ApiError).message).toBe("Thông tin chưa hợp lệ: password, phone.");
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

    const error = await apiFetch("/api/doctors/abc/slots?date=2026-12-12").catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as ApiError).message).toBe(
      "Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends the session cookie and no identity header of its own", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/api/visits");

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).has("X-User-Id")).toBe(false);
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
