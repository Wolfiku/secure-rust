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

let ahead = 0;

/** Deadlines must not depend on a wrong clock in this device. */
export const serverNow = (): number => Date.now() + ahead;

export async function request(
  method: string,
  path: string,
  {
    body,
    signal,
    headers,
  }: {
    body?: string | undefined;
    signal?: AbortSignal | undefined;
    headers?: Record<string, string> | undefined;
  } = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body }),
      ...(signal && { signal }),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new OfflineError();
  }
  const date = Date.parse(response.headers.get('date') ?? '');
  if (date) {
    const difference = date - Date.now();
    // The header knows only whole seconds, which must not shake the order of what happens here.
    ahead = Math.abs(difference) < 5000 ? 0 : difference;
  }
  if (response.ok) return response;
  throw failure(path, response.status, await response.text().catch(() => ''));
}

/** Turns an answer without success into the error behind it. */
function failure(path: string, status: number, text: string): Error {
  let details: Record<string, unknown> = {};
  try {
    details = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Not from our server.
  }
  // A proxy in front of a stopped server answers without our error format.
  if (typeof details.error !== 'string') {
    if (status >= 502 && status <= 504) return new OfflineError();
    return new ApiError(status, status === 413 ? 'too_large' : 'internal');
  }
  const error = new ApiError(status, details.error, details);
  if (error.code === 'signed_out' || (error.code === 'blocked' && path !== '/login')) {
    ended(error.code);
  }
  return error;
}

/** Sends one encrypted block. Only the older interface reports how far an upload has come. */
export function putBytes(
  path: string,
  data: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
  progress: (bytes: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const stop = () => request.abort();
    request.open('PUT', `/api${path}`);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.upload.onprogress = (event) => progress(event.loaded);
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(failure(path, request.status, request.responseText));
    };
    request.onerror = () => reject(new OfflineError());
    request.onabort = () => reject(signal.reason as Error);
    request.onloadend = () => signal.removeEventListener('abort', stop);
    signal.addEventListener('abort', stop);
    request.send(data);
  });
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await request(method, path, {
    body: body === undefined ? undefined : JSON.stringify(body),
  });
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
