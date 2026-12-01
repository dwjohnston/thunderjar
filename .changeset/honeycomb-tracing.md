---
"thunderjar": patch
---

`run` sends a trace of each execution to Honeycomb when `HONEYCOMB_API_KEY` is set: a span for setup, for inspecting images, for each prerun image (build, pull, push), for each container run (agent, collect, commit, secret search, measure, record) and for each record of the execution.
