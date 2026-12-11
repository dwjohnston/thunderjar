import { $, Glob } from "bun";

export type GlobOptions = {
  /** The folder the pattern is matched in, and the results are relative to. */
  cwd: string;
  /** Lists folders too. Files only by default. */
  onlyFiles?: boolean;
  /** Matches names starting with `.`. Not by default. */
  dot?: boolean;
};

/** The filesystem, so a test can pass a FakeFs in its place. Paths are absolute. */
export interface Fs {
  /** Whether a file is at `path`. False for a folder. */
  exists(path: string): Promise<boolean>;
  isDirectory(path: string): Promise<boolean>;
  /** Rejects if there's no file at `path`. */
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  /** Writes the file, replacing any, and makes its missing folders. */
  write(path: string, data: string | Uint8Array): Promise<void>;
  /** Makes the folder, and its missing parents. */
  mkdir(path: string): Promise<void>;
  /** Deletes the file, if there is one. */
  remove(path: string): Promise<void>;
  /** The paths under `cwd` matching `pattern`, sorted, relative to `cwd`. None if `cwd` is missing. */
  glob(pattern: string, options: GlobOptions): Promise<string[]>;
  /**
   * Every file under the folder `dir`, at any depth, dotfiles included, sorted by path. Links are
   * followed, so a linked file or folder counts under the link's own path. A link back to a folder
   * already being walked is skipped, and a link to nothing is listed as dangling. Rejects if `dir` is missing.
   */
  walk(dir: string): Promise<WalkedFile[]>;
}

/** One file `walk` found: its path relative to the folder walked, and whether it's a link to nothing. */
export type WalkedFile = { path: string; dangling?: true };

const byPath = (a: WalkedFile, b: WalkedFile) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** `walk` on disk. `ancestors` are the folders being walked, each as its device and inode, which a link can't disguise. */
async function walkDisk(dir: string, prefix = "", ancestors = new Set<string>()): Promise<WalkedFile[]> {
  const { dev, ino } = await Bun.file(dir).stat();
  const id = `${dev}:${ino}`;
  if (ancestors.has(id)) return [];
  const within = new Set([...ancestors, id]);
  const entries = await Array.fromAsync(new Glob("*").scan({ cwd: dir, onlyFiles: false, dot: true }));
  const nested = await Promise.all(
    entries.map(async (entry): Promise<WalkedFile[]> => {
      const stat = await Bun.file(`${dir}/${entry}`)
        .stat()
        .catch(() => undefined);
      if (!stat) return [{ path: `${prefix}${entry}`, dangling: true }];
      if (stat.isDirectory()) return walkDisk(`${dir}/${entry}`, `${prefix}${entry}/`, within);
      return [{ path: `${prefix}${entry}` }];
    }),
  );
  return nested.flat();
}

/** The real filesystem. Built only at an entry point. */
export function createFsService(): Fs {
  return {
    exists: (path) => Bun.file(path).exists(),
    isDirectory: (path) => Bun.file(path).stat().then((stat) => stat.isDirectory(), () => false),
    readText: (path) => Bun.file(path).text(),
    readBytes: (path) => Bun.file(path).bytes(),
    write: async (path, data) => void (await Bun.write(path, data)),
    mkdir: async (path) => void (await $`mkdir -p ${path}`.quiet()),
    remove: async (path) => {
      const file = Bun.file(path);
      if (await file.exists()) await file.delete();
    },
    async glob(pattern, { cwd, onlyFiles = true, dot = false }) {
      try {
        return (await Array.fromAsync(new Glob(pattern).scan({ cwd, onlyFiles, dot }))).sort();
      } catch {
        return [];
      }
    },
    walk: async (dir) => (await walkDisk(dir)).sort(byPath),
  };
}
