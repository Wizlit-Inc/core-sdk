import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  configureWizlitSdk,
  getWizlitSdkConfig,
  shouldBypassError,
  extractProblemFromResponse,
  extractProblemFromAxiosError,
  installFetchErrorInterceptor,
  wizlitFetch,
  wizlitServerFetch,
  wizlitErrorBus,
  WIZLIT_PROBLEM_EVENT,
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

  it('방어선 5: 502 HTML 비정상 응답(X-Trace-Id 추출) 및 오프라인 네트워크 단절 시 Synthetic WizlitProblemDetail 폴백', async () => {
    const mockWindow = new EventTarget();
    (globalThis as { window?: unknown }).window = mockWindow;

    const receivedEvents: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((problem) => receivedEvents.push(problem));

    globalThis.fetch = async () =>
      new Response('<html><body>502 Bad Gateway</body></html>', {
        status: 502,
        headers: { 'content-type': 'text/html', 'x-trace-id': 'CADDY-INFRA-999' },
      });

    await assert.rejects(
      async () => wizlitFetch('/api/v1/infra'),
      (err: unknown) => {
        assert.ok(err instanceof WizlitProblemError);
        assert.equal(err.problem.status, 502);
        assert.equal(err.problem.traceId, 'CADDY-INFRA-999');
        assert.equal(err.problem.code, 'INFRA_UNAVAILABLE');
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
        assert.equal(err.problem.traceId, 'CLIENT-NET-ERR');
        assert.equal(err.problem.code, 'NETWORK_DISCONNECTED');
        return true;
      }
    );

    unsubscribe();
    assert.equal(receivedEvents.length, 2);
    assert.equal(receivedEvents[0].traceId, 'CADDY-INFRA-999');
    assert.equal(receivedEvents[1].traceId, 'CLIENT-NET-ERR');
  });

  it('부가 검증: 표준 RFC 9457 파싱(도메인 단문 변환) 및 wizlitServerFetch 쿠키/캐시 격리', async () => {
    let capturedHeaders: Headers | undefined;
    let capturedCache: RequestCache | undefined;

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      capturedCache = init?.cache;
      return new Response(
        JSON.stringify({
          type: 'urn:wizlit:error:validation',
          title: 'Not Found',
          status: 404,
          detail: 'Project 99 could not be found in database',
          instance: '/api/v1/projects/99',
          traceId: 'ERR-123456',
          service: 'path-spring-backend',
          code: 'PROJECT_NOT_FOUND',
          timestamp: '2026-11-15T00:00:00Z',
          invalidParams: [{ field: 'projectId', reason: '존재하지 않는 ID입니다.' }],
        }),
        { status: 404, headers: { 'content-type': 'application/problem+json' } }
      );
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
    const mockWindow = new EventTarget();
    (globalThis as { window?: unknown }).window = mockWindow;

    const received: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => received.push(p));
    assert.equal(WIZLIT_PROBLEM_EVENT, 'wizlit:problem-error');

    const baseProblem: WizlitProblemDetail = {
      type: 'urn:wizlit:error:api-error',
      title: 'Not Found',
      status: 404,
      detail: '존재하지 않는 프로젝트입니다',
      instance: '/api/v1/projects/1',
      traceId: 'TRACE-001',
      service: 'path-spring-backend',
      code: 'PROJECT_NOT_FOUND',
      timestamp: '2026-11-21T00:00:00Z',
    };

    wizlitErrorBus.emit(baseProblem);
    wizlitErrorBus.emit({ ...baseProblem, traceId: 'TRACE-002' });
    wizlitErrorBus.emit({ ...baseProblem, traceId: 'TRACE-003', detail: '파일을 찾을 수 없습니다', code: 'FILE_NOT_FOUND' });

    assert.equal(received.length, 2);
    assert.equal(received[0].traceId, 'TRACE-001');
    assert.equal(received[1].traceId, 'TRACE-003');

    wizlitErrorBus.clearRecent();
    wizlitErrorBus.emit({ ...baseProblem, traceId: 'TRACE-004' });
    assert.equal(received.length, 3);
    assert.equal(received[2].traceId, 'TRACE-004');

    unsubscribe();
  });

  it('extractProblemFromResponse: response.clone() 사용으로 호출부 bodyUsed=false 스트림 보존 검증', async () => {
    const payload = {
      status: 404,
      code: 'FILE_NOT_FOUND',
      detail: 'File abc not found',
      traceId: 'ERR-FILE-77',
    };
    const response = new Response(JSON.stringify(payload), {
      status: 404,
      headers: { 'content-type': 'application/problem+json' },
    });

    const problem = await extractProblemFromResponse(response, '/api/files/abc');
    assert.equal(problem.code, 'FILE_NOT_FOUND');
    assert.equal(problem.detail, '파일을 찾을 수 없습니다');
    assert.equal(problem.traceId, 'ERR-FILE-77');
    assert.equal(response.bodyUsed, false);

    const callerBody = (await response.json()) as { traceId: string };
    assert.equal(callerBody.traceId, 'ERR-FILE-77');
    assert.equal(response.bodyUsed, true);
  });

  it('formatShortErrorMessage(:3000/:3001 양측 시그니처) & formatDomainErrorMessage(:3000/:3001 도메인 코드) 검증', async () => {
    assert.equal(ERROR_CODE_LABELS.PROJECT_NOT_FOUND, '존재하지 않는 프로젝트입니다');
    assert.equal(ERROR_CODE_LABELS.FILE_NOT_FOUND, '파일을 찾을 수 없습니다');

    assert.equal(formatDomainErrorMessage('PROJECT_NOT_FOUND'), '존재하지 않는 프로젝트입니다');
    assert.equal(formatDomainErrorMessage('FILE_NOT_FOUND'), '파일을 찾을 수 없습니다');
    assert.equal(formatDomainErrorMessage('MEMO_RESERVED'), '다른 사용자가 편집 중입니다');
    assert.equal(formatDomainErrorMessage('UNMAPPED_CODE', '직접 지정한 메시지'), '직접 지정한 메시지');

    // :3000 3-arg signature
    assert.equal(formatShortErrorMessage(404, 'PROJECT_NOT_FOUND', 'Project missing in DB'), '존재하지 않는 프로젝트입니다');
    assert.equal(formatShortErrorMessage(429, 'UNKNOWN', 'Too many requests'), '요청 한도를 초과했습니다');
    assert.equal(formatShortErrorMessage(400, undefined, '[REQ-1] 제목이 비어있습니다'), '제목이 비어있습니다');

    // :3001 single problem object signature
    assert.equal(formatShortErrorMessage({ status: 0, traceId: 'CLIENT-NET-ERR' }), '네트워크 연결 실패');
    assert.equal(formatShortErrorMessage({ status: 404, code: 'FILE_NOT_FOUND', detail: 'Missing' }), '파일을 찾을 수 없습니다');
    assert.equal(formatShortErrorMessage({ status: 401, code: 'UNAUTHORIZED' }), '인증에 실패했습니다');

    assert.equal(await copyTraceIdToClipboard(''), false);

    // navigator.clipboard + document.execCommand('copy') 폴백 검증
    const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origDocDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    try {
      let copiedText = '';
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          clipboard: {
            writeText: async (text: string) => {
              copiedText = text;
            },
          },
        },
      });
      assert.equal(await copyTraceIdToClipboard('ERR-CLIP-1'), true);
      assert.equal(copiedText, 'ERR-CLIP-1');

      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          clipboard: {
            writeText: async () => {
              throw new Error('denied');
            },
          },
        },
      });
      let execCmd = '';
      const fakeTextarea = {
        value: '',
        style: {} as Record<string, string>,
        setAttribute: () => {},
        focus: () => {},
        select: () => {},
        setSelectionRange: () => {},
      };
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
          createElement: () => fakeTextarea,
          body: { appendChild: () => {}, removeChild: () => {} },
          execCommand: (cmd: string) => {
            execCmd = cmd;
            return true;
          },
        },
      });
      assert.equal(await copyTraceIdToClipboard('ERR-FALLBACK-2'), true);
      assert.equal(execCmd, 'copy');
      assert.equal(fakeTextarea.value, 'ERR-FALLBACK-2');
    } finally {
      if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc);
      else delete (globalThis as { navigator?: unknown }).navigator;
      if (origDocDesc) Object.defineProperty(globalThis, 'document', origDocDesc);
      else delete (globalThis as { document?: unknown }).document;
    }
  });

  it('extractProblemFromAxiosError: Axios 응답/헤더/네트워크 단절 폴백 파싱 검증', () => {
    const withGetHeader = extractProblemFromAxiosError(
      {
        config: { url: '/api/v1/memos/10' },
        response: {
          status: 409,
          headers: { get: (name: string) => (name.toLowerCase() === 'x-trace-id' ? 'AX-TRACE-1' : null) },
          data: { errorCode: 'MEMO_RESERVED', message: 'Locked by another user' },
        },
      },
      { defaultService: 'path-next' }
    );
    assert.equal(withGetHeader.status, 409);
    assert.equal(withGetHeader.code, 'MEMO_RESERVED');
    assert.equal(withGetHeader.traceId, 'AX-TRACE-1');
    assert.equal(withGetHeader.detail, '다른 사용자가 편집 중입니다');
    assert.equal(withGetHeader.service, 'path-next');

    const withPlainHeader = extractProblemFromAxiosError({
      config: { url: '/oauth/token' },
      response: {
        status: 400,
        headers: { 'x-trace-id': 'AX-AUTH-2' },
        data: { error_description: '잘못된 인증 요청' },
      },
    });
    assert.equal(withPlainHeader.traceId, 'AX-AUTH-2');
    assert.equal(withPlainHeader.detail, '잘못된 인증 요청');

    const networkErr = extractProblemFromAxiosError({ config: { url: '/api/ping' } });
    assert.equal(networkErr.status, 503);
    assert.equal(networkErr.traceId, 'CLIENT-NET-ERR');
    assert.equal(networkErr.code, 'NETWORK_DISCONNECTED');
  });

  it('installFetchErrorInterceptor: 에러 자동 발행 + 원본 스트림 보존 + 바이패스 및 해제 검증', async () => {
    const mockWindow = new EventTarget() as EventTarget & { fetch: typeof globalThis.fetch };
    mockWindow.fetch = async (input: RequestInfo | URL) => {
      if (String(input).includes('/health')) {
        return new Response('down', { status: 503 });
      }
      return new Response(
        JSON.stringify({ status: 404, code: 'FILE_NOT_FOUND', traceId: 'INT-404' }),
        { status: 404, headers: { 'content-type': 'application/problem+json' } }
      );
    };
    (globalThis as { window?: unknown }).window = mockWindow;

    const received: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => received.push(p));
    const uninstall = installFetchErrorInterceptor();

    try {
      const res = await mockWindow.fetch('/api/files/missing');
      assert.equal(res.status, 404);
      assert.equal(res.bodyUsed, false);
      const parsed = (await res.json()) as { traceId: string };
      assert.equal(parsed.traceId, 'INT-404');

      // 비동기 extractProblemFromResponse microtask 플러시 대기
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(received.length, 1);
      assert.equal(received[0].detail, '파일을 찾을 수 없습니다');

      await mockWindow.fetch('/actuator/health');
      await mockWindow.fetch('/api/files/suppressed', { suppressErrorToast: true } as RequestInit);
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(received.length, 1);
    } finally {
      uninstall();
      unsubscribe();
    }
  });
});
