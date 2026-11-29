// Typed fetch layer over the FastAPI backend. Base is the relative "/api" prefix so the
// same code works in dev (Vite proxies /api → :8001) and behind a single origin in prod.
const BASE = "/api";

export interface ApiErrorBody {
  detail?: unknown;
  errors?: { field: string; message: string }[];
  request_id?: string;
}

// Fields are declared, not constructor parameter properties: tsconfig sets
// erasableSyntaxOnly, which rejects `constructor(readonly status: number)`.
export class ApiError extends Error {
  status: number;
  body: ApiErrorBody | null;
  requestId: string;

  constructor(status: number, body: ApiErrorBody | null, requestId = "") {
    super(`request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.requestId = requestId || body?.request_id || "";
  }
}

export interface ApiResult<T> {
  data: T;
  requestId: string;
}

type JsonBody = unknown;

// Clerk session token provider, installed by AuthBridge during render.
let tokenGetter: (() => Promise<string | null>) | null = null;
export function setTokenGetter(fn: (() => Promise<string | null>) | null): void {
  tokenGetter = fn;
}

export async function send<T>(method: string, path: string, body?: JsonBody): Promise<ApiResult<T>> {
  if (method !== "GET" && typeof navigator !== "undefined" && !navigator.onLine) {
    throw new ApiError(0, { detail: "Jesteś offline — zapis został zablokowany. Połącz się z internetem i spróbuj ponownie." });
  }
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = tokenGetter ? await tokenGetter() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, { detail: "Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie." });
  }
  const requestId = res.headers.get("X-Request-ID") ?? "";

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, errBody, requestId);
  }

  if (res.status === 204) return { data: undefined as T, requestId };
  return { data: (await res.json()) as T, requestId };
}

// The response type is yours to declare: nothing infers across the Python boundary, so a
// TS interface here mirrors the endpoint's Pydantic model by hand — keep the two in sync.
export const apiGet = async <T>(path: string) => (await send<T>("GET", path)).data;
export const apiPost = async <T>(path: string, body?: JsonBody) => (await send<T>("POST", path, body ?? null)).data;
export const apiPut = async <T>(path: string, body?: JsonBody) => (await send<T>("PUT", path, body ?? null)).data;
export const apiPatch = async <T>(path: string, body?: JsonBody) => (await send<T>("PATCH", path, body ?? null)).data;
export const apiDelete = async <T>(path: string) => (await send<T>("DELETE", path)).data;

const STATUS_FALLBACK: Record<number, string> = {
  0: "Brak połączenia z serwerem",
  401: "Sesja wygasła — zaloguj się ponownie",
  403: "Brak uprawnień do tej operacji",
  404: "Nie znaleziono zasobu",
  409: "Konflikt danych — odśwież i spróbuj ponownie",
  422: "Nieprawidłowe dane",
  500: "Wewnętrzny błąd serwera",
};

export function describeError(err: unknown): { message: string; details: string; requestId: string; status: number } {
  if (err instanceof ApiError) {
    const detail = err.body?.detail;
    const message = typeof detail === "string" ? detail : STATUS_FALLBACK[err.status] ?? `Błąd ${err.status}`;
    const details = (err.body?.errors ?? []).map((e) => `${e.field}: ${e.message}`).join("; ");
    return { message, details, requestId: err.requestId, status: err.status };
  }
  return { message: "Nieoczekiwany błąd aplikacji", details: err instanceof Error ? err.message : "", requestId: "", status: -1 };
}
