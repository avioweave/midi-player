/**
 * Minimal ambient type for Node builtins -- this project has no
 * `@types/node` dependency (everything else avoids Node builtins in
 * typechecked code; `scripts/*.ts` uses them too but isn't in
 * `tsconfig.json`'s `include`). `tests/piano-realtime-duration.test.ts`
 * needs `node:fs`'s `readFileSync` to load the real `.mid` fixtures from
 * `docs/assets/` for a genuine (non-mocked, non-toy) realtime regression
 * test; `tests/autoplay-resume-ordering.test.ts` needs `readdirSync`/
 * `statSync` (to walk `docs-src/**` looking for click handlers) and
 * `node:path`'s `join` (to build those paths) plus the ambient
 * `__dirname` every CommonJS-style test file gets at runtime under
 * vitest's Node environment. Narrow and local on purpose: just the
 * functions/signatures actually used, not a full `@types/node` surface.
 */
declare module 'node:fs' {
  export function readFileSync(path: URL | string): Buffer;
  export function readFileSync(path: URL | string, encoding: string): string;
  export function readdirSync(path: string): string[];
  export function statSync(path: string): { isDirectory(): boolean; isFile(): boolean };
}

declare module 'node:path' {
  export function join(...segments: string[]): string;
}

declare const __dirname: string;

interface Buffer extends Uint8Array {}
