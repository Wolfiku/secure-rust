export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

/** The request never reached the server or the answer never came back. */
export class OfflineError extends Error {
  constructor() {
    super('offline');
    this.name = 'OfflineError';
  }
}

type Listener = (code: 'signed_out' | 'blocked') => void;
let ended: Listener = () => {};

/** Any request can be the one that learns about a session ended elsewhere. */
export const onSessionEnd = (listener: Listener): void => {
  ended = listener;
};

export async function request(
  method: string,
  path: string,
  body?: BodyInit | null,
  type = 'application/json',
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body !== undefined && body !== null && { body, headers: { 'Content-Type': type } }),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    throw new OfflineError();
  }
  if (response.ok) return response;
  const details = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  // A proxy in front of a stopped server answers without our error format.
  if (typeof details.error !== 'string') {
    if (response.status >= 502 && response.status <= 504) throw new OfflineError();
    throw new ApiError(response.status, response.status === 413 ? 'too_large' : 'internal');
  }
  const error = new ApiError(response.status, details.error, details);
  if (error.code === 'signed_out' || (error.code === 'blocked' && path !== '/login')) {
    ended(error.code);
  }
  throw error;
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await request(method, path, body === undefined ? null : JSON.stringify(body));
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new OfflineError();
  }
}

export const api = {
  get: <T>(path: string) => json<T>('GET', path),
  post: <T = undefined>(path: string, body: unknown = {}) => json<T>('POST', path, body),
  delete: (path: string) => json<undefined>('DELETE', path),
};
