export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;
  readonly requestId: string;

  constructor(
    message: string,
    options: {
      status?: number;
      payload?: unknown;
      requestId?: string;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "ApiError";
    this.status = options.status ?? 0;
    this.payload = options.payload;
    this.requestId = options.requestId ?? "";
  }
}

export const NETWORK_MESSAGE =
  "Cannot reach the local server. It may be stopped or restarting.";

function detailOf(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const detail = (data as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) =>
        item && typeof item === "object"
          ? String((item as { msg?: unknown }).msg ?? JSON.stringify(item))
          : String(item),
      )
      .join("; ");
  }
  if (detail) return JSON.stringify(detail);
  return fallback;
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { detail: text };
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const init: RequestInit = {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers,
    signal: options.signal,
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (cause) {
    if (cause instanceof Error && cause.name === "AbortError") throw cause;
    throw new ApiError(NETWORK_MESSAGE, { cause });
  }

  const data = await parseBody(response);
  if (!response.ok) {
    throw new ApiError(detailOf(data, response.statusText), {
      status: response.status,
      payload: data,
      requestId: response.headers.get("x-request-id") ?? "",
    });
  }
  return data as T;
}

export const api = {
  get<T>(path: string, signal?: AbortSignal): Promise<T> {
    return request<T>(path, { signal });
  },
  post<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, { method: "POST", body: body ?? {} });
  },
  put<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, { method: "PUT", body: body ?? {} });
  },
};
