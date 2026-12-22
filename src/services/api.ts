export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'https://mumu.undo.it'
).replace(/\/$/, '');

const TOKEN_STORAGE_KEY = 'mumu_auth_token';
export const AUTH_CHANGED_EVENT = 'mumu-auth-changed';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: { token } }));
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  if (url.startsWith('/')) {
    return `${API_BASE_URL}${url}`;
  }
  return `${API_BASE_URL}/${url}`;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const url = path.startsWith('http')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? path : '/' + path}`;

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const text = await response.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }

  return data as T;
}

export async function apiUpload(
  bucket: 'audio-files' | 'cover-art' | 'artist-images',
  file: Blob | File,
  fileName?: string,
  folder?: string
): Promise<string> {
  const form = new FormData();
  const finalName =
    fileName || (file instanceof File ? file.name : `upload-${Date.now()}.bin`);
  form.append('file', file, finalName);

  const query = folder ? `?folder=${encodeURIComponent(folder)}` : '';
  const res = await apiFetch<{ url: string }>(`/api/upload/${bucket}${query}`, {
    method: 'POST',
    body: form,
  });

  return resolveMediaUrl(res.url) || res.url;
}
