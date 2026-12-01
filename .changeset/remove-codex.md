---
"thunderjar": patch
---

Drop Codex support. `init` no longer scaffolds a Codex starter harness, and `thunderjar capture` no longer takes `--harness codex`. To run Codex in a test case, declare it yourself with `declareHarness`.
