---
"thunderjar": minor
---

Add `thunderjar view --supabase`, which serves only the viewer's page: the browser reads the runs straight from Supabase, as the anon role, out of read-only views. Migration 2 adds a `thunderjar_execution_summaries` table and the `<schema>_viewer` schema of views; `run` saves each execution's summary as each container run is recorded, so the page shows a running execution as it goes; `remeasure` saves it too. Existing Postgres stores need `thunderjar db migrate`.
