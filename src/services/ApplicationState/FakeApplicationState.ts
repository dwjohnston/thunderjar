import { emptyApplicationState, runStateWriters, type ApplicationState, type ApplicationStateService, type ImageBuildStatus, type RunProgress, type RunState } from "./ApplicationState";

/**
 * An ApplicationStateService that keeps every state it has held, so a test can check what a lower
 * level wrote along the way, not just where it ended.
 */
export class FakeApplicationState<M = unknown> implements ApplicationStateService<M> {
  private readonly states: ApplicationState<M>[];
  private readonly writers = runStateWriters<M>((fn) => this.update(fn));

  constructor(initial: ApplicationState<M> = emptyApplicationState<M>()) {
    this.states = [initial];
  }

  get(): ApplicationState<M> {
    return this.states.at(-1)!;
  }

  update(fn: (s: ApplicationState<M>) => ApplicationState<M>): void {
    this.states.push(fn(this.get()));
  }

  updateRun(fn: (run: RunState<M>) => RunState<M>): void {
    this.writers.updateRun(fn);
  }

  patchRun(runId: string, progress: Partial<RunProgress>): void {
    this.writers.patchRun(runId, progress);
  }

  addTiming(phase: string, ms: number): void {
    this.writers.addTiming(phase, ms);
  }

  addNote(note: string): void {
    this.writers.addNote(note);
  }

  setImageStatus(reference: string, status: ImageBuildStatus): void {
    this.writers.setImageStatus(reference, status);
  }

  setUploadBacklog(backlog: number): void {
    this.writers.setUploadBacklog(backlog);
  }

  /** Every state held, oldest first, starting with the initial one. */
  history(): readonly ApplicationState<M>[] {
    return this.states;
  }
}
