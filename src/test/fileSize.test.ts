// FILE SIZE: a source file stays under 400 lines, a test file under 600.
// Files already over are listed with a ceiling they may not pass. Lower a number when you
// shrink a file; delete its row once it is back under the limit (the test insists), so the
// list only ever gets shorter. Split by responsibility, never to dodge the number.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE_LIMIT = 400;
const TEST_LIMIT = 600;
const ROOT = join(__dirname, "..", "..");
const TREES = ["src","convex","scripts"];
const SKIP_DIR = new Set(["node_modules","_generated","dist","build",".output",".vinxi","synced"]);
const CODE = /\.(ts|tsx|mjs|js)$/;
const TEST = /\.(test|spec)\.[tj]sx?$/;

/** Files over the limit, and the length each may not pass. */
const ALLOWED: Record<string, number> = {
  "convex/crons.ts": 567,
  "convex/gates.ts": 440,
  "convex/memberRemoval.ts": 492,
  "convex/otpRedeem.ts": 422,
  "convex/registration.ts": 449,
  "convex/signIn.ts": 607,
  "convex/signInGate.ts": 604,
  "convex/signInInvariants.test.ts": 888,
  "convex/test.sourceScan.ts": 619,
};

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(join(ROOT, dir))) return out;
  for (const name of readdirSync(join(ROOT, dir))) {
    if (SKIP_DIR.has(name) || name === "fileSize.test.ts") continue;
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (CODE.test(name)) out.push(rel);
  }
  return out;
}

const FILES = TREES.flatMap((t) => walk(t));
const length = (f: string) => readFileSync(join(ROOT, f), "utf8").trimEnd().split("\n").length;
const limitOf = (f: string) => (TEST.test(f) ? TEST_LIMIT : SOURCE_LIMIT);

describe("file size", () => {
  it("no file passes its limit, or its ceiling when listed", () => {
    const bad = FILES.flatMap((f) => {
      const n = length(f);
      const cap = ALLOWED[f] ?? limitOf(f);
      return n > cap ? [`${f}: ${n} lines (limit ${cap})`] : [];
    });
    expect(bad).toEqual([]);
  });

  it("every listed file still exists and is still over the limit", () => {
    const stale = Object.keys(ALLOWED).filter((f) => !FILES.includes(f) || length(f) <= limitOf(f));
    expect(stale).toEqual([]);
  });
});
