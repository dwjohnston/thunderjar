@HUMANS.md

## Lint

`bun run lint` fails when code in `src/` outside `src/services`, `src/log` and `src/cli/index.ts` reaches the clock, randomness, env, files, shell, network or stdio directly (`scripts/lint-ambient.ts`). Files that violate today are listed in `scripts/lint-ambient.exceptions.txt`: remove a line once you've fixed the file, and don't add new ones.
