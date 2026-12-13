import { isIntegrityLockedDown, verifyAttributionIntegrity } from './branding';

let memoryToken: string | null = null;

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  if (isIntegrityLockedDown()) {
    throw new Error('System halted: core attribution integrity check failed.');
  }
  verifyAttributionIntegrity();

  const token = getAuthToken();
  const headers = new Headers(init.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'SourceTrace');
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });
}

export async function readJsonSafe<T = Record<string, unknown>>(res: Response): Promise<T> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as T;
  } catch {
    const trimmed = raw.trim();
    if (trimmed.startsWith('<')) {
      throw new Error(
        `Server returned an HTML page (HTTP ${res.status}) instead of JSON. Please check your sign-in session or file size and try again.`,
      );
    }
    throw new Error(trimmed || `Unexpected response (HTTP ${res.status}).`);
  }
}
