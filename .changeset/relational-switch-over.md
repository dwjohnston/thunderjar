---
"thunderjar": minor
---

Run data is read from and written to the relational tables.

- **Postgres**: run `thunderjar db migrate` with the admin URL after upgrading. Migration 4 copies every execution and container run into the relational tables: a remeasured run's latest result is its latest pass, each earlier result a lower one. The old record tables become read-only, so an older thunderjar can no longer write to the database.
- **Supabase viewer**: the views in the viewer schema are rebuilt over the new tables. Redeploy the viewer page, and run the `GRANT SELECT ON ALL TABLES IN SCHEMA thunderjar_viewer TO anon` grant again.
- **SQLite**: a file written by an older thunderjar is deleted the first time a command uses it, with one line saying so. Its runs aren't copied.
