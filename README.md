# @wizlit/core-sdk

> 🎯 **목적**: UI 프레임워크(React, Next.js 등) 의존성 0%의 순수 TypeScript 기반 Headless 클라이언트 코어 SDK.
> 🧭 **단일 원천(SSOT)**: [`/references/runbooks/ERROR_HANDLING_AND_TRACING.md`](/references/runbooks/ERROR_HANDLING_AND_TRACING.md) 2.2절

---

## 1. 모듈 구조 (라우팅 표)

| 파일 경로 | 핵심 역할 |
| :--- | :--- |
| `src/types.ts` | RFC 9457 `WizlitProblemDetail`, `InvalidParam` 인터페이스 및 `WizlitProblemError` 커스텀 예외 클래스 정의 |
| `src/event-bus.ts` | SSR/CSR 런타임 분기(`typeof window`) 기반 `CustomEvent` 에러 브로드캐스트 버스(`wizlitErrorBus`) |
| `src/client.ts` | `configureWizlitSdk`, `wizlitFetch`, `wizlitServerFetch` 및 5대 방어선 구현 |
| `src/index.ts` | 패키지 공개 API 배럴 익스포트 |
| `src/client.test.ts` | Node 내장 테스트 러너(`node --test`) 기반 5대 방어선 및 코어 기능 단위 테스트 |
| `src/node-test.d.ts` | `node:test`·`node:assert/strict` 앰비언트 타입 선언(`@types/node` 무의존 `tsc` 컴파일 지원) |

---

## 2. 5대 핵심 방어선 (Gotchas)

1. **`Headers` 인스턴스 스프레드 증발 방어**: `new Headers(init?.headers)`로 생성 후 `Accept` 기본 헤더를 주입하여 `Headers` 인스턴스 전달 시 프로퍼티가 유실되는 현상 원천 차단.
2. **빈 응답 바디(`204 No Content`, `Content-Length: 0`) 파싱 방어**: `response.json()` 직행 대신 상태 코드와 텍스트 길이를 선행 확인하여 `SyntaxError: Unexpected end of JSON input` 크래시 차단.
3. **Cookie-First 401 SSO 리다이렉트**: 브라우저 런타임에서 `401 Unauthorized` 수신 시 에러 토스트를 띄우지 않고 중앙 인증 허브(`/signin?redirect=...`)로 즉시 이동(`AbortError` 발생).
4. **Next.js 15 RSC 제어 흐름 및 `AbortError` 바이패스**: `digest`가 `NEXT_REDIRECT` 또는 `NEXT_NOT_FOUND`로 시작하는 예외와 `AbortError`/`ERR_CANCELED`는 합성 에러 변환 및 토스트 발행 없이 상위로 즉시 재투척.
5. **502 Bad Gateway HTML 및 네트워크 단절 Synthetic 폴백**: 비-JSON 응답(Caddy/Nginx HTML 등) 또는 오프라인(`status: 0`) 발생 시 `X-Trace-Id` 헤더를 추출하거나 `CLIENT-NET-ERR`/`SYNTHETIC-{status}` 합성 `WizlitProblemDetail`로 정규화.

---

## 3. 빌드 및 테스트

- **빌드**: `npm run build` (`tsc` 실행, `src/` ➔ `dist/index.js`·`dist/index.d.ts` 및 테스트 JS 생성)
- **단위 테스트**: `npm test` (`node --test dist/client.test.js` 실행, 사전 빌드 필수)
- **일괄 검증**: `npm run build && npm test` (PowerShell: `npm run build; if ($LASTEXITCODE -eq 0) { npm test }`)
- **패키지 의존성**: 런타임 `dependencies` 없음 (`devDependencies`: `typescript`)
