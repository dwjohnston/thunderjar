import { describe, expect, test } from "bun:test";
import { declareConfig, postgresStore, sqliteStore } from "../../export/declarations.ts";
import { fakeProject } from "../../testing/fakeProject.ts";
import { ConfigError } from "./problems.ts";
import { buildOptionsProblem, checkBuildSecrets, imageStoreProblem, loadProjectConfig, registryHost, repositoryProblem, runDataStoreProblem, runtimeProblem } from "./projectConfig.ts";

describe("registryHost", () => {
  test.each([
    ["ghcr.io/acme/thunderjar-images", "ghcr.io"],
    ["localhost:5000/images", "localhost:5000"],
    ["localhost/images", "localhost"],
    ["registry.example.com:443/a/b/c", "registry.example.com:443"],
    ["acme/thunderjar-images", "docker.io"],
    ["thunderjar-images", "docker.io"],
  ])("%s is in %s", (repository, host) => {
    expect(registryHost(repository)).toBe(host);
  });
});

describe("repositoryProblem", () => {
  test.each(["ghcr.io/acme/thunderjar-images", "localhost:5000/images", "acme/images", "images", "ghcr.io/a.b/c_d/e--f"])(
    "%s is a repository",
    (repository) => {
      expect(repositoryProblem(repository)).toBeUndefined();
    },
  );

  test.each(["", "ghcr.io/acme/images:latest", "ghcr.io/Acme/images", "ghcr.io/acme//images", "ghcr.io/", "-bad.io/images", "acme/images@sha256:abc"])(
    "%p is not",
    (repository) => {
      expect(repositoryProblem(repository)).toBeString();
    },
  );
});

describe("imageStoreProblem", () => {
  test("null and { repository } are fine", () => {
    expect(imageStoreProblem(null)).toBeUndefined();
    expect(imageStoreProblem({ repository: "ghcr.io/acme/images" })).toBeUndefined();
    expect(imageStoreProblem({ repository: "ghcr.io/acme/images", deleteCommand: ["./delete.sh", "--quiet"] })).toBeUndefined();
  });

  test.each([[undefined], ["ghcr.io/acme/images"], [[]], [{}], [{ repository: 1 }], [{ repository: "ghcr.io/acme/images", deleteCommand: [] }], [{ repository: "ghcr.io/acme/images", deleteCommand: "./delete.sh" }]])("%p is not", (imageStore: unknown) => {
    expect(imageStoreProblem(imageStore)).toBeString();
  });
});

describe("buildOptionsProblem", () => {
  test.each([[undefined], [{}], [{ ssh: true }], [{ secrets: [] }], [{ concurrency: 4 }], [{ secrets: [{ id: "github", env: "GITHUB_TOKEN" }, { id: "npm.rc", env: "NPM_TOKEN" }], ssh: false }]])(
    "%p is build options",
    (build: unknown) => {
      expect(buildOptionsProblem(build)).toBeUndefined();
    },
  );

  test.each([
    [null, "must be { secrets: [{ id, env }], ssh: true, concurrency: 2 }, any of them left out, got null"],
    [{ ssh: "yes" }, 'ssh must be true or false, got "yes"'],
    [{ concurrency: 0 }, "concurrency must be a whole number, 1 or more, got 0"],
    [{ concurrency: 1.5 }, "concurrency must be a whole number, 1 or more, got 1.5"],
    [{ secrets: { id: "github" } }, 'secrets must be a list of { id, env }, got {"id":"github"}'],
    [{ secrets: [{ id: "git hub", env: "GITHUB_TOKEN" }] }, 'secrets: "git hub" is not a secret ID: letters, digits, ".", "_" and "-"'],
    [{ secrets: [{ id: "github", env: "GITHUB TOKEN" }] }, 'secrets: "GITHUB TOKEN", secret "github"\'s env, is not an environment variable name'],
    [{ secrets: [{ id: "github", env: "A" }, { id: "github", env: "B" }] }, 'secrets: "github" is given twice'],
  ])("%p is not: %s", (build: unknown, problem: string) => {
    expect(buildOptionsProblem(build)).toBe(problem);
  });
});

describe("checkBuildSecrets", () => {
  const build = { secrets: [{ id: "github", env: "GITHUB_TOKEN" }, { id: "npm", env: "NPM_TOKEN" }], ssh: false, concurrency: 1 };

  test("passes when every secret's variable is set", () => {
    expect(() => checkBuildSecrets(build, { GITHUB_TOKEN: "x", NPM_TOKEN: "y" })).not.toThrow();
  });

  test("names each unset or empty variable, and the secret that needs it", () => {
    expect(() => checkBuildSecrets(build, { NPM_TOKEN: "" })).toThrow(
      'Build secret "github" needs GITHUB_TOKEN, which is not set.\nBuild secret "npm" needs NPM_TOKEN, which is not set.\nExport them in the shell that runs thunderjar.',
    );
  });
});

/** Loads the config of a project whose `thunderjar.config.ts` exports `config` by default. */
const load = (config: unknown) => {
  const project = fakeProject({ config });
  return loadProjectConfig(project, project.root);
};

const SQLITE = sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" });

describe("loadProjectConfig", () => {
  test("a null imageStore stays null, and what the config leaves out is filled in", async () => {
    expect(await load(declareConfig({ imageStore: null, runDataStore: SQLITE }))).toEqual({
      imageStore: null,
      runDataStore: { kind: "sqlite", path: "./.thunderjar/.data/runs.sqlite" },
      runtime: null,
      build: { secrets: [], ssh: false, concurrency: 1 },
      deprecations: [],
    });
  });

  test("an imageStore names its repository", async () => {
    expect(await load(declareConfig({ imageStore: { repository: "ghcr.io/acme/thunderjar-images" }, runDataStore: SQLITE }))).toEqual({
      imageStore: { repository: "ghcr.io/acme/thunderjar-images" },
      runtime: null,
      runDataStore: { kind: "sqlite", path: "./.thunderjar/.data/runs.sqlite" },
      build: { secrets: [], ssh: false, concurrency: 1 },
      deprecations: [],
    });
  });

  test("a project without a thunderjar.config.ts is a config error", async () => {
    const project = fakeProject();

    await expect(loadProjectConfig(project, project.root)).rejects.toThrow(
      new ConfigError(".thunderjar/thunderjar.config.ts: is missing. Export `declareConfig(...)` from it as the default."),
    );
  });

  test("a postgresStore gives its schema and the variable of its admin URL", async () => {
    const config = declareConfig({ imageStore: null, runDataStore: postgresStore({ urlEnv: "RUNS_URL", schema: "evals", adminUrlEnv: "RUNS_ADMIN_URL" }) });

    expect((await load(config)).runDataStore).toEqual({ kind: "postgres", urlEnv: "RUNS_URL", schema: "evals", adminUrlEnv: "RUNS_ADMIN_URL" });
  });

  test("a postgresStore's tables are in the thunderjar schema, set up with THUNDERJAR_DB_URL_ADMIN, unless it says otherwise", async () => {
    const config = declareConfig({ imageStore: null, runDataStore: postgresStore({ urlEnv: "THUNDERJAR_DB_URL" }) });

    expect((await load(config)).runDataStore).toEqual({
      kind: "postgres",
      urlEnv: "THUNDERJAR_DB_URL",
      schema: "thunderjar",
      adminUrlEnv: "THUNDERJAR_DB_URL_ADMIN",
    });
  });

  test("build gives its secrets and the SSH agent", async () => {
    const config = declareConfig({ imageStore: null, runDataStore: SQLITE, build: { secrets: [{ id: "github", env: "GITHUB_TOKEN" }], ssh: true } });

    expect((await load(config)).build).toEqual({ secrets: [{ id: "github", env: "GITHUB_TOKEN" }], ssh: true, concurrency: 1 });
  });

  test("a repository with a tag is a config error naming the field", async () => {
    await expect(load(declareConfig({ imageStore: { repository: "ghcr.io/acme/images:latest" }, runDataStore: SQLITE }))).rejects.toThrow(
      new ConfigError(
        '.thunderjar/thunderjar.config.ts: imageStore: "ghcr.io/acme/images:latest" is not a Docker repository name. Expected e.g. "ghcr.io/acme/thunderjar-images", without a tag.',
      ),
    );
  });

  test("a runtime is the command containers run with, one at a time unless it says otherwise", async () => {
    const config = declareConfig({ imageStore: { repository: "ghcr.io/acme/images" }, runDataStore: SQLITE, runtime: { command: ["docker", "--context", "cloud"] } });

    expect((await load(config)).runtime).toEqual({ command: ["docker", "--context", "cloud"], concurrency: 1 });
  });

  test("a runtime with a runner is a config error that says runner mode was removed", async () => {
    const config = declareConfig({ imageStore: { repository: "ghcr.io/acme/images" }, runDataStore: SQLITE, runtime: { command: ["docker"], runner: {} } as never });

    const loading = load(config);
    await expect(loading).rejects.toBeInstanceOf(ConfigError);
    await expect(loading).rejects.toThrow("runner mode was removed");
  });

  test("a runtime's hooks given by their old names load by their new ones, with a deprecation for each", async () => {
    const config = declareConfig({
      imageStore: { repository: "ghcr.io/acme/images" },
      runDataStore: SQLITE,
      runtime: { command: ["docker", "--context", "cloud"], beforeRun: ["./up.sh"], afterRun: ["./down.sh"] },
    });

    const { runtime, deprecations } = await load(config);
    expect(runtime).toMatchObject({ beforeExecution: ["./up.sh"], afterExecution: ["./down.sh"] });
    expect(runtime).not.toContainKeys(["beforeRun", "afterRun"]);
    expect(deprecations).toEqual([
      "thunderjar.config.ts: runtime.beforeRun is deprecated, rename it beforeExecution. It runs once per execution, not once per run.",
      "thunderjar.config.ts: runtime.afterRun is deprecated, rename it afterExecution. It runs once per execution, not once per run.",
    ]);
  });

  test("a runtime without an image store is a config error", async () => {
    const config = declareConfig({ imageStore: null, runDataStore: SQLITE, runtime: { command: ["docker", "--context", "cloud"] } });

    await expect(load(config)).rejects.toThrow(
      new ConfigError(".thunderjar/thunderjar.config.ts: runtime: needs an imageStore: the runtime pulls the images it runs from it"),
    );
  });

  test("a runDataStore that isn't a store is a config error", async () => {
    await expect(load(declareConfig({ imageStore: null, runDataStore: "./runs.sqlite" as never }))).rejects.toThrow(
      new ConfigError(
        '.thunderjar/thunderjar.config.ts: runDataStore: must be a store, e.g. sqliteStore({ path: "./.thunderjar/.data/runs.sqlite" }) or postgresStore({ urlEnv: "THUNDERJAR_DB_URL" })',
      ),
    );
  });
});

describe("runtimeProblem", () => {
  const STORE = { repository: "ghcr.io/acme/images" };

  test("no runtime, or a command with an image store, is fine", () => {
    expect(runtimeProblem(undefined, null)).toBeUndefined();
    expect(runtimeProblem({ command: ["docker", "--context", "cloud"] }, STORE)).toBeUndefined();
    expect(runtimeProblem({ command: ["docker"], concurrency: 4 }, STORE)).toBeUndefined();
  });

  test("a runner was removed, so is a problem whatever it is", () => {
    for (const runner of [{}, { registryLogin: { usernameEnv: "GHCR_USER", passwordEnv: "GHCR_TOKEN" } }, true]) {
      expect(runtimeProblem({ command: ["docker"], runner }, STORE)).toBe(
        "runner can't be given: runner mode was removed. Remove it, and `run` runs each Docker command on the runtime itself",
      );
    }
  });

  test("its hooks are fine", () => {
    expect(runtimeProblem({ command: ["docker"], beforeExecution: ["./up.sh"], afterExecution: ["./down.sh"] }, STORE)).toBeUndefined();
  });

  test.each([[0], [-1], [1.5], ["4"], [null]])("concurrency %p is not a number of containers", (concurrency) => {
    expect(runtimeProblem({ command: ["docker"], concurrency }, STORE)).toBe(`concurrency must be a whole number, 1 or more, got ${JSON.stringify(concurrency)}`);
  });

  test.each([[null], ["docker"], [{}], [{ command: [] }], [{ command: "docker" }], [{ command: ["docker", ""] }], [{ command: [1] }]])(
    "%p is not a runtime",
    (runtime) => {
      expect(runtimeProblem(runtime, STORE)).toBeString();
    },
  );

  test("beforeExecution and afterExecution are commands", () => {
    expect(runtimeProblem({ command: ["docker"], beforeExecution: ["./up.sh"], afterExecution: ["./down.sh", "now"] }, STORE)).toBeUndefined();
    expect(runtimeProblem({ command: ["docker"], beforeExecution: "./up.sh" }, STORE)).toBe(
      'beforeExecution must be a non-empty list of non-empty strings, e.g. ["./scripts/start-runtime.sh"], got "./up.sh"',
    );
    expect(runtimeProblem({ command: ["docker"], afterExecution: [] }, STORE)).toBe(
      'afterExecution must be a non-empty list of non-empty strings, e.g. ["./scripts/start-runtime.sh"], got []',
    );
  });

  test("beforeRun and afterRun, their deprecated old names, are still commands", () => {
    expect(runtimeProblem({ command: ["docker"], beforeRun: ["./up.sh"], afterRun: ["./down.sh", "now"] }, STORE)).toBeUndefined();
    expect(runtimeProblem({ command: ["docker"], afterRun: [] }, STORE)).toBe(
      'afterRun must be a non-empty list of non-empty strings, e.g. ["./scripts/start-runtime.sh"], got []',
    );
  });

  test("a hook given by both its name and its old name is an error", () => {
    expect(runtimeProblem({ command: ["docker"], beforeExecution: ["./up.sh"], beforeRun: ["./up.sh"] }, STORE)).toBe(
      "give beforeExecution or beforeRun, its old name, not both",
    );
    expect(runtimeProblem({ command: ["docker"], afterExecution: ["./down.sh"], afterRun: ["./down.sh"] }, STORE)).toBe(
      "give afterExecution or afterRun, its old name, not both",
    );
  });

  test("a runtime needs an image store", () => {
    expect(runtimeProblem({ command: ["docker"] }, null)).toBe("needs an imageStore: the runtime pulls the images it runs from it");
  });
});

describe("runDataStoreProblem", () => {
  test("a sqliteStore with a path, or a postgresStore naming a variable, is fine", () => {
    expect(runDataStoreProblem({ kind: "sqlite", path: "./runs.sqlite" })).toBeUndefined();
    expect(runDataStoreProblem({ kind: "postgres", urlEnv: "THUNDERJAR_DB_URL" })).toBeUndefined();
  });

  test.each([[undefined], ["./runs.sqlite"], [{ kind: "sqlite" }], [{ kind: "sqlite", path: "" }], [{ kind: "postgres" }], [{ kind: "postgres", urlEnv: "postgres://u:p@host/db" }], [{ kind: "postgres", urlEnv: "THUNDERJAR_DB_URL", schema: "runs; drop" }], [{ kind: "mysql" }]])(
    "%p is not a store",
    (store) => {
      expect(runDataStoreProblem(store)).toBeString();
    },
  );
});
