export interface InvalidParam {
  field: string;
  reason: string;
}

export interface WizlitProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  traceId: string; // 예: "ERR-8F3A21", "CADDY-INFRA-ERR", "CLIENT-NET-ERR"
  service: string;
  code: string;
  timestamp: string;
  invalidParams?: InvalidParam[];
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
