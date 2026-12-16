---
"thunderjar": patch
---

Load the viewer's pages faster: they no longer download each turn's result file, which can be a harness's whole event stream. Only a run that didn't end cleanly has its result file read, for its failure hint.
