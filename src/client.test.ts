import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  configureWizlitSdk,
  wizlitFetch,
  wizlitServerFetch,
  wizlitErrorBus,
  WizlitProblemDetail,
  WizlitProblemError,
} from './index';

describe('@wizlit/core-sdk 5대 방어선 및 코어 기능 단위 테스트', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    configureWizlitSdk({
      authUrl: 'http://localhost:3001',
      apiBaseUrl: 'http://localhost:8000',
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

  it('방어선 1: new Headers(init?.headers) 인스턴스 전달 시 기존 헤더 증발 방지 및 기본 Accept 주입', async () => {
    let capturedHeaders: Headers | undefined;
    let capturedCredentials: RequestCredentials | undefined;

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
      'Authorization': 'Bearer token-123',
    });

    const result = await wizlitFetch<{ ok: boolean }>('/api/v1/test', {
      headers: customHeaders,
    });

    assert.deepEqual(result, { ok: true });
    assert.ok(capturedHeaders);
    assert.equal(capturedHeaders.get('x-custom-header'), 'wizlit-val');
    assert.equal(capturedHeaders.get('authorization'), 'Bearer token-123');
    assert.equal(capturedHeaders.get('accept'), 'application/json, application/problem+json');
    assert.equal(capturedCredentials, 'include');
  });

  it('방어선 2: 204 No Content 및 Content-Length 0 빈 바디 응답 시 JSON 파싱 크래시 없이 undefined 반환', async () => {
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/204')) {
        return new Response(null, { status: 204 });
      }
      return new Response('', {
        status: 200,
        headers: { 'content-length': '0' },
      });
    };

    const res204 = await wizlitFetch<void>('/api/v1/204');
    assert.equal(res204, undefined);

    const resEmpty = await wizlitFetch<void>('/api/v1/empty');
    assert.equal(resEmpty, undefined);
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

  it('방어선 4: Next.js 15 제어 흐름 예외(NEXT_REDIRECT, NEXT_NOT_FOUND) 및 AbortError는 가공 없이 즉시 바이패스', async () => {
    globalThis.fetch = async () => {
      const redirectErr = Object.assign(new Error('NEXT_REDIRECT'), {
        digest: 'NEXT_REDIRECT;replace;/login;307;',
      });
      throw redirectErr;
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
      const abortErr = new DOMException('The user aborted a request.', 'AbortError');
      throw abortErr;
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
    const unsubscribe = wizlitErrorBus.subscribe((problem) => {
      receivedEvents.push(problem);
    });

    globalThis.fetch = async () =>
      new Response('<html><body>502 Bad Gateway</body></html>', {
        status: 502,
        headers: {
          'content-type': 'text/html',
          'x-trace-id': 'CADDY-INFRA-999',
        },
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

  it('부가 검증: 표준 RFC 9457 application/problem+json 파싱 및 wizlitServerFetch 쿠키/캐시 격리 검증', async () => {
    let capturedHeaders: Headers | undefined;
    let capturedCache: RequestCache | undefined;

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      capturedCache = init?.cache;
      return new Response(
        JSON.stringify({
          type: 'urn:wizlit:error:validation',
          title: 'Bad Request',
          status: 400,
          detail: ' 입력값이 올바르지 않습니다.',
          instance: '/api/v1/items',
          traceId: 'ERR-123456',
          service: 'workspace-service',
          code: 'INVALID_INPUT',
          timestamp: '2026-11-15T00:00:00Z',
          invalidParams: [{ field: 'title', reason: '필수 입력 항목입니다.' }],
        }),
        {
          status: 400,
          headers: { 'content-type': 'application/problem+json' },
        }
      );
    };

    await assert.rejects(
      async () => wizlitServerFetch('/api/v1/items', 'ACCESS_TOKEN=xyz'),
      (err: unknown) => {
        assert.ok(err instanceof WizlitProblemError);
        assert.equal(err.problem.traceId, 'ERR-123456');
        assert.equal(err.problem.invalidParams?.[0]?.field, 'title');
        return true;
      }
    );

    assert.equal(capturedHeaders?.get('cookie'), 'ACCESS_TOKEN=xyz');
    assert.equal(capturedCache, 'no-store');
  });
});
