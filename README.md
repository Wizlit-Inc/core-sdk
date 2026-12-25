# @wizlit/core-sdk

> 🎯 **목적**: UI 프레임워크(React, Next.js 등) 의존성 0%의 순수 TypeScript 기반 Headless 클라이언트 코어 SDK.
> 🧭 **단일 원천(SSOT)**: [`/references/runbooks/ERROR_HANDLING_AND_TRACING.md`](/references/runbooks/ERROR_HANDLING_AND_TRACING.md) 2.2절

---

## 1. 모듈 구조 (라우팅 표)

| 파일 경로 | 핵심 역할 |
| :--- | :--- |
| `src/types.ts` | RFC 9457 `WizlitProblemDetail`, `InvalidParam`, `WizlitSdkConfig`, `WizlitRequestInit`, `WizlitErrorListener`, `AxiosErrorLike`, `WizlitProblemError` 정의 |
| `src/event-bus.ts` | SSR/CSR 런타임 분기 기반 `CustomEvent` 에러 버스(`wizlitErrorBus`, `WIZLIT_PROBLEM_EVENT`) 및 2000ms `dedupKey` 중복 억제 |
| `src/format.ts` | `SERVER_TRACE_ID_PATTERN` (`/^ERR-[0-9A-HJ-KM-NP-Z]{6}$/`), `isServerTraceId`(`CADDY-INFRA-ERR` 허용), `:3000`/`:3001`/게이트웨이·인증 `ERROR_CODE_LABELS` (74종), `formatShortErrorMessage`(502/503/504 폴백 및 `INFRA_UNAVAILABLE` 4xx defer), `formatDomainErrorMessage`, `copyTraceIdToClipboard` |
| `src/client.ts` | `configureWizlitSdk`, `getWizlitSdkConfig`, `shouldBypassError`/`Url`, `isBackendApiUrl`, `createSyntheticProblem`/`normalizeProblemDetail`(가짜 `traceId` 미생성·`""` 폴백), `extractProblemFromResponse`(`clone()` 스트림 보존), `extractProblemFromAxiosError`, `wizlitFetch`, `wizlitServerFetch`, `installFetchErrorInterceptor` |
| `src/index.ts` | 패키지 공개 API 배럴 익스포트 |
| `src/client.test.ts` | Node 내장 테스트 러너(`node --test`) 기반 방어선, `isServerTraceId`, RSC/Prefetch·프록시·로그아웃 바이패스, 2000ms dedup, 스트림 보존, 74종 라벨, Axios/Fetch 인터셉터 단위 테스트 |
| `src/node-test.d.ts` | `node:test`·`node:assert/strict` 앰비언트 타입 선언(`@types/node` 무의존 `tsc` 컴파일 지원) |
| `.github/workflows/publish.yml` | Git Tag(`v*`) 기반 인라인 버전 주입 및 npm(`staging`/`latest`) 자동 배포 파이프라인 |

---

## 2. 핵심 방어선 (Gotchas)

1. **`Headers` 인스턴스 스프레드 증발 방어**: `new Headers(init?.headers)`로 생성 후 `Accept` 기본 헤더를 주입하여 `Headers` 인스턴스 전달 시 프로퍼티가 유실되는 현상 원천 차단.
2. **빈 응답 바디(`204 No Content`, `Content-Length: 0`) 파싱 방어**: `response.json()` 직행 대신 상태 코드와 텍스트 길이를 선행 확인하여 `SyntaxError: Unexpected end of JSON input` 크래시 차단.
3. **Cookie-First 401 SSO 리다이렉트**: 브라우저 런타임에서 `401 Unauthorized` 수신 시 에러 토스트를 띄우지 않고 중앙 인증 허브(`/signin?redirect=...`)로 즉시 이동(`AbortError` 발생).
4. **백엔드 API 스코프 한정 및 Next.js RSC/Prefetch·프록시·로그아웃 바이패스**: `installFetchErrorInterceptor`는 `/api/*` 및 `sdkConfig.apiBaseUrl` 매칭 요청만 감시(`isBackendApiUrl`)하며, Next.js App Router RSC/Prefetch(`?_rsc=` 쿼리, `RSC`/`Next-Router-Prefetch`/`Next-Router-State-Tree` 헤더), 비-API 페이지 경로(`/user/*` 등), `/api/link-preview`, `/api/embed-preview`, `/api/image-proxy`, `/api/auth/logout`(상태코드 무관), `/_next/`, `/health`, `HEAD` 요청 및 `NEXT_REDIRECT`/`NEXT_NOT_FOUND`·`AbortError`/`CanceledError`/`ERR_CANCELED` 예외를 원천 바이패스.
5. **정식 서버 `ERR-XXXXXX` / `CADDY-INFRA-ERR` 검증(`isServerTraceId`), 스트림 보존 및 중복 억제**: `SERVER_TRACE_ID_PATTERN` (`/^ERR-[0-9A-HJ-KM-NP-Z]{6}$/`, 혼동문자 `I`/`L`/`O` 제외)은 하위호환 유지하고, `isServerTraceId`에서만 `CADDY-INFRA-ERR` 고정 토큰을 추가 수용. 비-JSON·네트워크 단절(`status: 0`)·미발급 시 가짜 `SYNTHETIC-*`/`CLIENT-NET-ERR` 대신 빈 문자열(`""`) 할당; `INFRA_UNAVAILABLE`는 `4xx` 비-JSON 합성 응답이 상태코드 라벨(400/401/403/404 등)을 우선 타도록 `5xx`/미지정 시에만 매핑; `response.clone()`으로 호출부 스트림(`bodyUsed=false`) 보존 및 `dedupKey(${status}|${code}|${detail})` 2000ms 중복 토스트 억제.

---

## 3. 빌드, 패키징 및 배포

- **빌드**: `npm run build` (`tsc` 실행, `src/` ➔ `dist/index.js`·`dist/index.d.ts` 생성)
- **단위 테스트**: `npm test` (`node --test dist/client.test.js` 실행, 사전 빌드 필수)
- **패키징 검증**: `npm pack` (`wizlit-core-sdk-0.1.0.tgz` 로컬 생성, `*.tgz`는 `.gitignore` 제외)
- **일괄 검증**: `npm run build && npm test` (PowerShell: `npm run build; if ($LASTEXITCODE -eq 0) { npm test }`)
- **태그 배포**: `VERSIONING.md` 2.1.1절에 따라 `vX.Y.Z-staging.N`(`--tag staging`) / `vX.Y.Z`(`--tag latest`) Git Tag 푸시 시 `.github/workflows/publish.yml` 자동 발행
- **패키지 의존성**: 런타임 `dependencies` 없음 (`devDependencies`: `typescript`)
