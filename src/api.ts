// Session and CSRF tokens are held strictly in memory (never localStorage/sessionStorage)
let memoryToken: string | null = null;
let memoryCsrfToken: string | null = null;

export function setAuthTokens(token: string | null, csrfToken: string | null): void {
  memoryToken = token;
  memoryCsrfToken = csrfToken;
}

export function clearAuthTokens(): void {
  memoryToken = null;
  memoryCsrfToken = null;
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };

  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }
  if (method !== 'GET' && method !== 'HEAD' && memoryCsrfToken) {
    headers['X-CSRF-Token'] = memoryCsrfToken;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method,
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    let message = `Erro HTTP ${res.status}`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload?.error) message = payload.error;
    } catch {
      // Fallback to default status message
    }
    throw new Error(message);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function apiDownloadBlob(url: string, filename: string): Promise<void> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }
  const res = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    let message = `Erro HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Ignore parse failure
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
