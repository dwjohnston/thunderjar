---
"thunderjar": patch
---

`run` starts each container run as soon as its own pre-run image is ready, rather than after every image is built. Without a `scheduler` in the config, it uses `pipelinedScheduler`. A build failure now records the execution as failed.
