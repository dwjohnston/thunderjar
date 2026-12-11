import { declareConfig, postgresStore, sqliteStore } from "thunderjar";

// THUNDERJAR_REMOTE picks one of three modes:
//
// | Value    | Containers build and run on | Images | Run data          |
// | -------- | --------------------------- | ------ | ----------------- |
// | unset    | the local Docker daemon     | local  | local SQLite file |
// | `stores` | the local Docker daemon     | ghcr   | Supabase          |
// | `1`      | Fly.io                      | ghcr   | Supabase          |
//
// The `/slow-tests` PR comment sets `1` in CI.
const mode = Bun.env.THUNDERJAR_REMOTE || "";
if (!["", "stores", "1"].includes(mode)) {
  throw new Error(`THUNDERJAR_REMOTE must be unset, 'stores' or '1', got '${mode}'`);
}
const remoteRuntime = mode === "1";
const remoteStores = mode !== "";
// How many containers run at once on the Fly machine: its CPUs, FLYIO_INSTANCE_SIZE (which the Fly
// client sizes it to), times CONCURRENCY_RATIO. Set both in .env.
const positive = (name: string, fallback: number): number => {
  const value = Number(Bun.env[name] || fallback);
  if (!(value > 0)) throw new Error(`${name} must be a positive number, got '${Bun.env[name]}'`);
  return value;
};
const remoteConcurrency = Math.max(1, Math.round(positive("FLYIO_INSTANCE_SIZE", 16) * positive("CONCURRENCY_RATIO", 2)));

export default declareConfig({
  ...(remoteStores
    ? {
      // Prerun and postrun images are pushed here, from whichever daemon built them.
      // Needs `docker login ghcr.io` with a token that can write packages.
      // ghcr refuses deletes through the registry API, so `purge image` deletes through GitHub's, as
      // the package's owner, with a token that has the delete:packages scope.
      imageStore: {
        repository: Bun.env.THUNDERJAR_IMAGE_REPOSITORY || "ghcr.io/dwjohnston/thunderjar-images",
        deleteCommand: ["bun", "./.thunderjar/ghcr-delete-image.ts"],
      },
      // Supabase Postgres. Use its pooler URL: the direct one is IPv6 only, and GitHub's runners aren't.
      runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }),
    }
    : {
      // Images stay in the local Docker daemon.
      imageStore: null,
      // Runs are recorded in a local file.
      runDataStore: sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }),
    }),
  ...(remoteRuntime
    ? {
      // Containers run on a Docker daemon on the Fly machine in FLY_APP. Every docker command goes
      // through the Fly client, which creates and starts the machine when needed, and stops it when
      // idle. See .thunderjar/AGENTS.md. Needs FLYIO_TOKEN.
      runtime: {
        command: ["bun", "./.thunderjar/fly-client/index.ts", "docker"],
        concurrency: remoteConcurrency,
      },
      build: { concurrency: remoteConcurrency },
    }
    : {
      // Up to three prerun images build at once: the test cases here have three or four harness/model
      // pairs each. No runtime: containers run on the local Docker daemon, one at a time unless
      // `run --concurrency <n>` says otherwise.
      build: { concurrency: 3 },
    }),
});
