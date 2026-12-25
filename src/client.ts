import {
  AxiosErrorLike,
  AxiosHeadersLike,
  ExtractProblemOptions,
  InvalidParam,
  WizlitProblemDetail,
  WizlitProblemError,
  WizlitProblemVariant,
  WizlitRequestInit,
  WizlitSdkConfig,
} from './types';
import { wizlitErrorBus } from './event-bus';
import { formatShortErrorMessage, isServerTraceId } from './format';
import {
  hasRscOrPrefetchHeader,
  hasRscQuery,
  isBackendApiUrl as isBackendApiUrlWithBase,
  isLocalBrowser,
  isSignalAborted,
  normalizeBaseUrl,
  shouldBypassUrl,
} from './guards';

export { shouldBypassUrl } from './guards';

const VALID_VARIANTS = new Set<WizlitProblemVariant>(['error', 'warning', 'info', 'default', 'success']);
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const CTRL_CHAR_PATTERN = /[\r\n\x00-\x1f\x7f]/;
const internalBypassInits = new WeakSet<object>();

function sanitizeRequestId(value?: unknown): string | undefined {
  if (typeof value !== 'string' || CTRL_CHAR_PATTERN.test(value)) return undefined;
  const trimmed = value.trim();
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : undefined;
}

function readHeaderValue(headers: Headers, lowerName: string): string | undefined {
  const val = headers.get(lowerName);
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed !== '' ? trimmed : undefined;
}

function pickServerTraceId(...candidates: Array<unknown>): string {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (isServerTraceId(trimmed)) {
        return trimmed;
      }
    }
  }
  return '';
}

function readEnv(key: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[key];
}

let sdkConfig: WizlitSdkConfig = {
  authUrl: normalizeBaseUrl(readEnv('NEXT_PUBLIC_AUTH_URL') || readEnv('REACT_APP_AUTH_URL')),
  apiBaseUrl: normalizeBaseUrl(readEnv('NEXT_PUBLIC_GATEWAY_URL') || readEnv('REACT_APP_GATEWAY_URL')),
};

function resolveAuthUrl(): string {
  return sdkConfig.authUrl || (isLocalBrowser() ? 'http://localhost:3001' : 'https://account.wizlit.com');
}

export function configureWizlitSdk(config: WizlitSdkConfig): void {
  const next: WizlitSdkConfig = { ...sdkConfig, ...config };
  if ('authUrl' in config) {
    next.authUrl = normalizeBaseUrl(config.authUrl);
  }
  if ('apiBaseUrl' in config) {
    next.apiBaseUrl = normalizeBaseUrl(config.apiBaseUrl);
  }
  sdkConfig = next;
}

export function getWizlitSdkConfig(): Readonly<WizlitSdkConfig> {
  return { ...sdkConfig, authUrl: resolveAuthUrl() };
}

export function isBackendApiUrl(url: string): boolean {
  return isBackendApiUrlWithBase(url, sdkConfig.apiBaseUrl);
}

export function shouldBypassError(error: unknown): boolean {
  if (!error) return false;

  // 1. Next.js 15 RSC 제어 흐름 예외(redirect, notFound) 바이패스
  if (typeof error === 'object' && 'digest' in error && typeof (error as { digest?: unknown }).digest === 'string') {
    const digest = (error as { digest: string }).digest;
    if (digest.startsWith('NEXT_REDIRECT') || digest.startsWith('NEXT_NOT_FOUND')) {
      return true;
    }
  }

  // 2. 의도된 요청 취소(Unmount / React Strict Mode / AbortController / Axios Cancel) 바이패스
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'CanceledError')) {
    return true;
  }

  if (typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (
      record.name === 'AbortError' ||
      record.name === 'CanceledError' ||
      record.code === 'ERR_CANCELED' ||
      record.__CANCEL__ === true
    ) {
      return true;
    }
  }
  return false;
}

export function createSyntheticProblem(
  status: number,
  url: string,
  headerTraceId?: string,
  customDetail?: string,
  customCode?: string,
  service?: string,
  headerRequestId?: string
): WizlitProblemDetail {
  const isNetworkFailure = status === 0;
  const code = customCode || (isNetworkFailure ? 'NETWORK_DISCONNECTED' : 'INFRA_UNAVAILABLE');
  const requestId = sanitizeRequestId(headerRequestId);
  return {
    type: isNetworkFailure ? 'urn:wizlit:error:client-network-error' : 'urn:wizlit:error:unhandled-infra-error',
    title: isNetworkFailure ? 'Network Error' : 'Infrastructure Error',
    status: isNetworkFailure ? 503 : status,
    detail: formatShortErrorMessage(status, code, customDetail),
    instance: url || (typeof window !== 'undefined' ? window.location?.pathname || '/' : '/'),
    traceId: pickServerTraceId(headerTraceId),
    ...(requestId ? { requestId } : {}),
    service: service || sdkConfig.service || 'wizlit-client-sdk',
    code,
    timestamp: new Date().toISOString(),
  };
}

function readStringField(raw: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  return undefined;
}

export function normalizeProblemDetail(
  raw: Record<string, unknown> | null | undefined,
  status: number,
  url: string,
  headerTraceId?: string,
  fallbackDetail?: string,
  defaultService?: string,
  headerRequestId?: string
): WizlitProblemDetail {
  if (!raw || typeof raw !== 'object') {
    return createSyntheticProblem(status, url, headerTraceId, fallbackDetail, undefined, defaultService, headerRequestId);
  }

  const traceId = pickServerTraceId(raw.traceId, headerTraceId);
  const requestId = sanitizeRequestId(raw.requestId) ?? sanitizeRequestId(headerRequestId);
  const code =
    readStringField(raw, ['code', 'errorCode']) ||
    (status === 0 ? 'NETWORK_DISCONNECTED' : `HTTP_${status}`);
  const resolvedStatus = typeof raw.status === 'number' ? raw.status : status || 500;
  const candidateDetail =
    fallbackDetail ||
    readStringField(raw, ['detail', 'message', 'error_description', 'error']);
  const detail = formatShortErrorMessage(status === 0 ? 0 : resolvedStatus, code, candidateDetail);
  const rawVariant = typeof raw.variant === 'string' ? (raw.variant as WizlitProblemVariant) : undefined;
  const service = readStringField(raw, ['service']) || defaultService || sdkConfig.service || 'wizlit-backend';

  return {
    type: typeof raw.type === 'string' ? raw.type : 'urn:wizlit:error:api-error',
    title: typeof raw.title === 'string' ? raw.title : status === 0 ? 'Network Error' : `Error (${resolvedStatus})`,
    status: resolvedStatus,
    detail,
    instance: typeof raw.instance === 'string' ? raw.instance : url,
    traceId,
    ...(requestId ? { requestId } : {}),
    service,
    code,
    timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : new Date().toISOString(),
    invalidParams: Array.isArray(raw.invalidParams) ? (raw.invalidParams as InvalidParam[]) : undefined,
    variant: rawVariant && VALID_VARIANTS.has(rawVariant) ? rawVariant : undefined,
  };
}

/**
 * Fetch Response에서 RFC 9457 ProblemDetail 추출 — 반드시 response.clone() 사용해 호출부 스트림 보존
 */
export async function extractProblemFromResponse(response: Response, requestUrl?: string): Promise<WizlitProblemDetail> {
  const url = requestUrl || response.url || '/';
  const headerTraceId = readHeaderValue(response.headers, 'x-trace-id');
  const headerService = readHeaderValue(response.headers, 'x-service-name');
  const headerRequestId = sanitizeRequestId(response.headers.get('x-wizlit-request-id'));
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (contentType.includes('application/problem+json') || contentType.includes('application/json')) {
    try {
      const cloned = response.clone();
      let parsed: unknown;
      if (typeof cloned.text === 'function') {
        const rawText = await cloned.text();
        if (!rawText || rawText.trim() === '') {
          return createSyntheticProblem(response.status, url, headerTraceId, undefined, undefined, headerService, headerRequestId);
        }
        parsed = JSON.parse(rawText);
      } else {
        parsed = await cloned.json();
      }
      return normalizeProblemDetail(
        parsed as Record<string, unknown>,
        response.status,
        url,
        headerTraceId,
        undefined,
        headerService,
        headerRequestId
      );
    } catch {
      return createSyntheticProblem(response.status, url, headerTraceId, undefined, undefined, headerService, headerRequestId);
    }
  }
  return createSyntheticProblem(response.status, url, headerTraceId, undefined, undefined, headerService, headerRequestId);
}

function readHeaderFromAxiosHeaders(headers: AxiosHeadersLike | undefined, lowerName: string): string | undefined {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') {
    const val = headers.get(lowerName);
    if (typeof val === 'string') return val;
  }
  const direct = headers[lowerName];
  if (typeof direct === 'string') return direct;
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lowerName && typeof headers[key] === 'string') {
      return headers[key] as string;
    }
  }
  return undefined;
}

/**
 * Axios 호환 구조화 에러 객체에서 RFC 9457 ProblemDetail 추출 (:3000/:3001 공용, axios 런타임 무의존)
 */
export function extractProblemFromAxiosError(error: unknown, options?: ExtractProblemOptions): WizlitProblemDetail {
  const err = (error && typeof error === 'object' ? error : {}) as AxiosErrorLike;
  const response = err.response;
  const url =
    options?.requestUrl ||
    err.config?.url ||
    (typeof window !== 'undefined' ? window.location?.pathname || '/' : '/');

  if (!response) {
    return createSyntheticProblem(0, url, undefined, options?.fallbackDetail, undefined, options?.defaultService);
  }

  const status = typeof response.status === 'number' ? response.status : 0;
  const headerTraceId = readHeaderFromAxiosHeaders(response.headers, 'x-trace-id')?.trim() || undefined;
  const headerService = readHeaderFromAxiosHeaders(response.headers, 'x-service-name')?.trim() || undefined;
  const headerRequestId = sanitizeRequestId(readHeaderFromAxiosHeaders(response.headers, 'x-wizlit-request-id'));
  const resolvedService = headerService || options?.defaultService;
  const data = response.data;

  if (data && typeof data === 'object') {
    return normalizeProblemDetail(
      data as Record<string, unknown>,
      status,
      url,
      headerTraceId,
      options?.fallbackDetail,
      resolvedService,
      headerRequestId
    );
  }

  return createSyntheticProblem(status, url, headerTraceId, options?.fallbackDetail, undefined, resolvedService, headerRequestId);
}

export async function wizlitFetch<T>(url: string, init?: WizlitRequestInit): Promise<T> {
  const isBrowser = typeof window !== 'undefined';
  const fullUrl = /^(?:https?:)?\/\//i.test(url) ? url : `${sdkConfig.apiBaseUrl || ''}${url}`;

  // 1. HeadersInit (Headers 인스턴스, 배열, 객체) 안전한 병합 (스프레드 증발 방어)
  const mergedHeaders = new Headers(init?.headers);
  if (!mergedHeaders.has('Accept')) {
    mergedHeaders.set('Accept', 'application/json, application/problem+json');
  }

  const fetchInit: RequestInit = {
    ...init,
    credentials: init?.credentials ?? 'include', // HttpOnly SSO 쿠키 자동 동봉 (Cookie-First)
    headers: mergedHeaders,
  };
  internalBypassInits.add(fetchInit);

  try {
    const response = await fetch(fullUrl, fetchInit);

    // 2. 성공 응답 시 빈 바디(204 No Content, Content-Length 0) 파싱 크래시 방어
    if (response.ok) {
      if (response.status === 204 || response.headers.get('content-length') === '0') {
        return undefined as T;
      }
      const text = await response.text();
      if (!text || text.trim() === '') return undefined as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        return text as unknown as T;
      }
    }

    // 3. [Cookie-First SSO] 401 만료 시 토스트 폭탄 없이 중앙 인증 허브(:3001)로 즉시 이동
    if (response.status === 401 && isBrowser) {
      const pathname = window.location.pathname || '';
      const isSignInPage = pathname === '/signin' || pathname.startsWith('/signin/');
      if (!isSignInPage) {
        const targetAuth = resolveAuthUrl();
        window.location.replace(`${targetAuth}/signin?redirect=${encodeURIComponent(window.location.href)}`);
        throw new DOMException('Redirecting to SSO Hub', 'AbortError');
      }
    }

    // 4. 에러 응답 수신 시 RFC 9457 파싱 + 응답 헤더 X-Trace-Id Fallback 추출
    const problem = await extractProblemFromResponse(response, fullUrl);
    if (isBrowser && !init?.suppressErrorToast) {
      wizlitErrorBus.emit(problem);
    }
    throw new WizlitProblemError(problem);
  } catch (error) {
    if (isSignalAborted(fullUrl, fetchInit) || shouldBypassError(error) || error instanceof WizlitProblemError) {
      throw error;
    }

    // 5. 서버 미도달 오프라인/CORS 차단 에러 -> 빈 traceId("") Synthetic 폴백
    const netProblem = createSyntheticProblem(0, fullUrl);
    if (isBrowser && !init?.suppressErrorToast) {
      wizlitErrorBus.emit(netProblem);
    }
    throw new WizlitProblemError(netProblem);
  } finally {
    internalBypassInits.delete(fetchInit);
  }
}

/**
 * Next.js Server Component / Server Action 전용 Fetch 헬퍼 (쿠키 수동 전달)
 */
export async function wizlitServerFetch<T>(
  url: string,
  cookieHeader: string,
  init?: WizlitRequestInit
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (cookieHeader) {
    headers.set('Cookie', cookieHeader);
  }

  const isRelativePath = !/^(?:https?:)?\/\//i.test(url) && url.startsWith('/');
  const internalBase =
    isRelativePath && !sdkConfig.apiBaseUrl ? normalizeBaseUrl(readEnv('GATEWAY_INTERNAL_URL')) : undefined;
  const resolvedUrl = internalBase ? `${internalBase}${url}` : url;

  return wizlitFetch<T>(resolvedUrl, {
    ...init,
    cache: 'no-store', // SSR 인증 데이터 캐시 오염 원천 차단
    suppressErrorToast: true, // 서버 런타임 EventBus 호출 차단
    headers,
  });
}

let isFetchIntercepted = false;

function resolveFetchUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return String(input);
}

/**
 * 전역 window.fetch 에러 인터셉터 설치 (해제 함수 반환, 중복 설치 idempotent 방어)
 * - 동일 출처 /api/* 또는 sdkConfig.apiBaseUrl 매칭 요청만 감시하고 RSC/Prefetch/Abort/Unload/비-API 경로는 바이패스
 */
export function installFetchErrorInterceptor(): () => void {
  if (typeof window === 'undefined' || isFetchIntercepted) return () => {};
  isFetchIntercepted = true;

  let isPageUnloading = false;
  const onUnload = () => {
    isPageUnloading = true;
  };
  const onPageShow = () => {
    isPageUnloading = false;
  };

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('pageshow', onPageShow);
  }

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (init && typeof init === 'object' && internalBypassInits.has(init)) {
      return originalFetch(input, init);
    }

    const wizlitInit = init as WizlitRequestInit | undefined;
    const url = resolveFetchUrl(input);
    const method =
      wizlitInit?.method ||
      (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET');
    const isNoCors =
      wizlitInit?.mode === 'no-cors' ||
      (typeof Request !== 'undefined' && input instanceof Request && input.mode === 'no-cors');

    if (
      wizlitInit?.suppressErrorToast ||
      isNoCors ||
      hasRscQuery(url) ||
      hasRscOrPrefetchHeader(input, init) ||
      !isBackendApiUrl(url)
    ) {
      return originalFetch(input, init);
    }

    try {
      const response = await originalFetch(input, init);
      if (
        !response.ok &&
        !isSignalAborted(input, init) &&
        !shouldBypassUrl(url, response.status, method)
      ) {
        void extractProblemFromResponse(response, url).then((problem) => {
          if (response.status === 401 && sdkConfig.onUnauthorized?.(problem) === true) {
            return;
          }
          wizlitErrorBus.emit(problem);
        });
      }
      return response;
    } catch (error) {
      if (
        !isPageUnloading &&
        !isSignalAborted(input, init) &&
        !shouldBypassError(error) &&
        !shouldBypassUrl(url, 0, method)
      ) {
        wizlitErrorBus.emit(createSyntheticProblem(0, url));
      }
      throw error;
    }
  };

  return () => {
    if (typeof window !== 'undefined') {
      window.fetch = originalFetch;
      if (typeof window.removeEventListener === 'function') {
        window.removeEventListener('beforeunload', onUnload);
        window.removeEventListener('pagehide', onUnload);
        window.removeEventListener('pageshow', onPageShow);
      }
    }
    isPageUnloading = false;
    isFetchIntercepted = false;
  };
}
