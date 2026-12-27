// Token lives strictly in JS memory (never localStorage/sessionStorage).
// Session persistence across reloads is handled by the HttpOnly SameSite=None Secure Partitioned cookie.
let memoryToken: string | null = null;

export function setMemoryToken(token: string | null): void {
  memoryToken = token;
}

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string[] | undefined>;
  constructor(message: string, status: number, fields?: Record<string, string[] | undefined>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'SalonLedger');
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.headers.get('content-type')?.includes('text/plain')) {
    const text = await res.text();
    if (!res.ok) throw new ApiError(text || 'Request failed', res.status);
    return text as unknown as T;
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      typeof data['error'] === 'string' ? data['error'] : 'Request failed. Please try again.',
      res.status,
      data['fields'] as Record<string, string[] | undefined> | undefined
    );
  }
  return data as T;
}
