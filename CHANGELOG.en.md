# Changelog

> Versions 0.4.6 and later are documented in the Changelog section of the main [README](README.en.md).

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

## 0.4.x

- **0.4.0**: adds the `Native Bash (Windows, PTC)` preset, which follows the installed `ptc` composition — every tool is reached from a `run_code` program through the generated SDK, with `bash` still on the bundled engine. The DSH window widens to `>=0.1.7-rc.2 <0.4.0-0` (measured on 0.3.0-alpha.1).
- **0.4.1–0.4.3**: the terminal component becomes the visible sidebar stack (agent terminals can be watched, taken over and handed back; the sidebar's new terminal defaults to native bash, off by default with four `mode` values), and the Windows desktop `workspace-write` ConPTY runner fix ships in the same component; it also fixes the `subprocess` / `terminalController` load ordering (HMR and plugin toggles no longer report a missing dependency, `auto` no longer permanently falls back to `legacy` on DSH 0.3.0-rc.2 because the controller was not active yet, and the sidebar shell profile recovers after a controller reload); engine patch 154-006 stops the Windows console from repainting a long command's prompt once per keystroke.
- **0.4.4**: the Windows toolchain drops `locate` and `updatedb` and their packaged binaries. Both are rarely useful in workspace-scoped tasks, and the packaged `updatedb.exe` is easily flagged as a trojan; `find` and `xargs` stay.
- **0.4.5**: the engine moves to `rubash` 1.5.8. `158-001`, `158-005` and `158-006` were re-cut for v1.5.8 (a clippy borrow cleanup, the `public_accessors.rs` split, and the completion list added to the raw console's repaint path). Windows repairs arriving with 1.5.8: `/dev/tty` returns ENXIO instead of hanging a read when there is no controlling terminal, backslashes in Windows paths stay literal, `BASH_SOURCE` keeps its full path, externals in deep directories spawn through a junction alias, fifo open semantics follow GNU, `$(<file)` is dequoted, herestrings get quote removal, and a round of per-command performance work. The two prompt sentences the plugin injects were shortened and changed so harness tools no longer use POSIX paths.
