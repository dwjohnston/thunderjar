import { describe, expect, it } from "bun:test";
import { fakeProject } from "../../testing/fakeProject.ts";
import { loadTaskDescription } from "./taskDescription.ts";

describe(loadTaskDescription, () => {
  const project = fakeProject({
    tasks: { "is-prime": { description: "\nWrite an `isPrime` function, with tests.\n\n" }, "fizz-buzz": {}, blank: { description: "  \n" } },
  });

  it("reads the task's description.md, trimmed", async () => {
    expect(await loadTaskDescription(project, project.root, "is-prime")).toBe("Write an `isPrime` function, with tests.");
  });

  it("is undefined for a task without one, or with an empty one", async () => {
    expect(await loadTaskDescription(project, project.root, "fizz-buzz")).toBeUndefined();
    expect(await loadTaskDescription(project, project.root, "blank")).toBeUndefined();
  });
});
