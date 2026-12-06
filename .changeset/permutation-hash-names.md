---
"thunderjar": minor
---

Put each parameter's name in the permutation hash, so two parameters with the same output, e.g. two empty prompt sets, no longer give their permutations one hash and collide. Every permutation hash changes once: executions from before this release won't match later ones by permutation hash. A test case whose permutations still share a hash, e.g. one listing a parameter twice, is rejected.
