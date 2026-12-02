---
"thunderjar": minor
---

Add `thunderjar db migrate`, which brings a `postgresStore`'s tables up to date with versioned migrations, recorded in a `thunderjar_migrations` table. `db setup` is now another name for it. A store whose tables are missing or out of date stops, saying to run `db migrate`; existing databases need one `db migrate` after upgrading.
