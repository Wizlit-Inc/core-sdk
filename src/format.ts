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

  // Validation / Network / Gateway / Proxy / Infra common (:3000 / :3001)
  NULL_INPUT: '잘못된 요청입니다',
  EMPTY: '입력값이 비어 있습니다',
  INVALID_PARAMETERS: '입력값이 올바르지 않습니다',
  HTTP_400: '잘못된 요청입니다',
  HTTP_405: '허용되지 않은 요청 방식입니다',
  SERVER_CONNECTION_FAIL: '네트워크 연결 실패',
  NETWORK_CONNECTION: '네트워크 연결 실패',
  NETWORK_DISCONNECTED: '네트워크 연결 실패',
  GATEWAY_TIMEOUT: '응답 시간이 초과되었습니다',
  BAD_GATEWAY: '서버 연결에 실패했습니다',
  SERVICE_UNAVAILABLE: '서비스를 사용할 수 없습니다',
  NOT_FOUND: '대상을 찾을 수 없습니다',
  INTERNAL_SERVER_ERROR: '서버 오류가 발생했습니다',
  DOWNSTREAM_FAILURE: '연동 서비스 오류가 발생했습니다',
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
    cleaned.length <= 18 &&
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

  const shortKorean = isShortKoreanMessage(resolvedDetail);
  if (shortKorean) {
    return shortKorean;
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

  // 범용 fallback('오류가 발생했습니다') 코드는 아래 HTTP status 판별을 가리지 않도록 제외
  // INFRA_UNAVAILABLE는 4xx 비-JSON 합성 응답이 400/401/403/404 등 상태 라벨을 우선 타도록 5xx/미지정 시에만 적용
  const domainLabel = lookupErrorLabel(resolvedCode);
  const deferInfraLabel =
    upperCode === 'INFRA_UNAVAILABLE' &&
    typeof status === 'number' &&
    status > 0 &&
    status < 500;
  if (domainLabel && domainLabel !== '오류가 발생했습니다' && !deferInfraLabel) {
    return domainLabel;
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
  if (status === 409 || upperCode.includes('DUPLICATE') || upperCode.includes('ALREADY_EXISTS')) {
    return '요청 충돌이 발생했습니다';
  }
  if (status === 429) {
    return '요청 한도를 초과했습니다';
  }
  if (status === 502 || status === 503 || status === 504) {
    return '서버 연결이 일시 지연됩니다';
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
