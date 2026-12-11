---
"thunderjar": patch
---

Restructure the source into layers: `cli`, `features`, `domain`, `services` and `export`. No change to the commands or the package API.

- `MeasurementContext` gains `readBundledFile(path)`.
- `init` scaffolds a shell measurement that reads its file with `Bun.file`.
