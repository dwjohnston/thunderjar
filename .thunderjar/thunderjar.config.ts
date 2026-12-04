import { declareConfig, postgresStore, sqliteStore } from "thunderjar";

// Set THUNDERJAR_REMOTE=1 to run the containers on Fly.io. The `/slow-tests` PR comment does that in
// CI. Without it, they run on this machine's Docker daemon. Either way, images go to ghcr and run
// data to Supabase.
const remote = Bun.env.THUNDERJAR_REMOTE === "1";
// With THUNDERJAR_RUN_DATA=sqlite, a run records its data in the local SQLite file instead of
// Supabase: for machines that can't reach Postgres, e.g. a sandbox that only allows HTTPS.
const localRunData = Bun.env.THUNDERJAR_RUN_DATA === "sqlite";
const sqlite = sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" });
// How many containers run at once on the Fly machine: its CPUs, FLYIO_INSTANCE_SIZE (which the Fly
// client sizes it to), times CONCURRENCY_RATIO. Set both in .env.
const positive = (name: string, fallback: number): number => {
  const value = Number(Bun.env[name] || fallback);
  if (!(value > 0)) throw new Error(`${name} must be a positive number, got '${Bun.env[name]}'`);
  return value;
};
const remoteConcurrency = Math.max(1, Math.round(positive("FLYIO_INSTANCE_SIZE", 16) * positive("CONCURRENCY_RATIO", 2)));

// Images go to ghcr and run data to Supabase, local or remote, so every run can be seen and
// remeasured from anywhere. Needs `docker login ghcr.io` with a token that can write packages.
const imageStore = { repository: Bun.env.THUNDERJAR_IMAGE_REPOSITORY || "ghcr.io/dwjohnston/thunderjar-images" };
// Supabase Postgres. Use its pooler URL: the direct one is IPv6 only, and GitHub's runners aren't.
const runDataStore = localRunData ? sqlite : postgresStore({ urlEnv: "THUNDERJAR_DB_URL" });

export default declareConfig(
  remote
    ? {
      // Prerun images are built on the Fly daemon and pushed to ghcr from it, as are postrun images.
      imageStore,
      runDataStore,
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
      imageStore,
      runDataStore,
      // Up to three prerun images build at once: the test cases here have three or four harness/model
      // pairs each. No runtime: containers run on the local Docker daemon, one at a time unless
      // `run --concurrency <n>` says otherwise.
      build: { concurrency: 3 },
    },
);
