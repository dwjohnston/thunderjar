/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Session Id: session_01LCLeLiDEM5mQ2hbv6fEsGg
 * Supervising engineer: Claude <noreply@anthropic.com>
 *
 *
 * Humans: add your notes here
 *
 *
 */
// Runs the real oxlint, with only this rule on, over one temp file per snippet.
// oxlint's own RuleTester refuses to run under Bun.
import { $ } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const PLUGIN = Bun.fileURLToPath(new URL("plugin.ts", import.meta.url));
const REPO_ROOT = Bun.fileURLToPath(new URL("../..", import.meta.url));

const VALID: Record<string, string> = {
  "an injected clock's setTimeout": "clock.setTimeout(ring, 1000);",
  "an injected ulid": "const id = deps.random.ulid();",
  "an injected fetch": "const page = await deps.http.fetch(url);",
  "a line comment": "// reads process.env.HOME\nconst a = 1;",
  "a block comment": "/* Date.now() */ const a = 1;",
  "a string": 'const hint = "set process.env.HOME";',
  "a template string": "const hint = `call Date.now() later`;",
  "a date from a value": "const birthday = new Date('2000-01-01');",
  "a $ template without an import": "const price = $`10`;",
  "a $ template imported from elsewhere": 'import { $ } from "./money";\nconst price = $`10`;',
  "import type": 'import type { Stats } from "node:fs";',
  "an inline type import": 'import { type Stats } from "node:fs";',
  "a parameter named setTimeout": "function wait(setTimeout: (f: () => void) => void) { setTimeout(ring); }",
  "a local named process": "const process = { env: {} };\nconst home = process.env;",
};

const INVALID: Record<string, [code: string, kind: string]> = {
  "Date.now()": ["const now = Date.now();", "clock"],
  "new Date()": ["const today = new Date();", "clock"],
  "a bare setTimeout": ["setTimeout(ring, 1000);", "timers"],
  "Bun.sleep": ["await Bun.sleep(100);", "timers"],
  "Math.random": ["const n = Math.random();", "random"],
  "a bare ulid()": ['import { ulid } from "ulid";\nconst id = ulid();', "random"],
  "process.env": ["const home = process.env.HOME;", "env"],
  "process.cwd": ["const here = process.cwd();", "env"],
  "Bun.file": ["const text = await Bun.file('notes.txt').text();", "filesystem"],
  "file imported from bun": ['import { file } from "bun";\nconst text = await file("notes.txt").text();', "filesystem"],
  "an import from node:fs": ['import { readFile } from "node:fs/promises";', "filesystem"],
  "Bun's $": ['import { $ } from "bun";\nawait $`ls`;', "shell"],
  "Bun's $, renamed": ['import { $ as sh } from "bun";\nawait sh`ls`;', "shell"],
  "an import from node:child_process": ['import { spawn } from "node:child_process";', "process"],
  "fetch": ["const page = await fetch(url);", "network / db"],
  "process.exit": ["process.exit(1);", "stdio / signals"],
  "console.log": ["console.log('hello');", "stdio / signals"],
};

type Diagnostic = { message: string; code: string; filename: string };

let dir = "";
/** The rule's messages, by temp file name. */
const messagesByFile = new Map<string, string[]>();

beforeAll(async () => {
  dir = (await $`mktemp -d`.text()).trim();
  const config = { jsPlugins: [PLUGIN], rules: { "thunderjar/no-ambient-nondeterminism": "error" } };
  await Bun.write(`${dir}/.oxlintrc.json`, JSON.stringify(config));
  const snippets = [...Object.values(VALID), ...Object.values(INVALID).map(([code]) => code)];
  await Promise.all(snippets.map((code, i) => Bun.write(`${dir}/${i}.ts`, code)));
  // `oxlint` exits 1 when it reports anything.
  const out = await $`${REPO_ROOT}/node_modules/.bin/oxlint -c ${dir}/.oxlintrc.json -f json ${dir}`.cwd(dir).nothrow().text();
  const { diagnostics }: { diagnostics: Diagnostic[] } = JSON.parse(out);
  // oxlint's default rules run too, e.g. no-unused-vars.
  for (const d of diagnostics.filter((d) => d.code.includes("no-ambient-nondeterminism"))) {
    const name = d.filename.split("/").pop() ?? "";
    messagesByFile.set(name, [...(messagesByFile.get(name) ?? []), d.message]);
  }
});

afterAll(async () => {
  if (dir) await $`rm -rf ${dir}`;
});

/** The rule's messages for the snippet `code`. */
function messages(code: string): string[] {
  const snippets = [...Object.values(VALID), ...Object.values(INVALID).map(([c]) => c)];
  return messagesByFile.get(`${snippets.indexOf(code)}.ts`) ?? [];
}

/** The kinds reported for the snippet `code`, e.g. "clock". */
const kinds = (code: string) => messages(code).map((m) => /^Ambient non-determinism \(([^)]+)\)/.exec(m)?.[1] ?? m);

describe("no-ambient-nondeterminism", () => {
  for (const [name, code] of Object.entries(VALID)) {
    test(`allows ${name}`, () => {
      expect(kinds(code)).toEqual([]);
    });
  }

  for (const [name, [code, kind]] of Object.entries(INVALID)) {
    test(`flags ${name} as ${kind}`, () => {
      expect(kinds(code)).toEqual([kind]);
    });
  }

  test("names the kind and says to inject the service", () => {
    expect(messages("const now = Date.now();")).toEqual([
      "Ambient non-determinism (clock): `Date.now`. Inject the service from src/services instead (e.g. Clock, Random, Fs), and take it as a dependency.",
    ]);
  });
});
