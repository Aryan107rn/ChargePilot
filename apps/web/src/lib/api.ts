import type { ApiErrorBody } from '@chargepilot/shared';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.status = status;
    this.code = body.code;
    this.details = body.details;
  }
}

let refreshSession: (() => Promise<boolean>) | undefined;
export function registerSessionRefresh(fn: () => Promise<boolean>): void { refreshSession = fn; }

let accessTokenGetter: () => string | null = () => null;
export function registerAccessTokenGetter(fn: () => string | null): void {
  accessTokenGetter = fn;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const token = accessTokenGetter();
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
    signal: options.signal ?? AbortSignal.timeout(90_000),
  });

  if (res.status === 401 && !retried && !path.startsWith('/auth/') && refreshSession && await refreshSession()) {
    return apiFetch<T>(path, options, true);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const data = (await res.json().catch(() => null)) as ApiErrorBody | T | null;
  if (!res.ok) {
    const errBody: ApiErrorBody =
      data && typeof data === 'object' && 'message' in data
        ? (data as ApiErrorBody)
        : { code: 'HTTP_ERROR', message: `Request failed with status ${res.status}` };
    throw new ApiError(res.status, errBody);
  }
  if (data === null) throw new ApiError(502, { code: 'INVALID_RESPONSE', message: 'The server returned an incomplete response. Please try again.' });
  return data as T;
}
