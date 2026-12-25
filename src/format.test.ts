import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SERVER_TRACE_ID_PATTERN,
  isServerTraceId,
  ERROR_CODE_LABELS,
  formatShortErrorMessage,
  formatDomainErrorMessage,
  copyTraceIdToClipboard,
} from './index';

describe('@wizlit/core-sdk format/trace/label 단위 테스트', () => {
  it('SERVER_TRACE_ID_PATTERN 하위호환 및 isServerTraceId CADDY-INFRA-ERR 허용 검증', () => {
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
  });

  it('ERROR_CODE_LABELS 신규 32종(총 106종) 매핑 및 양측 시그니처 검증', () => {
    assert.equal(Object.keys(ERROR_CODE_LABELS).length, 106);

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
      // ORD#176-b 추가 32종
      ['INVALID_INPUT', '요청 본문 형식이 올바르지 않습니다'],
      ['ADMIN_ACCESS_REQUIRED', '관리자 권한이 필요합니다'],
      ['FORBIDDEN', '접근 권한이 없습니다'],
      ['FORBIDDEN_HOTLINK', '외부 이미지 접근이 차단되었습니다'],
      ['UPSTREAM_5XX', '서버 응답 오류가 발생했습니다'],
      ['DOWNSTREAM_TIMEOUT', '연결된 서비스 응답이 지연되었습니다'],
      ['DOWNSTREAM_UNAVAILABLE', '연결된 서비스를 일시 사용할 수 없습니다'],
      ['IMAGE_PROXY_UPSTREAM_ERROR', '이미지를 불러올 수 없습니다'],
      ['IMAGE_PROXY_EMPTY_PAYLOAD', '빈 이미지 응답입니다'],
      ['IMAGE_PROXY_ERROR', '이미지 프록시 오류가 발생했습니다'],
      ['BAD_REQUEST', '잘못된 요청입니다'],
      ['METHOD_NOT_ALLOWED', '허용되지 않은 요청 방식입니다'],
      ['PAYLOAD_TOO_LARGE', '요청 크기가 제한을 초과했습니다'],
      ['UNSUPPORTED_MEDIA_TYPE', '지원하지 않는 콘텐츠 형식입니다'],
      ['TOO_MANY_REQUESTS', '요청 한도를 초과했습니다'],
      ['HTTP_401', '로그인이 필요합니다'],
      ['HTTP_403', '접근 권한이 없습니다'],
      ['HTTP_404', '대상을 찾을 수 없습니다'],
      ['HTTP_406', '처리할 수 없는 요청 형식입니다'],
      ['HTTP_409', '요청 충돌이 발생했습니다'],
      ['HTTP_413', '요청 크기가 제한을 초과했습니다'],
      ['HTTP_415', '지원하지 않는 콘텐츠 형식입니다'],
      ['HTTP_422', '입력값을 처리할 수 없습니다'],
      ['HTTP_429', '요청 한도를 초과했습니다'],
      ['HTTP_500', '서버 오류가 발생했습니다'],
      ['HTTP_502', '서버 연결이 일시 지연됩니다'],
      ['HTTP_503', '서버 연결이 일시 지연됩니다'],
      ['HTTP_504', '서버 연결이 일시 지연됩니다'],
      ['LimitExceededException', '요청 한도를 초과했습니다'],
      ['TooManyRequestsException', '요청이 너무 많습니다'],
      ['UserNotFoundException', '사용자를 찾을 수 없습니다'],
      ['InvalidParameterException', '입력값이 올바르지 않습니다'],
    ];

    for (const [code, expected] of addedCodeLabels) {
      assert.equal(formatDomainErrorMessage(code), expected, `formatDomainErrorMessage(${code})`);
      assert.equal(formatShortErrorMessage(500, code), expected, `formatShortErrorMessage(500, ${code})`);
      assert.equal(formatShortErrorMessage({ status: 405, code }), expected, `formatShortErrorMessage({405, ${code}})`);
    }
  });

  it('formatShortErrorMessage 우선순위: 5xx 원문 마스킹, 4xx 코드 우선, HTTP_400 단문 허용, 406/413/415/422/429 폴백', () => {
    // 5xx는 짧은 한글 raw detail도 절대 노출하지 않음
    assert.equal(formatShortErrorMessage(500, 'INTERNAL_SERVER_ERROR', '디비 다운'), '서버 오류가 발생했습니다');
    assert.equal(formatShortErrorMessage(500, undefined, '내부 장애'), '서버 오류가 발생했습니다');
    assert.equal(formatShortErrorMessage(502, 'UNKNOWN', '게이트웨이 에러'), '서버 연결이 일시 지연됩니다');
    assert.equal(formatShortErrorMessage(503, undefined, '일시 점검 중'), '서버 연결이 일시 지연됩니다');
    assert.equal(formatShortErrorMessage(504, undefined, '시간 초과됨'), '서버 연결이 일시 지연됩니다');
    assert.equal(formatShortErrorMessage(500, 'UPSTREAM_5XX', '원문 무시'), '서버 응답 오류가 발생했습니다');
    assert.equal(formatShortErrorMessage({ status: 503 }), '서버 연결이 일시 지연됩니다');

    // INFRA_UNAVAILABLE: 5xx는 지연 안내, 4xx는 상태 코드 라벨 우선
    assert.equal(formatDomainErrorMessage('INFRA_UNAVAILABLE'), '서버 연결이 일시 지연됩니다');
    for (const st of [500, 502, 503, 504]) {
      assert.equal(formatShortErrorMessage(st, 'INFRA_UNAVAILABLE'), '서버 연결이 일시 지연됩니다');
    }
    for (const [st, expected] of [
      [400, '잘못된 요청입니다'],
      [401, '로그인이 필요합니다'],
      [403, '권한이 없습니다'],
      [404, '대상을 찾을 수 없습니다'],
    ] as const) {
      assert.equal(formatShortErrorMessage(st, 'INFRA_UNAVAILABLE'), expected);
    }

    // 4xx는 ERROR_CODE_LABELS 우선, 단 범용 HTTP_400 + 의도적 한글 단문(<=24자)은 detail 허용
    assert.equal(formatShortErrorMessage(404, 'PROJECT_NOT_FOUND', '다른 짧은 문구'), '존재하지 않는 프로젝트입니다');
    assert.equal(formatShortErrorMessage(400, 'HTTP_400', '계정이 정지되었습니다'), '계정이 정지되었습니다');
    assert.equal(formatShortErrorMessage(400, 'HTTP_400', 'Account is suspended'), '잘못된 요청입니다');
    assert.equal(formatShortErrorMessage(400, undefined, '[REQ-1] 제목이 비어있습니다'), '제목이 비어있습니다');
    assert.equal(formatDomainErrorMessage('UNMAPPED_CODE', '직접 지정한 메시지'), '직접 지정한 메시지');
    assert.equal(formatShortErrorMessage({ status: 0, code: 'NETWORK_DISCONNECTED' }), '네트워크 연결 실패');
    assert.equal(formatShortErrorMessage({ status: 404, code: 'FILE_NOT_FOUND', detail: 'Missing' }), '파일을 찾을 수 없습니다');
    assert.equal(formatShortErrorMessage({ status: 401, code: 'UNAUTHORIZED' }), '인증에 실패했습니다');

    // 신규 4xx 상태 폴백
    assert.equal(formatShortErrorMessage(406, 'UNKNOWN'), '처리할 수 없는 요청 형식입니다');
    assert.equal(formatShortErrorMessage(413, 'UNKNOWN'), '요청 크기가 제한을 초과했습니다');
    assert.equal(formatShortErrorMessage(415, 'UNKNOWN'), '지원하지 않는 콘텐츠 형식입니다');
    assert.equal(formatShortErrorMessage(422, 'UNKNOWN'), '입력값을 처리할 수 없습니다');
    assert.equal(formatShortErrorMessage(429, 'UNKNOWN', 'Too many requests'), '요청 한도를 초과했습니다');
  });

  it('copyTraceIdToClipboard: Clipboard API 및 execCommand 폴백', async () => {
    assert.equal(await copyTraceIdToClipboard(''), false);
    const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    try {
      let copiedText = '';
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: async (t: string) => { copiedText = t; } } },
      });
      assert.equal(await copyTraceIdToClipboard('ERR-C19P01'), true);
      assert.equal(copiedText, 'ERR-C19P01');

      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: async () => { throw new Error('denied'); } } },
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
          execCommand: (cmd: string) => { execCmd = cmd; return true; },
        },
      });
      assert.equal(await copyTraceIdToClipboard('ERR-FB2002'), true);
      assert.equal(execCmd, 'copy');
      assert.equal(fakeTextarea.value, 'ERR-FB2002');
    } finally {
      if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
      else delete (globalThis as { navigator?: unknown }).navigator;
      if (origDoc) Object.defineProperty(globalThis, 'document', origDoc);
      else delete (globalThis as { document?: unknown }).document;
    }
  });
});
