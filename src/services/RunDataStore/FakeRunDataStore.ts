// An in-memory RunDataStore for tests: it behaves like the real stores (see
// RunDataStore.comprehensive.test.ts), and keeps everything in two Maps a test can seed and read.
import {
  type ContainerRunRecord,
  type ExecutionRecord,
  type ExecutionsPage,
  type ExecutionsPageQuery,
  markedRuns,
  pageOf,
  type RunDataStore,
  type RunDataStoreError,
  type RunScores,
  type SavedSummary,
  type Scoring,
  type TaskComparison,
  metricsGroups,
  shownGroup,
  sortedMetrics,
} from "./RunDataStore.ts";
import { containerRunId } from "../../execution/containerRunId.ts";
import { measuredPass } from "../../execution/scoreRuns.ts";

export type FakeRunDataStoreSeed = {
  executions?: ExecutionRecord[];
  containerRuns?: ContainerRunRecord[];
  /** Whose runs it holds; `default` if not given. */
  project?: string;
};

const runKey = (executionId: string, permutation: number, iteration: number) => `${executionId}/${permutation}/${iteration}`;

/** Records are copied in and out, so a test that changes one it was given doesn't change the store. */
const copy = <T>(value: T): T => structuredClone(value);

export class FakeRunDataStore implements RunDataStore {
  readonly executions = new Map<string, ExecutionRecord>();
  readonly containerRuns = new Map<string, ContainerRunRecord>();
  readonly summaries = new Map<string, SavedSummary>();
  /** Each container run's latest scores, by its ID. */
  readonly scores = new Map<string, RunScores>();
  /** Every scoring recorded, in order. */
  readonly scorings: Scoring[] = [];
  /** Set it to make `check`, and every other call, throw it: a store that can't be reached. */
  failure: RunDataStoreError | undefined;

  /** Whose runs it holds. */
  readonly project: string;
  /** Every project's store, its own included, as if they shared one database. */
  private readonly projects: Map<string, FakeRunDataStore>;

  constructor({ executions = [], containerRuns = [], project = "default" }: FakeRunDataStoreSeed = {}, projects = new Map<string, FakeRunDataStore>()) {
    this.project = project;
    this.projects = projects;
    projects.set(project, this);
    for (const record of executions) this.executions.set(record.executionId, copy(record));
    for (const record of containerRuns) this.containerRuns.set(runKey(record.executionId, record.permutation, record.iteration), copy(record));
  }

  private throwIfFailing(): void {
    if (this.failure) throw this.failure;
  }

  async recordExecution(record: ExecutionRecord): Promise<void> {
    this.throwIfFailing();
    this.executions.set(record.executionId, copy(record));
  }

  async recordContainerRun(record: ContainerRunRecord): Promise<void> {
    this.throwIfFailing();
    this.containerRuns.set(runKey(record.executionId, record.permutation, record.iteration), copy(record));
  }

  async recordSummary(executionId: string, saved: SavedSummary): Promise<void> {
    this.throwIfFailing();
    this.summaries.set(executionId, copy(saved));
  }

  async listProjects(): Promise<string[]> {
    this.throwIfFailing();
    return [...this.projects.values()].filter((store) => store.executions.size > 0).map((store) => store.project).sort();
  }

  /** `project`'s store, sharing this one's projects: seed it to give that project runs. */
  forProject(project: string): FakeRunDataStore {
    return this.projects.get(project) ?? new FakeRunDataStore({ project }, this.projects);
  }

  async listExecutions(): Promise<ExecutionRecord[]> {
    this.throwIfFailing();
    // ULIDs sort by time.
    return [...this.executions.values()].sort((a, b) => (a.executionId < b.executionId ? 1 : a.executionId > b.executionId ? -1 : 0)).map(copy);
  }

  async getExecution(executionId: string): Promise<ExecutionRecord | undefined> {
    this.throwIfFailing();
    const record = this.executions.get(executionId);
    return record === undefined ? undefined : copy(record);
  }

  async executionsPage(query: ExecutionsPageQuery): Promise<ExecutionsPage> {
    return pageOf(await this.listExecutions(), query, (id) => this.containerRunsOf(id), (id) => this.summaries.get(id)?.totals);
  }

  async containerRunsOf(executionId: string): Promise<ContainerRunRecord[]> {
    this.throwIfFailing();
    return this.runsOf(executionId).map(copy);
  }

  async containerRunsOfTask(task: string): Promise<ContainerRunRecord[]> {
    this.throwIfFailing();
    return this.runsOfTask(task).map(copy);
  }

  async markPostrunsPurged(...[executionId, purge, runs]: Parameters<RunDataStore["markPostrunsPurged"]>): Promise<ContainerRunRecord[]> {
    this.throwIfFailing();
    const marked = markedRuns(this.runsOf(executionId), purge, runs);
    for (const run of marked) this.containerRuns.set(runKey(run.executionId, run.permutation, run.iteration), copy(run));
    return marked.map(copy);
  }

  async recordScores(scoring: Scoring): Promise<void> {
    this.throwIfFailing();
    this.scorings.push(copy(scoring));
    const recorded = new Map([...this.containerRuns.values()].map((run) => [containerRunId(run), run]));
    for (const scores of scoring.runs) {
      const run = recorded.get(scores.containerRunId);
      if (run !== undefined && measuredPass(run) === scores.pass) this.scores.set(scores.containerRunId, copy(scores));
    }
  }

  async scoresOf(executionId: string): Promise<RunScores[]> {
    this.throwIfFailing();
    return this.currentScores(this.runsOf(executionId));
  }

  async scoresOfTask(task: string): Promise<RunScores[]> {
    this.throwIfFailing();
    return this.currentScores(this.runsOfTask(task));
  }

  /** `task`'s runs, newest execution first, then as runsOf orders them. */
  private runsOfTask(task: string): ContainerRunRecord[] {
    const executionIds = [...new Set([...this.containerRuns.values()].filter((run) => run.task === task).map((run) => run.executionId))].sort().reverse();
    return executionIds.flatMap((id) => this.runsOf(id));
  }

  /** The current scores of `runs`, as scoresOf gives them. */
  private currentScores(runs: ContainerRunRecord[]): RunScores[] {
    return runs.flatMap((run) => {
      const scores = this.scores.get(containerRunId(run));
      return scores !== undefined && scores.pass === measuredPass(run) && scores.values.length > 0 ? [copy(scores)] : [];
    });
  }

  async comparisonOf(task: string, metricsHash?: string): Promise<TaskComparison> {
    this.throwIfFailing();
    const runs = [...this.containerRuns.values()].filter((run) => run.task === task);
    const current = runs.flatMap((run) => {
      const scores = this.scores.get(containerRunId(run));
      return scores !== undefined && scores.pass === measuredPass(run) ? [{ executionId: run.executionId, scores }] : [];
    });
    const groups = metricsGroups(current.map(({ executionId, scores }) => ({ executionId, metricsHash: scores.metricsHash })));
    const shown = shownGroup(groups, metricsHash);
    const used = new Set(current.filter(({ scores }) => scores.metricsHash === shown).flatMap(({ scores }) => scores.values.map((v) => `${v.measurement}\0${v.metricHash}`)));
    const definitions = new Map(
      this.scorings.flatMap((s) => s.metrics).filter((m) => m.task === task && used.has(`${m.measurement}\0${m.metricHash}`)).map((m) => [`${m.measurement}\0${m.metricHash}`, m]),
    );
    const description = this.scorings.filter((s) => s.task === task && s.description !== undefined).at(-1)?.description;
    const collectorsVersions: Record<string, number> = {};
    for (const run of this.containerRuns.values()) {
      for (const measure of [...(run.earlierResults ?? []), run.result].flatMap((pass) => Object.values(pass))) {
        const { harness } = run.harnessModel;
        if (measure.collectorsVersion !== undefined && measure.collectorsVersion > (collectorsVersions[harness] ?? -Infinity)) collectorsVersions[harness] = measure.collectorsVersion;
      }
    }
    return {
      task,
      ...(description === undefined ? {} : { description }),
      groups,
      ...(shown === undefined ? {} : { shown }),
      metrics: sortedMetrics([...definitions.values()]).map(copy),
      collectorsVersions,
    };
  }

  async check(): Promise<void> {
    this.throwIfFailing();
  }

  private runsOf(executionId: string): ContainerRunRecord[] {
    return [...this.containerRuns.values()]
      .filter((run) => run.executionId === executionId)
      .sort((a, b) => a.permutation - b.permutation || a.iteration - b.iteration);
  }
}
