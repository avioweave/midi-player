/**
 * Minimal ambient type for `node:fs`'s `readFileSync` -- this project has
 * no `@types/node` dependency (everything else avoids Node builtins in
 * typechecked code; `scripts/*.ts` uses them too but isn't in
 * `tsconfig.json`'s `include`). `tests/piano-realtime-duration.test.ts`
 * needs it to load the real `.mid` fixtures from `docs/assets/` for a
 * genuine (non-mocked, non-toy) realtime regression test. Narrow and
 * local on purpose: just the one function/signature actually used.
 */
declare module 'node:fs' {
  export function readFileSync(path: URL | string): Buffer;
}

interface Buffer extends Uint8Array {}
