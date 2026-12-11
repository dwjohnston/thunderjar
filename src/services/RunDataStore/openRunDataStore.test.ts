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

import { describe, expect, test } from "bun:test";
import { FakeClock } from "../Clock/FakeClock.ts";
import { FakeEnv } from "../Env/FakeEnv.ts";
import { FakeFs } from "../Fs/FakeFs.ts";
import { openRunDataStore, type RunDataStoreConfig, RunDataStoreUrlUnsetError } from "./openRunDataStore.ts";

const deps = (variables: Record<string, string | undefined> = {}) => ({ env: FakeEnv({ cwd: "/work/shop", variables }), fs: new FakeFs(), clock: new FakeClock() });

const totalsOf = (runs: unknown[]) => ({ runs: runs.length, withTokens: 0, withCost: 0 });

/** A project in `/work/shop` whose config names `runDataStore`, and how often it was asked for. */
const projectWith = (runDataStore: RunDataStoreConfig) => {
  const asked = { times: 0 };
  return { asked, project: async () => (asked.times++, { projectDir: "/work/shop", runDataStore }) };
};

const POSTGRES: RunDataStoreConfig = { kind: "postgres", urlEnv: "SHOP_DB_URL", schema: "shop", adminUrlEnv: "SHOP_DB_URL_ADMIN" };

describe(openRunDataStore, () => {
  test("with a data dir, the store is runs.sqlite in it, resolved against the working folder, and the project is never asked for", async () => {
    const { asked, project } = projectWith(POSTGRES);

    const { store, where } = await openRunDataStore(deps(), { dataDir: "../data", project, totalsOf });

    expect(where).toBe("/work/data/runs.sqlite");
    expect(asked.times).toBe(0);
    expect(await store.listExecutions()).toEqual([]);
  });

  test("without one, a SQLite store's path is resolved against the project's folder", async () => {
    const { project } = projectWith({ kind: "sqlite", path: "./.thunderjar/.data/runs.sqlite" });

    const { where } = await openRunDataStore(deps(), { project, totalsOf });

    expect(where).toBe("/work/shop/.thunderjar/.data/runs.sqlite");
  });

  test("a Postgres store is described by the variable holding its URL, never the URL", async () => {
    const { project } = projectWith(POSTGRES);

    const { where } = await openRunDataStore(deps({ SHOP_DB_URL: "postgres://clerk:secret@db.invalid/shop" }), { project, totalsOf });

    expect(where).toBe("Postgres at $SHOP_DB_URL");
  });

  test.each<Record<string, string>>([{}, { SHOP_DB_URL: "" }])("a Postgres store whose URL variable is unset, or empty, is a RunDataStoreUrlUnsetError naming it: %j", async (variables) => {
    const { project } = projectWith(POSTGRES);

    const opening = openRunDataStore(deps(variables), { project, totalsOf });

    await expect(opening).rejects.toBeInstanceOf(RunDataStoreUrlUnsetError);
    await expect(opening).rejects.toMatchObject({
      urlEnv: "SHOP_DB_URL",
      message: "The run data store is Postgres, at the URL in SHOP_DB_URL, which is not set.\nExport it in the shell that runs thunderjar, or pass --data-dir to use a local SQLite file.",
    });
  });

  test("what the project throws is passed on", async () => {
    const project = async () => {
      throw new Error("no project here");
    };

    await expect(openRunDataStore(deps(), { project, totalsOf })).rejects.toThrow("no project here");
  });
});
