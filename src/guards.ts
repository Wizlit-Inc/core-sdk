const RSC_PREFETCH_HEADERS = ['RSC', 'Next-Router-Prefetch', 'Next-Router-State-Tree'] as const;
const EXPLICIT_ORIGIN_PATTERN = /^(?:https?:)?\/\//i;

const UNCONDITIONAL_BYPASS_API_PREFIXES = [
  '/api/link-preview',
  '/api/embed-preview',
  '/api/image-proxy',
  '/api/auth/logout',
] as const;

const AUTH_STATUS_BYPASS_PREFIXES = [
  '/api/auth/me',
  '/api/auth/refresh',
  '/api/auth/sync',
  '/api/auth/session',
] as const;

export function normalizeBaseUrl(url?: string): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim().replace(/\/+$/, '');
  return trimmed || undefined;
}

export function isLocalBrowser(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function getBrowserOrigin(): string | undefined {
  if (typeof window === 'undefined' || !window.location) return undefined;
  const origin = window.location.origin;
  if (origin && origin !== 'null') return origin;
  return undefined;
}

export function hasRscQuery(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, 'http://wizlit.local');
    if (parsed.searchParams.has('_rsc')) return true;
  } catch {
    // fallback regex check below
  }
  return /[?&]_rsc(?:=|&|$)/i.test(url);
}

export function hasRscOrPrefetchHeader(input: RequestInfo | URL, init?: RequestInit): boolean {
  const checkHeaders = (rawHeaders?: HeadersInit): boolean => {
    if (!rawHeaders) return false;
    try {
      const headers = new Headers(rawHeaders);
      return RSC_PREFETCH_HEADERS.some((name) => headers.has(name));
    } catch {
      return false;
    }
  };
  if (checkHeaders(init?.headers)) return true;
  if (typeof Request !== 'undefined' && input instanceof Request && checkHeaders(input.headers)) {
    return true;
  }
  return false;
}

export function isSignalAborted(input: RequestInfo | URL, init?: RequestInit): boolean {
  if (init?.signal?.aborted) return true;
  if (typeof Request !== 'undefined' && input instanceof Request && input.signal?.aborted) {
    return true;
  }
  return false;
}

function matchesConfiguredApiBase(url: string, apiBaseUrl?: string): boolean {
  const normalizedBase = normalizeBaseUrl(apiBaseUrl);
  if (!normalizedBase) return false;

  const baseForParse = getBrowserOrigin() || 'http://wizlit.local';
  try {
    const parsedTarget = new URL(url, baseForParse);
    const parsedBase = new URL(normalizedBase, baseForParse);
    if (parsedTarget.origin !== parsedBase.origin) return false;
    const basePath = parsedBase.pathname.replace(/\/+$/, '');
    if (!basePath) return true;
    return parsedTarget.pathname === basePath || parsedTarget.pathname.startsWith(`${basePath}/`);
  } catch {
    if (url === normalizedBase) return true;
    if (!url.startsWith(normalizedBase)) return false;
    const nextChar = url.charAt(normalizedBase.length);
    return nextChar === '/' || nextChar === '?' || nextChar === '#';
  }
}

function extractLowerPathname(url: string): string {
  try {
    return new URL(url, 'http://wizlit.local').pathname.toLowerCase();
  } catch {
    return url.split(/[?#]/, 1)[0].toLowerCase();
  }
}

function matchesPathSegment(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isBackendApiUrl(url: string, apiBaseUrl?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed || hasRscQuery(trimmed)) return false;

  if (matchesConfiguredApiBase(trimmed, apiBaseUrl)) {
    return true;
  }

  const hasExplicitOrigin = EXPLICIT_ORIGIN_PATTERN.test(trimmed);
  const browserOrigin = getBrowserOrigin();

  if (hasExplicitOrigin) {
    if (!browserOrigin) return false;
    try {
      const parsed = new URL(trimmed, browserOrigin);
      if (parsed.origin !== browserOrigin) return false;
      return parsed.pathname === '/api' || parsed.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  }

  try {
    const parsed = new URL(trimmed, browserOrigin || 'http://wizlit.local');
    if (browserOrigin && parsed.origin !== browserOrigin) return false;
    return parsed.pathname === '/api' || parsed.pathname.startsWith('/api/');
  } catch {
    return trimmed === '/api' || trimmed.startsWith('/api/') || trimmed.startsWith('/api?');
  }
}

export function shouldBypassUrl(url: string, status: number, method = 'GET'): boolean {
  if (!url) return false;
  if (hasRscQuery(url)) return true;

  const pathname = extractLowerPathname(url);
  if (
    pathname.includes('/_next/') ||
    pathname.includes('/__nextjs') ||
    pathname === '/health' ||
    pathname.endsWith('/health') ||
    matchesPathSegment(pathname, '/actuator/health') ||
    pathname === '/favicon.ico' ||
    UNCONDITIONAL_BYPASS_API_PREFIXES.some((prefix) => matchesPathSegment(pathname, prefix))
  ) {
    return true;
  }

  if (AUTH_STATUS_BYPASS_PREFIXES.some((prefix) => matchesPathSegment(pathname, prefix))) {
    if (status === 0 || status === 401 || status === 403) {
      return true;
    }
  }

  return method.toUpperCase() === 'HEAD';
}
