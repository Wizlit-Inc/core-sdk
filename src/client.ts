import { WizlitProblemDetail, WizlitProblemError } from './types';
import { wizlitErrorBus } from './event-bus';

export interface WizlitSdkConfig {
  authUrl?: string; // 예: "http://localhost:3001" 또는 "https://account.wizlit.com"
  apiBaseUrl?: string; // 예: "http://localhost:8000" 또는 "https://api.wizlit.com"
}

let sdkConfig: WizlitSdkConfig = {
  authUrl: typeof window !== 'undefined' && window.location?.hostname?.includes('localhost')
    ? 'http://localhost:3001'
    : 'https://account.wizlit.com',
};

export function configureWizlitSdk(config: WizlitSdkConfig): void {
  sdkConfig = { ...sdkConfig, ...config };
}

export interface WizlitRequestInit extends RequestInit {
  suppressErrorToast?: boolean;
}

function shouldBypassError(error: unknown): boolean {
  // 1. Next.js 15 RSC 제어 흐름 예외(redirect, notFound) 바이패스
  if (error && typeof error === 'object' && 'digest' in error && typeof (error as { digest?: unknown }).digest === 'string') {
    const digest = (error as { digest: string }).digest;
    if (digest.startsWith('NEXT_REDIRECT') || digest.startsWith('NEXT_NOT_FOUND')) {
      return true;
    }
  }
  // 2. 의도된 요청 취소(Unmount / React Strict Mode / AbortController) 바이패스
  if (
    error &&
    typeof error === 'object' &&
    ((error as { name?: unknown }).name === 'AbortError' || (error as { code?: unknown }).code === 'ERR_CANCELED')
  ) {
    return true;
  }
  return false;
}

function createSyntheticProblem(status: number, url: string, headerTraceId?: string): WizlitProblemDetail {
  const isNetworkFailure = status === 0;
  return {
    type: isNetworkFailure ? 'urn:wizlit:error:client-network-error' : 'urn:wizlit:error:unhandled-infra-error',
    title: isNetworkFailure ? 'Network Error' : 'Infrastructure Error',
    status: isNetworkFailure ? 503 : status,
    detail: isNetworkFailure ? '네트워크 연결 상태를 확인해 주세요.' : '서버와 통신 중 일시적인 오류가 발생했습니다.',
    instance: url,
    traceId: headerTraceId || (isNetworkFailure ? 'CLIENT-NET-ERR' : `SYNTHETIC-${status}`),
    service: 'wizlit-client-sdk',
    code: isNetworkFailure ? 'NETWORK_DISCONNECTED' : 'INFRA_UNAVAILABLE',
    timestamp: new Date().toISOString(),
  };
}

export async function wizlitFetch<T>(url: string, init?: WizlitRequestInit): Promise<T> {
  const isBrowser = typeof window !== 'undefined';
  const fullUrl = url.startsWith('http') ? url : `${sdkConfig.apiBaseUrl || ''}${url}`;

  // 1. HeadersInit (Headers 인스턴스, 배열, 객체) 안전한 병합 (스프레드 증발 방어)
  const mergedHeaders = new Headers(init?.headers);
  if (!mergedHeaders.has('Accept')) {
    mergedHeaders.set('Accept', 'application/json, application/problem+json');
  }

  try {
    const response = await fetch(fullUrl, {
      ...init,
      credentials: init?.credentials ?? 'include', // HttpOnly SSO 쿠키 자동 동봉 (Cookie-First)
      headers: mergedHeaders,
    });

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
      const currentUrl = window.location.href;
      const targetAuth = sdkConfig.authUrl || 'http://localhost:3001';
      if (!currentUrl.includes('/signin')) {
        window.location.replace(`${targetAuth}/signin?redirect=${encodeURIComponent(currentUrl)}`);
        throw new DOMException('Redirecting to SSO Hub', 'AbortError');
      }
    }

    // 4. 에러 응답 수신 시 RFC 9457 파싱 + 응답 헤더 X-Trace-Id Fallback 추출
    const contentType = response.headers.get('content-type') || '';
    const headerTraceId = response.headers.get('x-trace-id') || undefined;
    let problem: WizlitProblemDetail;

    if (contentType.includes('application/problem+json') || contentType.includes('application/json')) {
      try {
        const parsed = await response.json();
        problem = parsed && parsed.traceId ? parsed : createSyntheticProblem(response.status, fullUrl, headerTraceId);
      } catch {
        problem = createSyntheticProblem(response.status, fullUrl, headerTraceId);
      }
    } else {
      problem = createSyntheticProblem(response.status, fullUrl, headerTraceId);
    }

    if (isBrowser && !init?.suppressErrorToast) {
      wizlitErrorBus.emit(problem);
    }
    throw new WizlitProblemError(problem);

  } catch (error) {
    if (shouldBypassError(error) || error instanceof WizlitProblemError) {
      throw error;
    }

    // 5. 서버 미도달 오프라인/CORS 차단 에러 -> CLIENT-NET-ERR 합성
    const netProblem = createSyntheticProblem(0, fullUrl);
    if (isBrowser && !init?.suppressErrorToast) {
      wizlitErrorBus.emit(netProblem);
    }
    throw new WizlitProblemError(netProblem);
  }
}

/**
 * 4. Next.js 15 Server Component / Server Action 전용 Fetch 헬퍼 (쿠키 수동 전달)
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

  return wizlitFetch<T>(url, {
    cache: 'no-store', // SSR 인증 데이터 캐시 오염 원천 차단
    suppressErrorToast: true, // 서버 런타임 EventBus 호출 차단
    ...init,
    headers,
  });
}
