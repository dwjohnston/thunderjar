/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Session Id: session_01LCLeLhW7p3Zf3iMZbeL7t9
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// A git repository in memory, for tests of code that runs git through the Process service. It answers
// a FakeProcess's `git` calls from its own commits, trees, tags and refs, so a test checks what the
// repository holds afterwards, not which commands were run.
//
//   const repo = new FakeGitRepo("/repo");
//   const process = new FakeProcess().on(repo.matches, repo.script);
//   repo.commit("First", { "README.md": "hello\n" });
//
// It knows the plumbing capture uses, not all of git: an unknown command throws, naming it.
// `push`, `fetch` and `ls-remote` do nothing and exit 0; script them ahead of the repo to say otherwise.
import { CryptoHasher } from "bun";
import type { ProcessCall, ScriptedOutput } from "../services/Process/FakeProcess.ts";

type Files = Record<string, string>;
type Commit = { type: "commit"; tree: string; parents: string[]; message: string; author: string; date: string };
type Tree = { type: "tree"; files: Files };
type Tag = { type: "tag"; object: string; text: string };
type GitObject = Commit | Tree | Tag;

/** The ID git gives a tree with no files. */
export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const ok = (stdout = ""): ScriptedOutput => ({ stdout: stdout === "" ? "" : `${stdout}\n` });
const failed = (stderr: string, exitCode = 1): ScriptedOutput => ({ exitCode, stderr: `${stderr}\n` });

export class FakeGitRepo {
  /** Every ref, by its full name, e.g. `refs/heads/main`. */
  readonly refs = new Map<string, string>();
  /** The working tree: each file's path and text. A test changes it as an editor would. */
  files: Files = {};
  /** The branch that is checked out. */
  branch = "main";
  /** When the next commit is made, unless the command sets `GIT_COMMITTER_DATE`. */
  now = "2026-01-01T00:00:00+00:00";
  /** The `push`, `fetch` and `ls-remote` commands run, as their arguments. */
  readonly remoteCalls: string[][] = [];
  /** Whether a command staged into the repository's own index, instead of a copy. */
  indexTouched = false;
  private readonly objects = new Map<string, GitObject>();
  private readonly staged = new Map<string, Files>();

  /** `root` is the top of the working tree. A command run in a folder outside it fails, as outside any repository. */
  constructor(readonly root: string) {}

  /** Whether a FakeProcess call is a git command: pass to `FakeProcess.on` with `script`. */
  readonly matches = (call: ProcessCall): boolean => call.argv[0] === "git";

  /** Answers a git command a FakeProcess was asked to run. */
  readonly script = (call: ProcessCall): ScriptedOutput => this.run(call);

  // --- what a test does to the repository, as a user or an agent would ---

  /** Commits `changes` on the checked-out branch, on top of what it holds, and writes them to the working tree. */
  commit(message: string, changes: Files = {}): string {
    const head = this.resolve("HEAD");
    const files = { ...(head ? this.filesAt(head) : {}), ...changes };
    this.files = { ...this.files, ...changes };
    const oid = this.store({ type: "commit", tree: this.tree(files), parents: head ? [head] : [], message: `${message}\n`, author: "Test <test@example.com>", date: this.now });
    this.refs.set(`refs/heads/${this.branch}`, oid);
    return oid;
  }

  /** Replaces the branch's last commit with one of the same tree and parents, and a new message. */
  amend(message: string): string {
    const head = this.commitAt("HEAD");
    const oid = this.store({ ...head, message: `${message}\n` });
    this.refs.set(`refs/heads/${this.branch}`, oid);
    return oid;
  }

  /** Moves the branch to `revision`, and makes the working tree its files: `git reset --hard`. */
  reset(revision: string): void {
    const oid = this.resolve(revision);
    if (!oid) throw new Error(`FakeGitRepo: no ${revision}`);
    this.refs.set(`refs/heads/${this.branch}`, oid);
    this.files = { ...this.filesAt(oid) };
  }

  // --- what a test reads back ---

  /** The object `revision` names, e.g. `HEAD`, a ref, an ID, or one with `^`, `^{commit}` or `^{tree}`. Undefined for none. */
  resolve(revision: string): string | undefined {
    const match = /^(.*?)((?:\^\{\w+\}|\^)*)$/.exec(revision)!;
    let oid = match[1] === "HEAD" ? this.refs.get(`refs/heads/${this.branch}`) : (this.refs.get(match[1]!) ?? (this.objects.has(match[1]!) || match[1] === EMPTY_TREE ? match[1] : undefined));
    for (const suffix of match[2]!.match(/\^\{\w+\}|\^/g) ?? []) {
      if (oid === undefined) return undefined;
      let object = this.objects.get(oid);
      while (object?.type === "tag") object = this.objects.get((oid = object.object));
      if (suffix === "^{tree}") oid = object?.type === "commit" ? object.tree : object?.type === "tree" || oid === EMPTY_TREE ? oid : undefined;
      else if (suffix === "^") oid = object?.type === "commit" ? object.parents[0] : undefined;
      else if (object?.type !== "commit") return undefined;
    }
    return oid;
  }

  /** `tag`, `commit` or `tree`: what kind of object `revision` names. */
  typeOf(revision: string): GitObject["type"] | undefined {
    const oid = this.resolve(revision);
    return oid === undefined ? undefined : oid === EMPTY_TREE ? "tree" : this.objects.get(oid)?.type;
  }

  /** The files of the tree, or the commit's or tag's tree, that `revision` names. */
  filesAt(revision: string): Files {
    const oid = this.resolve(`${revision}^{tree}`);
    if (oid === undefined) throw new Error(`FakeGitRepo: no tree at ${revision}`);
    return oid === EMPTY_TREE ? {} : (this.objects.get(oid) as Tree).files;
  }

  /** The commit `revision` names, through a tag if it is one. */
  commitAt(revision: string): Commit {
    const oid = this.resolve(`${revision}^{commit}`);
    const object = oid === undefined ? undefined : this.objects.get(oid);
    if (object?.type !== "commit") throw new Error(`FakeGitRepo: no commit at ${revision}`);
    return object;
  }

  /** The names of the refs starting with `prefix`, sorted. */
  refNames(prefix = "refs/"): string[] {
    return [...this.refs.keys()].filter((ref) => ref.startsWith(prefix)).sort();
  }

  // --- the commands ---

  private run(call: ProcessCall): ScriptedOutput {
    const cwd = call.cwd ?? this.root;
    if (cwd !== this.root && !cwd.startsWith(`${this.root}/`)) return failed("fatal: not a git repository (or any of the parent directories): .git", 128);
    const args = call.argv.slice(1);
    const env = call.env ?? {};
    const last = args.at(-1)!;
    const flags = new Set(args.filter((arg) => arg.startsWith("-")));
    switch (args[0]) {
      case "rev-parse": {
        if (flags.has("--show-toplevel")) return ok(this.root);
        if (flags.has("--git-common-dir")) return ok(`${this.root}/.git`);
        if (flags.has("--git-path")) return ok(`${this.root}/.git/${last}`);
        const oid = this.resolve(last);
        return oid === undefined ? failed(flags.has("--quiet") ? "" : `fatal: Needed a single revision`, 128) : ok(oid);
      }
      case "branch":
        return ok(this.branch);
      case "show-ref":
        return this.refs.has(last) ? ok() : failed("");
      case "add": {
        if (env.GIT_INDEX_FILE === undefined) this.indexTouched = true;
        this.staged.set(env.GIT_INDEX_FILE ?? "", { ...this.files });
        return ok();
      }
      case "write-tree":
        return ok(this.tree(this.staged.get(env.GIT_INDEX_FILE ?? "") ?? {}));
      case "commit-tree": {
        const parents = args.flatMap((arg, i) => (arg === "-p" ? [args[i + 1]!] : []));
        const author = `${env.GIT_AUTHOR_NAME ?? "Test"} <${env.GIT_AUTHOR_EMAIL ?? "test@example.com"}>`;
        return ok(this.store({ type: "commit", tree: args[1]!, parents, message: call.stdin ?? "", author, date: env.GIT_COMMITTER_DATE ?? this.now }));
      }
      case "var":
        return ok(`${env.GIT_COMMITTER_NAME ?? "Test"} <${env.GIT_COMMITTER_EMAIL ?? "test@example.com"}> 1767225600 +0000`);
      case "mktag": {
        const text = call.stdin ?? "";
        const object = /^object (\S+)$/m.exec(text)?.[1];
        return object && this.objects.has(object) ? ok(this.store({ type: "tag", object, text })) : failed("error: tag input does not pass fsck", 128);
      }
      case "update-ref":
        return this.updateRef(args.slice(1), call.stdin);
      case "cat-file": {
        const oid = this.resolve(last);
        const object = oid === undefined ? undefined : this.objects.get(oid);
        if (flags.has("-e")) return object || oid === EMPTY_TREE ? ok() : failed("");
        if (args[1] === "tag") return object?.type === "tag" ? ok(object.text) : failed(`fatal: ${last}: bad file`, 128);
        break;
      }
      case "for-each-ref":
        return this.forEachRef(args.slice(1));
      case "log":
        return this.log(args.slice(1), flags);
      case "diff": {
        const [before, after] = [this.filesAt(args.at(-2)!), this.filesAt(last)];
        const names = new Set([...Object.keys(before), ...Object.keys(after)]);
        return ok([...names].filter((name) => before[name] !== after[name]).sort().join("\n"));
      }
      case "ls-tree":
        return ok(Object.keys(this.filesAt(last)).sort().join("\n"));
      case "merge-base":
        return this.ancestors(last).includes(this.resolve(args.at(-2)!) ?? "") ? ok() : failed("");
      case "push":
      case "fetch":
      case "ls-remote":
        this.remoteCalls.push(args);
        return ok();
    }
    throw new Error(`FakeGitRepo: doesn't know \`git ${args.join(" ")}\``);
  }

  /** `update-ref [-m <reason>] <ref> <new> [<old>]`, `update-ref -d <ref>`, or `update-ref --stdin` with `delete <ref>` lines. */
  private updateRef(args: string[], stdin: string | undefined): ScriptedOutput {
    if (args[0] === "--stdin") {
      for (const line of (stdin ?? "").split("\n").filter(Boolean)) {
        const [verb, ref] = line.split(" ");
        if (verb !== "delete") throw new Error(`FakeGitRepo: doesn't know update-ref's \`${line}\``);
        this.refs.delete(ref!);
      }
      return ok();
    }
    if (args[0] === "-d") {
      this.refs.delete(args[1]!);
      return ok();
    }
    const [ref, value, old] = args[0] === "-m" ? args.slice(2) : args;
    // An old value must be where the ref is now; an empty one means the ref mustn't exist.
    if (old !== undefined && (this.refs.get(ref!) ?? "") !== old) return failed(`fatal: update_ref failed for ref '${ref}': cannot lock ref '${ref}'`, 128);
    this.refs.set(ref!, value!);
    return ok();
  }

  /** `for-each-ref [--count=<n>] [--format=<format>] <pattern>…`: a pattern is a ref, a folder of refs, or ends in `*`. */
  private forEachRef(args: string[]): ScriptedOutput {
    const format = args.find((arg) => arg.startsWith("--format="))?.slice("--format=".length) ?? "%(objectname) %(refname)";
    const count = Number(args.find((arg) => arg.startsWith("--count="))?.slice("--count=".length) ?? Infinity);
    const patterns = args.filter((arg) => !arg.startsWith("-"));
    const matches = (ref: string) =>
      patterns.length === 0 ||
      patterns.some((pattern) => (pattern.endsWith("*") ? ref.startsWith(pattern.slice(0, -1)) : ref === pattern || ref.startsWith(pattern.endsWith("/") ? pattern : `${pattern}/`)));
    const lines = this.refNames("")
      .filter(matches)
      .slice(0, count)
      .map((ref) => format.replaceAll("%(refname)", ref).replaceAll("%(objectname)", this.refs.get(ref)!));
    return ok(lines.join("\n"));
  }

  /** The three shapes of `git log` capture runs: a branch's records, a commit's subject, and the commits of a range. */
  private log(args: string[], flags: Set<string>): ScriptedOutput {
    const revision = args.at(-1)!;
    const subject = (oid: string) => (this.objects.get(oid) as Commit).message.split("\n")[0]!;
    if (flags.has("-z")) {
      const tip = this.resolve(revision);
      if (tip === undefined) return failed(`fatal: bad revision '${revision}'`, 128);
      const chain: string[] = [];
      for (let oid: string | undefined = tip; oid !== undefined; oid = (this.objects.get(oid) as Commit).parents[0]) chain.unshift(oid);
      // Each commit ends with NUL, and NUL splits its fields: the ID, the tree, the date and the message.
      return { stdout: chain.map((oid) => [oid, (this.objects.get(oid) as Commit).tree, (this.objects.get(oid) as Commit).date, (this.objects.get(oid) as Commit).message].join("\0")).join("\0") + (chain.length ? "\0" : "") };
    }
    if (flags.has("-1")) {
      const oid = this.resolve(revision);
      return oid === undefined ? failed(`fatal: bad revision '${revision}'`, 128) : ok(subject(oid));
    }
    const [from, to] = revision.includes("..") ? revision.split("..") : [undefined, revision];
    const excluded = new Set(from ? this.ancestors(from) : []);
    const commits = this.ancestors(to!).filter((oid) => !excluded.has(oid));
    return ok(commits.reverse().map((oid) => `${oid} ${subject(oid)}`).join("\n"));
  }

  /** `revision`'s commit and every commit it descends from, newest first. */
  private ancestors(revision: string): string[] {
    const found: string[] = [];
    const queue = [this.resolve(`${revision}^{commit}`)];
    for (const oid of queue) {
      if (oid === undefined || found.includes(oid)) continue;
      found.push(oid);
      queue.push(...(this.objects.get(oid) as Commit).parents);
    }
    return found;
  }

  private tree(files: Files): string {
    return Object.keys(files).length === 0 ? EMPTY_TREE : this.store({ type: "tree", files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) });
  }

  /** Keeps `object` under an ID made from what it holds, so the same content always has the same ID. */
  private store(object: GitObject): string {
    const oid = new CryptoHasher("sha1").update(JSON.stringify(object)).digest("hex");
    this.objects.set(oid, object);
    return oid;
  }
}
