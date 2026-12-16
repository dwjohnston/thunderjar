---
"thunderjar": patch
---

Load the viewer's pages faster: they no longer download each turn's result file, stderr or final reply. A container run's reply is read when its details are opened, and the result file and stderr only of a run that didn't end cleanly, for its failure hint.
