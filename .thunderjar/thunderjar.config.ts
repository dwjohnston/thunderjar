import { declareConfig, postgresStore } from "thunderjar";

// Images go to ghcr and run data to Supabase, wherever containers run. Set THUNDERJAR_REMOTE=1 to
// build and run them on Fly.io: the `/slow-tests` PR comment does that in CI. Without it, they build
// and run on the local Docker daemon.
const remote = Bun.env.THUNDERJAR_REMOTE === "1";
// How many containers run at once on the Fly machine: its CPUs, FLYIO_INSTANCE_SIZE (which the Fly
// client sizes it to), times CONCURRENCY_RATIO. Set both in .env.
const positive = (name: string, fallback: number): number => {
  const value = Number(Bun.env[name] || fallback);
  if (!(value > 0)) throw new Error(`${name} must be a positive number, got '${Bun.env[name]}'`);
  return value;
};
const remoteConcurrency = Math.max(1, Math.round(positive("FLYIO_INSTANCE_SIZE", 16) * positive("CONCURRENCY_RATIO", 2)));

export default declareConfig({
  // Prerun and postrun images are pushed here, from whichever daemon built them.
  // Needs `docker login ghcr.io` with a token that can write packages.
  imageStore: { repository: Bun.env.THUNDERJAR_IMAGE_REPOSITORY || "ghcr.io/dwjohnston/thunderjar-images" },
  // Supabase Postgres. Use its pooler URL: the direct one is IPv6 only, and GitHub's runners aren't.
  runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }),
  ...(remote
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
