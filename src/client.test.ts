import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  configureWizlitSdk,
  getWizlitSdkConfig,
  shouldBypassError,
  shouldBypassUrl,
  isBackendApiUrl,
  extractProblemFromResponse,
  extractProblemFromAxiosError,
  installFetchErrorInterceptor,
  wizlitFetch,
  wizlitServerFetch,
  wizlitErrorBus,
  WIZLIT_PROBLEM_EVENT,
  WizlitProblemDetail,
  WizlitProblemError,
} from './index';

describe('@wizlit/core-sdk client/interceptor 통합 단위 테스트', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    wizlitErrorBus.clearRecent();
    configureWizlitSdk({
      authUrl: 'http://localhost:3001/',
      apiBaseUrl: 'http://localhost:8000/',
      service: 'wizlit-client-sdk',
      onUnauthorized: undefined,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('방어선 1: Headers 병합 보존 및 trailing slash 정규화 / lazy authUrl 검증', async () => {
    let capturedHeaders: Headers | undefined;
    let capturedCredentials: RequestCredentials | undefined;

    assert.equal(getWizlitSdkConfig().authUrl, 'http://localhost:3001');
    assert.equal(getWizlitSdkConfig().apiBaseUrl, 'http://localhost:8000');

    configureWizlitSdk({ authUrl: undefined });
    (globalThis as { window?: unknown }).window = {
      location: { hostname: 'app.wizlit.com', origin: 'https://app.wizlit.com', pathname: '/', href: 'https://app.wizlit.com/' },
    };
    assert.equal(getWizlitSdkConfig().authUrl, 'https://account.wizlit.com');
    (globalThis as { window?: unknown }).window = {
      location: { hostname: '127.0.0.1', origin: 'http://127.0.0.1:3000', pathname: '/', href: 'http://127.0.0.1:3000/' },
    };
    assert.equal(getWizlitSdkConfig().authUrl, 'http://localhost:3001');
    delete (globalThis as { window?: unknown }).window;

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      capturedCredentials = init?.credentials;
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    const customHeaders = new Headers({ 'X-Custom-Header': 'wizlit-val', Authorization: 'Bearer token-123' });
    const result = await wizlitFetch<{ ok: boolean }>('/api/v1/test', { headers: customHeaders });

    assert.deepEqual(result, { ok: true });
    assert.equal(capturedHeaders?.get('x-custom-header'), 'wizlit-val');
    assert.equal(capturedHeaders?.get('authorization'), 'Bearer token-123');
    assert.equal(capturedHeaders?.get('accept'), 'application/json, application/problem+json');
    assert.equal(capturedCredentials, 'include');
  });

  it('방어선 2: 204 No Content 및 Content-Length 0 빈 바디 응답 시 undefined 반환', async () => {
    globalThis.fetch = async (input: RequestInfo | URL) =>
      String(input).endsWith('/204')
        ? new Response(null, { status: 204 })
        : new Response('', { status: 200, headers: { 'content-length': '0' } });

    assert.equal(await wizlitFetch<void>('/api/v1/204'), undefined);
    assert.equal(await wizlitFetch<void>('/api/v1/empty'), undefined);
  });

  it('방어선 3: 401 SSO 리다이렉트(pathname 기준: ?from=/signin 리다이렉트, /signin/* 제외) 및 인터셉터 우회', async () => {
    let redirectedTo = '';
    const emitted: WizlitProblemDetail[] = [];

    const mockWindow = new EventTarget() as EventTarget & {
      fetch: typeof globalThis.fetch;
      location: { href: string; hostname: string; origin: string; pathname: string; replace: (url: string) => void };
    };
    mockWindow.location = {
      href: 'http://localhost:3000/dashboard?from=/signin',
      hostname: 'localhost',
      origin: 'http://localhost:3000',
      pathname: '/dashboard',
      replace: (url: string) => { redirectedTo = url; },
    };
    mockWindow.fetch = async () => new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { 'content-type': 'application/problem+json' },
    });
    (globalThis as { window?: unknown }).window = mockWindow;
    globalThis.fetch = mockWindow.fetch;

    const unsubscribe = wizlitErrorBus.subscribe((p) => emitted.push(p));
    const uninstall = installFetchErrorInterceptor();
    // 브라우저와 동일하게 globalThis.fetch가 래핑된 window.fetch를 가리키도록 동기화
    globalThis.fetch = mockWindow.fetch;

    try {
      await assert.rejects(
        async () => wizlitFetch('/api/v1/me'),
        (err: unknown) => (err as { name?: string }).name === 'AbortError'
      );
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(
        redirectedTo,
        `http://localhost:3001/signin?redirect=${encodeURIComponent('http://localhost:3000/dashboard?from=/signin')}`
      );
      assert.equal(emitted.length, 0, 'wizlitFetch must bypass interceptor and emit 0 toasts on 401');

      // /signin/callback 경로는 리다이렉트하지 않음
      redirectedTo = '';
      mockWindow.location.pathname = '/signin/callback';
      mockWindow.location.href = 'http://localhost:3000/signin/callback';
      await assert.rejects(
        async () => wizlitFetch('/api/v1/me'),
        (err: unknown) => err instanceof WizlitProblemError && err.problem.status === 401
      );
      assert.equal(redirectedTo, '');

      // raw window.fetch() 401은 onUnauthorized가 true면 토스트 억제, 아니면 발행
      emitted.length = 0;
      wizlitErrorBus.clearRecent();
      let hookCalled = 0;
      configureWizlitSdk({
        onUnauthorized: (problem) => {
          hookCalled += 1;
          assert.equal(problem.status, 401);
          return true;
        },
      });
      await mockWindow.fetch('/api/v1/protected');
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(hookCalled, 1);
      assert.equal(emitted.length, 0);

      configureWizlitSdk({ onUnauthorized: () => false });
      await mockWindow.fetch('/api/v1/protected');
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(emitted.length, 1);
    } finally {
      uninstall();
      unsubscribe();
    }
  });

  it('방어선 4: RSC 제어 예외, Abort/Canceled/ERR_CANCELED, 커스텀 abort reason 및 페이지 언로드 억제', async () => {
    assert.equal(shouldBypassError({ digest: 'NEXT_NOT_FOUND;404' }), true);
    assert.equal(shouldBypassError({ code: 'ERR_CANCELED' }), true);
    assert.equal(shouldBypassError(Object.assign(new Error('canceled'), { name: 'CanceledError' })), true);
    assert.equal(shouldBypassError(new Error('normal error')), false);

    globalThis.fetch = async () => {
      throw Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' });
    };
    await assert.rejects(
      async () => wizlitFetch('/api/v1/rsc'),
      (err: unknown) => (err as { digest?: string }).digest === 'NEXT_REDIRECT;replace;/login;307;' && !(err instanceof WizlitProblemError)
    );

    const mockWindow = new EventTarget() as EventTarget & {
      fetch: typeof globalThis.fetch;
      location: { origin: string; hostname: string; pathname: string; href: string };
    };
    mockWindow.location = { origin: 'http://localhost:3000', hostname: 'localhost', pathname: '/', href: 'http://localhost:3000/' };
    mockWindow.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    (globalThis as { window?: unknown }).window = mockWindow;

    const emitted: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => emitted.push(p));
    const uninstall = installFetchErrorInterceptor();

    try {
      // 커스텀 abort reason이 throw 되어도 signal.aborted면 토스트 억제
      const controller = new AbortController();
      controller.abort('route-change');
      await assert.rejects(async () => mockWindow.fetch('/api/v1/data', { signal: controller.signal }));
      assert.equal(emitted.length, 0);

      // beforeunload/pagehide 중 일시적 네트워크 TypeError 억제, pageshow 후 복원
      mockWindow.dispatchEvent(new Event('beforeunload'));
      await assert.rejects(async () => mockWindow.fetch('/api/v1/data'));
      assert.equal(emitted.length, 0);

      mockWindow.dispatchEvent(new Event('pageshow'));
      await assert.rejects(async () => mockWindow.fetch('/api/v1/data'));
      assert.equal(emitted.length, 1);
      assert.equal(emitted[0].code, 'NETWORK_DISCONNECTED');
    } finally {
      uninstall();
      unsubscribe();
    }
  });

  it('방어선 5: X-Trace-Id 없는 404/500/네트워크 단절 시 빈 traceId("") 및 비-JSON 404 라벨 유지', async () => {
    const mockWindow = new EventTarget();
    (globalThis as { window?: unknown }).window = mockWindow;
    const received: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => received.push(p));

    globalThis.fetch = async () => new Response('<html>502</html>', { status: 502, headers: { 'content-type': 'text/html', 'x-trace-id': 'ERR-8F3A21' } });
    await assert.rejects(async () => wizlitFetch('/api/v1/infra'), (e: unknown) =>
      e instanceof WizlitProblemError && e.problem.traceId === 'ERR-8F3A21' && e.problem.code === 'INFRA_UNAVAILABLE'
    );

    globalThis.fetch = async () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
    await assert.rejects(async () => wizlitFetch('/api/v1/missing'), (e: unknown) =>
      e instanceof WizlitProblemError && e.problem.traceId === '' && e.problem.detail === '대상을 찾을 수 없습니다'
    );

    globalThis.fetch = async () => new Response('Error', { status: 500, headers: { 'x-trace-id': 'SYNTHETIC-500' } });
    await assert.rejects(async () => wizlitFetch('/api/v1/err-500'), (e: unknown) =>
      e instanceof WizlitProblemError && e.problem.traceId === ''
    );

    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    await assert.rejects(async () => wizlitFetch('/api/v1/offline'), (e: unknown) =>
      e instanceof WizlitProblemError && e.problem.status === 503 && e.problem.traceId === '' && e.problem.code === 'NETWORK_DISCONNECTED'
    );

    unsubscribe();
    assert.equal(received.length, 4);
  });

  it('RFC 9457 파싱, wizlitServerFetch 격리, EventBus dedup, response.clone() 및 Axios 파싱', async () => {
    let capturedHeaders: Headers | undefined;
    let capturedCache: RequestCache | undefined;

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      capturedCache = init?.cache;
      return new Response(
        JSON.stringify({
          type: 'urn:wizlit:error:validation', title: 'Not Found', status: 404,
          detail: 'Project 99 could not be found in database', instance: '/api/v1/projects/99',
          traceId: 'ERR-123456', service: 'path-spring-backend', code: 'PROJECT_NOT_FOUND',
          timestamp: '2026-11-15T00:00:00Z', invalidParams: [{ field: 'projectId', reason: '없음' }],
        }),
        { status: 404, headers: { 'content-type': 'application/problem+json' } }
      );
    };
    await assert.rejects(async () => wizlitServerFetch('/api/v1/projects/99', 'ACCESS_TOKEN=xyz'), (e: unknown) =>
      e instanceof WizlitProblemError && e.problem.detail === '존재하지 않는 프로젝트입니다' && e.problem.traceId === 'ERR-123456'
    );
    assert.equal(capturedHeaders?.get('cookie'), 'ACCESS_TOKEN=xyz');
    assert.equal(capturedCache, 'no-store');

    (globalThis as { window?: unknown }).window = new EventTarget();
    const events: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => events.push(p));
    assert.equal(WIZLIT_PROBLEM_EVENT, 'wizlit:problem-error');
    const base: WizlitProblemDetail = {
      type: 'urn:wizlit:error:api-error', title: 'Not Found', status: 404, detail: '존재하지 않는 프로젝트입니다',
      instance: '/api/v1/projects/1', traceId: 'ERR-000001', service: 'path', code: 'PROJECT_NOT_FOUND', timestamp: '2026-11-21T00:00:00Z',
    };
    wizlitErrorBus.emit(base);
    wizlitErrorBus.emit({ ...base, traceId: 'ERR-000002' });
    wizlitErrorBus.emit({ ...base, traceId: 'ERR-000003', code: 'FILE_NOT_FOUND', detail: '파일을 찾을 수 없습니다' });
    assert.equal(events.length, 2);
    wizlitErrorBus.clearRecent();
    wizlitErrorBus.emit({ ...base, traceId: 'ERR-000004' });
    assert.equal(events.length, 3);
    unsubscribe();

    const response = new Response(JSON.stringify({ status: 404, code: 'FILE_NOT_FOUND', traceId: 'ERR-F17E77' }), {
      status: 404,
      headers: {
        'content-type': 'application/problem+json',
        'x-service-name': 'file-service',
        'x-wizlit-request-id': 'req_abc-123.45:6',
      },
    });
    const problem = await extractProblemFromResponse(response, '/api/files/abc');
    assert.equal(problem.detail, '파일을 찾을 수 없습니다');
    assert.equal(problem.service, 'file-service');
    assert.equal(problem.requestId, 'req_abc-123.45:6');
    assert.equal(response.bodyUsed, false);
    assert.equal(((await response.json()) as { traceId: string }).traceId, 'ERR-F17E77');

    // 비-JSON 502/413 및 잘못된 requestId(CRLF/초과길이) 필터링 검증
    const badReqId502 = await extractProblemFromResponse(
      {
        status: 502,
        url: '/api/v1/down',
        headers: {
          get: (k: string) => {
            const lower = k.toLowerCase();
            if (lower === 'content-type') return 'text/html';
            if (lower === 'x-service-name') return 'api-gateway';
            if (lower === 'x-wizlit-request-id') return 'bad\r\nid';
            return null;
          },
        },
      } as unknown as Response,
      '/api/v1/down'
    );
    assert.equal(badReqId502.service, 'api-gateway');
    assert.equal(badReqId502.requestId, undefined);
    const leadingCrlf = await extractProblemFromResponse(
      {
        status: 503,
        url: '/api/v1/crlf',
        headers: {
          get: (k: string) => (k.toLowerCase() === 'x-wizlit-request-id' ? '\r\nreq-trim' : null),
        },
      } as unknown as Response,
      '/api/v1/crlf'
    );
    assert.equal(leadingCrlf.requestId, undefined);
    const overLen413 = await extractProblemFromResponse(
      new Response('', {
        status: 413,
        headers: { 'x-service-name': 'caddy', 'x-wizlit-request-id': 'a'.repeat(129) },
      }),
      '/api/v1/upload'
    );
    assert.equal(overLen413.service, 'caddy');
    assert.equal(overLen413.requestId, undefined);

    // JSON requestId 우선, Axios x-service-name / x-wizlit-request-id 폴백 검증
    const jsonReqPriority = await extractProblemFromResponse(
      new Response(JSON.stringify({ status: 500, service: 'memo-svc', requestId: 'json-req-1' }), {
        status: 500,
        headers: { 'content-type': 'application/problem+json', 'x-service-name': 'api-gateway', 'x-wizlit-request-id': 'hdr-req-2' },
      }),
      '/api/v1/memo'
    );
    assert.equal(jsonReqPriority.service, 'memo-svc');
    assert.equal(jsonReqPriority.requestId, 'json-req-1');

    const axiosProblem = extractProblemFromAxiosError(
      {
        config: { url: '/api/v1/memos/10' },
        response: {
          status: 409,
          headers: {
            get: (n: string) => {
              const lower = n.toLowerCase();
              if (lower === 'x-trace-id') return 'ERR-AX0001';
              if (lower === 'x-service-name') return 'path-spring';
              if (lower === 'x-wizlit-request-id') return 'ax-req-01';
              return null;
            },
          },
          data: { errorCode: 'MEMO_RESERVED' },
        },
      },
      { defaultService: 'path-next' }
    );
    assert.equal(axiosProblem.detail, '다른 사용자가 편집 중입니다');
    assert.equal(axiosProblem.traceId, 'ERR-AX0001');
    assert.equal(axiosProblem.service, 'path-spring');
    assert.equal(axiosProblem.requestId, 'ax-req-01');
  });

  it('wizlitServerFetch: suppressErrorToast/cache 강제 및 SSR GATEWAY_INTERNAL_URL 상대경로 폴백', async () => {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const prevGatewayEnv = proc?.env?.GATEWAY_INTERNAL_URL;
    let capturedUrl = '';
    let capturedCache: RequestCache | undefined;
    const emitted: WizlitProblemDetail[] = [];
    (globalThis as { window?: unknown }).window = new EventTarget();
    const unsubscribe = wizlitErrorBus.subscribe((p) => emitted.push(p));

    try {
      configureWizlitSdk({ apiBaseUrl: undefined });
      if (proc?.env) proc.env.GATEWAY_INTERNAL_URL = 'http://api-gateway:8080/';
      globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedCache = init?.cache;
        return new Response(JSON.stringify({ status: 500, code: 'INTERNAL_SERVER_ERROR' }), {
          status: 500,
          headers: { 'content-type': 'application/problem+json' },
        });
      };

      await assert.rejects(async () =>
        wizlitServerFetch('/api/v1/ssr', 'SESSION=abc', {
          cache: 'force-cache',
          suppressErrorToast: false,
        })
      );
      assert.equal(capturedUrl, 'http://api-gateway:8080/api/v1/ssr');
      assert.equal(capturedCache, 'no-store');
      assert.equal(emitted.length, 0, 'suppressErrorToast: true must override caller init');

      await assert.rejects(async () => wizlitServerFetch('https://api.wizlit.com/v1/abs', 'SESSION=abc'));
      assert.equal(capturedUrl, 'https://api.wizlit.com/v1/abs');
    } finally {
      unsubscribe();
      if (proc?.env) {
        if (prevGatewayEnv === undefined) delete proc.env.GATEWAY_INTERNAL_URL;
        else proc.env.GATEWAY_INTERNAL_URL = prevGatewayEnv;
      }
    }
  });

  it('installFetchErrorInterceptor: 동일 출처/세그먼트 경계 가드, 서드파티 /api/ 무시 및 RSC 바이패스', async () => {
    const mockWindow = new EventTarget() as EventTarget & {
      fetch: typeof globalThis.fetch;
      location: { origin: string; hostname: string; pathname: string; href: string };
    };
    mockWindow.location = { origin: 'http://localhost:3000', hostname: 'localhost', pathname: '/', href: 'http://localhost:3000/' };
    mockWindow.fetch = async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/api/project/999')) {
        return new Response(JSON.stringify({ status: 404, code: 'PROJECT_NOT_FOUND' }), {
          status: 404, headers: { 'content-type': 'application/problem+json', 'x-trace-id': 'ERR-123456' },
        });
      }
      if (url.toLowerCase().startsWith('http://localhost:8000/v1/')) {
        return new Response('Internal Error', { status: 500 });
      }
      return new Response('Not Found', { status: 404 });
    };
    (globalThis as { window?: unknown }).window = mockWindow;

    assert.equal(isBackendApiUrl('/api/project/999'), true);
    assert.equal(isBackendApiUrl('http://localhost:3000/api/project/999'), true);
    assert.equal(isBackendApiUrl('HTTP://LOCALHOST:8000/v1/projects/999'), true);
    assert.equal(isBackendApiUrl('https://third-party.com/api/data'), false);
    assert.equal(isBackendApiUrl('//third-party.com/api/data'), false);
    assert.equal(isBackendApiUrl('/user/test'), false);
    assert.equal(isBackendApiUrl('/api/project/999?_rsc=abc'), false);

    for (const bypassPath of ['/api/link-preview?url=https://wizlit.com', '/api/embed-preview?url=https://wizlit.com', '/api/image-proxy?url=https://wizlit.com/a.png', '/api/auth/logout']) {
      for (const st of [400, 500, 502]) assert.equal(shouldBypassUrl(bypassPath, st), true);
    }
    assert.equal(shouldBypassUrl('/api/auth/members', 401), false);
    assert.equal(shouldBypassUrl('/api/auth/sessions', 401), false);
    assert.equal(shouldBypassUrl('/api/auth/session', 401), true);
    assert.equal(shouldBypassUrl('/api/auth/me', 401), true);
    assert.equal(shouldBypassUrl('/api/auth/me/profile', 403), true);
    assert.equal(shouldBypassUrl('/api/project/999', 500), false);

    const received: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => received.push(p));
    const uninstall = installFetchErrorInterceptor();

    try {
      await mockWindow.fetch('https://third-party.com/api/data');
      await mockWindow.fetch('//third-party.com/api/data');
      await mockWindow.fetch('/user/test?_rsc=abc');
      await mockWindow.fetch('/api/project/999', { headers: { RSC: '1' } });
      await mockWindow.fetch('/api/project/999', { headers: { 'Next-Router-Prefetch': '1' } });
      await mockWindow.fetch(new Request('http://localhost:3000/api/project/999', { headers: { 'Next-Router-State-Tree': '[]' } }));
      await mockWindow.fetch('/actuator/health');
      await mockWindow.fetch('/api/project/999', { suppressErrorToast: true } as RequestInit);
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(received.length, 0);

      const res = await mockWindow.fetch('/api/project/999');
      assert.equal(res.bodyUsed, false);
      assert.equal(((await res.json()) as { code: string }).code, 'PROJECT_NOT_FOUND');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(received.length, 1);
      assert.equal(received[0].traceId, 'ERR-123456');

      await mockWindow.fetch('HTTP://LOCALHOST:8000/v1/projects/88');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(received.length, 2);
      assert.equal(received[1].traceId, '');
    } finally {
      uninstall();
      unsubscribe();
    }
  });
});
