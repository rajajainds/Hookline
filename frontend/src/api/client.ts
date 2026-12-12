import type { ApiErrorBody } from "./types";

const BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  requestId: string | null;

  constructor(
    status: number,
    code: string,
    message: string,
    fields: Record<string, string> = {},
    requestId: string | null = null,
  ) {
    super(requestId ? `${message} (ref: ${requestId})` : message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.requestId = requestId;
  }
}

const REQUEST_TIMEOUT_MS = 12_000;

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let timeoutController: AbortController | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let signal = init.signal;
  if (!signal && typeof AbortController !== "undefined") {
    timeoutController = new AbortController();
    signal = timeoutController.signal;
    timeoutId = setTimeout(() => timeoutController?.abort(), REQUEST_TIMEOUT_MS);
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      signal,
      credentials: init.credentials ?? "include",
      headers,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError(408, "timeout", "Request timed out — check your connection.");
    }
    throw new ApiError(0, "network_error", "Network connection lost — check your internet.");
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }

  if (!response) {
    throw new ApiError(500, "http_error", "No response received.");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const rid = response.headers?.get?.("x-request-id") ?? null;
    const body = data as Partial<ApiErrorBody> | null;
    if (body?.error) {
      throw new ApiError(
        response.status,
        body.error.code,
        body.error.message,
        body.error.fields ?? {},
        rid,
      );
    }
    throw new ApiError(
      response.status,
      "http_error",
      response.statusText || "Request failed",
      {},
      rid,
    );
  }

  return data as T;
}
