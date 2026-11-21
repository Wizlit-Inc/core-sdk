export {
  type InvalidParam,
  type WizlitProblemVariant,
  type WizlitProblemDetail,
  WizlitProblemError,
  type WizlitSdkConfig,
  type WizlitRequestInit,
  type WizlitErrorListener,
  type AxiosHeadersLike,
  type AxiosResponseLike,
  type AxiosErrorLike,
  type ExtractProblemOptions,
} from './types';

export {
  WIZLIT_PROBLEM_EVENT,
  wizlitErrorBus,
} from './event-bus';

export {
  SERVER_TRACE_ID_PATTERN,
  isServerTraceId,
  ERROR_CODE_LABELS,
  formatShortErrorMessage,
  formatDomainErrorMessage,
  copyTraceIdToClipboard,
} from './format';

export {
  configureWizlitSdk,
  getWizlitSdkConfig,
  shouldBypassError,
  shouldBypassUrl,
  isBackendApiUrl,
  createSyntheticProblem,
  normalizeProblemDetail,
  extractProblemFromResponse,
  extractProblemFromAxiosError,
  wizlitFetch,
  wizlitServerFetch,
  installFetchErrorInterceptor,
} from './client';
