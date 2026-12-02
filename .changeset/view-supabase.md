---
"thunderjar": minor
---

Add `thunderjar view --supabase`, which serves only the viewer's page: the browser reads the runs straight from Supabase, as the anon role, out of read-only views. Migration 2 adds a `thunderjar_execution_summaries` table and the `<schema>_viewer` schema of views; `run` and `remeasure` now save each execution's summary. Existing Postgres stores need `thunderjar db migrate`.
