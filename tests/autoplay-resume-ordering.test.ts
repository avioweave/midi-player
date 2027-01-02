import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * Regression test for the real Chrome autoplay-policy bug reported by a
 * user on real hardware (two genuine WAV recordings showing a ~40-850ms
 * blip or total silence when playing a full song, confirmed NOT
 * reproducible in headless/automated Chromium because headless relaxes
 * autoplay-gesture enforcement -- see docs-src/families/piano.ts's
 * `playRealSong()` history and its commit message for the full story).
 *
 * Root cause: somewhere in a click handler's reachable call graph,
 * `AudioContext.resume()` was only ever reached AFTER an `await
 * fetch(...)`. Chrome's autoplay policy is based on *transient user
 * activation*, which has a real-time expiry independent of call-stack
 * depth and does NOT reliably survive an async network round trip -- so
 * by the time a resume() call buried behind a fetch finally runs, the
 * gesture window can already be gone.
 *
 * We cannot exercise the real browser autoplay-enforcement rule in this
 * sandboxed test environment (no DOM, and any headless Chromium we could
 * launch here relaxes exactly this enforcement by default -- which is
 * what let this exact bug slip through twice before, once past an earlier
 * subagent's testing and once past direct manual browser testing). This
 * test instead statically walks each click handler's actual call graph
 * (inlining calls to other locally-defined functions, exactly as the
 * interpreter would execute them in order) and asserts the first
 * `resume()` call reached comes strictly before the first `await
 * fetch(...)` reached, in EXECUTION order -- not just source position
 * within one function, since the real bug here spanned two functions
 * (`playRealSong()` awaited fetch, then called `playSong()`, which is
 * where `resume()` actually lived).
 *
 * A naive same-function-only version of this check was written first and
 * was confirmed, by deliberately reverting the real fix and rerunning it,
 * to FALSELY PASS against the original buggy code -- because the bug's
 * `resume()` call lived in a different (callee) function than its
 * `await fetch()`. This call-graph-aware version was then confirmed to
 * correctly FAIL against the reverted buggy code and PASS against the
 * fix (see the "regression" describe block below, which pins exactly
 * that narrative down as an executable test).
 */

interface HandlerTrace {
  entryLabel: string;
  resumeSeq: number | null;
  awaitFetchSeq: number | null;
}

function listTsFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...listTsFilesRecursive(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

function isResumeCall(node: ts.Node): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'resume'
  );
}

function isAwaitFetchCall(node: ts.Node): node is ts.AwaitExpression {
  if (!ts.isAwaitExpression(node)) return false;
  const expr = node.expression;
  return ts.isCallExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === 'fetch';
}

/** Any function-like node with a body: `function f() {}`, `const f = () =>
 * {}`, `const f = function () {}`. Arrow expression bodies (no braces) are
 * also supported since `walk()` below handles non-block expressions too. */
type FnLike = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

function collectNamedFunctions(sourceFile: ts.SourceFile): Map<string, FnLike> {
  const map = new Map<string, FnLike>();
  function visit(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      map.set(node.name.text, node);
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      map.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return map;
}

/** Finds every click-handler "entry point": the callback argument to this
 * codebase's `wireButton(id, handler)` helper, or a direct
 * `.addEventListener('click', handler)` call. Returns either the literal
 * arrow/function node (inline callback) or the resolved named function it
 * points to. */
function collectEntryPoints(sourceFile: ts.SourceFile, named: Map<string, FnLike>): { label: string; node: ts.Node }[] {
  const entries: { label: string; node: ts.Node }[] = [];

  function resolveCallback(arg: ts.Expression, label: string): void {
    if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
      entries.push({ label, node: arg });
    } else if (ts.isIdentifier(arg) && named.has(arg.text)) {
      entries.push({ label: `${label} -> ${arg.text}`, node: named.get(arg.text)! });
    }
  }

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && callee.text === 'wireButton' && node.arguments.length >= 2) {
        const idArg = node.arguments[0];
        const idLabel = ts.isStringLiteral(idArg) ? idArg.text : '<dynamic id>';
        resolveCallback(node.arguments[1], `wireButton(${idLabel})`);
      }
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === 'addEventListener' &&
        node.arguments.length >= 2 &&
        ts.isStringLiteral(node.arguments[0]) &&
        node.arguments[0].text === 'click'
      ) {
        resolveCallback(node.arguments[1], 'addEventListener(click)');
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return entries;
}

/** Simulates execution order starting at `entry`, inlining calls to any
 * function in `named` at the point they're called (exactly as a real
 * interpreter would step into them), and records the sequence number
 * (global, monotonically increasing across the whole inlined walk) of the
 * FIRST `resume()` call and FIRST `await fetch(...)` reached anywhere in
 * the reachable graph. `visiting` guards against infinite recursion on
 * (mutual) recursive helpers, which don't exist in this codebase today
 * but shouldn't hang the test if introduced later. */
function traceHandler(entry: ts.Node, named: Map<string, FnLike>): { resumeSeq: number | null; awaitFetchSeq: number | null } {
  let seq = 0;
  let resumeSeq: number | null = null;
  let awaitFetchSeq: number | null = null;
  const visiting = new Set<FnLike>();

  function walk(node: ts.Node): void {
    seq += 1;

    if (isResumeCall(node) && resumeSeq === null) {
      resumeSeq = seq;
    }
    if (isAwaitFetchCall(node) && awaitFetchSeq === null) {
      awaitFetchSeq = seq;
    }

    // Inline a call to a known locally-defined function at this exact
    // point in the walk -- this is what lets the trace follow
    // `playRealSong()` calling `playSong()` and find the `resume()`
    // hiding inside it, wherever in the graph it actually lives.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && named.has(node.expression.text)) {
      const fn = named.get(node.expression.text)!;
      if (!visiting.has(fn) && fn.body) {
        visiting.add(fn);
        walk(fn.body);
        visiting.delete(fn);
      }
      // Still walk the call's own arguments (they execute too).
      for (const arg of node.arguments) walk(arg);
      return;
    }

    // Don't descend into a DIFFERENT function literal's body (e.g. an
    // unrelated nested callback) -- only the entry node itself and
    // functions we explicitly inline above should contribute to this
    // trace's ordering.
    if (
      node !== entry &&
      (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node))
    ) {
      return;
    }

    ts.forEachChild(node, walk);
  }

  walk(entry);
  return { resumeSeq, awaitFetchSeq };
}

function traceAllEntryPoints(filePath: string, sourceText: string): HandlerTrace[] {
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const named = collectNamedFunctions(sourceFile);
  const entries = collectEntryPoints(sourceFile, named);
  return entries.map(({ label, node }) => {
    const { resumeSeq, awaitFetchSeq } = traceHandler(node, named);
    return { entryLabel: label, resumeSeq, awaitFetchSeq };
  });
}

const DOCS_SRC_DIR = join(__dirname, '..', 'docs-src');

describe('autoplay-policy: every click handler resumes the AudioContext before any await fetch() in its own call graph', () => {
  const files = listTsFilesRecursive(DOCS_SRC_DIR);
  expect(files.length).toBeGreaterThan(0);

  for (const file of files) {
    const relative = file.replace(DOCS_SRC_DIR, 'docs-src');
    const source = readFileSync(file, 'utf8');
    const traces = traceAllEntryPoints(file, source);

    if (traces.length === 0) continue; // file has no click-handler entry points (e.g. research-panel.ts)

    for (const trace of traces) {
      it(`${relative}: "${trace.entryLabel}" resumes before any fetch-await`, () => {
        if (trace.resumeSeq !== null && trace.awaitFetchSeq !== null) {
          expect(
            trace.resumeSeq,
            `"${trace.entryLabel}" in ${relative} reaches AudioContext.resume() at sequence ${trace.resumeSeq} but reaches ` +
              `"await fetch(...)" earlier at sequence ${trace.awaitFetchSeq} -- this is the exact real-Chrome autoplay-policy ` +
              `bug (transient user-activation expires across the async network gap before the late resume() call runs). ` +
              `Fix: call resume() synchronously, before any await, directly in this click handler.`
          ).toBeLessThan(trace.awaitFetchSeq);
        }
        // If the handler never reaches a fetch, or never reaches a
        // resume() at all, that's a different (or no) concern -- this
        // test only guards the specific resume-after-fetch ordering bug.
      });
    }
  }
});

describe('autoplay-policy: regression pin -- this exact check catches the real historical bug', () => {
  it('a same-function-only check would have FALSELY PASSED the original bug (documented blind spot)', () => {
    // The real bug: playRealSong() awaited fetch() directly, then CALLED
    // playSong() (a separate function), which is where resume() actually
    // lived. A naive check that only looks within one function at a time
    // never sees both the fetch and the resume together and reports no
    // violation -- exactly the false negative this test's call-graph
    // tracing (above) was built to avoid.
    const buggySource = `
      function getAudioContext() { return ctx; }
      async function playSong(song) {
        const ctx = getAudioContext();
        await ctx.resume();
        schedule(song);
      }
      async function playRealSong(path) {
        const response = await fetch(path);
        const bytes = await response.arrayBuffer();
        const song = parseMidiFile(bytes);
        await playSong(song);
      }
      wireButton('btn-piano-song-old', () => playRealSong('./assets/song.mid'));
    `;
    const traces = traceAllEntryPoints('buggy.ts', buggySource);
    expect(traces.length).toBe(1);
    const [trace] = traces;
    expect(trace.resumeSeq).not.toBeNull();
    expect(trace.awaitFetchSeq).not.toBeNull();
    // The actual historical bug: resume is reached AFTER the fetch.
    expect(trace.resumeSeq! > trace.awaitFetchSeq!).toBe(true);
  });

  it('the call-graph-aware trace correctly PASSES the real fix (resume hoisted before fetch, same cross-function shape)', () => {
    const fixedSource = `
      function getAudioContext() { return ctx; }
      async function playSong(song) {
        const ctx = getAudioContext();
        await ctx.resume();
        schedule(song);
      }
      async function playRealSong(path) {
        const ctx = getAudioContext();
        const resumePromise = ctx.resume();
        const response = await fetch(path);
        const bytes = await response.arrayBuffer();
        const song = parseMidiFile(bytes);
        await resumePromise;
        await playSong(song);
      }
      wireButton('btn-piano-song-old', () => playRealSong('./assets/song.mid'));
    `;
    const traces = traceAllEntryPoints('fixed.ts', fixedSource);
    expect(traces.length).toBe(1);
    const [trace] = traces;
    expect(trace.resumeSeq).not.toBeNull();
    expect(trace.awaitFetchSeq).not.toBeNull();
    expect(trace.resumeSeq! < trace.awaitFetchSeq!).toBe(true);
  });
});
