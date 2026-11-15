declare module 'node:test' {
  export function describe(name: string, fn: () => void | Promise<void>): Promise<void>;
  export function it(name: string, fn: () => void | Promise<void>): Promise<void>;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
}

declare module 'node:assert/strict' {
  function assert(value: unknown, message?: string | Error): asserts value;
  namespace assert {
    function equal<T>(actual: T, expected: T, message?: string | Error): void;
    function deepEqual<T>(actual: T, expected: T, message?: string | Error): void;
    function ok(value: unknown, message?: string | Error): asserts value;
    function rejects(
      block: (() => Promise<unknown>) | Promise<unknown>,
      error?: RegExp | Function | Object | Error,
      message?: string | Error
    ): Promise<void>;
  }
  export default assert;
}
