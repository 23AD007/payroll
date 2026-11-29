export type ApiResult<T = unknown> = { data: T; status: number };

export class ApiError extends Error {
  readonly status: number;
  readonly details: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  if (!path.startsWith('/api/')) {
    throw new Error(`Only same-origin /api routes are supported; received: ${path}`);
  }
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? { Accept: 'application/json' } : {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });

  const contentType = response.headers.get('content-type') || '';
  const payload = response.status === 204
    ? undefined
    : contentType.includes('application/json')
      ? await response.json().catch(() => undefined)
      : await response.text().catch(() => undefined);

  if (!response.ok) {
    const message = payload && typeof payload === 'object'
      ? String((payload as { error?: string; message?: string }).error || (payload as { message?: string }).message || `Request failed (${response.status})`)
      : typeof payload === 'string' && payload
        ? payload
        : `Request failed (${response.status})`;
    throw new ApiError(response.status, message, payload);
  }
  return { data: payload as T, status: response.status };
}

export const api = {
  get: <T = unknown>(path: string) => request<T>('GET', path),
  post: <T = unknown>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T = unknown>(path: string, body?: unknown) => request<T>('PUT', path, body),
  patch: <T = unknown>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  delete: <T = unknown>(path: string) => request<T>('DELETE', path),
};
