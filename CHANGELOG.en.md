# Changelog

> Versions 0.4.0 and later are documented in the Changelog section of the main [README](README.en.md).

## 0.3.x

- **0.3.1**: the engine moved from `brush` to `rubash`, fixing a list of known defects and offering better native POSIX compatibility
- **0.3.3**: the engine moved to `rubash` 1.5.0 — three patches `150-001`–`150-003`; the old patches were retired with upstream merges
- **0.3.5**: `jaq` and `findutils` on the toolchain moved to their latest releases, and a new `du` patch speeds up accounting across many files (below).

| Tree | Before (per entry) | Patched (enumeration) |
|---|---|---|
| 20,000 files | 1.29 s | 45 ms |
| 228k-file workspace | >600 s | 3.2 s |

- **0.3.6**: the toolchain's `coreutils` moved to 0.13.0; the first-block `tail` fix is upstream now, so that patch is retired; the `du` Windows-enumeration patch was re-cut against the upstream refactor, and the lock and packaged toolchain were refreshed.
- **0.3.7**: the engine moved to `rubash` 1.5.1 — the three patches were re-cut as `151-001`–`151-003`, and two new ones: `151-004` keeps the executable suffix on `command -v` answers, `151-005` makes diagnostics lead with the reader name (`bash` or the `-c` name operand) instead of the engine's install path.
- **0.3.8**: the engine moved to `rubash` 1.5.2 — the two-day follow-up wave (76 commits, 48 GNU-differential issues). The five patches stay.
- **0.3.9**: the engine moved to `rubash` 1.5.4 — the 1.5.3 and 1.5.4 waves. The five patches needed no re-cut, only a prefix change. It also restores the `rm` rule that a trailing separator has to name a directory (the equivalent of the retired brush `0017`), so `rm -r file/` no longer depends on the volume.
