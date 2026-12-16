/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The project selector at the top of the page, shown when `thunderjar view` runs with
// THUNDERJAR_VIEW_ALL_PROJECTS=1. The project is in the URL's query, `?project=<name>`, beside the
// hash that routes the page, so a link keeps its project. Picking one loads the page afresh, on its
// executions list: another project's executions and tasks aren't this one's.
import { Pending, useLoaded } from "./loaded.tsx";

/** The URL of `project`'s page: its executions list, under `base`, the page's path. */
export const projectHref = (project: string, base = "") => `${base}?${new URLSearchParams({ project })}#/`;

/**
 * A select of every project, `current` chosen. Picking one calls `onSelect`, by default going to
 * its page: a story passes its own.
 */
export function ProjectSelector({ current, onSelect = (project) => location.assign(projectHref(project, location.pathname)) }: { current?: string; onSelect?: (project: string) => void }) {
  const loaded = useLoaded((source) => source.listProjects(), "projects");
  return (
    <div className="project-selector">
      <label htmlFor="project">Project</label>
      <Pending loaded={loaded}>
        {(projects) =>
          projects.length === 0 ? (
            <span className="muted">No projects have runs yet.</span>
          ) : (
            <select id="project" value={current ?? ""} onChange={(event) => onSelect(event.target.value)}>
              {current === undefined && <option value="">Pick a project</option>}
              {projects.map((project) => (
                <option key={project} value={project}>
                  {project}
                </option>
              ))}
            </select>
          )
        }
      </Pending>
    </div>
  );
}
