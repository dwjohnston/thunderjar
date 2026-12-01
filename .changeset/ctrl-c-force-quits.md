---
"thunderjar": patch
---

Ctrl+C, or SIGTERM, now force quits `run` cleanly: the execution's containers are removed, runs not yet started are recorded as abandoned, measurements and pushes are stopped, and the runtime's `afterExecution` hook runs. An interrupted `run` exits 130, or 143 for SIGTERM.
