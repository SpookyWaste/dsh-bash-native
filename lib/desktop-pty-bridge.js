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
import { spawn } from 'node:child_process';
/** Exit status used when the bridge itself cannot start the runner. */
const BRIDGE_FAILURE_EXIT = 127;
const [electron, ...args] = process.argv.slice(2);
if (electron === undefined || args.length === 0) {
    process.stderr.write('dsh-bash-native desktop-pty bridge: expected <electron> <runner> [arguments...]\n');
    process.exit(BRIDGE_FAILURE_EXIT);
}
// Intentionally not forwarded: the console delivers Ctrl+C to every attached process, including the
// runner and the shell. Dying here would orphan the runner's process tree.
process.on('SIGINT', () => undefined);
process.on('SIGBREAK', () => undefined);
const child = spawn(electron, args, {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
});
child.on('error', (error) => {
    process.stderr.write(`dsh-bash-native desktop-pty bridge: ${error.message}\n`);
    process.exit(BRIDGE_FAILURE_EXIT);
});
child.on('exit', (code) => {
    process.exit(code ?? 1);
});
