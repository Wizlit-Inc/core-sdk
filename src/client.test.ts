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
  SERVER_TRACE_ID_PATTERN,
  isServerTraceId,
  ERROR_CODE_LABELS,
  formatShortErrorMessage,
  formatDomainErrorMessage,
  copyTraceIdToClipboard,
  WizlitProblemDetail,
  WizlitProblemError,
} from './index';

describe('@wizlit/core-sdk 통합 단위 테스트', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    wizlitErrorBus.clearRecent();
    configureWizlitSdk({
      authUrl: 'http://localhost:3001',
      apiBaseUrl: 'http://localhost:8000',
      service: 'wizlit-client-sdk',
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

  it('방어선 1: new Headers(init?.headers) 인스턴스 전달 시 기존 헤더 증발 방지 및 getWizlitSdkConfig 검증', async () => {
    let capturedHeaders: Headers | undefined;
    let capturedCredentials: RequestCredentials | undefined;

    assert.equal(getWizlitSdkConfig().authUrl, 'http://localhost:3001');
    assert.equal(getWizlitSdkConfig().apiBaseUrl, 'http://localhost:8000');

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      capturedCredentials = init?.credentials;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const customHeaders = new Headers({
      'X-Custom-Header': 'wizlit-val',
      Authorization: 'Bearer token-123',
    });

    const result = await wizlitFetch<{ ok: boolean }>('/api/v1/test', { headers: customHeaders });

    assert.deepEqual(result, { ok: true });
    assert.ok(capturedHeaders);
    assert.equal(capturedHeaders.get('x-custom-header'), 'wizlit-val');
    assert.equal(capturedHeaders.get('authorization'), 'Bearer token-123');
    assert.equal(capturedHeaders.get('accept'), 'application/json, application/problem+json');
    assert.equal(capturedCredentials, 'include');
  });

  it('방어선 2: 204 No Content 및 Content-Length 0 빈 바디 응답 시 JSON 파싱 크래시 없이 undefined 반환', async () => {
    globalThis.fetch = async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/204')) {
        return new Response(null, { status: 204 });
      }
      return new Response('', { status: 200, headers: { 'content-length': '0' } });
    };

    assert.equal(await wizlitFetch<void>('/api/v1/204'), undefined);
    assert.equal(await wizlitFetch<void>('/api/v1/empty'), undefined);
  });

  it('방어선 3: 브라우저 런타임에서 401 응답 수신 시 에러 토스트 없이 SSO 허브로 리다이렉트 및 AbortError 발생', async () => {
    let redirectedTo = '';
    const emittedProblems: WizlitProblemDetail[] = [];

    const mockWindow = new EventTarget() as EventTarget & {
      location: { href: string; hostname: string; replace: (url: string) => void };
    };
    mockWindow.location = {
      href: 'http://localhost:3000/dashboard?tab=1',
      hostname: 'localhost',
      replace: (url: string) => {
        redirectedTo = url;
      },
    };
    (globalThis as { window?: unknown }).window = mockWindow;

    const unsubscribe = wizlitErrorBus.subscribe((p) => emittedProblems.push(p));
    globalThis.fetch = async () => new Response('Unauthorized', { status: 401 });

    await assert.rejects(
      async () => wizlitFetch('/api/v1/me'),
      (err: unknown) => {
        assert.ok(err && typeof err === 'object');
        assert.equal((err as { name?: string }).name, 'AbortError');
        return true;
      }
    );

    unsubscribe();
    assert.equal(
      redirectedTo,
      `http://localhost:3001/signin?redirect=${encodeURIComponent('http://localhost:3000/dashboard?tab=1')}`
    );
    assert.equal(emittedProblems.length, 0);
  });

  it('방어선 4: NEXT_REDIRECT/NEXT_NOT_FOUND, AbortError, CanceledError, ERR_CANCELED 바이패스', async () => {
    assert.equal(shouldBypassError({ digest: 'NEXT_NOT_FOUND;404' }), true);
    assert.equal(shouldBypassError({ code: 'ERR_CANCELED' }), true);
    assert.equal(shouldBypassError(Object.assign(new Error('canceled'), { name: 'CanceledError' })), true);
    assert.equal(shouldBypassError(new Error('normal error')), false);

    globalThis.fetch = async () => {
      throw Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' });
    };

    await assert.rejects(
      async () => wizlitFetch('/api/v1/rsc'),
      (err: unknown) => {
        assert.equal((err as { digest?: string }).digest, 'NEXT_REDIRECT;replace;/login;307;');
        assert.equal(err instanceof WizlitProblemError, false);
        return true;
      }
    );

    globalThis.fetch = async () => {
      throw new DOMException('The user aborted a request.', 'AbortError');
    };

    await assert.rejects(
      async () => wizlitFetch('/api/v1/abort'),
      (err: unknown) => {
        assert.equal((err as { name?: string }).name, 'AbortError');
        assert.equal(err instanceof WizlitProblemError, false);
        return true;
      }
    );
  });

  it('방어선 5: 정식 ERR-XXXXXX 검증 및 X-Trace-Id 없는 404/500/네트워크 단절 시 빈 문자열("") 할당(SYNTHETIC/CLIENT-NET-ERR 폐기)', async () => {
    assert.equal(SERVER_TRACE_ID_PATTERN.test('ERR-123456'), true);
    assert.equal(isServerTraceId('ERR-8F3A21'), true);
    assert.equal(isServerTraceId('ERR-DUBE86'), true);
    assert.equal(isServerTraceId('ERR-26U8X5'), true);
    assert.equal(isServerTraceId('ERR-01ABCD'), true);
    assert.equal(isServerTraceId('CADDY-INFRA-ERR'), true);
    assert.equal(SERVER_TRACE_ID_PATTERN.test('CADDY-INFRA-ERR'), false);
    assert.equal(isServerTraceId('ERR-IO0123'), false);
    assert.equal(isServerTraceId('ERR-LABCDE'), false);
    assert.equal(isServerTraceId('SYNTHETIC-404'), false);
    assert.equal(isServerTraceId('SYNTHETIC-500'), false);
    assert.equal(isServerTraceId('CLIENT-NET-ERR'), false);
    assert.equal(isServerTraceId(''), false);

    const mockWindow = new EventTarget();
    (globalThis as { window?: unknown }).window = mockWindow;

    const receivedEvents: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((problem) => receivedEvents.push(problem));

    globalThis.fetch = async () =>
      new Response('<html><body>502 Bad Gateway</body></html>', {
        status: 502,
        headers: { 'content-type': 'text/html', 'x-trace-id': 'ERR-8F3A21' },
      });

    await assert.rejects(
      async () => wizlitFetch('/api/v1/infra'),
      (err: unknown) => {
        assert.ok(err instanceof WizlitProblemError);
        assert.equal(err.problem.status, 502);
        assert.equal(err.problem.traceId, 'ERR-8F3A21');
        assert.equal(err.problem.code, 'INFRA_UNAVAILABLE');
        return true;
      }
    );

    globalThis.fetch = async () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
    await assert.rejects(
      async () => wizlitFetch('/api/v1/missing-no-trace'),
      (err: unknown) => {
        assert.ok(err instanceof WizlitProblemError);
        assert.equal(err.problem.status, 404);
        assert.equal(err.problem.traceId, '');
        assert.equal(err.problem.detail, '대상을 찾을 수 없습니다');
        return true;
      }
    );

    globalThis.fetch = async () => new Response('Server Error', { status: 500, headers: { 'x-trace-id': 'SYNTHETIC-500' } });
    await assert.rejects(
      async () => wizlitFetch('/api/v1/err-500'),
      (err: unknown) => {
        assert.ok(err instanceof WizlitProblemError);
        assert.equal(err.problem.status, 500);
        assert.equal(err.problem.traceId, '');
        return true;
      }
    );

    globalThis.fetch = async () => {
      throw new TypeError('fetch failed');
    };

    await assert.rejects(
      async () => wizlitFetch('/api/v1/offline'),
      (err: unknown) => {
        assert.ok(err instanceof WizlitProblemError);
        assert.equal(err.problem.status, 503);
        assert.equal(err.problem.traceId, '');
        assert.equal(err.problem.code, 'NETWORK_DISCONNECTED');
        return true;
      }
    );

    unsubscribe();
    assert.equal(receivedEvents.length, 4);
    assert.equal(receivedEvents[0].traceId, 'ERR-8F3A21');
    assert.equal(receivedEvents[1].traceId, '');
    assert.equal(receivedEvents[2].traceId, '');
    assert.equal(receivedEvents[3].traceId, '');
  });

  it('부가 검증: 표준 RFC 9457 파싱(도메인 단문 변환) 및 wizlitServerFetch 쿠키/캐시 격리', async () => {
    let capturedHeaders: Headers | undefined;
    let capturedCache: RequestCache | undefined;

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      capturedCache = init?.cache;
      const body = {
        type: 'urn:wizlit:error:validation', title: 'Not Found', status: 404,
        detail: 'Project 99 could not be found in database', instance: '/api/v1/projects/99',
        traceId: 'ERR-123456', service: 'path-spring-backend', code: 'PROJECT_NOT_FOUND',
        timestamp: '2026-11-15T00:00:00Z', invalidParams: [{ field: 'projectId', reason: '존재하지 않는 ID입니다.' }],
      };
      return new Response(JSON.stringify(body), { status: 404, headers: { 'content-type': 'application/problem+json' } });
    };

    await assert.rejects(
      async () => wizlitServerFetch('/api/v1/projects/99', 'ACCESS_TOKEN=xyz'),
      (err: unknown) => {
        assert.ok(err instanceof WizlitProblemError);
        assert.equal(err.problem.traceId, 'ERR-123456');
        assert.equal(err.problem.detail, '존재하지 않는 프로젝트입니다');
        assert.equal(err.problem.invalidParams?.[0]?.field, 'projectId');
        return true;
      }
    );
    assert.equal(capturedHeaders?.get('cookie'), 'ACCESS_TOKEN=xyz');
    assert.equal(capturedCache, 'no-store');
  });

  it('EventBus 2000ms dedupKey: 상이 traceId 동일 (status,code,detail)은 2000ms 내 1회만 emit 및 clearRecent 후 재발행', () => {
    (globalThis as { window?: unknown }).window = new EventTarget();
    const received: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => received.push(p));
    assert.equal(WIZLIT_PROBLEM_EVENT, 'wizlit:problem-error');

    const baseProblem: WizlitProblemDetail = {
      type: 'urn:wizlit:error:api-error', title: 'Not Found', status: 404,
      detail: '존재하지 않는 프로젝트입니다', instance: '/api/v1/projects/1',
      traceId: 'ERR-000001', service: 'path-spring-backend', code: 'PROJECT_NOT_FOUND', timestamp: '2026-11-21T00:00:00Z',
    };
    wizlitErrorBus.emit(baseProblem);
    wizlitErrorBus.emit({ ...baseProblem, traceId: 'ERR-000002' });
    wizlitErrorBus.emit({ ...baseProblem, traceId: 'ERR-000003', detail: '파일을 찾을 수 없습니다', code: 'FILE_NOT_FOUND' });
    assert.equal(received.length, 2);
    assert.equal(received[0].traceId, 'ERR-000001');
    assert.equal(received[1].traceId, 'ERR-000003');

    wizlitErrorBus.clearRecent();
    wizlitErrorBus.emit({ ...baseProblem, traceId: 'ERR-000004' });
    assert.equal(received.length, 3);
    assert.equal(received[2].traceId, 'ERR-000004');
    unsubscribe();
  });

  it('extractProblemFromResponse: response.clone() 사용으로 호출부 bodyUsed=false 스트림 보존 검증', async () => {
    const response = new Response(
      JSON.stringify({ status: 404, code: 'FILE_NOT_FOUND', detail: 'File abc not found', traceId: 'ERR-F17E77' }),
      { status: 404, headers: { 'content-type': 'application/problem+json' } }
    );
    const problem = await extractProblemFromResponse(response, '/api/files/abc');
    assert.equal(problem.code, 'FILE_NOT_FOUND');
    assert.equal(problem.detail, '파일을 찾을 수 없습니다');
    assert.equal(problem.traceId, 'ERR-F17E77');
    assert.equal(response.bodyUsed, false);

    const callerBody = (await response.json()) as { traceId: string };
    assert.equal(callerBody.traceId, 'ERR-F17E77');
    assert.equal(response.bodyUsed, true);
  });

  it('formatShortErrorMessage(:3000/:3001 양측 시그니처) & formatDomainErrorMessage(:3000/:3001 도메인 코드) 검증', async () => {
    assert.equal(ERROR_CODE_LABELS.PROJECT_NOT_FOUND, '존재하지 않는 프로젝트입니다');
    assert.equal(ERROR_CODE_LABELS.FILE_NOT_FOUND, '파일을 찾을 수 없습니다');
    assert.equal(formatDomainErrorMessage('PROJECT_NOT_FOUND'), '존재하지 않는 프로젝트입니다');
    assert.equal(formatDomainErrorMessage('FILE_NOT_FOUND'), '파일을 찾을 수 없습니다');
    assert.equal(formatDomainErrorMessage('MEMO_RESERVED'), '다른 사용자가 편집 중입니다');
    assert.equal(formatDomainErrorMessage('UNMAPPED_CODE', '직접 지정한 메시지'), '직접 지정한 메시지');
    assert.equal(formatShortErrorMessage(404, 'PROJECT_NOT_FOUND', 'Project missing in DB'), '존재하지 않는 프로젝트입니다');
    assert.equal(formatShortErrorMessage(429, 'UNKNOWN', 'Too many requests'), '요청 한도를 초과했습니다');
    assert.equal(formatShortErrorMessage(400, undefined, '[REQ-1] 제목이 비어있습니다'), '제목이 비어있습니다');
    assert.equal(formatShortErrorMessage({ status: 0, code: 'NETWORK_DISCONNECTED' }), '네트워크 연결 실패');
    assert.equal(formatShortErrorMessage({ status: 404, code: 'FILE_NOT_FOUND', detail: 'Missing' }), '파일을 찾을 수 없습니다');
    assert.equal(formatShortErrorMessage({ status: 401, code: 'UNAUTHORIZED' }), '인증에 실패했습니다');

    const addedCodeLabels: ReadonlyArray<[string, string]> = [
      ['NOT_EMBED_MEMO', '임베드 메모가 아닙니다'], ['USER_ALREADY_EXISTS', '이미 존재하는 사용자입니다'],
      ['COPY_FAILED', '복사에 실패했습니다'], ['MIN_LENGTH', '입력 길이가 부족합니다'],
      ['MAX_LENGTH', '입력 길이를 초과했습니다'], ['INVALID_FILE_FORMAT', '지원하지 않는 파일 형식입니다'],
      ['MONTHLY_QUOTA_EXCEEDED', '월간 저장 용량을 초과했습니다'], ['INVALID_AUTH_REQUEST', '잘못된 인증 요청입니다'],
      ['INVALID_NICKNAME', '닉네임 형식이 올바르지 않습니다'], ['AUTH_REQUIRED', '로그인이 필요합니다'],
      ['GOOGLE_AUTH_FAILED', 'Google 인증에 실패했습니다'], ['REFRESH_TOKEN_MISSING', '인증 정보가 만료되었습니다'],
      ['REFRESH_TOKEN_INVALID', '인증 정보가 유효하지 않습니다'], ['SIGNUP_DISABLED', '신규 가입이 제한되어 있습니다'],
      ['GOOGLE_UPSTREAM_ERROR', '외부 인증 서버 오류입니다'], ['GATEWAY_TIMEOUT', '응답 시간이 초과되었습니다'],
      ['BAD_GATEWAY', '서버 연결에 실패했습니다'], ['SERVICE_UNAVAILABLE', '서비스를 사용할 수 없습니다'],
      ['NOT_FOUND', '대상을 찾을 수 없습니다'], ['INTERNAL_SERVER_ERROR', '서버 오류가 발생했습니다'],
      ['DOWNSTREAM_FAILURE', '연동 서비스 오류가 발생했습니다'], ['PROXY_ERROR', '서버 연결에 실패했습니다'],
      ['INVALID_PARAMETERS', '입력값이 올바르지 않습니다'], ['HTTP_400', '잘못된 요청입니다'],
      ['HTTP_405', '허용되지 않은 요청 방식입니다'],
      ['GATEWAY_UNAVAILABLE', '게이트웨이 연결이 지연됩니다'],
      ['FORBIDDEN_PROXY_PATH', '허용되지 않은 요청 경로입니다'],
    ];
    for (const [code, expected] of addedCodeLabels) {
      assert.equal(formatDomainErrorMessage(code), expected);
      assert.equal(formatShortErrorMessage(500, code), expected);
      assert.equal(formatShortErrorMessage({ status: 405, code }), expected);
    }
    assert.equal(formatDomainErrorMessage('INFRA_UNAVAILABLE'), '서버 연결이 일시 지연됩니다');
    for (const st of [500, 502, 503, 504]) assert.equal(formatShortErrorMessage(st, 'INFRA_UNAVAILABLE'), '서버 연결이 일시 지연됩니다');
    for (const [st, expected] of [[400, '잘못된 요청입니다'], [401, '로그인이 필요합니다'], [403, '권한이 없습니다'], [404, '대상을 찾을 수 없습니다']] as const) assert.equal(formatShortErrorMessage(st, 'INFRA_UNAVAILABLE'), expected);
    for (const st of [502, 503, 504]) assert.equal(formatShortErrorMessage(st, 'UNKNOWN'), '서버 연결이 일시 지연됩니다');
    assert.equal(formatShortErrorMessage({ status: 503 }), '서버 연결이 일시 지연됩니다');

    assert.equal(await copyTraceIdToClipboard(''), false);
    const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    try {
      let copiedText = '';
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (t: string) => { copiedText = t; } } } });
      assert.equal(await copyTraceIdToClipboard('ERR-C19P01'), true);
      assert.equal(copiedText, 'ERR-C19P01');

      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async () => { throw new Error('denied'); } } } });
      let execCmd = '';
      const fakeTextarea = { value: '', style: {} as Record<string, string>, setAttribute: () => {}, focus: () => {}, select: () => {}, setSelectionRange: () => {} };
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: { createElement: () => fakeTextarea, body: { appendChild: () => {}, removeChild: () => {} }, execCommand: (cmd: string) => { execCmd = cmd; return true; } },
      });
      assert.equal(await copyTraceIdToClipboard('ERR-FB2002'), true);
      assert.equal(execCmd, 'copy');
      assert.equal(fakeTextarea.value, 'ERR-FB2002');
    } finally {
      if (origNav) Object.defineProperty(globalThis, 'navigator', origNav); else delete (globalThis as { navigator?: unknown }).navigator;
      if (origDoc) Object.defineProperty(globalThis, 'document', origDoc); else delete (globalThis as { document?: unknown }).document;
    }
  });

  it('extractProblemFromAxiosError: Axios 응답/헤더/네트워크 단절 폴백 파싱 검증', () => {
    const withGetHeader = extractProblemFromAxiosError(
      {
        config: { url: '/api/v1/memos/10' },
        response: {
          status: 409,
          headers: { get: (name: string) => (name.toLowerCase() === 'x-trace-id' ? 'ERR-AX0001' : null) },
          data: { errorCode: 'MEMO_RESERVED', message: 'Locked by another user' },
        },
      },
      { defaultService: 'path-next' }
    );
    assert.equal(withGetHeader.status, 409);
    assert.equal(withGetHeader.code, 'MEMO_RESERVED');
    assert.equal(withGetHeader.traceId, 'ERR-AX0001');
    assert.equal(withGetHeader.detail, '다른 사용자가 편집 중입니다');
    assert.equal(withGetHeader.service, 'path-next');

    const withPlainHeader = extractProblemFromAxiosError({
      config: { url: '/oauth/token' },
      response: {
        status: 400,
        headers: { 'x-trace-id': 'ERR-AX0002' },
        data: { error_description: '잘못된 인증 요청' },
      },
    });
    assert.equal(withPlainHeader.traceId, 'ERR-AX0002');
    assert.equal(withPlainHeader.detail, '잘못된 인증 요청');

    const networkErr = extractProblemFromAxiosError({ config: { url: '/api/ping' } });
    assert.equal(networkErr.status, 503);
    assert.equal(networkErr.traceId, '');
    assert.equal(networkErr.code, 'NETWORK_DISCONNECTED');
  });

  it('installFetchErrorInterceptor: /api/* 및 apiBaseUrl 한정 감시, RSC/Prefetch/비-API 바이패스 검증', async () => {
    assert.equal(isBackendApiUrl('/api/project/999'), true);
    assert.equal(isBackendApiUrl('http://localhost:8000/v1/projects/999'), true);
    assert.equal(isBackendApiUrl('/user/test'), false);
    assert.equal(isBackendApiUrl('/user/test?_rsc=abc'), false);
    assert.equal(isBackendApiUrl('/api/project/999?_rsc=abc'), false);
    for (const bypassPath of ['/api/link-preview?url=https://wizlit.com', '/api/embed-preview?url=https://wizlit.com', '/api/image-proxy?url=https://wizlit.com/a.png', '/api/auth/logout']) {
      for (const st of [400, 500, 502]) assert.equal(shouldBypassUrl(bypassPath, st), true);
    }
    assert.equal(shouldBypassUrl('/api/project/999', 500), false);

    const mockWindow = new EventTarget() as EventTarget & { fetch: typeof globalThis.fetch };
    mockWindow.fetch = async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/api/project/999')) {
        return new Response(JSON.stringify({ status: 404, code: 'PROJECT_NOT_FOUND' }), {
          status: 404,
          headers: { 'content-type': 'application/problem+json', 'x-trace-id': 'ERR-123456' },
        });
      }
      if (url.startsWith('http://localhost:8000/v1/')) {
        return new Response('Internal Error', { status: 500 });
      }
      return new Response('Not Found', { status: 404 });
    };
    (globalThis as { window?: unknown }).window = mockWindow;

    const received: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => received.push(p));
    const uninstall = installFetchErrorInterceptor();

    try {
      // AC2: RSC 쿼리, 비-API 페이지 경로, App Router RSC/Prefetch 헤더 요청 404는 전면 바이패스
      await mockWindow.fetch('/user/test?_rsc=abc');
      await mockWindow.fetch('/user/test');
      await mockWindow.fetch('/api/project/999', { headers: { RSC: '1' } });
      await mockWindow.fetch('/api/project/999', { headers: { 'Next-Router-Prefetch': '1' } });
      await mockWindow.fetch(new Request('http://localhost:3000/api/project/999', { headers: { 'Next-Router-State-Tree': '[]' } }));
      await mockWindow.fetch('/actuator/health');
      await mockWindow.fetch('/api/project/999', { suppressErrorToast: true } as RequestInit);
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(received.length, 0);

      // AC3: /api/project/999 404 (X-Trace-Id: ERR-123456) 정상 발화 및 스트림 보존
      const res = await mockWindow.fetch('/api/project/999');
      assert.equal(res.status, 404);
      assert.equal(res.bodyUsed, false);
      assert.equal(((await res.json()) as { code: string }).code, 'PROJECT_NOT_FOUND');

      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(received.length, 1);
      assert.equal(received[0].traceId, 'ERR-123456');
      assert.equal(received[0].detail, '존재하지 않는 프로젝트입니다');

      // sdkConfig.apiBaseUrl 매칭 요청 (X-Trace-Id 없음 -> traceId: '') 정상 발화
      await mockWindow.fetch('http://localhost:8000/v1/projects/88');
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(received.length, 2);
      assert.equal(received[1].traceId, '');
    } finally {
      uninstall();
      unsubscribe();
    }
  });
});
