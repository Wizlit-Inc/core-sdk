import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  configureWizlitSdk,
  installFetchErrorInterceptor,
  shouldBypassUrl,
  wizlitErrorBus,
  WizlitProblemDetail,
} from './index';

describe('@wizlit/core-sdk guards health probe bypass 단위 테스트', () => {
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
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('strict infra health paths만 바이패스하고 /health로 끝나는 비즈니스 경로는 차단하지 않는다', () => {
    const bypassPaths = [
      '/health',
      '/health?check=1',
      '/healthz',
      '/HEALTHZ',
      '/actuator/health',
      '/actuator/health/liveness',
      '/actuator/health/readiness',
      'http://localhost:8000/actuator/health/readiness?full=1',
      'http://localhost:8000/healthz',
    ];
    for (const p of bypassPaths) {
      for (const st of [0, 404, 500, 503]) {
        assert.equal(shouldBypassUrl(p, st), true, `expected bypass for ${p} (${st})`);
      }
    }

    const nonBypassPaths = [
      '/api/project/health',
      '/api/users/health',
      '/memo/health',
      '/v1/account/health',
      '/api/health',
      '/health/custom',
      '/healthcheck',
      '/actuator/healthcheck',
      '/api/actuator/health',
      'http://localhost:8000/api/project/health?detail=1',
    ];
    for (const p of nonBypassPaths) {
      for (const st of [400, 404, 500, 503]) {
        assert.equal(shouldBypassUrl(p, st), false, `expected NO bypass for ${p} (${st})`);
      }
    }
  });

  it('installFetchErrorInterceptor: /api/project/health 500은 에러 버스 발행, /healthz·/actuator/health/readiness 503은 억제', async () => {
    const mockWindow = new EventTarget() as EventTarget & {
      fetch: typeof globalThis.fetch;
      location: { origin: string; hostname: string; pathname: string; href: string };
    };
    mockWindow.location = {
      origin: 'http://localhost:3000',
      hostname: 'localhost',
      pathname: '/',
      href: 'http://localhost:3000/',
    };
    mockWindow.fetch = async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      const status = url.includes('/api/project/health') ? 500 : 503;
      return new Response(
        JSON.stringify({ status, code: 'INTERNAL_SERVER_ERROR' }),
        { status, headers: { 'content-type': 'application/problem+json' } }
      );
    };
    (globalThis as { window?: unknown }).window = mockWindow;

    const received: WizlitProblemDetail[] = [];
    const unsubscribe = wizlitErrorBus.subscribe((p) => received.push(p));
    const uninstall = installFetchErrorInterceptor();

    try {
      await mockWindow.fetch('http://localhost:8000/healthz');
      await mockWindow.fetch('http://localhost:8000/health');
      await mockWindow.fetch('http://localhost:8000/actuator/health/readiness');
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(received.length, 0);

      await mockWindow.fetch('/api/project/health');
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(received.length, 1);
      assert.equal(received[0].status, 500);
      assert.equal(received[0].instance, '/api/project/health');
    } finally {
      uninstall();
      unsubscribe();
    }
  });
});
