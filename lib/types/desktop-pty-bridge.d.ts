/**
 * The console-subsystem bridge between a ConPTY and the Windows ACL runner.
 *
 * It is started by `desktop-pty.ts` with the desktop's console `node.exe` — a process Windows gives the
 * pseudoconsole standard handles to — and re-launches the original Electron runner with those handles
 * explicitly inherited and `ELECTRON_RUN_AS_NODE=1`. The runner therefore sees the same argv, the same
 * ConPTY and the same sandbox work, but `GetStdHandle` no longer returns null.
 *
 * Ctrl+C is ignored here and left to the console: the runner and the confined shell are attached to the
 * same pseudoconsole and receive it themselves. Killing this process tears the console down, which the
 * smoke test showed removes the runner and the shell with it.
 * @module dsh-bash-native/desktop-pty-bridge
 */
export {};
