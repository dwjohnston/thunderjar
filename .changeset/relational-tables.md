---
"thunderjar": patch
---

Add the relational run data store's tables, beside the record tables. Nothing reads or writes them yet. A Postgres store needs `thunderjar db migrate`, with the admin URL, after upgrading: until it's run, commands that use the store stop and say so. A SQLite store migrates itself.
