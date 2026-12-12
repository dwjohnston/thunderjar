---
"thunderjar": minor
---

Add `project` to `thunderjar.config.ts`, required: the name a project's runs are recorded under. Every command reads and writes only its project's runs, so several projects can share one run data store, e.g. one Postgres schema, without seeing each other's. `init` names it after the project's folder.

Breaking:

- A config without `project` is an error. Add one, e.g. `project: "widgets"`.
- A Postgres store needs `thunderjar db migrate`, with the admin URL. It migrates every project in the schema. Runs recorded before projects belong to the project `default`: give them to yours with `thunderjar db migrate --rename-project default=widgets`. A SQLite store migrates itself, its runs becoming its project's.
- A store migrated by a newer thunderjar is refused, by every command and by `db migrate`, until this project upgrades. Before, it was only warned about.
- `scripts/build-viewer.ts` needs `SUPABASE_VIEWER_PROJECT`, the project whose runs the static viewer shows.
