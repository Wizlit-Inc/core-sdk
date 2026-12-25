export interface InvalidParam {
  field: string;
  reason: string;
}

export type WizlitProblemVariant = 'error' | 'warning' | 'info' | 'default' | 'success';

export interface WizlitProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  traceId: string; // 예: "ERR-8F3A21", "CADDY-INFRA-ERR", "" (미발급·네트워크 단절 시 빈 문자열)
  requestId?: string; // 게이트웨이/프록시 X-Wizlit-Request-Id (검증 통과 시에만 포함)
  service: string;
  code: string;
  timestamp: string;
  invalidParams?: InvalidParam[];
  variant?: WizlitProblemVariant;
}

export class WizlitProblemError extends Error {
  public readonly problem: WizlitProblemDetail;

  constructor(problem: WizlitProblemDetail) {
    super(problem.detail);
    this.name = 'WizlitProblemError';
    this.problem = problem;
    Object.setPrototypeOf(this, WizlitProblemError.prototype);
  }
}

export interface WizlitSdkConfig {
  authUrl?: string; // 예: "http://localhost:3001" 또는 "https://account.wizlit.com"
  apiBaseUrl?: string; // 예: "http://localhost:8000" 또는 "https://api.wizlit.com"
  service?: string;
  onUnauthorized?: (problem: WizlitProblemDetail) => boolean | void; // true 반환 시 기본 에러 토스트 억제
}

export interface WizlitRequestInit extends RequestInit {
  suppressErrorToast?: boolean;
}

export type WizlitErrorListener = (problem: WizlitProblemDetail) => void;

export type AxiosHeadersLike = Record<string, unknown> & {
  get?: (name: string) => unknown;
};

export interface AxiosResponseLike {
  status?: number;
  statusText?: string;
  data?: unknown;
  headers?: AxiosHeadersLike;
}

export interface AxiosErrorLike {
  name?: string;
  code?: string;
  message?: string;
  isAxiosError?: boolean;
  __CANCEL__?: boolean;
  config?: {
    url?: string;
    method?: string;
    suppressErrorToast?: boolean;
    [key: string]: unknown;
  };
  response?: AxiosResponseLike;
}

export interface ExtractProblemOptions {
  requestUrl?: string;
  defaultService?: string;
  fallbackDetail?: string;
}
