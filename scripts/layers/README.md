<!--
🤖 This file was created with AI (Claude Code, session_01LCLeLhW7p3Zf3iMZbeL7t9).
Humans: add your notes here
-->

# Layer check

Fails `bun run lint` when a file in `src/` imports from a layer it may not.

- **Run it:** `bun scripts/layers/check.ts`, or `bun run lint`.
- **The rules are data**, in [rules.ts](rules.ts).

## What each layer may import

| Layer | May import | Types only from |
| --- | --- | --- |
| `main.ts` | Everything | |
| `cli/` | `features`, `utils`, the logger, and `domain` to validate arguments | `services` |
| `cli/commands/view/app/` | `domain`, `utils` | `services` |
| `cli/commands/view/app/main.tsx` | Everything: it's the app's composition root, in the browser | |
| `features/<name>/` | its own feature, `domain`, `instruments`, `utils`, the logger | `services` |
| `domain/` | `utils`, the logger | `services` |
| `services/` | other services, `utils`, the logger | |
| `export/` | `domain`, `utils` | |
| `instruments/` | `domain`, `utils` | |
| `measureTesting/` | `export`, `instruments`, `domain`, `utils`, `services` | |
| `utils/` | Nothing | |

- **Types only** also allows a class named `*Error`, for `instanceof`.
  - e.g.
    ```ts
    // ✅ in src/features/show/show.ts
    import type { Services } from "../../services/Services.ts";
    import { RunDataStoreError } from "../../services/RunDataStore/RunDataStore.ts";

    // ❌ a feature builds no service: it takes one as a dependency
    import { createFsService } from "../../services/Fs/Fs.ts";
    ```
- **A page, stylesheet or data file belongs to no layer**, so importing one is never a violation, e.g. the viewer's `index.html`.
- **A feature never imports another feature.** What two features share goes to `domain/`.
- **Test code may import anything**, and only test code may import `src/testing` or a fake.
  - Test code: `*.test.ts`, `*.stories.tsx`, `*TestSupport.ts`, `Fake*.ts`, and `testing/` folders.

There's no allowlist: every violation fails the check.
