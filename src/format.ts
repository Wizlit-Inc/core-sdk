import { WizlitProblemDetail } from './types';

export const SERVER_TRACE_ID_PATTERN = /^ERR-[0-9A-HJ-KM-NP-Z]{6}$/;

/**
 * 서버 발급 정식 TraceId (ERR- + api-gateway/starter 공용 6자리: 혼동문자 I, L, O 제외, 및 Caddy 인프라 고정 토큰 CADDY-INFRA-ERR) 여부 판별
 */
export function isServerTraceId(traceId?: string | null): traceId is string {
  return (
    typeof traceId === 'string' &&
    (traceId === 'CADDY-INFRA-ERR' || SERVER_TRACE_ID_PATTERN.test(traceId))
  );
}

/**
 * :3000(path-next-react-frontend) + :3001(authentication-frontend-web) 전 도메인 에러 코드 단문 라벨
 */
export const ERROR_CODE_LABELS: Readonly<Record<string, string>> = {
  // Point domain (:3000)
  POINT_NOT_FOUND: '대상을 찾을 수 없습니다',
  POINT_NAME_DUPLICATED: '이미 존재하는 지점 이름입니다',
  POINT_NOT_DELETABLE: '삭제할 수 없는 지점입니다',
  POINT_MAX_MEMOS_REACHED: '최대 메모 개수를 초과했습니다',
  NULL_POINTS: '지점이 지정되지 않았습니다',
  SAME_POINTS: '시작과 도착 지점이 동일합니다',
  NON_EXISTENT_POINTS: '대상을 찾을 수 없습니다',
  INVALID_NUMERIC_IDS: '잘못된 요청입니다',
  BACKWARD_PATH: '역방향 연결은 불가합니다',
  EDGE_ALREADY_EXISTS: '이미 연결된 경로입니다',

  // Project / Memo / Revision domain (:3000)
  PROJECT_NOT_FOUND: '존재하지 않는 프로젝트입니다',
  MEMO_NOT_FOUND: '대상을 찾을 수 없습니다',
  MEMO_RESERVED: '다른 사용자가 편집 중입니다',
  MEMO_TITLE_DUPLICATE: '동일한 제목의 메모가 있습니다',
  MEMO_ALREADY_EXISTS: '이미 메모가 존재합니다',
  NOT_EXTERNAL_MEMO: '외부 메모가 아닙니다',
  ABNORMAL_CONTENT_DELETION: '대량 삭제가 감지되었습니다',
  MAX_RESERVE_EXCEEDED: '편집 한도를 초과했습니다',
  REVISION_NOT_FOUND: '버전 기록을 찾을 수 없습니다',
  REVISION_ROLLBACK_FAILED: '버전 복구에 실패했습니다',
  NOT_EMBED_MEMO: '임베드 메모가 아닙니다',
  USER_ALREADY_EXISTS: '이미 존재하는 사용자입니다',
  COPY_FAILED: '복사에 실패했습니다',
  MIN_LENGTH: '입력 길이가 부족합니다',
  MAX_LENGTH: '입력 길이를 초과했습니다',

  // File domain (:3000 file-service)
  FILE_NOT_FOUND: '파일을 찾을 수 없습니다',
  INVALID_FILE_ID: '잘못된 파일 식별자입니다',
  FILE_SIZE_LIMIT_EXCEEDED: '파일 크기 제한을 초과했습니다',
  INVALID_FILE_FORMAT: '지원하지 않는 파일 형식입니다',
  MONTHLY_QUOTA_EXCEEDED: '월간 저장 용량을 초과했습니다',

  // Auth & Session domain (:3000 / :3001)
  INVALID_TOKEN: '로그인이 필요합니다',
  EXPIRED_TOKEN: '로그인이 필요합니다',
  TOKEN_INVALID: '로그인이 필요합니다',
  TOKEN_EXPIRED: '로그인이 필요합니다',
  REQUIRE_LOGIN: '로그인이 필요합니다',
  AUTH_REQUIRED: '로그인이 필요합니다',
  UNAUTHORIZED: '인증에 실패했습니다',
  INACCESSIBLE_USER: '권한이 없습니다',
  USER_NOT_FOUND: '대상을 찾을 수 없습니다',
  INVALID_AUTH_REQUEST: '잘못된 인증 요청입니다',
  INVALID_NICKNAME: '닉네임 형식이 올바르지 않습니다',
  GOOGLE_AUTH_FAILED: 'Google 인증에 실패했습니다',
  REFRESH_TOKEN_MISSING: '인증 정보가 만료되었습니다',
  REFRESH_TOKEN_INVALID: '인증 정보가 유효하지 않습니다',
  SIGNUP_DISABLED: '신규 가입이 제한되어 있습니다',
  GOOGLE_UPSTREAM_ERROR: '외부 인증 서버 오류입니다',
  NotAuthorizedException: '인증 정보가 올바르지 않습니다',
  UserNotConfirmedException: '이메일 인증이 필요합니다',
  UsernameExistsException: '이미 가입된 이메일입니다',
  InvalidPasswordException: '비밀번호 형식이 올바르지 않습니다',
  CodeDeliveryFailureException: '인증 코드 발송에 실패했습니다',
  ExpiredCodeException: '인증 코드가 만료되었습니다',
  CodeMismatchException: '인증 코드가 일치하지 않습니다',
  LimitExceededException: '요청 한도를 초과했습니다',
  TooManyRequestsException: '요청이 너무 많습니다',
  UserNotFoundException: '사용자를 찾을 수 없습니다',
  InvalidParameterException: '입력값이 올바르지 않습니다',

  // Validation / Network / Gateway / Proxy / Infra common (:3000 / :3001)
  NULL_INPUT: '잘못된 요청입니다',
  EMPTY: '입력값이 비어 있습니다',
  INVALID_PARAMETERS: '입력값이 올바르지 않습니다',
  INVALID_INPUT: '요청 본문 형식이 올바르지 않습니다',
  ADMIN_ACCESS_REQUIRED: '관리자 권한이 필요합니다',
  FORBIDDEN: '접근 권한이 없습니다',
  FORBIDDEN_HOTLINK: '외부 이미지 접근이 차단되었습니다',
  BAD_REQUEST: '잘못된 요청입니다',
  METHOD_NOT_ALLOWED: '허용되지 않은 요청 방식입니다',
  PAYLOAD_TOO_LARGE: '요청 크기가 제한을 초과했습니다',
  UNSUPPORTED_MEDIA_TYPE: '지원하지 않는 콘텐츠 형식입니다',
  TOO_MANY_REQUESTS: '요청 한도를 초과했습니다',
  HTTP_400: '잘못된 요청입니다',
  HTTP_401: '로그인이 필요합니다',
  HTTP_403: '접근 권한이 없습니다',
  HTTP_404: '대상을 찾을 수 없습니다',
  HTTP_405: '허용되지 않은 요청 방식입니다',
  HTTP_406: '처리할 수 없는 요청 형식입니다',
  HTTP_409: '요청 충돌이 발생했습니다',
  HTTP_413: '요청 크기가 제한을 초과했습니다',
  HTTP_415: '지원하지 않는 콘텐츠 형식입니다',
  HTTP_422: '입력값을 처리할 수 없습니다',
  HTTP_429: '요청 한도를 초과했습니다',
  HTTP_500: '서버 오류가 발생했습니다',
  HTTP_502: '서버 연결이 일시 지연됩니다',
  HTTP_503: '서버 연결이 일시 지연됩니다',
  HTTP_504: '서버 연결이 일시 지연됩니다',
  SERVER_CONNECTION_FAIL: '네트워크 연결 실패',
  NETWORK_CONNECTION: '네트워크 연결 실패',
  NETWORK_DISCONNECTED: '네트워크 연결 실패',
  GATEWAY_TIMEOUT: '응답 시간이 초과되었습니다',
  BAD_GATEWAY: '서버 연결에 실패했습니다',
  SERVICE_UNAVAILABLE: '서비스를 사용할 수 없습니다',
  NOT_FOUND: '대상을 찾을 수 없습니다',
  INTERNAL_SERVER_ERROR: '서버 오류가 발생했습니다',
  UPSTREAM_5XX: '서버 응답 오류가 발생했습니다',
  DOWNSTREAM_FAILURE: '연동 서비스 오류가 발생했습니다',
  DOWNSTREAM_TIMEOUT: '연결된 서비스 응답이 지연되었습니다',
  DOWNSTREAM_UNAVAILABLE: '연결된 서비스를 일시 사용할 수 없습니다',
  IMAGE_PROXY_UPSTREAM_ERROR: '이미지를 불러올 수 없습니다',
  IMAGE_PROXY_EMPTY_PAYLOAD: '빈 이미지 응답입니다',
  IMAGE_PROXY_ERROR: '이미지 프록시 오류가 발생했습니다',
  PROXY_ERROR: '서버 연결에 실패했습니다',
  GATEWAY_UNAVAILABLE: '게이트웨이 연결이 지연됩니다',
  FORBIDDEN_PROXY_PATH: '허용되지 않은 요청 경로입니다',
  INFRA_UNAVAILABLE: '서버 연결이 일시 지연됩니다',
  INTERNAL_SERVER: '오류가 발생했습니다',
  API_ERROR: '오류가 발생했습니다',
  UNKNOWN: '오류가 발생했습니다',
};

function lookupErrorLabel(code?: string): string | undefined {
  if (!code) return undefined;
  return ERROR_CODE_LABELS[code] ?? ERROR_CODE_LABELS[code.toUpperCase()];
}

function isShortKoreanMessage(rawDetail?: string): string | undefined {
  if (!rawDetail) return undefined;
  const cleaned = rawDetail.replace(/^\[[^\]]+\]\s*/, '').trim();
  const isShortKoreanOnly =
    cleaned.length > 0 &&
    cleaned.length <= 24 &&
    /[가-힣]/.test(cleaned) &&
    !/[A-Za-z]{2,}/.test(cleaned) &&
    !/[:/\\()]/.test(cleaned) &&
    !/\d{3,}/.test(cleaned);
  return isShortKoreanOnly ? cleaned : undefined;
}

/**
 * UI 토스트용 초단문 에러 메시지 포맷터 (:3000 인자 시그니처 및 :3001 problem 객체 단일 인자 양립)
 */
export function formatShortErrorMessage(problem: Partial<WizlitProblemDetail>): string;
export function formatShortErrorMessage(status?: number, code?: string, rawDetail?: string): string;
export function formatShortErrorMessage(
  statusOrProblem?: number | Partial<WizlitProblemDetail>,
  code?: string,
  rawDetail?: string
): string {
  let status: number | undefined;
  let resolvedCode = code;
  let resolvedDetail = rawDetail;

  if (statusOrProblem !== null && typeof statusOrProblem === 'object') {
    status = statusOrProblem.status;
    resolvedCode = statusOrProblem.code;
    resolvedDetail = statusOrProblem.detail;
  } else {
    status = statusOrProblem;
  }

  const upperCode = (resolvedCode || '').toUpperCase();
  if (
    status === 0 ||
    upperCode === 'NETWORK_DISCONNECTED' ||
    upperCode === 'SERVER_CONNECTION_FAIL' ||
    upperCode === 'NETWORK_CONNECTION'
  ) {
    return '네트워크 연결 실패';
  }

  const domainLabel = lookupErrorLabel(resolvedCode);
  const shortKorean = isShortKoreanMessage(resolvedDetail);

  // 5xx는 내부 원문(detail) 노출을 원천 차단하고 코드 라벨 또는 표준 5xx 한글 문구만 허용
  if (typeof status === 'number' && status >= 500) {
    if (domainLabel && domainLabel !== '오류가 발생했습니다') {
      return domainLabel;
    }
    if (status === 502 || status === 503 || status === 504) {
      return '서버 연결이 일시 지연됩니다';
    }
    return '서버 오류가 발생했습니다';
  }

  // 4xx/미지정 상태: ERROR_CODE_LABELS 우선, 단 INFRA_UNAVAILABLE(4xx defer) 및 범용 HTTP_400+의도적 한글 단문은 예외 허용
  const deferInfraLabel =
    upperCode === 'INFRA_UNAVAILABLE' &&
    typeof status === 'number' &&
    status > 0 &&
    status < 500;
  const allowDetailOverGenericCode = upperCode === 'HTTP_400' && Boolean(shortKorean);
  if (
    domainLabel &&
    domainLabel !== '오류가 발생했습니다' &&
    !deferInfraLabel &&
    !allowDetailOverGenericCode
  ) {
    return domainLabel;
  }

  if (shortKorean) {
    return shortKorean;
  }

  if (status === 400 || upperCode === 'INVALID_PARAMETERS' || upperCode === 'NULL_INPUT') {
    return '잘못된 요청입니다';
  }
  if (status === 401 || upperCode === 'TOKEN_INVALID' || upperCode === 'TOKEN_EXPIRED' || upperCode === 'REQUIRE_LOGIN') {
    return '로그인이 필요합니다';
  }
  if (status === 403 || upperCode === 'INACCESSIBLE_USER') {
    return '권한이 없습니다';
  }
  if (upperCode === 'PROJECT_NOT_FOUND') {
    return '존재하지 않는 프로젝트입니다';
  }
  if (status === 404 || upperCode.endsWith('_NOT_FOUND')) {
    return '대상을 찾을 수 없습니다';
  }
  if (status === 406) {
    return '처리할 수 없는 요청 형식입니다';
  }
  if (status === 409 || upperCode.includes('DUPLICATE') || upperCode.includes('ALREADY_EXISTS')) {
    return '요청 충돌이 발생했습니다';
  }
  if (status === 413) {
    return '요청 크기가 제한을 초과했습니다';
  }
  if (status === 415) {
    return '지원하지 않는 콘텐츠 형식입니다';
  }
  if (status === 422) {
    return '입력값을 처리할 수 없습니다';
  }
  if (status === 429) {
    return '요청 한도를 초과했습니다';
  }
  return '오류가 발생했습니다';
}

/**
 * 비즈니스 도메인 에러 코드 우선 초단문 에러 메시지 포맷터
 */
export function formatDomainErrorMessage(code?: string | number | symbol, rawMessage?: string): string {
  const codeStr = code ? String(code) : '';
  const label = lookupErrorLabel(codeStr);
  if (label) {
    return label;
  }
  return formatShortErrorMessage(undefined, codeStr, rawMessage);
}

/**
 * TraceId 클립보드 복사 유틸 (Clipboard API + 구형 브라우저/비HTTPS execCommand 폴백)
 */
export async function copyTraceIdToClipboard(traceId: string): Promise<boolean> {
  if (!traceId) return false;

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(traceId);
      return true;
    } catch {
      // Fallback to document.execCommand('copy')
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = traceId;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, traceId.length);
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return Boolean(copied);
    } catch {
      return false;
    }
  }
  return false;
}
