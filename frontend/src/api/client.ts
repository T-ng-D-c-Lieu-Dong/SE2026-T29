const REQUEST_TIMEOUT_MS = 10_000;
export const RETRY_DELAYS_MS = [300, 900] as const;

export interface ApiErrorInit {
  status: number;
  detail?: string;
  /** Machine-readable reason, for errors that share a status with another one. */
  code?: string;
  traceId?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail?: string;
  readonly code?: string;
  readonly traceId?: string;

  constructor(message: string, init: ApiErrorInit) {
    super(message);
    this.name = "ApiError";
    this.status = init.status;
    this.detail = init.detail;
    this.code = init.code;
    this.traceId = init.traceId;
  }
}

/** The slot was taken by someone else; the only 409 without a code. */
export class ConflictError extends ApiError {
  constructor(traceId?: string) {
    super("Giờ khám này vừa có người đặt. Hãy chọn giờ khác.", {
      status: 409,
      detail: "slot_already_booked",
      traceId,
    });
    this.name = "ConflictError";
  }
}

/** No session, or it has ended. */
export class UnauthorizedError extends ApiError {
  constructor(message: string, traceId?: string) {
    super(message, { status: 401, detail: "unauthorized", traceId });
    this.name = "UnauthorizedError";
  }
}

export class BookingLimitError extends ApiError {
  constructor(traceId?: string) {
    super("Bạn đã có đủ số lịch hẹn sắp tới được phép. Hãy huỷ bớt một lịch rồi đặt lại.", {
      status: 409,
      detail: "booking_limit_reached",
      traceId,
    });
    this.name = "BookingLimitError";
  }
}

export class RateLimitError extends ApiError {
  constructor(traceId?: string) {
    super("Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.", {
      status: 429,
      detail: "rate_limited",
      traceId,
    });
    this.name = "RateLimitError";
  }
}

// What the API's other 409 codes mean for the person using the page.
const CONFLICT_MESSAGES: Record<string, string> = {
  patient_time_conflict: "Bạn đã có một lịch khám khác trùng giờ này.",
  specialty_daily_limit: "Mỗi ngày bạn chỉ đặt được một lịch cho mỗi chuyên khoa.",
  doctor_unavailable: "Bác sĩ nghỉ vào giờ này. Hãy chọn giờ khác.",
  cancellation_closed: "Đã quá hạn huỷ lịch này. Vui lòng gọi phòng khám nếu không đến được.",
  check_in_closed: "Lịch này đang ngoài khung giờ check-in.",
  no_show_too_early: "Bệnh nhân vẫn có thể đến, chưa đánh dấu vắng được.",
  invalid_status: "Trạng thái lịch đã thay đổi. Hãy tải lại danh sách.",
  email_taken: "Email này đã được đăng ký.",
  catalog_conflict: "Mã chuyên khoa này đã có. Hãy chọn mã khác.",
  room_taken: "Mã phòng này đã có. Hãy chọn mã khác.",
  room_in_use: "Phòng đang có bác sĩ nên không xoá được. Hãy đóng phòng.",
  room_closed: "Phòng này đã đóng. Hãy chọn phòng khác.",
  medicine_taken: "Đã có thuốc cùng tên và hàm lượng này.",
  medicine_inactive: "Có thuốc trong đơn phòng khám đã ngừng dùng. Hãy chọn thuốc khác.",
  visit_not_completed: "Chỉ kê đơn cho lượt đã khám xong.",
  prescription_dispensed: "Đơn thuốc đã phát nên không sửa hay phát lại được.",
};

// Other refusals the page explains in its own words, by their code.
const ERROR_CODE_MESSAGES: Record<string, string> = {
  wrong_password: "Mật khẩu hiện tại không đúng.",
};

export class NetworkError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "NetworkError";
    this.cause = cause;
  }
}

export interface ErrorDescription {
  message: string;
  traceId?: string;
}

export function describeError(error: unknown): ErrorDescription {
  if (error instanceof ApiError) {
    return error.traceId === undefined
      ? { message: error.message }
      : { message: error.message, traceId: error.traceId };
  }
  if (error instanceof Error && error.message) {
    return { message: error.message };
  }
  return { message: "Đã xảy ra lỗi không xác định" };
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function traceIdFrom(response: Response): string | undefined {
  const header = response.headers.get("traceparent");
  if (!header) {
    return undefined;
  }
  const match = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i.exec(header.trim());
  return match?.[1];
}

interface ErrorBody {
  detail?: string;
  /** Machine-readable reason, for errors that share a status with another one. */
  code?: string;
  /** Fields a 422 rejected. */
  fields?: string[];
  /** The medicines a prescription needs more of than the pharmacy has. */
  lacking?: StockShortage[];
}

interface StockShortage {
  name: string;
  strength: string | null;
  unit: string;
  needed: number;
  in_stock: number;
}

/** "Không đủ thuốc để phát: Amoxicillin 250 mg cần 20, còn 4 viên." */
function stockShortMessage(lacking: StockShortage[]): string {
  const lines = lacking.map((item) => {
    const name = item.strength ? `${item.name} ${item.strength}` : item.name;
    return `${name} cần ${item.needed}, còn ${item.in_stock} ${item.unit}`;
  });
  return `Không đủ thuốc để phát: ${lines.join("; ")}. Hãy nhập kho rồi phát lại.`;
}

function invalidFields(detail: unknown[]): string[] {
  return detail.flatMap((error) => {
    const loc = (error as { loc?: unknown }).loc;
    const field = Array.isArray(loc) ? loc[loc.length - 1] : undefined;
    return typeof field === "string" ? [field] : [];
  });
}

async function readErrorBody(response: Response): Promise<ErrorBody> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null) {
      return {};
    }
    const { detail, code, lacking } = body as {
      detail?: unknown;
      code?: unknown;
      lacking?: unknown;
    };
    return {
      ...(typeof detail === "string" ? { detail } : {}),
      ...(Array.isArray(detail) ? { fields: invalidFields(detail) } : {}),
      ...(typeof code === "string" ? { code } : {}),
      ...(Array.isArray(lacking) ? { lacking: lacking as StockShortage[] } : {}),
    };
  } catch {
    return {};
  }
}

async function performFetch<T>(path: string, init: RequestInit): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const externalSignal = init.signal;
  const onExternalAbort = () => {
    controller.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    let response: Response;
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    try {
      // The session cookie (HttpOnly) goes along with every same-origin request.
      response = await fetch(path, {
        ...init,
        headers,
        credentials: "same-origin",
        signal: controller.signal,
      });
    } catch (error) {
      const timeout = timedOut;
      throw new NetworkError(
        timeout ? "Yêu cầu quá thời gian chờ" : "Không kết nối được tới máy chủ",
        error,
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    if (!response.ok) {
      const { detail, code, fields, lacking } = await readErrorBody(response);
      const traceId = traceIdFrom(response);
      if (response.status === 401) {
        throw new UnauthorizedError(
          detail === "Email or password is incorrect"
            ? "Email hoặc mật khẩu không đúng."
            : "Bạn cần đăng nhập để tiếp tục.",
          traceId,
        );
      }
      if (response.status === 409) {
        if (code === undefined) {
          throw new ConflictError(traceId);
        }
        if (code === "booking_limit_reached") {
          throw new BookingLimitError(traceId);
        }
        const message =
          code === "stock_short" && lacking !== undefined && lacking.length > 0
            ? stockShortMessage(lacking)
            : (CONFLICT_MESSAGES[code] ?? detail ?? "Yêu cầu bị từ chối.");
        throw new ApiError(message, {
          status: 409,
          code,
          ...(detail === undefined ? {} : { detail }),
          ...(traceId === undefined ? {} : { traceId }),
        });
      }
      if (response.status === 429) {
        // Nginx limits requests per client address; retrying at once only extends the wait.
        throw new RateLimitError(traceId);
      }
      if (response.status === 422 && fields !== undefined) {
        throw new ApiError(`Thông tin chưa hợp lệ: ${fields.join(", ")}.`, {
          status: 422,
          ...(traceId === undefined ? {} : { traceId }),
        });
      }
      const known = code === undefined ? undefined : ERROR_CODE_MESSAGES[code];
      throw new ApiError(known ?? detail ?? `Máy chủ trả về lỗi ${response.status}`, {
        status: response.status,
        ...(detail === undefined ? {} : { detail }),
        ...(code === undefined ? {} : { code }),
        ...(traceId === undefined ? {} : { traceId }),
      });
    }

    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError("Phản hồi không hợp lệ từ máy chủ", { status: response.status });
    }
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * Fetch JSON from the API.
 *
 * Only idempotent GET requests are retried, and only for network failures or 5xx
 * responses. Retries use a short, bounded backoff so a failing backend cannot keep
 * the UI waiting indefinitely.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const maxRetries = method === "GET" ? RETRY_DELAYS_MS.length : 0;
  let attempt = 0;

  for (;;) {
    try {
      return await performFetch<T>(path, init);
    } catch (error) {
      const retryable =
        error instanceof NetworkError || (error instanceof ApiError && error.status >= 500);
      if (!retryable || attempt >= maxRetries) {
        throw error;
      }
      const delay = RETRY_DELAYS_MS[attempt] ?? 0;
      attempt += 1;
      await sleep(delay);
    }
  }
}
