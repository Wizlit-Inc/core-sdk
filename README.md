# @wizlit/core-sdk

> 🎯 **목적**: UI 프레임워크(React, Next.js 등) 의존성 0%의 순수 TypeScript 기반 Headless 클라이언트 코어 SDK.
> 🧭 **단일 원천(SSOT)**: [`/references/runbooks/ERROR_HANDLING_AND_TRACING.md`](/references/runbooks/ERROR_HANDLING_AND_TRACING.md) 2.2절

---

## 1. 모듈 구조 (라우팅 표)

| 파일 경로 | 핵심 역할 |
| :--- | :--- |
| `src/types.ts` | RFC 9457 `WizlitProblemDetail`(`requestId?` 포함), `InvalidParam`, `WizlitSdkConfig`(`onUnauthorized` 포함), `WizlitRequestInit`, `WizlitErrorListener`, `AxiosErrorLike`, `WizlitProblemError` 정의 |
| `src/event-bus.ts` | SSR/CSR 런타임 분기 기반 `CustomEvent` 에러 버스(`wizlitErrorBus`, `WIZLIT_PROBLEM_EVENT`) 및 2000ms `dedupKey` 중복 억제 |
| `src/format.ts` | `SERVER_TRACE_ID_PATTERN` (`/^ERR-[0-9A-HJ-KM-NP-Z]{6}$/`), `isServerTraceId`(`CADDY-INFRA-ERR` 허용), `ERROR_CODE_LABELS` (106종), `formatShortErrorMessage`(5xx 원문 마스킹, 4xx 코드 우선, `HTTP_400` 단문 예외, 406/413/415/422/429/502-504 폴백), `formatDomainErrorMessage`, `copyTraceIdToClipboard` |
| `src/guards.ts` | `normalizeBaseUrl`, `isLocalBrowser`, `isBackendApiUrl`(동일 출처 가드·대소문자 무관), `shouldBypassUrl`(세그먼트 경계 일치·인프라 헬스 프로브 엄격 매칭), `hasRscQuery`, `hasRscOrPrefetchHeader`(`try/catch`), `isSignalAborted` |
| `src/client.ts` | `configureWizlitSdk`(trailing slash 정규화·lazy `authUrl`), `getWizlitSdkConfig`, `shouldBypassError`, `createSyntheticProblem`/`normalizeProblemDetail`(`x-service-name`·`x-wizlit-request-id` 폴백 및 검증), `extractProblemFromResponse`(`clone()` 스트림 보존), `extractProblemFromAxiosError`, `wizlitFetch`(인터셉터 우회·`pathname` 401 리다이렉트), `wizlitServerFetch`(`cache: 'no-store'`·`suppressErrorToast: true` 강제 및 `GATEWAY_INTERNAL_URL` 상대경로 폴백), `installFetchErrorInterceptor`(`onUnauthorized`·언로드 억제) |
| `src/index.ts` | 패키지 공개 API 배럴 익스포트 |
| `src/format.test.ts` | `isServerTraceId`, 106종 `ERROR_CODE_LABELS`, 5xx 마스킹/우선순위, 클립보드 복사 단위 테스트 |
| `src/client.test.ts` | 방어선, 401 우회/`onUnauthorized`, 동일 출처 가드, 세그먼트 경계, Abort/Unload 억제, 스트림 보존, Axios/Fetch 인터셉터 단위 테스트 |
| `src/guards.test.ts` | 엄격 인프라 헬스 프로브(`/health`, `/healthz`, `/actuator/health`, `/actuator/health/*`) 바이패스 및 비즈니스 `*/health` 경로 미우회 단위 테스트 |
| `src/node-test.d.ts` | `node:test`·`node:assert/strict` 앰비언트 타입 선언(`@types/node` 무의존 `tsc` 컴파일 지원) |
| `scripts/build.mjs` | `dist/` 클린 후 CJS(`dist/*.js`, `.d.ts`) + ESM(`dist/*.mjs`, `.d.mts`, 상대경로 `.mjs` 재작성) 이중 빌드 |
| `tsconfig.build.json` / `tsconfig.esm.json` / `tsconfig.test.json` | 배포 빌드(테스트 제외), ESM 빌드, `.test-dist/` 테스트 격리 컴파일 설정 |
| `.github/workflows/publish.yml` | Git Tag(`v*`) 기반 checkout(`inputs.tag || github.ref`), 인라인 버전 주입 및 npm(`staging`/`latest`) 자동 배포 파이프라인 |

---

## 2. 핵심 방어선 (Gotchas)

1. **`Headers` 인스턴스 스프레드 증발 방어**: `new Headers(init?.headers)`로 생성 후 `Accept` 기본 헤더를 주입하고, `hasRscOrPrefetchHeader`의 헤더 파싱을 `try/catch`로 보호.
2. **빈 응답 바디(`204 No Content`, `Content-Length: 0`) 파싱 방어**: `response.json()` 직행 대신 상태 코드와 텍스트 길이를 선행 확인하여 `SyntaxError` 크래시 차단.
3. **Cookie-First 401 SSO 리다이렉트 & 레이스 차단**: `wizlitFetch`는 모듈 내부 `WeakSet`으로 `installFetchErrorInterceptor`를 우회하여 이중 클론·토스트 레이스를 원천 차단하고, `window.location.pathname`이 `/signin` 또는 `/signin/*`가 아닐 때만 lazy 계산된 `authUrl`로 이동(`?from=/signin` 정상 리다이렉트). raw `window.fetch()` 401은 `onUnauthorized(problem)`이 `true` 반환 시에만 기본 토스트 억제.
4. **동일 출처 가드, 세그먼트 경계 및 Abort/Unload 억제**: `isBackendApiUrl`은 브라우저에서 동일 출처 `/api/*` 또는 정규화된 `apiBaseUrl`만 감시하여 서드파티 `https://...`·`//...` `/api/*` 요청을 무시. `shouldBypassUrl`은 `/api/auth/{me,refresh,sync,session,logout}` 및 `/api/{link-preview,embed-preview,image-proxy}`를 세그먼트 경계로만 판별(`/api/auth/members`, `/api/auth/sessions` 미우회). `signal.aborted`(커스텀 abort reason 포함) 및 `beforeunload`/`pagehide`(`pageshow` 복원) 중 네트워크 단절 토스트 억제.
5. **5xx 원문 마스킹 & 정식 TraceId 검증**: `formatShortErrorMessage`는 `status >= 500`에서 짧은 한글 원문이라도 절대 노출하지 않고 `ERROR_CODE_LABELS` 또는 표준 5xx 안내만 반환. `SERVER_TRACE_ID_PATTERN`은 하위호환 유지하고 `isServerTraceId`에서만 `CADDY-INFRA-ERR` 고정 토큰을 추가 수용. 미발급·오프라인 단절 시 빈 문자열(`""`) 할당.

---

## 3. 빌드, 패키징 및 배포

- **이중 빌드(CJS + ESM)**: `npm run build` (`node scripts/build.mjs`, `dist/`에 테스트 파일 0건)
- **패키징 사전 훅**: `prepack` -> `npm run build` 자동 실행 (`files: ["dist"]`)
- **단위 테스트**: `npm test` (`tsc -p tsconfig.test.json && node --test .test-dist/client.test.js .test-dist/format.test.js`)
- **배포 전 확인**: `npm pack --dry-run`으로 `dist/` 내 테스트 파일 부재 검증
- **태그 배포**: `VERSIONING.md` 2.1.1절에 따라 `vX.Y.Z-staging.N`(`--tag staging`) / `vX.Y.Z`(`--tag latest`) Git Tag 푸시 시 `.github/workflows/publish.yml` 자동 발행 (`package.json` `version`은 `0.1.0` 유지)
- **패키지 의존성**: 런타임 `dependencies` 없음 (`devDependencies`: `typescript`)
